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

// Precompile the unmodified starter to avoid a WebAssembly cold start on first open.
await build({
  entryPoints: ['src/starter/main.tsx.txt'],
  bundle: true,
  jsx: 'automatic',
  minify: true,
  outfile: 'public/runtime/orbit.js',
  legalComments: 'inline',
  plugins: [
    {
      name: 'starter-text',
      setup(ctx) {
        ctx.onResolve({ filter: /^\.\// }, ({ path, resolveDir }) => {
          if (resolveDir.endsWith('starter'))
            return {
              path:
                resolveDir +
                '/' +
                path +
                (path.endsWith('css') ? '.txt' : path === './planets' ? '.ts.txt' : '.tsx.txt'),
            }
        })
        ctx.onLoad({ filter: /\.txt$/ }, async ({ path }) => ({
          contents: await (await import('node:fs/promises')).readFile(path, 'utf8'),
          loader: path.endsWith('.css.txt') ? 'css' : 'tsx',
        }))
      },
    },
  ],
})
await build({
  entryPoints: ['node_modules/monaco-editor/esm/vs/language/typescript/ts.worker.js'],
  outfile: 'public/runtime/ts.worker.js',
  bundle: true,
  minify: true,
  legalComments: 'inline',
})
