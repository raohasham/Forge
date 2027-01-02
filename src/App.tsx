import { lazy, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Files as FilesIcon,
  Search,
  History,
  GitBranch,
  Database,
  Settings,
  Play,
  Square,
  ChevronDown,
  ChevronRight,
  PanelBottom,
  PanelLeft,
  PanelRight,
  FolderPlus,
  FilePlus2,
  FileCode2,
  Ellipsis,
  RotateCw,
  Maximize,
  Minimize,
  Monitor,
  Smartphone,
  Tablet,
  Globe,
  X,
  Plus,
  Terminal,
  Trash2,
  Download,
  Upload,
  Check,
  Command,
  CircleAlert,
  TriangleAlert,
  HardDrive,
  GitFork,
  Keyboard,
  SquareTerminal,
  Layers,
  Code2,
  TextCursorInput,
  ArrowRight,
  Table2,
  Copy,
  BookOpen,
  PanelTop,
  CheckCheck,
  UsersRound,
} from 'lucide-react'
import {
  leaf,
  folder,
  language,
  changePath,
  validateLayout,
  contentProblem,
  type Files,
  type Workspace,
} from './model'
import { backup } from './runtime/backup'
import { capture, save, snapshots, getProject, type Snapshot } from './store'
import { starter, templates } from './templates'
import { useWorkspace } from './workspace'
import { useRuntime, type Tab } from './runtime/useRuntime'
import { useSchema } from './runtime/useSchema'
import { Feature, FileIcon, Dialog, Tool, Tree, Grip, Select, type Icon } from './ui/common'

const Editor = lazy(() => import('./ui/Editor'))
const Source = lazy(() => import('./ui/Source'))
const Pair = lazy(() => import('./ui/Pair'))
const panels = { Explorer: FilesIcon, Search, 'Source control': GitFork, History, Database }
type Panel = keyof typeof panels
type Action = [string, Icon, () => unknown, string?]
type Modal = {
  title: string
  actions?: Action[]
  input?: string
  accept?: (value: string) => unknown
  submit?: string
  content?: ReactNode
  kind?: boolean
  filter?: boolean
}
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))
const defaults = { size: 14, wrap: false, side: 218, bottom: 216, preview: 36 }
function prefs() {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem('prefs') || '{}') } as typeof defaults
  } catch {
    return defaults
  }
}

export default function App({
  current: initial,
  projects,
  initial: first,
}: {
  current: Workspace
  projects: Pick<Workspace, 'name' | 'id'>[]
  initial: boolean
}) {
  const { w, current, update, status, flush, problem } = useWorkspace(initial)
  const [panel, setPanel] = useState<Panel>('Explorer')
  const [settings, configure] = useState(prefs)
  const [mobile, setMobile] = useState(window.innerWidth < 850)
  const [side, left] = useState(window.innerWidth >= 1030)
  const catalog = useSchema(side && panel === 'Database' ? w.db : undefined)
  const [bottom, down] = useState(true)
  const [preview, right] = useState(first && window.innerWidth >= 850)
  const [expanded, expand] = useState(false)
  const [device, deviceSet] = useState(0)
  const [query, search] = useState('')
  const [history, list] = useState<Snapshot[]>([])
  const [modal, dialog] = useState<Modal | null>(null)
  const [pair, setPair] = useState<{ path: string; source: string }>()
  const [text, input] = useState('')
  const [choice, choose] = useState(0)
  const [kind, template] = useState<string>(templates[0])
  const [notice, toast] = useState('')
  const [position, positionSet] = useState('Ln 1, Col 1')
  const [jump, go] = useState<{ path: string; line?: number }>()
  const [online, network] = useState(navigator.onLine)
  const [ready, cached] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const searchBox = useRef<HTMLInputElement>(null)
  const activeTab = useRef<HTMLDivElement>(null)
  const currentChoice = useRef<HTMLButtonElement>(null)
  const error = (e: unknown) => toast(e instanceof Error ? e.message : String(e))
  const rt = useRuntime({
    current,
    initial: first,
    update,
    error,
    open,
    showBottom: () => {
      down(true)
      if (mobile) right(false)
    },
    showPreview: () => right(true),
  })
  const width = mobile ? '100%' : settings.preview + '%'
  function ask(m: Modal) {
    choose(0)
    input(m.input ?? '')
    dialog(m)
  }
  function hide() {
    dialog(null)
  }
  function pairFile() {
    const path = current.current.active
    setPair({ path, source: current.current.files[path] ?? '' })
  }
  async function applyDraft(value: string) {
    if (!pair || value === pair.source) return
    await flush()
    const before = current.current
    if (before.files[pair.path] !== pair.source)
      throw Error('The original file changed. Download the draft before leaving.')
    await capture(before, 'Before pair editing ' + pair.path)
    rt.stop()
    right(false)
    edit(pair.path, value)
    await flush()
    toast('Shared draft applied. Review changes before running.')
  }
  async function perform(fn: () => unknown) {
    try {
      await fn()
    } catch (e) {
      error(e)
    }
  }
  function show(p: Panel) {
    left(true)
    setPanel(p)
    if (p === 'Search') {
      searchBox.current?.focus()
      searchBox.current?.select()
    }
    if (p === 'History') void perform(refresh)
  }
  function focusCode() {
    if (mobile) {
      left(false)
      right(false)
    }
    expand(false)
  }
  function open(path: string, line?: number) {
    const project = current.current
    update({
      ...project,
      active: path,
      tabs: project.tabs.includes(path) ? project.tabs : [...project.tabs, path],
    })
    go({ path, line })
    focusCode()
  }
  function close(path: string) {
    const tabs = w.tabs.filter((p) => p !== path)
    update({ ...w, tabs, active: path === w.active ? tabs.at(-1) || '' : w.active })
  }
  function edit(path: string, value: string) {
    const state = current.current
    if (state.files[path] !== value && Object.hasOwn(state.files, path))
      update({ ...state, files: { ...state.files, [path]: value } })
  }
  function file(dir = false, from = '', prefix = '') {
    ask({
      title: from ? 'Rename or move' : dir ? 'New folder' : 'New file',
      input: from.replace(/\/$/, '') || prefix,
      submit: from ? 'Rename' : 'Create',
      accept: (s) => {
        const name = s.trim()
        if (!dir && name.endsWith('/')) throw Error('Enter a path ending in a file name.')
        const next = changePath(current.current, from, dir ? name.replace(/\/$/, '') + '/' : name)
        update(next)
        show('Explorer')
        if (next.active && (!dir || from)) {
          go({ path: next.active })
          focusCode()
        }
      },
    })
  }
  function options(path: string) {
    const dir = path.endsWith('/')
    const actions: Action[] = [
      ['Rename or move', TextCursorInput, () => file(dir, path)],
      ['Copy path', Copy, () => navigator.clipboard.writeText(path)],
      [
        'Delete',
        Trash2,
        () =>
          ask({
            title: 'Delete ' + path + '?',
            content: <p>A recovery snapshot will be saved before deletion.</p>,
            submit: 'Delete',
            accept: async () => {
              await capture(w, 'Before deleting ' + path)
              update(changePath(current.current, path, null))
            },
          }),
      ],
    ]
    if (dir)
      actions.unshift(
        ['New file here', FilePlus2, () => file(false, '', path)],
        ['New folder here', FolderPlus, () => file(true, '', path)],
      )
    ask({ title: path, actions })
  }
  function newQuery() {
    const roots = new Set(Object.keys(w.files).map((path) => path.split('/')[0]))
    let name = 'query.sql'
    for (let n = 2; roots.has(name); n++) name = 'query-' + n + '.sql'
    file(false, '', name)
  }
  async function switchTo(next: Workspace | Pick<Workspace, 'id' | 'name'>, fresh = false) {
    await flush()
    if (fresh && 'files' in next) await save(next)
    else await getProject(next.id)
    localStorage.setItem('current', next.id)
    sessionStorage.setItem('current', next.id)
    if (fresh && next === created.current) sessionStorage.setItem('start', next.id)
    location.reload()
  }
  const created = useRef<Workspace | null>(null)
  function create() {
    ask({
      title: 'New workspace',
      input: 'my-project',
      kind: true,
      submit: 'Create workspace',
      accept: (value) => {
        const project = starter(value, kindRef.current)
        if (kindRef.current === templates[0] || kindRef.current === templates[1])
          created.current = project
        return switchTo(project, true)
      },
    })
  }
  const kindRef = useRef(kind)
  kindRef.current = kind
  function downloadBlob(blob: Blob, filename: string) {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = filename
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 5000)
  }
  async function download() {
    // A stale tab may have changes that only exist in memory.
    const work = current.current
    const issue = contentProblem(work.files)
    if (!issue) return downloadBlob(await backup(work), work.name + '.zip')
    const actions: Action[] = []
    if (issue.path) {
      const path = issue.path
      actions.push(
        ['Open affected file', FileCode2, () => open(path)],
        [
          'Download affected file',
          Download,
          () =>
            downloadBlob(new Blob([work.files[path]], { type: 'text/plain;charset=utf-8' }), leaf(path)),
        ],
      )
    }
    actions.push([
      'Download all files as JSON',
      Download,
      () =>
        downloadBlob(
          new Blob([JSON.stringify(work.files)], { type: 'application/json' }),
          work.name + '-files.json',
        ),
    ])
    const db = work.db
    if (db)
      actions.push([
        'Download SQLite database',
        Download,
        () =>
          downloadBlob(
            new Blob([Uint8Array.from(db)], { type: 'application/vnd.sqlite3' }),
            work.name + '.sqlite',
          ),
      ])
    ask({
      title: 'Recover draft',
      content: (
        <p>
          {issue.message} ZIP export will resume once your files meet the limits. The JSON file contains
          the full text of each file by path.{db && ' Save SQLite data separately.'}
        </p>
      ),
      actions,
    })
  }
  function workspace() {
    ask({
      title: 'Workspaces',
      actions: [
        ...projects.map(
          (p) =>
            [
              p.id === w.id ? w.name : p.name,
              p.id === w.id ? Check : Layers,
              () => (p.id === w.id ? undefined : switchTo(p)),
            ] as Action,
        ),
        ['New workspace', Plus, create],
        [
          'Rename workspace',
          TextCursorInput,
          () =>
            ask({
              title: 'Rename workspace',
              input: w.name,
              submit: 'Rename',
              accept: (name) => {
                update({ ...w, name })
              },
            }),
        ],
        ['Import ZIP', Upload, () => picker.current?.click()],
        ['Export ZIP', Download, download],
      ],
    })
  }
  async function refresh() {
    list(await snapshots(w.id))
  }
  function snapshot() {
    ask({
      title: 'Save snapshot',
      input: 'Snapshot ' + (history.length + 1),
      submit: 'Save snapshot',
      accept: async (label) => {
        await capture(w, label)
        await refresh()
        toast('Snapshot saved')
      },
    })
  }
  function restore(files: Files, snap?: Workspace) {
    ask({
      title: 'Restore workspace?',
      content: (
        <p>
          Current files will be backed up in History. Run code again after reviewing the restored files.
        </p>
      ),
      submit: 'Restore',
      accept: async () => {
        validateLayout(files)
        await capture(w, 'Before restore')
        rt.stop()
        const active = snap?.active ?? Object.keys(files).find((p) => !p.endsWith('/')) ?? ''
        update({
          ...w,
          files,
          db: snap ? snap.db : w.db,
          active,
          tabs: snap?.tabs ?? (active ? [active] : []),
        })
        show('Explorer')
        right(false)
      },
    })
  }
  function shortcuts() {
    ask({
      title: 'Keyboard shortcuts',
      content: (
        <div className="shortcuts">
          {[
            ['Commands', 'Ctrl K'],
            ['Open file', 'Ctrl P'],
            ['Save', 'Ctrl S'],
            ['Run', 'Ctrl Enter'],
            ['Toggle explorer', 'Ctrl B'],
            ['Terminal', 'Ctrl `'],
            ['Find in workspace', 'Ctrl Shift F'],
          ].map(([cmd, key]) => (
            <div key={cmd}>
              {cmd}
              <kbd>{key}</kbd>
            </div>
          ))}
        </div>
      ),
    })
  }
  function preferences() {
    ask({
      title: 'Settings',
      actions: [
        [
          'Editor font size · ' + settings.size + ' px',
          Code2,
          () =>
            ask({
              title: 'Font size (11 – 24)',
              input: String(settings.size),
              submit: 'Apply',
              accept: (s) => {
                if (!Number.isInteger(+s) || +s < 11 || +s > 24)
                  throw Error('Choose a size from 11 to 24.')
                configure({ ...settings, size: +s })
              },
            }),
        ],
        [
          settings.wrap ? 'Disable word wrap' : 'Enable word wrap',
          BookOpen,
          () => configure({ ...settings, wrap: !settings.wrap }),
        ],
        [
          'Reset layout',
          PanelTop,
          () => {
            configure(defaults)
            left(!mobile)
            down(true)
            right(!mobile)
            expand(false)
          },
        ],
        ['Keyboard shortcuts', Keyboard, shortcuts],
        [
          'Storage & runtime',
          HardDrive,
          async () => {
            const usage = await navigator.storage?.estimate()
            const mb = (n = 0) => (n / 1048576).toFixed(1) + ' MB'
            ask({
              title: 'Storage & runtime',
              content: (
                <p>
                  {Object.keys(w.files).filter((p) => !p.endsWith('/')).length} files ·{' '}
                  {mb(new Blob(Object.values(w.files)).size)} of text · {mb(w.db?.length)} SQLite
                  <br />
                  {usage && (
                    <>
                      Site storage · {mb(usage.usage)} of {mb(usage.quota)}
                      <br />
                    </>
                  )}
                  {rt.node
                    ? 'Node.js shell running'
                    : rt.busy
                      ? 'Running'
                      : rt.live
                        ? 'Live preview enabled'
                        : 'Idle'}{' '}
                  · {crossOriginIsolated ? 'Cross-origin isolated' : 'Isolation unavailable'}
                  <br />
                  <br />
                  {ready ? 'Offline cache ready.' : 'Offline cache not ready.'} Files, Git history and
                  databases live in this browser. Clearing site data removes them. Export ZIP includes
                  text files and SQLite data. Run only trusted projects. Node.js requires a network
                  connection.
                </p>
              ),
            })
          },
        ],
      ],
    })
  }
  function commands(filesOnly = false) {
    const actions: Action[] = filesOnly
      ? []
      : [
          ['Run project or current script', Play, () => rt.run(), 'Ctrl ↵'],
          ['Run active file', FileCode2, rt.runFile],
          ['New file', FilePlus2, () => file()],
          ['New workspace', Plus, create],
          ['Pair editing', UsersRound, pairFile],
          ['Start Node.js shell', Terminal, rt.boot],
          ['Save snapshot', History, snapshot],
          ['Export ZIP', Download, download],
          ['Import ZIP', Upload, () => picker.current?.click()],
          ['Keyboard shortcuts', Keyboard, shortcuts],
          ['Settings', Settings, preferences],
        ]
    for (const p of Object.keys(w.files))
      if (!p.endsWith('/')) actions.push([p, FileCode2, () => open(p)])
    ask({ title: filesOnly ? 'Open file' : 'Commands and files', actions, filter: true })
  }
  function terminal() {
    down(!bottom)
    if (!bottom) {
      rt.bottom('Terminal')
      requestAnimationFrame(() => rt.shell.term.focus())
    }
  }
  function previewToggle() {
    expand(false)
    right(!preview)
  }

  useEffect(() => {
    document.title = w.name + ' — Forge'
    rt.shell.rename(w.name)
  }, [w.name])
  useEffect(() => {
    localStorage.setItem('prefs', JSON.stringify(settings))
  }, [settings])
  useEffect(() => {
    activeTab.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [w.active])
  useEffect(() => {
    let last = window.innerWidth
    const resize = () => {
      const width = window.innerWidth
      if (last >= 850 && width < 850) left(false)
      setMobile(width < 850)
      last = width
    }
    const change = () => network(navigator.onLine)
    window.addEventListener('resize', resize)
    window.addEventListener('online', change)
    window.addEventListener('offline', change)
    const cacheStatus = () => cached(!!navigator.serviceWorker?.controller)
    navigator.serviceWorker?.addEventListener('controllerchange', cacheStatus)
    navigator.serviceWorker?.ready.then(cacheStatus)
    return () => {
      navigator.serviceWorker?.removeEventListener('controllerchange', cacheStatus)
      window.removeEventListener('resize', resize)
      window.removeEventListener('online', change)
      window.removeEventListener('offline', change)
    }
  }, [])
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (modal || pair) return
      if (e.key === 'Escape') {
        expand(false)
        toast('')
        return
      }
      if (!(e.ctrlKey || e.metaKey)) return
      switch (e.key.toLowerCase()) {
        case 's':
          void perform(flush)
          break
        case 'k':
          commands()
          break
        case 'p':
          commands(true)
          break
        case 'b':
          left(!side)
          break
        case 'enter':
          if (!rt.busy) void rt.run()
          break
        case '`':
          terminal()
          break
        case 'f':
          if (!e.shiftKey) return
          show('Search')
          break
        default:
          return
      }
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', shortcut, true)
    return () => window.removeEventListener('keydown', shortcut, true)
  })
  const matches = modal?.actions?.filter(
    ([label]) => !modal.filter || label.toLowerCase().includes(text.toLowerCase()),
  )
  useEffect(() => {
    currentChoice.current?.scrollIntoView({ block: 'nearest' })
  }, [choice, text])
  const sideWidth = mobile ? Math.min(275, innerWidth - 55) : Math.min(settings.side, innerWidth * 0.24)
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => toast(''), 5500)
    return () => clearTimeout(timer)
  }, [notice])
  const failed = status.startsWith('Unsaved')
  const runMenu: Action[] = [
    ['Run current project', Play, () => rt.run()],
    ['Run active file', FileCode2, rt.runFile],
    ['Start Node.js shell', Terminal, rt.boot],
    ['Stop all runtimes', Square, rt.stop],
  ]
  return (
    <>
      <header className="top">
        <div className="brand">
          <img src="/forge.svg" alt="" />
          Forge
        </div>
        <div className="divider" />
        <button className="project" onClick={workspace}>
          <span>{w.name}</span>
          <ChevronDown size={15} />
        </button>
        <button className="command" onClick={() => commands()}>
          <Search size={15} />
          <span>Search files and commands</span>
          <kbd>
            <Command size={11} /> K
          </kbd>
        </button>
        <div className="spacer" />
        <div className="layouts">
          <Tool title="Toggle sidebar" icon={PanelLeft} run={() => left(!side)} active={side} />
          <Tool title="Toggle terminal" icon={PanelBottom} run={terminal} active={bottom} />
          <Tool title="Toggle preview" icon={PanelRight} run={previewToggle} active={preview} />
        </div>
        <div className="divider" />
        <div className="run">
          <button onClick={() => (rt.node || rt.busy ? rt.stop() : rt.run())}>
            {rt.busy || rt.node ? (
              <>
                <Square size={12} fill="currentColor" />
                Stop
              </>
            ) : (
              <>
                <Play size={14} fill="currentColor" />
                Run
              </>
            )}
          </button>
          <Tool
            title="Run options"
            icon={ChevronDown}
            run={() => ask({ title: 'Run options', actions: runMenu })}
            size={14}
          />
        </div>
      </header>
      {problem && (
        <div className="recovery" role="alert">
          <TriangleAlert size={16} />
          <span>
            <strong>ZIP export paused.</strong> {problem.message}
          </span>
          <button onClick={() => void perform(download)}>Recover draft</button>
        </div>
      )}
      <div className={'work ' + (expanded ? 'fullscreen' : '')}>
        <nav className="rail">
          {Object.entries(panels).map(([p, I]) => (
            <Tool
              key={p}
              title={p}
              icon={I}
              run={() => (side && p === panel ? left(false) : show(p as Panel))}
              active={side && p === panel}
              size={21}
            />
          ))}
          <div className="spacer" />
          <Tool title="Pair editing" icon={UsersRound} size={20} run={pairFile} />
          <Tool title="Keyboard shortcuts" icon={Keyboard} size={20} run={shortcuts} />
          <Tool title="Settings" icon={Settings} size={21} run={preferences} />
        </nav>
        {mobile && side && <div className="scrim" onClick={() => left(false)} />}
        {side && (
          <aside className="side" style={{ width: sideWidth }}>
            <div className="bar">
              <h3>{panel}</h3>
              {panel === 'Explorer' ? (
                <>
                  <Tool title="New file" icon={FilePlus2} size={16} run={() => file()} />
                  <Tool title="New folder" icon={FolderPlus} size={16} run={() => file(true)} />
                  <Tool title="Workspace actions" icon={Ellipsis} run={workspace} />
                </>
              ) : (
                <Tool title="Hide sidebar" icon={X} run={() => left(false)} />
              )}
            </div>
            <div className="scroll">
              {panel === 'Explorer' && (
                <details open>
                  <summary>
                    <ChevronDown size={15} />
                    <span>{w.name}</span>
                  </summary>
                  <Tree w={w} open={open} menu={options} />
                </details>
              )}
              {panel === 'Search' && (
                <div className="inset">
                  <input
                    ref={searchBox}
                    autoFocus
                    placeholder="Find in files"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                  {query && <SearchResults files={w.files} query={query} open={open} />}
                </div>
              )}
              {panel === 'History' && (
                <div className="inset">
                  <button className="primary full" onClick={snapshot}>
                    Save snapshot
                  </button>
                  <h4>Recent snapshots</h4>
                  {history.map((item) => (
                    <button
                      key={item.id}
                      className="result"
                      onClick={() => restore(item.workspace.files, item.workspace)}
                    >
                      <History size={15} />
                      <span>
                        {item.label}
                        <small>{new Date(item.time).toLocaleString()}</small>
                      </span>
                    </button>
                  ))}
                  <p>Restore files and SQLite data from the last 20 snapshots.</p>
                </div>
              )}
              {panel === 'Source control' && (
                <Feature name="Source control">
                  <Source w={w} restore={restore} error={error} open={open} />
                </Feature>
              )}
              {panel === 'Database' && (
                <div className="inset">
                  <button className="primary full" onClick={newQuery}>
                    New SQL file
                  </button>
                  <h4>Workspace SQLite</h4>
                  <p>
                    {w.db
                      ? w.db.length.toLocaleString() + ' bytes stored locally.'
                      : 'Run a .sql file to create your database.'}
                  </p>
                  {w.db && !catalog && <p>Reading schema…</p>}
                  {catalog && !catalog.schema.length && (
                    <p>{catalog.error ?? 'No tables or views yet.'}</p>
                  )}
                  {catalog?.schema.map(([name, type]) => (
                    <button
                      key={name}
                      className="result"
                      disabled={rt.busy || rt.node}
                      title={'Show up to 100 rows from ' + name}
                      onClick={() => {
                        if (mobile) left(false)
                        rt.browse(name)
                      }}
                    >
                      <Table2 size={16} />
                      <span>
                        {name} · {type}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button className="local" title={status} onClick={() => void perform(flush)}>
              <HardDrive size={15} />
              {failed ? 'Unsaved changes' : status}
              {!failed && status === 'Saved locally' && <CheckCheck size={15} />}
            </button>
            {!mobile && (
              <Grip move={(d) => configure({ ...settings, side: clamp(sideWidth + d, 160, 420) })} />
            )}
          </aside>
        )}
        <main className="center" style={{ display: mobile && preview ? 'none' : undefined }}>
          <div className="tabs">
            <div className="tablist">
              {w.tabs.map((p) => (
                <div
                  className={'filetab ' + (w.active === p ? 'current' : '')}
                  key={p}
                  ref={p === w.active ? activeTab : null}
                >
                  <button title={p} onClick={() => open(p)}>
                    <FileIcon path={p} />
                    {leaf(p)}
                  </button>
                  <Tool title={'Close ' + p} icon={X} size={14} run={() => close(p)} />
                </div>
              ))}
            </div>
            <Tool title="More editor actions" icon={Ellipsis} run={() => commands()} />
          </div>
          {w.active && (
            <div className="crumbs">
              {folder(w.active)
                .split('/')
                .filter(Boolean)
                .map((p, i) => (
                  <span key={i}>
                    {p}
                    <ChevronRight size={13} />
                  </span>
                ))}
              <FileIcon path={w.active} />
              {leaf(w.active)}
            </div>
          )}
          <div className="code">
            <Feature name="Editor">
              <Editor
                w={w}
                change={edit}
                position={positionSet}
                size={settings.size}
                wrap={settings.wrap}
                jump={jump}
              />
            </Feature>
            {!w.active && (
              <div className="empty overlay">
                <img src="/forge.svg" width={44} alt="" />
                <button onClick={() => commands(true)}>Open file &nbsp; Ctrl P</button>
                <button onClick={() => file()}>
                  New file <Plus size={15} />
                </button>
              </div>
            )}
          </div>
          <div className="bottom" style={{ height: settings.bottom, display: bottom ? 'flex' : 'none' }}>
            <Grip
              vertical
              move={(d) =>
                configure({ ...settings, bottom: clamp(settings.bottom - d, 110, innerHeight * 0.64) })
              }
            />
            <div className="bar">
              {(
                [
                  'Terminal',
                  'Console',
                  'Problems',
                  ...(rt.results.length || rt.tab === 'Results' ? ['Results'] : []),
                ] as Tab[]
              ).map((t) => (
                <button
                  key={t}
                  aria-label={t}
                  className={'label ' + (rt.tab === t ? 'selected' : '')}
                  onClick={() => rt.bottom(t)}
                >
                  {t}
                  {t === 'Problems' && <small>{rt.problem ? 1 : 0}</small>}
                  {t === 'Console' && rt.logs.length > 0 && <small>{rt.logs.length}</small>}
                </button>
              ))}
              <div className="spacer" />
              {rt.node && (
                <Tool
                  title="Pull Node.js files into workspace"
                  icon={Download}
                  run={() => void perform(async () => restore(await rt.shell.pull()))}
                />
              )}
              <Tool
                title="Shell options"
                icon={Plus}
                run={() =>
                  ask({
                    title: 'Terminal',
                    actions: [
                      ['Start Node.js shell', Terminal, rt.boot],
                      [
                        'Forge shell help',
                        SquareTerminal,
                        () => {
                          rt.bottom('Terminal')
                          rt.shell.term.input('help\r')
                        },
                      ],
                    ],
                  })
                }
              />
              <Tool title="Clear terminal" icon={Trash2} size={15} run={() => rt.shell.clear()} />
              <Tool title="Close panel" icon={X} run={() => down(false)} />
            </div>
            <div
              className="term-host"
              ref={rt.term}
              style={{ display: rt.tab === 'Terminal' ? 'block' : 'none' }}
            />
            {rt.tab !== 'Terminal' && (
              <div className="output scroll">
                {rt.tab === 'Console'
                  ? rt.logs.join('\n') || 'No console output.'
                  : rt.tab === 'Problems'
                    ? rt.problem || 'No runtime or build errors.'
                    : rt.results.length
                      ? rt.results.map(({ columns, values }, i) => (
                          <table key={i}>
                            <thead>
                              <tr>
                                {columns.map((c, j) => (
                                  <th key={j}>{c}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {values.slice(0, 500).map((row, j) => (
                                <tr key={j}>
                                  {row.map((v, k) => (
                                    <td key={k}>{String(v)}</td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                            <caption>
                              {values.length} rows {values.length > 500 ? '(first 500 shown)' : ''}
                            </caption>
                          </table>
                        ))
                      : 'Query executed successfully.'}
              </div>
            )}
          </div>
        </main>
        <section
          className="preview"
          style={{ width: expanded ? '100%' : width, display: preview ? 'flex' : 'none' }}
        >
          {!expanded && !mobile && (
            <Grip
              move={(d) =>
                configure({
                  ...settings,
                  preview: clamp(settings.preview - (d * 100) / innerWidth, 23, 55),
                })
              }
            />
          )}
          <div className="bar">
            <Globe size={16} />
            Preview
            {(rt.html || rt.url) && <i className={rt.problem ? 'bad' : ''} />}
            <div className="spacer" />
            {[Monitor, Tablet, Smartphone].map((I, i) => (
              <Tool
                key={i}
                title={['Desktop', 'Tablet', 'Phone'][i]}
                icon={I}
                active={device === i}
                run={() => deviceSet(i)}
                size={16}
              />
            ))}
            <div className="divider" />
            <Tool
              title={expanded ? 'Restore preview' : 'Expand preview'}
              icon={expanded ? Minimize : Maximize}
              run={() => expand(!expanded)}
              size={15}
            />
            <Tool title="Close preview" icon={X} run={previewToggle} />
          </div>
          <div className="address">
            <Tool
              title="Refresh preview"
              icon={RotateCw}
              size={15}
              run={() => (rt.url ? (rt.frame.current!.src = rt.url) : rt.refresh())}
            />
            <span>{rt.url || 'forge://' + w.name + '/' + rt.entry}</span>
            {rt.url && (
              <button
                title="Read the local HTTP response without a preview service worker"
                onClick={() =>
                  void perform(async () => {
                    const response = await rt.shell.response(rt.port.current)
                    ask({
                      title: 'GET / · HTTP ' + response.status,
                      content: <pre>{response.body}</pre>,
                    })
                  })
                }
              >
                HTTP response
              </button>
            )}
          </div>
          <div className="viewport">
            {rt.html || rt.url ? (
              <iframe
                title="Project preview"
                ref={rt.frame}
                key={rt.key}
                srcDoc={rt.url ? undefined : rt.html}
                src={rt.url || undefined}
                sandbox={rt.url ? 'allow-scripts allow-same-origin allow-forms' : 'allow-scripts'}
                style={{ maxWidth: [undefined, 768, 375][device] }}
              />
            ) : (
              <div className="empty">
                {rt.busy ? (
                  'Starting runtime…'
                ) : (
                  <button onClick={() => rt.preview()}>
                    <Play size={15} /> Start preview
                  </button>
                )}
              </div>
            )}
            {rt.problem && (
              <button className="problem" onClick={() => rt.bottom('Problems')}>
                <CircleAlert size={16} />
                <span>{rt.problem}</span>
                <ArrowRight size={15} />
              </button>
            )}
          </div>
        </section>
      </div>
      <footer>
        <button onClick={() => show('Source control')}>
          <GitBranch size={14} /> main
        </button>
        <button onClick={() => rt.bottom('Problems')}>
          <CircleAlert size={13} />
          {rt.problem ? 1 : 0} <TriangleAlert size={13} />0
        </button>
        <div className="spacer" />
        <span>{position}</span>
        <span>Spaces: 2</span>
        <span>UTF-8</span>
        <span>
          <Code2 size={14} />
          {language(w.active)}
        </span>
        <button onClick={preferences}>
          <i className={online ? '' : 'offline'} />
          {rt.node ? 'Node.js' : online ? 'Browser' : 'Offline'}
        </button>
      </footer>
      <input
        hidden
        type="file"
        accept=".zip"
        ref={picker}
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f)
            void perform(async () => {
              const imported = await backup(f)
              await switchTo(imported, true)
            })
        }}
      />
      {pair && (
        <Feature name="Pair editing" close={() => setPair(undefined)}>
          <Pair {...pair} apply={applyDraft} close={() => setPair(undefined)} download={downloadBlob} />
        </Feature>
      )}
      {modal && (
        <Dialog key={modal.title} title={modal.title} close={hide}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (modal.accept && modal.input !== undefined && !text.trim()) return
              const action = matches?.[choice]
              if (!modal.accept && !action) return
              hide()
              void perform(() => (modal.accept ? modal.accept(text.trim()) : action![2]()))
            }}
          >
            {modal.content}
            {(modal.input !== undefined || modal.filter) && (
              <input
                autoFocus
                aria-label={modal.title}
                aria-activedescendant={modal.filter && matches?.length ? 'choice-' + choice : undefined}
                placeholder="Type to search…"
                value={text}
                onChange={(e) => {
                  choose(0)
                  input(e.target.value)
                }}
                onKeyDown={(e) => {
                  if (!modal.filter || !matches?.length || e.nativeEvent.isComposing) return
                  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
                  e.preventDefault()
                  const d = e.key === 'ArrowDown' ? 1 : -1
                  choose((n) => (n + d + matches.length) % matches.length)
                }}
                maxLength={180}
              />
            )}
            {modal.kind && <Select value={kind} options={[...templates]} change={template} />}
            {modal.accept && <button className="primary full">{modal.submit}</button>}
            {matches?.map(([label, I, action, key], i) => (
              <button
                type="button"
                className="action"
                ref={modal.filter && i === choice ? currentChoice : null}
                id={'choice-' + i}
                aria-current={modal.filter && i === choice ? 'true' : undefined}
                key={i}
                onClick={() => {
                  hide()
                  void perform(action)
                }}
              >
                <I size={17} />
                <span>{label}</span>
                {key && <kbd>{key}</kbd>}
              </button>
            ))}
            {matches?.length === 0 && <p>No matching commands or files.</p>}
          </form>
        </Dialog>
      )}
      {(notice || failed) && (
        <button className="toast" role="alert" onClick={() => toast('')}>
          {notice || status}
          {notice && <X size={15} />}
        </button>
      )}
    </>
  )
}
function SearchResults({
  files,
  query,
  open,
}: {
  files: Files
  query: string
  open: (p: string, line: number) => void
}) {
  const matches: ReactNode[] = []
  for (const [p, body] of Object.entries(files)) {
    const lines = body.split('\n')
    for (let i = 0; i < lines.length && matches.length < 100; i++)
      if (lines[i].toLowerCase().includes(query.toLowerCase()))
        matches.push(
          <button className="result" key={p + ':' + i} onClick={() => open(p, i + 1)}>
            <span>
              {p}:{i + 1}
              <small>{lines[i]}</small>
            </span>
          </button>,
        )
  }
  return matches.length ? matches : <p>No results</p>
}
