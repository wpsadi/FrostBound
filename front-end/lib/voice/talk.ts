'use client'
/**
 * "Talk to <pet>": hold the button on your own pet's call tile, speak, let go. The clip goes to the server
 * (POST /api/voice/transcribe?for=pet, docs/VOICE.md), is turned into text there and lands in the pet's inbox like a typed
 * "@Name …" message. The state machine here drives the tile: rec → sending → sent (what we heard, as plain text) → heard
 * (the agent really read it: the `companion:act heard` receipt). Nothing is recorded unless the button is held.
 */
import { create } from 'zustand'
import { getToken } from '@/lib/api'
import { currentLang } from '@/lib/i18n/client'
import { useVoice } from './store'
import type { DictKey } from '@/lib/i18n/dict'
import { apiUrl } from '@/lib/endpoint'

export const TALK_MAX_MS = 15000
export const TALK_MIN_MS = 450

export type TalkState = 'idle' | 'rec' | 'sending' | 'sent' | 'heard' | 'error'
type Talk = { state: TalkState; text: string; error: DictKey | null; ms: number; pet: string | null }
export const usePetTalk = create<Talk>(() => ({ state: 'idle', text: '', error: null, ms: 0, pet: null }))
const set = (p: Partial<Talk>) => usePetTalk.setState(p)

type Rec = { mr: MediaRecorder; stream: MediaStream; t0: number; chunks: Blob[]; timer: ReturnType<typeof setTimeout>; tick: ReturnType<typeof setInterval>; cancel: boolean; petId: string }
let rec: Rec | null = null
let fade: ReturnType<typeof setTimeout> | null = null
const later = (ms: number, fn: () => void) => { if (fade) clearTimeout(fade); fade = setTimeout(() => { fade = null; fn() }, ms) }

const pickMime = () => {
  if (typeof MediaRecorder === 'undefined') return ''
  for (const m of ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm']) { try { if (MediaRecorder.isTypeSupported(m)) return m } catch { /* ignore */ } }
  return ''
}
export const talkSupported = () => typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'

function release() {
  if (!rec) return
  clearTimeout(rec.timer); clearInterval(rec.tick)
  for (const t of rec.stream.getTracks()) t.stop()
  rec = null
}

/** pointer / key down on the pet tile's talk button */
export async function beginTalk(petId: string): Promise<boolean> {
  if (rec || !talkSupported() || usePetTalk.getState().state === 'sending') return false
  if (fade) { clearTimeout(fade); fade = null }
  set({ state: 'rec', ms: 0, text: '', error: null, pet: petId })
  try {
    const deviceId = useVoice.getState().deviceId
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) } })
    if (usePetTalk.getState().state !== 'rec') { for (const t of stream.getTracks()) t.stop(); return false } // let go before the mic opened
    const mime = pickMime()
    const mr = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 32000 })
    const t0 = performance.now()
    const r: Rec = { mr, stream, t0, chunks: [], cancel: false, petId, timer: setTimeout(() => endTalk(), TALK_MAX_MS), tick: setInterval(() => set({ ms: performance.now() - t0 }), 100) }
    rec = r
    mr.ondataavailable = (e) => { if (e.data.size) r.chunks.push(e.data) }
    mr.onstop = () => void finish(r)
    mr.start(250)
    return true
  } catch {
    set({ state: 'error', error: 'voice.talk.mic' })
    later(4000, () => set({ state: 'idle', error: null }))
    return false
  }
}

/** pointer / key up (or cancel) */
export function endTalk(cancel = false) {
  if (!rec) { if (usePetTalk.getState().state === 'rec') set({ state: 'idle' }); return }
  rec.cancel = cancel
  clearTimeout(rec.timer); clearInterval(rec.tick)
  try { if (rec.mr.state !== 'inactive') rec.mr.stop(); else void finish(rec) } catch { void finish(rec) }
}

async function finish(r: Rec) {
  const ms = performance.now() - r.t0
  const type = r.mr.mimeType || 'audio/webm'
  release()
  if (r.cancel || !r.chunks.length) { set({ state: 'idle' }); return }
  if (ms < TALK_MIN_MS) { set({ state: 'error', error: 'voice.talk.short' }); later(2500, () => set({ state: 'idle', error: null })); return }
  set({ state: 'sending', ms })
  try {
    const t = getToken()
    const res = await fetch(apiUrl(`/api/voice/transcribe?for=pet&lang=${currentLang()}&ms=${Math.round(ms)}`), {
      method: 'POST', headers: { 'content-type': type.split(';')[0] || 'audio/webm', ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: new Blob(r.chunks, { type }),
    })
    const j = (await res.json().catch(() => ({}))) as { text?: string; empty?: boolean; pet?: { heard?: boolean } | null; petError?: string; error?: string }
    if (!res.ok) {
      const slow = ['too_fast', 'busy', 'too_many', 'upstream_busy'].includes(j.error ?? '')
      set({ state: 'error', error: slow ? 'voice.talk.slow' : j.error === 'ai_off' || j.error === 'ai_unavailable' ? 'voice.talk.off' : j.error === 'too_long' || j.error === 'too_large' ? 'voice.talk.long' : 'voice.talk.fail' })
      later(4500, () => set({ state: 'idle', error: null }))
      return
    }
    if (j.empty || !j.text) { set({ state: 'error', error: 'voice.talk.nothing' }); later(3500, () => set({ state: 'idle', error: null })); return }
    if (!j.pet) { set({ state: 'error', error: j.petError === 'busy' ? 'voice.talk.slow' : 'voice.talk.nopet', text: j.text }); later(4500, () => set({ state: 'idle', error: null })); return }
    set({ state: 'sent', text: j.text })
    later(9000, () => { if (usePetTalk.getState().state === 'sent') set({ state: 'idle' }) })
  } catch {
    set({ state: 'error', error: 'voice.talk.fail' })
    later(4500, () => set({ state: 'idle', error: null }))
  }
}

/** companion:act `heard` (read receipt): the agent has read what was said to it */
export function onHeardAct(a: { id: string; action: string }) {
  const s = usePetTalk.getState()
  if (a.action !== 'heard' || s.state !== 'sent' || s.pet !== a.id) return
  set({ state: 'heard' })
  later(6000, () => { if (usePetTalk.getState().state === 'heard') set({ state: 'idle' }) })
}

export function stopTalk() { endTalk(true); if (fade) { clearTimeout(fade); fade = null } set({ state: 'idle', error: null, text: '' }) }
