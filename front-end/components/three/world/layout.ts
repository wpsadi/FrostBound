/**
 * Frostbound village layout — pure data, no React / three.
 * Everything here is deterministic so that the server, the minimap, the player
 * controller and the renderer all agree on where things are.
 *
 * Conventions: y is up, ground is y=0 inside the playable disc.
 * Angles: a zone at angle `a` (deg) sits at (sin a, cos a) * dist.
 */
import type { Zone } from '@/lib/game/schema'

export type Vec3 = [number, number, number]
export type Collider = { x: number; z: number; r: number }

export const WORLD_RADIUS = 60
export const ZONE_LIST: Zone[] = ['hall', 'market', 'cottage', 'lake', 'forest', 'tower']

const ZONE_ANGLE_DEG: Record<Zone, number> = { lake: 0, cottage: 60, market: 120, hall: 180, tower: 240, forest: 300 }
const ZONE_DIST: Record<Zone, number> = { lake: 37, cottage: 35, market: 35, hall: 37, tower: 35, forest: 38 }

/** How far behind the zone center (away from the plaza) the big landmark sits. */
export const LANDMARK_OFFSET: Record<Zone, number> = { cottage: 7.5, market: 7, forest: 8, lake: 10.5, tower: 7.5, hall: 8.5 }

export const ZONE_INFO: Record<Zone, { label: string; emoji: string }> = {
  cottage: { label: 'Hearthside Cottage', emoji: '🏡' },
  market: { label: 'Twinkle Market', emoji: '🎪' },
  forest: { label: 'Whispering Pines', emoji: '🌲' },
  lake: { label: 'Glimmer Lake', emoji: '⛸️' },
  tower: { label: 'Old Clock Tower', emoji: '🕰️' },
  hall: { label: 'Lantern Hall', emoji: '🏛️' },
}

const rad = (d: number) => (d * Math.PI) / 180

/** Unit vector from the plaza towards the zone (x,z). */
export function zoneDir(zone: Zone): [number, number] {
  const a = rad(ZONE_ANGLE_DEG[zone])
  return [Math.sin(a), Math.cos(a)]
}
/** Unit vector perpendicular to zoneDir (x,z) — "left/right" when facing the landmark. */
export function zoneTangent(zone: Zone): [number, number] {
  const a = rad(ZONE_ANGLE_DEG[zone])
  return [Math.cos(a), -Math.sin(a)]
}
/** Y rotation that makes an object's local +Z face the plaza. */
export function zoneYaw(zone: Zone): number {
  const [dx, dz] = zoneDir(zone)
  return Math.atan2(-dx, -dz)
}
/** Y rotation so that local +Z faces from (x,z) towards (tx,tz). */
export function yawTowards(x: number, z: number, tx = 0, tz = 0): number {
  return Math.atan2(tx - x, tz - z)
}

function zoneCenter(zone: Zone): Vec3 {
  const [dx, dz] = zoneDir(zone)
  const d = ZONE_DIST[zone]
  return [dx * d, 0, dz * d]
}

export const ZONE_CENTERS: Record<Zone, Vec3> = {
  cottage: zoneCenter('cottage'),
  market: zoneCenter('market'),
  forest: zoneCenter('forest'),
  lake: zoneCenter('lake'),
  tower: zoneCenter('tower'),
  hall: zoneCenter('hall'),
}

/** Point in a zone's local frame: `side` along tangent, `depth` away from the plaza. */
export function zoneLocal(zone: Zone, side: number, depth: number, y = 0): Vec3 {
  const c = ZONE_CENTERS[zone]
  const [dx, dz] = zoneDir(zone)
  const [tx, tz] = zoneTangent(zone)
  return [c[0] + tx * side + dx * depth, y, c[2] + tz * side + dz * depth]
}

export function landmarkPosition(zone: Zone): Vec3 {
  return zoneLocal(zone, 0, LANDMARK_OFFSET[zone])
}

/** 3 activity stations in a gentle arc in front of the landmark. */
export function stationPositions(zone: Zone): Vec3[] {
  return [-1, 0, 1].map((k) => zoneLocal(zone, k * 5.4, -1.6 + Math.abs(k) * 1.3))
}

/** NPC spots flanking the landmark, alternating left/right and stepping outward. */
export function npcPositions(zone: Zone, count: number): Vec3[] {
  const out: Vec3[] = []
  for (let i = 0; i < count; i++) {
    const side = i % 2 === 0 ? 1 : -1
    const k = Math.floor(i / 2)
    const phi = 0.22 + k * 0.42
    const r = 9 + k * 1.6
    out.push(zoneLocal(zone, side * r * Math.cos(phi), r * Math.sin(phi) - 0.5))
  }
  return out
}

const polar = (deg: number, r: number): Vec3 => [Math.sin(rad(deg)) * r, 0, Math.cos(rad(deg)) * r]

export const PLAZA_RADIUS = 14
export const PLAZA: { spawn: Vec3[]; voteCircle: Vec3; clueBoard: Vec3; storyBook: Vec3; tree: Vec3 } = {
  spawn: [0, 60, 120, 180, 240, 300].map((a) => polar(a, 7.5)),
  voteCircle: polar(150, 11.5),
  clueBoard: polar(270, 11.5),
  storyBook: polar(30, 10.5),
  tree: [0, 0, 0],
}
export const RING_ROAD_RADIUS = 22
/** Pairs of light-garland poles forming a gateway over each path leaving the plaza. */
export const PLAZA_GATES: [number, number][] = (() => {
  const out: [number, number][] = []
  for (const zn of ZONE_LIST) {
    const [dx, dz] = (() => { const a = rad(ZONE_ANGLE_DEG[zn]); return [Math.sin(a), Math.cos(a)] })()
    const tx = dz, tz = -dx
    const r = PLAZA_RADIUS + 0.8
    out.push([dx * r + tx * 2.6, dz * r + tz * 2.6], [dx * r - tx * 2.6, dz * r - tz * 2.6])
  }
  return out
})()

// ---------------------------------------------------------------- noise / terrain
function hash2(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123
  return s - Math.floor(s)
}
function vnoise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z)
  const fx = x - ix, fz = z - iz
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz)
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1)
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz
}
/** Terrain height. Flat (0) in the playable area, rolling hills beyond. */
export function groundHeight(x: number, z: number): number {
  const r = Math.hypot(x, z)
  const edge = Math.min(1, Math.max(0, (r - (WORLD_RADIUS - 2)) / 45))
  if (edge <= 0) return 0
  const e = edge * edge * (3 - 2 * edge)
  const n = vnoise(x * 0.06, z * 0.06) * 0.7 + vnoise(x * 0.17, z * 0.17) * 0.3
  return e * (6 + n * 16)
}

// ---------------------------------------------------------------- seeded rng
export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---------------------------------------------------------------- paths
export type Segment = [number, number, number, number] // x1,z1,x2,z2
export const PATHS: Segment[] = (() => {
  const segs: Segment[] = []
  for (const z of ZONE_LIST) {
    const c = ZONE_CENTERS[z]
    const [dx, dz] = zoneDir(z)
    segs.push([dx * (PLAZA_RADIUS - 1), dz * (PLAZA_RADIUS - 1), c[0], c[2]])
  }
  const n = 48
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2
    segs.push([Math.sin(a0) * RING_ROAD_RADIUS, Math.cos(a0) * RING_ROAD_RADIUS, Math.sin(a1) * RING_ROAD_RADIUS, Math.cos(a1) * RING_ROAD_RADIUS])
  }
  return segs
})()

export function distToSegment(px: number, pz: number, s: Segment): number {
  const [x1, z1, x2, z2] = s
  const vx = x2 - x1, vz = z2 - z1
  const l2 = vx * vx + vz * vz
  let t = l2 > 0 ? ((px - x1) * vx + (pz - z1) * vz) / l2 : 0
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(px - (x1 + vx * t), pz - (z1 + vz * t))
}
export function distToPath(x: number, z: number): number {
  let m = Infinity
  for (const s of PATHS) {
    const d = distToSegment(x, z, s)
    if (d < m) m = d
  }
  return m
}

// ---------------------------------------------------------------- scatter
export type TreeSpot = { x: number; y: number; z: number; s: number; rot: number; tint: number }
export type HouseSpot = { x: number; z: number; rot: number; w: number; d: number; h: number; color: string; roof: string }
export type LampSpot = { x: number; z: number; rot: number }
export type RockSpot = { x: number; z: number; s: number; rot: number }
export type SimpleSpot = { x: number; z: number; rot: number; s: number }
export type FenceLine = [number, number][]

export type Scatter = {
  trees: TreeSpot[]
  houses: HouseSpot[]
  lamps: LampSpot[]
  rocks: RockSpot[]
  drifts: SimpleSpot[]
  snowmen: SimpleSpot[]
  presents: SimpleSpot[]
  fences: FenceLine[]
  mushrooms: SimpleSpot[]
}

const HOUSE_COLORS = ['#b5523b', '#3f6e8c', '#6b8f5e', '#c99a4b', '#8a5a8c', '#a8443f', '#4d7c79', '#d1a67a']
const ROOF_COLORS = ['#5a3a2e', '#3c2f3f', '#4a3328', '#2f3d4a']

/** Fixed big obstacles (landmarks + plaza features). */
function landmarkColliders(): Collider[] {
  const out: Collider[] = []
  const L = (z: Zone, side: number, depth: number, r: number) => {
    const p = zoneLocal(z, side, LANDMARK_OFFSET[z] + depth)
    out.push({ x: p[0], z: p[2], r })
  }
  L('cottage', 0, 0, 4.6); L('cottage', -3, 1.5, 2.6); L('cottage', 3, 1.5, 2.6)
  for (const s of [-6.5, 0, 6.5]) L('market', s, s === 0 ? 1.2 : 0, 1.9)
  L('market', 3.3, -2.6, 0.9) // cocoa cart
  L('forest', 0, 0, 2.6)
  L('tower', 0, 0, 3.4)
  for (const s of [-7.5, -3.75, 0, 3.75, 7.5]) L('hall', s, 0.5, 3.6)
  // lake: the rink is walkable; the dock posts at the far end
  L('lake', 0, 8.8, 1.2)
  // plaza
  out.push({ x: 0, z: 0, r: 4.4 })
  out.push({ x: PLAZA.voteCircle[0], z: PLAZA.voteCircle[2], r: 1.1 })
  out.push({ x: PLAZA.clueBoard[0], z: PLAZA.clueBoard[2], r: 1.5 })
  out.push({ x: PLAZA.storyBook[0], z: PLAZA.storyBook[2], r: 1.1 })
  for (const z of ZONE_LIST) for (const p of stationPositions(z)) out.push({ x: p[0], z: p[2], r: 0.75 })
  for (const [x, z] of PLAZA_GATES) out.push({ x, z, r: 0.35 })
  return out
}

/** Logs around the bonfire, as [x,z,yaw] */
export const BONFIRE_LOGS: [number, number, number][] = (() => {
  const [cx, , cz] = PLAZA.voteCircle
  const out: [number, number, number][] = []
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3
    out.push([cx + Math.sin(a) * 3.6, cz + Math.cos(a) * 3.6, a + Math.PI / 2])
  }
  return out
})()

export const SCATTER: Scatter = (() => {
  const rnd = mulberry32(1225)
  const fixed = landmarkColliders()
  const placed: Collider[] = []
  const blocked = (x: number, z: number, clear: number, pathClear = 2.8) => {
    const r = Math.hypot(x, z)
    if (r < PLAZA_RADIUS + 1.5 + clear) return true
    if (distToPath(x, z) < pathClear + clear) return true
    for (const zn of ZONE_LIST) {
      const c = ZONE_CENTERS[zn]
      const lm = landmarkPosition(zn)
      if (Math.hypot(x - c[0], z - c[2]) < 12 + clear) return true
      if (Math.hypot(x - lm[0], z - lm[2]) < (zn === 'lake' ? 11 : 8) + clear) return true
    }
    for (const c of fixed) if (Math.hypot(x - c.x, z - c.z) < c.r + clear) return true
    for (const c of placed) if (Math.hypot(x - c.x, z - c.z) < c.r + clear) return true
    return false
  }

  // houses between zones
  const houses: HouseSpot[] = []
  let hi = 0
  for (let k = 0; k < 6; k++) {
    const base = 30 + k * 60
    for (const [da, r] of [[-7, 27], [8, 31.5], [0, 44], [-13, 49], [13, 51], [-4, 36]] as const) {
      const a = base + da + (rnd() - 0.5) * 3
      const p = polar(a, r)
      const w = 4.2 + rnd() * 1.8, d = 3.8 + rnd() * 1.4, h = 2.8 + rnd() * 1.6
      if (blocked(p[0], p[2], Math.max(w, d) * 0.6, 2.2)) continue
      houses.push({ x: p[0], z: p[2], rot: yawTowards(p[0], p[2]) + (rnd() - 0.5) * 0.3, w, d, h, color: HOUSE_COLORS[hi % HOUSE_COLORS.length], roof: ROOF_COLORS[hi % ROOF_COLORS.length] })
      placed.push({ x: p[0], z: p[2], r: Math.max(w, d) * 0.62 })
      hi++
    }
  }

  // lamps along paths
  const lamps: LampSpot[] = []
  for (const zn of ZONE_LIST) {
    const [dx, dz] = zoneDir(zn)
    const [tx, tz] = zoneTangent(zn)
    let side = 1
    for (let d = PLAZA_RADIUS + 2; d < ZONE_DIST[zn] - 6; d += 5) {
      if (Math.abs(d - RING_ROAD_RADIUS) < 2) continue
      const x = dx * d + tx * 2.7 * side, z = dz * d + tz * 2.7 * side
      lamps.push({ x, z, rot: Math.atan2(-tx * side, -tz * side) })
      side = -side
    }
  }
  for (let k = 0; k < 6; k++) {
    const p = polar(30 + k * 60, RING_ROAD_RADIUS + 2.6)
    lamps.push({ x: p[0], z: p[2], rot: yawTowards(p[0], p[2]) })
    const q = polar(30 + k * 60, PLAZA_RADIUS + 0.6)
    if (k % 2 === 0) lamps.push({ x: q[0], z: q[2], rot: yawTowards(q[0], q[2]) })
  }
  for (const l of lamps) placed.push({ x: l.x, z: l.z, r: 0.35 })

  // fences
  const fences: FenceLine[] = []
  {
    // cottage garden: U shape around the chalet, open towards the plaza
    const pts: [number, number][] = []
    for (const [s, d] of [[-8.5, 4], [-8.5, 9], [-8.5, 13], [-4, 14], [0, 14], [4, 14], [8.5, 13], [8.5, 9], [8.5, 4]] as const) {
      const p = zoneLocal('cottage', s, d)
      pts.push([p[0], p[2]])
    }
    fences.push(pts)
    // lake rink fence with an opening towards the plaza
    const lm = landmarkPosition('lake')
    const [dx, dz] = zoneDir('lake')
    const base = Math.atan2(dx, dz)
    const ring: [number, number][] = []
    for (let i = 0; i <= 18; i++) {
      const a = base + Math.PI + 0.7 + (i / 18) * (Math.PI * 2 - 1.4)
      ring.push([lm[0] + Math.sin(a) * 8.8, lm[2] + Math.cos(a) * 8.8])
    }
    fences.push(ring)
  }
  for (const f of fences) for (const [x, z] of f) placed.push({ x, z, r: 0.55 })

  // trees: forest grove
  const trees: TreeSpot[] = []
  const addTree = (x: number, z: number, s: number) => {
    trees.push({ x, y: groundHeight(x, z), z, s, rot: rnd() * Math.PI * 2, tint: rnd() })
    if (Math.hypot(x, z) < WORLD_RADIUS + 2) placed.push({ x, z, r: 0.7 * s })
  }
  {
    const c = ZONE_CENTERS.forest
    const [dx, dz] = zoneDir('forest')
    for (let i = 0; i < 260 && trees.length < 70; i++) {
      const a = rnd() * Math.PI * 2
      const r = 7 + rnd() * 16
      const x = c[0] + Math.sin(a) * r, z = c[2] + Math.cos(a) * r
      const fx = (x - c[0]) / r, fz = (z - c[2]) / r
      if (fx * -dx + fz * -dz > 0.45 && r < 16) continue // keep the front clearing open
      if (Math.hypot(x, z) > WORLD_RADIUS + 8) continue
      if (distToPath(x, z) < 2.6) continue
      const lm = landmarkPosition('forest')
      if (Math.hypot(x - lm[0], z - lm[2]) < 5) continue
      if (stationPositions('forest').some((p) => Math.hypot(x - p[0], z - p[2]) < 3.6)) continue
      if (npcPositions('forest', 6).some((p) => Math.hypot(x - p[0], z - p[2]) < 2.2)) continue
      if (placed.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + 1.4)) continue
      addTree(x, z, 0.9 + rnd() * 0.8)
    }
  }
  // interior filler
  for (let i = 0; i < 500 && trees.length < 130; i++) {
    const a = rnd() * Math.PI * 2
    const r = PLAZA_RADIUS + 3 + rnd() * (WORLD_RADIUS - PLAZA_RADIUS - 4)
    const x = Math.sin(a) * r, z = Math.cos(a) * r
    if (blocked(x, z, 1.6)) continue
    addTree(x, z, 0.75 + rnd() * 0.75)
  }
  // outer wall of pines on the hills
  for (let i = 0; i < 900 && trees.length < 420; i++) {
    const a = rnd() * Math.PI * 2
    const r = WORLD_RADIUS - 2 + rnd() * 42
    const x = Math.sin(a) * r, z = Math.cos(a) * r
    if (r < WORLD_RADIUS + 6 && blocked(x, z, 1.2, 2.2)) continue
    if (trees.some((t) => Math.abs(t.x - x) < 2.2 && Math.abs(t.z - z) < 2.2)) continue
    addTree(x, z, 1 + rnd() * 1.1)
  }

  const rocks: RockSpot[] = []
  for (let i = 0; i < 300 && rocks.length < 34; i++) {
    const a = rnd() * Math.PI * 2, r = PLAZA_RADIUS + 3 + rnd() * 48
    const x = Math.sin(a) * r, z = Math.cos(a) * r
    if (blocked(x, z, 0.8, 1.6)) continue
    const s = 0.5 + rnd() * 1.1
    rocks.push({ x, z, s, rot: rnd() * 6.28 })
    if (r < WORLD_RADIUS) placed.push({ x, z, r: 0.75 * s })
  }
  const drifts: SimpleSpot[] = []
  for (let i = 0; i < 400 && drifts.length < 70; i++) {
    const a = rnd() * Math.PI * 2, r = PLAZA_RADIUS + 1 + rnd() * 50
    const x = Math.sin(a) * r, z = Math.cos(a) * r
    if (distToPath(x, z) < 2.4) continue
    if (blocked(x, z, 0.2, 2.2) && rnd() > 0.15) continue
    drifts.push({ x, z, s: 0.8 + rnd() * 1.8, rot: rnd() * 6.28 })
  }
  const snowmen: SimpleSpot[] = []
  for (const [a, r] of [[95, 16.5], [212, 17.5], [335, 16.5], [15, 27], [160, 49], [280, 46], [92, 46]] as const) {
    const p = polar(a, r)
    if (blocked(p[0], p[2], 0.8, 1.8)) continue
    snowmen.push({ x: p[0], z: p[2], rot: yawTowards(p[0], p[2]), s: 0.85 + rnd() * 0.3 })
    placed.push({ x: p[0], z: p[2], r: 0.75 })
  }
  const presents: SimpleSpot[] = []
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + rnd() * 0.2
    const r = 3.1 + rnd() * 1.1
    presents.push({ x: Math.sin(a) * r, z: Math.cos(a) * r, rot: rnd() * 6.28, s: 0.35 + rnd() * 0.4 })
  }
  const mushrooms: SimpleSpot[] = []
  {
    const lm = landmarkPosition('forest')
    for (let i = 0; i < 46; i++) {
      // a fairy ring around the old tree + scattered clusters near trunks
      const ringy = i < 16
      const a = ringy ? (i / 16) * Math.PI * 2 : rnd() * Math.PI * 2
      const r = ringy ? 4 : 5 + rnd() * 14
      const x = lm[0] + Math.sin(a) * r, z = lm[2] + Math.cos(a) * r
      if (!ringy && distToPath(x, z) < 2) continue
      mushrooms.push({ x, z, rot: rnd() * 6.28, s: ringy ? 0.9 : 0.5 + rnd() * 0.8 })
    }
  }

  return { trees, houses, lamps, rocks, drifts, snowmen, presents, fences, mushrooms }
})()

export const COLLIDERS: Collider[] = (() => {
  const out = landmarkColliders()
  for (const [x, z] of BONFIRE_LOGS) out.push({ x, z, r: 0.6 })
  for (const h of SCATTER.houses) out.push({ x: h.x, z: h.z, r: Math.max(h.w, h.d) * 0.62 })
  for (const l of SCATTER.lamps) out.push({ x: l.x, z: l.z, r: 0.35 })
  for (const f of SCATTER.fences) for (const [x, z] of f) out.push({ x, z, r: 0.55 })
  for (const t of SCATTER.trees) if (Math.hypot(t.x, t.z) < WORLD_RADIUS + 3) out.push({ x: t.x, z: t.z, r: 0.55 * t.s })
  for (const r of SCATTER.rocks) if (Math.hypot(r.x, r.z) < WORLD_RADIUS + 2) out.push({ x: r.x, z: r.z, r: 0.75 * r.s })
  for (const s of SCATTER.snowmen) out.push({ x: s.x, z: s.z, r: 0.75 })
  return out
})()

/** Push (x,z) out of all colliders and keep it inside WORLD_RADIUS. Allocation-free apart from the result tuple. */
export function resolveCollision(x: number, z: number, radius = 0.45): [number, number] {
  for (let iter = 0; iter < 3; iter++) {
    let moved = false
    for (let i = 0; i < COLLIDERS.length; i++) {
      const c = COLLIDERS[i]
      const min = c.r + radius
      const dx = x - c.x
      if (dx > min || dx < -min) continue
      const dz = z - c.z
      if (dz > min || dz < -min) continue
      const d2 = dx * dx + dz * dz
      if (d2 >= min * min) continue
      const d = Math.sqrt(d2)
      if (d < 1e-5) {
        x = c.x + min
      } else {
        x = c.x + (dx / d) * min
        z = c.z + (dz / d) * min
      }
      moved = true
    }
    const r = Math.hypot(x, z)
    const max = WORLD_RADIUS - radius
    if (r > max) {
      x = (x / r) * max
      z = (z / r) * max
      moved = true
    }
    if (!moved) break
  }
  return [x, z]
}

/** Which zone (if any) a point is in — handy for the HUD. */
export function zoneAt(x: number, z: number, within = 15): Zone | null {
  let best: Zone | null = null
  let bd = within
  for (const zn of ZONE_LIST) {
    const c = ZONE_CENTERS[zn]
    const d = Math.hypot(x - c[0], z - c[2])
    if (d < bd) { bd = d; best = zn }
  }
  return best
}
