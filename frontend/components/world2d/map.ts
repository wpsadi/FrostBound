/**
 * Frostbound 2D — the hand-composed village, built from the shared layout data so every
 * building / tree / fence sits exactly on its collider. Static art is baked once; the
 * returned handles (twinkles, emitters, clock, bonfire, ice sheen…) are animated by the engine.
 */
import { textRes } from './textres'
import { Container, Graphics, Sprite, Text } from 'pixi.js'
import {
  BONFIRE_LOGS, COLLIDERS, LANDMARK_OFFSET, PATHS, PLAZA, PLAZA_GATES, PLAZA_RADIUS, SCATTER, WORLD_RADIUS, ZONE_CENTERS,
  ZONE_INFO, ZONE_LIST, landmarkPosition, mulberry32, resolveCollision, zoneDir, zoneLocal, type Collider,
} from '@/components/three/world/layout'
import type { Zone } from '@/lib/game/schema'
import {
  drawFence, makeBench, makeBigTree, makeBonfireBase, makeCandyPole, makeClueBoard, makeCocoaCart, makeDock, makeHall, makeHouse,
  makeLamp, makeLectern, makeLog, makeMushrooms, makePines, makePresents, makeRocks, makeSnowmen, makeStall, makeStar, makeTower,
  makeOldTree, sprite, type Baker, type Pt, type SoftTex,
} from './art'
import { S, mix, shade, type Pal } from './palette'

export type Layers = { ground: Container; decal: Container; actors: Container; over: Container; lights: Container; ui: Container }
export type Twinkle = { s: Sprite; phase: number; speed: number; base: number; amp: number; x: number; y: number }
export type Emitter = { x: number; y: number; kind: 'smoke' | 'steam' | 'magic' | 'ember' | 'wisp'; acc: number; rate: number }
export type Cullable = { o: Container; x: number; y: number; r: number }
export type Occluder = { o: Container; x0: number; x1: number; y0: number; y1: number }

export type WorldMap = {
  twinkles: Twinkle[]
  flickers: Twinkle[]
  emitters: Emitter[]
  cull: Cullable[]
  tinted: Container[]
  occluders: Occluder[]
  clock: { hour: Graphics; minute: Graphics } | null
  bonfire: { x: number; y: number; flame: Graphics; glow: Sprite; floor: Sprite }
  star: { s: Sprite; glow: Sprite }
  sheen: { s: Sprite; x: number; y: number; r: number }
  zoneSigns: Map<Zone, { t: Text; beacon: Sprite }>
  extraColliders: Collider[]
  /** lit windows (their own flicker: candle-light that deepens in the evening) */
  windows: Twinkle[]
  /** window light spilling onto the snow in front of houses (alpha set by the engine with the light mood) */
  spills: Sprite[]
  /** where decorations can hang on each house (world px; door / eave points are relative to x,y) */
  houses: HouseAnchor[]
  /** the plaza tree (ornaments are added as its children so they sort + fade with it) */
  tree: { c: Container; x: number; y: number }
}
export type HouseAnchor = { x: number; y: number; w: number; door: Pt; eave: Pt[]; occl: Occluder }

export const font = { sans: 'Nunito, ui-rounded, system-ui, sans-serif', display: 'Georgia, serif' }
export function resolveFonts() {
  if (typeof document === 'undefined') return
  const cs = getComputedStyle(document.body)
  const n = cs.getPropertyValue('--font-nunito').trim()
  const f = cs.getPropertyValue('--font-fell').trim()
  const e = cs.getPropertyValue('--font-emoji').trim()
  const tail = e ? `, ${e}` : ''
  font.sans = `${n ? n + ', ' : ''}Nunito, ui-rounded, system-ui, sans-serif${tail}`
  font.display = `${f ? f + ', ' : ''}Georgia, serif${tail}`
}

const px = (u: number) => u * S

/** Synchronous build (everything at once). */
export function buildMap(bk: Baker, soft: SoftTex, p: Pal, L: Layers): WorldMap {
  const it = buildMapSteps(bk, soft, p, L)
  for (;;) { const r = it.next(); if (r.done) return r.value }
}

/**
 * The village, built as a generator: the engine runs a few steps per frame. Every random
 * draw happens in exactly the same order as a one-shot build, so the result is identical;
 * the big ground is split into in-order chunks that the Baker pre-tessellates lazily.
 */
export function* buildMapSteps(bk: Baker, soft: SoftTex, p: Pal, L: Layers): Generator<void, WorldMap, void> {
  const rnd = mulberry32(4242)
  const twinkles: Twinkle[] = []
  const flickers: Twinkle[] = []
  const emitters: Emitter[] = []
  const cull: Cullable[] = []
  const tinted: Container[] = []
  const occluders: Occluder[] = []
  const extraColliders: Collider[] = []
  const windows: Twinkle[] = []
  const houses: HouseAnchor[] = []
  const spills: Sprite[] = []
  /** a pool of window-light on the snow below a front window at (x, wallBase y) */
  const spill = (x: number, y: number, w = 1) => {
    const s = new Sprite(soft.spill)
    s.anchor.set(0.5, 0)
    s.position.set(x, y)
    s.scale.set(0.7 * w, 0.62)
    s.tint = p.windowLit
    s.alpha = 0
    s.blendMode = 'add'
    L.lights.addChild(s)
    spills.push(s)
    cull.push({ o: s, x, y: y + 30, r: 50 })
  }
  const bulbCols = p.theme === 'dark' ? [p.glow, p.accent, 0xb48cff, 0x5fe0c8, 0xff9ad5] : [p.red, p.gold, p.green, p.blue, p.accent]

  const addActor = (o: Container, x: number, y: number, r: number, z = y) => {
    o.zIndex = z
    L.actors.addChild(o)
    tinted.push(o)
    cull.push({ o, x, y: y - r * 0.6, r })
  }
  const glow = (x: number, y: number, color: number, scale: number, alpha: number, layer = L.lights, sy = 1) => {
    const s = new Sprite(soft.glow)
    s.anchor.set(0.5)
    s.position.set(x, y)
    s.scale.set(scale, scale * sy)
    s.tint = color
    s.alpha = alpha
    s.blendMode = 'add'
    layer.addChild(s)
    cull.push({ o: s, x, y, r: 64 * scale })
    return s
  }
  const flicker = (s: Sprite, amp = 0.12, speed = 7) => flickers.push({ s, phase: rnd() * 10, speed, base: s.alpha, amp, x: s.x, y: s.y })
  const winFlicker = (s: Sprite, amp = 0.12, speed = 7) => windows.push({ s, phase: rnd() * 10, speed, base: s.alpha, amp, x: s.x, y: s.y })
  const bulb = (x: number, y: number, color: number, layer: Container) => {
    const g = glow(x, y, color, 0.22, 0.9)
    twinkles.push({ s: g, phase: rnd() * 10, speed: 1.2 + rnd() * 2.2, base: 0.65, amp: 0.35, x, y })
    const dot = new Graphics().circle(0, 0, 2.6).fill(color).stroke({ width: 1, color: p.outline, alpha: 0.6 })
    dot.position.set(x, y)
    layer.addChild(dot)
    cull.push({ o: dot, x, y, r: 4 })
  }

  // ================================================================ ground
  const ALL = 1e9
  const chunk = (x: number, y: number, r: number) => {
    const g = new Graphics()
    L.ground.addChild(g)
    bk.warm(g, x, y, r)
    return g
  }
  let gnd = chunk(0, 0, ALL)
  const E = px(112)
  gnd.rect(-E, -E, E * 2, E * 2).fill(mix(p.snowShade, p.snowDeep, 0.35))
  for (let k = 0; k < 6; k++) gnd.circle(0, 0, px(WORLD_RADIUS + 6 - k * 1.3)).fill({ color: p.snow, alpha: 0.3 + k * 0.08 })
  gnd.circle(0, 0, px(WORLD_RADIUS - 2)).fill(p.snow)
  // soft mottling & wind ripples
  yield
  gnd = chunk(0, 0, ALL)
  for (let i = 0; i < 320; i++) {
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 104
    const x = Math.sin(a) * r, z = Math.cos(a) * r
    gnd.ellipse(px(x), px(z), px(1 + rnd() * 3.5), px(0.5 + rnd() * 1.2)).fill({ color: rnd() < 0.6 ? p.snowShade : 0xffffff, alpha: 0.28 })
  }
  yield
  gnd = chunk(0, 0, ALL)
  for (let i = 0; i < 260; i++) {
    const a = rnd() * Math.PI * 2, r = 15 + Math.sqrt(rnd()) * 85
    const x = px(Math.sin(a) * r), y = px(Math.cos(a) * r)
    const w = px(0.6 + rnd() * 1.2)
    gnd.moveTo(x - w, y).quadraticCurveTo(x, y - 5, x + w, y).stroke({ width: 1.5, color: p.snowShade, alpha: 0.6, cap: 'round' })
  }
  // forest floor: bluer, needle-strewn snow under the Whispering Pines
  yield
  {
    const c = ZONE_CENTERS.forest
    gnd = chunk(px(c[0]), px(c[2]), px(28))
    for (let k = 0; k < 4; k++) gnd.circle(px(c[0] + zoneDir('forest')[0] * 6), px(c[2] + zoneDir('forest')[1] * 6), px(22 - k * 4)).fill({ color: p.snowShade, alpha: 0.18 })
  }
  // trampled market square
  {
    const lm = landmarkPosition('market')
    gnd = chunk(px(lm[0]), px(lm[2]), px(12))
    for (let i = 0; i < 26; i++) gnd.ellipse(px(lm[0] + (rnd() - 0.5) * 18), px(lm[2] + (rnd() - 0.5) * 12), px(1.5 + rnd() * 2), px(0.8 + rnd())).fill({ color: p.pathEdge, alpha: 0.22 })
  }
  // paths: border pass, then fill pass, then life (pebbles, sled tracks, snow tufts)
  yield
  gnd = chunk(0, 0, ALL)
  for (const [x1, z1, x2, z2] of PATHS) gnd.moveTo(px(x1), px(z1)).lineTo(px(x2), px(z2)).stroke({ width: px(3.6), color: p.pathEdge, cap: 'round' })
  for (const [x1, z1, x2, z2] of PATHS) gnd.moveTo(px(x1), px(z1)).lineTo(px(x2), px(z2)).stroke({ width: px(2.9), color: p.path, cap: 'round' })
  yield
  gnd = chunk(0, 0, ALL)
  for (const [x1, z1, x2, z2] of PATHS) {
    const len = Math.hypot(x2 - x1, z2 - z1)
    const nx = -(z2 - z1) / len, nz = (x2 - x1) / len
    for (let t = 0; t < len; t += 0.7) {
      const k = t / len, o = (rnd() - 0.5) * 2.4
      const x = x1 + (x2 - x1) * k + nx * o, z = z1 + (z2 - z1) * k + nz * o
      if (rnd() < 0.45) gnd.ellipse(px(x), px(z), 2 + rnd() * 2, 1.4 + rnd()).fill({ color: p.pebble, alpha: 0.55 })
      if (rnd() < 0.12) gnd.ellipse(px(x), px(z), px(0.4 + rnd() * 0.6), px(0.25 + rnd() * 0.3)).fill({ color: p.snow, alpha: 0.75 })
    }
    if (len > 8) for (const s of [-0.45, 0.45]) gnd.moveTo(px(x1 + nx * s), px(z1 + nz * s)).lineTo(px(x2 + nx * s), px(z2 + nz * s)).stroke({ width: 1.4, color: p.pathEdge, alpha: 0.55 })
  }
  // plaza cobbles
  yield
  gnd = chunk(0, 0, px(PLAZA_RADIUS + 1))
  gnd.circle(0, 0, px(PLAZA_RADIUS + 0.7)).fill(p.pathEdge)
  gnd.circle(0, 0, px(PLAZA_RADIUS)).fill(p.cobbleGap)
  for (let rr = 4.9; rr < PLAZA_RADIUS - 0.3; rr += 0.95) {
    if (rr > 9.5 && rr < 10.5) { yield; gnd = chunk(0, 0, px(PLAZA_RADIUS + 1)) }
    const n = Math.floor((Math.PI * 2 * rr) / 1.05)
    const off = rnd() * Math.PI
    for (let i = 0; i < n; i++) {
      const a0 = off + (i / n) * Math.PI * 2 + 0.03, a1 = off + ((i + 1) / n) * Math.PI * 2 - 0.03
      const am = (a0 + a1) / 2
      const r0 = rr - 0.4, r1 = rr + 0.4
      const pts = [
        Math.sin(a0) * r0, Math.cos(a0) * r0, Math.sin(am) * (r0 - 0.03), Math.cos(am) * (r0 - 0.03), Math.sin(a1) * r0, Math.cos(a1) * r0,
        Math.sin(a1) * r1, Math.cos(a1) * r1, Math.sin(am) * (r1 + 0.03), Math.cos(am) * (r1 + 0.03), Math.sin(a0) * r1, Math.cos(a0) * r1,
      ].map(px)
      const v = rnd()
      gnd.poly(pts, true).fill(v < 0.2 ? p.cobbleDark : v > 0.85 ? p.cobbleLight : p.cobble)
      if (rnd() < 0.3) gnd.circle(px(Math.sin(am) * rr), px(Math.cos(am) * rr) - 2, 3 + rnd() * 3).fill({ color: p.snow, alpha: 0.55 })
    }
  }
  // wayfinding mosaic: a pale spoke pointing at each district
  yield
  gnd = chunk(0, 0, px(PLAZA_RADIUS + 1))
  for (const zn of ZONE_LIST) {
    const [dx, dz] = zoneDir(zn)
    const tx = dz, tz = -dx
    gnd.poly([dx * 5, dz * 5, dx * 8 + tx * 0.7, dz * 8 + tz * 0.7, dx * 12.6, dz * 12.6, dx * 8 - tx * 0.7, dz * 8 - tz * 0.7].map(px), true)
      .fill({ color: p.theme === 'dark' ? mix(p.cobbleLight, p.glow, 0.25) : p.cobbleLight }).stroke({ width: 2, color: p.cobbleGap })
  }
  gnd.circle(0, 0, px(4.85)).stroke({ width: 5, color: p.theme === 'dark' ? mix(p.gold, p.glow, 0.5) : p.gold, alpha: 0.8 })
  // drifted snow on the plaza rim
  for (let i = 0; i < 40; i++) {
    const a = rnd() * Math.PI * 2
    gnd.ellipse(px(Math.sin(a) * (PLAZA_RADIUS - 0.2)), px(Math.cos(a) * (PLAZA_RADIUS - 0.2)), px(0.8 + rnd() * 1.4), px(0.4 + rnd() * 0.5)).fill({ color: p.snow, alpha: 0.85 })
  }
  // bonfire: packed, warm, ash-dusted snow
  {
    const [vx, , vz] = PLAZA.voteCircle
    gnd.circle(px(vx), px(vz), px(4.6)).fill({ color: p.pathEdge, alpha: 0.6 })
    gnd.circle(px(vx), px(vz), px(2.2)).fill({ color: shade(p.pathEdge, 0.8), alpha: 0.6 })
  }
  // Glimmer Lake: rim, ice, deep patches, cracks, skate loops
  const lake = landmarkPosition('lake')
  const lr = 8.4
  yield
  gnd = chunk(px(lake[0]), px(lake[2]), px(lr + 1))
  {
    const cx = px(lake[0]), cy = px(lake[2])
    gnd.circle(cx, cy, px(lr + 0.7)).fill(p.snowShade)
    gnd.circle(cx, cy, px(lr)).fill(p.ice).stroke({ width: 3, color: shade(p.iceDeep, 0.9) })
    gnd.ellipse(cx + px(1.5), cy + px(1), px(lr * 0.62), px(lr * 0.45)).fill({ color: p.iceDeep, alpha: 0.35 })
    gnd.ellipse(cx - px(2.5), cy - px(2), px(2.2), px(1.4)).fill({ color: p.iceDeep, alpha: 0.3 })
    for (let k = 0; k < 7; k++) {
      let x = cx + (rnd() - 0.5) * px(lr), y = cy + (rnd() - 0.5) * px(lr)
      gnd.moveTo(x, y)
      for (let s = 0; s < 4; s++) { x += (rnd() - 0.5) * 60; y += (rnd() - 0.5) * 60; if (Math.hypot(x - cx, y - cy) < px(lr - 0.4)) gnd.lineTo(x, y) }
      gnd.stroke({ width: 1.3, color: p.iceShine, alpha: 0.6 })
    }
    gnd.ellipse(cx - px(1.8), cy + px(0.5), px(3.2), px(1.6)).stroke({ width: 1.5, color: 0xffffff, alpha: 0.4 })
    gnd.ellipse(cx + px(2.6), cy - px(0.4), px(2.4), px(1.9)).stroke({ width: 1.5, color: 0xffffff, alpha: 0.35 })
    gnd.ellipse(cx + px(0.6), cy + px(3.6), px(4.2), px(1.1)).stroke({ width: 1.2, color: 0xffffff, alpha: 0.3 })
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2
      gnd.ellipse(cx + Math.sin(a) * px(lr + 0.3), cy + Math.cos(a) * px(lr + 0.3), px(0.9 + rnd()), px(0.45)).fill(p.snow)
    }
  }
  // snow drifts (soft mounds with a shaded underside)
  yield
  gnd = chunk(0, 0, ALL)
  for (const d of SCATTER.drifts) {
    const x = px(d.x), y = px(d.z), rx = px(1.1 * d.s), ry = px(0.45 * d.s)
    gnd.ellipse(x + 3, y + 4, rx, ry).fill({ color: p.snowDeep, alpha: 0.45 })
    gnd.ellipse(x, y, rx, ry).fill(p.snow)
    gnd.ellipse(x - rx * 0.25, y - ry * 0.3, rx * 0.5, ry * 0.4).fill({ color: 0xffffff, alpha: 0.6 })
  }
  // glitter
  for (let i = 0; i < 900; i++) {
    if (i % 300 === 0) { yield; gnd = chunk(0, 0, px(70)) }
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 70
    gnd.circle(px(Math.sin(a) * r), px(Math.cos(a) * r), 0.8 + rnd() * 1.1).fill({ color: p.sparkle, alpha: 0.6 + rnd() * 0.4 })
  }
  yield

  // ================================================================ ice sheen (masked, animated by the engine)
  const sheenC = new Container()
  const mask = new Graphics().circle(px(lake[0]), px(lake[2]), px(lr - 0.15)).fill(0xffffff)
  const sheenS = new Sprite(soft.sheen)
  sheenS.anchor.set(0.5)
  sheenS.scale.set(px(lr * 2.6) / 256, px(lr * 2.6) / 64 * 0.35)
  sheenS.rotation = -0.6
  sheenS.alpha = p.theme === 'dark' ? 0.55 : 0.75
  sheenS.tint = p.iceShine
  sheenC.addChild(mask, sheenS)
  sheenS.mask = mask
  L.decal.addChild(sheenC)
  for (let i = 0; i < 14; i++) {
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * (lr - 1)
    const x = px(lake[0] + Math.sin(a) * r), y = px(lake[2] + Math.cos(a) * r)
    const s = new Sprite(soft.spark)
    s.anchor.set(0.5)
    s.position.set(x, y)
    s.scale.set(0.45 + rnd() * 0.4)
    s.tint = p.iceShine
    s.blendMode = 'add'
    L.lights.addChild(s)
    cull.push({ o: s, x, y, r: 16 })
    twinkles.push({ s, phase: rnd() * 10, speed: 0.6 + rnd() * 0.8, base: 0.25, amp: 0.75, x, y })
  }

  // ================================================================ trees
  yield
  const pines = makePines(bk, p)
  for (const t of SCATTER.trees) {
    const v = Math.min(pines.length - 1, Math.floor(t.tint * pines.length))
    const s = sprite(pines[v]!, px(t.x), px(t.z), t.s)
    addActor(s, s.x, s.y, 60 * t.s)
  }

  // ================================================================ houses
  const houseOccl = (o: Container, x: number, y: number, w: number, h: number) => occluders.push({ o, x0: x - w / 2, x1: x + w / 2, y0: y - h, y1: y })
  for (let i = 0; i < SCATTER.houses.length; i++) {
    const h = SCATTER.houses[i]!
    if (i % 4 === 3) yield
    const r = Math.max(h.w, h.d) * 0.62
    const art = makeHouse(bk, p, { W: px(h.w * 1.02), Hw: px(1.5 + h.h * 0.3), Hr: px(1.1 + h.d * 0.22), wall: p.houseTint(h.color), roof: p.roofTint(h.roof), seed: 900 + i })
    const x = px(h.x), y = px(h.z + r * 0.45)
    const s = sprite(art.baked, x, y)
    addActor(s, x, y, px(r) * 1.6)
    houseOccl(s, x, y, px(h.w), px(4.6))
    houses.push({ x, y, w: px(h.w), door: art.door, eave: art.eave, occl: occluders[occluders.length - 1]! })
    houseExtras(art, x, y)
  }
  yield
  function houseExtras(art: { chimney: Pt | null; windows: Pt[]; eave: Pt[]; lanterns: Pt[] }, x: number, y: number, scale = 1) {
    if (art.chimney) emitters.push({ x: x + art.chimney[0] * scale, y: y + art.chimney[1] * scale, kind: 'smoke', acc: rnd(), rate: 1.6 })
    for (const [wx, wy] of art.windows) {
      winFlicker(glow(x + wx * scale, y + wy * scale, p.windowLit, 0.55, 0.7), 0.1, 3)
      // ground-floor windows throw their light out onto the snow (the attic one is too high)
      if (wy > -110 * scale && wy < 0 && Math.abs(wx) > 1) spill(x + wx * scale, y - 2, scale)
    }
    for (const [lx, ly] of art.lanterns) flicker(glow(x + lx * scale, y + ly * scale, p.warm, 0.45, 0.85), 0.15, 9)
    // warm light spilling onto the snow in front of the house
    glow(x, y + 10, p.windowLit, 1.6, 0.35, L.lights, 0.32)
    art.eave.forEach(([ex, ey], k) => { if (k % 2 === 0) bulb(x + ex * scale, y + ey * scale, bulbCols[k % bulbCols.length]!, L.over) })
  }

  // ================================================================ landmarks
  // Hearthside Cottage (composite chalet with woodshed + stable wings)
  {
    const lm = landmarkPosition('cottage')
    const art = makeHouse(bk, p, { W: px(6.4), Hw: px(3.1), Hr: px(2.6), wall: p.houseTint('#b5523b'), roof: p.roofTint('#4a3328'), seed: 77, wings: true, porch: true, big: true })
    const x = px(lm[0]), y = px(lm[2] + 4.6)
    const s = sprite(art.baked, x, y)
    addActor(s, x, y, px(7))
    houseOccl(s, x, y, px(11), px(6.4))
    houses.push({ x, y, w: px(6.4), door: art.door, eave: art.eave, occl: occluders[occluders.length - 1]! })
    houseExtras(art, x, y)
    const [tx, tz] = [lm[0], lm[2]]
    extraColliders.push({ x: tx - 4.6, z: tz + 2.2, r: 1.5 }, { x: tx + 4.6, z: tz + 2.2, r: 1.5 })
  }
  yield
  // Twinkle Market
  {
    const spots = [-6.5, 0, 6.5].map((sd, i) => ({ p: zoneLocal('market', sd, LANDMARK_OFFSET.market + (sd === 0 ? 1.2 : 0)), i }))
    for (const { p: sp, i } of spots) {
      const art = makeStall(bk, p, i)
      const x = px(sp[0]), y = px(sp[2] + 1.0)
      addActor(sprite(art.baked, x, y), x, y, px(2.6))
      for (const [lx, ly] of art.lanterns) flicker(glow(x + lx, y + ly, p.warm, 0.4, 0.9), 0.15, 8)
      glow(x, y + 8, p.warm, 1.3, 0.3, L.lights, 0.35)
    }
    const cp = zoneLocal('market', 3.3, LANDMARK_OFFSET.market - 2.6)
    const cart = makeCocoaCart(bk, p)
    const x = px(cp[0]), y = px(cp[2] + 0.6)
    addActor(sprite(cart.baked, x, y), x, y, px(1.5))
    emitters.push({ x: x + cart.steam[0], y: y + cart.steam[1], kind: 'steam', acc: 0, rate: 3 })
  }
  yield
  // Whispering Pines: the ancient lantern tree + fairy ring
  {
    const lm = landmarkPosition('forest')
    const art = makeOldTree(bk, p)
    const x = px(lm[0]), y = px(lm[2] + 1.3)
    const s = sprite(art.baked, x, y)
    addActor(s, x, y, px(5))
    occluders.push({ o: s, x0: x - px(3.4), x1: x + px(3.4), y0: y - px(8.5), y1: y - px(0.5) })
    for (const [lx, ly] of art.lanterns) flicker(glow(x + lx, y + ly, p.theme === 'dark' ? p.glow : p.warm, 0.4, 0.85), 0.25, 5)
    flicker(glow(x + art.hollow[0], y + art.hollow[1], p.theme === 'dark' ? p.glow : p.windowLit, 0.6, 0.8), 0.3, 2)
    emitters.push({ x, y: y - px(2), kind: 'wisp', acc: 0, rate: p.theme === 'dark' ? 1.4 : 0.6 })
  }
  const mush = makeMushrooms(bk, p)
  SCATTER.mushrooms.forEach((m, i) => {
    const s = sprite(mush[i % 2]!, px(m.x), px(m.z), m.s)
    addActor(s, s.x, s.y, 12)
    if (i < 16 && p.theme === 'dark') {
      const gl = glow(px(m.x), px(m.z) - 8, p.mushroom, 0.25, 0.6)
      twinkles.push({ s: gl, phase: i * 0.4, speed: 0.8, base: 0.45, amp: 0.3, x: gl.x, y: gl.y })
    }
  })
  yield
  // Old Clock Tower (with real-time hands)
  let clock: WorldMap['clock'] = null
  {
    const lm = landmarkPosition('tower')
    const art = makeTower(bk, p)
    const x = px(lm[0]), y = px(lm[2] + 1.7)
    const c = new Container()
    c.addChild(sprite(art.baked))
    const hour = new Graphics().roundRect(-2.5, -20, 5, 22, 2).fill(p.outline)
    const minute = new Graphics().roundRect(-1.6, -29, 3.2, 31, 1.5).fill(p.outline)
    const pin = new Graphics().circle(0, 0, 3.5).fill(p.gold)
    for (const h of [hour, minute, pin]) { h.position.set(art.clock[0], art.clock[1]); c.addChild(h) }
    c.position.set(x, y)
    addActor(c, x, y, px(7))
    occluders.push({ o: c, x0: x - px(2.6), x1: x + px(2.6), y0: y - px(16), y1: y - px(0.5) })
    clock = { hour, minute }
    for (const [wx, wy] of art.windows) winFlicker(glow(x + wx, y + wy, p.windowLit, 0.45, 0.75), 0.1, 3)
    const face = glow(x + art.clock[0], y + art.clock[1], p.windowLit, 0.9, 0.35)
    flicker(face, 0.05, 1)
  }
  yield
  // Lantern Hall
  {
    const lm = landmarkPosition('hall')
    const art = makeHall(bk, p)
    const x = px(lm[0]), y = px(lm[2] + 0.5 + 1.8)
    const s = sprite(art.baked, x, y)
    addActor(s, x, y, px(11))
    houseOccl(s, x, y, px(20.6), px(7))
    for (const [wx, wy] of art.windows) {
      winFlicker(glow(x + wx, y + wy, p.windowLit, 0.65, 0.65), 0.08, 2)
      if (wy > -px(4) && Math.abs(wx) > 1) spill(x + wx, y - 2, 1.2)
    }
    for (const [lx, ly] of art.lanterns) {
      const g = new Graphics().roundRect(-5, -6, 10, 13, 4).fill(p.windowLit).stroke({ width: 1.3, color: p.outline })
      g.position.set(x + lx, y + ly)
      L.over.addChild(g)
      cull.push({ o: g, x: g.x, y: g.y, r: 10 })
      flicker(glow(x + lx, y + ly, p.warm, 0.5, 0.9), 0.15, 8)
    }
    art.eave.forEach(([ex, ey], k) => bulb(x + ex, y + ey, bulbCols[k % bulbCols.length]!, L.over))
    glow(x, y + 16, p.windowLit, 3.2, 0.3, L.lights, 0.3)
  }
  // Glimmer Lake dock
  {
    const dp = zoneLocal('lake', 0, LANDMARK_OFFSET.lake + 8.8)
    const s = sprite(makeDock(bk, p), px(dp[0]), px(dp[2] + 0.4))
    addActor(s, s.x, s.y, px(2))
  }

  yield
  // ================================================================ plaza: tree, presents, bonfire, board, book
  const big = makeBigTree(bk, p)
  const treeC = new Container()
  treeC.addChild(sprite(big.baked))
  const tY = px(1.8)
  treeC.position.set(0, tY)
  addActor(treeC, 0, tY, px(7))
  occluders.push({ o: treeC, x0: -px(4.4), x1: px(4.4), y0: tY - px(12), y1: tY - px(1.2) })
  big.bulbs.forEach(([bx, by], k) => {
    const c = bulbCols[k % bulbCols.length]!
    const d = new Graphics().circle(0, 0, 3.6).fill(c).stroke({ width: 1, color: p.outline, alpha: 0.6 })
    d.position.set(bx, by)
    treeC.addChild(d)
    const g = glow(bx, tY + by, c, 0.3, 0.9)
    twinkles.push({ s: g, phase: k * 0.7, speed: 1.4 + (k % 3) * 0.6, base: 0.6, amp: 0.4, x: g.x, y: g.y })
  })
  const starTex = makeStar(bk, p)
  const star = sprite(starTex, 0, big.topY - 4)
  treeC.addChild(star)
  const starGlow = glow(0, tY + big.topY - 4, p.theme === 'dark' ? p.glow : p.gold, 1.1, 0.9)
  glow(0, tY - px(4), p.theme === 'dark' ? p.glow : p.warm, 4.5, 0.22, L.lights, 0.8)
  const presents = makePresents(bk, p)
  SCATTER.presents.forEach((pr, i) => {
    const s = sprite(presents[i % presents.length]!, px(pr.x), px(pr.z), 0.7 + pr.s * 0.8)
    addActor(s, s.x, s.y, 20)
  })
  yield
  // bonfire
  const [vx, , vz] = PLAZA.voteCircle
  const bx = px(vx), by = px(vz)
  const bfBase = sprite(makeBonfireBase(bk, p), bx, by)
  addActor(bfBase, bx, by, 48)
  const flame = new Graphics()
  flame.position.set(bx, by - 8)
  flame.zIndex = by + 1
  L.actors.addChild(flame)
  const fireGlow = glow(bx, by - 26, p.fire, 2.2, 0.85)
  const fireFloor = glow(bx, by + 4, p.fire, 3.4, 0.45, L.lights, 0.45)
  emitters.push({ x: bx, y: by - 30, kind: 'ember', acc: 0, rate: 7 })
  emitters.push({ x: bx, y: by - 50, kind: 'smoke', acc: 0, rate: 1.2 })
  const logTex = makeLog(bk, p)
  for (const [lx, lz, yaw] of BONFIRE_LOGS) {
    const s = sprite(logTex, px(lx), px(lz))
    s.rotation = -(yaw - Math.PI / 2)
    // keep the log readable (never upside down)
    if (Math.cos(s.rotation) < 0) s.rotation += Math.PI
    addActor(s, s.x, s.y, 36)
  }
  // clue board
  {
    const [cx, , cz] = PLAZA.clueBoard
    const art = makeClueBoard(bk, p)
    const x = px(cx), y = px(cz + 0.7)
    addActor(sprite(art.baked, x, y), x, y, 60)
    flicker(glow(x + art.lantern[0], y + art.lantern[1], p.warm, 0.45, 0.8), 0.12, 6)
  }
  // storybook lectern
  {
    const [sx, , sz] = PLAZA.storyBook
    const art = makeLectern(bk, p)
    const x = px(sx), y = px(sz + 0.5)
    addActor(sprite(art.baked, x, y), x, y, 40)
    flicker(glow(x + art.page[0], y + art.page[1], p.glow, 0.7, 0.8), 0.2, 1.6)
    emitters.push({ x: x + art.page[0], y: y + art.page[1], kind: 'magic', acc: 0, rate: 2.2 })
  }

  yield
  // ================================================================ lamps, gates & garlands, benches, rocks, snowmen, fences
  const lamp = makeLamp(bk, p)
  for (const l of SCATTER.lamps) {
    const x = px(l.x), y = px(l.z)
    addActor(sprite(lamp.baked, x, y), x, y, 60)
    flicker(glow(x + lamp.light[0], y + lamp.light[1], p.warm, 0.7, 0.9), 0.08, 11)
    glow(x, y + 2, p.warm, 1.2, 0.4, L.lights, 0.45)
  }
  const pole = makeCandyPole(bk, p)
  const tops: Pt[] = []
  for (const [gx, gz] of PLAZA_GATES) {
    const x = px(gx), y = px(gz)
    addActor(sprite(pole.baked, x, y), x, y, 60)
    tops.push([x + pole.top[0], y + pole.top[1]])
  }
  const wire = new Graphics()
  const swag = (a: Pt, b: Pt, sag: number, n: number) => {
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2 + sag
    wire.moveTo(a[0], a[1]).quadraticCurveTo(mx, my, b[0], b[1]).stroke({ width: 1.6, color: p.outline, alpha: 0.7 })
    for (let k = 1; k < n; k++) {
      const t = k / n
      const x = (1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * mx + t * t * b[0]
      const y = (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * my + t * t * b[1]
      bulb(x, y, bulbCols[(k + Math.round(a[0])) % bulbCols.length]!, L.over)
    }
  }
  for (let i = 0; i < tops.length; i += 2) swag(tops[i]!, tops[i + 1]!, 26, 7)
  // rim swags: connect each gate to the next one around the plaza
  for (let i = 0; i < tops.length; i += 2) {
    const a = tops[i]!, cands = [tops[(i + 2) % tops.length]!, tops[(i + 3) % tops.length]!]
    const b = Math.hypot(cands[0][0] - a[0], cands[0][1] - a[1]) < Math.hypot(cands[1][0] - a[0], cands[1][1] - a[1]) ? cands[0] : cands[1]
    const other = tops[i + 1]!
    const bb = Math.hypot(b[0] - other[0], b[1] - other[1]) < Math.hypot(b[0] - a[0], b[1] - a[1]) ? other : a
    swag(bb, b, 60, 12)
  }
  L.over.addChildAt(wire, 0)

  yield
  const bench = makeBench(bk, p)
  for (let k = 0; k < 6; k++) for (const da of [-9, 9]) {
    const a = ((30 + k * 60 + da) * Math.PI) / 180
    const bxw = Math.sin(a) * 16.8, bzw = Math.cos(a) * 16.8
    if (COLLIDERS.some((c) => Math.hypot(c.x - bxw, c.z - bzw) < c.r + 1.6)) continue
    const s = sprite(bench, px(bxw), px(bzw))
    addActor(s, s.x, s.y, 36)
    extraColliders.push({ x: bxw, z: bzw - 0.2, r: 0.75 })
  }
  const rocks = makeRocks(bk, p)
  SCATTER.rocks.forEach((r, i) => {
    const s = sprite(rocks[i % rocks.length]!, px(r.x), px(r.z), r.s)
    addActor(s, s.x, s.y, 30 * r.s)
  })
  const snowmen = makeSnowmen(bk, p)
  SCATTER.snowmen.forEach((m, i) => {
    const s = sprite(snowmen[i % snowmen.length]!, px(m.x), px(m.z), m.s)
    addActor(s, s.x, s.y, 50)
  })
  for (const f of SCATTER.fences) {
    for (let i = 0; i < f.length - 1; i++) {
      const [x1, z1] = f[i]!, [x2, z2] = f[i + 1]!
      const g = new Graphics()
      drawFence(g, p, px(x1), px(z1), px(x2), px(z2))
      addActor(g, px((x1 + x2) / 2), Math.max(px(z1), px(z2)), px(Math.hypot(x2 - x1, z2 - z1)) / 2 + 30)
    }
  }

  yield
  // ================================================================ ambient twinkles in the snow
  for (let i = 0; i < 150; i++) {
    const a = rnd() * Math.PI * 2, r = 5 + Math.sqrt(rnd()) * 55
    const x = px(Math.sin(a) * r), y = px(Math.cos(a) * r)
    const s = new Sprite(soft.spark)
    s.anchor.set(0.5)
    s.position.set(x, y)
    s.scale.set(0.3 + rnd() * 0.3)
    s.tint = p.theme === 'dark' ? mix(p.glow, 0xffffff, 0.5) : 0xffffff
    s.blendMode = 'add'
    L.lights.addChild(s)
    cull.push({ o: s, x, y, r: 10 })
    twinkles.push({ s, phase: rnd() * 20, speed: 0.4 + rnd() * 0.6, base: 0, amp: 1, x, y })
  }

  yield
  // ================================================================ zone signs (floating map labels + "today" beacon)
  const zoneSigns = new Map<Zone, { t: Text; beacon: Sprite }>()
  for (const zn of ZONE_LIST) {
    const c = ZONE_CENTERS[zn]
    const [dx, dz] = zoneDir(zn)
    const x = px(c[0] - dx * 7.5), y = px(c[2] - dz * 7.5)
    const info = ZONE_INFO[zn]
    const t = new Text({
      text: `${info.emoji} ${info.label}`,
      style: {
        fontFamily: font.display, fontSize: 17, fontStyle: 'italic', fill: p.text,
        stroke: { color: p.textStroke, width: 4, join: 'round' },
        dropShadow: { color: 0x000000, alpha: 0.35, blur: 3, distance: 2, angle: Math.PI / 2 },
      },
      resolution: textRes(),
    })
    t.anchor.set(0.5)
    t.position.set(x, y)
    t.alpha = 0.85
    L.ui.addChild(t)
    const lmk = landmarkPosition(zn)
    const beacon = glow(px(lmk[0]), px(lmk[2]), p.glow, 5, 0, L.lights, 0.6)
    zoneSigns.set(zn, { t, beacon })
  }

  return {
    twinkles, flickers, emitters, cull, tinted, occluders, clock,
    bonfire: { x: bx, y: by, flame, glow: fireGlow, floor: fireFloor },
    star: { s: star, glow: starGlow },
    sheen: { s: sheenS, x: px(lake[0]), y: px(lake[2]), r: px(lr) },
    zoneSigns,
    extraColliders,
    windows,
    spills,
    houses,
    tree: { c: treeC, x: 0, y: tY },
  }
}

/** resolveCollision from the shared layout + our 2D-only extras (benches, chalet wings). */
export function collide2d(x: number, z: number, r: number, extra: Collider[]): [number, number] {
  let [nx, nz] = resolveCollision(x, z, r)
  for (const c of extra) {
    const dx = nx - c.x, dz = nz - c.z
    const min = c.r + r
    const d2 = dx * dx + dz * dz
    if (d2 >= min * min) continue
    const d = Math.sqrt(d2)
    if (d < 1e-5) nx = c.x + min
    else { nx = c.x + (dx / d) * min; nz = c.z + (dz / d) * min }
  }
  return [nx, nz]
}

/** Redraw the bonfire flames (cheap: a handful of shapes per frame). */
export function drawFlame(g: Graphics, p: Pal, t: number, boost: number) {
  g.clear()
  const layers: [number, number, number][] = [[1, p.fire, 0.95], [0.7, mix(p.fire, p.fireHot, 0.5), 1], [0.42, p.fireHot, 1]]
  for (const [k, color, alpha] of layers) {
    const h = (44 + Math.sin(t * 9) * 5 + Math.sin(t * 13.7) * 3) * k * boost
    const w = 22 * k
    const sway = Math.sin(t * 5.3) * 4 * k
    g.moveTo(-w, 0).quadraticCurveTo(-w * 1.1, -h * 0.45, sway - w * 0.2, -h * 0.75).quadraticCurveTo(sway, -h * 1.05, sway + w * 0.15, -h)
      .quadraticCurveTo(w * 0.5 + sway * 0.5, -h * 0.6, w * 0.9, -h * 0.35).quadraticCurveTo(w * 1.1, -h * 0.1, w, 0).closePath().fill({ color, alpha })
  }
  for (let i = 0; i < 3; i++) {
    const a = t * (3 + i) + i * 2
    const tx = Math.sin(a) * 12, ty = -30 - ((t * 40 + i * 17) % 30)
    g.ellipse(tx, ty, 4, 7).fill({ color: p.fireHot, alpha: 0.7 })
  }
}
