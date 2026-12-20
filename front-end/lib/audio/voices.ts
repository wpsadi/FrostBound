// NPC babble voices (Animal-Crossing style). Each species gets a pre-rendered bank of vowel syllables;
// each NPC gets a stable pitch / tempo / vowel colour derived from its name hash, so "Mira" always sounds
// like Mira. Text, when given, drives the rhythm: words → syllables, punctuation → pauses, "?" → rising.
import { VOWEL_COUNT, hashStr, mulberry, type VoiceProfile } from './dsp'

export type Species =
  | 'cat'
  | 'dog'
  | 'fox'
  | 'bird'
  | 'owl'
  | 'penguin'
  | 'deer'
  | 'rodent'
  | 'rabbit'
  | 'bear'
  | 'seal'
  | 'hoofed'
  | 'marten'
export type VoiceKind = Species | 'human'
export type VoiceMood = 'neutral' | 'happy' | 'sad' | 'excited' | 'curious' | 'spooky'

const base: VoiceProfile = {
  f0: 200,
  src: 'saw',
  formants: true,
  bright: 1,
  breath: 0.12,
  shape: 'flat',
  glide: 0,
  vibRate: 0,
  vibDepth: 0,
  growl: 0,
  growlHz: 30,
  dur: 0.085,
  gap: 0.028,
  range: [0.72, 1.5],
  jitter: 2.2,
  vol: 0.5,
}
const P = (o: Partial<VoiceProfile>): VoiceProfile => ({ ...base, ...o })

export const PROFILES: Record<VoiceKind, VoiceProfile> = {
  human: P({}),
  cat: P({ f0: 420, bright: 1.3, shape: 'meow', glide: 4, dur: 0.11, gap: 0.03, breath: 0.15, range: [0.85, 1.3], vol: 0.45 }),
  dog: P({ f0: 250, bright: 1.05, shape: 'down', glide: 4, dur: 0.07, gap: 0.035, growl: 0.3, growlHz: 34, breath: 0.25, vol: 0.5 }),
  fox: P({ f0: 520, bright: 1.25, shape: 'chirp', glide: 5, dur: 0.06, gap: 0.03, breath: 0.25, range: [0.85, 1.25], vol: 0.42 }),
  bird: P({ f0: 1700, src: 'sine', formants: false, shape: 'chirp', glide: 8, dur: 0.05, gap: 0.022, breath: 0.05, jitter: 4, range: [0.8, 1.35], vol: 0.32 }),
  owl: P({ f0: 340, src: 'sine', formants: false, shape: 'down', glide: 2, dur: 0.15, gap: 0.07, breath: 0.35, vibRate: 6, vibDepth: 0.25, jitter: 1, range: [0.85, 1.15], vol: 0.55 }),
  penguin: P({ f0: 300, src: 'square', bright: 1.1, shape: 'arch', glide: 3, dur: 0.085, gap: 0.03, growl: 0.18, growlHz: 45, range: [0.85, 1.25], vol: 0.38 }),
  deer: P({ f0: 470, src: 'tri', bright: 1.2, shape: 'down', glide: 3, dur: 0.11, gap: 0.04, breath: 0.4, jitter: 1.5, range: [0.85, 1.2], vol: 0.45 }),
  rodent: P({ f0: 950, src: 'square', bright: 1.6, shape: 'up', glide: 3, dur: 0.045, gap: 0.015, jitter: 3, range: [0.85, 1.25], vol: 0.3 }),
  rabbit: P({ f0: 720, src: 'sine', formants: false, shape: 'up', glide: 3, dur: 0.055, gap: 0.025, breath: 0.35, range: [0.85, 1.25], vol: 0.4 }),
  bear: P({ f0: 105, bright: 0.85, shape: 'arch', glide: 2, dur: 0.12, gap: 0.04, growl: 0.45, growlHz: 26, breath: 0.2, range: [0.8, 1.25], jitter: 1.5, vol: 0.6 }),
  seal: P({ f0: 240, bright: 1.05, shape: 'arch', glide: 5, dur: 0.09, gap: 0.04, growl: 0.22, growlHz: 38, breath: 0.2, range: [0.85, 1.25], vol: 0.48 }),
  hoofed: P({ f0: 300, bright: 1.1, shape: 'down', glide: 2, dur: 0.12, gap: 0.035, vibRate: 9, vibDepth: 1.1, breath: 0.2, range: [0.85, 1.25], vol: 0.45 }),
  marten: P({ f0: 650, src: 'square', bright: 1.4, shape: 'up', glide: 2, dur: 0.035, gap: 0.012, growl: 0.35, growlHz: 60, jitter: 3, range: [0.85, 1.25], vol: 0.32 }),
}

export function profileFor(species?: string | null): { kind: VoiceKind; p: VoiceProfile } {
  const k = (species && species in PROFILES ? species : 'human') as VoiceKind
  return { kind: k, p: PROFILES[k] }
}

/** Stable per-name voice personality. */
export function personality(seedName: string, p: VoiceProfile) {
  const h = hashStr(seedName || '?')
  const [lo, hi] = p.range
  return {
    hash: h,
    pitch: lo + ((h % 1000) / 1000) * (hi - lo),
    tempo: 0.88 + (((h >>> 10) % 100) / 100) * 0.3,
    vowelBias: (h >>> 17) % VOWEL_COUNT,
  }
}

export interface Syl {
  vowel: number
  semis: number
  /** seconds of silence after this syllable (before tempo scaling) */
  gap: number
  vol: number
}

const VOWEL_OF: Record<string, number> = { a: 0, e: 1, i: 2, y: 2, o: 3, u: 4 }
const MAX_SYL = 26

const MOOD: Record<VoiceMood, { semis: number; tempo: number; vol: number }> = {
  neutral: { semis: 0, tempo: 1, vol: 1 },
  happy: { semis: 2, tempo: 1.08, vol: 1 },
  sad: { semis: -3, tempo: 0.8, vol: 0.8 },
  excited: { semis: 4, tempo: 1.22, vol: 1.15 },
  curious: { semis: 1, tempo: 1, vol: 1 },
  spooky: { semis: -5, tempo: 0.74, vol: 0.9 },
}
export const moodOf = (m?: VoiceMood) => MOOD[m ?? 'neutral'] ?? MOOD.neutral

/** Turn text (or a syllable count) into a prosody plan. Deterministic per (name, text). */
export function plan(seedHash: number, vowelBias: number, p: VoiceProfile, text?: string, count?: number, mood?: VoiceMood): Syl[] {
  const r = mulberry(seedHash ^ hashStr(text ?? String(count ?? '')))
  const out: Syl[] = []
  const push = (vowel: number, gapMul: number) => {
    out.push({ vowel, semis: (r() * 2 - 1) * p.jitter, gap: p.gap * gapMul, vol: 0.8 + r() * 0.2 })
  }
  let question = mood === 'curious'
  let exclaim = false
  if (text && text.trim()) {
    const t = text.trim().toLowerCase()
    question = question || /\?\s*["')\]]*$/.test(t)
    exclaim = /!\s*["')\]]*$/.test(t)
    const words = t.split(/\s+/)
    for (const w of words) {
      if (out.length >= MAX_SYL) break
      const letters = w.replace(/[^a-z\u00c0-\u024f0-9]/g, '')
      if (!letters) continue
      const vs = Array.from(letters).map((c) => VOWEL_OF[c]).filter((v) => v !== undefined) as number[]
      const n = Math.max(1, Math.min(4, Math.round(letters.length / 2.6)))
      for (let k = 0; k < n && out.length < MAX_SYL; k++) {
        const v = vs.length ? vs[k % vs.length] : (vowelBias + k) % VOWEL_COUNT
        push(v, 1)
      }
      const last = out[out.length - 1]
      if (!last) continue
      last.gap = p.gap * (/[.!?…]$/.test(w) ? 6 : /[,;:—-]$/.test(w) ? 3.5 : 1.8)
    }
  }
  if (!out.length) {
    const n = Math.max(1, Math.min(MAX_SYL, count ?? 3 + (seedHash % 4)))
    for (let k = 0; k < n; k++) push((vowelBias + Math.floor(r() * 3)) % VOWEL_COUNT, k % 3 === 2 ? 2 : 1)
  }
  // declination: speech drifts down; questions lift at the end, exclamations get a pop on the first syllable
  const N = out.length
  out.forEach((s, i) => {
    s.semis -= (i / Math.max(1, N - 1)) * 1.5
    if (question && i >= N - 2) s.semis += i === N - 1 ? 5 : 2.5
    if (exclaim && i === 0) {
      s.semis += 3
      s.vol = 1
    }
  })
  if (exclaim) out.forEach((s) => (s.semis += 1.5))
  return out
}
