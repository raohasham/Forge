import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import * as m from 'monaco-editor/esm/vs/editor/editor.api.js'
import { MonacoBinding } from 'y-monaco'
import { UndoManager } from 'yjs'
import { UsersRound, Copy, Download, Laptop, Radio } from 'lucide-react'
import { PairSession, PAIR_LIMIT } from '../runtime/pair'
import { leaf, ext } from '../model'
import { Dialog } from './common'
import { languages } from './Editor'

function SharedEditor({
  session,
  name,
  readOnly,
}: {
  session: PairSession
  name: string
  readOnly: boolean
}) {
  const el = useRef<HTMLDivElement>(null)
  const editor = useRef<m.editor.IStandaloneCodeEditor | null>(null)
  useLayoutEffect(() => {
    const language = languages[ext(name)] ?? 'plaintext'
    // Keep the extension for TypeScript diagnostics and stay outside the file scheme.
    const uri = m.Uri.from({ scheme: 'inmemory', path: '/pair/' + name })
    const model = m.editor.createModel(session.text.toString(), language, uri)
    model.setEOL(m.editor.EndOfLineSequence.LF)
    const instance = (editor.current = m.editor.create(el.current!, {
      model,
      theme: 'forge',
      automaticLayout: true,
      minimap: { enabled: false },
      ariaLabel: 'Shared code',
      fontFamily: '"JetBrains Mono", monospace',
      fontSize: 14,
      lineNumbersMinChars: 3,
      scrollBeyondLastLine: false,
      padding: { top: 10 },
      stickyScroll: { enabled: false },
    }))
    const binding = new MonacoBinding(session.text, model, new Set([instance]), session.presence)
    const undo = new UndoManager(session.text, { trackedOrigins: new Set([binding]) })
    instance.addCommand(m.KeyMod.CtrlCmd | m.KeyCode.KeyZ, () => undo.undo())
    instance.addCommand(m.KeyMod.CtrlCmd | m.KeyMod.Shift | m.KeyCode.KeyZ, () => undo.redo())
    instance.focus()
    return () => {
      undo.destroy()
      binding.destroy()
      instance.dispose()
      model.dispose()
    }
  }, [session, name])
  useLayoutEffect(() => {
    editor.current?.updateOptions({ readOnly })
  }, [readOnly])
  return <div ref={el} className="sharedEditor" />
}

type Props = {
  path: string
  source: string
  apply: (value: string) => Promise<void>
  close: () => void
  download: (blob: Blob, name: string) => void
}
export default function Pair({ path, source, apply, close, download }: Props) {
  const ref = useRef<PairSession | null>(null)
  const [host, setHost] = useState(false)
  const [file, showFile] = useState('')
  const [code, showCode] = useState('')
  const [input, change] = useState('')
  const [error, warn] = useState('')
  const [busy, working] = useState(false)
  const [ended, end] = useState('')
  const [copied, copy] = useState(false)
  const [dirty, mark] = useState(false)
  function changed() {
    const session = ref.current
    return !!session && !!file && (host ? session.value !== source : dirty)
  }
  function downloadDraft() {
    const session = ref.current
    if (!file || !session) return
    download(new Blob([session.value], { type: 'text/plain;charset=utf-8' }), file)
    if (!host) mark(false)
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's') return
      e.preventDefault()
      e.stopPropagation()
      downloadDraft()
    }
    function leave(e: BeforeUnloadEvent) {
      if (changed()) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    window.addEventListener('beforeunload', leave)
    window.addEventListener('keydown', shortcut, true)
    return () => {
      window.removeEventListener('beforeunload', leave)
      window.removeEventListener('keydown', shortcut, true)
    }
  })
  useEffect(() => {
    function dispose() {
      const session = ref.current
      ref.current = null
      session?.dispose()
    }
    window.addEventListener('pagehide', dispose)
    return () => {
      window.removeEventListener('pagehide', dispose)
      dispose()
    }
  }, [])
  function reset() {
    const session = ref.current
    ref.current = null
    session?.dispose()
    showCode('')
    change('')
    copy(false)
    working(false)
  }
  async function start(mode: 'tab' | 'direct' | 'join') {
    reset()
    working(true)
    warn('')
    setHost(mode !== 'join')
    let sessionStarted = false
    const session: PairSession = new PairSession(
      (name) => {
        if (ref.current !== session) return
        sessionStarted = true
        showFile(name)
        working(false)
        showCode('')
        session.text.observe(() => mark(true))
      },
      (reason) => {
        if (ref.current !== session) return
        if (sessionStarted) {
          end(reason)
          return
        }
        reset()
        warn(reason)
      },
    )
    ref.current = session
    try {
      const token =
        mode === 'join'
          ? await session.join(input.trim())
          : await session.host(path, source, mode === 'tab')
      if (ref.current === session) {
        showCode(token)
        working(false)
      }
    } catch (e) {
      if (ref.current !== session) return
      reset()
      warn(String(e))
    }
  }
  async function accept() {
    warn('')
    try {
      await ref.current!.accept(input.trim())
      showCode('')
      change('')
    } catch {
      warn('Invalid reply. Paste the full reply from this invitation.')
    }
  }
  async function save() {
    working(true)
    warn('')
    ref.current!.stop()
    try {
      await apply(ref.current!.value)
      close()
    } catch (e) {
      working(false)
      warn(String(e))
    }
  }
  const session = ref.current
  const direct = host && code && !code.startsWith('forge-tab-')
  const title = host ? 'Invitation' : 'Reply'
  return (
    <Dialog
      title="Pair editing"
      close={() => {
        if (busy && file) return
        if (!changed() || window.confirm('Leave this draft? Changes you have not kept will be lost.'))
          close()
      }}
    >
      <div className="pair">
        {file && session ? (
          <>
            <div className="pairLine">
              <strong>{file}</strong>
              <span className="spacer" />
              <span className={ended ? '' : 'connected'}>{ended ? 'Disconnected' : 'Connected'}</span>
              {!ended && <button onClick={() => session.stop()}>End session</button>}
            </div>
            <SharedEditor session={session} name={file} readOnly={busy} />
            <p>
              {ended || 'Both editors see the same draft.'}{' '}
              {host
                ? 'Applying ends the session, stops the preview and takes a snapshot.'
                : 'Download a copy before leaving. Your workspace stays unchanged.'}
            </p>
            <div className="pairLine">
              <button onClick={downloadDraft} title="Download draft (Ctrl S)">
                <Download size={15} />
                Download draft
              </button>
              <span className="spacer" />
              {host && (
                <button className="primary" disabled={busy} onClick={() => void save()}>
                  Apply to file
                </button>
              )}
            </div>
          </>
        ) : code ? (
          <>
            <h4>{title}</h4>
            <p>
              {host
                ? 'Send this one-use code privately to a trusted partner. It expires in five minutes.'
                : 'Send this reply privately to the host. Keep this window open.'}
            </p>
            <textarea readOnly aria-label={title} value={code} onFocus={(e) => e.target.select()} />
            <div className="pairLine">
              <button onClick={reset}>Cancel</button>
              <span className="spacer" />
              <button
                className="primary"
                onClick={() =>
                  navigator.clipboard
                    .writeText(code)
                    .then(() => copy(true))
                    .catch(() => warn('Select the code and copy it manually.'))
                }
              >
                <Copy size={14} />
                {copied ? 'Copied' : 'Copy code'}
              </button>
            </div>
            {direct && (
              <>
                <textarea
                  aria-label="Partner reply"
                  placeholder="Paste the reply here"
                  value={input}
                  onChange={(e) => change(e.target.value)}
                  maxLength={65536}
                />
                <button className="primary full" disabled={!input.trim()} onClick={() => void accept()}>
                  Connect
                </button>
              </>
            )}
          </>
        ) : session || busy ? (
          <div className="pairLine">
            Connecting…
            <span className="spacer" />
            <button onClick={reset}>Cancel</button>
          </div>
        ) : (
          <>
            <h4>Share {path ? leaf(path) : 'a file'}</h4>
            <p>
              Pair with one trusted person. Only this file’s name and text are shared. Your workspace
              stays unchanged until you apply the draft.
            </p>
            {!path || source.length > PAIR_LIMIT ? (
              <p>Open a file up to 48,000 characters to host.</p>
            ) : (
              <>
                <button className="action" onClick={() => void start('tab')}>
                  <Laptop size={17} />
                  Share with another tab
                </button>
                <button className="action" onClick={() => void start('direct')}>
                  <Radio size={17} />
                  Share with another device
                </button>
                <p>
                  Tabs must share the same browser profile. Devices need a direct WebRTC connection,
                  usually on the same network. Direct codes can contain network addresses.
                </p>
              </>
            )}
            <h4>Join a session</h4>
            <textarea
              aria-label="Paste invitation"
              placeholder="Paste invitation"
              maxLength={65536}
              value={input}
              onChange={(e) => change(e.target.value)}
            />
            <button className="primary full" disabled={!input.trim()} onClick={() => void start('join')}>
              <UsersRound size={15} />
              Join session
            </button>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </Dialog>
  )
}
