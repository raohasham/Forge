import { useEffect, useState } from 'react'
import Compute from './compute.worker?worker'

type Catalog = { db: Uint8Array; schema: [string, string][]; error?: string }

// Inspect the saved bytes only while the database panel is open. A late reply
// from a previous snapshot must never populate the current workspace.
export function useSchema(db?: Uint8Array) {
  const [catalog, set] = useState<Catalog>()
  useEffect(() => {
    if (!db) {
      set(undefined)
      return
    }
    const worker = new Compute()
    function close() {
      clearTimeout(timer)
      worker.terminate()
    }
    function fail() {
      close()
      set({ db: db!, schema: [], error: 'Could not read the SQLite schema. Reopen Database to retry.' })
    }
    const timer = setTimeout(fail, 30000)
    worker.onerror = fail
    worker.onmessage = ({ data }) => {
      if (data.error) return fail()
      close()
      set({ db, schema: data.schema })
    }
    worker.postMessage({ inspect: 'schema', db })
    return close
  }, [db])
  return catalog?.db === db ? catalog : undefined
}
