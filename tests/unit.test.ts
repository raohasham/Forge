import { linkedPage, localPath, webHome } from '../src/runtime/web'
import { it, expect, vi } from 'vitest'
import { PairSession, PAIR_LIMIT } from '../src/runtime/pair'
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

it('keeps path operations available on a draft while blocking invalid ZIP exports', () => {
  const w = project('notes', { 'a.txt': 'a'.repeat(1_000_000) })
  expect(unpack(archive(w), 'copy').files).toEqual(w.files)
  w.files['a.txt'] += 'b'
  const next = changePath(changePath(w, '', 'other.txt'), 'a.txt', 'old/a.txt')
  expect(next.files['old/a.txt']).toBe(w.files['a.txt'])
  expect(next.files['other.txt']).toBe('')
  expect(() => changePath(next, '', 'old/a.txt/b')).toThrow()
  expect(() => archive(next)).toThrow(/1 million/)
  expect(() => unpack(zipSync({ a: strToU8(w.files['a.txt']) }), 'invalid')).toThrow(/1 million/)
  expect(() => archive(changePath(next, 'old/', null))).not.toThrow()
})

it('enforces the aggregate limit and text-only rule independently', () => {
  const text = 'a'.repeat(1_000_000)
  const files = { a: text, b: text, c: text, d: text, e: text, f: '' }
  expect(validate(files)).toBe(files)
  expect(() => validate({ ...files, f: '1' })).toThrow(/5 million/)
  expect(() => validate({ a: 'x\0y' })).toThrow(/null character/)
})

it('merges concurrent Yjs edits, preserves the original encoding and disconnects cleanly', async () => {
  const host = new PairSession(vi.fn(), vi.fn())
  const joined = vi.fn(),
    left = vi.fn()
  const guest = new PairSession(joined, left)
  try {
    const code = await host.host('private/greeting.txt', '\uFEFFone\r\ntwo', true)
    await guest.join(code)
    await vi.waitFor(() => expect(joined).toHaveBeenCalledWith('greeting.txt'))
    expect(guest.value).toBe('\uFEFFone\r\ntwo')
    host.text.insert(0, 'A')
    guest.text.insert(guest.text.length, 'B')
    await vi.waitFor(() => {
      expect(guest.value).toBe('\uFEFFAone\r\ntwoB')
      expect(host.value).toBe(guest.value)
    })
    host.stop()
    await vi.waitFor(() => expect(left).toHaveBeenCalledOnce())
    guest.text.insert(0, 'offline')
    expect(host.value).toBe('\uFEFFAone\r\ntwoB')
  } finally {
    guest.dispose()
    host.dispose()
  }
})
it('blocks an oversized share and invalid invitations before opening a peer connection', async () => {
  const session = new PairSession(vi.fn(), vi.fn())
  try {
    await expect(session.host('big', 'a'.repeat(PAIR_LIMIT + 1), true)).rejects.toThrow(/48,000/)
    await expect(session.join('invalid')).rejects.toThrow(/invitation/)
    await expect(
      session.join(JSON.stringify({ forge: 1, type: 'answer', sdp: 'a=candidate:' })),
    ).rejects.toThrow(/invitation/)
    expect(session.value).toBe('')
  } finally {
    session.dispose()
  }
})

it('detects a web root only when the wrapping folder is unambiguous', () => {
  expect(webHome({ 'repo/': '', 'repo/index.html': '', 'repo/README.md': '' })).toBe('repo/index.html')
  expect(webHome({ 'docs/index.html': '', 'other/index.html': '' })).toBe('')
  expect(webHome({ 'docs/index.html': '', 'index.htm': '' })).toBe('index.htm')
  expect(webHome({})).toBe('')
})

it('resolves nested local web paths and ignores external URLs, fragments and missing pages', () => {
  const files = { 'index.html': '', 'docs/index.html': '', 'docs/help.htm': '', 'data.txt': '' }
  expect(linkedPage(files, 'index.html', '/docs/')).toBe('docs/index.html')
  expect(linkedPage(files, 'docs/index.html', 'help.htm?v=1')).toBe('docs/help.htm')
  expect(linkedPage(files, 'docs/index.html', '/')).toBe('index.html')
  expect(localPath('../images/my%20file.svg', 'docs/index.html')).toBe('images/my file.svg')
  for (const href of [
    '//external/index.html',
    'https://example.com/',
    '#section',
    'missing.html',
    '%xx',
    '../index.html',
    'data.txt',
  ])
    expect(linkedPage(files, 'index.html', href)).toBeUndefined()
})
