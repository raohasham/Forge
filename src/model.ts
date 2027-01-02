import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
export const MAX_ARCHIVE_BYTES = 24_000_000
export const MAX_DATABASE_BYTES = 8_000_000

// Keep a leading UTF-8 byte order mark in source text when reading saved files.
export const decodeText = (bytes: Uint8Array) =>
  new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)

export type Files = Record<string, string>
export type Workspace = {
  id: string
  name: string
  files: Files
  db?: Uint8Array
  active: string
  tabs: string[]
  revision: number
}
export const leaf = (path: string) => path.split('/').at(-1)!
export const folder = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
export const ext = (path: string) => leaf(path).split('.').pop()?.toLowerCase() ?? ''
export const language = (path: string) =>
  ({
    ts: 'TypeScript',
    tsx: 'TypeScript React',
    js: 'JavaScript',
    mjs: 'JavaScript',
    jsx: 'JavaScript React',
    css: 'CSS',
    md: 'Markdown',
    json: 'JSON',
    html: 'HTML',
    htm: 'HTML',
    py: 'Python',
    sql: 'SQL',
    svg: 'XML',
  })[ext(path)] ?? 'Plain text'
export function validatePath(path: string) {
  const parts = path.replace(/\/$/, '').split('/')
  if (
    path.length > 240 ||
    parts.length > 24 ||
    parts.some(
      (part) =>
        !part.trim() ||
        part !== part.trim() ||
        /[\\:\x00-\x1f?#]/.test(part) ||
        ['.', '..', '.git', 'node_modules', '__proto__', 'prototype', 'constructor'].includes(part) ||
        part in Object.prototype,
    )
  ) {
    throw Error('Use a relative path without reserved names, special characters or empty segments.')
  }
  return path
}
// Edits can exceed interchange limits. Keep the draft editable, including path
// operations, while requiring a valid layout for every workspace.
export function validateLayout(files: Files) {
  const paths = Object.keys(files)
  if (paths.length > 500) throw Error('A workspace can contain up to 500 entries.')
  for (const path of paths) {
    validatePath(path)
    if (path.split('/')[0] === '.forge-db.sqlite')
      throw Error('This filename is reserved for the database.')
    const value = files[path]
    if (typeof value !== 'string') throw Error('Only text files are supported.')
    if (path.endsWith('/') && value.length) throw Error('Folders cannot contain file data.')
    const parts = path.split('/')
    for (let i = 1; i < parts.length; i++)
      if (Object.hasOwn(files, parts.slice(0, i).join('/')))
        throw Error('A file is in the way of this folder.')
  }
  return files
}

const FILE_LIMIT = 1_000_000
const WORKSPACE_LIMIT = 5_000_000
export function contentProblem(files: Files) {
  let total = 0
  for (const [path, value] of Object.entries(files)) {
    if (value.length > FILE_LIMIT)
      return {
        path,
        message: path + ' exceeds the 1 million character limit. Shorten or split the file.',
      }
    if (value.includes('\0'))
      return { path, message: path + ' contains a null character. Remove it to export text.' }
    total += value.length
  }
  if (total > WORKSPACE_LIMIT)
    return {
      path: '',
      message:
        'Workspace exceeds 5 million characters. Remove ' +
        (total - WORKSPACE_LIMIT).toLocaleString('en') +
        ' characters to export.',
    }
}

export function validate(files: Files) {
  validateLayout(files)
  const problem = contentProblem(files)
  if (problem) throw Error(problem.message)
  return files
}

export function project(
  name: string,
  files: Files,
  active = Object.keys(files).find((p) => !p.endsWith('/')) ?? '',
): Workspace {
  return {
    id: crypto.randomUUID(),
    name,
    files: validate(files),
    active,
    tabs: active ? [active] : [],
    revision: 0,
  }
}
export function changePath(w: Workspace, from: string, to: string | null) {
  // Only the confirmed delete action supplies null. Empty rename input is invalid.
  if (to === '' || (!from && to === null)) throw Error('Enter a path.')
  if (to) validatePath(to)
  if (from && to && from.endsWith('/') !== to.endsWith('/'))
    throw Error('A rename must keep the same file or folder type.')
  if (to && from.endsWith('/') && to !== from && to.startsWith(from))
    throw Error('Cannot move a folder inside itself.')
  if (from === to) return w
  const match = (p: string) => from && (p === from || (from.endsWith('/') && p.startsWith(from)))
  const dest = (p: string) => (match(p) ? (to ? to + p.slice(from.length) : '') : p)
  if (
    to &&
    (Object.hasOwn(w.files, to) ||
      Object.keys(w.files).some((p) => p.startsWith(to.replace(/\/$/, '') + '/')))
  )
    throw Error('This name is already in use.')
  const files: Files = {}
  for (const [path, v] of Object.entries(w.files)) {
    const next = dest(path)
    if (next) files[next] = v
  }
  if (!from && to) files[to] = ''
  const tabs = w.tabs.map(dest).filter(Boolean)
  let active = dest(w.active) || tabs.at(-1) || ''
  if (!from && to && !to.endsWith('/')) {
    active = to
    tabs.push(to)
  }
  return { ...w, files: validateLayout(files), tabs, active }
}
export function archive(w: Workspace) {
  const entries: Record<string, Uint8Array> = {}
  validate(w.files)
  for (const [p, v] of Object.entries(w.files)) entries[p] = strToU8(v)
  if (!Object.keys(entries).length && !w.db) throw Error('No files to export.')
  if (w.db) entries['.forge-db.sqlite'] = w.db
  return zipSync(entries, { level: 3 })
}
export function unpack(data: Uint8Array, name: string) {
  let count = 0,
    total = 0
  if (data.length > MAX_ARCHIVE_BYTES) throw Error('Archive too large.')
  const seen = new Set<string>()
  const contents = unzipSync(data, {
    filter: (f) => {
      validatePath(f.name)
      if (f.name === '.forge-db.sqlite' && f.originalSize > MAX_DATABASE_BYTES)
        throw Error('Database exceeds 8 MB.')
      if (seen.has(f.name)) throw Error('Duplicate archive entry.')
      seen.add(f.name)
      if (++count > 501 || (total += f.originalSize) > MAX_ARCHIVE_BYTES)
        throw Error('Archive too large.')
      return true
    },
  })
  const files: Files = {}
  let db: Uint8Array | undefined
  for (const [p, v] of Object.entries(contents)) {
    if (p === '.forge-db.sqlite') {
      if (v.byteLength > MAX_DATABASE_BYTES) throw Error('Database exceeds 8 MB.')
      if (strFromU8(v.slice(0, 16)) !== 'SQLite format 3\0') throw Error('Invalid database.')
      db = v
    } else files[p] = decodeText(v)
  }
  if (!Object.keys(files).length && !db) throw Error('No source files found.')
  return { ...project(name, files), db }
}
