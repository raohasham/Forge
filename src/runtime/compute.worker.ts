import initSQL from 'sql.js'
import sqlUrl from 'sql.js/dist/sql-wasm.wasm?url'
import { MAX_DATABASE_BYTES, type Workspace } from '../model'
import type { loadPyodide } from 'pyodide'

type Inspection =
  { inspect: 'schema'; db: Uint8Array } | { inspect: 'rows'; db: Uint8Array; table: string }
self.onmessage = async ({ data: w }: MessageEvent<Workspace | Inspection>) => {
  try {
    if ('inspect' in w || w.active.toLowerCase().endsWith('.sql')) {
      const SQL = await initSQL({ locateFile: () => sqlUrl })
      const db = new SQL.Database(w.db)
      try {
        if ('inspect' in w) {
          db.exec('PRAGMA query_only=ON')
          if (w.inspect === 'schema') {
            const query =
              "SELECT name, type FROM sqlite_schema WHERE type IN ('table','view') AND name NOT GLOB 'sqlite_*' ORDER BY name"
            postMessage({ schema: db.exec(query)[0]?.values ?? [] })
          } else {
            const query = 'SELECT * FROM "' + w.table.replaceAll('"', '""') + '" LIMIT 100'
            postMessage({ results: db.exec(query) })
          }
          return
        }
        const results = db.exec(w.files[w.active])
        const bytes = db.export()
        if (bytes.length > MAX_DATABASE_BYTES) throw Error('Database exceeds 8 MB.')
        postMessage({ results, db: bytes })
      } finally {
        db.close()
      }
    } else {
      const base = location.origin + '/runtime/'
      const mod: { loadPyodide: typeof loadPyodide } = await import(
        /* @vite-ignore */ base + 'pyodide.mjs'
      )
      let lines = 0
      const write = (text: string) => {
        if (lines++ < 2000) postMessage({ text: text.slice(0, 8192) })
        else if (lines === 2001) postMessage({ text: 'Output truncated at 2,000 lines.' })
      }
      const py = await mod.loadPyodide({
        indexURL: base,
        stdout: write,
        stderr: write,
      })
      py.FS.mkdir('/project')
      py.FS.chdir('/project')
      for (const [path, body] of Object.entries(w.files)) {
        if (path.includes('/')) py.FS.mkdirTree(path.slice(0, path.lastIndexOf('/')))
        if (!path.endsWith('/')) py.FS.writeFile(path, body)
      }
      py.globals.set('__file__', '/project/' + w.active)
      // Use the script directory first, as Python does for a script invocation.
      // Keep the workspace root available for project-level modules and data.
      py.runPython(`import sys, os
sys.argv = [__file__]
sys.path[:0] = list(dict.fromkeys([os.path.dirname(__file__), '/project']))`)
      await py.runPythonAsync(w.files[w.active], { filename: w.active })
      postMessage({ done: true })
    }
  } catch (e) {
    postMessage({ error: String(e) })
  }
}
