'use client'
/**
 * Voice notes: hold-to-record (≤ 30 s) → one `vnote` message on the game socket → a playable bubble in chat.
 * The server relays to the room only and keeps the newest 20 clips in memory (nothing in the DB).
 * MediaRecorder (Opus in webm/ogg, AAC in mp4 on Safari); without it, 16 kHz μ-law from the capture worklet.
 * Voice notes are never translated.
 */
import { create } from 'zustand'
import { send } from '@/lib/net'
import { useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { setSpeech, loadPrefs } from '@/lib/audio/context'
import { useVoice, setVoicePrefs } from './store'
import { loadVoiceWorklets } from './worklets'
import { ulawEncode, ulawDecode } from './wire'

export const NOTE_MAX_MS = 30000
const MAX_BYTES = 240_000
export type VNote = { id: string; u: string; at: number; ms: number; mime: string; data: string; wave?: number[] }

export const useNotes = create<{ notes: VNote[] }>(() => ({ notes: [] }))
export function addNote(n: VNote) {
  const cur = useNotes.getState().notes
  if (cur.some((x) => x.id === n.id)) return
  useNotes.setState({ notes: [...cur, n].slice(-30) })
}
export function clearNotes() { useNotes.setState({ notes: [] }) }

export const useRec = create<{ state: 'idle' | 'starting' | 'rec'; ms: number; level: number; cancel: boolean; error: string | null }>(() => ({ state: 'idle', ms: 0, level: 0, cancel: false, error: null }))

type Active = { stop: (send: boolean) => void }
let active: Active | null = null

const pickMime = () => {
  if (typeof MediaRecorder === 'undefined') return ''
  for (const m of ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm']) { try { if (MediaRecorder.isTypeSupported(m)) return m } catch { /* ignore */ } }
  return ''
}

const toB64 = (bytes: Uint8Array) => {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
const fromB64 = (b: string) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0))

function bars(levels: number[], n = 40): number[] {
  if (!levels.length) return Array(n).fill(8)
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i / n) * levels.length), b = Math.max(a + 1, Math.floor(((i + 1) / n) * levels.length))
    let m = 0
    for (let k = a; k < b; k++) m = Math.max(m, levels[k] ?? 0)
    out.push(Math.round(Math.min(100, Math.max(6, m * 100))))
  }
  return out
}

/** Ask the browser for the mic once (after our friendly pre-prompt) so later holds are instant. */
export async function primeMic(): Promise<boolean> {
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true })
    s.getTracks().forEach((t) => t.stop())
    setVoicePrefs({ granted: true })
    useVoice.setState({ prompt: null })
    return true
  } catch (e) {
    const name = (e as DOMException)?.name
    useVoice.setState({ prompt: name === 'NotFoundError' ? 'nodevice' : 'denied' })
    return false
  }
}

// Keep the mic stream warm for a few seconds after a note: the next hold starts instantly (getUserMedia costs
// 100-800 ms per call, worst on phones). The browser's mic indicator simply lingers briefly.
const WARM_MS = 6000
let warm: { stream: MediaStream; dev: string; timer: ReturnType<typeof setTimeout> | null } | null = null
const dropWarm = () => { if (warm) { if (warm.timer) clearTimeout(warm.timer); warm.stream.getTracks().forEach((t) => t.stop()); warm = null } }
async function warmStream(audio: MediaTrackConstraints, dev: string): Promise<MediaStream> {
  if (warm && warm.dev === dev && warm.stream.getAudioTracks().some((t) => t.readyState === 'live')) {
    if (warm.timer) clearTimeout(warm.timer)
    warm.timer = null
    return warm.stream
  }
  dropWarm()
  const stream = await navigator.mediaDevices.getUserMedia({ audio })
  warm = { stream, dev, timer: null }
  return stream
}
function releaseStream(stream: MediaStream) {
  if (warm && warm.stream === stream) {
    if (warm.timer) clearTimeout(warm.timer)
    warm.timer = setTimeout(dropWarm, WARM_MS)
  } else stream.getTracks().forEach((t) => t.stop())
}

/** Begin recording (call from a pointerdown). Returns false when the pre-prompt had to be shown instead. */
export async function startNote(): Promise<boolean> {
  if (active || useRec.getState().state !== 'idle') return false
  const v = useVoice.getState()
  if (!v.granted) { useVoice.setState({ prompt: 'pre', preFor: 'note' }); return false }
  if (!navigator.mediaDevices?.getUserMedia) { useVoice.setState({ prompt: 'unsupported' }); return false }
  useRec.setState({ state: 'starting', ms: 0, level: 0, cancel: false, error: null })
  let stream: MediaStream
  try {
    const audio: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
    if (v.deviceId) audio.deviceId = { ideal: v.deviceId }
    stream = await warmStream(audio, v.deviceId)
  } catch (e) {
    useRec.setState({ state: 'idle' })
    const name = (e as DOMException)?.name
    useVoice.setState({ prompt: name === 'NotFoundError' ? 'nodevice' : 'denied' })
    return false
  }
  if (useRec.getState().state !== 'starting') { releaseStream(stream); return false } // released/cancelled while asking
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  const ctx = new Ctor()
  void ctx.resume().catch(() => {})
  const src = ctx.createMediaStreamSource(stream)
  const levels: number[] = []
  const t0 = performance.now()
  let finished = false
  let tick: ReturnType<typeof setInterval> | undefined
  const mime = pickMime()
  const chunks: Blob[] = []
  const ulaw: Uint8Array[] = []
  let mr: MediaRecorder | null = null
  let cap: AudioWorkletNode | null = null
  let analyser: AnalyserNode | null = null
  let buf: Float32Array<ArrayBuffer> | null = null

  const finish = async (doSend: boolean) => {
    if (finished) return
    finished = true
    if (tick) clearInterval(tick)
    const ms = Math.round(performance.now() - t0)
    releaseStream(stream)
    useRec.setState({ state: 'idle', level: 0, ms: 0, cancel: false })
    let payload: { mime: string; bytes: Uint8Array } | null = null
    if (mr) {
      const rec = mr
      payload = await new Promise((res) => {
        rec.onstop = async () => {
          if (!doSend) return res(null)
          const blob = new Blob(chunks, { type: rec.mimeType || mime })
          res({ mime: (rec.mimeType || mime).split(';')[0] === 'audio/webm' ? 'audio/webm;codecs=opus' : rec.mimeType || mime, bytes: new Uint8Array(await blob.arrayBuffer()) })
        }
        try { if (rec.state !== 'inactive') rec.stop(); else rec.onstop?.(new Event('stop')) } catch { res(null) }
      })
    } else if (cap) {
      cap.port.onmessage = null
      try { cap.disconnect() } catch { /* gone */ }
      if (doSend && ulaw.length) {
        const all = new Uint8Array(ulaw.reduce((n, a) => n + a.length, 0))
        let o = 0
        for (const a of ulaw) { all.set(a, o); o += a.length }
        payload = { mime: 'audio/x-ulaw16k', bytes: all }
      }
    }
    try { src.disconnect() } catch { /* gone */ }
    void ctx.close().catch(() => {})
    active = null
    if (!doSend || !payload) return
    if (ms < 500) { useRec.setState({ error: 'Hold a little longer to record' }); setTimeout(() => useRec.setState({ error: null }), 2500); return }
    if (payload.bytes.length > MAX_BYTES) { useRec.setState({ error: 'That one was too long to send' }); setTimeout(() => useRec.setState({ error: null }), 3000); return }
    send({ t: 'vnote', ms: Math.min(NOTE_MAX_MS, ms), mime: payload.mime, data: toB64(payload.bytes), wave: bars(levels) } as never)
    sfx.play('pop', { volume: 0.6 })
  }

  active = { stop: (s) => { void finish(s) } }
  if (mime) {
    analyser = ctx.createAnalyser(); analyser.fftSize = 1024
    src.connect(analyser)
    buf = new Float32Array(analyser.fftSize)
    mr = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 24000 })
    mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
    mr.start(250)
  } else {
    await loadVoiceWorklets(ctx)
    cap = new AudioWorkletNode(ctx, 'fb-voice-capture', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], processorOptions: { targetRate: 16000 } })
    const sink = ctx.createGain(); sink.gain.value = 0
    src.connect(cap); cap.connect(sink).connect(ctx.destination)
    cap.port.onmessage = (e) => {
      const d = e.data as { frame?: Float32Array; rms?: number }
      if (d.frame) { ulaw.push(ulawEncode(d.frame)); levels.push(Math.min(1, (d.rms ?? 0) * 4)) }
    }
  }
  tick = setInterval(() => {
    let lv = 0
    if (analyser && buf) {
      analyser.getFloatTimeDomainData(buf)
      let e = 0
      for (let i = 0; i < buf.length; i++) e += buf[i]! * buf[i]!
      lv = Math.min(1, Math.sqrt(e / buf.length) * 4)
      levels.push(lv)
    } else lv = levels[levels.length - 1] ?? 0
    const ms = performance.now() - t0
    useRec.setState({ state: 'rec', ms, level: lv })
    if (ms >= NOTE_MAX_MS) void finish(true)
  }, 100)
  sfx.play('tick', { volume: 0.5 })
  try { navigator.vibrate?.(10) } catch { /* no haptics */ }
  return true
}

/** Release = send (unless `cancel`). Works while the mic is still being granted, too. */
export function endNote(cancel: boolean) {
  if (active) { active.stop(!cancel); return }
  if (useRec.getState().state === 'starting') useRec.setState({ state: 'idle' })
}
export function setNoteCancel(v: boolean) { if (useRec.getState().cancel !== v) useRec.setState({ cancel: v }) }

// ───────────── playback ─────────────
export const usePlaying = create<{ id: string | null; pos: number }>(() => ({ id: null, pos: 0 }))
let audio: HTMLAudioElement | null = null
let ctxPlay: { ctx: AudioContext; src: AudioBufferSourceNode; gain: GainNode } | null = null
/** whose note is playing (so "mute for me" can silence it at once, mid-clip too) */
let playingFrom: string | null = null
const urls = new Map<string, string>()

/** "Mute for me" applies to a person's voice notes as well: silence the clip that is playing, instantly and reversibly. */
function applyNoteHush() {
  const h = playingFrom !== null && useVoice.getState().hush[playingFrom] === true
  if (audio) audio.muted = h
  if (ctxPlay) ctxPlay.gain.gain.setTargetAtTime(h ? 0 : loadPrefs().voice, ctxPlay.ctx.currentTime, 0.015)
  if (playingFrom !== null) setSpeech('note', h ? 0 : 0.5)
}
if (typeof window !== 'undefined') {
  let was = useVoice.getState().hush
  useVoice.subscribe((s) => { if (s.hush !== was) { was = s.hush; applyNoteHush() } })
}
export const noteHushed = (n: VNote) => !!useVoice.getState().hush[n.u]

export function stopNote() {
  playingFrom = null
  setSpeech('note', 0)
  if (audio) { audio.pause(); audio = null }
  if (ctxPlay) { try { ctxPlay.src.stop() } catch { /* ended */ } void ctxPlay.ctx.close().catch(() => {}); ctxPlay = null }
  usePlaying.setState({ id: null, pos: 0 })
}

export async function playNote(n: VNote) {
  if (usePlaying.getState().id === n.id) { stopNote(); return }
  stopNote()
  if (noteHushed(n)) return // muted for me: nothing to play (the bubble says so)
  playingFrom = n.u
  usePlaying.setState({ id: n.id, pos: 0 })
  setSpeech('note', 0.5) // music + ambience duck under the voice note
  const bytes = fromB64(n.data)
  if (n.mime.startsWith('audio/x-ulaw16k')) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = new Ctor()
    void ctx.resume().catch(() => {})
    const pcm = ulawDecode(bytes)
    const b = ctx.createBuffer(1, pcm.length, 16000)
    b.getChannelData(0).set(pcm)
    const s = ctx.createBufferSource()
    const vg = ctx.createGain(); vg.gain.value = loadPrefs().voice
    s.buffer = b; s.connect(vg).connect(ctx.destination)
    const t0 = ctx.currentTime
    s.onended = () => { if (ctxPlay?.src === s) stopNote() }
    ctxPlay = { ctx, src: s, gain: vg }
    s.start()
    const iv = setInterval(() => { if (ctxPlay?.src !== s) return clearInterval(iv); usePlaying.setState({ pos: Math.min(1, (ctx.currentTime - t0) / b.duration) }) }, 100)
    return
  }
  let url = urls.get(n.id)
  if (!url) { url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: n.mime })); urls.set(n.id, url) }
  const a = new Audio(url)
  a.volume = loadPrefs().voice
  audio = a
  a.ontimeupdate = () => { if (audio === a && a.duration > 0) usePlaying.setState({ pos: Math.min(1, a.currentTime / a.duration) }) }
  a.onended = () => { if (audio === a) stopNote() }
  a.onerror = () => { if (audio === a) stopNote() }
  try { await a.play() } catch { stopNote() }
}

export const isMine = (n: VNote) => n.u === useGame.getState().room?.you.username
