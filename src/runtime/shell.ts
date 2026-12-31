import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import type { WebContainer, WebContainerProcess } from '@webcontainer/api'
import { validate, type Files } from '../model'

export const clean = (s: string) => s.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, '')
export class Shell {
  readonly term = new Terminal({
    fontFamily: '"JetBrains Mono", monospace',
    fontSize: 13,
    lineHeight: 1.46,
    convertEol: true,
    cursorBlink: true,
    cursorStyle: 'bar',
    theme: {
      background: '#101217',
      foreground: '#c4cbda',
      cursor: '#96b7ff',
      green: '#54d5a2',
      cyan: '#72c9ff',
      blue: '#78aaff',
      red: '#ff8394',
      magenta: '#c0a4ff',
    },
  })
  private history: string[] = []
  private pointer = 0
  private input = ''
  private busy = false
  private node?: WebContainer
  private session?: WebContainerProcess
  private writer?: WritableStreamDefaultWriter<string>
  private observer?: ResizeObserver
  private synced: Files = {}
  private queue = Promise.resolve()
  private version = 0
  get running() {
    return !!this.node
  }
  constructor(
    private name: string,
    private command: (cmd: string) => Promise<void>,
  ) {}
  rename(name: string) {
    this.name = name
  }
  mount(element: HTMLElement) {
    const fit = new FitAddon()
    this.term.loadAddon(fit)
    this.term.open(element)
    this.observer = new ResizeObserver(() => {
      if (element.clientWidth > 30 && element.clientHeight > 30) fit.fit()
    })
    this.observer.observe(element)
    this.term.onResize((size) => this.session?.resize(size))
    this.term.onData((data) => {
      if (this.writer) {
        void this.writer.write(data)
        return
      }
      if (this.busy) return
      if (data === '\r') {
        const cmd = this.input.trim()
        this.term.writeln('')
        this.input = ''
        if (!cmd) {
          this.prompt()
          return
        }
        this.history.push(cmd)
        this.pointer = this.history.length
        this.busy = true
        this.command(cmd)
          .catch((e) => this.print(String(e), 31))
          .finally(() => {
            this.busy = false
            this.prompt()
          })
      } else if (data === '\x7f') {
        if (this.input) {
          this.input = this.input.slice(0, -1)
          this.term.write('\b \b')
        }
      } else if (data === '\x03') {
        this.input = ''
        this.term.writeln('^C')
        this.prompt()
      } else if (data === '\x1b[A' || data === '\x1b[B') {
        this.pointer = Math.min(
          this.history.length,
          Math.max(0, this.pointer + (data.endsWith('A') ? -1 : 1)),
        )
        this.input = this.history[this.pointer] ?? ''
        this.prompt()
      } else if (!data.startsWith('\x1b')) {
        const next = clean(data).replaceAll('\n', ' ')
        this.input += next
        this.term.write(next)
      }
    })
    this.prompt()
  }
  prompt() {
    if (!this.writer && !this.busy)
      this.term.write('\r\x1b[2K\x1b[34m~/' + clean(this.name) + ' \x1b[32m❯\x1b[0m ' + this.input)
  }
  print(line: string, color = 0) {
    this.term.writeln('\r\x1b[2K\x1b[' + color + 'm' + clean(line) + '\x1b[0m')
    this.prompt()
  }
  clear() {
    this.term.write('\x1b[2J\x1b[H')
    this.prompt()
  }
  async boot(files: Files, server: (url: string, port: number) => void, closed: () => void) {
    if (!crossOriginIsolated) throw Error('WebContainers need HTTPS or localhost and COOP/COEP headers.')
    if (this.node) return
    const id = ++this.version
    const { WebContainer } = await import('@webcontainer/api')
    const wc = await WebContainer.boot({ workdirName: 'project' })
    if (this.version !== id) {
      wc.teardown()
      return
    }
    this.node = wc
    wc.on('server-ready', (port, url) => server(url, port))
    wc.on('port', (port, action) => {
      if (action === 'close') server('', port)
    })
    wc.on('error', (e) => this.print(e.message, 31))
    await this.sync(files)
    this.term.writeln('')
    const proc = (this.session = await wc.spawn('jsh', {
      terminal: { cols: this.term.cols, rows: this.term.rows },
    }))
    this.writer = proc.input.getWriter()
    proc.output.pipeTo(new WritableStream({ write: (chunk) => this.term.write(chunk) })).catch(() => {})
    proc.exit
      .then(() => {
        if (this.version === id) {
          this.stop()
          closed()
        }
      })
      .catch(() => {})
  }
  sync(files: Files) {
    const wc = this.node
    if (!wc) return Promise.resolve()
    const next = this.queue.then(async () => {
      if (this.node !== wc) return
      for (const p of Object.keys(this.synced)) {
        if (!Object.hasOwn(files, p) && !p.endsWith('/')) await wc.fs.rm(p, { force: true })
      }
      for (const [p, text] of Object.entries(files)) {
        if (text === this.synced[p]) continue
        if (p.includes('/')) await wc.fs.mkdir(p.slice(0, p.lastIndexOf('/')), { recursive: true })
        if (!p.endsWith('/')) await wc.fs.writeFile(p, text)
      }
      this.synced = files
    })
    this.queue = next.catch(() => {})
    return next
  }
  async response(port: number) {
    if (!this.node || !Number.isInteger(port) || port < 1 || port > 65535)
      throw Error('Server unavailable')
    // Read a loopback response inside the container. This path needs no third-party preview worker.
    const code =
      "fetch('http://localhost:" +
      port +
      "/',{redirect:'manual',signal:AbortSignal.timeout(5000)}).then(async r=>console.log(JSON.stringify({status:r.status,body:(await r.text()).slice(0,65536)})))"
    const proc = await this.node.spawn('node', ['-e', code])
    let output = ''
    await proc.output.pipeTo(
      new WritableStream({
        write(chunk) {
          output += chunk
        },
      }),
    )
    if (await proc.exit) throw Error('Could not read server response. Check the terminal.')
    return JSON.parse(output.trim()) as { status: number; body: string }
  }
  async pull() {
    await this.queue
    const wc = this.node!
    const files: Files = {}
    async function collect(prefix: string) {
      for (const item of await wc.fs.readdir(prefix || '.', { withFileTypes: true })) {
        if (['.git', 'node_modules', 'dist', '.cache'].includes(item.name)) continue
        const path = prefix + item.name
        if (item.isDirectory() && prefix.split('/').length < 24) await collect(path + '/')
        else if (item.isFile()) {
          files[path] = new TextDecoder('utf8', { fatal: true }).decode(await wc.fs.readFile(path))
          validate(files)
        }
      }
    }
    await collect('')
    return files
  }
  stop() {
    this.version++
    this.writer = undefined
    this.session = undefined
    this.node?.teardown()
    this.node = undefined
    this.synced = {}
    this.prompt()
  }
  dispose() {
    this.observer?.disconnect()
    this.stop()
    this.term.dispose()
  }
}
