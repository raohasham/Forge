import { useEffect, useState } from 'react'
import { Dialog, Tool } from './common'
import { Diff } from './Editor'
import { GitCommitHorizontal, FileDiff } from 'lucide-react'
import type { Files, Workspace } from '../model'
import { commit, read, log } from '../runtime/git'

export default function Source({
  w,
  restore,
  open,
  error,
}: {
  w: Workspace
  restore: (files: Files) => void
  open: (path: string) => void
  error: (e: unknown) => void
}) {
  const [items, set] = useState<Awaited<ReturnType<typeof log>>>([])
  const [base, update] = useState<Files>({})
  const [busy, lock] = useState(true)
  const [diff, compare] = useState('')
  const [message, input] = useState('')
  async function refresh() {
    const list = await log(w.id)
    update(list.length ? await read(w.id, list[0].oid) : {})
    set(list)
    lock(false)
  }
  useEffect(() => {
    refresh().catch(error)
  }, [])
  const changed = [...new Set([...Object.keys(base), ...Object.keys(w.files)])].filter(
    (path) => !path.endsWith('/') && w.files[path] !== base[path],
  )
  return (
    <div className="inset">
      <input
        aria-label="Commit message"
        placeholder="Commit message"
        value={message}
        onChange={(e) => input(e.target.value)}
      />
      <button
        className="primary full"
        disabled={busy || !message.trim() || !changed.length}
        onClick={async () => {
          lock(true)
          try {
            await commit(w.id, w.files, message.trim())
            input('')
            await refresh()
          } catch (e) {
            error(e)
          } finally {
            lock(false)
          }
        }}
      >
        Commit all to main
      </button>
      <h4>{busy ? 'Reading Git…' : changed.length + (changed.length === 1 ? ' change' : ' changes')}</h4>
      {changed.map((p) => (
        <div className="change" key={p}>
          <button className="result" disabled={!Object.hasOwn(w.files, p)} onClick={() => open(p)}>
            <span>{p}</span>
            <b>{base[p] == null ? 'A' : w.files[p] == null ? 'D' : 'M'}</b>
          </button>
          <Tool title={'Compare ' + p} icon={FileDiff} run={() => compare(p)} size={16} />
        </div>
      ))}
      {diff && (
        <Dialog title={'HEAD → ' + diff} close={() => compare('')}>
          <Diff path={diff} before={base[diff] ?? ''} after={w.files[diff] ?? ''} />
        </Dialog>
      )}
      <h4>Local commits</h4>
      {items.map((item) => (
        <button
          className="result"
          key={item.oid}
          title="Restore committed files"
          onClick={() => read(w.id, item.oid).then(restore).catch(error)}
        >
          <GitCommitHorizontal size={16} />
          <span>
            {item.message}
            <small>{item.oid.slice(0, 7)}</small>
          </span>
        </button>
      ))}
      <p>Commits include all text files in this workspace. Stored in this browser only.</p>
    </div>
  )
}
