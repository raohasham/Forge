import { starter } from '../templates'
import * as esbuild from 'esbuild-wasm'
import wasmURL from 'esbuild-wasm/esbuild.wasm?url'
import { ext, folder, type Files } from '../model'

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
  const parts = spec.startsWith('/') ? [] : folder(importer).split('/').filter(Boolean)
  for (const part of spec.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (!parts.pop()) throw Error('Path escapes workspace')
      continue
    }
    parts.push(part)
  }
  const base = parts.join('/')
  for (const suffix of [
    '',
    '.tsx',
    '.ts',
    '.jsx',
    '.js',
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
addEventListener('error',e=>send('error',[e.message||'Script error']));
addEventListener('unhandledrejection',e=>send('error',[String(e.reason)]));
`
const policy =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'"
const safe = (value: string) => value.replace(/<\/script/gi, '<\\/script')

export async function compile(files: Files, scriptPath = '') {
  const entry = 'index.html'

  const doc = new DOMParser().parseFromString(files[entry] ?? '<div id="root"></div>', 'text/html')
  const entries: string[] = scriptPath ? [scriptPath] : []
  for (const element of doc.querySelectorAll('script[src], link[rel="stylesheet"]')) {
    const name = element.getAttribute('src') || element.getAttribute('href')
    if (name) entries.push(resolve(name, entry, files))
    element.remove()
  }
  if (!scriptPath && !Object.hasOwn(files, entry)) {
    const start = ['src/main.tsx', 'src/main.jsx', 'main.js', 'index.js'].find((p) =>
      Object.hasOwn(files, p),
    )
    if (!start) throw Error('Add index.html or open a .py, .sql or JavaScript file to run it.')
    entries.push(start)
  }
  const original = starter().files
  if (!scriptPath && Object.keys(original).every((p) => files[p] === original[p])) {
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
      contents: entries.map((p) => 'import ' + JSON.stringify('/' + p)).join(';'),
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
