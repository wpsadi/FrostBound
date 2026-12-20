// Shared WebAudio graph for Frostbound. SSR-safe: nothing touches `window` at module load.
//
//   sfxBus ──────────────┐
//                        ├──> master ──> glue compressor ──> trim ──> brickwall limiter ──> destination
//  musicBus ──> musicDuck┘        ▲
//  reverbSend ──> [feedback delay "reverb"] ──┘
//
// The AudioContext is only created inside `unlockAudio()` (call it from a user gesture).
// `duck(ms, depth)` lowers music (and, gently, ambience) under big moments; see the bottom of this file.

type Prefs = {
  music: number
  /** wind / fire / village ambience bed */
  amb: number
  sfx: number
  /** other players' voices, voice notes (applied by lib/voice) */
  voice: number
  /** one-tap "Quiet music": music + ambience at a fraction of their sliders */
  quiet: boolean
  muted: boolean
}

const PREFS_KEY = 'frostbound.audio.v1'
const PREFS_VERSION = 2
// Music and ambience sit UNDER voices and chat by default; voices stay at full volume.
const DEFAULT_PREFS: Prefs = { music: 0.18, amb: 0.25, sfx: 0.5, voice: 1, quiet: false, muted: false }
/** factor applied to music + ambience while "Quiet music" is on */
export const QUIET_FACTOR = 0.4
const OLD_DEFAULTS = { music: 0.5, sfx: 0.8 }

let prefsCache: Prefs | null = null

export function loadPrefs(): Prefs {
  if (prefsCache) return prefsCache
  let p: Prefs = { ...DEFAULT_PREFS }
  try {
    if (typeof window !== 'undefined') {
      const raw = window.localStorage.getItem(PREFS_KEY)
      if (raw) {
        const j = JSON.parse(raw) as Partial<Prefs> & { v?: number }
        // migration: a stored value equal to the OLD default was never chosen by the user: take the new default
        const old = (j.v ?? 1) < PREFS_VERSION
        const pick = (k: 'music' | 'sfx') =>
          typeof j[k] !== 'number' || (old && Math.abs((j[k] as number) - OLD_DEFAULTS[k]) < 1e-6) ? p[k] : clamp01(j[k] as number)
        p = {
          music: pick('music'),
          amb: typeof j.amb === 'number' ? clamp01(j.amb) : p.amb,
          sfx: pick('sfx'),
          voice: typeof j.voice === 'number' ? clamp01(j.voice) : p.voice,
          quiet: j.quiet === true,
          muted: typeof j.muted === 'boolean' ? j.muted : p.muted,
        }
      }
    }
  } catch {
    /* storage blocked */
  }
  prefsCache = p
  return p
}

export function savePrefs(patch: Partial<Prefs>) {
  const p = { ...loadPrefs(), ...patch }
  prefsCache = p
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(PREFS_KEY, JSON.stringify({ ...p, v: PREFS_VERSION }))
  } catch {
    /* ignore */
  }
}

export const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0)

export interface AudioGraph {
  ctx: AudioContext
  master: GainNode
  sfxBus: GainNode
  musicBus: GainNode
  /** wind / fire / positional ambience bed (its own slider) */
  ambBus: GainNode
  /** sits between musicBus and master; only the duck envelope touches it */
  musicDuck: GainNode
  /** same for the ambience bed (ambBus -> ambDuck -> master) */
  ambDuck: GainNode
  reverbSend: GainNode
  noise: AudioBuffer
}

let graph: AudioGraph | null = null
const unlockListeners = new Set<() => void>()

type WinWithWebkit = Window & { webkitAudioContext?: typeof AudioContext }

function build(): AudioGraph | null {
  if (typeof window === 'undefined') return null
  const Ctor = window.AudioContext ?? (window as WinWithWebkit).webkitAudioContext
  if (!Ctor) return null
  let ctx: AudioContext
  try {
    ctx = new Ctor({ latencyHint: 'interactive' })
  } catch {
    return null
  }
  const prefs = loadPrefs()

  // Bus dynamics: a soft "glue" compressor that tames stacked chimes/cheers, a small trim, then a fast
  // brickwall-ish limiter so six friends cheering at once can never clip or get harsh.
  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = -6 // SFX + music peaks stay below call voices (which bypass this graph)
  limiter.knee.value = 0
  limiter.ratio.value = 20
  limiter.attack.value = 0.001
  limiter.release.value = 0.12
  limiter.connect(ctx.destination)
  const trim = ctx.createGain()
  trim.gain.value = 0.9
  trim.connect(limiter)
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -18
  comp.knee.value = 14
  comp.ratio.value = 3.5
  comp.attack.value = 0.006
  comp.release.value = 0.25
  comp.connect(trim)

  const master = ctx.createGain()
  master.gain.value = prefs.muted ? 0 : 1
  master.connect(comp)

  const sfxBus = ctx.createGain()
  sfxBus.gain.value = prefs.sfx
  sfxBus.connect(master)

  const ambBus = ctx.createGain()
  ambBus.gain.value = prefs.amb * (prefs.quiet ? QUIET_FACTOR : 1)
  const ambDuck = ctx.createGain()
  ambDuck.gain.value = 1
  ambBus.connect(ambDuck)
  ambDuck.connect(master)

  // Music starts from silence and rises to its level over ~2.5 s on first unlock (no jump or pop).
  const musicBus = ctx.createGain()
  const musicTarget = prefs.music * (prefs.quiet ? QUIET_FACTOR : 1)
  musicBus.gain.setValueAtTime(0, ctx.currentTime)
  musicBus.gain.linearRampToValueAtTime(musicTarget, ctx.currentTime + 2.5)
  const musicDuck = ctx.createGain()
  musicDuck.gain.value = 1
  musicBus.connect(musicDuck)
  musicDuck.connect(master)

  // Cheap "reverb": two cross-fed feedback delays with damping (no convolution).
  const reverbSend = ctx.createGain()
  reverbSend.gain.value = 1
  const wet = ctx.createGain()
  wet.gain.value = 0.32
  wet.connect(master)
  const pre = ctx.createBiquadFilter()
  pre.type = 'highpass'
  pre.frequency.value = 280
  reverbSend.connect(pre)
  const taps: Array<[number, number]> = [
    [0.083, 0.42],
    [0.131, 0.38],
  ]
  for (const [time, fb] of taps) {
    const d = ctx.createDelay(1)
    d.delayTime.value = time
    const damp = ctx.createBiquadFilter()
    damp.type = 'lowpass'
    damp.frequency.value = 3200
    const g = ctx.createGain()
    g.gain.value = fb
    pre.connect(d)
    d.connect(damp)
    damp.connect(g)
    g.connect(d)
    damp.connect(wet)
  }

  // 2s of white noise, shared by every noise-based sound.
  const len = Math.floor(ctx.sampleRate * 2)
  const noise = ctx.createBuffer(1, len, ctx.sampleRate)
  const data = noise.getChannelData(0)
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1

  return { ctx, master, sfxBus, musicBus, ambBus, ambDuck, musicDuck, reverbSend, noise }
}

/** Returns the graph if it was already created (never creates it). */
export function getGraph(): AudioGraph | null {
  return graph
}

export function isUnlocked(): boolean {
  return !!graph && graph.ctx.state === 'running'
}

let unlockingSince = 0
const pendingPlays: Array<{ at: number; fn: () => void }> = []
let pendingBuild = false
// Is a pointer held down right now? The first gesture is usually a pointerdown, and the click (with
// the UI's visible reaction) only comes on release: building the context mid-press would land the
// whole cost in front of that click. Tracked from module load (cheap passive listeners).
let pressing = false
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => { pressing = true }, { capture: true, passive: true })
  const up = () => { pressing = false }
  window.addEventListener('pointerup', up, { capture: true, passive: true })
  window.addEventListener('pointercancel', up, { capture: true, passive: true })
}

function buildNow() {
  pendingBuild = false
  if (graph) return
  graph = build()
  if (graph) startGraph(graph, true)
  else unlockingSince = 0
}

/** Create the context just after the gesture's own reaction (click handler + its frame) has run. */
function scheduleBuild() {
  if (pendingBuild || graph) return
  pendingBuild = true
  // ≤ 1 s timers keep WebKit's gesture token; Chrome/Firefox only need sticky activation
  const later = () => setTimeout(buildNow, 40)
  if (!pressing) return void later()
  // release = the click (or touchend: WebKit's activation event) that follows; pointerup only as a
  // fallback for presses that never become a click (drags), and a cap for very long presses
  const evs = ['click', 'touchend', 'pointercancel'] as const
  let done = false
  const release = () => {
    if (done) return
    done = true
    for (const e of evs) window.removeEventListener(e, release, true)
    window.removeEventListener('pointerup', onUp, true)
    later()
  }
  const onUp = () => setTimeout(release, 60)
  for (const e of evs) window.addEventListener(e, release, true)
  window.addEventListener('pointerup', onUp, true)
  setTimeout(release, 900)
}

function notifyUnlocked() {
  unlockingSince = 0
  for (const cb of Array.from(unlockListeners)) {
    try {
      cb()
    } catch {
      /* ignore */
    }
  }
  const now = performance.now()
  for (const p of pendingPlays.splice(0)) {
    if (now - p.at > 400) continue // too late to still feel like the answer to the tap
    try {
      p.fn()
    } catch {
      /* ignore */
    }
  }
}

function startGraph(g: AudioGraph, fresh: boolean) {
  if (g.ctx.state !== 'running') {
    unlockingSince ||= performance.now()
    g.ctx.resume().then(notifyUnlocked, () => {
      unlockingSince = 0
    })
  } else if (fresh) {
    notifyUnlocked()
  }
}

/** Browsers that honour *sticky* activation for audio (Chrome, Firefox, Safari ≥16.4 via its gesture-token timers). */
const hasActivationApi = () => typeof navigator !== 'undefined' && 'userActivation' in navigator

/**
 * Create/resume the AudioContext. Call from a user gesture. Safe to call often.
 *
 * Inside a gesture the only synchronous work is `ctx.resume()` (cheap). Creating the context is NOT
 * cheap: `new AudioContext()` does a blocking round-trip to the audio service (measured 100–250 ms on
 * a busy machine), plus the bus graph and the noise buffer. So when the context doesn't exist yet it
 * is built on a short timer instead — after the tap's visual reaction has painted. That still counts
 * as "after a user gesture": Chrome/Firefox use sticky activation, WebKit carries the gesture token
 * through timers ≤ 1 s. Sounds requested meanwhile are replayed on unlock (`whenUnlocked`).
 */
export function unlockAudio(): AudioGraph | null {
  if (typeof window === 'undefined') return null
  if (graph) {
    startGraph(graph, false)
    return graph
  }
  if (hasActivationApi()) {
    unlockingSince ||= performance.now()
    scheduleBuild()
    return null
  }
  graph = build()
  if (graph) startGraph(graph, true)
  return graph
}

/**
 * Build the graph ahead of time, outside any gesture, when that can't block a tap and won't trip the
 * autoplay policy (the page already had a user gesture, e.g. the login click before a soft navigation).
 * Call from idle time. No-op if it exists or the page has never been activated.
 */
export function prepareAudio() {
  if (graph || typeof window === 'undefined') return
  const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation
  if (!ua?.hasBeenActive) return
  graph = build()
  if (graph) startGraph(graph, true)
}

/** An unlock is under way (gesture seen, context being created / resumed). */
export function isUnlocking(): boolean {
  return unlockingSince > 0 && performance.now() - unlockingSince < 1500
}

/** Run `fn` once audio is unlocked if that happens within ~0.4 s; drop it otherwise. */
export function whenUnlocked(fn: () => void) {
  if (pendingPlays.length < 16) pendingPlays.push({ at: performance.now(), fn })
}

/** Subscribe to "audio is now unlocked". Returns unsubscribe. */
export function onUnlock(cb: () => void): () => void {
  unlockListeners.add(cb)
  return () => unlockListeners.delete(cb)
}

/** Voices slider (call voices + voice notes; default 100 %). lib/voice listens for `fb:audio-prefs`. */
export function setVoiceVolume(v: number) {
  savePrefs({ voice: clamp01(v) })
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('fb:audio-prefs'))
}

/** effective level of the music / ambience buses: slider x "Quiet music" */
export function busLevel(bus: 'music' | 'amb'): number {
  const p = loadPrefs()
  return (bus === 'music' ? p.music : p.amb) * (p.quiet ? QUIET_FACTOR : 1)
}

export function setBusLevel(bus: 'sfx' | 'music' | 'amb', v: number) {
  if (!graph) return
  const node = bus === 'sfx' ? graph.sfxBus : bus === 'music' ? graph.musicBus : graph.ambBus
  const t = graph.ctx.currentTime
  node.gain.cancelScheduledValues(t) // also cancels the unlock fade-in ramp
  node.gain.setTargetAtTime(clamp01(v), t, 0.05)
}

export function setMasterMuted(m: boolean) {
  if (!graph) return
  graph.master.gain.setTargetAtTime(m ? 0 : 1, graph.ctx.currentTime, 0.05)
}

let gestureInstalled = false
/** One-time global listener that unlocks audio on the first user interaction. */
export function installGestureUnlock(extra?: () => void) {
  if (typeof window === 'undefined') return
  if (extra) onUnlockGesture.add(extra)
  if (gestureInstalled) return
  gestureInstalled = true
  const handler = () => {
    unlockAudio()
    for (const cb of Array.from(onUnlockGesture)) {
      try {
        cb()
      } catch {
        /* ignore */
      }
    }
    if (isUnlocked()) {
      window.removeEventListener('pointerdown', handler, true)
      window.removeEventListener('keydown', handler, true)
      window.removeEventListener('touchend', handler, true)
    }
  }
  window.addEventListener('pointerdown', handler, true)
  window.addEventListener('keydown', handler, true)
  window.addEventListener('touchend', handler, true)
}
const onUnlockGesture = new Set<() => void>()

// ───────────────────────────── ducking ─────────────────────────────
//
// One envelope for the whole app. `duck(ms, depth)` pulls the duck level down to `depth` (0..1, default
// 0.35) in ~120 ms, holds it for `ms`, then releases over ~0.9 s. Overlapping ducks merge (the deepest
// depth and the latest end win), so a reveal followed by a keepsake chord doesn't pump. Listeners (music
// streams, the ambience bus) get the new target + a time constant and ease towards it themselves.

/** `level` = big-moment duck (sfx.duck); `speech` = talking duck (1 = none). Music uses min of both. */
type DuckListener = (level: number, timeConstant: number, speech: number) => void
const duckListeners = new Set<DuckListener>()
let duckDepth = 1
let duckUntil = 0
let duckTimer: ReturnType<typeof setTimeout> | null = null

function emitDuck(level: number, tc: number) {
  if (graph) {
    const p = graph.musicDuck.gain
    const t = graph.ctx.currentTime
    p.cancelScheduledValues(t)
    p.setTargetAtTime(Math.min(level, speechDepth), t, tc)
    // the ambience bed dips about half as much for big moments, but just as deep for talking
    const a = graph.ambDuck.gain
    a.cancelScheduledValues(t)
    a.setTargetAtTime(Math.min(1 - (1 - level) * 0.55, speechDepth), t, tc)
  }
  for (const cb of Array.from(duckListeners)) {
    try {
      cb(level, tc, speechDepth)
    } catch {
      /* ignore */
    }
  }
}

/** Current duck target (1 = not ducked). */
export function duckLevel(): number {
  return duckUntil > now() ? duckDepth : 1
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

export function duck(ms = 2500, depth = 0.35) {
  if (typeof window === 'undefined') return
  const hold = Math.max(150, Math.min(15000, Number.isFinite(ms) ? ms : 2500))
  const d = Math.max(0.05, Math.min(1, Number.isFinite(depth) ? depth : 0.35))
  const t = now()
  const active = duckUntil > t
  const nextDepth = active ? Math.min(duckDepth, d) : d
  const nextUntil = Math.max(duckUntil, t + hold)
  if (!active || nextDepth !== duckDepth) emitDuck(nextDepth, 0.12)
  duckDepth = nextDepth
  duckUntil = nextUntil
  if (duckTimer) clearTimeout(duckTimer)
  duckTimer = setTimeout(() => {
    duckTimer = null
    duckDepth = 1
    emitDuck(1, 0.9 / 3)
  }, Math.max(0, duckUntil - t))
}

/** Subscribe to duck changes. Returns unsubscribe. */
export function onDuck(cb: DuckListener): () => void {
  duckListeners.add(cb)
  return () => duckListeners.delete(cb)
}

// ───────────────────────────── speech ducking ─────────────────────────────
//
// Music and ambience get out of the way of talking: anyone speaking in the room call, a voice note, an NPC
// babble. Sources report a level 0..1 with `setSpeech(source, level)`; the loudest one wins. Depth is ~0.3
// (-70%) at the first syllable and dips towards ~0.15 as the speaker gets louder. Attack ~0.25 s, and after
// the last source stops it holds 250 ms (no pumping between words) and fades back over ~600 ms.

const SPEECH_ON = 0.04
const speechSrc = new Map<string, number>()
let speechDepth = 1
let speechHold: ReturnType<typeof setTimeout> | null = null

function speechTarget(): number {
  let m = 0
  for (const v of speechSrc.values()) if (v > m) m = v
  return m < SPEECH_ON ? 1 : 0.3 - 0.15 * Math.min(1, m)
}

function applySpeech(next: number, tc: number) {
  if (Math.abs(next - speechDepth) < 0.01) return
  speechDepth = next
  emitDuck(duckLevel(), tc)
}

export function setSpeech(source: string, level: number) {
  if (typeof window === 'undefined') return
  if (level >= SPEECH_ON) speechSrc.set(source, Math.min(1, level))
  else speechSrc.delete(source)
  const target = speechTarget()
  if (target < 1) {
    if (speechHold) { clearTimeout(speechHold); speechHold = null }
    applySpeech(target, 0.08)
  } else if (speechDepth < 1 && !speechHold) {
    speechHold = setTimeout(() => {
      speechHold = null
      if (speechTarget() >= 1) applySpeech(1, 0.2) // 3 time constants = ~600 ms
    }, 250)
  }
}

/** Current speech duck (1 = nobody talking). */
export function speechLevel(): number {
  return speechDepth
}
