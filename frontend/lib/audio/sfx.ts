/**
 * Frostbound sound effects — procedural WebAudio, zero files. SSR-safe; nothing is created, rendered or
 * played before the first user gesture (the AudioContext is born in context.ts/unlockAudio). Every call
 * below is a cheap no-op until then, is safe to call every frame, and throttles itself internally.
 * Volume: everything here goes through the sfx bus → "Jingles" slider + global mute (music.mute).
 *
 *   sfx.play(name, { volume?, pitch?, at? })          classic named one-shots (click, success, whoosh, …)
 *   sfx.note(index, instrument?, durationSec?)        musical note on a major scale
 *
 *   sfx.step(surface?, { id?, speed?, running?, at?, volume? })
 *       Footstep. surface: 'snow' | 'deep' | 'cobble' | 'wood' | 'ice'. Call it EVERY FRAME while an
 *       entity moves: it self-gates to the walk cycle (≈ 1.9 / speed seconds per step, per `id`),
 *       alternates feet, never repeats the same sample twice. `at` = world {x,z} for remote players.
 *   sfx.voice(seedName, species?, { text?, syllables?, mood?, at?, volume? }) → ms
 *       Animal-Crossing babble. Pitch/tempo/vowel colour are derived from the name hash (stable per NPC);
 *       species ('cat','dog','fox','bird','owl','penguin','deer','rodent','rabbit','bear','seal','hoofed',
 *       'marten'; anything else = human) picks the timbre. `text` drives rhythm (words, pauses on
 *       punctuation, rising "?"). mood: 'neutral'|'happy'|'sad'|'excited'|'curious'|'spooky'.
 *       A new line from the same seed cuts the previous one; the same line within 400 ms is ignored.
 *       Returns the utterance length in ms (0 if silent).
 *   sfx.blip(seedName, species?, { mood?, at?, volume? })  one babble syllable — for per-character
 *       typewriter calls; self-throttled to that voice's syllable rate.
 *   sfx.voiceStop(seedName?)                          cut one (or every) babble.
 *   sfx.cheer(size?, { at?, volume? })                crowd applause + "yaaay" swell. size: 'small' |
 *       'medium' | 'big' | 'finale' | 0..1. 'finale' = long ovation, whoops, whistles and bells.
 *   sfx.snowball('throw' | 'hit' | 'miss', { at?, power?, volume? })  whoosh / splat-on-player / thud.
 *   sfx.paper('open' | 'close' | 'flip', { volume? })  parchment rustle for panels (play('open'/'close')
 *       include it automatically).
 *   sfx.prewarm()                                     optional: render sample banks in idle time.
 *   sfx.duck(ms?, depth?)                             THE way to make room for a big moment: dips the music
 *       (fully) and the ambience bed (gently) for `ms`, then eases back. Overlapping ducks merge.
 *
 * Mixing rules (so the soundscape stays cohesive and never annoying):
 *   - every named sound has a house level (LEVEL): UI ticks/clicks/hovers sit low, celebrations sit high;
 *     the call-site `volume` multiplies it.
 *   - rapid repeats of one sound get progressively softer (density), and each sound has a polyphony cap
 *     (POLY): when it's full the OLDEST instance is faded out (voice stealing) instead of stacking.
 *   - footsteps / babble / notes have global budgets; cheers never stack a smaller one on a bigger one.
 *   - the bus ends in a glue compressor + limiter (context.ts), so nothing can clip.
 *   - theme: cosy UI sounds are wood & felt; spooky ones are glass and a slightly detuned music box
 *     (still friendly: minor colours that resolve warm). Follows ambient.setTheme().
 *
 *   ambient (re-exported from ./ambient; see that file):
 *   ambient.setTheme('cosy' | 'spooky' | 'light' | 'dark' | null)
 *   ambient.setListener(x, z)                         local player position, world units (every frame ok)
 *   ambient.setSources([{ id, kind: 'fire'|'chimes'|'church'|'owl'|'creak', x, z, radius?, volume? }])
 *   ambient.event('owl'|'creak'|'bells'|'chimes'|'gust'|'sleigh'|'snowslide', at?) · ambient.ringBells(n)
 *   ambient.setLevel(0..1) · ambient.setHearing(radius) · ambient.setEnabled(bool) · ambient.stop()
 *
 * Positional `at` uses the same listener as ambient (falloff to silence at the hearing radius, default 28
 * world units, plus stereo pan by Δx). With no listener set, sounds play centred at full volume.
 */
import { clamp01, duck, getGraph, setSpeech, installGestureUnlock, isUnlocking, loadPrefs, onUnlock, prepareAudio, savePrefs, setBusLevel, unlockAudio, whenUnlocked, type AudioGraph } from './context'
import { ambientMode } from './ambient'
import { renderApplause, renderCobble, renderCrowd, renderIce, renderPaper, renderSnow, renderSyllable, renderWood } from './dsp'
import { acquire, hasBank, oneShot, playOn, release, spatial, trickle, variants, type Chain, type Variants } from './spatial'
import { moodOf, personality, plan, profileFor, type VoiceKind, type VoiceMood } from './voices'
export { ambient } from './ambient'
export type { AmbientSource, AmbientSourceKind, AmbientTheme, AmbientEvent } from './ambient'
export type { Species, VoiceMood } from './voices'
import {
  celesta,
  chimePartials,
  fmBell,
  glassPluck,
  mtof,
  noise,
  piano,
  sleighShake,
  softPad,
  tom,
  tone,
  type Out,
} from './synth'

export type SfxName =
  | 'click'
  | 'hover'
  | 'success'
  | 'fail'
  | 'bell'
  | 'chime'
  | 'pop'
  | 'whoosh'
  | 'splat'
  | 'coin'
  | 'magic'
  | 'spell'
  | 'step'
  | 'drum'
  | 'tick'
  | 'unlock'
  | 'vote'
  | 'cheer'
  | 'type'
  | 'open'
  | 'close'
  | 'paper'
export type Instrument = 'bells' | 'chimes' | 'ornaments' | 'candles' | 'drums' | 'piano'

const MAJOR = [0, 2, 4, 5, 7, 9, 11]
const PENTA = [0, 2, 4, 7, 9]
const rnd = (a: number, b: number) => a + Math.random() * (b - a)
const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)]

/** Minimum spacing between repeats of the same sound (ms) — keeps spammy events cheap. */
const MIN_GAP: Partial<Record<SfxName, number>> = {
  hover: 60, step: 70, type: 35, tick: 45, click: 35, coin: 45, pop: 40, open: 120, close: 120, paper: 110, whoosh: 70, splat: 50,
  vote: 60, drum: 50, chime: 90, bell: 120, magic: 160, spell: 700, unlock: 200, success: 250, fail: 250, cheer: 350,
}
/** House level per sound: UI chrome quiet, celebrations prominent. Multiplied by the call-site volume. */
const LEVEL: Record<SfxName, number> = {
  hover: 0.5, tick: 0.55, type: 0.5, click: 0.6, step: 1, pop: 0.7, open: 0.75, close: 0.7, paper: 0.8, whoosh: 0.6,
  vote: 0.75, coin: 0.7, splat: 0.8, drum: 0.8, chime: 0.85, bell: 0.8, fail: 0.75, magic: 0.9, spell: 1, unlock: 0.9, success: 1, cheer: 1,
}
/** Max simultaneous instances per sound; a new one steals (fades) the oldest. */
const POLY: Partial<Record<SfxName, number>> = {
  hover: 2, tick: 3, type: 3, click: 3, pop: 4, open: 2, close: 2, paper: 2, whoosh: 3, splat: 3, vote: 3, coin: 4, drum: 3,
  chime: 3, bell: 3, fail: 2, magic: 2, spell: 1, unlock: 2, success: 2,
}
const lastPlayed: Partial<Record<SfxName, number>> = {}
let active = 0
const MAX_ACTIVE = 20

interface Inst {
  node: GainNode
  end: number
}
const live = new Map<string, Inst[]>()
/** Register a playing instance under `key`; steals the oldest when more than `cap` are sounding. */
function claim(g: AudioGraph, key: string, cap: number, node: GainNode, dur: number) {
  const nowS = g.ctx.currentTime
  const list = (live.get(key) ?? []).filter((i) => i.end > nowS)
  while (list.length >= cap) {
    const old = list.shift()!
    try {
      old.node.gain.cancelScheduledValues(nowS)
      old.node.gain.setTargetAtTime(0, nowS, 0.03)
    } catch {
      /* ignore */
    }
  }
  list.push({ node, end: nowS + dur })
  live.set(key, list)
}

/** Rapid repeats get softer: 1 → ~0.85 → ~0.74 … floored at 0.45 (a burst of coins shimmers, never blares). */
const recent = new Map<string, number[]>()
function density(key: string, windowMs = 600): number {
  const now = performance.now()
  const arr = (recent.get(key) ?? []).filter((t) => now - t < windowMs)
  const n = arr.length
  arr.push(now)
  recent.set(key, arr)
  return Math.max(0.45, 1 / (1 + 0.18 * n))
}

const spooky = () => ambientMode() === 'spooky'
const cents = (c: number) => Math.pow(2, c / 1200)
/** Slightly out-of-tune music box: two detuned celesta tines + a glass overtone. Friendly-eerie. */
function musicBox(o: Out, t: number, f: number, dur: number, vol: number) {
  celesta(o, t, f * cents(rnd(5, 9)), dur, vol * 0.6, 0.55)
  celesta(o, t + 0.006, f * cents(-rnd(6, 10)), dur * 0.85, vol * 0.45, 0.55)
  tone(o, t, f * 3.01, dur * 0.2, vol * 0.08, { attack: 0.001, reverb: 0.5 })
}

function out(g: AudioGraph, gain: GainNode): Out {
  return { ctx: g.ctx, dest: gain, send: g.reverbSend, noise: g.noise }
}

type Recipe = (o: Out, t: number, p: number) => number // returns approx duration (s)

const C5 = 72

const recipes: Record<SfxName, Recipe> = {
  click(o, t, p) {
    if (spooky()) {
      // glass tap: a clear ping with one inharmonic shimmer
      tone(o, t, 2350 * p, 0.05, 0.13, { glideTo: 2250 * p, attack: 0.001, reverb: 0.25 })
      tone(o, t, 2350 * p * 2.76, 0.02, 0.035, { attack: 0.001, reverb: 0.3 })
      return 0.1
    }
    // wooden tock: a hollow triangle knock + a tiny bit of grain
    tone(o, t, 1150 * p, 0.04, 0.22, { type: 'triangle', glideTo: 640 * p, attack: 0.001 })
    noise(o, t, 0.012, 0.1, { type: 'bandpass', freq: 2300 * p, q: 3 })
    return 0.07
  },
  hover(o, t, p) {
    if (spooky()) {
      tone(o, t, 2900 * p * rnd(0.98, 1.02), 0.04, 0.04, { attack: 0.002, reverb: 0.3 })
      return 0.06
    }
    // felt brush: soft, low and airy
    tone(o, t, 1700 * p * rnd(0.97, 1.03), 0.03, 0.05, { attack: 0.004 })
    noise(o, t, 0.025, 0.03, { type: 'bandpass', freq: 1800 * p, q: 1.2 })
    return 0.05
  },
  success(o, t, p) {
    if (spooky()) {
      // minor climb that resolves warm (Picardy third) — delicious-spooky, never sad
      ;[0, 3, 7, 12, 15].forEach((n, i) => musicBox(o, t + i * 0.085, mtof(C5 + n) * p, 0.9, 0.2))
      glassPluck(o, t + 0.45, mtof(C5 + 16) * p, 1.6, 0.11)
      glassPluck(o, t + 0.45, mtof(C5 + 24) * p, 1.4, 0.06)
      return 1.8
    }
    const notes = [0, 4, 7, 12, 16]
    notes.forEach((n, i) => {
      const f = mtof(C5 + n) * p
      celesta(o, t + i * 0.075, f, 0.7, 0.18, 0.5)
    })
    fmBell(o, t + 0.38, mtof(C5 + 24) * p, 1.4, 0.1, { ratio: 3.5, index: 1.1 })
    fmBell(o, t + 0.38, mtof(C5 + 19) * p, 1.2, 0.08)
    sleighShake(o, t + 0.36, 0.22, 7, 0.18)
    return 1.6
  },
  fail(o, t, p) {
    if (spooky()) {
      // two glass drops and a soft "oh well" — a shrug, not a punishment
      glassPluck(o, t, mtof(74) * p, 0.6, 0.12)
      glassPluck(o, t + 0.17, mtof(70) * p, 0.9, 0.12)
      tone(o, t + 0.17, 200 * p, 0.5, 0.1, { type: 'triangle', glideTo: 150 * p, attack: 0.03 })
      return 1.1
    }
    fmBell(o, t, mtof(67) * p, 0.5, 0.14, { ratio: 1.41, index: 0.6, reverb: 0.15 })
    fmBell(o, t + 0.18, mtof(63) * p, 0.8, 0.14, { ratio: 1.41, index: 0.5, reverb: 0.15 })
    tone(o, t + 0.18, 220 * p, 0.55, 0.16, { type: 'triangle', glideTo: 140 * p, attack: 0.02 })
    return 1
  },
  bell(o, t, p) {
    // sleigh-bell jingle: two shakes + a bright bell ping
    sleighShake(o, t, 0.35 * p, 6, 0.08)
    sleighShake(o, t + 0.16, 0.28, 6, 0.1)
    fmBell(o, t, mtof(88) * p, 0.5, 0.06, { ratio: 2.7, index: 1 })
    return 0.6
  },
  chime(o, t, p) {
    if (spooky()) {
      // music-box phrase in a wistful minor-7 colour
      for (let i = 0; i < 4; i++) musicBox(o, t + i * rnd(0.08, 0.13), mtof(79 + pick([0, 3, 7, 10, 12]) + (i > 2 ? 12 : 0)) * p, 1.6, 0.11)
      return 2
    }
    for (let i = 0; i < 4; i++) {
      const f = mtof(84 + pick(PENTA) + (i > 2 ? 12 : 0)) * p
      chimePartials(o, t + i * rnd(0.06, 0.12), f, 1.8, 0.08, 0.6)
    }
    return 2
  },
  pop(o, t, p) {
    tone(o, t, 320 * p, 0.07, 0.3, { glideTo: 950 * p, attack: 0.001 })
    noise(o, t, 0.02, 0.08, { type: 'bandpass', freq: 3000, q: 2 })
    return 0.1
  },
  whoosh(o, t, p) {
    noise(o, t, 0.42, 0.32, { type: 'bandpass', freq: 300 * p, freqTo: 2400 * p, q: 1.6, attack: 0.15, reverb: 0.2 })
    return 0.6
  },
  splat(o, t, p) {
    noise(o, t, 0.22, 0.45, { type: 'lowpass', freq: 2200 * p, freqTo: 220, q: 2 })
    noise(o, t + 0.01, 0.12, 0.25, { type: 'highpass', freq: 5000, q: 0.5 })
    tone(o, t, 140 * p, 0.14, 0.35, { glideTo: 50, attack: 0.001 })
    return 0.3
  },
  coin(o, t, p) {
    tone(o, t, mtof(83) * p, 0.08, 0.12, { type: 'square', attack: 0.001 })
    tone(o, t + 0.07, mtof(88) * p, 0.35, 0.12, { type: 'square', attack: 0.001, reverb: 0.3 })
    for (let i = 0; i < 3; i++) tone(o, t + 0.1 + i * 0.05, rnd(5000, 8000), 0.12, 0.04, { attack: 0.001, reverb: 0.5 })
    return 0.5
  },
  magic(o, t, p) {
    if (spooky()) {
      for (let i = 0; i < 7; i++) musicBox(o, t + i * 0.065 + rnd(0, 0.02), mtof(76 + [0, 3, 7, 10][i % 4] + 12 * Math.floor(i / 4)) * p, 0.9, 0.07)
      noise(o, t, 0.8, 0.045, { type: 'bandpass', freq: 4000, freqTo: 9000, q: 4, attack: 0.3, reverb: 0.7 })
      return 1.4
    }
    for (let i = 0; i < 9; i++) {
      const f = mtof(76 + PENTA[i % 5] + 12 * Math.floor(i / 5)) * p
      chimePartials(o, t + i * 0.055 + rnd(0, 0.02), f, 0.9, 0.05, 0.7)
    }
    noise(o, t, 0.8, 0.06, { type: 'bandpass', freq: 5000, freqTo: 11000, q: 4, attack: 0.3, reverb: 0.6 })
    return 1.3
  },
  /** the statue awakens: a deep stone groan, then a rising pentatonic sweep with glassy sparkle on top */
  spell(o, t, p) {
    tom(o, t, 52 * p, 0.9, 0.55)
    tone(o, t, 98 * p, 1.1, 0.12, { glideTo: 131 * p, attack: 0.25, reverb: 0.5 })
    noise(o, t, 1.0, 0.05, { type: 'lowpass', freq: 260, freqTo: 900, q: 1.2, attack: 0.4 })
    const lead = spooky() ? [0, 3, 7, 10, 12, 15, 19] : [0, 2, 4, 7, 9, 12, 16]
    lead.forEach((n, i) => {
      const f = mtof(64 + n) * p
      if (spooky()) musicBox(o, t + 0.55 + i * 0.1, f, 1.1, 0.14)
      else chimePartials(o, t + 0.55 + i * 0.1, f, 1.1, 0.09, 0.7)
    })
    for (let i = 0; i < 8; i++) tone(o, t + 1.15 + i * 0.07, rnd(3800, 8200), 0.18, 0.035, { attack: 0.001, reverb: 0.6 })
    return 2.4
  },
  step(o, t, p) {
    // crunchy snow: a few tiny grains of filtered noise
    const base = rnd(700, 1500) * p
    const grains = 3 + Math.floor(Math.random() * 3)
    for (let i = 0; i < grains; i++) {
      noise(o, t + i * rnd(0.008, 0.02), rnd(0.02, 0.05), rnd(0.08, 0.16), { type: 'bandpass', freq: base * rnd(0.7, 1.8), q: rnd(1, 3) })
    }
    noise(o, t, 0.07, 0.1, { type: 'lowpass', freq: 500 })
    return 0.12
  },
  drum(o, t, p) {
    tom(o, t, 90 * p, 0.35, 0.5)
    return 0.4
  },
  tick(o, t, p) {
    if (spooky()) {
      tone(o, t, 3300 * p, 0.035, 0.07, { attack: 0.001, reverb: 0.3 }) // glass "tink"
      noise(o, t, 0.012, 0.1, { type: 'bandpass', freq: 5200 * p, q: 6 })
      return 0.07
    }
    // clock-escapement wood tick (no square wave: it was the harshest thing in the mix)
    noise(o, t, 0.018, 0.22, { type: 'bandpass', freq: 2800 * p, q: 5 })
    tone(o, t, 1500 * p, 0.025, 0.08, { type: 'triangle', attack: 0.001 })
    return 0.05
  },
  unlock(o, t, p) {
    noise(o, t, 0.03, 0.3, { type: 'bandpass', freq: 3500, q: 5 })
    noise(o, t + 0.09, 0.04, 0.35, { type: 'bandpass', freq: 2500, q: 5 })
    tone(o, t + 0.09, 900, 0.05, 0.1, { type: 'triangle', attack: 0.001 })
    ;[0, 7, 12].forEach((n, i) => chimePartials(o, t + 0.2 + i * 0.08, mtof(C5 + 12 + n) * p, 1.4, 0.09, 0.6))
    return 1.6
  },
  vote(o, t, p) {
    for (const dt of [0, 0.11]) {
      tone(o, t + dt, 210 * p, 0.07, 0.35, { type: 'triangle', glideTo: 170 * p, attack: 0.001 })
      noise(o, t + dt, 0.04, 0.2, { type: 'bandpass', freq: 900 * p, q: 3 })
    }
    return 0.25
  },
  cheer(o, t, p) {
    // crowd swell: a few band-passed noise "voices" + bells
    for (let i = 0; i < 4; i++) {
      noise(o, t + rnd(0, 0.1), rnd(0.9, 1.3), 0.12, { type: 'bandpass', freq: rnd(600, 1600) * p, freqTo: rnd(800, 2000), q: rnd(2, 5), attack: 0.2, reverb: 0.3 })
    }
    sleighShake(o, t + 0.1, 0.3, 10, 0.6)
    fmBell(o, t + 0.15, mtof(84) * p, 1, 0.08)
    fmBell(o, t + 0.3, mtof(91) * p, 1, 0.07)
    return 1.5
  },
  type(o, t, p) {
    noise(o, t, 0.018, 0.22, { type: 'highpass', freq: rnd(2500, 4500) * p, q: 1 })
    tone(o, t, rnd(140, 190), 0.03, 0.12, { attack: 0.001 })
    return 0.05
  },
  open(o, t, p) {
    // the parchment rustle is layered in by play(); here: a soft unfold puff + a tiny frost ping
    noise(o, t, 0.18, 0.08, { type: 'bandpass', freq: 500 * p, freqTo: 1800 * p, q: 1, attack: 0.05 })
    chimePartials(o, t + 0.14, mtof(C5 + 19) * p, 0.8, 0.045, 0.5)
    return 0.9
  },
  close(o, t, p) {
    noise(o, t, 0.15, 0.08, { type: 'bandpass', freq: 1800 * p, freqTo: 500 * p, q: 1, attack: 0.03 })
    tone(o, t + 0.16, 150 * p, 0.06, 0.15, { type: 'triangle', attack: 0.001 })
    return 0.4
  },
  paper() {
    return 0 // pure rustle (handled in play())
  },
}

const BASE_MIDI: Record<Instrument, number> = { bells: 72, chimes: 79, ornaments: 76, candles: 60, drums: 43, piano: 60 }
const NOTE_LEVEL: Record<Instrument, number> = { bells: 0.8, chimes: 0.85, ornaments: 0.9, candles: 1, drums: 0.85, piano: 0.9 }

function ensure(): AudioGraph | null {
  const g = getGraph()
  if (g) {
    if (g.ctx.state === 'suspended') g.ctx.resume().catch(() => {})
    return g
  }
  // Not unlocked yet: make sure the first gesture unlocks us.
  installGestureUnlock()
  return null
}

/** Graph if it exists AND is running (never creates it). */
function ready(): AudioGraph | null {
  const g = ensure()
  return g && g.ctx.state === 'running' ? g : null
}

type At = { x: number; z: number }

// ───────────────────────────── banks (rendered lazily, once) ─────────────────────────────

export type StepSurface = 'snow' | 'deep' | 'cobble' | 'wood' | 'ice'
const STEP_BANK: Record<Exclude<StepSurface, 'deep'>, { n: number; make: (c: BaseAudioContext, i: number) => AudioBuffer; vol: number }> = {
  snow: { n: 8, make: (c, i) => renderSnow(c, i + 1), vol: 0.3 },
  cobble: { n: 6, make: (c, i) => renderCobble(c, i + 1), vol: 0.2 },
  wood: { n: 5, make: (c, i) => renderWood(c, i + 1), vol: 0.28 },
  ice: { n: 5, make: (c, i) => renderIce(c, i + 1), vol: 0.2 },
}
// Every bank is lazy per variant: a sound renders only the one buffer it plays (and only if no other
// variant is ready yet); the rest fill in tiny idle slices (prewarm). Never a whole bank on a click.
const stepBank = (g: AudioGraph, s: Exclude<StepSurface, 'deep'>) => variants(g.ctx, 'step.' + s, STEP_BANK[s].n, (i) => STEP_BANK[s].make(g.ctx, i))
const voiceBank = (g: AudioGraph, kind: VoiceKind) => {
  const { p } = profileFor(kind)
  return variants(g.ctx, 'voice.' + kind, 6, (i) => renderSyllable(g.ctx, p, i, 101 + i))
}
const paperBank = (g: AudioGraph, k: 'open' | 'close' | 'flip') => variants(g.ctx, 'paper.' + k, 3, (i) => renderPaper(g.ctx, i + 1, k))
const clapBank = (g: AudioGraph, dense: boolean) =>
  variants(g.ctx, dense ? 'cheer.clap.dense' : 'cheer.clap.sparse', 1, () => renderApplause(g.ctx, dense ? 2 : 1, dense ? 22 : 7, dense ? 3.2 : 2.6))
const crowdBank = (g: AudioGraph, k: 'yay' | 'woo') => variants(g.ctx, 'cheer.' + k, 1, (i) => renderCrowd(g.ctx, i + 3, k === 'yay' ? 8 : 6, k))
const CHEER_BANKS = ['cheer.clap.sparse', 'cheer.clap.dense', 'cheer.yay', 'cheer.woo']

/** pick a variant, never the same one twice in a row per key; prefers variants that are already rendered */
const lastPick = new Map<string, number>()
function vary(key: string, v: Variants): AudioBuffer {
  if (v.length === 1) return v.at(0)
  const prev = lastPick.get(key) ?? -1
  let i = Math.floor(Math.random() * v.length)
  if (i === prev) i = (i + 1) % v.length
  if (!v.has(i)) {
    // not rendered yet: use a ready one (≠ prev) if there is any, else render just this one
    for (let k = 1; k < v.length; k++) {
      const j = (i + k) % v.length
      if (j !== prev && v.has(j)) { i = j; break }
    }
    if (!v.complete) prewarm()
  }
  lastPick.set(key, i)
  return v.at(i)
}

let warmed = false
function prewarm() {
  if (warmed) return
  const g = getGraph()
  if (!g) return
  warmed = true
  // One variant per idle slice (a few ms each, more on slow phones), and only while the frame has
  // real slack: never a whole bank in one task, never during a page transition or the story book.
  const sets: Array<() => Variants> = [
    () => paperBank(g, 'open'),
    () => stepBank(g, 'snow'),
    () => voiceBank(g, 'human'),
    () => paperBank(g, 'flip'),
    () => paperBank(g, 'close'),
    () => stepBank(g, 'cobble'),
    () => clapBank(g, false),
    () => crowdBank(g, 'yay'),
    () => clapBank(g, true),
    () => crowdBank(g, 'woo'),
  ]
  // let whatever the unlocking gesture started (a reveal, a navigation, the story book) settle first
  trickle(() => {
    while (sets.length && !sets[0]().fill()) sets.shift()
    return sets.length > 0
  }, 1500)
}
onUnlock(() => prewarm())

// ───────────────────────────── footsteps ─────────────────────────────

const stepLast = new Map<string, { t: number; foot: number }>()
let stepWindow = { t: 0, n: 0, remote: 0 }

// ───────────────────────────── voices ─────────────────────────────

interface Utterance {
  chain: Chain
  srcs: AudioBufferSourceNode[]
  end: number // performance.now() ms
  text: string
  started: number
}
const utterances = new Map<string, Utterance>()
const blipLast = new Map<string, number>()
const MAX_UTTER = 3

function cutUtterance(g: AudioGraph, key: string) {
  const u = utterances.get(key)
  if (!u) return
  utterances.delete(key)
  const t = g.ctx.currentTime
  u.chain.input.gain.cancelScheduledValues(t)
  u.chain.input.gain.setTargetAtTime(0, t, 0.012)
  for (const s of u.srcs) {
    try {
      s.stop(t + 0.07)
    } catch {
      /* already stopped */
    }
  }
}

// ───────────────────────────── cheers ─────────────────────────────

let cheerUntil = 0
let cheerLevel = 0

const throttles = new Map<string, number>()
function gate(key: string, ms: number): boolean {
  const now = performance.now()
  if ((throttles.get(key) ?? 0) > now) return false
  throttles.set(key, now + ms)
  return true
}

function sizeOf(size: 'small' | 'medium' | 'big' | 'finale' | number | undefined): number {
  if (typeof size === 'number') return Number.isFinite(size) ? Math.max(0, Math.min(1, size)) : 0.5
  return size === 'small' ? 0.25 : size === 'big' ? 0.75 : size === 'finale' ? 1 : 0.5
}

/** Out (for synth.ts recipes) through a pooled chain; released after `life` seconds. */
function chainOut(g: AudioGraph, vol: number, at?: At, life = 2, reverb = 0): Out | null {
  let v = vol
  let pan = 0
  if (at) {
    const s = spatial(at.x, at.z)
    v *= s.gain
    pan = s.pan
  }
  if (v < 0.003) return null
  const c = acquire(g, v, pan, reverb)
  if (!c) return null
  setTimeout(() => release(c), (life + 0.6) * 1000)
  return { ctx: g.ctx, dest: c.input, send: g.reverbSend, noise: g.noise }
}

export const sfx = {
  play(name: SfxName, opts?: { volume?: number; pitch?: number; at?: At }) {
    const g = ensure()
    if (!g || g.ctx.state !== 'running') {
      // the tap that unlocks audio is still creating / resuming the context: play it the moment it can
      if (isUnlocking()) whenUnlocked(() => sfx.play(name, opts))
      return
    }
    if (name === 'cheer') {
      cheerSmall(opts?.volume, opts?.at)
      return
    }
    const now = performance.now()
    const gap = MIN_GAP[name]
    if (gap && (lastPlayed[name] ?? 0) + gap > now) return
    const big = name === 'success' || name === 'fail' || name === 'unlock'
    if (active >= MAX_ACTIVE && !big) return
    lastPlayed[name] = now
    const recipe = recipes[name]
    if (!recipe) return
    const userVol = clamp01(opts?.volume ?? 1) * density(name)
    if (name === 'open' || name === 'close' || name === 'paper') paperShot(g, name === 'close' ? 'close' : 'open', userVol)
    if (name === 'step') {
      oneShot(g, vary('step.snow', stepBank(g, 'snow')), { volume: 0.3 * userVol, rate: rnd(0.9, 1.1) * (opts?.pitch ?? 1), at: opts?.at })
      return
    }
    let vol = userVol * LEVEL[name]
    let pan = 0
    if (opts?.at) {
      const s = spatial(opts.at.x, opts.at.z)
      vol *= s.gain
      pan = s.pan
      if (vol < 0.003) return
    }
    const p = opts?.pitch && opts.pitch > 0 ? opts.pitch : 1
    const chain = acquire(g, vol, pan, 0)
    let gain: GainNode | null = null
    let dest: GainNode
    if (chain) dest = chain.input
    else {
      // pool saturated: one-off node (as before) so important cues never vanish
      gain = g.ctx.createGain()
      gain.gain.value = vol
      gain.connect(g.sfxBus)
      dest = gain
    }
    const dur = recipe(out(g, dest), g.ctx.currentTime + 0.005, p)
    claim(g, name, POLY[name] ?? 4, dest, dur)
    active++
    setTimeout(() => {
      active--
      if (chain) release(chain)
      try {
        gain?.disconnect()
      } catch {
        /* ignore */
      }
    }, (dur + 0.6) * 1000)
  },

  /** play a musical note; index 0..7 maps onto a major scale (wraps by octave) */
  note(index: number, instrument: Instrument = 'bells', durationSec = 0.4) {
    const g = ensure()
    if (!g || g.ctx.state !== 'running') return
    const i = Math.floor(Number.isFinite(index) ? index : 0)
    const oct = Math.floor(i / 7)
    const deg = ((i % 7) + 7) % 7
    const midi = BASE_MIDI[instrument] + MAJOR[deg] + 12 * oct
    const f = mtof(midi)
    const d = Math.max(0.05, Math.min(4, durationSec))
    // identical note re-fired within 35 ms is the same event (double effects / remote echo): skip it
    if (!gate('note.' + instrument + '.' + midi, 35)) return
    const gain = g.ctx.createGain()
    gain.gain.value = NOTE_LEVEL[instrument] * density('note', 250)
    gain.connect(g.sfxBus)
    const o = out(g, gain)
    const t = g.ctx.currentTime + 0.005
    let tail = d
    switch (instrument) {
      case 'bells':
        if (spooky()) musicBox(o, t, f, Math.max(0.8, d * 2.5), 0.26)
        else fmBell(o, t, f, Math.max(0.8, d * 2.5), 0.22, { ratio: 3.5, index: 1.5 })
        tail = Math.max(0.8, d * 2.5)
        break
      case 'chimes':
        chimePartials(o, t, f, Math.max(1.5, d * 4), 0.16, 0.6)
        tail = Math.max(1.5, d * 4)
        break
      case 'ornaments':
        glassPluck(o, t, f, Math.max(0.5, d * 1.5), 0.2)
        tail = Math.max(0.5, d * 1.5)
        break
      case 'candles':
        softPad(o, t, f, d + 0.3, 0.12, 1600)
        celesta(o, t, f * 2, 0.6, 0.04, 0.5)
        tail = (d + 0.3) * 1.6 + 0.3
        break
      case 'drums':
        tom(o, t, f, Math.max(0.2, d), 0.5)
        tail = Math.max(0.2, d)
        break
      case 'piano':
        piano(o, t, f, Math.max(0.6, d * 2), 0.28)
        tail = Math.max(0.6, d * 2)
        break
    }
    claim(g, 'note', 8, gain, tail)
    setTimeout(() => {
      try {
        gain.disconnect()
      } catch {
        /* ignore */
      }
    }, (tail + 0.8) * 1000)
  },

  /**
   * Footstep, self-gated to the walk cycle: call every frame while moving.
   * `speed` in world units/s (walk 5, run 8.5); `id` separates entities (default 'me').
   */
  step(surface: StepSurface = 'snow', opts?: { id?: string; speed?: number; running?: boolean; at?: At; volume?: number; pitch?: number }) {
    const g = ready()
    if (!g) return
    const id = opts?.id ?? 'me'
    const speed = opts?.speed ?? (opts?.running ? 8.5 : 5)
    if (!(speed > 0.4)) return
    const interval = Math.max(200, Math.min(620, (1.9 / speed) * 1000))
    const now = performance.now()
    const st = stepLast.get(id)
    if (st && now - st.t < interval) return
    // global budget: at most 4 footsteps per 250 ms across all entities, and remote players (positional)
    // may take only 3 of those, so your own feet always come through a crowd
    if (now - stepWindow.t > 250) stepWindow = { t: now, n: 0, remote: 0 }
    if (stepWindow.n >= 4) return
    if (opts?.at && stepWindow.remote >= 3) return
    stepWindow.n++
    if (opts?.at) stepWindow.remote++
    if (stepLast.size > 256) stepLast.clear()
    const foot = st ? 1 - st.foot : 0
    stepLast.set(id, { t: now, foot })
    const surf: Exclude<StepSurface, 'deep'> = surface === 'deep' ? 'snow' : surface in STEP_BANK ? (surface as Exclude<StepSurface, 'deep'>) : 'snow'
    const spec = STEP_BANK[surf]
    const run = speed > 7
    let rate = rnd(0.92, 1.08) * (foot ? 0.95 : 1.02) * (opts?.pitch ?? 1)
    let vol = spec.vol * (run ? 1.2 : 1) * (opts?.volume ?? 1)
    if (surface === 'deep') {
      rate *= 0.72
      vol *= 1.25
    }
    oneShot(g, vary('step.' + surf + id, stepBank(g, surf)), {
      volume: vol,
      rate,
      at: opts?.at,
      pan: opts?.at ? undefined : foot ? 0.06 : -0.06,
    })
  },

  /**
   * NPC babble. Same name → same voice forever. Returns utterance length in ms (0 if nothing played).
   */
  voice(seedName: string, species?: string | null, opts?: { text?: string; syllables?: number; mood?: VoiceMood; at?: At; volume?: number }): number {
    const g = ready()
    if (!g) return 0
    const key = seedName || '?'
    const text = (opts?.text ?? '').slice(0, 400)
    const now = performance.now()
    const prev = utterances.get(key)
    if (prev && prev.text === text && now - prev.started < 400) return Math.max(0, prev.end - now)
    cutUtterance(g, key)
    if (utterances.size >= MAX_UTTER) {
      let oldest: string | null = null
      let ot = Infinity
      for (const [k, u] of Array.from(utterances.entries())) {
        if (u.end < now) utterances.delete(k)
        else if (u.started < ot) {
          ot = u.started
          oldest = k
        }
      }
      if (utterances.size >= MAX_UTTER && oldest) cutUtterance(g, oldest)
    }
    const { kind, p } = profileFor(species)
    const pers = personality(key, p)
    const md = moodOf(opts?.mood)
    const syl = plan(pers.hash, pers.vowelBias, p, text || undefined, opts?.syllables, opts?.mood)
    let vol = p.vol * (opts?.volume ?? 1)
    let pan = 0
    if (opts?.at) {
      const s = spatial(opts.at.x, opts.at.z)
      vol *= s.gain
      pan = s.pan
    }
    if (vol < 0.003 || !syl.length) return 0
    const chain = acquire(g, vol, pan, opts?.mood === 'spooky' ? 0.5 : 0.1)
    if (!chain) return 0
    const bufs = voiceBank(g, kind)
    const tempo = pers.tempo * md.tempo
    const t0 = g.ctx.currentTime + 0.02
    let t = t0
    const srcs: AudioBufferSourceNode[] = []
    for (const s of syl) {
      const rate = pers.pitch * Math.pow(2, (s.semis + md.semis) / 12)
      srcs.push(playOn(g, chain, bufs.at(s.vowel), t, rate, s.vol * md.vol))
      t += (p.dur / rate) * 0.95 / tempo + s.gap / tempo
    }
    const ms = (t - t0) * 1000
    setSpeech('npc:' + key, 0.4) // music + ambience duck under NPC babble
    setTimeout(() => setSpeech('npc:' + key, 0), ms + 150)
    utterances.set(key, { chain, srcs, end: now + ms, text, started: now })
    return ms
  },

  /** One babble syllable (typewriter style). Self-throttled to the voice's natural syllable rate. */
  blip(seedName: string, species?: string | null, opts?: { mood?: VoiceMood; at?: At; volume?: number }) {
    const g = ready()
    if (!g) return
    const key = seedName || '?'
    const { kind, p } = profileFor(species)
    const pers = personality(key, p)
    const md = moodOf(opts?.mood)
    const now = performance.now()
    const interval = Math.max(45, ((p.dur + p.gap) / (pers.tempo * md.tempo)) * 1000 * 0.9)
    if (now - (blipLast.get(key) ?? 0) < interval) return
    if (!gate('blip.global', 28)) return // several talkers at once: interleave, never pile up
    if (blipLast.size > 128) blipLast.clear()
    blipLast.set(key, now)
    setSpeech('npc:' + key, 0.4)
    setTimeout(() => setSpeech('npc:' + key, 0), interval + 220)
    const bufs = voiceBank(g, kind)
    const v = (pers.vowelBias + Math.floor(Math.random() * 3)) % bufs.length
    const rate = pers.pitch * Math.pow(2, ((Math.random() * 2 - 1) * p.jitter + md.semis) / 12)
    oneShot(g, bufs.at(v), { volume: p.vol * md.vol * (opts?.volume ?? 1) * rnd(0.8, 1), rate, at: opts?.at, reverb: opts?.mood === 'spooky' ? 0.5 : 0.08 })
  },

  /** Cut one NPC's babble (or all when omitted). */
  voiceStop(seedName?: string) {
    const g = getGraph()
    if (!g) return
    if (seedName) cutUtterance(g, seedName)
    else for (const k of Array.from(utterances.keys())) cutUtterance(g, k)
  },

  /** Crowd cheer + applause swell. Bigger sizes layer more people, whoops, whistles and bells. */
  cheer(size: 'small' | 'medium' | 'big' | 'finale' | number = 'medium', opts?: { at?: At; volume?: number }) {
    const g = ready()
    if (!g) return
    const s = sizeOf(size)
    const now = performance.now()
    // don't stack a smaller cheer on top of a bigger one that's still going
    if (now < cheerUntil && s <= cheerLevel) return
    if (!gate('cheer', 300)) return
    cheerLevel = s
    cheerUntil = now + (s >= 0.95 ? 5000 : 2200)
    const base = (opts?.volume ?? 1) * (0.55 + 0.45 * s)
    const at = opts?.at
    if (!CHEER_BANKS.every(hasBank)) {
      // banks still warming (they render in idle time after unlock): never render on the hot path —
      // play the lightweight procedural crowd now and make sure warming is under way.
      prewarm()
      const o = chainOut(g, base, at, 2)
      if (o) recipes.cheer(o, g.ctx.currentTime + 0.01, 1)
      return
    }
    const shot = (b: AudioBuffer, vol: number, rate = 1, delay = 0) => oneShot(g, b, { volume: base * vol, rate, at, delay, reverb: 0.18 })
    shot(clapBank(g, s >= 0.45).at(0), s >= 0.45 ? 0.55 : 0.5, rnd(0.96, 1.04))
    if (s >= 0.2) shot(vary('yay', crowdBank(g, 'yay')), 0.42 + 0.2 * s, rnd(0.97, 1.05), 0.05)
    if (s >= 0.6) shot(vary('woo', crowdBank(g, 'woo')), 0.35, rnd(0.98, 1.08), 0.22)
    if (s >= 0.9) {
      // the finale: a lower second crowd, a rolling second wave of applause, whistles and bells
      shot(vary('yay', crowdBank(g, 'yay')), 0.4, 0.82, 0.35)
      shot(clapBank(g, true).at(0), 0.5, 0.93, 1.6)
      shot(vary('woo', crowdBank(g, 'woo')), 0.32, 1.12, 1.9)
    }
    const o = chainOut(g, base, at, s >= 0.9 ? 5 : 2, 0.2)
    if (!o) return
    const t = g.ctx.currentTime + 0.02
    sleighShake(o, t + 0.1, 0.18 + 0.15 * s, 6 + Math.floor(8 * s), 0.5)
    fmBell(o, t + 0.15, mtof(84), 1, 0.05 + 0.04 * s)
    if (s >= 0.5) fmBell(o, t + 0.3, mtof(91), 1, 0.06)
    if (s >= 0.9) {
      // two-finger whistles: "fweeeet!" up-glides
      for (const [dt, f] of [
        [0.4, 1500],
        [1.1, 1750],
        [2.2, 1600],
      ] as const) {
        tone(o, t + dt, f, 0.12, 0.08, { glideTo: f * 1.55, attack: 0.02 })
        tone(o, t + dt + 0.14, f * 1.5, 0.35, 0.07, { glideTo: f * 1.42, attack: 0.01, reverb: 0.3 })
      }
      ;[0, 4, 7, 12, 16, 19, 24].forEach((n, i) => celesta(o, t + 0.6 + i * 0.09, mtof(C5 + n), 0.9, 0.08, 0.5))
      sleighShake(o, t + 1.4, 0.3, 14, 1.2)
    }
  },

  /** Snowball: 'throw' (whoosh, `power` 0..1), 'hit' (splat on a player), 'miss' (soft thud in the snow). */
  snowball(kind: 'throw' | 'hit' | 'miss' = 'throw', opts?: { at?: At; power?: number; volume?: number }) {
    const g = ready()
    if (!g) return
    if (!gate('snowball.' + kind, kind === 'throw' ? 70 : 45)) return
    const pw = Math.max(0, Math.min(1, opts?.power ?? 0.6))
    const vol = opts?.volume ?? 1
    const o = chainOut(g, vol, opts?.at, 1)
    if (!o) return
    const t = g.ctx.currentTime + 0.004
    if (kind === 'throw') {
      // arm swish → airy whoosh that climbs with power, plus a tiny packed-snow squeak on release
      noise(o, t, 0.08, 0.18, { type: 'bandpass', freq: 600, freqTo: 1400, q: 1.5, attack: 0.01 })
      noise(o, t + 0.03, 0.22 + 0.12 * pw, 0.3, { type: 'bandpass', freq: 400 + 300 * pw, freqTo: 1800 + 1800 * pw, q: 1.8, attack: 0.06, reverb: 0.1 })
      tone(o, t, rnd(900, 1200), 0.03, 0.04, { glideTo: 1500, attack: 0.001 })
      return
    }
    const snow = stepBank(g, 'snow')
    if (kind === 'hit') {
      // wet "SPLAT": crunchy burst, low body thump, falling sparkle, and a little comic "poff"
      oneShot(g, vary('sb', snow), { volume: 0.7 * vol, rate: 0.62, at: opts?.at, reverb: 0.1 })
      noise(o, t, 0.2, 0.5, { type: 'lowpass', freq: 2600, freqTo: 260, q: 1.5 })
      noise(o, t + 0.005, 0.09, 0.28, { type: 'highpass', freq: 4500, q: 0.6 })
      tone(o, t, 150, 0.12, 0.4, { glideTo: 55, attack: 0.001 })
      tone(o, t + 0.04, rnd(380, 460), 0.09, 0.08, { type: 'triangle', glideTo: 300, attack: 0.005 })
      for (let i = 0; i < 4; i++) tone(o, t + 0.08 + i * rnd(0.03, 0.06), rnd(5000, 8500), 0.08, 0.025, { attack: 0.001, reverb: 0.5 })
      return
    }
    // miss: soft "fwump" into a drift
    oneShot(g, vary('sb', snow), { volume: 0.45 * vol, rate: 0.55, at: opts?.at })
    noise(o, t, 0.14, 0.25, { type: 'lowpass', freq: 900, freqTo: 200 })
  },

  /** Parchment rustle for panels / scrolls / books. */
  paper(kind: 'open' | 'close' | 'flip' = 'open', opts?: { volume?: number }) {
    const g = ready()
    if (!g) return
    if (!gate('paper', 80)) return
    paperShot(g, kind, opts?.volume ?? 1)
  },

  /**
   * Make room for a big moment: the music dips to `depth` (default 0.35) and the ambience bed dips about
   * half as much, for `ms`, then both ease back over ~1 s. Overlapping calls merge. Safe before unlock.
   * Use this (and only this) from ceremony reveals, keepsakes, page turns, the finale and the photo shutter.
   */
  duck(ms = 2500, depth = 0.35) {
    duck(ms, depth)
  },

  /** Render sample banks in idle time (optional; happens automatically after unlock). */
  prewarm() {
    prewarm()
  },

  setVolume(v: number) {
    const vol = clamp01(v)
    savePrefs({ sfx: vol })
    setBusLevel('sfx', vol)
  },

  /** Current sfx volume 0..1 (persisted). */
  getVolume(): number {
    return loadPrefs().sfx
  },

  unlock() {
    unlockAudio()
  },

  /** Idle-time: build the audio graph early if the page was already activated (keeps it off the next tap). */
  prepare() {
    prepareAudio()
  },
}

function cheerSmall(volume: number | undefined, at: At | undefined): void {
  sfx.cheer('small', { volume, at })
}

function paperShot(g: AudioGraph, kind: 'open' | 'close' | 'flip', volume: number) {
  oneShot(g, vary('paper.' + kind, paperBank(g, kind)), { volume: 0.32 * volume, rate: rnd(0.92, 1.12), reverb: 0.05 })
}
