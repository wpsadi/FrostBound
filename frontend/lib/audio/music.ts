// Music + ambience manager. Crossfades looping HTMLAudioElements streamed from /audio/*.mp3 (fetched lazily:
// nothing is downloaded before the first user gesture, and only the tracks actually playing) and falls back
// to a procedural WebAudio carol sequencer (or synthesized wind/fire) if a file can't load.
// SSR-safe: nothing touches `window` until a method is called in the browser.
import {
  CAROL_OF_BELLS,
  DECK_THE_HALLS,
  GOD_REST_YE,
  JINGLE_BELLS,
  O_CHRISTMAS_TREE,
  WE_WISH,
  type Song,
} from './carols'
import {
  busLevel,
  clamp01,
  getGraph,
  installGestureUnlock,
  isUnlocked,
  loadPrefs,
  onDuck,
  onUnlock,
  savePrefs,
  setBusLevel,
  setMasterMuted,
  unlockAudio,
} from './context'
import { bass, celesta, fmBell, mtof, noise, piano, sleighShake, softPad, tom, type Out } from './synth'

export type MusicTrack = 'login' | 'lobby' | 'light' | 'dark' | 'finale'
export type AmbientKind = 'wind' | 'fire'

const isBrowser = () => typeof window !== 'undefined'

// ───────────────────────────── procedural voices ─────────────────────────────

interface Procedural {
  start(): void
  stop(): void
  setLevel(v: number): void
}

/** Base: owns a per-voice gain (into the music bus) + a tiny private echo so fades include the tail. */
abstract class ProcVoice implements Procedural {
  protected gain: GainNode | null = null
  protected out: Out | null = null
  private level = 0
  private stopped = false
  private unsub: (() => void) | null = null
  private extra: AudioNode[] = []
  /** wind / fire beds sit on the ambience bus, the carols on the music bus */
  protected amb = false

  start() {
    if (this.stopped) return
    if (isUnlocked()) this.begin()
    else this.unsub = onUnlock(() => this.begin())
  }

  private begin() {
    if (this.stopped || this.gain) return
    this.unsub?.()
    this.unsub = null
    const g = getGraph()
    if (!g) return
    const ctx = g.ctx
    const gain = ctx.createGain()
    gain.gain.value = this.level
    gain.connect(this.amb ? g.ambBus : g.musicBus)
    // private echo send → same voice gain
    const send = ctx.createGain()
    send.gain.value = 1
    const d = ctx.createDelay(1)
    d.delayTime.value = 0.19
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 2400
    const fb = ctx.createGain()
    fb.gain.value = 0.38
    const wet = ctx.createGain()
    wet.gain.value = 0.35
    send.connect(d)
    d.connect(lp)
    lp.connect(fb)
    fb.connect(d)
    lp.connect(wet)
    wet.connect(gain)
    this.extra = [send, d, lp, fb, wet]
    this.gain = gain
    this.out = { ctx, dest: gain, send, noise: g.noise }
    this.onBegin(this.out)
  }

  protected abstract onBegin(o: Out): void
  protected abstract onStop(): void

  setLevel(v: number) {
    this.level = v
    const g = getGraph()
    if (this.gain && g) this.gain.gain.setTargetAtTime(v, g.ctx.currentTime, 0.06)
  }

  stop() {
    if (this.stopped) return
    this.stopped = true
    this.unsub?.()
    this.onStop()
    const nodes = [this.gain, ...this.extra]
    const g = getGraph()
    if (this.gain && g) this.gain.gain.setTargetAtTime(0, g.ctx.currentTime, 0.1)
    setTimeout(() => {
      for (const n of nodes) {
        try {
          n?.disconnect()
        } catch {
          /* ignore */
        }
      }
    }, 2500)
  }
}

type Lead = 'celesta' | 'bells' | 'piano'
interface Style {
  songs: Song[]
  bpm: number
  transpose: number
  lead: Lead
  leadVol: number
  bassVol: number
  bassMode: 'bar' | 'walk' | 'drone'
  sleigh: 0 | 1 | 2 // 0 none, 1 on beats, 2 beats + offbeats
  drum: boolean
  pad: boolean
}

const STYLES: Record<MusicTrack, Style> = {
  login: { songs: [O_CHRISTMAS_TREE, WE_WISH], bpm: 74, transpose: 12, lead: 'celesta', leadVol: 0.16, bassVol: 0, bassMode: 'bar', sleigh: 0, drum: false, pad: true },
  lobby: { songs: [WE_WISH, DECK_THE_HALLS, O_CHRISTMAS_TREE], bpm: 92, transpose: 0, lead: 'piano', leadVol: 0.2, bassVol: 0.16, bassMode: 'bar', sleigh: 0, drum: false, pad: true },
  light: { songs: [JINGLE_BELLS, DECK_THE_HALLS], bpm: 132, transpose: 0, lead: 'bells', leadVol: 0.13, bassVol: 0.18, bassMode: 'walk', sleigh: 2, drum: false, pad: false },
  dark: { songs: [CAROL_OF_BELLS, GOD_REST_YE], bpm: 104, transpose: -2, lead: 'celesta', leadVol: 0.13, bassVol: 0.14, bassMode: 'drone', sleigh: 0, drum: false, pad: true },
  finale: { songs: [JINGLE_BELLS, WE_WISH, DECK_THE_HALLS], bpm: 156, transpose: 0, lead: 'bells', leadVol: 0.15, bassVol: 0.2, bassMode: 'walk', sleigh: 2, drum: true, pad: false },
}

type Ev = { b: number; kind: 'mel' | 'bass' | 'pad' | 'sleigh' | 'drum' | 'gong'; midi: number; len: number; accent?: boolean }

function buildScore(style: Style): { events: Ev[]; length: number } {
  const events: Ev[] = []
  let base = 0
  for (const song of style.songs) {
    const reps = song === CAROL_OF_BELLS ? 2 : 1
    for (let r = 0; r < reps; r++) {
      let pos = 0
      const starts: Array<{ at: number; midi: number | null }> = []
      for (const [midi, len] of song.notes) {
        if (midi !== null) events.push({ b: base + pos, kind: 'mel', midi: midi + style.transpose, len })
        starts.push({ at: pos, midi })
        pos += len
      }
      const bars = Math.ceil(pos / song.meter)
      const total = bars * song.meter
      for (let bar = 0; bar < bars; bar++) {
        const at = bar * song.meter
        let root: number
        if (song.bass) {
          root = song.bass[bar % song.bass.length] + style.transpose
        } else {
          let mel: number | null = null
          for (const s of starts) {
            if (s.at <= at + 1e-6 && s.midi !== null) mel = s.midi
            if (s.at > at) break
          }
          const pc = mel === null ? song.chords[0][0] : ((mel % 12) + 12) % 12
          const chord = song.chords.find((c) => c.includes(pc)) ?? song.chords[0]
          root = 36 + ((chord[0] + style.transpose + 120) % 12)
          if (root < 40) root += 12
        }
        const b0 = base + at
        if (style.bassVol > 0) {
          if (style.bassMode === 'walk') {
            for (let k = 0; k < song.meter; k++) events.push({ b: b0 + k, kind: 'bass', midi: k % 2 === 0 ? root : root + 7, len: 0.8 })
          } else if (style.bassMode === 'drone') {
            events.push({ b: b0, kind: 'bass', midi: root, len: song.meter * 0.95 })
          } else {
            events.push({ b: b0, kind: 'bass', midi: root, len: song.meter * 0.6 })
            if (song.meter === 4) events.push({ b: b0 + 2, kind: 'bass', midi: root + 7, len: 1.5 })
          }
        }
        if (style.pad && bar % 2 === 0) events.push({ b: b0, kind: 'pad', midi: root + 24, len: song.meter * 2 })
        if (style.bassMode === 'drone' && bar % 4 === 0) events.push({ b: b0, kind: 'gong', midi: root + 12, len: 3 })
        for (let k = 0; k < song.meter; k++) {
          if (style.sleigh >= 1) events.push({ b: b0 + k, kind: 'sleigh', midi: 0, len: 0, accent: k === 0 })
          if (style.sleigh >= 2) events.push({ b: b0 + k + 0.5, kind: 'sleigh', midi: 0, len: 0 })
          if (style.drum && (k === 0 || (song.meter === 4 && k === 2))) events.push({ b: b0 + k, kind: 'drum', midi: k === 0 ? 43 : 48, len: 0.3 })
        }
      }
      base += total
    }
    base += 2 // breath between carols
  }
  events.sort((a, b) => a.b - b.b)
  return { events, length: base }
}

class CarolSynth extends ProcVoice {
  private timer: ReturnType<typeof setInterval> | null = null
  private score: { events: Ev[]; length: number }
  private idx = 0
  private loopStart = 0
  constructor(private style: Style) {
    super()
    this.score = buildScore(style)
  }

  protected onBegin(o: Out) {
    this.loopStart = o.ctx.currentTime + 0.15
    this.idx = 0
    const tick = () => this.schedule(o)
    tick()
    this.timer = setInterval(tick, 90)
  }

  private schedule(o: Out) {
    const { events, length } = this.score
    if (!events.length) return
    const spb = 60 / this.style.bpm
    const now = o.ctx.currentTime
    const horizon = now + 0.4
    let guard = 0
    while (guard++ < 200) {
      const ev = events[this.idx]
      const t = this.loopStart + ev.b * spb
      if (t > horizon) break
      if (t >= now - 0.05) this.fire(o, ev, t, spb)
      this.idx++
      if (this.idx >= events.length) {
        this.idx = 0
        this.loopStart += length * spb
      }
    }
    // tab was throttled long enough that we fell way behind: resync
    if (this.loopStart + events[this.idx].b * spb < now - 2) {
      this.loopStart = now + 0.1 - events[this.idx].b * spb
    }
  }

  private fire(o: Out, ev: Ev, t: number, spb: number) {
    const s = this.style
    const f = mtof(ev.midi)
    const dur = Math.max(0.15, ev.len * spb)
    switch (ev.kind) {
      case 'mel':
        if (s.lead === 'celesta') celesta(o, t, f, Math.max(0.9, dur * 1.6), s.leadVol, 0.5)
        else if (s.lead === 'piano') {
          piano(o, t, f, Math.max(0.7, dur * 1.4), s.leadVol)
          celesta(o, t, f * 2, 0.6, s.leadVol * 0.18, 0.4)
        } else {
          fmBell(o, t, f, Math.max(0.6, dur * 1.5), s.leadVol, { ratio: 3.5, index: 1.4, reverb: 0.5 })
          celesta(o, t, f, Math.max(0.4, dur), s.leadVol * 0.6, 0.3)
        }
        break
      case 'bass':
        bass(o, t, f, dur, s.bassVol)
        break
      case 'pad':
        softPad(o, t, f, dur, s.bassMode === 'drone' ? 0.05 : 0.035, s.bassMode === 'drone' ? 700 : 1300)
        break
      case 'gong':
        fmBell(o, t, f, 3, 0.07, { ratio: 1.41, index: 1.2, reverb: 0.6 })
        break
      case 'sleigh':
        sleighShake(o, t, ev.accent ? 0.09 : 0.05, ev.accent ? 4 : 2, 0.04)
        break
      case 'drum':
        tom(o, t, f, 0.25, 0.22)
        break
    }
  }

  protected onStop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }
}

/** Synth wind: looping noise through a slowly-wandering bandpass + low rumble. */
class WindSynth extends ProcVoice {
  protected amb = true
  private nodes: AudioNode[] = []
  private srcs: AudioScheduledSourceNode[] = []
  protected onBegin(o: Out) {
    const { ctx } = o
    for (const [freq, q, lfoHz, depth, vol] of [
      [500, 3, 0.07, 350, 0.5],
      [1400, 6, 0.11, 700, 0.18],
    ] as const) {
      const src = ctx.createBufferSource()
      src.buffer = o.noise
      src.loop = true
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = freq
      bp.Q.value = q
      const lfo = ctx.createOscillator()
      lfo.frequency.value = lfoHz
      const lg = ctx.createGain()
      lg.gain.value = depth
      lfo.connect(lg)
      lg.connect(bp.frequency)
      const amp = ctx.createGain()
      amp.gain.value = vol
      const alfo = ctx.createOscillator()
      alfo.frequency.value = lfoHz * 1.7
      const ag = ctx.createGain()
      ag.gain.value = vol * 0.5
      alfo.connect(ag)
      ag.connect(amp.gain)
      src.connect(bp)
      bp.connect(amp)
      amp.connect(o.dest)
      src.start(ctx.currentTime, Math.random())
      lfo.start()
      alfo.start()
      this.srcs.push(src, lfo, alfo)
      this.nodes.push(src, bp, lfo, lg, amp, alfo, ag)
    }
  }
  protected onStop() {
    const srcs = this.srcs
    const nodes = this.nodes
    setTimeout(() => {
      for (const s of srcs) {
        try {
          s.stop()
        } catch {
          /* ignore */
        }
      }
      for (const n of nodes) {
        try {
          n.disconnect()
        } catch {
          /* ignore */
        }
      }
    }, 2400)
  }
}

/** Synth fireplace: low rumble + random crackles/pops. */
class FireSynth extends ProcVoice {
  protected amb = true
  private src: AudioBufferSourceNode | null = null
  private nodes: AudioNode[] = []
  private timer: ReturnType<typeof setInterval> | null = null
  protected onBegin(o: Out) {
    const { ctx } = o
    const src = ctx.createBufferSource()
    src.buffer = o.noise
    src.loop = true
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 320
    const g = ctx.createGain()
    g.gain.value = 0.35
    src.connect(lp)
    lp.connect(g)
    g.connect(o.dest)
    src.start()
    this.src = src
    this.nodes = [src, lp, g]
    const dry: Out = { ...o, send: undefined }
    this.timer = setInterval(() => {
      const t = ctx.currentTime
      const n = Math.random() < 0.3 ? 3 : 1
      for (let i = 0; i < n; i++) {
        if (Math.random() < 0.7) {
          noise(dry, t + Math.random() * 0.12, 0.006 + Math.random() * 0.02, 0.15 + Math.random() * 0.3, {
            type: 'bandpass',
            freq: 1500 + Math.random() * 4000,
            q: 2,
          })
        }
      }
    }, 140)
  }
  protected onStop() {
    if (this.timer) clearInterval(this.timer)
    const src = this.src
    const nodes = this.nodes
    setTimeout(() => {
      try {
        src?.stop()
      } catch {
        /* ignore */
      }
      for (const n of nodes) {
        try {
          n.disconnect()
        } catch {
          /* ignore */
        }
      }
    }, 2400)
  }
}

// ───────────────────────────── layer voices (file → synth fallback) ─────────────────────────────
//
// Network policy (zero audio bytes before the first user gesture):
//  • A LayerVoice never creates/assigns an <audio> src until `canFetch()` — audio unlocked by a gesture,
//    not muted, music volume > 0 — AND the voice is still wanted (target > 0).
//  • Before that, play()/ambient() only record the desired voice; it is attached on unlock/unmute.
//  • Elements use preload='none' + play(), so the browser streams progressively (range requests).
//  • A voice that fades out (or is replaced before it ever made a sound) is paused and its src removed,
//    which aborts any in-flight download. Rapid switches therefore never leave orphaned downloads.

const failedUrls = new Set<string>()
let gestureUnlocked = false

function canFetch(v?: LayerVoice): boolean {
  if (!isBrowser()) return false
  if (!gestureUnlocked && !isUnlocked()) return false
  return effectiveVolume(v) > 0
}

function detach(el: HTMLAudioElement) {
  try {
    el.pause()
    el.removeAttribute('src')
    el.load() // aborts the pending network fetch
  } catch {
    /* ignore */
  }
}

// first audible fade-in of a streamed track: from silence over ~2.5 s (no jump or pop on first unlock)
const FIRST_FADE = 2.5

class LayerVoice {
  level = 0
  target = 0
  rate = 1
  stopped = false
  /** loudness trim of this file (see FILE_TRIM) */
  trim = 1
  private started = false
  private el: HTMLAudioElement | null = null
  private synth: Procedural | null = null
  constructor(
    private url: string,
    private makeSynth: () => Procedural,
    private gainScale: number,
  ) {
    this.trim = FILE_TRIM[url.replace(/^.*\//, '').replace(/\.mp3$/, '')] ?? 1
  }

  /** Mark as wanted. Fetches nothing until `canFetch()`; see `sync()`. */
  start() {
    this.started = true
    this.sync()
  }

  /** True while nothing has been heard from this voice yet (safe to drop without a fade). */
  isSilent(): boolean {
    if (this.synth) return false
    return !this.el || this.el.currentTime === 0 || this.level === 0
  }

  /** Reconcile the element with the current unlock / mute / wanted state. Idempotent. */
  sync() {
    if (this.stopped || !this.started || this.synth) return
    if (failedUrls.has(this.url)) return this.startSynth() // synth itself waits for unlock, no network
    if (!canFetch(this) || this.target <= 0) {
      const el = this.el
      if (!el) return
      if (el.currentTime === 0) {
        // never got audible → abort the download entirely; re-attached later if wanted again
        this.el = null
        detach(el)
      } else if (!el.paused) {
        el.pause()
      }
      return
    }
    if (!this.el) {
      let el: HTMLAudioElement
      try {
        el = new Audio()
      } catch {
        return this.startSynth()
      }
      el.loop = true
      el.preload = 'none'
      el.addEventListener('error', () => {
        if (this.el === el) this.fail()
      })
      this.el = el
      // fade in from silence (the level may have "ramped" silently while we were waiting for a gesture)
      this.level = 0
      this.apply()
      el.src = this.url
      fadeTo(this, this.target, FIRST_FADE)
    }
    if (this.el.paused) this.tryPlay()
  }

  private tryPlay() {
    const el = this.el
    if (!el || this.stopped) return
    let p: Promise<void> | undefined
    try {
      p = el.play()
    } catch {
      return this.fail()
    }
    if (p && typeof p.catch === 'function') {
      p.catch((e: unknown) => {
        const name = e instanceof DOMException ? e.name : ''
        if (name === 'NotSupportedError' && this.el === el) this.fail()
        // NotAllowedError: waiting for a gesture → music.resume() retries. AbortError: src removed / paused, ignore.
      })
    }
  }

  private fail() {
    if (this.stopped || !this.el) return
    failedUrls.add(this.url)
    const el = this.el
    this.el = null
    detach(el)
    this.startSynth()
  }

  private startSynth() {
    if (this.stopped || this.synth) return
    this.synth = this.makeSynth()
    this.synth.start()
    this.apply()
  }

  apply() {
    // streamed <audio> bypasses WebAudio, so the duck is applied here (the synth fallback is ducked on the bus)
    if (this.el) this.el.volume = clamp01(this.level * this.gainScale * effectiveVolume(this) * duckFor(this) * trimFor(this))
    if (this.synth) this.synth.setLevel(this.level * this.gainScale)
  }

  stop() {
    this.stopped = true
    if (this.el) {
      const el = this.el
      this.el = null
      detach(el)
    }
    this.synth?.stop()
    this.synth = null
  }
}

// ───────────────────────────── mixer ─────────────────────────────

let current: { track: MusicTrack; voice: LayerVoice } | null = null
let currentAmb: { kind: AmbientKind; voice: LayerVoice } | null = null
const voices = new Set<LayerVoice>()
let ticker: ReturnType<typeof setInterval> | null = null

// ── ducking (see context.ts duck()): music dips fully, the wind/fire bed only half as much ──
let duckNow = 1
let duckTarget = 1
let duckTc = 0.12
let duckTicker: ReturnType<typeof setInterval> | null = null
// talking-duck (setSpeech in context.ts): music AND ambience dip ~70 %, deeper as the speaker gets louder
let speechNow = 1
let speechTarget = 1
function duckFor(v: LayerVoice): number {
  const big = currentAmb && currentAmb.voice === v ? 1 - (1 - duckNow) * 0.5 : duckNow
  return Math.min(big, speechNow)
}
function duckStep() {
  const k = 1 - Math.exp(-0.05 / Math.max(0.02, duckTc))
  duckNow += (duckTarget - duckNow) * k
  if (Math.abs(duckTarget - duckNow) < 0.005) duckNow = duckTarget
  speechNow += (speechTarget - speechNow) * k
  if (Math.abs(speechTarget - speechNow) < 0.005) speechNow = speechTarget
  for (const v of Array.from(voices)) v.apply()
  if (current && !voices.has(current.voice)) current.voice.apply()
  if (currentAmb && !voices.has(currentAmb.voice)) currentAmb.voice.apply()
  if (duckNow === duckTarget && speechNow === speechTarget && duckTicker) {
    clearInterval(duckTicker)
    duckTicker = null
  }
}
onDuck((level, tc, speech) => {
  duckTarget = level
  speechTarget = speech
  duckTc = tc
  if (!duckTicker && typeof window !== 'undefined') duckTicker = setInterval(duckStep, 50)
})

function effectiveVolume(v?: LayerVoice): number {
  if (loadPrefs().muted) return 0
  return busLevel(v && currentAmb && currentAmb.voice === v ? 'amb' : 'music')
}

// Per-track loudness trim so every streamed file lands at the same level (-21 LUFS, BS.1770 K-weighted,
// at slider 100 %; the 18 % default then sits near -35 LUFS, under voices). Measured offline by /tmp/frostbound-qa/dec/measure.mjs (raw: light -7.5, finale -11.3,
// lobby -10.3, login -21.3, dark -28.9; wind -23.7, fire -28.4). The element volume is level x trim x slider
// (18 % / 25 % by default), so even dark's 2.5x stays under the element's 1.0 ceiling up to a ~40 % slider.
const FILE_TRIM: Record<string, number> = {
  'music-light': 0.21,
  'music-finale': 0.328,
  'music-lobby': 0.291,
  'music-login': 1.033,
  'music-dark': 2.492,
  'amb-wind': 1.358,
  'amb-fire': 2.355,
}
function trimFor(v: LayerVoice): number {
  return v.trim
}

function step() {
  const dt = 0.05
  let moving = false
  for (const v of Array.from(voices)) {
    if (v.level !== v.target) {
      const d = v.target - v.level
      const s = v.rate * dt
      v.level = Math.abs(d) <= s ? v.target : v.level + Math.sign(d) * s
      v.apply()
      moving = true
    }
    if (v.target === 0 && v.level === 0) {
      v.stop()
      voices.delete(v)
    }
  }
  if (!moving && ticker) {
    clearInterval(ticker)
    ticker = null
  }
}

function kick() {
  if (!ticker) ticker = setInterval(step, 50)
}

function fadeTo(v: LayerVoice, target: number, sec: number) {
  if (target <= 0 && v.isSilent()) {
    // never audible (still waiting for a gesture, muted, or not buffered yet): drop now, abort its fetch
    v.target = 0
    v.level = 0
    v.stop()
    voices.delete(v)
    return
  }
  v.target = target
  v.rate = sec <= 0 ? 1000 : 1 / sec
  voices.add(v)
  if (sec <= 0) step()
  kick()
}

/** Re-evaluate every live voice (after unlock / mute / volume changes). */
function syncAll() {
  for (const v of Array.from(voices)) {
    v.sync()
    v.apply()
  }
}

let gestureHooked = false
function hookGesture() {
  if (gestureHooked || !isBrowser()) return
  gestureHooked = true
  installGestureUnlock(() => music.resume())
  onUnlock(() => {
    gestureUnlocked = true
    syncAll()
  })
}

// ───────────────────────────── state for React ─────────────────────────────

export interface MusicState {
  volume: number
  ambience: number
  quiet: boolean
  muted: boolean
  track: MusicTrack | null
  ambient: AmbientKind | null
}
const SERVER_STATE: MusicState = { volume: 0.18, ambience: 0.25, quiet: false, muted: false, track: null, ambient: null }
let snapshot: MusicState | null = null
const listeners = new Set<() => void>()
function emit() {
  snapshot = null
  for (const l of Array.from(listeners)) l()
}

function trackSynth(track: MusicTrack): () => Procedural {
  return () => new CarolSynth(STYLES[track])
}

export const music = {
  play(track: MusicTrack, opts?: { fade?: number }) {
    if (!isBrowser()) return
    hookGesture()
    if (current && current.track === track && !current.voice.stopped) {
      fadeTo(current.voice, 1, opts?.fade ?? 1.2)
      return
    }
    const fade = Math.max(0, opts?.fade ?? 1.5)
    if (current) fadeTo(current.voice, 0, fade)
    const voice = new LayerVoice(`/audio/music-${track}.mp3`, trackSynth(track), 1)
    current = { track, voice }
    fadeTo(voice, 1, fade)
    voice.start() // only records the wish until audio is unlocked & unmuted
    emit()
  },

  /** Stop music (fade out). */
  stop(opts?: { fade?: number }) {
    if (!current) return
    fadeTo(current.voice, 0, opts?.fade ?? 1.5)
    current = null
    emit()
  },

  ambient(kind: AmbientKind | null, opts?: { fade?: number; volume?: number }) {
    if (!isBrowser()) return
    hookGesture()
    const fade = Math.max(0, opts?.fade ?? 2)
    if (currentAmb && currentAmb.kind === kind) return
    if (currentAmb) fadeTo(currentAmb.voice, 0, fade)
    currentAmb = null
    if (kind) {
      const make = (): Procedural => (kind === 'wind' ? new WindSynth() : new FireSynth())
      const voice = new LayerVoice(`/audio/amb-${kind}.mp3`, make, opts?.volume ?? 0.45)
      currentAmb = { kind, voice }
      fadeTo(voice, 1, fade)
      voice.start()
    }
    emit()
  },

  setVolume(v: number) {
    const vol = clamp01(v)
    savePrefs({ music: vol })
    setBusLevel('music', busLevel('music'))
    syncAll() // volume 0 ↔ >0 detaches / attaches streams
    emit()
  },

  getVolume(): number {
    return loadPrefs().music
  },

  /** Ambience (wind / fire / village bed) 0..1, persisted. */
  setAmbience(v: number) {
    savePrefs({ amb: clamp01(v) })
    setBusLevel('amb', busLevel('amb'))
    syncAll()
    emit()
  },
  getAmbience(): number {
    return loadPrefs().amb
  },

  /** One-tap quiet music: music + ambience at ~40 % of their sliders. */
  setQuiet(q: boolean) {
    savePrefs({ quiet: q })
    setBusLevel('music', busLevel('music'))
    setBusLevel('amb', busLevel('amb'))
    syncAll()
    emit()
  },
  isQuiet(): boolean {
    return isBrowser() ? loadPrefs().quiet : false
  },

  /** Mutes everything (music, ambience and sfx). */
  mute(m: boolean) {
    savePrefs({ muted: m })
    setMasterMuted(m)
    syncAll() // muted: pause (or abort a not-yet-audible fetch); unmuted: start streaming the wanted tracks
    emit()
  },

  isMuted(): boolean {
    return isBrowser() ? loadPrefs().muted : false
  },

  /** Call from a user gesture: unlocks WebAudio and retries blocked autoplay. */
  resume() {
    if (!isBrowser()) return
    hookGesture()
    gestureUnlocked = true // only ever called from user-gesture handlers
    const g = unlockAudio()
    if (g) {
      // (bus levels are set by the graph itself: music rises from silence over ~2.5 s on first unlock)
      setMasterMuted(loadPrefs().muted)
    }
    syncAll()
  },

  getState(): MusicState {
    if (!isBrowser()) return SERVER_STATE
    if (!snapshot) {
      const p = loadPrefs()
      snapshot = { volume: p.music, ambience: p.amb, quiet: p.quiet, muted: p.muted, track: current?.track ?? null, ambient: currentAmb?.kind ?? null }
    }
    return snapshot
  },

  getServerState(): MusicState {
    return SERVER_STATE
  },

  subscribe(cb: () => void): () => void {
    listeners.add(cb)
    return () => {
      listeners.delete(cb)
    }
  },
}
