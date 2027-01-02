import { starter } from '../templates'
import * as esbuild from 'esbuild-wasm'
import wasmURL from 'esbuild-wasm/esbuild.wasm?url'
import { ext, folder, type Files } from '../model'
import { isPage, linkedPage, localPath, webHome } from './web'

let initialized: Promise<void> | undefined
let vendor: Promise<string> | undefined
function prepare() {
  return (initialized ??= esbuild.initialize({ wasmURL }).catch((e) => {
    initialized = undefined
    throw e
  }))
}
const react = () =>
  (vendor ??= fetch('/runtime/react.js')
    .then((r) => {
      if (!r.ok) throw Error('Missing React runtime.')
      return r.text()
    })
    .catch((e) => {
      vendor = undefined
      throw e
    }))
function resolve(spec: string, importer: string, files: Files) {
  const base = localPath(spec, importer)
  if (base === undefined) throw Error('Unsupported workspace path: ' + spec)
  for (const suffix of [
    '',
    '.tsx',
    '.ts',
    '.jsx',
    '.js',
    '.mjs',
    '.json',
    '/index.tsx',
    '/index.ts',
    '/index.jsx',
    '/index.js',
  ]) {
    if (Object.hasOwn(files, base + suffix)) return base + suffix
  }
  throw Error('Cannot find ' + spec + ' from ' + importer + '. For npm packages, use the Node.js shell.')
}
const bridge = `
const send=(level,values)=>parent.postMessage({forge:true,level,text:values.map(value=>{
 try{return typeof value==='object'?JSON.stringify(value):String(value)}catch{return String(value)}
}).join(' ').slice(0,8192)},'*');
for (const method of ['log','info','warn','error','debug']) console[method]=(...args)=>send(method,args);
addEventListener('click',event=>{
 if(event.defaultPrevented || event.button!==0) return;
 const link=event.target.closest?.('a[data-forge-page]');
 if(link){event.preventDefault();send('navigate',[link.dataset.forgePage])}
});
addEventListener('error',e=>send('error',[e.message||'Script error']));
addEventListener('unhandledrejection',e=>send('error',[String(e.reason)]));
`
const policy =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'"
const safe = (value: string) => value.replace(/<\/script/gi, '<\\/script')

export async function compile(workspace: Files, target = '') {
  const home = webHome(workspace)
  const root = folder(home) ? folder(home) + '/' : ''
  const files: Files = Object.fromEntries(
    Object.entries(workspace)
      .filter(([path]) => path.startsWith(root) && path !== root)
      .map(([path, body]) => [path.slice(root.length), body]),
  )
  const entry = (target || home).slice(root.length)
  if (target && !Object.hasOwn(workspace, target)) throw Error('File no longer exists: ' + target)
  const page = isPage(entry)
  const doc = new DOMParser().parseFromString(page ? files[entry] : '<div id="root"></div>', 'text/html')
  const entries: string[] = []
  if (!page) {
    const start =
      entry ||
      ['src/main.tsx', 'src/main.jsx', 'main.js', 'index.js'].find((p) => Object.hasOwn(files, p))
    if (!start) throw Error('Add index.html or open an HTML, Python, SQL or JavaScript file to run it.')
    entries.push(start)
  }
  for (const element of doc.querySelectorAll(
    'script[src], script[type="module"], link[rel="stylesheet"]',
  )) {
    const name = element.getAttribute('src') || element.getAttribute('href')
    if (name) entries.push(resolve(name, entry, files))
    else if (element.tagName === 'SCRIPT' && element.textContent) {
      const path = (folder(entry) ? folder(entry) + '/' : '') + '.forge-' + crypto.randomUUID() + '.mjs'
      files[path] = element.textContent
      entries.push(path)
    }
    element.remove()
  }
  for (const image of doc.querySelectorAll('img[src]')) {
    const path = localPath(image.getAttribute('src')!, entry)
    if (path && ext(path) === 'svg' && Object.hasOwn(files, path))
      image.setAttribute('src', 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(files[path]))
  }
  for (const link of doc.querySelectorAll('a[href]:not([download])')) {
    const path = linkedPage(files, entry, link.getAttribute('href')!)
    if (path) link.setAttribute('data-forge-page', root + path)
  }
  const original = starter().files
  if (entry === 'index.html' && Object.keys(original).every((p) => files[p] === original[p])) {
    const [js, css] = await Promise.all(
      ['js', 'css'].map(async (ext) => {
        const res = await fetch('/runtime/orbit.' + ext)
        if (!res.ok) throw Error('Unavailable starter assets. Reload Forge.')
        return res.text()
      }),
    )
    return wrap(doc, css, js)
  }
  await prepare()
  let needsReact = false
  const loaders: Record<string, esbuild.Loader> = {
    js: 'jsx',
    mjs: 'js',
    ts: 'ts',
    tsx: 'tsx',
    jsx: 'jsx',
    json: 'json',
    css: 'css',
    svg: 'dataurl',
  }
  const output = await esbuild.build({
    stdin: {
      contents: entries.map((p) => 'import ' + JSON.stringify('/' + encodeURI(p))).join(';'),
      resolveDir: '/',
    },
    write: false,
    bundle: true,
    format: 'iife',
    jsx: 'automatic',
    outdir: '/',
    logLevel: 'silent',
    target: 'es2022',
    plugins: [
      {
        name: 'workspace',
        setup(build) {
          build.onResolve(
            { filter: /^(react|react-dom|react-dom\/client|react\/jsx-runtime)$/ },
            (args) => {
              needsReact = true
              return { path: args.path, namespace: 'vendor' }
            },
          )
          build.onLoad({ filter: /.*/, namespace: 'vendor' }, (args) => ({
            contents: 'module.exports=window.__vendor[' + JSON.stringify(args.path) + ']',
          }))
          build.onResolve({ filter: /.*/ }, (args) => {
            if (args.path.startsWith('data:')) return { path: args.path, external: true }
            return { path: resolve(args.path, args.importer, files), namespace: 'project' }
          })
          build.onLoad({ filter: /.*/, namespace: 'project' }, (args) => ({
            contents: files[args.path],
            loader: loaders[ext(args.path)] ?? 'text',
          }))
        },
      },
    ],
  })
  const css = output.outputFiles.find((f) => f.path.endsWith('.css'))?.text ?? ''
  const script = output.outputFiles.find((f) => f.path.endsWith('.js'))!.text
  return wrap(doc, css, (needsReact ? (await react()) + '\n' : '') + script)
}
function wrap(doc: Document, css: string, script: string) {
  const meta = doc.createElement('meta')
  meta.httpEquiv = 'Content-Security-Policy'
  meta.content = policy
  const first = doc.createElement('script')
  first.textContent = bridge
  const style = doc.createElement('style')
  style.textContent = css.replace(/<\/style/gi, '<\\/style')
  doc.head.prepend(meta, first, style)
  const last = doc.createElement('script')
  last.textContent = safe(script)
  doc.body.append(last)
  return '<!doctype html>' + doc.documentElement.outerHTML
}
