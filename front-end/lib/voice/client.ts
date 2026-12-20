'use client'
/**
 * Frostbound room call — the realtime voice client.
 *
 * The room IS the call: everyone who joins hears everyone at full volume, everywhere (lobby, village,
 * cutscenes, votes, mini-games, the ceremony). Audio is relayed over a dedicated WebSocket (/voice) because
 * players only reach us over https (no UDP / TURN). Voice gets its OWN AudioContext straight to the
 * speakers — never through the music bus, so sfx.duck() and the game's "mute all" never swallow a friend.
 *
 *   mic ─ getUserMedia(AEC/NS/AGC) ─ capture worklet (20 ms @ 48 k | 16 k) ─ VAD / PTT gate ─ Opus (WebCodecs)
 *                                                                                          └ μ-law fallback ─ ws
 *   ws ─ per speaker: seq/jitter ─ AudioDecoder | μ-law ─ player worklet (jitter buffer + PLC) ─ gain ─ pan ─┐
 *                                                                                         master (deafen) ─ out
 *
 * Public API: joinCall / leaveCall / toggleMute / setMuted / setDeaf / setMode / setDevice / setPtt /
 * hostMute / dismissJoin / openPrePrompt. UI state lives in ./store (useVoice), levels in voiceLevel().
 */
import { getToken, wsUrls } from '@/lib/api'
import { useGame, players, me as myPos } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { loadPrefs } from '@/lib/audio/context'
import { useVoice, setVoicePrefs, setRawLevel, clearLevels, hydrateVoicePrefs, hydrateHush, setHush, voiceLevel, type VoiceMode } from './store'
import { loadVoiceWorklets } from './worklets'
import {
  CODEC_OPUS, CODEC_ULAW, packFrame, unpackFrame, seqDelta, ulawEncode, ulawDecode, levelOf,
  type CodecId, type RosterSlot, type VoiceClientText, type VoiceServerText,
} from './wire'

const OPUS_ENC: AudioEncoderConfig = {
  codec: 'opus', sampleRate: 48000, numberOfChannels: 1, bitrate: 24000,
  // @ts-expect-error opus-specific config (Chrome / Safari 26+)
  opus: { frameDuration: 20000, application: 'voip', packetlossperc: 5, useinbandfec: true, complexity: 6 },
}
const OPUS_DEC: AudioDecoderConfig = { codec: 'opus', sampleRate: 48000, numberOfChannels: 1 }

type Speaker = {
  slot: number
  user: string
  node: AudioWorkletNode
  gain: GainNode
  pan: StereoPannerNode | null
  dec: AudioDecoder | null
  decTs: number
  lastSeq: number
  lastTs: number
  lastTransit: number
  jitter: number
  target: number
  frames: number
  stats: { rms: number; buffered: number; underruns: number; concealed: number; dropped: number }
}

type Onset = { who: string; wall: number }

const isTyping = () => {
  const el = document.activeElement as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
}
const now = () => Date.now()
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

let codecSupport: Promise<{ enc: boolean; dec: boolean }> | null = null
function probeOpus() {
  codecSupport ??= (async () => {
    try {
      if (localStorage.getItem('fb.voice.codec') === 'ulaw') return { enc: false, dec: false }
    } catch { /* ignore */ }
    if (typeof AudioEncoder === 'undefined' || typeof AudioDecoder === 'undefined' || typeof AudioData === 'undefined') return { enc: false, dec: typeof AudioDecoder !== 'undefined' && (await AudioDecoder.isConfigSupported(OPUS_DEC).then((r) => !!r.supported, () => false)) }
    const [e, d] = await Promise.all([
      AudioEncoder.isConfigSupported(OPUS_ENC).then((r) => !!r.supported, () => false),
      AudioDecoder.isConfigSupported(OPUS_DEC).then((r) => !!r.supported, () => false),
    ])
    return { enc: e && d, dec: d }
  })()
  return codecSupport
}

/** /voice endpoint candidates, (a single endpoint derived from NEXT_PUBLIC_API_URL). */
function voiceUrls(token: string, room: string) {
  return wsUrls(token, room).map((u) => u.replace(/\/ws\?/, '/voice?'))
}

class Session {
  readonly code: string
  /** created on joining the call (inside the click), closed on leaving it; a listener has none */
  ctx: AudioContext | null = null
  private master: GainNode | null = null
  private analyser: AnalyserNode | null = null
  /** in the call (vs. listen-only roster socket) */
  inCall = false
  private ws: WebSocket | null = null
  private closed = false
  private retry = 0
  private cand = 0
  private goodUrl: string | null = null
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private pingTimer: ReturnType<typeof setInterval> | null = null
  private mixTimer: ReturnType<typeof setInterval> | null = null
  private ready: Promise<void> = Promise.resolve()
  private ok = { enc: false, dec: false }
  // capture
  private stream: MediaStream | null = null
  private src: MediaStreamAudioSourceNode | null = null
  private cap: AudioWorkletNode | null = null
  private sink: GainNode | null = null
  private encoder: AudioEncoder | null = null
  private encIdx = 0
  private encWall: number[] = []
  private sendCodec: CodecId = CODEC_ULAW
  private seq = 0
  private preroll: { f: Float32Array; at: number }[] = []
  private noise = 0.004
  private hang = 0
  private wasTalking = false
  private speakSent = false
  private speakTimer: ReturnType<typeof setTimeout> | null = null
  private speakLastAt = 0
  // playback
  private speakers = new Map<number, Speaker>()
  private slotUser = new Map<number, string>()
  readonly onsets: Onset[] = []
  readonly stat = { sent: 0, recv: 0, bytesOut: 0, bytesIn: 0, rtt: -1, dropped: 0 }
  private unsubs: (() => void)[] = []

  constructor(code: string) {
    this.code = code
  }

  /** Join: build the audio graph (call inside the user gesture — iOS), flip the socket to in-call. */
  enterCall() {
    if (this.inCall) return
    this.inCall = true
    this.ensureAudio()
    useVoice.setState({ phase: this.ws && this.ws.readyState === WebSocket.OPEN ? 'live' : 'connecting' })
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.sendState()
    else if (!this.ws) this.connect()
    void this.startMic()
  }

  /** Leave the call but keep listening to the roster (who's in the call). Stops every mic track. */
  exitCall() {
    if (!this.inCall) return
    this.inCall = false
    this.stopMic(false)
    useVoice.setState({ mic: 'off' })
    this.sendState()
    this.teardownAudio()
  }

  private ensureAudio() {
    if (this.ctx) return
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = (this.ctx = new Ctor({ latencyHint: 'interactive' }))
    void ctx.resume().catch(() => {})
    this.master = ctx.createGain()
    this.analyser = ctx.createAnalyser()
    this.analyser.fftSize = 2048
    this.master.connect(this.analyser)
    this.analyser.connect(ctx.destination)
    this.master.gain.value = useVoice.getState().deaf ? 0 : loadPrefs().voice
    this.ready = Promise.all([loadVoiceWorklets(ctx), probeOpus().then((o) => { this.ok = o })]).then(() => {})
    // iOS Safari: an AudioContext may start (or fall back to) suspended/interrupted; any tap revives it
    const wake = () => { if (ctx.state !== 'running') void ctx.resume().catch(() => {}) }
    window.addEventListener('pointerdown', wake, true)
    window.addEventListener('touchend', wake, true)
    window.addEventListener('keydown', wake, true)
    document.addEventListener('visibilitychange', wake)
    this.unsubs.push(() => {
      window.removeEventListener('pointerdown', wake, true)
      window.removeEventListener('touchend', wake, true)
      window.removeEventListener('keydown', wake, true)
      document.removeEventListener('visibilitychange', wake)
    })
    this.mixTimer = setInterval(() => this.mix(), 100)
  }

  private teardownAudio() {
    if (this.mixTimer) { clearInterval(this.mixTimer); this.mixTimer = null }
    for (const slot of [...this.speakers.keys()]) this.dropSpeaker(slot)
    for (const u of this.unsubs) u()
    this.unsubs = []
    const ctx = this.ctx
    this.ctx = null; this.master = null; this.analyser = null
    void ctx?.close().catch(() => {})
  }

  // ───────────── socket ─────────────
  connect() {
    if (this.closed) return
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null }
    const token = getToken()
    if (!token) { useVoice.setState({ error: 'Sign in again to join the call', phase: 'idle' }); return }
    const urls = voiceUrls(token, this.code).map((u) => (this.inCall ? u : u + '&listen=1'))
    const url = this.goodUrl && urls.includes(this.goodUrl) ? this.goodUrl : urls[this.cand % urls.length]!
    let sock: WebSocket
    try { sock = new WebSocket(url) } catch { this.cand++; this.scheduleRetry(); return }
    sock.binaryType = 'arraybuffer'
    this.ws = sock
    let opened = false
    const stall = setTimeout(() => { if (this.ws === sock && !opened) sock.close() }, 6000)
    sock.onopen = () => {
      clearTimeout(stall)
      opened = true
      this.goodUrl = url
      this.retry = 0
      if (this.inCall) useVoice.setState({ phase: 'live', error: null })
      this.sendState()
      this.speakSent = false
      this.pingTimer = setInterval(() => this.sendText({ t: 'ping', at: now() }), 10000)
      this.sendText({ t: 'ping', at: now() })
    }
    sock.onmessage = (e) => {
      if (typeof e.data === 'string') { try { this.onText(JSON.parse(e.data) as VoiceServerText) } catch { /* bad json */ } }
      else this.onAudio(e.data as ArrayBuffer)
    }
    sock.onclose = (ev) => {
      clearTimeout(stall)
      if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null }
      if (this.ws !== sock || this.closed) return
      this.ws = null
      if (ev.code === 4000) { // this user opened voice in another tab: that one wins
        listenBlocked = this.code
        closeVoice(this.inCall ? 'replaced' : undefined)
        return
      }
      if (ev.code === 4001 || ev.code === 4003 || ev.code === 4009) {
        const was = this.inCall
        listenBlocked = this.code
        closeVoice()
        if (was) useVoice.setState({ error: ev.code === 4009 ? 'The call is full' : 'You are not in this room any more' })
        return
      }
      if (!opened && !this.goodUrl) this.cand++
      this.scheduleRetry()
    }
  }

  private scheduleRetry() {
    if (this.closed) return
    this.retry = Math.min(this.retry + 1, 6)
    if (this.inCall) useVoice.setState({ phase: 'reconnecting' })
    for (const sp of this.speakers.values()) { sp.lastSeq = -1; sp.node.port.postMessage({ reset: true }) }
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = setTimeout(() => this.connect(), Math.min(8000, 250 * 2 ** this.retry))
  }

  /** test hook: drop the socket as if the network blinked */
  dropSocket() { this.ws?.close() }

  sendText(m: VoiceClientText) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m))
  }

  sendState() {
    const s = useVoice.getState()
    this.sendText({ t: 'state', mic: this.inCall && s.mic === 'on', muted: s.muted, deaf: s.deaf, inCall: this.inCall, dec: this.ok.dec ? 'opus' : 'ulaw' })
  }

  private myName() {
    const g = useGame.getState()
    return g.room?.you.username ?? g.user?.username ?? ''
  }

  private onText(m: VoiceServerText) {
    switch (m.t) {
      case 'roster': {
        const slots = Array.isArray(m.slots) ? m.slots : []
        this.slotUser.clear()
        for (const s of slots) this.slotUser.set(s.slot, s.user)
        for (const [slot, sp] of this.speakers) if (this.slotUser.get(slot) !== sp.user) this.dropSpeaker(slot)
        useVoice.setState({ roster: slots })
        this.pickSendCodec(slots)
        const mine = slots.find((s) => s.user === this.myName())
        if (mine?.hostMuted && useVoice.getState().talking) this.setTalking(false)
        if (this.levelsFromServer()) for (const s of slots) if (s.user !== this.myName() && s.kind !== 'pet') setRawLevel(s.user, s.speaking ? 0.6 : 0)
        break
      }
      case 'joined':
        if (m.user !== this.myName() && this.inCall) sfx.play('chime', { volume: 0.32, pitch: 1.25 })
        break
      case 'left':
        if (m.user !== this.myName() && this.inCall) sfx.play('close', { volume: 0.4 })
        setRawLevel(m.user, 0)
        break
      case 'speaking':
        if (m.user && m.user !== this.myName() && this.levelsFromServer()) setRawLevel(m.user, m.value ? 0.6 : 0)
        break
      case 'pong':
        if (typeof m.at === 'number') this.stat.rtt = now() - m.at
        break
      case 'error':
        console.warn('[voice]', m.message)
        if (this.inCall && !/rate|slow down/i.test(String(m.message))) {
          const msg = String(m.message ?? 'Voice error')
          useVoice.setState({ error: msg })
          setTimeout(() => { if (useVoice.getState().error === msg) useVoice.setState({ error: null }) }, 5000)
        }
        break
    }
  }

  /** no decoded audio to measure (listening to the roster only, or deafened) → rings follow the server's speaking edges */
  private levelsFromServer() { return !this.inCall || useVoice.getState().deaf }

  /** Opus unless some friend's browser can only decode μ-law (they tell us via `dec`). */
  private wantCodec(slots: RosterSlot[]): CodecId {
    const me = this.myName()
    const someoneNeedsUlaw = slots.some((s) => s.user !== me && s.dec === 'ulaw')
    return this.ok.enc && !someoneNeedsUlaw ? CODEC_OPUS : CODEC_ULAW
  }

  private pickSendCodec(slots: RosterSlot[]) {
    if (!this.stream) return
    const want = this.wantCodec(slots)
    if (want === this.sendCodec && (this.encoder || want === CODEC_ULAW)) return
    this.sendCodec = want
    this.setupEncoder()
  }

  // ───────────── capture ─────────────
  async startMic(): Promise<void> {
    if (this.closed || !this.inCall || !this.ctx) return
    const ctx = this.ctx
    this.stopMic(false)
    useVoice.setState({ mic: 'pending' })
    const { deviceId } = useVoice.getState()
    let raw = false
    try { raw = localStorage.getItem('fb.voice.raw') === '1' } catch { /* ignore */ }
    const proc = !raw
    const audio: MediaTrackConstraints = { echoCancellation: proc, noiseSuppression: proc, autoGainControl: proc, channelCount: 1 }
    if (deviceId) audio.deviceId = { exact: deviceId }
    let stream: MediaStream
    try {
      // ask for the mic right away, in parallel with the worklet/Opus warm-up (that used to run first: +100-400 ms)
      const gum = navigator.mediaDevices.getUserMedia({ audio })
      gum.catch(() => {})
      await this.ready
      stream = await gum
    } catch (e) {
      const name = (e as DOMException)?.name
      if (deviceId && (name === 'OverconstrainedError' || name === 'NotFoundError')) {
        // the remembered device is gone (unplugged headset) → fall back to the default one
        setVoicePrefs({ deviceId: '' })
        return this.startMic()
      }
      if (this.closed || !this.inCall) return
      if (name === 'NotAllowedError' || name === 'SecurityError') useVoice.setState({ mic: 'denied', prompt: 'denied' })
      else if (name === 'NotFoundError' || name === 'OverconstrainedError') useVoice.setState({ mic: 'nodevice', prompt: 'nodevice' })
      else useVoice.setState({ mic: 'error', error: (e as Error)?.message ?? 'Microphone failed' })
      this.sendState()
      return
    }
    if (this.closed || this.ctx !== ctx || !this.inCall) { stream.getTracks().forEach((t) => t.stop()); return }
    this.stream = stream
    this.sendCodec = this.wantCodec(useVoice.getState().roster)
    const track = stream.getAudioTracks()[0]
    if (track) track.onended = () => { if (this.stream === stream) { this.stopMic(); useVoice.setState({ mic: 'nodevice', prompt: 'nodevice' }) } }
    this.src = ctx.createMediaStreamSource(stream)
    this.cap = new AudioWorkletNode(ctx, 'fb-voice-capture', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], processorOptions: { targetRate: this.sendCodec === CODEC_OPUS ? 48000 : 16000 } })
    this.sink = ctx.createGain()
    this.sink.gain.value = 0
    this.src.connect(this.cap)
    this.cap.connect(this.sink).connect(ctx.destination)
    this.cap.port.onmessage = (e) => {
      const d = e.data as { frame?: Float32Array; rms?: number; onset?: number }
      if (d.frame) this.onFrame(d.frame, d.rms ?? 0)
      else if (d.onset !== undefined) this.onsets.push({ who: '@me', wall: now() })
    }
    this.setupEncoder()
    setVoicePrefs({ granted: true })
    useVoice.setState({ mic: 'on', prompt: null })
    this.sendState()
    void refreshDevices()
  }

  stopMic(report = true) {
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    try { this.src?.disconnect() } catch { /* gone */ }
    try { this.cap?.disconnect() } catch { /* gone */ }
    if (this.cap) this.cap.port.onmessage = null
    this.src = null; this.cap = null; this.sink = null
    this.closeEncoder()
    this.preroll = []
    this.setTalking(false)
    if (report) { useVoice.setState({ mic: 'off' }); this.sendState() }
  }

  private setupEncoder() {
    this.closeEncoder()
    this.cap?.port.postMessage({ targetRate: this.sendCodec === CODEC_OPUS ? 48000 : 16000 })
    this.preroll = []
    useVoice.setState({ codec: this.sendCodec === CODEC_OPUS ? 'opus' : 'ulaw' })
    if (this.sendCodec !== CODEC_OPUS || !this.stream) return
    try {
      const enc = new AudioEncoder({
        output: (chunk) => {
          const wall = this.encWall.shift() ?? now()
          const b = new Uint8Array(chunk.byteLength)
          chunk.copyTo(b)
          this.sendPacket(CODEC_OPUS, b, wall)
        },
        error: (e) => {
          console.warn('[voice] opus encoder failed, falling back to μ-law', e)
          this.encoder = null
          this.ok.enc = false
          this.sendCodec = CODEC_ULAW
          this.setupEncoder()
        },
      })
      enc.configure(OPUS_ENC)
      this.encoder = enc
      this.encWall = []
    } catch (e) {
      console.warn('[voice] opus encoder unavailable', e)
      this.ok.enc = false
      this.sendCodec = CODEC_ULAW
      this.setupEncoder()
    }
  }

  private closeEncoder() {
    if (this.encoder) { try { this.encoder.close() } catch { /* closed */ } }
    this.encoder = null
    this.encWall = []
  }

  private onFrame(f: Float32Array, rms: number) {
    const s = useVoice.getState()
    const expected = this.sendCodec === CODEC_OPUS ? 960 : 320
    if (f.length !== expected) return // a frame from before a codec switch
    // voice-activity gate with an adaptive noise floor and a 400 ms hang-over
    this.noise = rms < this.noise ? this.noise * 0.9 + rms * 0.1 : this.noise * 0.9985 + rms * 0.0015
    const thresh = Math.max(0.006, this.noise * 2.6)
    if (rms > thresh) this.hang = 20
    else if (this.hang > 0) this.hang--
    const mine = s.roster.find((r) => r.user === this.myName())
    // holding push-to-talk (V / long-press) speaks even while self-muted; the host's mute always wins
    const allowed = s.mic === 'on' && (!s.muted || s.ptt) && !s.deaf && !mine?.hostMuted && s.phase === 'live'
    const talking = allowed && (s.ptt || (s.mode === 'open' && this.hang > 0))
    setRawLevel(this.myName() || '@me', talking ? levelOf(rms) : 0)
    const at = now()
    if (!talking) {
      this.preroll.push({ f, at })
      if (this.preroll.length > 2) this.preroll.shift()
      if (this.wasTalking) this.setTalking(false)
      return
    }
    if (!this.wasTalking) {
      this.setTalking(true)
      for (const p of this.preroll) this.encode(p.f, p.at)
      this.preroll = []
    }
    this.encode(f, at)
  }

  private encode(f: Float32Array, at: number) {
    if (this.sendCodec === CODEC_OPUS && this.encoder && this.encoder.state === 'configured') {
      if (this.encoder.encodeQueueSize > 4) { this.stat.dropped++; return }
      const ad = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: f.length, numberOfChannels: 1, timestamp: this.encIdx++ * 20000, data: f as unknown as BufferSource })
      this.encWall.push(at)
      this.encoder.encode(ad)
      ad.close()
    } else if (this.sendCodec === CODEC_ULAW) {
      this.sendPacket(CODEC_ULAW, ulawEncode(f), at)
    }
  }

  private sendPacket(codec: CodecId, payload: Uint8Array, wall: number) {
    const ws = this.ws
    if (!ws || ws.readyState !== WebSocket.OPEN) return
    // never queue up latency: a congested socket drops frames instead (PLC covers the hole)
    if (ws.bufferedAmount > 8000) { this.stat.dropped++; return }
    this.seq = (this.seq + 1) & 0xffff
    const pkt = packFrame(codec, this.seq, wall, payload)
    if (!pkt) return
    ws.send(pkt)
    this.stat.sent++
    this.stat.bytesOut += pkt.byteLength
  }

  private setTalking(v: boolean) {
    this.wasTalking = v
    if (useVoice.getState().talking !== v) useVoice.setState({ talking: v })
    // tell the room (debounced: ≤ 5 messages / s, the final state always lands)
    if (this.speakTimer) return
    const flush = () => {
      this.speakTimer = null
      const want = this.wasTalking
      if (want === this.speakSent) return
      this.speakSent = want
      this.speakLastAt = now()
      this.sendText({ t: 'speaking', value: want })
    }
    const wait = Math.max(0, 200 - (now() - this.speakLastAt))
    if (wait === 0) flush()
    else this.speakTimer = setTimeout(flush, wait)
  }

  // ───────────── playback ─────────────
  private speaker(ctx: AudioContext, master: GainNode, slot: number, user: string): Speaker {
    let sp = this.speakers.get(slot)
    if (sp && sp.user === user) return sp
    if (sp) this.dropSpeaker(slot)
    const node = new AudioWorkletNode(ctx, 'fb-voice-player', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] })
    const gain = ctx.createGain()
    gain.gain.value = this.targetGain(user).g
    const pan = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null
    node.connect(gain)
    if (pan) gain.connect(pan).connect(master)
    else gain.connect(master)
    sp = {
      slot, user, node, gain, pan, dec: null, decTs: 0, lastSeq: -1, lastTs: 0, lastTransit: 0, jitter: 0, target: 60, frames: 0,
      stats: { rms: 0, buffered: 0, underruns: 0, concealed: 0, dropped: 0 },
    }
    const self = sp
    node.port.postMessage({ target: 60 })
    node.port.onmessage = (e) => {
      const d = e.data as { rms?: number; onset?: number; buffered?: number; underruns?: number; concealed?: number; dropped?: number }
      if (d.onset !== undefined) {
        const outLat = ((ctx.outputLatency || 0) + (ctx.baseLatency || 0)) * 1000
        this.onsets.push({ who: self.user, wall: now() + outLat })
        if (this.onsets.length > 200) this.onsets.splice(0, 100)
        return
      }
      self.stats = { rms: d.rms ?? 0, buffered: d.buffered ?? 0, underruns: d.underruns ?? 0, concealed: d.concealed ?? 0, dropped: d.dropped ?? 0 }
      if (!useVoice.getState().deaf) setRawLevel(self.user, levelOf(d.rms ?? 0) * Math.min(1, gain.gain.value * 1.2))
    }
    this.speakers.set(slot, sp)
    return sp
  }

  private dropSpeaker(slot: number) {
    const sp = this.speakers.get(slot)
    if (!sp) return
    this.speakers.delete(slot)
    try { sp.dec?.close() } catch { /* closed */ }
    try { sp.node.disconnect(); sp.gain.disconnect(); sp.pan?.disconnect() } catch { /* gone */ }
    sp.node.port.onmessage = null
    setRawLevel(sp.user, 0)
  }

  private onAudio(buf: ArrayBuffer) {
    const f = unpackFrame(buf)
    if (!f) return
    this.stat.recv++
    this.stat.bytesIn += buf.byteLength
    const user = this.slotUser.get(f.slot)
    if (!user || user === this.myName() || !this.ctx || !this.master || !this.inCall) return
    if (useVoice.getState().deaf) return
    const sp = this.speaker(this.ctx, this.master, f.slot, user)
    sp.frames++
    const arrival = now()
    const transit = ((arrival >>> 0) - f.ts) | 0
    if (sp.lastSeq >= 0) {
      const d = seqDelta(sp.lastSeq, f.seq)
      if (d <= 0 && d > -100) return // duplicate / late: its moment has passed
      const gapMs = ((f.ts - sp.lastTs) >>> 0)
      const sameSpurt = gapMs < 120 && d > 0
      if (sameSpurt) {
        // RFC 3550-style inter-arrival jitter → adaptive target depth (40–80 ms)
        const D = transit - sp.lastTransit
        sp.jitter += (Math.abs(D) - sp.jitter) / 16
        const target = clamp(Math.round(30 + sp.jitter * 2.5), 40, 80)
        if (Math.abs(target - sp.target) >= 5) { sp.target = target; sp.node.port.postMessage({ target }) }
        if (d > 1 && d <= 5) sp.node.port.postMessage({ conceal: d - 1 })
      } else if (d > 50 || d < -100) {
        sp.node.port.postMessage({ reset: true }) // a big jump: start a fresh talk spurt
      }
    }
    sp.lastSeq = f.seq
    sp.lastTs = f.ts
    sp.lastTransit = transit
    if (f.codec === CODEC_ULAW) {
      const pcm = ulawDecode(f.payload)
      sp.node.port.postMessage({ frame: pcm, rate: 16000 }, [pcm.buffer])
    } else if (f.codec === CODEC_OPUS) {
      if (!this.ok.dec) return
      if (!sp.dec || sp.dec.state === 'closed') sp.dec = this.makeDecoder(sp)
      try {
        sp.decTs += 20000
        sp.dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: sp.decTs, data: f.payload }))
      } catch (e) { console.warn('[voice] decode', e); sp.dec = null }
    }
  }

  private makeDecoder(sp: Speaker): AudioDecoder {
    const dec = new AudioDecoder({
      output: (ad) => {
        const n = ad.numberOfFrames
        const pcm = new Float32Array(n)
        try { ad.copyTo(pcm, { planeIndex: 0, format: 'f32-planar' }) } catch { try { ad.copyTo(pcm, { planeIndex: 0 }) } catch { /* unsupported layout */ } }
        const rate = ad.sampleRate
        ad.close()
        sp.node.port.postMessage({ frame: pcm, rate }, [pcm.buffer])
      },
      error: (e) => { console.warn('[voice] opus decoder', e); if (sp.dec === dec) sp.dec = null },
    })
    dec.configure(OPUS_DEC)
    return dec
  }

  /** Full volume for everyone (the room is the call); "Village whisper" (opt-in) fades with distance. */
  targetGain(user: string): { g: number; pan: number } {
    const s = useVoice.getState()
    if (s.hush[user]) return { g: 0, pan: 0 }
    const vol = s.vol[user] ?? 1
    if (!s.whisper || everyoneForced()) return { g: vol, pan: 0 }
    const p = players.map.get(user)
    if (!p) return { g: vol, pan: 0 }
    const dx = p.p[0] - myPos.p[0], dz = p.p[2] - myPos.p[2]
    const dist = Math.hypot(dx, dz)
    const prox = dist <= WHISPER_NEAR ? 1 : dist >= WHISPER_FAR ? 0 : 1 - (dist - WHISPER_NEAR) / (WHISPER_FAR - WHISPER_NEAR)
    return { g: vol * prox * prox, pan: clamp(dx / 8, -0.75, 0.75) }
  }

  mix() {
    if (!this.ctx || !this.master) return
    const t = this.ctx.currentTime
    const s = useVoice.getState()
    this.master.gain.setTargetAtTime(s.deaf ? 0 : loadPrefs().voice, t, 0.04)
    for (const sp of this.speakers.values()) {
      const { g, pan } = this.targetGain(sp.user)
      // snap when a mute-for-me flips either way; the distance fade of Village whisper stays smooth
      sp.gain.gain.setTargetAtTime(g, t, g === 0 || sp.gain.gain.value < 0.01 ? 0.015 : 0.12)
      sp.pan?.pan.setTargetAtTime(pan, t, 0.12)
    }
  }

  heard(): number {
    if (!this.analyser) return 0
    const a = new Float32Array(this.analyser.fftSize)
    this.analyser.getFloatTimeDomainData(a)
    let e = 0
    for (let i = 0; i < a.length; i++) e += a[i]! * a[i]!
    return Math.sqrt(e / a.length)
  }

  snapshot() {
    const sp: Record<string, unknown> = {}
    for (const v of this.speakers.values()) sp[v.user] = { slot: v.slot, frames: v.frames, jitterMs: Math.round(v.jitter), targetMs: v.target, gain: +v.gain.gain.value.toFixed(3), ...v.stats }
    const c = this.ctx
    return { inCall: this.inCall, ctx: c && { state: c.state, rate: c.sampleRate, baseLatency: c.baseLatency, outputLatency: c.outputLatency }, codec: this.sendCodec === CODEC_OPUS ? 'opus' : 'ulaw', opus: this.ok, ...this.stat, speakers: sp, heard: this.heard() }
  }

  close() {
    this.closed = true
    if (this.retryTimer) clearTimeout(this.retryTimer)
    if (this.pingTimer) clearInterval(this.pingTimer)
    if (this.mixTimer) clearInterval(this.mixTimer)
    if (this.speakTimer) clearTimeout(this.speakTimer)
    this.stopMic(false)
    this.teardownAudio()
    const ws = this.ws
    this.ws = null
    try { ws?.close(1000, 'bye') } catch { /* closed */ }
  }
}

/** Village whisper: full volume within ~3 tiles, silent beyond ~10 (1 world unit = 1 tile = 32 px). */
export const WHISPER_NEAR = 3
export const WHISPER_FAR = 10

/** In the waiting room and around the bonfire vote everyone hears everyone, whisper or not. */
export function everyoneForced(): boolean {
  const r = useGame.getState().room
  return !r || r.status === 'lobby' || r.phase === 'vote'
}

let S: Session | null = null
let roomWatch: (() => void) | null = null
/** a room where another tab of ours owns the voice socket (don't fight it with a listener) */
let listenBlocked: string | null = null

function currentRoom(): string | null {
  return useGame.getState().room?.code ?? null
}
function myNameNow(): string {
  const g = useGame.getState()
  return g.room?.you.username ?? g.user?.username ?? ''
}

function watchRoom() {
  if (roomWatch) return
  roomWatch = useGame.subscribe((g) => {
    const c = g.room?.code ?? null
    if (S && c !== S.code) closeVoice()
  })
}

/**
 * Keep a listen-only voice socket for the current room, so the Room call strip / join prompt can show who
 * is already talking (and their speaking rings) before you join. No audio flows to a listener.
 */
export function ensureListening() {
  if (typeof window === 'undefined' || typeof WebSocket === 'undefined') return
  hydrateHush(myNameNow())
  const code = currentRoom()
  if (!code || (S && S.code === code) || listenBlocked === code) return
  closeVoice()
  S = new Session(code)
  watchRoom()
  S.connect()
}

/**
 * Join the room call. Call from a click/tap (creates + resumes the AudioContext inside the gesture).
 * Shows the friendly pre-prompt first unless the mic was already granted (or `confirmed`).
 */
export function joinCall(opts: { confirmed?: boolean; code?: string } = {}) {
  if (typeof window === 'undefined') return
  hydrateVoicePrefs()
  hydrateHush(myNameNow())
  const code = opts.code ?? currentRoom()
  if (!code) return
  if (S && S.code === code && S.inCall) {
    // already in: this is a retry for the mic
    if (useVoice.getState().mic !== 'on') void S.startMic()
    return
  }
  if (typeof AudioWorkletNode === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof WebSocket === 'undefined') {
    useVoice.setState({ prompt: 'unsupported' })
    return
  }
  if (!opts.confirmed && !useVoice.getState().granted) { useVoice.setState({ prompt: 'pre' }); return }
  if (listenBlocked === code) listenBlocked = null
  if (!S || S.code !== code) { closeVoice(); S = new Session(code) }
  watchRoom()
  useVoice.setState({ room: code, prompt: null, error: null, muted: false })
  sfx.play('chime', { volume: 0.4 })
  S.enterCall()
}

/** Leave the call (mic tracks stopped, audio closed); keeps the listen-only roster socket. */
export function leaveCall() {
  if (!S || !S.inCall) return
  S.exitCall()
  clearLevels()
  useVoice.setState({ phase: 'idle', mic: 'off', talking: false, ptt: false, codec: null })
  sfx.play('close', { volume: 0.45 })
}

/** Close everything voice for this page (left the room / another tab took over). */
export function closeVoice(why?: 'replaced') {
  roomWatch?.()
  roomWatch = null
  S?.close()
  S = null
  clearLevels()
  useVoice.setState({ phase: why === 'replaced' ? 'replaced' : 'idle', mic: 'off', talking: false, ptt: false, roster: [], codec: null, room: null })
}

export function inCall() { return !!S?.inCall }

/** Mic button: toggle self-mute (or retry the mic if it isn't live yet). */
export function toggleMute() {
  const s = useVoice.getState()
  if (!S) { joinCall(); return }
  if (s.mic !== 'on') { void S.startMic(); return }
  setMuted(!s.muted)
}

export function setMuted(v: boolean) {
  useVoice.setState({ muted: v })
  sfx.play(v ? 'tick' : 'pop', { volume: 0.45 })
  S?.sendState()
}

export function setDeaf(v: boolean) {
  useVoice.setState({ deaf: v })
  if (!v) clearLevels()
  S?.sendState()
}

export function setMode(m: VoiceMode) { setVoicePrefs({ mode: m }) }

export function setWhisper(v: boolean) { setVoicePrefs({ whisper: v }) }

export function setDevice(id: string) {
  setVoicePrefs({ deviceId: id })
  if (S && useVoice.getState().mic === 'on') void S.startMic()
}

export function setPtt(v: boolean) {
  if (useVoice.getState().ptt !== v) useVoice.setState({ ptt: v })
}

export function setPlayerVolume(user: string, v: number) {
  setVoicePrefs({ vol: { ...useVoice.getState().vol, [user]: clamp(v, 0, 1.5) } })
}
/**
 * "Mute for me" (a friend, or `pet:<owner>` for a companion): local only, never signalled. The speaker's gain node goes to 0 right
 * away (no wait for the 100 ms mix tick), so unmuting is instant too; people who join later pick the state up from the store.
 */
export function setPlayerHush(user: string, v: boolean) {
  setHush(myNameNow(), user, v)
  S?.mix()
}

/** Host only: mute someone for the whole room. */
export function hostMute(user: string, value: boolean) {
  S?.sendText({ t: 'hostmute', user, value })
}

export function dismissJoin() {
  useVoice.setState({ dismissed: currentRoom(), prompt: null })
}

export async function refreshDevices() {
  try {
    const all = await navigator.mediaDevices.enumerateDevices()
    useVoice.setState({ devices: all.filter((d) => d.kind === 'audioinput') })
  } catch { /* ignore */ }
}

// ───────────── keyboard push-to-talk (hold V) + debug handle ─────────────
let keysInstalled = false
export function installVoiceKeys(): () => void {
  if (keysInstalled || typeof window === 'undefined') return () => {}
  keysInstalled = true
  const down = (e: KeyboardEvent) => {
    if (e.code !== 'KeyV' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTyping() || !S) return
    setPtt(true)
  }
  const up = (e: KeyboardEvent) => { if (e.code === 'KeyV') setPtt(false) }
  const blur = () => setPtt(false)
  window.addEventListener('keydown', down)
  window.addEventListener('keyup', up)
  window.addEventListener('blur', blur)
  const onDev = () => { void refreshDevices() }
  navigator.mediaDevices?.addEventListener?.('devicechange', onDev)
  return () => {
    keysInstalled = false
    window.removeEventListener('keydown', down)
    window.removeEventListener('keyup', up)
    window.removeEventListener('blur', blur)
    navigator.mediaDevices?.removeEventListener?.('devicechange', onDev)
  }
}

// QA / debugging handle (no secrets: levels, counters, onsets). Installed when the voice module loads.
if (typeof window !== 'undefined') {
  ;(window as unknown as { __fbVoice: unknown }).__fbVoice = {
    join: () => joinCall({ confirmed: true }),
    leave: () => leaveCall(),
    listen: () => ensureListening(),
    mute: (v: boolean) => setMuted(v),
    deaf: (v: boolean) => setDeaf(v),
    whisper: (v: boolean) => setWhisper(v),
    ptt: (v: boolean) => setPtt(v),
    stats: () => S?.snapshot() ?? null,
    onsets: () => S?.onsets.slice() ?? [],
    drop: () => S?.dropSocket(),
    level: (u: string) => voiceLevel(u),
    state: () => { const s = useVoice.getState(); return { phase: s.phase, mic: s.mic, muted: s.muted, deaf: s.deaf, talking: s.talking, codec: s.codec, roster: s.roster, whisper: s.whisper } },
    players, me: myPos,
  }
}
