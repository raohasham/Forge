import { useEffect, useRef, useState } from 'react'
import { save } from './store'
import type { Workspace } from './model'

export function useWorkspace(initial: Workspace) {
  const [w, set] = useState(initial)
  const current = useRef(initial)
  const revision = useRef(initial.revision)
  const saved = useRef(initial)
  const queue = useRef(Promise.resolve())
  const [status, show] = useState('Saved locally')
  function update(next: Workspace) {
    current.current = next
    set(next)
    show('Saving…')
  }
  function flush() {
    const task = queue.current.then(async () => {
      const next = current.current
      if (saved.current === next) return
      revision.current = await save({ ...next, revision: revision.current })
      saved.current = next
      if (current.current === next) show('Saved locally')
    })
    queue.current = task.catch((e) => show('Unsaved — ' + e.message))
    return task
  }
  useEffect(() => {
    const timer = setTimeout(() => void flush().catch(() => {}), 180)
    return () => clearTimeout(timer)
  }, [w])
  useEffect(() => {
    function leave(e: BeforeUnloadEvent) {
      if (current.current !== saved.current) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    function hide() {
      if (document.hidden) void flush().catch(() => {})
    }
    window.addEventListener('beforeunload', leave)
    document.addEventListener('visibilitychange', hide)
    return () => {
      window.removeEventListener('beforeunload', leave)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [])
  return { w, current, update, status, flush }
}
