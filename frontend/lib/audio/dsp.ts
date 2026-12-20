// Offline sample renderers: tiny AudioBuffers computed in plain JS once (lazily, after unlock) and then
// replayed with a single AudioBufferSourceNode each. This is what keeps high-frequency sounds (footsteps,
// voice blips, crackles) cheap: zero per-play graph building beyond one source node.
// Everything is deterministic per seed, so a variant always sounds the same.

export type Rng = () => number

export function mulberry(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** FNV-1a 32-bit string hash. */
export function hashStr(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

type BqType = 'lp' | 'hp' | 'bp'

/** RBJ biquad, sample-by-sample. */
export class Biquad {
  private b0 = 0
  private b1 = 0
  private b2 = 0
  private a1 = 0
  private a2 = 0
  private x1 = 0
  private x2 = 0
  private y1 = 0
  private y2 = 0
  constructor(
    private type: BqType,
    f: number,
    q: number,
    private sr: number,
  ) {
    this.set(f, q)
  }
  set(f: number, q: number) {
    const w = (2 * Math.PI * Math.min(Math.max(10, f), this.sr * 0.45)) / this.sr
    const cs = Math.cos(w)
    const al = Math.sin(w) / (2 * Math.max(0.05, q))
    let b0: number, b1: number, b2: number
    if (this.type === 'lp') {
      b0 = (1 - cs) / 2
      b1 = 1 - cs
      b2 = b0
    } else if (this.type === 'hp') {
      b0 = (1 + cs) / 2
      b1 = -(1 + cs)
      b2 = b0
    } else {
      b0 = al
      b1 = 0
      b2 = -al
    }
    const a0 = 1 + al
    this.b0 = b0 / a0
    this.b1 = b1 / a0
    this.b2 = b2 / a0
    this.a1 = (-2 * cs) / a0
    this.a2 = (1 - al) / a0
  }
  run(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2
    this.x2 = this.x1
    this.x1 = x
    this.y2 = this.y1
    this.y1 = y
    return y
  }
}

function normalize(d: Float32Array, peak: number) {
  let m = 0
  for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i]))
  if (m > 0) {
    const k = peak / m
    for (let i = 0; i < d.length; i++) d[i] *= k
  }
}

function fadeEdges(d: Float32Array, sr: number, inMs = 1, outMs = 6) {
  const a = Math.min(d.length, Math.floor((sr * inMs) / 1000))
  const b = Math.min(d.length, Math.floor((sr * outMs) / 1000))
  for (let i = 0; i < a; i++) d[i] *= i / a
  for (let i = 0; i < b; i++) d[d.length - 1 - i] *= i / b
}

/** Low-band renders (crowd, fire, wind, creaks) use half rate: half the CPU and RAM, resampled on playback. */
const LOW = 22050

function toBuffer(ctx: BaseAudioContext, d: Float32Array, sr = ctx.sampleRate): AudioBuffer {
  const b = ctx.createBuffer(1, d.length, sr)
  b.getChannelData(0).set(d)
  return b
}

/** Crossfade the tail of an (L + F)-sample render into its head -> seamless L-sample loop. */
function loopify(d: Float32Array, L: number): Float32Array {
  const F = d.length - L
  const out = d.slice(0, L)
  for (let i = 0; i < F; i++) {
    const k = i / F
    out[i] = d[i] * Math.sqrt(k) + d[L + i] * Math.sqrt(1 - k)
  }
  return out
}

/** One resonant "click": an impulse ringing a bandpass for a few ms. Adds into d at sample index at. */
function ring(d: Float32Array, at: number, amp: number, f: number, q: number, sr: number, len: number) {
  const bp = new Biquad('bp', f, q, sr)
  const n = Math.min(len, d.length - at)
  for (let i = 0; i < n; i++) d[at + i] += bp.run(i === 0 ? amp * 8 : i < 3 ? amp * (Math.random() - 0.5) * 4 : 0)
}

// ───────────────────────────── footsteps ─────────────────────────────

/** Packed-snow crunch: a cluster of ice-grain crackles over a soft compressed "thump", often heel + toe. */
export function renderSnow(ctx: BaseAudioContext, seed: number): AudioBuffer {
  const sr = ctx.sampleRate
  const r = mulberry(seed * 7919 + 11)
  const d = new Float32Array(Math.floor(sr * 0.22))
  const bp = new Biquad('bp', 1300 + r() * 1400, 0.8, sr)
  const hp = new Biquad('hp', 550, 0.7, sr)
  const body = new Biquad('lp', 220 + r() * 160, 0.8, sr)
  const peak = 0.01 + r() * 0.018
  const tau = 0.03 + r() * 0.025
  const toeAt = 0.045 + r() * 0.03
  const toe = r() < 0.7 ? 0.45 + r() * 0.4 : 0
  for (let i = 0; i < d.length; i++) {
    const t = i / sr
    let env = t < peak ? t / peak : Math.exp(-(t - peak) / tau)
    if (toe && t > toeAt) env += toe * Math.exp(-(t - toeAt) / (tau * 0.8)) * Math.min(1, (t - toeAt) / 0.006)
    const grain = r() < env * 0.11 ? (r() * 2 - 1) * (0.4 + r()) : 0
    const hiss = (r() * 2 - 1) * 0.1 * env
    const crunch = hp.run(bp.run(grain + hiss))
    const thump = body.run(r() * 2 - 1) * env * env * 0.7
    d[i] = crunch * 1.8 + thump
  }
  fadeEdges(d, sr)
  normalize(d, 0.9)
  return toBuffer(ctx, d)
}

/** Boot on cobblestone: a hard "tock" with a gritty click. */
export function renderCobble(ctx: BaseAudioContext, seed: number): AudioBuffer {
  const sr = ctx.sampleRate
  const r = mulberry(seed * 104729 + 3)
  const d = new Float32Array(Math.floor(sr * 0.1))
  const f1 = 850 + r() * 600
  const f2 = 170 + r() * 60
  for (let i = 0; i < d.length; i++) {
    const t = i / sr
    d[i] =
      Math.sin(2 * Math.PI * f1 * t) * Math.exp(-t / 0.012) * 0.5 +
      Math.sin(2 * Math.PI * f2 * t) * Math.exp(-t / 0.03) * 0.6 +
      (t < 0.004 ? (r() * 2 - 1) * (1 - t / 0.004) : 0)
  }
  ring(d, Math.floor(sr * 0.002), 0.25, 2800 + r() * 1500, 5, sr, 600)
  fadeEdges(d, sr, 0.3)
  normalize(d, 0.85)
  return toBuffer(ctx, d)
}

/** Hollow plank knock (docks, porches, bridges). */
export function renderWood(ctx: BaseAudioContext, seed: number): AudioBuffer {
  const sr = ctx.sampleRate
  const r = mulberry(seed * 7727 + 5)
  const d = new Float32Array(Math.floor(sr * 0.16))
  const f = 150 + r() * 70
  for (let i = 0; i < d.length; i++) {
    const t = i / sr
    d[i] =
      Math.sin(2 * Math.PI * f * t) * Math.exp(-t / 0.05) +
      Math.sin(2 * Math.PI * f * 2.31 * t) * Math.exp(-t / 0.022) * 0.45 +
      Math.sin(2 * Math.PI * f * 4.1 * t) * Math.exp(-t / 0.01) * 0.2 +
      (t < 0.003 ? (r() * 2 - 1) * 0.6 : 0)
  }
  fadeEdges(d, sr, 0.3)
  normalize(d, 0.85)
  return toBuffer(ctx, d)
}

/** Skate-ish glassy tick on ice with a tiny scrape. */
export function renderIce(ctx: BaseAudioContext, seed: number): AudioBuffer {
  const sr = ctx.sampleRate
  const r = mulberry(seed * 6131 + 9)
  const d = new Float32Array(Math.floor(sr * 0.16))
  const f = 2100 + r() * 1200
  const hp = new Biquad('hp', 4500, 0.7, sr)
  for (let i = 0; i < d.length; i++) {
    const t = i / sr
    d[i] =
      Math.sin(2 * Math.PI * f * t) * Math.exp(-t / 0.035) * 0.5 +
      Math.sin(2 * Math.PI * f * 2.76 * t) * Math.exp(-t / 0.015) * 0.25 +
      hp.run(r() * 2 - 1) * Math.exp(-t / 0.05) * 0.35 * Math.min(1, t / 0.01)
  }
  fadeEdges(d, sr, 0.3)
  normalize(d, 0.75)
  return toBuffer(ctx, d)
}

// ───────────────────────────── crowd ─────────────────────────────

/** Applause: `clappers` independent people clapping at their own tempo, swelling in and tapering off. */
export function renderApplause(ctx: BaseAudioContext, seed: number, clappers: number, sec = 3): AudioBuffer {
  const sr = LOW
  const r = mulberry(seed * 31 + clappers)
  const d = new Float32Array(Math.floor(sr * sec))
  for (let c = 0; c < clappers; c++) {
    const rate = 3.6 + r() * 2.6
    const f = 900 + r() * 1700
    const q = 0.9 + r() * 0.9
    const amp = 0.5 + r() * 0.5
    let t = r() * 0.3
    const stop = sec * (0.5 + r() * 0.42)
    while (t < stop) {
      const at = Math.floor(t * sr)
      const bp = new Biquad('bp', f * (0.9 + r() * 0.2), q, sr)
      const len = Math.floor(sr * 0.03)
      const a = amp * (0.7 + r() * 0.3) * Math.min(1, t / 0.35) // swell in
      for (let i = 0; i < len && at + i < d.length; i++) {
        d[at + i] += bp.run((r() * 2 - 1) * Math.exp(-i / (sr * 0.0045))) * a
      }
      t += (1 / rate) * (0.85 + r() * 0.3)
    }
  }
  fadeEdges(d, sr, 1, 200)
  normalize(d, 0.8)
  return toBuffer(ctx, d, sr)
}

const FORMANTS: Array<[number, number, number]> = [
  [800, 1150, 2900], // a
  [480, 1850, 2600], // e
  [300, 2300, 3000], // i
  [460, 820, 2830], // o
  [330, 720, 2530], // u
  [650, 1600, 2700], // ä / "ai"
]
export const VOWEL_COUNT = FORMANTS.length

/** Crowd "yaaay!" / "wooo!": formant voices with a rising, happy pitch contour. */
export function renderCrowd(ctx: BaseAudioContext, seed: number, voices: number, kind: 'yay' | 'woo', sec = 1.9): AudioBuffer {
  const sr = LOW
  const r = mulberry(seed * 97 + voices)
  const d = new Float32Array(Math.floor(sr * sec))
  const [va, vb] = kind === 'yay' ? [FORMANTS[0], FORMANTS[1]] : [FORMANTS[4], FORMANTS[3]]
  const K = 32 // control-rate block: pitch / envelope / formants are smooth, no need for per-sample maths
  for (let v = 0; v < voices; v++) {
    const base = (kind === 'woo' ? 260 : 190) * Math.pow(2, (r() * 14 - 4) / 12)
    const start = r() * 0.35
    const dur = 0.6 + r() * 0.6
    const rise = 4 + r() * 5
    const vibR = 5 + r() * 1.5
    const bright = 0.9 + r() * 0.3
    const fs = [0, 1, 2].map((k) => new Biquad('bp', va[k] * bright, 6, sr))
    let ph = 0
    let inc = 0
    let env = 0
    const s0 = Math.floor(start * sr)
    const n = Math.floor((dur + 0.15) * sr)
    for (let i = 0; i < n && s0 + i < d.length; i++) {
      if (i % K === 0) {
        const t = i / sr
        const k = Math.min(1, t / (dur * 0.5))
        if (i % (K * 8) === 0) for (let j = 0; j < 3; j++) fs[j].set((va[j] + (vb[j] - va[j]) * k) * bright, 6)
        const semi = rise * (1 - Math.exp(-t / 0.08)) - 2 * Math.max(0, t - dur * 0.6) + 0.35 * Math.sin(2 * Math.PI * vibR * t)
        inc = (base * Math.pow(2, semi / 12)) / sr
        env = Math.min(1, t / 0.04) * (t > dur ? Math.exp(-(t - dur) / 0.05) : 1) * (1 - 0.3 * Math.min(1, t / dur))
      }
      ph += inc
      if (ph >= 1) ph -= 1
      const src = ph * 2 - 1 + (r() * 2 - 1) * 0.12
      d[s0 + i] += (fs[0].run(src) + fs[1].run(src) * 0.7 + fs[2].run(src) * 0.3) * env
    }
  }
  fadeEdges(d, sr, 2, 60)
  normalize(d, 0.8)
  return toBuffer(ctx, d, sr)
}

// ───────────────────────────── paper / UI ─────────────────────────────

/** Paper/parchment rustle: sample-and-hold crinkle amplitude through bright filters. */
export function renderPaper(ctx: BaseAudioContext, seed: number, kind: 'open' | 'close' | 'flip'): AudioBuffer {
  const sr = ctx.sampleRate
  const r = mulberry(seed * 4513 + kind.length)
  const sec = kind === 'flip' ? 0.22 : 0.42
  const d = new Float32Array(Math.floor(sr * sec))
  const hp = new Biquad('hp', 1600, 0.7, sr)
  const bp = new Biquad('bp', 3800 + r() * 1500, 0.8, sr)
  const body = new Biquad('bp', 700, 0.7, sr)
  let level = 0
  let hold = 0
  for (let i = 0; i < d.length; i++) {
    const t = i / sec / sr // 0..1
    const env = kind === 'close' ? Math.min(1, t / 0.05) * Math.pow(1 - t, 1.5) : Math.sin(Math.PI * Math.pow(t, 0.6)) * (1 - t * 0.4)
    if (--hold <= 0) {
      hold = 40 + Math.floor(r() * 420)
      level = Math.pow(r(), 2.5)
    }
    const n = r() * 2 - 1
    let x = hp.run(n) * level * 0.7 + bp.run(n) * level + body.run(n) * 0.25 * env
    if (r() < 0.0035 * env) x += (r() * 2 - 1) * 3 // crinkle snaps
    d[i] = x * env
  }
  fadeEdges(d, sr, 2, 15)
  normalize(d, 0.75)
  return toBuffer(ctx, d)
}

// ───────────────────────────── ambience ─────────────────────────────

/** Seamless crackling-fire loop: low roar + airy hiss + clustered crackles and the odd pop. */
export function renderFireLoop(ctx: BaseAudioContext, seed: number, sec = 5): AudioBuffer {
  const sr = LOW
  const r = mulberry(seed * 271 + 1)
  const L = Math.floor(sr * sec)
  const F = Math.floor(sr * 0.5)
  const d = new Float32Array(L + F)
  const hiss = new Biquad('bp', 2600, 0.5, sr)
  const lpK = 1 - Math.exp((-2 * Math.PI * 200) / sr) // one-pole lowpass (cheaper than a biquad)
  let lpY = 0
  let brown = 0
  let mod = 0.5
  let modT = 0.5
  for (let i = 0; i < d.length; i++) {
    if (i % 2048 === 0) modT = 0.3 + r() * 0.7
    mod += (modT - mod) * 0.0004
    brown = brown * 0.985 + (r() * 2 - 1) * 0.06
    lpY += (brown - lpY) * lpK
    d[i] = lpY * 1.4 * (0.6 + 0.4 * mod) + hiss.run(r() * 2 - 1) * 0.045 * mod
  }
  // crackles: Poisson clusters
  let t = 0
  while (t < (L + F) / sr) {
    t += -Math.log(1 - r()) / 6.5
    const clicks = 1 + Math.floor(r() * 4)
    const loud = r() < 0.08
    for (let c = 0; c < clicks; c++) {
      const at = Math.floor((t + r() * 0.02) * sr)
      if (at >= d.length) break
      ring(d, at, (loud ? 0.5 : 0.12) * (0.4 + r()), loud ? 700 + r() * 700 : 1600 + r() * 3600, loud ? 3 : 4 + r() * 6, sr, 500)
    }
  }
  const out = loopify(d, L)
  normalize(out, 0.75)
  return toBuffer(ctx, out, sr)
}

/** One live crackle/pop for layering on top of the loop. */
export function renderCrackle(ctx: BaseAudioContext, seed: number): AudioBuffer {
  const sr = ctx.sampleRate
  const r = mulberry(seed * 853 + 77)
  const d = new Float32Array(Math.floor(sr * 0.12))
  const n = 1 + Math.floor(r() * 3)
  for (let c = 0; c < n; c++) ring(d, Math.floor(r() * 0.03 * sr), 0.4 + r() * 0.6, 900 + r() * 3800, 3 + r() * 5, sr, 900)
  fadeEdges(d, sr, 0.2, 10)
  normalize(d, 0.85)
  return toBuffer(ctx, d)
}

/** Old timber creak: stick-slip impulse train (rising then sagging rate) through a wooden body. */
export function renderCreak(ctx: BaseAudioContext, seed: number): AudioBuffer {
  const sr = LOW
  const r = mulberry(seed * 1499 + 23)
  const sec = 0.8 + r() * 0.8
  const d = new Float32Array(Math.floor(sr * sec))
  const b1 = new Biquad('bp', 380 + r() * 200, 7, sr)
  const b2 = new Biquad('bp', 1000 + r() * 400, 9, sr)
  const b3 = new Biquad('bp', 2300 + r() * 500, 6, sr)
  const lo = 25 + r() * 20
  const hi = 70 + r() * 90
  let next = 0
  for (let i = 0; i < d.length; i++) {
    const t = i / d.length
    let x = 0
    if (i >= next) {
      const rate = lo + (hi - lo) * Math.sin(Math.PI * Math.pow(t, 0.7))
      next = i + Math.floor((sr / rate) * (0.8 + r() * 0.4))
      x = (0.6 + r() * 0.4) * (r() < 0.05 ? 0.2 : 1)
    }
    const env = Math.min(1, t / 0.1) * Math.min(1, (1 - t) / 0.2)
    d[i] = (b1.run(x) + b2.run(x) * 0.6 + b3.run(x) * 0.3) * env
  }
  fadeEdges(d, sr, 2, 20)
  normalize(d, 0.8)
  return toBuffer(ctx, d, sr)
}

/** Long, gently coloured (pink-ish) noise for the wind bed. */
export function renderWindNoise(ctx: BaseAudioContext, sec = 6): AudioBuffer {
  const sr = LOW
  const r = mulberry(4242)
  const L = Math.floor(sr * sec)
  const F = Math.floor(sr * 0.4)
  const d = new Float32Array(L + F)
  let b0 = 0
  let b1 = 0
  let b2 = 0
  for (let i = 0; i < d.length; i++) {
    const w = r() * 2 - 1
    b0 = 0.99765 * b0 + w * 0.099
    b1 = 0.963 * b1 + w * 0.2965
    b2 = 0.57 * b2 + w * 1.0527
    d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2
  }
  const out = loopify(d, L)
  normalize(out, 0.8)
  return toBuffer(ctx, out, sr)
}

// ───────────────────────────── voices ─────────────────────────────

export type VoiceShape = 'flat' | 'up' | 'down' | 'arch' | 'chirp' | 'meow'
export interface VoiceProfile {
  /** fundamental the bank is rendered at (Hz); playback rate scales it per NPC */
  f0: number
  src: 'saw' | 'square' | 'sine' | 'tri'
  formants: boolean
  /** formant scale: 1 = human, >1 = smaller creature */
  bright: number
  breath: number
  shape: VoiceShape
  /** semitones of glide over the syllable */
  glide: number
  vibRate: number
  vibDepth: number
  /** amplitude-modulation "growl" depth (0..1) at growlHz */
  growl: number
  growlHz: number
  /** syllable length (s) and gap after it (s) */
  dur: number
  gap: number
  /** NPC pitch range as multipliers of f0 */
  range: [number, number]
  /** random semitone wobble per syllable */
  jitter: number
  vol: number
}

/** Render one babble syllable for a profile / vowel. */
export function renderSyllable(ctx: BaseAudioContext, p: VoiceProfile, vowel: number, seed: number): AudioBuffer {
  const sr = ctx.sampleRate
  const r = mulberry(seed)
  const n = Math.floor(sr * (p.dur + 0.025))
  const d = new Float32Array(n)
  const fv = FORMANTS[vowel % FORMANTS.length]
  const fe = FORMANTS[(vowel + 2) % FORMANTS.length] // meow morph target
  const fu = FORMANTS[4]
  const fs = [0, 1, 2].map((k) => new Biquad('bp', fv[k] * p.bright, 5, sr))
  const lp = new Biquad('lp', p.src === 'sine' ? 3500 : 6500, 0.7, sr)
  const breathBp = new Biquad('bp', 2200 * p.bright, 0.8, sr)
  let ph = 0
  const D = p.dur
  for (let i = 0; i < n; i++) {
    const t = i / sr
    const u = Math.min(1, t / D)
    let semi = 0
    switch (p.shape) {
      case 'up':
        semi = p.glide * u
        break
      case 'down':
        semi = -p.glide * u
        break
      case 'arch':
      case 'meow':
        semi = p.glide * Math.sin(Math.PI * u) - (p.shape === 'meow' ? p.glide * 0.6 * u : 0)
        break
      case 'chirp':
        semi = p.glide * (1 - Math.exp(-u * 5))
        break
    }
    semi += p.vibDepth * Math.sin(2 * Math.PI * p.vibRate * t)
    const f0 = p.f0 * Math.pow(2, semi / 12)
    ph += f0 / sr
    if (ph >= 1) ph -= 1
    let s: number
    switch (p.src) {
      case 'saw':
        s = ph * 2 - 1
        break
      case 'square':
        s = ph < 0.5 ? 0.7 : -0.7
        break
      case 'tri':
        s = ph < 0.5 ? ph * 4 - 1 : 3 - ph * 4
        break
      default:
        s = Math.sin(2 * Math.PI * ph)
    }
    const nz = r() * 2 - 1
    let x: number
    if (p.formants) {
      if (p.shape === 'meow' && i % 64 === 0) {
        // "m-i-a-u": morph through the vowel to a rounded "u"
        const a = u < 0.5 ? fv : fe
        const b = u < 0.5 ? fe : fu
        const k = u < 0.5 ? u * 2 : (u - 0.5) * 2
        for (let j = 0; j < 3; j++) fs[j].set((a[j] + (b[j] - a[j]) * k) * p.bright, 5)
      }
      const src = s + nz * p.breath * 0.6
      x = fs[0].run(src) + fs[1].run(src) * 0.65 + fs[2].run(src) * 0.25 + src * 0.06
    } else {
      x = s * 0.6 + breathBp.run(nz) * p.breath
    }
    if (p.growl > 0) x *= 1 - p.growl * (0.5 + 0.5 * Math.sin(2 * Math.PI * p.growlHz * t + r() * 0.3))
    const att = Math.min(1, t / 0.006)
    const rel = t > D * 0.6 ? Math.exp(-(t - D * 0.6) / (D * 0.18)) : 1
    d[i] = lp.run(x) * att * rel
  }
  fadeEdges(d, sr, 1, 8)
  normalize(d, 0.85)
  return toBuffer(ctx, d)
}
