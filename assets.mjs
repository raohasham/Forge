import { build } from 'esbuild'
import { copyFileSync, mkdirSync } from 'node:fs'

mkdirSync('public/runtime', { recursive: true })
for (const file of [
  'pyodide.mjs',
  'pyodide.asm.js',
  'pyodide.asm.wasm',
  'python_stdlib.zip',
  'pyodide-lock.json',
]) {
  copyFileSync('node_modules/pyodide/' + file, 'public/runtime/' + file)
}
await build({
  stdin: {
    contents: `window.__vendor={
   react:require('react'), "react-dom/client":require('react-dom/client'),
   "react-dom":require('react-dom'), "react/jsx-runtime":require('react/jsx-runtime')
 }`,
    resolveDir: process.cwd(),
  },
  define: { 'process.env.NODE_ENV': '"production"' },
  outfile: 'public/runtime/react.js',
  bundle: true,
  minify: true,
  legalComments: 'inline',
})
