/**
 * Frostbound 2D — tale-specific village dressing. The base village (map.ts) is the same for
 * every Way; this layer makes it *this* tale's village:
 *  - a carved signpost at each district the tale visits, one plank per day (wax-seal day badge
 *    + the day's locationName), with a pennant gateway strung across the road;
 *  - the tale's title on a cloth banner arching over the plaza's south gate;
 *  - a small themed prop cluster in each visited district (lantern-string stall corner, rink
 *    corner with brazier, bell gantry, wishing shrine, sled + kettle, hall standards);
 *  - flags & bunting dyed in the Way's palette;
 *  - today's district beacon: a soft light pillar + ground pool that swells as dusk falls.
 * Everything is recorded here and baked through the Baker queue (nearest-first), like map.ts.
 */
import { textRes } from './textres'
import { Container, Graphics, Sprite, Text } from 'pixi.js'
import {
  COLLIDERS, PLAZA_RADIUS, ZONE_CENTERS, ZONE_INFO, distToPath, landmarkPosition, mulberry32, npcPositions, stationPositions, zoneDir, zoneLocal,
  type Collider,
} from '@/components/three/world/layout'
import type { Zone } from '@/lib/game/schema'
import { sprite, type Baked, type Baker, type Pt, type SoftTex } from './art'
import { font, type Layers, type WorldMap } from './map'
import { S, mix, shade, type Pal } from './palette'

/** What the dressing needs from the Way (works with the client view of it). */
export type TaleInfo = { title: string; days: { zone: Zone; locationName: string }[] }

type Beacon = { zone: Zone; x: number; y: number; pillar: Sprite; pool: Sprite; crown: Sprite; k: number }
type Sign = { zone: Zone; halo: Sprite; planks: Map<number, Pt> }
export type Tale = {
  zones: Zone[]
  beacons: Beacon[]
  signs: Sign[]
  /** swaying cloth (banner, gateway bunting): skewed a little each frame */
  sway: { s: Container; phase: number; amp: number; speed: number }[]
}

const px = (u: number) => u * S
const ol = (p: Pal, w = 2, alpha = 0.9) => ({ width: w, color: p.outline, alpha, join: 'round' as const, cap: 'round' as const })

/** Flag / bunting colours dyed from the Way's palette. */
export function flagColors(p: Pal): number[] {
  const dark = p.theme === 'dark'
  return dark
    ? [mix(p.accent, 0x2a1f48, 0.15), p.glow, mix(p.sky, 0x8a86c8, 0.4), mix(p.accent, p.glow, 0.5), 0xd9d2ee]
    : [p.accent, p.glow, mix(p.sky, 0x3b6fa8, 0.45), p.cream, mix(p.accent, p.glow, 0.45)]
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s)

// ================================================================== art
/** A string of triangular pennants along a sagging rope from a to b (local px). */
function pennants(g: Graphics, p: Pal, a: Pt, b: Pt, sag: number, cols: number[], size = 11) {
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2 + sag
  g.moveTo(a[0], a[1]).quadraticCurveTo(mx, my, b[0], b[1]).stroke({ width: 1.6, color: p.outline, alpha: 0.75 })
  const len = Math.hypot(b[0] - a[0], b[1] - a[1])
  const n = Math.max(3, Math.round(len / (size * 1.9)))
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n
    const x = (1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * mx + t * t * b[0]
    const y = (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * my + t * t * b[1]
    const c = cols[k % cols.length]!
    g.poly([x - size * 0.6, y, x + size * 0.6, y, x, y + size * 1.25], true).fill(c).stroke(ol(p, 1.1, 0.7))
    g.poly([x, y, x + size * 0.6, y, x, y + size * 1.25], true).fill({ color: 0x000000, alpha: 0.12 })
  }
}

function lanternShape(g: Graphics, p: Pal, x: number, y: number, col: number, s = 1) {
  g.moveTo(x, y - 10 * s).lineTo(x, y - 6 * s).stroke({ width: 1.2, color: p.iron })
  g.ellipse(x, y, 7 * s, 8 * s).fill(col).stroke(ol(p, 1.2))
  g.ellipse(x - 2 * s, y - 2 * s, 2.2 * s, 3.4 * s).fill({ color: 0xffffff, alpha: 0.35 })
  g.rect(x - 4 * s, y - 9 * s, 8 * s, 2.5 * s).fill(p.iron)
  g.rect(x - 4 * s, y + 6.5 * s, 8 * s, 2.5 * s).fill(p.iron)
  g.moveTo(x, y + 9 * s).lineTo(x, y + 13 * s).stroke({ width: 1.4, color: col })
}

function post(g: Graphics, p: Pal, x: number, top: number, w = 7) {
  g.roundRect(x - w / 2, top, w, -top, 2).fill(p.woodDark).stroke(ol(p, 1.5))
  g.rect(x + w * 0.1, top + 2, w * 0.35, -top - 4).fill({ color: 0x000000, alpha: 0.15 })
  g.ellipse(x, top, w * 0.8, 3).fill(p.snow)
}

/** Signpost: a post with one arrow plank per day spent in this district. */
function makeSignpost(bk: Baker, p: Pal, rows: { day: number; name: string }[], dir: -1 | 0 | 1) {
  const c = new Container()
  const g = new Graphics()
  c.addChild(g)
  const plankCol = p.theme === 'dark' ? mix(p.woodLight, 0x9a90b8, 0.3) : mix(p.woodLight, p.cream, 0.35)
  const ink = p.theme === 'dark' ? 0x1a1426 : shade(p.woodDark, 0.8)
  const texts: { t: Text; w: number; h: number }[] = rows.map((r) => {
    const t = new Text({
      text: clip(r.name, 58),
      style: { fontFamily: font.display, fontSize: 12.5, fontStyle: 'italic', fontWeight: '700', fill: ink, align: 'center', wordWrap: true, wordWrapWidth: 138, lineHeight: 14 },
      resolution: textRes(),
    })
    t.anchor.set(0.5)
    return { t, w: Math.max(84, Math.min(170, t.width + 44)), h: Math.max(26, t.height + 10) }
  })
  const gap = 6
  const total = texts.reduce((a, r) => a + r.h + gap, 0)
  const top = -(56 + total)
  // shadow + post
  g.ellipse(6, -1, 16, 5).fill({ color: p.shadow, alpha: 0.25 })
  post(g, p, 0, top - 10, 9)
  // planks, top to bottom
  const planks: { day: number; y: number }[] = []
  let y = top
  texts.forEach((r, i) => {
    const w = r.w, h = r.h
    const off = dir * 10
    const x0 = off - w / 2, x1 = off + w / 2
    const tip = 12
    const pts = dir > 0
      ? [x0, y, x1, y, x1 + tip, y + h / 2, x1, y + h, x0, y + h]
      : dir < 0
        ? [x0, y, x1, y, x1, y + h, x0, y + h, x0 - tip, y + h / 2]
        : [x0 - 6, y + 2, x1 + 6, y + 2, x1 + 2, y + h, x0 - 2, y + h]
    g.poly(pts, true).fill(plankCol).stroke(ol(p, 1.8))
    // grain + nails
    for (let k = 1; k < 3; k++) g.moveTo(x0 + 6, y + (h * k) / 3).lineTo(x1 - 6, y + (h * k) / 3 + (k % 2 ? 1 : -1)).stroke({ width: 1, color: p.woodDark, alpha: 0.18 })
    g.circle(off - 5, y + 5, 1.6).fill(p.iron)
    g.circle(off + 5, y + 5, 1.6).fill(p.iron)
    // snow on the plank
    g.moveTo(x0 + 2, y + 1).quadraticCurveTo(off, y - 5, x1 - 2, y + 1).quadraticCurveTo(off + w * 0.2, y + 3, off, y + 1.5).quadraticCurveTo(off - w * 0.25, y + 4, x0 + 2, y + 1).fill(p.snow)
    // wax-seal day badge on the leading/left end
    const bx = dir < 0 ? x1 - 4 : x0 + 4
    g.circle(bx, y + h / 2, 9.5).fill(p.theme === 'dark' ? mix(p.accent, 0x1b1230, 0.2) : shade(p.accent, 0.9)).stroke(ol(p, 1.4))
    g.circle(bx, y + h / 2, 6.8).stroke({ width: 1, color: 0xffffff, alpha: 0.35 })
    const d = new Text({ text: String(rows[i]!.day), style: { fontFamily: font.display, fontSize: 11, fontWeight: '800', fill: 0xfff4de }, resolution: textRes() })
    d.anchor.set(0.5)
    d.position.set(bx, y + h / 2 + 0.5)
    c.addChild(d)
    r.t.position.set(off + (dir < 0 ? -6 : 6), y + h / 2)
    c.addChild(r.t)
    planks.push({ day: rows[i]!.day, y: y + h / 2 })
    y += h + gap
  })
  // a lantern hanging off a little arm at the top
  const ax = dir < 0 ? 14 : -14
  g.moveTo(0, top - 4).lineTo(ax * 1.4, top - 4).stroke({ width: 3, color: p.woodDark, cap: 'round' })
  lanternShape(g, p, ax * 1.4, top + 9, p.windowLit, 0.9)
  return { baked: bk.bake(c, 2), lantern: [ax * 1.4, top + 9] as Pt, top: top - 10, planks }
}

/** The plaza banner: two carved posts (actors) + the title cloth with bunting (over layer). */
function makeBannerPosts(bk: Baker, p: Pal, half: number, H: number) {
  const g = new Graphics()
  for (const s of [-1, 1]) {
    const x = s * half
    g.ellipse(x + 6, -1, 14, 5).fill({ color: p.shadow, alpha: 0.25 })
    g.roundRect(x - 6, H, 12, -H, 3).fill(p.wood).stroke(ol(p, 1.8))
    g.rect(x + 1, H + 3, 4, -H - 6).fill({ color: 0x000000, alpha: 0.14 })
    // candy-stripe wrap low on the post
    for (let y = -14; y > -60; y -= 11) g.poly([x - 6, y, x + 6, y - 6, x + 6, y - 1, x - 6, y + 5], true).fill({ color: p.red, alpha: 0.85 })
    g.roundRect(x - 9, H - 8, 18, 9, 3).fill(p.woodDark).stroke(ol(p, 1.5))
    g.ellipse(x, H - 9, 9, 3.5).fill(p.snow)
    lanternShape(g, p, x, H - 22, p.windowLit, 1.1)
  }
  return { baked: bk.bake(g, 2), lanterns: [[-half, H - 22], [half, H - 22]] as Pt[] }
}

function makeBannerCloth(bk: Baker, p: Pal, title: string, maxW: number) {
  const c = new Container()
  const dark = p.theme === 'dark'
  const t = new Text({
    text: clip(title, 64),
    style: {
      fontFamily: font.display, fontSize: 27, fontStyle: 'italic', fontWeight: '700', align: 'center', lineHeight: 30,
      fill: dark ? mix(p.glow, 0xffffff, 0.35) : 0xfff4de, wordWrap: true, wordWrapWidth: maxW,
      stroke: { color: dark ? 0x120d24 : shade(p.accent, 0.45), width: 4, join: 'round' },
      dropShadow: { color: 0x000000, alpha: 0.3, blur: 2, distance: 2, angle: Math.PI / 2 },
    },
    resolution: textRes(),
  })
  t.anchor.set(0.5, 0)
  const w = Math.max(220, t.width + 70), h = t.height + 30
  const g = new Graphics()
  const cloth = dark ? mix(p.accent, 0x1a1330, 0.35) : p.accent
  const trim = dark ? p.glow : p.gold
  // cloth with a swallow-tail hem and gentle folds; origin = top centre (sway pivot)
  g.rect(-w / 2 - 10, -4, w + 20, 7).fill(p.woodDark).stroke(ol(p, 1.5))
  g.ellipse(-w / 2 - 10, 0, 5, 5).fill(trim).stroke(ol(p, 1.2))
  g.ellipse(w / 2 + 10, 0, 5, 5).fill(trim).stroke(ol(p, 1.2))
  g.poly([-w / 2, 3, w / 2, 3, w / 2, h, w / 4, h - 8, 0, h + 4, -w / 4, h - 8, -w / 2, h], true).fill(cloth).stroke(ol(p, 2))
  for (let k = 1; k < 6; k++) {
    const x = -w / 2 + (w * k) / 6
    g.moveTo(x, 6).quadraticCurveTo(x + 4, h * 0.5, x - 2, h - 6).stroke({ width: 5, color: 0x000000, alpha: 0.06 })
  }
  g.rect(-w / 2 + 6, 9, w - 12, 2.5).fill({ color: trim, alpha: 0.9 })
  g.moveTo(-w / 2 + 6, h - 12).lineTo(-w / 4, h - 18).lineTo(0, h - 7).lineTo(w / 4, h - 18).lineTo(w / 2 - 6, h - 12).stroke({ width: 2.5, color: trim, alpha: 0.9 })
  for (const s of [-1, 1]) g.star(s * (w / 2 - 20), h / 2 + 2, 5, 7, 3).fill(trim).stroke(ol(p, 1))
  // snow along the bar
  g.moveTo(-w / 2 - 12, -4).quadraticCurveTo(0, -10, w / 2 + 12, -4).quadraticCurveTo(w * 0.2, -1, 0, -3).quadraticCurveTo(-w * 0.25, 0, -w / 2 - 12, -4).fill(p.snow)
  t.position.set(0, 15)
  c.addChild(g, t)
  return { baked: bk.bake(c, 2), w, h }
}

type Prop = { baked: Baked; decal?: Baked; lights: { x: number; y: number; color: number; scale: number; flick: number }[]; emit?: { x: number; y: number; kind: WorldMap['emitters'][number]['kind']; rate: number }; r: number }

function makeProp(bk: Baker, p: Pal, zone: Zone, cols: number[], seed: number): Prop {
  const rnd = mulberry32(seed)
  const g = new Graphics()
  const lights: Prop['lights'] = []
  const shadow = (w: number) => g.ellipse(8, -1, w, 9).fill({ color: p.shadow, alpha: 0.22 })
  switch (zone) {
    case 'market': {
      // a lantern string between two posts, crates of oranges and a candy-cane barrel
      shadow(84)
      post(g, p, -72, -118)
      post(g, p, 72, -118)
      const a: Pt = [-72, -112], b: Pt = [72, -112]
      g.moveTo(a[0], a[1]).quadraticCurveTo(0, -78, b[0], b[1]).stroke({ width: 1.6, color: p.outline, alpha: 0.75 })
      for (let k = 1; k <= 5; k++) {
        const t = k / 6, x = (1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * 0 + t * t * b[0]
        const y = (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * -78 + t * t * b[1] + 12
        lanternShape(g, p, x, y, cols[k % cols.length]!, 1)
        lights.push({ x, y, color: mix(cols[k % cols.length]!, p.warm, 0.5), scale: 0.4, flick: 0.18 })
      }
      for (const [x, y0] of [[-50, 0], [-28, 0], [-40, -22]] as const) {
        g.rect(x - 11, y0 - 20, 22, 20).fill(p.woodLight).stroke(ol(p, 1.4))
        g.moveTo(x - 11, y0 - 10).lineTo(x + 11, y0 - 10).stroke({ width: 1, color: p.woodDark, alpha: 0.5 })
        for (let i = 0; i < 4; i++) g.circle(x - 7 + i * 4.5, y0 - 21, 3.2).fill(rnd() < 0.5 ? 0xf08a24 : p.red).stroke(ol(p, 0.8, 0.6))
      }
      g.ellipse(44, -2, 14, 5).fill(p.woodDark)
      g.roundRect(30, -30, 28, 29, 6).fill(p.wood).stroke(ol(p, 1.5))
      for (const y of [-24, -8]) g.rect(30, y, 28, 3).fill(p.iron)
      for (let i = 0; i < 4; i++) {
        const x = 36 + i * 5.5
        g.moveTo(x, -28).lineTo(x, -46).arc(x + 3, -46, 3, Math.PI, 0).stroke({ width: 2.6, color: 0xffffff, cap: 'round' })
        g.moveTo(x, -32).lineTo(x, -36).moveTo(x, -40).lineTo(x, -44).stroke({ width: 2.6, color: p.red })
      }
      return { baked: bk.bake(g, 1.5), lights, r: 1.6 }
    }
    case 'lake': {
      // skate rack, pennant pole and a crackling brazier for cold hands
      shadow(70)
      post(g, p, -64, -128, 5)
      g.poly([-62, -126, -30, -118, -62, -108], true).fill(cols[0]!).stroke(ol(p, 1.2))
      g.poly([-62, -106, -36, -100, -62, -92], true).fill(cols[1]!).stroke(ol(p, 1.2))
      // A-frame rack
      g.moveTo(-40, 0).lineTo(-22, -56).lineTo(-4, 0).moveTo(4, 0).lineTo(22, -56).lineTo(40, 0).stroke({ width: 5, color: p.woodDark, cap: 'round' })
      g.moveTo(-26, -46).lineTo(26, -46).stroke({ width: 4, color: p.wood, cap: 'round' })
      for (let i = 0; i < 3; i++) {
        const x = -18 + i * 16, c = cols[(i + 2) % cols.length]!
        g.moveTo(x, -46).lineTo(x, -40).stroke({ width: 1, color: p.outline })
        g.roundRect(x - 5, -40, 9, 13, 3).fill(c).stroke(ol(p, 1.1))
        g.roundRect(x - 5, -28, 13, 5, 2).fill(c).stroke(ol(p, 1.1))
        g.moveTo(x - 6, -20).lineTo(x + 10, -20).stroke({ width: 1.6, color: 0xdfe6f2 })
      }
      // brazier
      g.moveTo(52, 0).lineTo(60, -26).moveTo(72, 0).lineTo(64, -26).moveTo(62, 2).lineTo(62, -24).stroke({ width: 2.4, color: p.iron })
      g.poly([46, -40, 78, -40, 72, -24, 52, -24], true).fill(p.iron).stroke(ol(p, 1.4))
      for (let x = 50; x < 76; x += 6) g.moveTo(x, -38).lineTo(x + 1, -26).stroke({ width: 1, color: p.fire, alpha: 0.6 })
      g.ellipse(62, -41, 15, 4).fill(p.fire)
      g.ellipse(62, -43, 8, 2.5).fill(p.fireHot)
      lights.push({ x: 62, y: -48, color: p.fire, scale: 1.1, flick: 0.25 })
      return { baked: bk.bake(g, 1.5), lights, emit: { x: 62, y: -50, kind: 'ember', rate: 3.5 }, r: 1.5 }
    }
    case 'tower': {
      // a little bell gantry with a gear crate and an hourglass
      shadow(70)
      post(g, p, -30, -112, 9)
      post(g, p, 30, -112, 9)
      g.poly([-44, -112, 44, -112, 34, -128, -34, -128], true).fill(p.woodDark).stroke(ol(p, 1.6))
      g.moveTo(-46, -128).quadraticCurveTo(0, -138, 46, -128).quadraticCurveTo(0, -124, -46, -128).fill(p.snow)
      g.moveTo(0, -112).lineTo(0, -102).stroke({ width: 2, color: p.iron })
      const bell = p.theme === 'dark' ? mix(p.gold, p.glow, 0.3) : p.gold
      g.moveTo(-14, -66).quadraticCurveTo(-14, -102, 0, -102).quadraticCurveTo(14, -102, 14, -66).lineTo(18, -62).lineTo(-18, -62).closePath().fill(bell).stroke(ol(p, 1.6))
      g.moveTo(-8, -94).quadraticCurveTo(-10, -80, -9, -68).stroke({ width: 3, color: 0xffffff, alpha: 0.4 })
      g.circle(0, -58, 4).fill(shade(bell, 0.7)).stroke(ol(p, 1))
      g.moveTo(-14, -74).lineTo(14, -74).stroke({ width: 2, color: shade(bell, 0.75) })
      lights.push({ x: 0, y: -80, color: bell, scale: 0.7, flick: 0.1 })
      // gears
      const gear = (x: number, y: number, r: number, c: number) => {
        const n = Math.round(r * 0.9)
        const pts: number[] = []
        for (let i = 0; i < n * 2; i++) { const a = (i / (n * 2)) * Math.PI * 2, rr = i % 2 ? r : r * 0.8; pts.push(x + Math.cos(a) * rr, y + Math.sin(a) * rr) }
        g.poly(pts, true).fill(c).stroke(ol(p, 1.2))
        g.circle(x, y, r * 0.3).fill(p.iron)
      }
      g.rect(42, -22, 34, 22).fill(p.woodLight).stroke(ol(p, 1.4))
      gear(52, -28, 11, p.stone)
      gear(68, -32, 8, p.stoneLight)
      // hourglass
      g.rect(-62, -6, 18, 4).fill(p.woodDark).rect(-62, -36, 18, 4).fill(p.woodDark)
      g.poly([-60, -32, -46, -32, -53, -19, -46, -6, -60, -6, -53, -19], true).fill({ color: 0xdff2ff, alpha: 0.7 }).stroke(ol(p, 1.1))
      g.poly([-57, -9, -49, -9, -53, -15], true).fill(p.gold)
      return { baked: bk.bake(g, 1.5), lights, r: 1.6 }
    }
    case 'forest': {
      // a wishing shrine: roofed stone niche, candles, ribbons tied to a rope
      shadow(64)
      g.roundRect(-28, -22, 56, 22, 4).fill(p.stoneDark).stroke(ol(p, 1.6))
      g.roundRect(-20, -70, 40, 50, 4).fill(p.stone).stroke(ol(p, 1.6))
      g.roundRect(-11, -60, 22, 30, 10).fill(p.theme === 'dark' ? mix(p.glow, 0x0b0820, 0.35) : p.windowLit).stroke(ol(p, 1.2))
      g.circle(0, -45, 4).fill(0xffffff)
      g.poly([-34, -68, 34, -68, 18, -90, -18, -90], true).fill(p.woodDark).stroke(ol(p, 1.6))
      g.moveTo(-36, -68).quadraticCurveTo(0, -84, 36, -68).quadraticCurveTo(0, -74, -36, -68).fill(p.snow)
      g.ellipse(0, -90, 18, 4).fill(p.snow)
      lights.push({ x: 0, y: -45, color: p.theme === 'dark' ? p.glow : p.windowLit, scale: 0.7, flick: 0.3 })
      for (const [x, h] of [[-18, 12], [-8, 8], [10, 14], [20, 9]] as const) {
        g.rect(x - 2.5, -22 - h, 5, h).fill(p.cream).stroke(ol(p, 0.9))
        g.ellipse(x, -25 - h, 2.2, 3.5).fill(p.fireHot)
        lights.push({ x, y: -26 - h, color: p.warm, scale: 0.28, flick: 0.35 })
      }
      // rope with ribbons
      post(g, p, -58, -76, 5)
      post(g, p, 58, -76, 5)
      g.moveTo(-58, -72).quadraticCurveTo(0, -36, 58, -72).stroke({ width: 3, color: 0xd8c08a })
      for (let k = 1; k < 8; k++) {
        if (k === 3 || k === 4 || k === 5) continue
        const t = k / 8, x = -58 + 116 * t, y = (1 - t) * (1 - t) * -72 + 2 * (1 - t) * t * -36 + t * t * -72
        const c = cols[k % cols.length]!
        g.moveTo(x, y).quadraticCurveTo(x + 4, y + 10, x - 1, y + 20).stroke({ width: 4, color: c, cap: 'round' })
      }
      return { baked: bk.bake(g, 1.5), lights, emit: { x: 0, y: -50, kind: p.theme === 'dark' ? 'wisp' : 'magic', rate: 0.9 }, r: 1.4 }
    }
    case 'cottage': {
      // a woodpile, a sled loaded with presents, and a kettle steaming on a tripod
      shadow(78)
      for (let r = 0; r < 3; r++) for (let i = 0; i < 4 - r; i++) {
        const x = -66 + i * 13 + r * 6.5, y = -8 - r * 12
        g.circle(x, y, 7).fill(p.woodLight).stroke(ol(p, 1.2))
        g.circle(x, y, 3.5).stroke({ width: 1, color: p.woodDark, alpha: 0.6 })
      }
      g.moveTo(-74, -42).quadraticCurveTo(-46, -52, -20, -42).quadraticCurveTo(-46, -40, -74, -42).fill(p.snow)
      // sled
      g.moveTo(-10, -2).lineTo(40, -2).quadraticCurveTo(52, -2, 50, -14).stroke({ width: 3, color: p.iron, cap: 'round' })
      g.roundRect(-8, -16, 50, 9, 3).fill(p.red).stroke(ol(p, 1.4))
      for (const x of [0, 30]) g.moveTo(x, -7).lineTo(x, -2).stroke({ width: 2.5, color: p.iron })
      const box = (x: number, y: number, w: number, h: number, c: number, rib: number) => {
        g.rect(x, y - h, w, h).fill(c).stroke(ol(p, 1.2))
        g.rect(x + w / 2 - 2, y - h, 4, h).fill(rib)
        g.ellipse(x + w / 2 - 4, y - h - 2, 4, 3).fill(rib).ellipse(x + w / 2 + 4, y - h - 2, 4, 3).fill(rib)
      }
      box(-4, -16, 18, 16, cols[0]!, cols[3]!)
      box(16, -16, 20, 12, cols[2]!, cols[1]!)
      box(4, -32, 14, 11, cols[1]!, cols[0]!)
      // tripod kettle
      g.moveTo(58, 0).lineTo(70, -46).lineTo(82, 0).moveTo(70, -46).lineTo(70, 2).stroke({ width: 2.6, color: p.woodDark, cap: 'round' })
      g.moveTo(70, -46).lineTo(70, -36).stroke({ width: 1.4, color: p.iron })
      g.ellipse(70, -26, 11, 10).fill(p.iron).stroke(ol(p, 1.3))
      g.moveTo(80, -28).lineTo(88, -34).stroke({ width: 3, color: p.iron, cap: 'round' })
      g.ellipse(70, -4, 10, 4).fill(p.fire)
      g.ellipse(70, -6, 5, 2.5).fill(p.fireHot)
      lights.push({ x: 70, y: -8, color: p.fire, scale: 0.7, flick: 0.3 })
      return { baked: bk.bake(g, 1.5), lights, emit: { x: 88, y: -38, kind: 'steam', rate: 2.5 }, r: 1.7 }
    }
    case 'hall':
    default: {
      // two standards with long pennant banners and a candelabra; a carpet runner as a decal
      shadow(70)
      for (const s of [-1, 1]) {
        const x = s * 56, c = s < 0 ? cols[0]! : cols[1]!
        post(g, p, x, -148, 6)
        g.moveTo(x - 16, -142).lineTo(x + 16, -142).stroke({ width: 3, color: p.woodDark, cap: 'round' })
        g.circle(x, -152, 4).fill(p.gold).stroke(ol(p, 1))
        g.poly([x - 14, -140, x + 14, -140, x + 14, -78, x, -66, x - 14, -78], true).fill(c).stroke(ol(p, 1.4))
        g.star(x, -112, 5, 8, 3.5).fill(cols[3]!).stroke(ol(p, 0.8))
        g.rect(x - 14, -134, 28, 2.5).fill({ color: p.gold, alpha: 0.9 })
      }
      // candelabra
      g.ellipse(0, -2, 12, 4).fill(p.iron)
      g.rect(-2, -44, 4, 42).fill(p.iron)
      g.moveTo(-18, -42).quadraticCurveTo(0, -30, 18, -42).stroke({ width: 3, color: p.iron })
      for (const x of [-18, 0, 18]) {
        const y = x === 0 ? -52 : -46
        g.rect(x - 2.5, y, 5, 10).fill(p.cream).stroke(ol(p, 0.9))
        g.ellipse(x, y - 3, 2.2, 3.5).fill(p.fireHot)
        lights.push({ x, y: y - 4, color: p.warm, scale: 0.35, flick: 0.3 })
      }
      const d = new Graphics()
      const rug = p.theme === 'dark' ? mix(p.accent, 0x15102a, 0.35) : shade(p.accent, 0.9)
      d.roundRect(-34, -30, 68, 96, 6).fill({ color: rug, alpha: 0.9 }).stroke({ width: 2, color: p.outline, alpha: 0.5 })
      d.roundRect(-28, -24, 56, 84, 4).stroke({ width: 2.5, color: p.gold, alpha: 0.8 })
      for (let y = -14; y < 60; y += 18) d.poly([0, y - 5, 6, y, 0, y + 5, -6, y], true).fill({ color: p.gold, alpha: 0.7 })
      d.ellipse(-10, 10, 14, 6).fill({ color: p.snow, alpha: 0.7 })
      return { baked: bk.bake(g, 1.5), decal: bk.bake(d, 1.5), lights, r: 1.4 }
    }
  }
}

// ================================================================== placement
function freeAt(x: number, z: number, r: number, extra: Collider[], avoid: [number, number, number][]) {
  if (distToPath(x, z) < 1.7 + r) return false
  for (const c of COLLIDERS) if (Math.hypot(c.x - x, c.z - z) < c.r + r + 0.3) return false
  for (const c of extra) if (Math.hypot(c.x - x, c.z - z) < c.r + r + 0.3) return false
  for (const [ax, az, ar] of avoid) if (Math.hypot(ax - x, az - z) < ar + r) return false
  return true
}

/** First free spot from a list of (side, depth) candidates in a zone's local frame. */
function pick(zone: Zone, cands: [number, number][], r: number, extra: Collider[], avoid: [number, number, number][], path = true): [number, number] | null {
  for (const [s, d] of cands) {
    const q = zoneLocal(zone, s, d)
    if (path ? freeAt(q[0], q[2], r, extra, avoid) : freeAtNoPath(q[0], q[2], r, extra, avoid)) return [q[0], q[2]]
  }
  return null
}
function freeAtNoPath(x: number, z: number, r: number, extra: Collider[], avoid: [number, number, number][]) {
  for (const c of COLLIDERS) if (Math.hypot(c.x - x, c.z - z) < c.r + r + 0.2) return false
  for (const c of extra) if (Math.hypot(c.x - x, c.z - z) < c.r + r + 0.2) return false
  for (const [ax, az, ar] of avoid) if (Math.hypot(ax - x, az - z) < ar + r) return false
  return true
}

// ================================================================== build
export function* buildTaleSteps(bk: Baker, soft: SoftTex, p: Pal, L: Layers, map: WorldMap, way: TaleInfo): Generator<void, Tale, void> {
  const extra = map.extraColliders
  const cols = flagColors(p)
  const tale: Tale = { zones: [], beacons: [], signs: [], sway: [] }
  const glow = (x: number, y: number, color: number, scale: number, alpha: number, sy = 1) => {
    const s = new Sprite(soft.glow)
    s.anchor.set(0.5)
    s.position.set(x, y)
    s.scale.set(scale, scale * sy)
    s.tint = color
    s.alpha = alpha
    s.blendMode = 'add'
    L.lights.addChild(s)
    map.cull.push({ o: s, x, y, r: 64 * Math.max(scale, scale * sy) })
    return s
  }
  const flick = (s: Sprite, amp: number, speed: number) => map.flickers.push({ s, phase: Math.random() * 10, speed, base: s.alpha, amp, x: s.x, y: s.y })
  const actor = (o: Container, x: number, y: number, r: number) => {
    o.zIndex = y
    L.actors.addChild(o)
    map.tinted.push(o)
    map.cull.push({ o, x, y: y - r * 0.6, r })
  }

  // which districts, and which days in each
  const byZone = new Map<Zone, { day: number; name: string }[]>()
  way.days.forEach((d, i) => {
    if (!d?.zone || !ZONE_CENTERS[d.zone]) return
    const list = byZone.get(d.zone) ?? []
    list.push({ day: i + 1, name: d.locationName || ZONE_INFO[d.zone].label })
    byZone.set(d.zone, list)
  })
  tale.zones = [...byZone.keys()]

  // ---------------------------------------------------------------- plaza banner over the south gate
  yield
  {
    const cloth = makeBannerCloth(bk, p, way.title || 'Frostbound', 400)
    const halfU = cloth.w / 2 / S + 0.55
    let bz = 0
    for (const z of [19, 18.5, 19.6, 18, 20.2]) {
      if (freeAtNoPath(-halfU, z, 0.4, extra, []) && freeAtNoPath(halfU, z, 0.4, extra, [])) { bz = z; break }
    }
    if (!bz) bz = 19
    const H = -176
    const posts = makeBannerPosts(bk, p, px(halfU), H)
    const x = 0, y = px(bz)
    actor(sprite(posts.baked, x, y), x, y, px(halfU) + 30)
    extra.push({ x: -halfU, z: bz, r: 0.4 }, { x: halfU, z: bz, r: 0.4 })
    for (const [lx, ly] of posts.lanterns) flick(glow(x + lx, y + ly, p.warm, 0.55, 0.9), 0.15, 8)
    const over = new Container()
    over.position.set(x, y + H + 12)
    const cs = sprite(cloth.baked)
    over.addChild(cs)
    L.over.addChild(over)
    map.cull.push({ o: over, x, y: y + H + 12 + cloth.h / 2, r: cloth.w / 2 + 40 })
    map.occluders.push({ o: over, x0: x - cloth.w / 2 - 20, x1: x + cloth.w / 2 + 20, y0: y + H, y1: y })
    tale.sway.push({ s: cs, phase: 0, amp: 0.022, speed: 0.9 })
    // bunting swags under the cloth, post to post, and a soft wash of light on the road
    const bg = new Graphics()
    const hx = px(halfU)
    pennants(bg, p, [-hx, 0], [hx, 0], 30, cols, 10)
    const bs = sprite(bk.bake(bg, 2), 0, cloth.h + 6)
    over.addChild(bs)
    tale.sway.push({ s: bs, phase: 1.7, amp: 0.03, speed: 1.3 })
    glow(x, y + H + cloth.h * 0.5 + 12, p.theme === 'dark' ? p.glow : p.warm, 3.2, 0.16, 0.35)
  }

  // ---------------------------------------------------------------- districts
  for (const [zone, rows] of byZone) {
    yield
    const [dx] = zoneDir(zone)
    const c = ZONE_CENTERS[zone]
    const dist = Math.hypot(c[0], c[2])
    const avoid: [number, number, number][] = []
    for (const q of stationPositions(zone)) avoid.push([q[0], q[2], 2.6])
    for (const q of npcPositions(zone, 5)) avoid.push([q[0], q[2], 1.6])

    // signpost + a pennant gateway across the road
    const depthBase = -Math.min(10.5, dist - PLAZA_RADIUS - 5)
    const cands: [number, number][] = []
    for (const dd of [0, 1, -1, 2, -2, 3]) for (const side of [2.35, -2.35]) cands.push([side, depthBase + dd])
    let signAt: [number, number] | null = null
    let poleAt: [number, number] | null = null
    for (const [s, d] of cands) {
      const a = zoneLocal(zone, s, d), b = zoneLocal(zone, -s, d)
      if (freeAtNoPath(a[0], a[2], 0.4, extra, avoid) && freeAtNoPath(b[0], b[2], 0.3, extra, avoid)) { signAt = [a[0], a[2]]; poleAt = [b[0], b[2]]; break }
    }
    if (signAt && poleAt) {
      // arrow planks point along the road into the district (screen-x); straight up/down roads get flat planks
      const dir: -1 | 0 | 1 = Math.abs(dx) < 0.3 ? 0 : dx > 0 ? 1 : -1
      const art = makeSignpost(bk, p, rows.slice(0, 3), dir)
      const sx = px(signAt[0]), sy = px(signAt[1])
      actor(sprite(art.baked, sx, sy), sx, sy, 150)
      extra.push({ x: signAt[0], z: signAt[1], r: 0.4 })
      flick(glow(sx + art.lantern[0], sy + art.lantern[1], p.warm, 0.5, 0.85), 0.2, 7)
      const halo = glow(sx, sy - 60, p.glow, 1.2, 0, 0.45)
      const planks = new Map<number, Pt>()
      for (const pl of art.planks) planks.set(pl.day, [sx + dir * 10, sy + pl.y])
      tale.signs.push({ zone, halo, planks })
      // the far pole + bunting, strung high across the road (over layer: you walk under it)
      const ppx = px(poleAt[0]), ppy = px(poleAt[1])
      const pg = new Graphics()
      pg.ellipse(4, -1, 9, 3.5).fill({ color: p.shadow, alpha: 0.25 })
      post(pg, p, 0, -112, 6)
      pg.circle(0, -116, 4.5).fill(cols[1]!).stroke(ol(p, 1.2))
      actor(sprite(bk.bake(pg, 2), ppx, ppy), ppx, ppy, 60)
      extra.push({ x: poleAt[0], z: poleAt[1], r: 0.3 })
      const topA: Pt = [sx, sy + art.top + 6], topB: Pt = [ppx, ppy - 112]
      const mx = (topA[0] + topB[0]) / 2, my = (topA[1] + topB[1]) / 2
      const bg = new Graphics()
      pennants(bg, p, [topA[0] - mx, topA[1] - my], [topB[0] - mx, topB[1] - my], 22, cols, 9)
      const bs = sprite(bk.bake(bg, 2), mx, my)
      L.over.addChild(bs)
      map.cull.push({ o: bs, x: mx, y: my, r: Math.hypot(topA[0] - topB[0], topA[1] - topB[1]) / 2 + 30 })
      tale.sway.push({ s: bs, phase: dist, amp: 0.025, speed: 1.1 })
    }

    // themed prop cluster
    yield
    const prop = makeProp(bk, p, zone, cols, 700 + dist * 10)
    const spot = pick(zone, [[-5, -6.5], [5, -6.5], [-6.5, -8], [6.5, -8], [-4.5, -9], [4.5, -9], [-9.5, -4], [9.5, -4], [-11, 2], [11, 2]], prop.r, extra, avoid)
    if (spot) {
      const x = px(spot[0]), y = px(spot[1])
      if (prop.decal) {
        const d = sprite(prop.decal, x, y)
        L.decal.addChild(d)
        map.cull.push({ o: d, x, y: y + 20, r: 80 })
      }
      actor(sprite(prop.baked, x, y), x, y, 100)
      extra.push({ x: spot[0], z: spot[1] - 0.1, r: prop.r })
      for (const l of prop.lights) flick(glow(x + l.x, y + l.y, l.color, l.scale, 0.85), l.flick, 6 + l.flick * 10)
      if (prop.emit) map.emitters.push({ x: x + prop.emit.x, y: y + prop.emit.y, kind: prop.emit.kind, acc: 0, rate: prop.emit.rate })
      glow(x, y + 6, p.warm, 1.6, 0.28, 0.35)
    }

    // today's beacon (dormant until it's this district's day)
    const lm = landmarkPosition(zone)
    const bx = px(lm[0]), by = px(lm[2])
    const pillar = new Sprite(soft.glow)
    pillar.anchor.set(0.5, 0.92)
    pillar.position.set(bx, by)
    pillar.blendMode = 'add'
    pillar.tint = p.glow
    pillar.alpha = 0
    pillar.scale.set(1.4, 8)
    L.lights.addChild(pillar)
    map.cull.push({ o: pillar, x: bx, y: by - 560, r: 720 })
    const pool = glow(bx, by, p.glow, 5.5, 0, 0.42)
    const crown = glow(bx, by - 400, mix(p.glow, 0xffffff, 0.4), 1.1, 0)
    map.cull[map.cull.length - 1]!.r = 260
    tale.beacons.push({ zone, x: bx, y: by, pillar, pool, crown, k: 0 })
  }
  return tale
}

/**
 * Per-frame: swaying cloth, today's sign halo and the district beacon that swells at dusk.
 * Returns the active beacon (camera px + strength) so the engine can float motes off it.
 */
export function updateTale(tale: Tale, t: number, dt: number, today: Zone | null, day: number, eve: number): { x: number; y: number; k: number } | null {
  for (const w of tale.sway) {
    if (!w.s.parent?.visible && !w.s.visible) continue
    w.s.skew.x = Math.sin(t * w.speed + w.phase) * w.amp
  }
  for (const s of tale.signs) {
    const on = s.zone === today ? s.planks.get(day) : undefined
    if (on) {
      if (s.halo.x !== on[0] || s.halo.y !== on[1]) s.halo.position.set(on[0], on[1])
      s.halo.alpha = 0.35 + 0.25 * eve + Math.sin(t * 2.4) * 0.1
    } else if (s.halo.alpha !== 0) s.halo.alpha = 0
  }
  let active: { x: number; y: number; k: number } | null = null
  const grow = 0.4 + 0.6 * Math.min(1, eve)
  for (const b of tale.beacons) {
    const want = b.zone === today ? grow : 0
    b.k += (want - b.k) * (1 - Math.exp(-dt * 1.5))
    if (b.k < 0.004) {
      if (b.pillar.alpha !== 0) { b.pillar.alpha = 0; b.pool.alpha = 0; b.crown.alpha = 0 }
      continue
    }
    const pulse = 0.85 + Math.sin(t * 1.3) * 0.1 + Math.sin(t * 3.1) * 0.05
    b.pillar.alpha = 0.32 * b.k * pulse
    b.pillar.scale.set(1.2 + b.k * 0.5, 5 + b.k * 5)
    b.pool.alpha = 0.42 * b.k * pulse
    b.crown.alpha = 0.5 * b.k * (0.7 + 0.3 * Math.sin(t * 2.2))
    b.crown.y = b.y - 64 * (5 + b.k * 5) * 0.85
    if (b.zone === today) active = { x: b.x, y: b.y, k: b.k }
  }
  return active
}

