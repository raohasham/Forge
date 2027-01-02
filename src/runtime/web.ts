import { ext, folder, type Files } from '../model'

export const isPage = (path: string) => ['html', 'htm'].includes(ext(path))
export const isScript = (path: string) => ['js', 'mjs', 'jsx', 'ts', 'tsx'].includes(ext(path))

// GitHub downloads typically have one enclosing folder. Treat it as the web
// root only when unambiguous. The stored paths and exported archive stay intact.
export function webHome(files: Files) {
  const index = (prefix: string) =>
    ['index.html', 'index.htm'].map((name) => prefix + name).find((p) => Object.hasOwn(files, p))
  const top = index('')
  if (top) return top
  const paths = Object.keys(files).filter((p) => !p.endsWith('/'))
  const prefix = paths[0]?.split('/')[0] + '/'
  return paths.length && paths.every((p) => p.startsWith(prefix)) ? (index(prefix) ?? '') : ''
}

export function localPath(spec: string, from: string) {
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(spec)) return
  let path: string
  try {
    path = decodeURIComponent(spec.split(/[?#]/)[0])
  } catch {
    return
  }
  if (!path) return
  const parts = path.startsWith('/') ? [] : folder(from).split('/').filter(Boolean)
  for (const part of path.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (!parts.length) return
      parts.pop()
    } else parts.push(part)
  }
  return parts.join('/')
}

export function linkedPage(files: Files, from: string, href: string) {
  const path = localPath(href, from)
  if (path === undefined) return
  if (isPage(path) && Object.hasOwn(files, path)) return path
  const prefix = path ? path + '/' : ''
  return ['index.html', 'index.htm'].map((name) => prefix + name).find((p) => Object.hasOwn(files, p))
}
