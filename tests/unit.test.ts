import { it, expect } from 'vitest'
import { zipSync, strToU8 } from 'fflate'
import { archive, unpack, validatePath, project, changePath, validate } from '../src/model'
it.each([
  '../src',
  'a/../b',
  '/etc',
  'x/.git/HEAD',
  '__proto__',
  'x//b',
  'a\\b',
  'x:y',
  'constructor',
  'node_modules/pkg',
  'a?b',
  'a#b',
  '',
])('rejects invalid path %s', (path) => expect(() => validatePath(path)).toThrow())
it('updates open tabs and selection on folder moves and deletes', () => {
  const w = project('x', { 'src/app.js': 'test', 'src2/a.ts': 'ok' })
  const next = changePath(w, 'src/', 'lib/')
  expect(next.active).toBe('lib/app.js')
  expect(next.tabs).toEqual(['lib/app.js'])
  expect(next.files).toEqual({ 'lib/app.js': 'test', 'src2/a.ts': 'ok' })
  expect(changePath(next, 'lib/', null).active).toBe('')
  expect(() => changePath(next, 'lib/', 'src2/')).toThrow()
})
it('rejects file-directory collisions and oversized files', () => {
  expect(() => validate({ a: '', 'a/b': '' })).toThrow()
  expect(() => validate({ a: 'a'.repeat(1000001) })).toThrow()
})
it('round trips UTF-8 files, empty files, directories and SQLite bytes', () => {
  const w = project('example', { 'folder/': '', 'folder/empty': '', 'hello.txt': '🪐 café' })
  w.db = strToU8('SQLite format 3\0db')
  const loaded = unpack(archive(w), 'copy')
  expect(loaded.files).toEqual(w.files)
  expect(loaded.db).toEqual(w.db)
  expect(loaded.id).not.toBe(w.id)
})
it('preserves a leading UTF-8 byte order mark when restoring a ZIP', () => {
  const w = project('example', { 'hello.txt': '\uFEFFHello' })
  expect(unpack(archive(w), 'copy').files).toEqual(w.files)
})
it('checks the database size and full SQLite signature during import', () => {
  const bytes = new Uint8Array(8_000_001)
  bytes.set(strToU8('SQLite format 3\0'))
  const load = (data: Uint8Array) => unpack(zipSync({ '.forge-db.sqlite': data }), 'copy')
  expect(() => load(bytes)).toThrow(/8 MB/)
  expect(() => load(strToU8('SQLite format 3x'))).toThrow(/Invalid database/)
})
it('rejects invalid archives', () => {
  expect(() => unpack(zipSync({ '../bad': strToU8('x') }), 'x')).toThrow()
  expect(() => unpack(zipSync({ x: new Uint8Array([255]) }), 'x')).toThrow()
})
it('reserves the database path and rejects recursive moves', () => {
  expect(() => project('test', { '.forge-db.sqlite': 'hello' })).toThrow()
  expect(() => changePath(project('test', { 'lib/test.js': 'hello' }), 'lib/', 'lib/sub/')).toThrow()
})
it('keeps a rename separate from deletion even with a missing destination', () => {
  const w = project('x', { 'src/app.ts': 'original' })
  expect(() => changePath(w, 'src/app.ts', '')).toThrow()
  expect(() => changePath(w, 'src/app.ts', 'folder/')).toThrow()
  expect(() => changePath(w, 'src/', 'file')).toThrow()
  expect(changePath(w, 'src/app.ts', 'new.ts').files).toEqual({ 'new.ts': 'original' })
  expect(changePath(w, 'src/app.ts', null).files).toEqual({})
})
it('rejects hidden data in folder entries and collisions with the SQLite backup', () => {
  expect(() => validate({ 'folder/': 'hidden' })).toThrow()
  expect(() => validate({ '.forge-db.sqlite/data': '' })).toThrow()
})
