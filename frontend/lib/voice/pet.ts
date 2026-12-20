'use client'
/**
 * The companion pet in the room call: live captions + optional read-aloud.
 *
 * The roster (server, docs/VOICE.md) lists a pet exactly while its owner is in the call. What the pet says arrives the way it
 * always did, as `companion:act chat` on the game socket (MCP `send_chat`). Here that becomes:
 *   - a caption (plain text, capped, auto-fading) for everyone who can see the call panel,
 *   - a "speaking" glow on its tile while the line is on screen / being read,
 *   - optionally the browser's SpeechSynthesis reading it out loud. Off by default, per listener, never sent anywhere.
 * "Mute for me" on a pet (hush key `pet:<owner>`) silences the read-aloud at once and dims its captions (they stay visible).
 */
import { create } from 'zustand'
import { companionBus } from '@/lib/store'
import { onChatTr } from '@/lib/chatTranslate'
import { currentLang } from '@/lib/i18n/client'
import { loadPrefs } from '@/lib/audio/context'
import { useVoice, petHushKey, setVoicePrefs } from './store'
import { inCall } from './client'
import { onHeardAct, stopTalk } from './talk'

export const CAPTION_MAX = 160
export type PetCaption = { id: string; pet: string; owner: string; name: string; kind: 'claude' | 'chatgpt'; text: string; at: number }

type PetCall = {
  /** latest caption per pet id */
  captions: Record<string, PetCaption>
  /** pet ids that are "speaking" right now (line on its way out / being read) */
  speaking: Record<string, true>
}
export const usePetCall = create<PetCall>(() => ({ captions: {}, speaking: {} }))

/** one plain line, no control characters, capped (the chat itself keeps the full 280) */
export function captionText(raw: unknown, max = CAPTION_MAX): string {
  const t = typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim() : ''
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t
}

export const ttsSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'

/** Devanagari text is read with a Hindi voice; everything else follows the UI language (Hinglish is Roman-script Hindi → en-IN). */
export function ttsLang(text: string, lang = currentLang()): string {
  if (/[\u0900-\u097F]/.test(text)) return 'hi-IN'
  return lang === 'en' ? 'en-US' : 'en-IN'
}

function pickVoice(lang: string): SpeechSynthesisVoice | null {
  const all = window.speechSynthesis.getVoices()
  const norm = (v: SpeechSynthesisVoice) => v.lang.replace('_', '-').toLowerCase()
  const want = lang.toLowerCase()
  return all.find((v) => norm(v) === want) ?? all.find((v) => norm(v).startsWith(want.slice(0, 2))) ?? null
}

const timers = new Map<string, { cap?: ReturnType<typeof setTimeout>; talk?: ReturnType<typeof setTimeout> }>()

function setSpeaking(pet: string, on: boolean) {
  const cur = usePetCall.getState().speaking
  if (on === !!cur[pet]) return
  const next = { ...cur }
  if (on) next[pet] = true; else delete next[pet]
  usePetCall.setState({ speaking: next })
}

/** read a caption aloud (only for someone who is in the call, not deafened, with read-aloud on and the pet not muted for them) */
function readAloud(c: PetCaption): boolean {
  const s = useVoice.getState()
  if (!s.petTts || s.deaf || s.hush[petHushKey(c.owner)] || !ttsSupported() || !inCall()) return false
  const lang = ttsLang(c.text)
  const voice = pickVoice(lang)
  if (lang === 'hi-IN' && !voice) return false // no Hindi voice installed: an English voice would mangle it, the caption stays
  const u = new SpeechSynthesisUtterance(c.text)
  u.lang = lang
  if (voice) u.voice = voice
  u.pitch = c.kind === 'claude' ? 0.85 : 1.3 // the dog rumbles, the cat chirps
  u.rate = 1.02
  u.volume = Math.min(1, loadPrefs().voice)
  const done = () => setSpeaking(c.pet, false)
  u.onstart = () => setSpeaking(c.pet, true)
  u.onend = done
  u.onerror = done
  window.speechSynthesis.cancel() // latest line wins: a live call, not a queue
  window.speechSynthesis.speak(u)
  setSpeaking(c.pet, true)
  return true
}

function onChat(a: { id: string; owner: string; action: string; data?: Record<string, unknown> }) {
  if (a.action === 'heard') { onHeardAct(a); return }
  if (a.action !== 'chat') return
  const slot = useVoice.getState().roster.find((r) => r.kind === 'pet' && r.user === a.id)
  if (!slot) return // its owner isn't in the call: the line is in the chat as always
  const text = captionText(a.data?.text)
  if (!text) return
  const cap: PetCaption = { id: typeof a.data?.id === 'string' ? a.data.id : `${a.id}:${Date.now()}`, pet: a.id, owner: a.owner, name: slot.name ?? 'Pet', kind: slot.petKind === 'chatgpt' ? 'chatgpt' : 'claude', text, at: Date.now() }
  usePetCall.setState({ captions: { ...usePetCall.getState().captions, [a.id]: cap } })
  const t = timers.get(a.id) ?? {}
  timers.set(a.id, t)
  if (t.cap) clearTimeout(t.cap)
  if (t.talk) clearTimeout(t.talk)
  t.cap = setTimeout(() => {
    const rest = { ...usePetCall.getState().captions }
    delete rest[a.id]
    usePetCall.setState({ captions: rest })
  }, Math.min(16000, Math.max(6000, 4000 + text.length * 60)))
  if (!readAloud(cap)) {
    setSpeaking(a.id, true)
    t.talk = setTimeout(() => setSpeaking(a.id, false), Math.min(5000, Math.max(1800, text.length * 55)))
  }
}

/** Per-listener read-aloud toggle (persisted with the other voice prefs). Turning it on inside the click also unlocks speech on Safari/iOS. */
export function setPetTts(on: boolean) {
  setVoicePrefs({ petTts: on })
  if (!ttsSupported()) return
  if (on) { window.speechSynthesis.getVoices(); window.speechSynthesis.speak(new SpeechSynthesisUtterance('')) } else stopPetSpeech()
}

export function stopPetSpeech() {
  if (ttsSupported()) window.speechSynthesis.cancel()
  usePetCall.setState({ speaking: {} })
}

/** Wire the listeners once (called by the single voice layer). Returns the cleanup. */
export function installPetCall(): () => void {
  const offBus = companionBus.on(onChat)
  // a translation of the pet's line into my language replaces the caption text (the line was already shown / read as sent)
  const offTr = onChatTr((m) => {
    if (m.lang !== currentLang()) return
    const { captions } = usePetCall.getState()
    const hit = Object.values(captions).find((c) => c.id === m.id)
    if (hit) usePetCall.setState({ captions: { ...captions, [hit.pet]: { ...hit, text: captionText(m.text) || hit.text } } })
  })
  // muting a pet for me silences what is being read at once; leaving the call (or the owner leaving it) ends the captions too
  let hush = useVoice.getState().hush
  let phase = useVoice.getState().phase
  const offStore = useVoice.subscribe((s) => {
    if (s.hush !== hush) {
      const was = hush
      hush = s.hush
      if (Object.keys(hush).some((k) => k.startsWith('pet:') && hush[k] && !was[k])) stopPetSpeech()
    }
    if (s.phase !== phase) { phase = s.phase; if (phase === 'idle') { stopPetSpeech(); stopTalk() } }
    const live = usePetCall.getState().captions
    const ids = Object.keys(live)
    if (ids.length) {
      const here = new Set(s.roster.filter((r) => r.kind === 'pet').map((r) => r.user))
      const gone = ids.filter((id) => !here.has(id))
      if (gone.length) {
        const next = { ...live }
        for (const id of gone) { delete next[id]; setSpeaking(id, false) }
        usePetCall.setState({ captions: next })
      }
    }
  })
  return () => { offBus(); offTr(); offStore(); stopPetSpeech(); stopTalk(); for (const t of timers.values()) { clearTimeout(t.cap); clearTimeout(t.talk) }; timers.clear(); usePetCall.setState({ captions: {}, speaking: {} }) }
}
