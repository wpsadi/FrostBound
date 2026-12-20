'use client'
/**
 * Voice UI state (zustand) + persisted prefs + the high-frequency speaking levels (plain Map, no React).
 *
 * Selectors: only pick primitives or stored references (zustand v5 — never build arrays/objects in a selector).
 */
import { create } from 'zustand'
import type { RosterSlot } from './wire'
import { setSpeech } from '@/lib/audio/context'

export type CallPhase = 'idle' | 'connecting' | 'live' | 'reconnecting' | 'replaced'
export type MicState = 'off' | 'pending' | 'on' | 'denied' | 'nodevice' | 'error'
export type VoiceMode = 'open' | 'ptt'
/** the friendly card shown before / instead of the browser's permission dialog */
export type VoicePrompt = null | 'pre' | 'denied' | 'nodevice' | 'unsupported'

type Prefs = {
  mode: VoiceMode
  deviceId: string
  /** per-player volume 0..1.5 (default 1) */
  vol: Record<string, number>
  /** "Village whisper": proximity voice (off by default — the room is one group call) */
  whisper: boolean
  /** remembered: they already said yes to the mic once (skip the pre-prompt next time) */
  granted: boolean
  /** read the companion's call replies aloud (browser SpeechSynthesis; off by default, only affects this listener) */
  petTts: boolean
}

const KEY = 'frostbound.voice.v1'
const DEFAULT: Prefs = { mode: 'open', deviceId: '', vol: {}, whisper: false, granted: false, petTts: false }

function loadPrefs(): Prefs {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(KEY) : null
    if (raw) {
      const j = JSON.parse(raw) as Partial<Prefs>
      return {
        mode: j.mode === 'ptt' ? 'ptt' : 'open',
        deviceId: typeof j.deviceId === 'string' ? j.deviceId : '',
        vol: j.vol && typeof j.vol === 'object' ? j.vol : {},
        whisper: j.whisper === true,
        granted: j.granted === true,
        petTts: j.petTts === true,
      }
    }
  } catch { /* storage blocked */ }
  return { ...DEFAULT }
}

export type VoiceState = Prefs & {
  /**
   * "Mute for me": per-participant local mute, key = username (or `pet:<owner>` for a companion). Never sent to anyone; kept in
   * sessionStorage per signed-in user (see hydrateHush), so it survives a reload but not a new browser session.
   */
  hush: Record<string, boolean>
  phase: CallPhase
  mic: MicState
  muted: boolean
  deaf: boolean
  /** push-to-talk currently held (V key / long-press) */
  ptt: boolean
  /** my voice is going out right now (gate open / PTT held) */
  talking: boolean
  roster: RosterSlot[]
  codec: 'opus' | 'ulaw' | null
  prompt: VoicePrompt
  /** what the pre-prompt card is for: joining the call, or recording a voice note */
  preFor: 'call' | 'note'
  /** room whose join card was dismissed (per room code) */
  dismissed: string | null
  error: string | null
  devices: MediaDeviceInfo[]
  /** room the call belongs to */
  room: string | null
}

export const useVoice = create<VoiceState>(() => ({
  ...DEFAULT,
  hush: {},
  phase: 'idle', mic: 'off', muted: false, deaf: false, ptt: false, talking: false,
  roster: [], codec: null, prompt: null, preFor: 'call', dismissed: null, error: null, devices: [], room: null,
}))

let hydrated = false
/** read persisted prefs once on the client (keeps SSR markup identical) */
export function hydrateVoicePrefs() {
  if (hydrated || typeof window === 'undefined') return
  hydrated = true
  useVoice.setState(loadPrefs())
}

export function setVoicePrefs(patch: Partial<Prefs>) {
  useVoice.setState(patch)
  const s = useVoice.getState()
  const p: Prefs = { mode: s.mode, deviceId: s.deviceId, vol: s.vol, whisper: s.whisper, granted: s.granted, petTts: s.petTts }
  try { window.localStorage.setItem(KEY, JSON.stringify(p)) } catch { /* ignore */ }
}

// ───────────── "mute for me" (session, per signed-in user) ─────────────
const HUSH_KEY = 'frostbound.voice.hush.'
/** the hush key of someone's companion pet (a pet is muted separately from its owner) */
export const petHushKey = (owner: string) => `pet:${owner}`
let hushFor: string | null = null

/** Load `me`'s muted list from sessionStorage (once per user; a different account in the same tab gets its own). */
export function hydrateHush(me: string) {
  if (!me || hushFor === me || typeof window === 'undefined') return
  hushFor = me
  let hush: Record<string, boolean> = {}
  try {
    const j = JSON.parse(window.sessionStorage.getItem(HUSH_KEY + me) ?? '{}') as Record<string, unknown>
    for (const [k, v] of Object.entries(j)) if (v === true) hush[k] = true
  } catch { hush = {} }
  useVoice.setState({ hush })
}

export function setHush(me: string, user: string, value: boolean) {
  hydrateHush(me)
  const hush = { ...useVoice.getState().hush }
  if (value) hush[user] = true; else delete hush[user]
  useVoice.setState({ hush })
  try { window.sessionStorage.setItem(HUSH_KEY + me, JSON.stringify(hush)) } catch { /* storage blocked: still muted until reload */ }
}

// ───────────── speaking levels (smoothed, 0..1) ─────────────
/** raw targets fed by the audio graph / roster; smoothed values below are what the UI and the world read */
const rawLevels = new Map<string, number>()
const levels = new Map<string, number>()
let smoother: ReturnType<typeof setInterval> | null = null

export function setRawLevel(user: string, v: number) {
  rawLevels.set(user, v)
  if (!smoother && typeof window !== 'undefined') {
    smoother = setInterval(() => {
      let any = false
      let loud = 0
      for (const [u, target] of rawLevels) {
        const cur = levels.get(u) ?? 0
        // fast attack, slow-ish release: rings bloom with the first syllable and breathe out, never flicker
        const next = cur + (target - cur) * (target > cur ? 0.55 : 0.14)
        if (next < 0.004 && target === 0) { levels.delete(u); rawLevels.delete(u); continue }
        levels.set(u, next)
        if (next > loud) loud = next
        any = true
      }
      // music + ambience duck under whoever is talking (self included); friends' voices stay at full volume
      setSpeech('call', loud)
      if (!any && smoother) { clearInterval(smoother); smoother = null; setSpeech('call', 0) }
    }, 33)
  }
}

/** Smoothed speaking level of a user (0 = quiet). Cheap: call it every frame. */
export function voiceLevel(user: string): number {
  return levels.get(user) ?? 0
}

export function clearLevels() {
  setSpeech('call', 0)
  rawLevels.clear()
  levels.clear()
}
