import initSQL from 'sql.js'
import sqlUrl from 'sql.js/dist/sql-wasm.wasm?url'
import { archive, unpack, MAX_ARCHIVE_BYTES, type Workspace } from '../model'

// Never install a partially unpacked project. Check SQLite itself after the cheap
// size and signature checks, without executing a script from the project.
async function restore(file: File) {
  if (file.size > MAX_ARCHIVE_BYTES) throw Error('Archive too large.')
  const w = unpack(
    new Uint8Array(await file.arrayBuffer()),
    file.name.replace(/\.zip$/i, '') || 'import',
  )
  if (w.db) {
    const SQL = await initSQL({ locateFile: () => sqlUrl })
    const db = new SQL.Database(w.db)
    try {
      if (db.exec('PRAGMA quick_check(1)')[0]?.values[0]?.[0] !== 'ok') throw Error()
    } catch {
      throw Error('Invalid database. SQLite could not verify this backup.')
    } finally {
      db.close()
    }
  }
  return w
}

self.onmessage = async ({ data }: MessageEvent<Workspace | File>) => {
  try {
    if (data instanceof File) postMessage({ value: await restore(data) })
    else postMessage({ value: new Blob([Uint8Array.from(archive(data))], { type: 'application/zip' }) })
  } catch (error) {
    postMessage({ error: error instanceof Error ? error.message : String(error) })
  }
}
