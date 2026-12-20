/**
 * Frostbound 2D — grid A* over the village.
 *
 * A coarse occupancy grid (0.5 world units per cell) is rasterised once from exactly the colliders
 * `collide2d` resolves against (layout COLLIDERS: the big tree, houses, landmarks, lake fence… plus the
 * engine's 2D-only extras: benches, chalet wings, tale props) and the world rim. Cells closer than the
 * walker's radius (+ a hair) to a collider are walls; cells in a soft band around them cost a little more,
 * so routes keep a polite distance from walls instead of scraping along them.
 *
 * `findPath` runs 8-connected A* (no corner cutting, octile heuristic, binary heap on typed arrays) and
 * string-pulls the cell chain into a few straight legs with grid line-of-sight. Blocked endpoints snap to
 * the nearest free cell; when the goal can't be reached at all, the path ends at the reachable cell
 * closest to it and `reached` is false (the engine then paints an arrow trail the rest of the way).
 */
import { COLLIDERS, WORLD_RADIUS, type Collider } from '@/components/three/world/layout'

const CELL = 0.5
const HALF = WORLD_RADIUS + 1
const N = Math.ceil((HALF * 2) / CELL)
/** the player's collision radius is 0.45; walls start a touch further out so legs never graze */
const HARD = 0.58
/** soft band: walkable but a bit dearer */
const SOFT = 1.25
const SOFT_COST = 1.6

let extras: Collider[] = []
let grid: Uint8Array | null = null // 0 free, 1 soft, 2 wall
let version = 0

/** The engine registers its 2D-only colliders; the grid is rebuilt lazily on the next query. */
export function setPathExtras(list: Collider[]) {
  extras = list
  grid = null
}
/** bumps whenever the grid is rebuilt (callers may cache paths per version) */
export function pathVersion() { return version }

const ci = (x: number) => Math.floor((x + HALF) / CELL)
const cx = (i: number) => -HALF + (i + 0.5) * CELL

function build(): Uint8Array {
  const g = new Uint8Array(N * N)
  const rim = WORLD_RADIUS - 0.6
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (Math.hypot(cx(i), cx(j)) > rim) g[j * N + i] = 2
  const stamp = (c: Collider) => {
    const outer = c.r + SOFT
    const i0 = Math.max(0, ci(c.x - outer)), i1 = Math.min(N - 1, ci(c.x + outer))
    const j0 = Math.max(0, ci(c.z - outer)), j1 = Math.min(N - 1, ci(c.z + outer))
    const hard2 = (c.r + HARD) ** 2, soft2 = outer * outer
    for (let j = j0; j <= j1; j++) {
      const dz = cx(j) - c.z
      for (let i = i0; i <= i1; i++) {
        const dx = cx(i) - c.x
        const d2 = dx * dx + dz * dz
        const k = j * N + i
        if (d2 < hard2) g[k] = 2
        else if (d2 < soft2 && g[k] === 0) g[k] = 1
      }
    }
  }
  for (const c of COLLIDERS) stamp(c)
  for (const c of extras) stamp(c)
  version++
  return g
}
const cells = () => (grid ??= build())

/** Is this world point standing in a wall cell? */
export function blockedPoint(x: number, z: number): boolean {
  const i = ci(x), j = ci(z)
  if (i < 0 || j < 0 || i >= N || j >= N) return true
  return cells()[j * N + i] === 2
}

/** Grid line of sight: every cell the segment passes (sampled at quarter cells) is not a wall. */
export function lineClear(ax: number, az: number, bx: number, bz: number): boolean {
  const g = cells()
  const d = Math.hypot(bx - ax, bz - az)
  const steps = Math.max(1, Math.ceil(d / (CELL * 0.25)))
  for (let s = 0; s <= steps; s++) {
    const t = s / steps
    const i = ci(ax + (bx - ax) * t), j = ci(az + (bz - az) * t)
    if (i < 0 || j < 0 || i >= N || j >= N || g[j * N + i] === 2) return false
  }
  return true
}

/** nearest non-wall cell to (x,z), searching outward ring by ring (null if nothing within `maxR` cells) */
function snap(x: number, z: number, maxR = 24): number | null {
  const g = cells()
  const i0 = Math.min(N - 1, Math.max(0, ci(x))), j0 = Math.min(N - 1, Math.max(0, ci(z)))
  if (g[j0 * N + i0] !== 2) return j0 * N + i0
  let best: number | null = null, bd = Infinity
  for (let r = 1; r <= maxR; r++) {
    for (let j = j0 - r; j <= j0 + r; j++) for (let i = i0 - r; i <= i0 + r; i++) {
      if (Math.max(Math.abs(i - i0), Math.abs(j - j0)) !== r || i < 0 || j < 0 || i >= N || j >= N) continue
      if (g[j * N + i] === 2) continue
      const d = (cx(i) - x) ** 2 + (cx(j) - z) ** 2
      if (d < bd) { bd = d; best = j * N + i }
    }
    if (best !== null) return best
  }
  return null
}

// ---- A* scratch (reused across searches; generation-stamped so nothing is cleared per query)
const gScore = new Float32Array(N * N)
const parent = new Int32Array(N * N)
const seen = new Uint32Array(N * N) // == gen: opened this search
const closed = new Uint32Array(N * N)
let gen = 0
let heap = new Int32Array(4096)
let hf = new Float32Array(4096)
let hn = 0
function push(k: number, f: number) {
  if (hn >= heap.length) {
    const h2 = new Int32Array(heap.length * 2); h2.set(heap); heap = h2
    const f2 = new Float32Array(hf.length * 2); f2.set(hf); hf = f2
  }
  let i = hn++
  while (i > 0) {
    const p = (i - 1) >> 1
    if (hf[p]! <= f) break
    heap[i] = heap[p]!; hf[i] = hf[p]!; i = p
  }
  heap[i] = k; hf[i] = f
}
function pop(): number {
  const top = heap[0]!
  const k = heap[--hn]!, f = hf[hn]!
  let i = 0
  for (;;) {
    let c = 2 * i + 1
    if (c >= hn) break
    if (c + 1 < hn && hf[c + 1]! < hf[c]!) c++
    if (hf[c]! >= f) break
    heap[i] = heap[c]!; hf[i] = hf[c]!; i = c
  }
  heap[i] = k; hf[i] = f
  return top
}

export type PathResult = {
  /** waypoints after the start, ending at the goal (or as close as one can get) */
  pts: [number, number][]
  /** false: the goal is walled off — `pts` ends at the nearest reachable spot */
  reached: boolean
}

const DIRS: [number, number, number][] = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]]

/** Shortest walkable path from (sx,sz) to (gx,gz), smoothed into straight legs. */
export function findPath(sx: number, sz: number, gx: number, gz: number): PathResult {
  const g = cells()
  if (lineClear(sx, sz, gx, gz)) return { pts: [[gx, gz]], reached: true }
  const s = snap(sx, sz)
  const t = snap(gx, gz)
  if (s === null) return { pts: [[gx, gz]], reached: false }
  const ti = t === null ? ci(gx) : t % N, tj = t === null ? ci(gz) : Math.floor(t / N)
  const h = (k: number) => {
    const dx = Math.abs((k % N) - ti), dz = Math.abs(Math.floor(k / N) - tj)
    return (Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz)) * CELL
  }
  gen++
  if (gen === 0xffffffff) { seen.fill(0); closed.fill(0); gen = 1 }
  hn = 0
  gScore[s] = 0; parent[s] = -1; seen[s] = gen
  push(s, h(s))
  let best = s, bestH = h(s)
  let found = -1
  while (hn > 0) {
    const k = pop()
    if (closed[k] === gen) continue
    closed[k] = gen
    if (k === t) { found = k; break }
    const hk = h(k)
    if (hk < bestH) { bestH = hk; best = k }
    const i = k % N, j = (k - i) / N
    const gk = gScore[k]!
    for (const [di, dj, w] of DIRS) {
      const ni = i + di, nj = j + dj
      if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue
      const nk = nj * N + ni
      const c = g[nk]!
      if (c === 2 || closed[nk] === gen) continue
      if (di && dj && (g[j * N + ni] === 2 || g[nj * N + i] === 2)) continue // no squeezing through corners
      const ng = gk + w * CELL * (c === 1 ? SOFT_COST : 1)
      if (seen[nk] === gen && ng >= gScore[nk]!) continue
      seen[nk] = gen; gScore[nk] = ng; parent[nk] = k
      push(nk, ng + h(nk))
    }
  }
  const reached = found >= 0
  const end = reached ? found : best
  const chain: [number, number][] = []
  for (let k = end; k >= 0 && k !== s; k = parent[k]!) chain.push([cx(k % N), cx(Math.floor(k / N))])
  chain.reverse()
  if (blockedPoint(sx, sz)) chain.unshift([cx(s % N), cx(Math.floor(s / N))]) // step out of the wall margin first
  // finish on the real goal when it's in sight of the last cell (stations sit inside their own glow, not walls)
  if (reached) {
    const last = chain[chain.length - 1] ?? [cx(s % N), cx(Math.floor(s / N))]
    if (!blockedPoint(gx, gz) && lineClear(last[0], last[1], gx, gz)) chain.push([gx, gz])
  }
  if (!chain.length) return { pts: reached ? [[gx, gz]] : [], reached }
  return { pts: pull(sx, sz, chain), reached }
}

/** string-pulling: from each anchor, jump to the farthest chain point still in plain sight */
function pull(sx: number, sz: number, chain: [number, number][]): [number, number][] {
  const out: [number, number][] = []
  let ax = sx, az = sz
  // if the start itself is inside a wall margin, step to the first cell before pulling
  if (blockedPoint(sx, sz)) { out.push(chain[0]!); [ax, az] = chain[0]! }
  let i = out.length ? 1 : 0
  while (i < chain.length) {
    // farthest chain point in plain sight (scan back from the end; the next cell is always visible)
    let j = chain.length - 1
    while (j > i && !lineClear(ax, az, chain[j]![0], chain[j]![1])) j--
    out.push(chain[j]!)
    ;[ax, az] = chain[j]!
    i = j + 1
  }
  return out
}
