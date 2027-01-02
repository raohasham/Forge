import { Component, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  Atom,
  File,
  FileCode2,
  Hash,
  Braces,
  FileText,
  ChevronsUpDown,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  X,
  Ellipsis,
  Database,
} from 'lucide-react'
import { ext, leaf, type Workspace } from '../model'

export type Icon = typeof Atom
export function Tool({
  title,
  icon: I,
  run,
  active = false,
  size = 17,
}: {
  title: string
  icon: Icon
  run: () => void
  active?: boolean
  size?: number
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      className={'tool' + (active ? ' active' : '')}
      onClick={run}
    >
      <I size={size} />
    </button>
  )
}
export function FileIcon({ path }: { path: string }) {
  switch (ext(path)) {
    case 'tsx':
    case 'jsx':
      return <Atom size={16} color="#53c8ec" />
    case 'ts':
    case 'js':
      return (
        <strong className="filetype" style={{ color: ext(path) === 'js' ? '#ffce61' : '#6baaff' }}>
          {ext(path).toUpperCase()}
        </strong>
      )
    case 'css':
      return <Hash size={16} color="#ba92ff" strokeWidth={2.4} />
    case 'json':
      return <Braces size={15} color="#e4c16c" />
    case 'html':
      return <strong style={{ color: '#ff8863', fontSize: 14 }}>&lt;&gt;</strong>
    case 'md':
      return <FileText size={15} color="#83b6ff" />
    case 'py':
      return <FileCode2 size={15} color="#edc35c" />
    case 'sql':
      return <Database size={15} color="#75dbc2" />
    default:
      return <File size={15} />
  }
}

export function Tree({
  w,
  open,
  menu,
}: {
  w: Workspace
  open: (p: string) => void
  menu: (p: string) => void
}) {
  const [closed, set] = useState<string[]>([])
  useEffect(() => {
    set((paths) => paths.filter((dir) => !w.active.startsWith(dir)))
  }, [w.active])
  function branch(prefix: string, depth: number): ReactNode {
    const paths = Object.keys(w.files).filter((p) => p.startsWith(prefix) && p !== prefix)
    const children = [
      ...new Set(
        paths.map((p) => {
          const end = p.indexOf('/', prefix.length)
          return end < 0 ? p : p.slice(0, end + 1)
        }),
      ),
    ].sort((a, b) => Number(b.endsWith('/')) - Number(a.endsWith('/')) || leaf(a).localeCompare(leaf(b)))
    return children.map((p) => {
      const dir = p.endsWith('/'),
        show = !closed.includes(p)
      const Caret = show ? ChevronDown : ChevronRight
      const Dir = show ? FolderOpen : Folder
      return (
        <div key={p}>
          <div
            className={'row ' + (p === w.active ? 'selected' : '')}
            onContextMenu={(e) => {
              e.preventDefault()
              menu(p)
            }}
          >
            <button
              title={p}
              style={{ paddingLeft: depth * 15 + (dir ? 12 : 31) }}
              onClick={() =>
                dir ? set(show ? [...closed, p] : closed.filter((x) => x !== p)) : open(p)
              }
            >
              {dir ? (
                <>
                  <Caret size={14} />
                  <Dir size={16} color="#8faacf" fill="#49618066" />
                </>
              ) : (
                <FileIcon path={p} />
              )}
              <span>{p.slice(prefix.length).replace(/\/$/, '')}</span>
            </button>
            <Tool title={'Actions for ' + p} icon={Ellipsis} run={() => menu(p)} />
          </div>
          {dir && show && branch(p, depth + 1)}
        </div>
      )
    })
  }
  return <>{branch('', 0)}</>
}

export function Dialog({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const d = ref.current!
    d.showModal()
    d.querySelector('input')?.focus()
    return () => d.close()
  }, [])
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div>
        <div className="bar">
          <h2>{title}</h2>
          <Tool title="Close dialog" icon={X} run={close} />
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function Grip({ vertical = false, move }: { vertical?: boolean; move: (delta: number) => void }) {
  return (
    <div
      className={'grip ' + (vertical ? 'horizontal' : '')}
      role="separator"
      tabIndex={0}
      aria-label={vertical ? 'Resize bottom panel' : 'Resize pane'}
      aria-orientation={vertical ? 'horizontal' : 'vertical'}
      onKeyDown={(e) => {
        if (e.key.startsWith('Arrow')) move(['ArrowUp', 'ArrowLeft'].includes(e.key) ? -15 : 15)
      }}
      onPointerDown={(e) => {
        const start = vertical ? e.clientY : e.clientX
        const target = e.currentTarget
        target.setPointerCapture(e.pointerId)
        target.onpointermove = (ev) => move((vertical ? ev.clientY : ev.clientX) - start)
        target.onlostpointercapture = () => {
          target.onpointermove = null
        }
      }}
    />
  )
}
export function Select({
  value,
  options,
  change,
}: {
  value: string
  options: string[]
  change: (s: string) => void
}) {
  return (
    <label className="select">
      <select value={value} onChange={(e) => change(e.target.value)}>
        {options.map((item) => (
          <option key={item}>{item}</option>
        ))}
      </select>
      <ChevronsUpDown size={14} />
    </label>
  )
}

// A lost connection during a dynamic import must leave the rest of the IDE,
// including the user's unsaved work and export controls, mounted.
export class Feature extends Component<{ name: string; close?: () => void; children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    const { name, close, children } = this.props
    const message = this.state.failed
      ? name + ' is unavailable. Save your changes, reconnect and reload Forge.'
      : 'Opening ' + name + '…'
    const fallback = close ? (
      <Dialog title={name} close={close}>
        <div className="inset">{message}</div>
      </Dialog>
    ) : (
      <div className="empty inset">{message}</div>
    )
    if (this.state.failed) return fallback
    return <Suspense fallback={fallback}>{children}</Suspense>
  }
}
