/**
 * Frostbound 2D — the village the friends decorate together.
 *
 *  - Spots: a deterministic list built from the layout + the baked houses: every house has a `door`
 *    (wreaths) and an `eave` (garlands / star lights); `g:<i>` ground spots ring the tree, the plaza rim
 *    and the cottage yards (lanterns / candles / snowmen). Same list on every client, so a spot key
 *    means the same place for everyone (the server only checks the key's shape, bounds and uniqueness).
 *  - Placed decorations are baked once (shared texture per kind, or one bake per house for the eave
 *    strings and per snowman, whose scarf is knitted in the placer's colours) → static sprites. Only
 *    their few additive glows twinkle, and those are culled with the rest of the map.
 *  - A live placement pops in with a snow puff, a sparkle ring and the placer's name floating up;
 *    reduced motion keeps the puff + name but drops the bounce and the rise.
 *  - The plaza tree gains one ornament per solved station, in the solver's colours. A group that came from
 *    a finished tale starts with that tree's ornaments ("last year's baubles": smaller, with a gold glow).
 *  - Placement mode: soft rings mark the free spots for the chosen kind, a ghost previews the nearest.
 */
import { textRes } from './textres'
import { Container, Graphics, Sprite, Text } from 'pixi.js'
import { COLLIDERS, PLAZA, PLAZA_RADIUS, distToPath, mulberry32, type Collider } from '@/components/three/world/layout'
import { DECOR_INFO, DECOR_SPOT, type DecorKind, type DecorSpotKind } from '@/lib/game/schema'
import type { PlacedDecor } from '@/lib/game/protocol'
import type { Baked, Baker, Pt, SoftTex } from './art'
import { sprite } from './art'
import type { Particles } from './fx'
import { font, type HouseAnchor, type Layers, type WorldMap } from './map'
import { S, hex, mix, shade, type Pal } from './palette'
import type { View } from './life'

type Room = {
  decor?: { placed: PlacedDecor[] }
  activities: Record<string, { status: string; submitter?: string; by: string[]; at?: number }>
  members: { username: string; avatar: { body: string; accent: string } }[]
  way: { days: { activities: { id: string; title: string }[] }[] }
  /** "last year's baubles": the previous tale's tree ornaments, carried over by "Another tale, same friends?" */
  keepsake?: { title: string; ornaments: { by: string; title: string; body: string; accent: string }[] } | null
}

export type DecorSpot = {
  key: string; kind: DecorSpotKind
  /** world units: where it stands (ground) / the house base it belongs to */
  x: number; z: number
  /** where you stand to hang it */
  ax: number; az: number
  house?: number
}

type Glow = { s: Sprite; base: number; amp: number; speed: number; phase: number }
type Item = { d: PlacedDecor; parts: Container[]; glows: Glow[]; born: number; animate: boolean; fx: { x: number; y: number } }
type Orn = { id: string; g: Graphics; glow: Sprite; lx: number; ly: number; born: number; animate: boolean; color: number }
type Floater = { c: Container; x: number; y: number; age: number; life: number; rise: number }
type Hover = { x: number; y: number; r: number; text: string }

const px = (u: number) => u * S
const ol = (p: Pal, w = 2, alpha = 0.9) => ({ width: w, color: p.outline, alpha, join: 'round' as const, cap: 'round' as const })
const bez = (a: Pt, c: Pt, b: Pt, t: number): Pt => [
  (1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0],
  (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1],
]
const ease = (k: number) => 1 - Math.pow(1 - k, 3)
/** 0 → 1 with a springy overshoot */
const spring = (k: number) => (k >= 1 ? 1 : 1 - Math.cos(k * Math.PI * 2.5) * Math.exp(-k * 5.5))
function hashStr(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

// ================================================================== art
function wreathArt(p: Pal): Graphics {
  const g = new Graphics()
  const rnd = mulberry32(31)
  const R = 12
  g.circle(0, 0, R + 4).fill({ color: p.pineDark })
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2
    const r = R + (rnd() - 0.5) * 2
    g.circle(Math.cos(a) * r, Math.sin(a) * r, 5 + rnd() * 1.5).fill(i % 2 ? p.pine : p.pineLight).stroke(ol(p, 1, 0.5))
  }
  g.circle(0, 0, R - 5).cut()
  g.circle(0, 0, R - 5).stroke(ol(p, 1.5, 0.6))
  // snow dusting on top
  for (let i = 0; i < 5; i++) { const a = -Math.PI * (0.2 + i * 0.15); g.ellipse(Math.cos(a) * (R + 1), Math.sin(a) * (R + 1) - 2, 4, 2).fill(p.snow) }
  // berries + pine cones
  for (const a of [0.5, 2.3, 3.6, 5.3]) {
    const x = Math.cos(a) * R, y = Math.sin(a) * R
    for (const [dx, dy] of [[0, 0], [3, 1.5], [-1, 3]]) g.circle(x + dx!, y + dy!, 2).fill(p.red).stroke(ol(p, 0.8, 0.6))
  }
  g.ellipse(Math.cos(4.2) * R, Math.sin(4.2) * R, 3, 4.5).fill(p.wood).stroke(ol(p, 0.8))
  // the bow
  const bow = p.theme === 'dark' ? p.accent : p.red
  g.poly([0, R + 1, -11, R - 6, -10, R + 7], true).fill(bow).stroke(ol(p, 1.2))
  g.poly([0, R + 1, 11, R - 6, 10, R + 7], true).fill(bow).stroke(ol(p, 1.2))
  g.poly([-2, R + 2, -7, R + 15, -3, R + 13, 0, R + 4], true).fill(shade(bow, 0.85)).stroke(ol(p, 1))
  g.poly([2, R + 2, 7, R + 16, 3, R + 13, 0, R + 4], true).fill(shade(bow, 0.85)).stroke(ol(p, 1))
  g.circle(0, R + 1, 3).fill(shade(bow, 0.75)).stroke(ol(p, 1))
  g.circle(0, R + 5.5, 2.4).fill(p.gold).stroke(ol(p, 0.8)) // a tiny bell
  return g
}

const LANTERN_LIGHT: Pt = [15, -44]
const CANDLES: [number, number, number][] = [[-9, 20, 7], [2, 29, 8], [11, 15, 6]]
const CANDLE_LIGHTS: Pt[] = CANDLES.map(([x, h]) => [x, -10 - h])

function lanternArt(p: Pal): Graphics {
  const g = new Graphics()
  const dark = p.theme === 'dark'
  g.ellipse(5, 0, 15, 5).fill({ color: p.shadow, alpha: 0.25 })
  g.ellipse(0, -2, 9, 4).fill(p.snow)
  g.roundRect(-3, -64, 6, 62, 2).fill(p.woodDark).stroke(ol(p, 1.4))
  g.roundRect(-3, -66, 22, 5, 2).fill(p.wood).stroke(ol(p, 1.2))
  g.ellipse(6, -67, 12, 3).fill(p.snow)
  g.moveTo(15, -61).lineTo(15, -54).stroke({ width: 1.4, color: p.iron })
  // the paper / glass lantern
  const shell = dark ? mix(p.glow, 0xffffff, 0.25) : p.windowLit
  const frame = dark ? p.iron : p.red
  g.roundRect(7, -54, 16, 21, 6).fill(shell).stroke(ol(p, 1.5))
  for (const x of [11, 15, 19]) g.moveTo(x, -53).lineTo(x, -34).stroke({ width: 1, color: shade(shell, 0.78), alpha: 0.9 })
  g.roundRect(6, -56, 18, 4, 1.5).fill(frame).stroke(ol(p, 1))
  g.roundRect(6, -35, 18, 4, 1.5).fill(frame).stroke(ol(p, 1))
  g.moveTo(15, -31).lineTo(15, -26).stroke({ width: 1.4, color: frame })
  g.circle(15, -25, 1.8).fill(p.gold)
  // a sprig of holly on the post
  g.ellipse(-5, -40, 5, 2.4).fill(p.green).stroke(ol(p, 0.8))
  g.ellipse(4, -42, 5, 2.4).fill(p.green).stroke(ol(p, 0.8))
  g.circle(0, -40, 2).fill(p.red)
  return g
}

function candlesArt(p: Pal): Graphics {
  const g = new Graphics()
  const dark = p.theme === 'dark'
  g.ellipse(3, 1, 22, 6).fill({ color: p.shadow, alpha: 0.2 })
  g.ellipse(0, -1, 20, 7).fill(p.snow).stroke(ol(p, 1, 0.4))
  const wax = dark ? mix(p.cream, p.glow, 0.15) : p.cream
  for (const [x, h, w] of CANDLES) {
    g.roundRect(x - w / 2, -2 - h, w, h, 2).fill(wax).stroke(ol(p, 1.2))
    g.moveTo(x - w / 2 + 1.5, -h).quadraticCurveTo(x - w / 2 + 2, -h + 6, x - w / 2 + 1.5, -h + 8).stroke({ width: 1.6, color: shade(wax, 0.9) })
    g.moveTo(x, -2 - h).lineTo(x, -5 - h).stroke({ width: 1, color: p.iron })
    const fy = -10 - h
    g.moveTo(x, fy - 5).quadraticCurveTo(x + 3.5, fy + 1, x, fy + 4).quadraticCurveTo(x - 3.5, fy + 1, x, fy - 5).fill(dark ? p.glow : p.fireHot)
    g.circle(x, fy + 1.5, 1.4).fill({ color: 0xffffff, alpha: 0.85 })
  }
  // holly sprig at the foot
  g.ellipse(-16, -3, 5, 2.4).fill(p.green); g.ellipse(-12, -6, 5, 2.4).fill(p.green); g.circle(-14, -4, 1.8).fill(p.red)
  return g
}

function snowmanArt(p: Pal, scarf: number, trim: number, seed: number): { g: Graphics; eyes: Pt[] } {
  const g = new Graphics()
  const dark = p.theme === 'dark'
  const rnd = mulberry32(seed)
  const lean = (rnd() - 0.5) * 3
  g.ellipse(5, 1, 24, 7).fill({ color: p.shadow, alpha: 0.22 })
  g.circle(0, -17, 18).fill(p.snow).stroke(ol(p))
  g.circle(lean * 0.5, -44, 13.5).fill(p.snow).stroke(ol(p))
  g.circle(lean, -64, 10.5).fill(p.snow).stroke(ol(p))
  g.ellipse(-6, -20, 7, 4).fill({ color: p.snowShade, alpha: 0.6 })
  for (const y of [-47, -40]) g.circle(lean * 0.5, y, 1.9).fill(p.iron)
  const hx = lean
  const eyes: Pt[] = [[hx - 3.6, -66], [hx + 3.6, -66]]
  for (const [x, y] of eyes) g.circle(x, y, 1.7).fill(dark ? p.glow : p.iron)
  g.poly([hx, -63, hx + 11, -61, hx, -59.5], true).fill(0xf08a2e).stroke(ol(p, 0.8))
  // the smile: a cosy curve, or a wonky delicious-spooky grin under the moon
  if (dark) g.moveTo(hx - 5, -57).lineTo(hx - 2, -55.5).lineTo(hx + 1, -57).lineTo(hx + 4, -55).stroke({ width: 1.3, color: p.iron })
  else for (let k = -2; k <= 2; k++) g.circle(hx + k * 2.1, -57 + Math.abs(k) * -0.7 + 1.4, 0.9).fill(p.iron)
  // the scarf, knitted in the placer's colours
  g.roundRect(hx - 12, -56, 24, 6, 3).fill(scarf).stroke(ol(p, 1.2))
  for (let x = -9; x < 11; x += 5) g.rect(hx + x, -56, 2, 6).fill({ color: trim, alpha: 0.8 })
  g.roundRect(hx + 4, -53, 6, 15, 2).fill(scarf).stroke(ol(p, 1))
  g.rect(hx + 4, -42, 6, 2).fill(trim)
  // twig arms
  g.moveTo(-12, -46).lineTo(-27, -56).moveTo(-22, -53).lineTo(-25, -60).moveTo(12, -46).lineTo(26, -52).lineTo(30, -59).stroke({ width: 2, color: p.woodDark, cap: 'round' })
  // a hat: top hat, bobble beanie or a crown of holly
  const hat = seed % 3
  if (hat === 0) { g.rect(hx - 8, -88, 16, 16).fill(p.iron).stroke(ol(p, 1.2)); g.rect(hx - 12, -74, 24, 4).fill(p.iron); g.rect(hx - 8, -78, 16, 3).fill(scarf) }
  else if (hat === 1) { g.ellipse(hx, -73, 11, 6).fill(scarf).stroke(ol(p, 1.2)); g.rect(hx - 10, -72, 20, 3).fill(trim); g.circle(hx, -80, 4).fill(p.cream).stroke(ol(p, 0.8)) }
  else { for (let k = -2; k <= 2; k++) g.ellipse(hx + k * 4.5, -73 - (2 - Math.abs(k)), 4, 2.2).fill(p.green).stroke(ol(p, 0.6)); g.circle(hx - 2, -75, 1.8).fill(p.red); g.circle(hx + 2.5, -75.5, 1.8).fill(p.red) }
  return { g, eyes }
}

/** Swag points along a house's eave (local px): pairs of [from, ctrl, to]. */
function swags(eave: Pt[], sag: number): [Pt, Pt, Pt][] {
  const out: [Pt, Pt, Pt][] = []
  for (let i = 0; i + 2 < eave.length; i += 2) {
    const a = eave[i]!, b = eave[i + 2]!
    out.push([a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + sag], b])
  }
  return out
}

function garlandArt(p: Pal, eave: Pt[], seed: number): Graphics {
  const g = new Graphics()
  const rnd = mulberry32(seed)
  const bow = p.theme === 'dark' ? p.accent : p.red
  for (const [a, c, b] of swags(eave, 9)) {
    g.moveTo(a[0], a[1]).quadraticCurveTo(c[0], c[1], b[0], b[1]).stroke({ width: 6, color: p.pineDark, cap: 'round' })
    for (let k = 0; k <= 10; k++) {
      const [x, y] = bez(a, c, b, k / 10)
      g.circle(x + (rnd() - 0.5) * 2, y + (rnd() - 0.5) * 2, 3 + rnd() * 1.2).fill(k % 2 ? p.pine : p.pineLight)
      if (rnd() < 0.3) g.circle(x + 1, y + 2.5, 1.5).fill(p.red)
    }
  }
  for (let i = 0; i < eave.length; i += 2) {
    const [x, y] = eave[i]!
    g.poly([x, y, x - 7, y - 4, x - 7, y + 4], true).fill(bow).stroke(ol(p, 1))
    g.poly([x, y, x + 7, y - 4, x + 7, y + 4], true).fill(bow).stroke(ol(p, 1))
    g.poly([x - 1, y + 1, x - 4, y + 10, x - 1, y + 8], true).fill(shade(bow, 0.85))
    g.poly([x + 1, y + 1, x + 4, y + 10, x + 1, y + 8], true).fill(shade(bow, 0.85))
    g.circle(x, y, 2).fill(shade(bow, 0.75))
  }
  return g
}

function starPoints(eave: Pt[], cols: number[]): { at: Pt; hang: Pt; c: number }[] {
  const out: { at: Pt; hang: Pt; c: number }[] = []
  for (const [a, c, b] of swags(eave, 6)) for (const t of [0.25, 0.5, 0.75]) {
    const [x, y] = bez(a, c, b, t)
    out.push({ at: [x, y + 7], hang: [x, y], c: cols[out.length % cols.length]! })
  }
  return out
}
function starlightsArt(p: Pal, eave: Pt[], cols: number[]): Graphics {
  const g = new Graphics()
  for (const [a, c, b] of swags(eave, 6)) g.moveTo(a[0], a[1]).quadraticCurveTo(c[0], c[1], b[0], b[1]).stroke({ width: 1.3, color: p.outline, alpha: 0.75 })
  for (const st of starPoints(eave, cols)) {
    g.moveTo(st.hang[0], st.hang[1]).lineTo(st.hang[0], st.hang[1] + 3).stroke({ width: 1, color: p.outline, alpha: 0.6 })
    g.star(st.at[0], st.at[1], 5, 5, 2.2).fill(st.c).stroke(ol(p, 0.8, 0.7))
  }
  return g
}

function ornamentArt(p: Pal, color: number, trim: number): Graphics {
  const g = new Graphics()
  g.moveTo(0, -12).lineTo(0, -8).stroke({ width: 1, color: p.gold })
  g.roundRect(-2.6, -9.5, 5.2, 3.2, 1).fill(p.gold).stroke(ol(p, 0.8))
  g.circle(0, 0, 7.5).fill(color).stroke(ol(p, 1.4))
  g.moveTo(-7, 1).quadraticCurveTo(0, 4, 7, 1).stroke({ width: 1.6, color: trim, alpha: 0.9 })
  g.circle(-2.6, -2.8, 2.2).fill({ color: 0xffffff, alpha: 0.75 })
  return g
}

// ================================================================== decor layer
export type DecorCtx = { L: Layers; bk: Baker; soft: SoftTex; p: Pal; map: WorldMap; extra: Collider[]; puffs: Particles | null; sparks: Particles | null }

export class Decor {
  readonly spots: DecorSpot[] = []
  private byKey = new Map<string, DecorSpot>()
  private items = new Map<number, Item>()
  private orns = new Map<string, Orn>()
  private glows: Glow[] = []
  private floaters: Floater[] = []
  private hovers = new Map<string, Hover>()
  private tex = new Map<string, Baked>()
  private lastDecor: unknown = null
  private lastActs: unknown = null
  private lastMembers: unknown = null
  private first = true
  private rings = new Graphics()
  private ghost = new Container()
  private ghostKey = ''
  private ghostKind: DecorKind | null = null
  private tip: { c: Container; bg: Graphics; t: Text; key: string } | null = null
  private ornSpots: Pt[] = []
  private time = 0
  /** finale (finale.ts): 0..1, the tree's ornaments blaze and twinkle in their solver's colour */
  festive = 0
  /** finale: when the ornament chase (a ripple of flares climbing the tree) started; < 0 = none */
  private chaseAt = -1

  constructor(private readonly ctx: DecorCtx) {
    this.buildSpots()
    ctx.L.over.addChild(this.rings)
    this.ghost.visible = false
    this.ghost.alpha = 0.6
    ctx.L.actors.addChild(this.ghost)
  }

  /** The spot under a key ('' when this client's layout doesn't know it). */
  spot(key: string) { return this.byKey.get(key) ?? null }

  // ---------------------------------------------------------------- spots
  private buildSpots() {
    const { map, extra } = this.ctx
    map.houses.forEach((h, i) => {
      const hx = h.x / S, hz = h.y / S
      const door: DecorSpot = { key: `door:${i}`, kind: 'door', x: (h.x + h.door[0]) / S, z: hz + 0.05, ax: (h.x + h.door[0]) / S, az: hz + 1.4, house: i }
      const eave: DecorSpot = { key: `eave:${i}`, kind: 'eave', x: hx, z: hz + 0.04, ax: hx + (h.door[0] > 0 ? -1.2 : 1.2), az: hz + 1.6, house: i }
      this.add(door); this.add(eave)
    })
    // ground: ring the tree, the plaza rim, then the cottage yards — in a fixed order (keys are indices)
    const cand: [number, number][] = []
    for (let k = 0; k < 10; k++) { const a = ((k * 36 + 18) * Math.PI) / 180; cand.push([Math.sin(a) * 6.4, Math.cos(a) * 6.4]) }
    for (let k = 0; k < 24; k++) { const a = ((k * 15 + 7.5) * Math.PI) / 180; cand.push([Math.sin(a) * 11.4, Math.cos(a) * 11.4]) }
    for (const h of map.houses) {
      const hx = h.x / S, hz = h.y / S, half = h.w / S / 2
      cand.push([hx - half - 1.1, hz + 0.6], [hx + half + 1.1, hz + 0.6])
    }
    const taken: [number, number][] = []
    const bon = PLAZA.voteCircle
    cand.forEach(([x, z], i) => {
      const r = Math.hypot(x, z)
      if (r > 55) return
      if (Math.hypot(x - bon[0], z - bon[2]) < 5) return
      if (r > PLAZA_RADIUS && distToPath(x, z) < 1.7) return
      for (const c of COLLIDERS) if (Math.hypot(x - c.x, z - c.z) < c.r + 0.85) return
      for (const c of extra) if (Math.hypot(x - c.x, z - c.z) < c.r + 0.85) return
      for (const [tx, tz] of taken) if (Math.hypot(x - tx, z - tz) < 1.6) return
      taken.push([x, z])
      this.add({ key: `g:${i}`, kind: 'ground', x, z, ax: x, az: z + 1 })
    })
  }
  private add(s: DecorSpot) { this.spots.push(s); this.byKey.set(s.key, s) }

  private taken(room: Room | null): Set<string> {
    const out = new Set<string>()
    for (const d of room?.decor?.placed ?? []) out.add(d.spot)
    return out
  }

  /** Nearest free spot for `kind` within maxD world units of (x, z). */
  pick(room: Room | null, kind: DecorKind, x: number, z: number, maxD: number): DecorSpot | null {
    const want = DECOR_SPOT[kind]
    const used = this.taken(room)
    let best: DecorSpot | null = null, bd = maxD
    for (const s of this.spots) {
      if (s.kind !== want || used.has(s.key)) continue
      // doors / eaves are picked by where they show (up on the house front)
      const [sx, sz] = this.showAt(s)
      const d = Math.min(Math.hypot(sx - x, sz - z), Math.hypot(s.x - x, s.z - z))
      if (d < bd) { bd = d; best = s }
    }
    return best
  }
  /** Where the spot's decoration visibly sits (world units, screen-up shifted for doors / eaves). */
  private showAt(s: DecorSpot): [number, number] {
    const h = s.house !== undefined ? this.ctx.map.houses[s.house] : undefined
    if (!h) return [s.x, s.z]
    if (s.kind === 'door') return [(h.x + h.door[0]) / S, (h.y + h.door[1]) / S]
    const e = h.eave[Math.floor(h.eave.length / 2)] ?? [0, -px(2)]
    return [(h.x + e[0]) / S, (h.y + e[1]) / S]
  }

  // ---------------------------------------------------------------- textures
  private baked(key: string, make: () => Graphics): Baked {
    let b = this.tex.get(key)
    if (!b) { b = this.ctx.bk.bake(make(), 2, true); this.tex.set(key, b) }
    return b
  }

  // ---------------------------------------------------------------- sync with the room
  sync(room: Room, fx: { d: PlacedDecor; at: number } | null) {
    const placed = room.decor?.placed
    if (placed !== this.lastDecor) {
      this.lastDecor = placed
      const seen = new Set<number>()
      for (const d of placed ?? []) {
        seen.add(d.id)
        if (this.items.has(d.id)) continue
        const live = !this.first && !!fx && fx.d.id === d.id && Date.now() - fx.at < 5000
        this.addItem(room, d, live)
      }
      const gone = [...this.items.values()].filter((it) => !seen.has(it.d.id))
      if (gone.length) {
        // (the server never takes decorations down today; this keeps a reset room honest)
        const dead = new Set<Container>(gone.flatMap((it) => it.parts))
        const m = this.ctx.map
        m.cull = m.cull.filter((c) => !dead.has(c.o))
        m.tinted = m.tinted.filter((o) => !dead.has(o))
        m.occluders = m.occluders.filter((o) => !dead.has(o.o))
        for (const it of gone) { for (const o of it.parts) o.destroy({ children: true }); this.items.delete(it.d.id); this.hovers.delete(`d${it.d.id}`) }
      }
      this.glows = [...this.items.values()].flatMap((it) => it.glows)
    }
    if (room.activities !== this.lastActs || room.members !== this.lastMembers) {
      this.lastActs = room.activities
      this.lastMembers = room.members
      this.syncOrnaments(room)
    }
    this.first = false
  }

  private colorsOf(room: Room, u: string): [number, number] {
    const m = room.members.find((x) => x.username === u)
    if (m) return [hex(m.avatar.body), hex(m.avatar.accent)]
    const h = hashStr(u)
    const pal = [0xd23c3c, 0x3f6e8c, 0x6b8f5e, 0xc99a4b, 0x8a5a8c]
    return [pal[h % pal.length]!, 0xf2c14e]
  }

  private addItem(room: Room, d: PlacedDecor, live: boolean) {
    const { L, p, soft, map } = this.ctx
    const s = this.byKey.get(d.spot)
    const h = s?.house !== undefined ? map.houses[s.house] : undefined
    const parts: Container[] = []
    const glows: Glow[] = []
    const rnd = mulberry32(d.id * 7919)
    const light = (x: number, y: number, color: number, scale: number, alpha: number, amp: number, speed: number, sy = 1) => {
      const g = new Sprite(soft.glow)
      g.anchor.set(0.5)
      g.position.set(x, y)
      g.scale.set(scale, scale * sy)
      g.tint = color
      g.blendMode = 'add'
      g.alpha = live ? 0 : alpha
      L.lights.addChild(g)
      map.cull.push({ o: g, x, y, r: 64 * scale })
      parts.push(g)
      glows.push({ s: g, base: alpha, amp, speed, phase: rnd() * 10 })
    }
    const actor = (o: Container, x: number, y: number, z: number, r: number, occl?: HouseAnchor) => {
      o.position.set(x, y)
      o.zIndex = z
      L.actors.addChild(o)
      map.tinted.push(o)
      map.cull.push({ o, x, y: y - r * 0.6, r })
      if (occl) map.occluders.push({ ...occl.occl, o })
      parts.push(o)
    }
    let fx = { x: d.x * S, y: d.z * S - 30 }
    const warm = p.theme === 'dark' ? p.glow : p.warm
    const kind: DecorKind = d.kind
    if (kind === 'wreath' && h) {
      const spr = sprite(this.baked('wreath', () => wreathArt(p)))
      const x = h.x + h.door[0], y = h.y + h.door[1] - 6
      actor(spr, x, y, h.y + 0.6, 30, h)
      fx = { x, y }
    } else if ((kind === 'garland' || kind === 'starlights') && h && h.eave.length > 2) {
      const cols = p.theme === 'dark' ? [p.glow, p.accent, 0xb48cff, 0x5fe0c8, 0xd9d2ee] : [p.gold, 0xffffff, p.gold, 0xfff1b8, p.red]
      const spr = sprite(this.baked(`${kind}:${d.spot}`, () => (kind === 'garland' ? garlandArt(p, h.eave, hashStr(d.spot)) : starlightsArt(p, h.eave, cols))))
      const stars = kind === 'starlights' ? starPoints(h.eave, cols) : []
      actor(spr, h.x, h.y, h.y + 0.5, Math.max(80, h.w * 0.7), h)
      for (const st of stars) light(h.x + st.at[0], h.y + st.at[1], st.c, 0.24, 0.85, 0.45, 1.6 + rnd() * 2.4)
      const mid = h.eave[Math.floor(h.eave.length / 2)]!
      fx = { x: h.x + mid[0], y: h.y + mid[1] }
    } else {
      // ground (also the fallback for a door / eave this client's layout doesn't know)
      const x = d.x * S, y = d.z * S
      if (kind === 'snowman') {
        const [body, accent] = this.colorsOf(room, d.by)
        const art = snowmanArt(p, body, accent, d.id)
        const spr = sprite(this.ctx.bk.bake(art.g, 2, true))
        actor(spr, x, y, y, 50)
        if (p.theme === 'dark') for (const [ex, ey] of art.eyes) light(x + ex, y + ey, p.glow, 0.09, 0.9, 0.3, 0.7)
        this.ctx.extra.push({ x: d.x, z: d.z, r: 0.6 })
        fx = { x, y: y - 40 }
      } else if (kind === 'candles') {
        actor(sprite(this.baked('candles', () => candlesArt(p))), x, y, y, 26)
        for (const [lx, ly] of CANDLE_LIGHTS) light(x + lx, y + ly, p.theme === 'dark' ? p.glow : p.fireHot, 0.22, 0.9, 0.35, 9 + rnd() * 4)
        light(x, y - 4, warm, 1.0, 0.4, 0.12, 5, 0.45)
        fx = { x, y: y - 20 }
      } else if (kind === 'wreath' || kind === 'garland' || kind === 'starlights') {
        // a door / eave this client's layout doesn't know: a wreath propped in the snow
        actor(sprite(this.baked('wreath', () => wreathArt(p))), x, y - 22, y, 30)
        fx = { x, y: y - 22 }
      } else {
        actor(sprite(this.baked('lantern', () => lanternArt(p))), x, y, y, 40)
        light(x + LANTERN_LIGHT[0], y + LANTERN_LIGHT[1], warm, 0.6, 0.9, 0.14, 8 + rnd() * 3)
        light(x + 8, y + 2, warm, 1.2, 0.35, 0.08, 6, 0.45)
        this.ctx.extra.push({ x: d.x, z: d.z, r: 0.3 })
        fx = { x: x + 15, y: y - 44 }
      }
    }
    const it: Item = { d, parts, glows, born: this.time, animate: live, fx }
    this.items.set(d.id, it)
    const info = DECOR_INFO[kind]
    this.hovers.set(`d${d.id}`, { x: fx.x, y: fx.y, r: kind === 'garland' || kind === 'starlights' ? 60 : 26, text: `${info.emoji} ${info.label} · hung by ${d.by} · Day ${d.day}` })
    if (live) {
      for (const o of parts) if (!(o instanceof Sprite && o.blendMode === 'add')) o.scale.set(0.01)
      this.celebrate(fx.x, fx.y, `${info.emoji} ${d.by}`, this.colorsOf(room, d.by)[0])
    }
  }

  // ---------------------------------------------------------------- the tree's ornaments
  private syncOrnaments(room: Room) {
    const { map, p, soft, L } = this.ctx
    const done: { id: string; title: string; by: string; at: number }[] = []
    for (const day of room.way.days) for (const a of day.activities) {
      const st = room.activities[a.id]
      if (st?.status !== 'done') continue
      done.push({ id: a.id, title: a.title, by: st.submitter ?? st.by[0] ?? '', at: st.at ?? 0 })
    }
    done.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))
    // last year's baubles take the first slots (fixed for the room's life), this tale's follow them
    const keep = (room.keepsake?.ornaments ?? []).slice(0, 15)
    if (this.ornSpots.length < keep.length + done.length) this.ornSpots = ornamentSlots(keep.length + done.length + 6)
    const tree = map.tree
    keep.forEach((o, i) => {
      const id = `keep${i}`
      if (this.orns.has(id)) return
      const c1 = hex(o.body), c2 = hex(o.accent)
      const [lx, ly] = this.ornSpots[i]!
      const g = ornamentArt(p, c1, c2)
      g.position.set(lx, ly)
      g.scale.set(0.85)
      tree.c.addChild(g)
      const glow = new Sprite(soft.glow)
      glow.anchor.set(0.5)
      glow.position.set(tree.x + lx, tree.y + ly)
      glow.scale.set(0.28)
      glow.tint = mix(c1, 0xffd27a, 0.55) // an old, warm gold shine
      glow.blendMode = 'add'
      glow.alpha = 0.6
      L.lights.addChild(glow)
      map.cull.push({ o: glow, x: glow.x, y: glow.y, r: 24 })
      this.orns.set(id, { id, g, glow, lx, ly, born: this.time, animate: false, color: c1 })
      this.hovers.set(`o${id}`, { x: tree.x + lx, y: tree.y + ly, r: 11, text: `🕰️ Last year's bauble: ${o.by} solved “${o.title}” in ${room.keepsake?.title ?? 'your last tale'}` })
    })
    done.forEach((o, j) => {
      const i = keep.length + j
      const [c1, c2] = this.colorsOf(room, o.by)
      const prev = this.orns.get(o.id)
      if (prev && prev.color === c1) return
      if (prev) { prev.g.destroy(); prev.glow.destroy() }
      const [lx, ly] = this.ornSpots[i]!
      const g = ornamentArt(p, c1, c2)
      g.position.set(lx, ly)
      tree.c.addChild(g)
      const glow = new Sprite(soft.glow)
      glow.anchor.set(0.5)
      glow.position.set(tree.x + lx, tree.y + ly)
      glow.scale.set(0.32)
      glow.tint = mix(c1, 0xffffff, 0.25)
      glow.blendMode = 'add'
      glow.alpha = 0.7
      L.lights.addChild(glow)
      map.cull.push({ o: glow, x: glow.x, y: glow.y, r: 24 })
      const animate = !this.first && !prev
      this.orns.set(o.id, { id: o.id, g, glow, lx, ly, born: this.time, animate, color: c1 })
      this.hovers.set(`o${o.id}`, { x: tree.x + lx, y: tree.y + ly, r: 12, text: `🎄 ${o.by} solved “${o.title}”` })
      if (animate) {
        g.y = ly - 60
        g.alpha = 0
        for (let k = 0; k < 22; k++) {
          const a = (k / 22) * Math.PI * 2, sp = 50 + Math.random() * 70
          this.ctx.sparks?.spawn(tree.x + lx, tree.y + ly, { vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30, grav: 90, life: 1.1 + Math.random() * 0.5, s0: 0.45, s1: 0.06, tint: k % 3 ? c1 : 0xffffff, wob: 8 })
        }
      }
    })
  }

  // ---------------------------------------------------------------- fx
  private celebrate(x: number, y: number, name: string, color: number) {
    const { puffs, sparks, p, L } = this.ctx
    for (let i = 0; i < 16; i++) puffs?.spawn(x + (Math.random() - 0.5) * 30, y + 16, { vx: (Math.random() - 0.5) * 140, vy: -30 - Math.random() * 60, grav: 120, life: 0.9 + Math.random() * 0.4, s0: 0.3, s1: 0.7, a0: 0.9 })
    const cols = [p.glow, p.gold, color, 0xffffff]
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2, sp = 70 + Math.random() * 110
      sparks?.spawn(x, y, { vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60, grav: 120, life: 1.1 + Math.random() * 0.6, s0: 0.5, s1: 0.08, tint: cols[i % cols.length], wob: 10 })
    }
    const c = new Container()
    const t = new Text({ text: name, style: { fontFamily: font.sans, fontSize: 15, fontWeight: '800', fill: 0xffffff, stroke: { color: p.outline, width: 4, join: 'round' } }, resolution: textRes() })
    t.anchor.set(0.5)
    const bg = new Graphics()
    const w = t.width + 20, hh = t.height + 6
    bg.roundRect(-w / 2, -hh / 2, w, hh, hh / 2).fill({ color, alpha: 0.85 }).stroke({ width: 2, color: 0xffffff, alpha: 0.6 })
    c.addChild(bg, t)
    c.position.set(x, y - 34)
    L.ui.addChild(c)
    this.floaters.push({ c, x, y: y - 34, age: 0, life: 2.8, rise: 34 })
  }

  // ---------------------------------------------------------------- placement mode
  /** Show the ghost for `kind` on `spot` (null hides it). */
  setGhost(kind: DecorKind | null, spot: DecorSpot | null) {
    const key = kind && spot ? `${kind}@${spot.key}` : ''
    if (key === this.ghostKey) return
    this.ghostKey = key
    this.ghostKind = kind
    for (const c of this.ghost.removeChildren()) c.destroy({ children: true })
    this.ghost.visible = !!key
    if (!kind || !spot) return
    const { p, map } = this.ctx
    const h = spot.house !== undefined ? map.houses[spot.house] : undefined
    let g: Graphics
    let x = spot.x * S, y = spot.z * S
    if (kind === 'wreath' && h) { g = wreathArt(p); x = h.x + h.door[0]; y = h.y + h.door[1] - 6; this.ghost.zIndex = h.y + 0.7 }
    else if (kind === 'garland' && h) { g = garlandArt(p, h.eave, 1); x = h.x; y = h.y; this.ghost.zIndex = h.y + 0.7 }
    else if (kind === 'starlights' && h) { g = starlightsArt(p, h.eave, [p.gold, 0xffffff]); x = h.x; y = h.y; this.ghost.zIndex = h.y + 0.7 }
    else {
      g = kind === 'snowman' ? snowmanArt(p, p.red, p.cream, 1).g : kind === 'candles' ? candlesArt(p) : lanternArt(p)
      this.ghost.zIndex = y
    }
    this.ghost.addChild(g)
    this.ghost.position.set(x, y)
  }
  get ghostSpotKey() { return this.ghostKey.split('@')[1] ?? '' }

  // ---------------------------------------------------------------- frame
  update(dt: number, room: Room, calm: boolean, view: View, mode: DecorKind | null, hover: { x: number; z: number } | null) {
    this.time += dt
    const t = this.time
    for (const gl of this.glows) {
      if (!gl.s.visible || gl.s.alpha === 0 && gl.base === 0) continue
      gl.s.alpha = calm ? gl.base : gl.base * (1 - gl.amp * (0.5 - 0.5 * Math.sin(t * gl.speed + gl.phase)))
    }
    // pop-ins
    for (const it of this.items.values()) {
      if (!it.animate) continue
      const k = Math.min(1, (t - it.born) / (calm ? 0.25 : 0.9))
      const sc = calm ? ease(k) : spring(k)
      for (const o of it.parts) {
        if (o.destroyed) continue
        if (o instanceof Sprite && o.blendMode === 'add') continue
        o.scale.set(Math.max(0.01, sc))
      }
      for (const gl of it.glows) gl.s.alpha = gl.base * ease(k)
      if (k >= 1) it.animate = false
    }
    for (const o of this.orns.values()) {
      if (!o.animate) continue
      const k = Math.min(1, (t - o.born) / (calm ? 0.3 : 1.1))
      o.g.alpha = Math.min(1, k * 3)
      o.g.y = calm ? o.ly : o.ly - 60 * (1 - spring(k))
      o.glow.alpha = 0.7 * ease(k) + (calm ? 0 : Math.max(0, 1 - k) * 0.8)
      if (k >= 1) o.animate = false
    }
    // ornament shimmer (the finale turns it into a proper twinkle + a flare climbing the tree)
    const fest = this.festive
    if (fest > 0) {
      let i = 0
      for (const o of this.orns.values()) {
        const k = i++
        if (o.animate || !o.glow.visible) continue
        if (calm) { o.glow.alpha = 0.7 + 0.25 * fest; o.glow.scale.set(0.32 * (1 + 0.45 * fest)); continue }
        const tw = Math.pow(Math.max(0, Math.sin(t * (2.3 + (k % 4) * 0.35) + k * 1.9)), 6)
        const ck = this.chaseAt < 0 ? -1 : t - this.chaseAt - k * 0.16
        const flare = ck > 0 && ck < 0.7 ? 1 - ck / 0.7 : 0
        o.glow.alpha = 0.6 + fest * (0.2 + 0.45 * tw) + flare * 0.9
        o.glow.scale.set(0.32 * (1 + fest * (0.35 + 0.35 * tw) + flare * 0.9))
      }
    } else if (!calm) for (const o of this.orns.values()) if (!o.animate && o.glow.visible) o.glow.alpha = 0.55 + 0.25 * Math.sin(t * 1.7 + o.lx * 0.13)
    // floating names
    if (this.floaters.length) {
      let n = 0
      for (const f of this.floaters) {
        f.age += dt
        const k = f.age / f.life
        if (k >= 1) { f.c.destroy({ children: true }); continue }
        f.c.y = f.y - (calm ? 0 : f.rise * ease(Math.min(1, k * 1.4)))
        f.c.alpha = k < 0.1 ? k / 0.1 : k > 0.75 ? 1 - (k - 0.75) / 0.25 : 1
        if (!calm) f.c.scale.set(k < 0.12 ? 0.6 + (k / 0.12) * 0.4 : 1)
        this.floaters[n++] = f
      }
      this.floaters.length = n
    }
    // placement mode: rings on free spots + the breathing ghost
    this.rings.clear()
    if (mode) {
      const { p } = this.ctx
      const want = DECOR_SPOT[mode]
      const used = this.taken(room)
      const pulse = calm ? 0.75 : 0.6 + 0.3 * Math.sin(t * 4)
      const gk = this.ghostSpotKey
      for (const s of this.spots) {
        if (s.kind !== want || used.has(s.key)) continue
        const [sx, sz] = this.showAt(s)
        const x = sx * S, y = sz * S
        if (x < view.x0 || x > view.x1 || y < view.y0 || y > view.y1) continue
        const on = s.key === gk
        if (s.kind === 'eave') {
          const h = this.ctx.map.houses[s.house!]!
          const e = h.eave
          for (let i = 0; i < e.length; i++) this.rings.circle(h.x + e[i]![0], h.y + e[i]![1] + 3, on ? 3.2 : 2.4).fill({ color: on ? 0xffffff : p.glow, alpha: pulse })
        } else if (s.kind === 'door') {
          this.rings.circle(x, y - 6, on ? 17 : 14).stroke({ width: on ? 3 : 2, color: on ? 0xffffff : p.glow, alpha: pulse })
        } else {
          const r = on ? 26 : 20
          this.rings.ellipse(x, y, r, r * 0.45).stroke({ width: on ? 3 : 2, color: on ? 0xffffff : p.glow, alpha: pulse }).ellipse(x, y, r * 0.4, r * 0.18).fill({ color: p.glow, alpha: pulse * 0.35 })
        }
      }
      this.ghost.alpha = calm ? 0.6 : 0.45 + 0.2 * Math.sin(t * 5)
    } else if (this.ghostKey) this.setGhost(null, null)
    if (this.ghostKind && mode && this.ghostKind !== mode) this.setGhost(null, null)
    this.updateTip(hover, !!mode)
  }

  private updateTip(hover: { x: number; z: number } | null, busy: boolean) {
    let best: Hover | null = null
    let key = ''
    if (hover && !busy) {
      const hx = hover.x * S, hy = hover.z * S
      let bd = Infinity
      for (const [k, h] of this.hovers) {
        const d = Math.hypot(h.x - hx, h.y - hy)
        if (d < h.r && d < bd) { bd = d; best = h; key = k }
      }
    }
    if (!best) { if (this.tip) this.tip.c.visible = false; return }
    if (!this.tip) {
      const c = new Container(), bg = new Graphics()
      const t = new Text({ text: '', style: { fontFamily: font.sans, fontSize: 12, fontWeight: '700', fill: 0xffffff }, resolution: textRes() })
      t.anchor.set(0.5)
      c.addChild(bg, t)
      this.ctx.L.ui.addChild(c)
      this.tip = { c, bg, t, key: '' }
    }
    const tip = this.tip
    if (tip.key !== key) {
      tip.key = key
      tip.t.text = best.text
      const w = tip.t.width + 16, h = tip.t.height + 6
      tip.bg.clear().roundRect(-w / 2, -h / 2, w, h, h / 2).fill({ color: this.ctx.p.outline, alpha: 0.78 }).stroke({ width: 1.2, color: 0xffffff, alpha: 0.3 })
    }
    tip.c.visible = true
    tip.c.position.set(best.x, best.y - best.r - 14)
  }

  // ---------------------------------------------------------------- finale
  /**
   * Every placed decoration in the order it was hung (oldest first): where its light sits (px),
   * the placer's colour and a little name tag. Called once when the tale ends.
   */
  rollCall(room: Room): { id: number; x: number; y: number; color: number; label: string }[] {
    const out: { id: number; x: number; y: number; color: number; label: string; at: number }[] = []
    for (const it of this.items.values()) {
      const d = it.d
      out.push({ id: d.id, x: it.fx.x, y: it.fx.y, color: this.colorsOf(room, d.by)[0], label: `${DECOR_INFO[d.kind].emoji} ${d.by}`, at: d.at })
    }
    out.sort((a, b) => a.at - b.at || a.id - b.id)
    return out
  }
  /** Finale roll call: this decoration steps out of the night tint and its own lights burn brighter. */
  illuminate(id: number, tint: number) {
    const it = this.items.get(id)
    if (!it) return
    const m = this.ctx.map
    const mine = new Set<Container>(it.parts)
    m.tinted = m.tinted.filter((o) => !mine.has(o))
    for (const o of it.parts) {
      if (o.destroyed) continue
      if (o instanceof Sprite && o.blendMode === 'add') continue
      o.tint = tint
    }
    for (const gl of it.glows) gl.base = Math.min(1, gl.base * 1.4 + 0.1)
  }
  /** Finale: start a ripple of flares climbing the tree, one ornament after another (seconds it lasts). */
  chase(): number {
    this.chaseAt = this.time
    return this.orns.size * 0.16 + 0.7
  }
  get ornamentCount() { return this.orns.size }

  /** Live decorations being placed / ornaments dropping (keeps the engine off its idle cap for a moment). */
  get busy() { return this.floaters.length > 0 }
}

/**
 * Ornament slots on the big tree (tree-local px, same tier maths as art.makeBigTree): lower tiers first,
 * spread so neighbours never overlap.
 */
function ornamentSlots(n: number): Pt[] {
  const rnd = mulberry32(1712)
  const tiers: [number, number, number][] = []
  for (let i = 0; i < 5; i++) tiers.push([-30 - i * 60, 140 - i * 24, 112 - i * 6])
  const out: Pt[] = []
  for (let tries = 0; out.length < n && tries < n * 60; tries++) {
    const ti = Math.min(4, Math.floor(Math.pow(rnd(), 1.3) * 5))
    const [by, hw, h] = tiers[ti]!
    const y = by - 14 - rnd() * h * 0.55
    const wAt = hw * (1 - (by - y) / h) * 0.78
    const x = (rnd() * 2 - 1) * wAt
    if (out.some(([ox, oy]) => Math.hypot(ox - x, oy - y) < 24)) continue
    out.push([x, y])
  }
  while (out.length < n) out.push([(rnd() - 0.5) * 120, -40 - rnd() * 200])
  return out
}
