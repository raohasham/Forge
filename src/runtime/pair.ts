import * as Y from 'yjs'
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness'
import { leaf, validatePath } from '../model'

export const PAIR_LIMIT = 48_000
const WIRE_LIMIT = 200_000
type FileInfo = { name: string; bom: boolean; crlf: boolean }
type Endpoint = { send: (data: string | ArrayBuffer) => void; close: () => void }

function parseSignal(code: string, type: 'offer' | 'answer') {
  if (code.length <= 65536) {
    try {
      const parsed = JSON.parse(code)
      if (
        parsed.forge === 1 &&
        parsed.type === type &&
        typeof parsed.sdp === 'string' &&
        parsed.sdp.includes('a=candidate:')
      )
        return { type, sdp: parsed.sdp }
    } catch {
      // Both malformed and incomplete descriptions have the same recovery path.
    }
  }
  throw Error(
    type === 'offer' ? 'Paste a complete Forge invitation.' : 'Paste the reply from your partner.',
  )
}

// The session holds a disposable, separate document. Neither peer has a handle
// to the other workspace, its history, console or runtime.
export class PairSession {
  readonly doc = new Y.Doc()
  readonly text = this.doc.getText('code')
  readonly presence = new Awareness(this.doc)
  private info?: FileInfo
  private endpoint?: Endpoint
  private waiting?: BroadcastChannel
  private peer?: RTCPeerConnection
  private timer?: ReturnType<typeof setTimeout>
  private active = false
  private closed = false
  constructor(
    private connected: (name: string) => void,
    private ended: (reason: string) => void,
  ) {
    this.doc.on('update', (bytes: Uint8Array, origin: unknown) => {
      if (origin !== this && this.active) this.send(0, bytes)
    })
    this.presence.on('update', (_: unknown, origin: unknown) => {
      if (origin !== this && this.active)
        this.send(1, encodeAwarenessUpdate(this.presence, [this.doc.clientID]))
    })
  }
  get value() {
    const text = this.text.toString()
    return (this.info?.bom ? '\uFEFF' : '') + (this.info?.crlf ? text.replaceAll('\n', '\r\n') : text)
  }
  private deadline(ms: number, reason: string) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.stop(reason), ms)
  }
  private send(kind: number, update: Uint8Array) {
    if (update.length + 1 > WIRE_LIMIT || this.text.length > PAIR_LIMIT) {
      this.stop('The draft exceeded the pairing limit. Download your local copy.')
      return
    }
    const frame = new Uint8Array(update.length + 1)
    frame[0] = kind
    frame.set(update, 1)
    try {
      this.endpoint?.send(frame.buffer)
    } catch {
      this.stop('Connection lost. Your latest changes may only exist here.')
    }
  }
  private start() {
    if (this.closed || this.active || !this.info) return
    clearTimeout(this.timer)
    this.active = true
    this.connected(this.info.name)
  }
  private receive(data: unknown) {
    if (this.closed) return
    try {
      if (data === 'end') return this.stop('Your partner ended the session.')
      if (!this.info) {
        if (typeof data !== 'string' || data.length > 2048) throw Error()
        const info = JSON.parse(data)
        if (typeof info.name !== 'string' || !info.name || info.name !== leaf(info.name)) throw Error()
        validatePath(info.name)
        this.info = { name: info.name, bom: !!info.bom, crlf: !!info.crlf }
        return
      }
      if (!(data instanceof ArrayBuffer) || data.byteLength < 2 || data.byteLength > WIRE_LIMIT)
        throw Error()
      const bytes = new Uint8Array(data)
      if (bytes[0] === 0) {
        Y.applyUpdate(this.doc, bytes.subarray(1), this)
        if (this.text.length > PAIR_LIMIT) throw Error()
        this.start()
      } else if (bytes[0] === 1 && this.active) {
        applyAwarenessUpdate(this.presence, bytes.subarray(1), this)
      } else throw Error()
    } catch {
      this.stop('The peer sent an invalid update. The session was stopped.')
    }
  }
  private ready() {
    if (this.info && !this.closed) {
      this.endpoint!.send(JSON.stringify(this.info))
      this.send(0, Y.encodeStateAsUpdate(this.doc))
      this.start()
    }
  }
  private openTab(room: string) {
    const channel = new BroadcastChannel(room)
    channel.onmessage = (e) => this.receive(e.data)
    this.endpoint = { send: (data) => channel.postMessage(data), close: () => channel.close() }
  }
  private async openPeer(offer?: RTCSessionDescriptionInit) {
    const pc = (this.peer = new RTCPeerConnection({ iceServers: [] }))
    const channel = pc.createDataChannel('forge', { negotiated: true, id: 0, ordered: true })
    channel.binaryType = 'arraybuffer'
    this.endpoint = {
      send: (data) => {
        if (channel.bufferedAmount > 2_000_000) throw Error()
        if (typeof data === 'string') channel.send(data)
        else channel.send(data)
      },
      close: () => {
        channel.close()
        pc.close()
      },
    }
    channel.onopen = () => this.ready()
    channel.onmessage = (e) => this.receive(e.data)
    channel.onclose = channel.onerror = () => this.stop('Direct connection closed.')
    pc.onconnectionstatechange = () => {
      if (['failed', 'disconnected'].includes(pc.connectionState)) this.stop('Direct connection lost.')
    }
    this.deadline(12000, 'Could not prepare the direct connection. Try a tab session instead.')
    if (offer) await pc.setRemoteDescription(offer)
    await pc.setLocalDescription()
    if (pc.iceGatheringState !== 'complete')
      await new Promise<void>((resolve) => {
        pc.onicegatheringstatechange = () => {
          if (pc.iceGatheringState === 'complete') resolve()
        }
        pc.onsignalingstatechange = () => {
          if (pc.signalingState === 'closed') resolve()
        }
      })
    if (this.closed) return ''
    const desc = pc.localDescription
    if (!desc?.sdp.includes('a=candidate:'))
      throw Error('This browser has no direct network route. Use another tab in the same browser.')
    this.deadline(300_000, 'Pairing code expired. Start a new session.')
    return JSON.stringify({ forge: 1, type: desc.type, sdp: desc.sdp })
  }
  async host(path: string, source: string, local: boolean) {
    if (source.length > PAIR_LIMIT)
      throw Error('Use a file with 48,000 characters or fewer for pairing.')
    this.info = { name: leaf(path), bom: source.startsWith('\uFEFF'), crlf: source.includes('\r\n') }
    this.text.insert(0, source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'))
    if (!local) return this.openPeer()
    // The invitation accepts only the first join. Separate the data channel
    // from discovery so a late joiner never receives the document.
    const code = 'forge-tab-' + crypto.randomUUID()
    const waiting = (this.waiting = new BroadcastChannel(code))
    waiting.onmessage = ({ data }) => {
      if (this.closed || this.endpoint || typeof data !== 'string' || !/^join-[a-f0-9-]{36}$/.test(data))
        return
      waiting.close()
      this.openTab(code + data)
      this.ready()
    }
    this.deadline(300_000, 'Invitation expired. Start a new session.')
    return code
  }
  async join(code: string) {
    if (!/^forge-tab-[a-f0-9-]{36}$/.test(code)) return this.openPeer(parseSignal(code, 'offer'))
    const id = 'join-' + crypto.randomUUID()
    this.openTab(code + id)
    const channel = new BroadcastChannel(code)
    channel.postMessage(id)
    channel.close()
    this.deadline(6000, 'Invitation unavailable. Open a fresh invitation in the same browser profile.')
    return ''
  }
  async accept(reply: string) {
    await this.peer!.setRemoteDescription(parseSignal(reply, 'answer'))
    if (!this.active)
      this.deadline(25_000, 'No direct route to the other browser. Try the same network.')
  }
  stop(reason = 'Session ended.') {
    if (this.closed) return
    this.closed = true
    clearTimeout(this.timer)
    this.waiting?.close()
    if (this.active) {
      this.active = false
      try {
        this.endpoint?.send('end')
      } catch {
        /* Already disconnected. */
      }
      removeAwarenessStates(
        this.presence,
        [...this.presence.getStates().keys()].filter((id) => id !== this.doc.clientID),
        this,
      )
    }
    this.endpoint?.close()
    this.ended(reason)
  }
  dispose() {
    this.stop()
    this.doc.destroy()
  }
}
