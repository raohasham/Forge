import { useEffect, useRef, useState, type RefObject } from 'react'
import type { QueryExecResult } from 'sql.js'
import { ext, type Workspace, type Files } from '../model'
import { Shell } from './shell'
import { isPage, isScript, webHome } from './web'
import Compute from './compute.worker?worker'

type Input = {
  current: RefObject<Workspace>
  initial: boolean
  update: (w: Workspace) => void
  error: (e: unknown) => void
  open: (file: string) => void
  showPreview: () => void
  showBottom: () => void
}
export type Tab = 'Terminal' | 'Console' | 'Problems' | 'Results'
export function useRuntime({ current, initial, update, error, open, showPreview, showBottom }: Input) {
  const [shell] = useState(() => new Shell(current.current.name, (cmd) => handler.current(cmd)))
  const term = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [tab, select] = useState<Tab>('Terminal')
  const [problem, issue] = useState('')
  const [logs, log] = useState<string[]>([])
  const [results, setResults] = useState<QueryExecResult[]>([])
  const [html, render] = useState('')
  const [url, server] = useState('')
  const [entry, setEntry] = useState(initial ? webHome(current.current.files) : '')
  const target = useRef(entry)
  const port = useRef(0)
  const [live, setLive] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [node, setNode] = useState(false)
  const [key, reload] = useState(0)
  const worker = useRef<Worker | null>(null)
  const counter = useRef(0)
  const handler = useRef<(cmd: string) => Promise<void>>(async () => {})
  const w = current.current
  function bottom(name: Tab) {
    select(name)
    showBottom()
  }
  function fail(e: unknown) {
    const message = e instanceof Error ? e.message : String(e)
    issue(message)
    shell.print(message, 31)
  }
  function stop() {
    worker.current?.terminate()
    worker.current = null
    counter.current++
    shell.stop()
    setBusy(false)
    setLive(false)
    target.current = ''
    setEntry('')
    server('')
    render('')
    setNode(false)
    setResults([])
    if (tab === 'Results') select('Terminal')
  }
  async function boot() {
    if (node || worker.current) return
    if (!navigator.onLine) {
      bottom('Terminal')
      fail('Node.js requires a network connection.')
      return
    }
    const run = ++counter.current
    setBusy(true)
    setLive(false)
    issue('')
    render('')
    bottom('Terminal')
    shell.print('Starting WebContainer • requires network access…', 36)
    let timeout: number | undefined
    try {
      await Promise.race([
        shell.boot(
          w.files,
          (link, num) => {
            if (!link && num !== port.current) return
            port.current = num
            server(link)
            if (link) showPreview()
          },
          () => {
            setNode(false)
            server('')
          },
        ),
        new Promise<never>((_, reject) => {
          timeout = window.setTimeout(
            () =>
              reject(Error('Node.js boot timed out. Check network and third-party cookie settings.')),
            25000,
          )
        }),
      ])
      if (run === counter.current) setNode(true)
    } catch (e) {
      if (run === counter.current) {
        shell.stop()
        fail(e)
      }
    } finally {
      clearTimeout(timeout)
      if (run === counter.current) setBusy(false)
    }
  }
  async function build(files: Files, manual = false) {
    const id = ++counter.current
    const t = performance.now()
    // A background rebuild must never turn a pending Run click into Stop.
    setBusy(manual)
    if (manual) shell.print('$ forge dev', 34)
    try {
      const { compile } = await import('./compile')
      const path = target.current
      const content = await compile(files, path)
      if (counter.current !== id) return
      setEntry(path)
      render(content)
      server('')
      issue('')
      log([])
      reload((x) => x + 1)
      if (manual) {
        shell.print('✓  Ready in ' + Math.round(performance.now() - t) + ' ms', 32)
        shell.print('➜  Preview:  forge://' + current.current.name + '/' + path, 36)
      }
    } catch (e) {
      if (counter.current === id) fail(e)
    } finally {
      if (counter.current === id) setBusy(false)
    }
  }
  const last = useRef<Files | null>(initial ? w.files : null)
  function preview(files: Files = w.files, path = webHome(files)) {
    if (worker.current) stop()
    if (node) {
      shell.stop()
      setNode(false)
    }
    target.current = path
    last.current = files
    showPreview()
    setLive(true)
    return build(files, true)
  }
  useEffect(() => {
    if (!live || last.current === w.files) return
    const previous = last.current ?? {}
    const paths = new Set([...Object.keys(previous), ...Object.keys(w.files)])
    if (
      ![...paths].some((path) => previous[path] !== w.files[path] && !['py', 'sql'].includes(ext(path)))
    ) {
      last.current = w.files
      return
    }
    const scheduledAt = counter.current
    const timer = setTimeout(() => {
      // Ignore a stale timer when another runtime has since taken control.
      if (counter.current !== scheduledAt || last.current === w.files) return
      last.current = w.files
      void build(w.files)
    }, 400)
    return () => clearTimeout(timer)
  }, [live, w.files])
  useEffect(() => {
    if (node) shell.sync(w.files).catch(error)
  }, [node, w.files])
  useEffect(() => {
    let count = 0
    const reset = setInterval(() => {
      count = 0
    }, 1000)
    function receive(e: MessageEvent) {
      if (
        !frame.current ||
        e.source !== frame.current.contentWindow ||
        !e.data?.forge ||
        typeof e.data.text !== 'string' ||
        ++count > 100
      )
        return
      const text = e.data.text.slice(0, 8192)
      if (e.data.level === 'navigate') {
        const files = current.current.files
        if (!shell.running && !worker.current && isPage(text) && Object.hasOwn(files, text)) {
          target.current = text
          last.current = files
          void build(files, true)
        }
        return
      }
      log((old) => [...old.slice(-199), text])
      if (e.data.level === 'error') issue(text)
    }
    window.addEventListener('message', receive)
    shell.mount(term.current!)
    if (initial) {
      last.current = w.files
      void build(w.files, true)
    } else shell.print('Forge shell • type help for commands', 36)
    return () => {
      shell.dispose()
      worker.current?.terminate()
      clearInterval(reset)
      window.removeEventListener('message', receive)
    }
  }, [])
  function compute(work: Workspace, table?: string) {
    if (table === undefined) stop()
    else setResults([])
    setBusy(true)
    issue('')
    bottom('Terminal')
    const sql = table !== undefined || ext(work.active) === 'sql'
    shell.print(
      table !== undefined
        ? 'Reading SQLite table ' + table
        : '$ ' + (sql ? 'sqlite ' : 'python ') + work.active,
      34,
    )
    const instance = (worker.current = new Compute())
    function end() {
      instance.terminate()
      worker.current = null
      setBusy(false)
      clearTimeout(timer)
    }
    const timer = setTimeout(() => {
      if (worker.current === instance) {
        end()
        fail('Execution timed out after 30 seconds.')
      }
    }, 30000)
    instance.onerror = (e) => {
      if (worker.current !== instance) return
      end()
      fail(e.message)
    }
    instance.onmessage = ({ data }) => {
      if (worker.current !== instance) return
      if (data.error) {
        end()
        fail(data.error)
        return
      }
      if (typeof data.text === 'string') {
        shell.print(data.text.slice(0, 8192))
        return
      }
      if (sql && data.results) {
        setResults(data.results)
        bottom('Results')
        if (table === undefined) update({ ...current.current, db: data.db })
      }
      end()
      shell.print('✓  Finished', 32)
    }
    instance.postMessage(table === undefined ? work : { inspect: 'rows', db: work.db, table })
  }
  function run(work = w, explicit = false) {
    if (worker.current) return
    if (['py', 'sql'].includes(ext(work.active))) return compute(work)
    if (isPage(work.active)) return preview(work.files, work.active)
    const home = webHome(work.files)
    if (!home && work.files['server.js'] !== undefined && (!explicit || work.active === 'server.js')) {
      return boot().then(() => {
        if (shell.running) shell.term.input('node server.js\r')
      })
    }
    if ((explicit || !home) && isScript(work.active)) {
      bottom('Console')
      return preview(work.files, work.active)
    }
    if (explicit) throw Error('Select an HTML, JavaScript, TypeScript, Python or SQL file.')
    return preview(work.files, home)
  }
  handler.current = async (cmd) => {
    const [name, ...args] = cmd.split(' '),
      path = args.join(' ')
    switch (name) {
      case 'clear':
        shell.clear()
        break
      case 'ls':
        shell.print(Object.keys(w.files).join('  '))
        break
      case 'pwd':
        shell.print('/' + w.name)
        break
      case 'cat':
      case 'open':
        if (!Object.hasOwn(w.files, path) || path.endsWith('/')) throw Error('File not found')
        if (name === 'cat') shell.print(w.files[path])
        else open(path)
        break
      case 'run':
      case 'python':
      case 'sqlite':
        if (path && (!Object.hasOwn(w.files, path) || path.endsWith('/'))) throw Error('File not found')
        if (name === 'python' && ext(path || w.active) !== 'py') throw Error('Choose a Python file.')
        if (name === 'sqlite' && ext(path || w.active) !== 'sql') throw Error('Choose a SQL file.')
        await run(path ? { ...w, active: path } : w, !!path)
        break
      case 'node':
      case 'npm':
      case 'jsh':
        await boot()
        if (shell.running && name !== 'jsh' && args.length) shell.term.input(cmd + '\r')
        break
      case 'forge':
        if (path !== 'dev') throw Error('Use forge dev')
        await preview()
        break
      case 'help':
        shell.print(
          'ls  pwd  cat <file>  open <file>  clear  run [file]\npython <file>  sqlite <file>  forge dev  jsh (Node.js + npm)',
        )
        break
      default:
        throw Error('Unknown command. Type help or start jsh for a Node.js shell.')
    }
  }
  return {
    port,
    term,
    frame,
    shell,
    tab,
    bottom,
    problem,
    logs,
    results,
    browse: (table: string) => {
      if (!worker.current && !busy && !node && w.db) compute(w, table)
    },
    html,
    url,
    busy,
    node,
    key,
    run,
    runFile: () => run(w, true),
    entry,
    refresh: () => preview(w.files, target.current),
    preview,
    stop,
    boot,
    live,
  }
}
