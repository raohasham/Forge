import initSQL from 'sql.js'
import sqlUrl from 'sql.js/dist/sql-wasm.wasm?url'
import { MAX_DATABASE_BYTES, type Workspace } from '../model'
import type { loadPyodide } from 'pyodide'

self.onmessage = async ({ data: w }: { data: Workspace }) => {
  try {
    if (w.active.toLowerCase().endsWith('.sql')) {
      const SQL = await initSQL({ locateFile: () => sqlUrl })
      const db = new SQL.Database(w.db)
      const results = db.exec(w.files[w.active])
      const schema =
        db.exec("SELECT name, type FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name")[0]
          ?.values ?? []
      const bytes = db.export()
      if (bytes.length > MAX_DATABASE_BYTES) throw Error('Database exceeds 8 MB.')
      postMessage({ results, db: bytes, schema })
      db.close()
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
      py.runPython("import sys; sys.path.insert(0, '/project')")
      py.globals.set('__file__', '/project/' + w.active)
      await py.runPythonAsync(w.files[w.active], { filename: w.active })
      postMessage({ done: true })
    }
  } catch (e) {
    postMessage({ error: String(e) })
  }
}
