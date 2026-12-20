// Spell runes: the six glyphs of the statue-awakening station ("spell"), the seeded incantation, and the glyph matcher.
// Pure + deterministic. Server copy of frontend/components/games/lib/runes.ts — keep byte-for-byte compatible
// (the browser scores a stroke with the same matcher the server replays; the server never trusts the browser's verdict).
import { makeRng } from './rng'

export const RUNE_COUNT = 6
export type Pt = [number, number]

const circle = (n: number): Pt[] => Array.from({ length: n + 1 }, (_, i) => { const a = -Math.PI / 2 + (i / n) * Math.PI * 2; return [0.5 + 0.5 * Math.cos(a), 0.5 + 0.5 * Math.sin(a)] as Pt })
const wave = (n: number): Pt[] => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [t, 0.5 - 0.5 * Math.sin(t * Math.PI * 4)] as Pt })
const spiral = (n: number): Pt[] => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, a = t * Math.PI * 3.2, r = 0.08 + 0.42 * t; return [0.5 + r * Math.cos(a), 0.5 + r * Math.sin(a)] as Pt })

/** name, closed (may start anywhere / either way round), polyline in a 0..1 box (y grows downwards) */
export const RUNES: { name: string; closed: boolean; pts: Pt[] }[] = [
  { name: 'ring', closed: true, pts: circle(20) },
  { name: 'bolt', closed: false, pts: [[0.62, 0], [0.22, 0.56], [0.74, 0.46], [0.34, 1]] },
  { name: 'peak', closed: false, pts: [[0, 1], [0.5, 0], [1, 1]] },
  { name: 'wave', closed: false, pts: wave(24) },
  { name: 'check', closed: false, pts: [[0, 0.55], [0.34, 1], [1, 0]] },
  { name: 'spiral', closed: false, pts: spiral(30) },
]

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])
export function pathLen(p: Pt[]) { let s = 0; for (let i = 1; i < p.length; i++) s += dist(p[i - 1]!, p[i]!); return s }
function resample(p: Pt[], n: number): Pt[] {
  const total = pathLen(p)
  if (total <= 0) return []
  const step = total / (n - 1)
  const out: Pt[] = [p[0]!]
  let acc = 0, prev = p[0]!
  for (let i = 1; i < p.length; i++) {
    let cur = p[i]!, d = dist(prev, cur)
    while (acc + d >= step && out.length < n) {
      const t = (step - acc) / d
      const q: Pt = [prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])]
      out.push(q); prev = q; d = dist(prev, cur); acc = 0
    }
    acc += d; prev = cur
  }
  while (out.length < n) out.push(p[p.length - 1]!)
  return out
}
function unitBox(p: Pt[]): Pt[] | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y) }
  const w = x1 - x0, h = y1 - y0
  if (!(w > 1e-9 && h > 1e-9)) return null
  return p.map(([x, y]) => [(x - x0) / w, (y - y0) / h] as Pt)
}
const N = 32
const mean = (a: Pt[], b: Pt[]) => { let s = 0; for (let i = 0; i < N; i++) s += dist(a[i]!, b[i]!); return s / N }
const TEMPLATES = RUNES.map((r) => resample(unitBox(r.pts)!, N))

/** Mean distance (0 = perfect, ~0.5 = unrelated) between a stroke and rune `n`; Infinity when the stroke is unusable. */
export function glyphDistance(stroke: Pt[], n: number): number {
  const r = RUNES[n], tpl = TEMPLATES[n]
  if (!r || !tpl || stroke.length < 4 || pathLen(stroke) < 0.2 * 100) return Infinity // a dot or a tick is not a rune (coords 0..100)
  const box = unitBox(stroke)
  if (!box) return Infinity
  const s = resample(box, N)
  if (s.length < N) return Infinity
  if (!r.closed) return mean(s, tpl)
  let best = Infinity
  for (const dir of [1, -1]) for (let k = 0; k < N - 1; k++) {
    const cand: Pt[] = Array.from({ length: N }, (_, i) => { const j = ((dir === 1 ? i + k : k - i) % (N - 1) + (N - 1)) % (N - 1); return s[j]! })
    best = Math.min(best, mean(cand, tpl))
  }
  return best
}
export const GLYPH_TOLERANCE = 0.23
/** Does this stroke read as rune `n` — close enough to it AND closer to it than to any other rune? */
export function glyphMatches(stroke: Pt[], n: number): boolean {
  const d = glyphDistance(stroke, n)
  if (!(d <= GLYPH_TOLERANCE)) return false
  for (let m = 0; m < RUNE_COUNT; m++) if (m !== n && glyphDistance(stroke, m) <= d) return false
  return true
}
/** Untrusted payload → a clean stroke (≤ 64 integer points in 0..100), or null. */
export function cleanStroke(g: unknown): Pt[] | null {
  if (!Array.isArray(g) || g.length < 4 || g.length > 64) return null
  const out: Pt[] = []
  for (const p of g) {
    if (!Array.isArray(p) || p.length !== 2 || !Number.isInteger(p[0]) || !Number.isInteger(p[1]) || p[0] < 0 || p[0] > 100 || p[1] < 0 || p[1] > 100) return null
    out.push([p[0] as number, p[1] as number])
  }
  return out
}

/** The incantation: `length` distinct runes, seeded from the station id, the attempt and the room's own salt (when the station was first opened). */
export function spellFor(id: string, attempt: number, salt: number, length: number): number[] {
  const rng = makeRng(`${id}:spell:${attempt}:${salt}`)
  return rng.shuffle(Array.from({ length: RUNE_COUNT }, (_, i) => i)).slice(0, Math.max(1, Math.min(RUNE_COUNT, length)))
}
