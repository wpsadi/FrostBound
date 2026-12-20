/** Board generators for dig (minesweeper-ish) and route (rotate-the-ice-path). Pure TS, deterministic. */
import { makeRng } from './rng'

// ---------------------------------------------------------------- dig
export type DigBoard = {
  n: number
  hazard: boolean[]
  treasure: number
  /** adjacent hazard count (8-neighbourhood) */
  numbers: number[]
  /** chebyshev distance to treasure, used for hot/cold tint */
  heat: number[]
}

export function neighbors8(i: number, n: number): number[] {
  const x = i % n
  const y = Math.floor(i / n)
  const out: number[] = []
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue
      const nx = x + dx
      const ny = y + dy
      if (nx >= 0 && ny >= 0 && nx < n && ny < n) out.push(ny * n + nx)
    }
  return out
}

export function generateDig(gridSize: number, hazards: number, seed: string): DigBoard {
  const n = Math.max(4, Math.min(10, Math.floor(gridSize)))
  const total = n * n
  const rng = makeRng('dig:' + seed)
  const cells = rng.shuffle(Array.from({ length: total }, (_, i) => i))
  const treasure = cells[0]
  const count = Math.max(1, Math.min(hazards, Math.floor(total * 0.4)))
  const hazard = new Array<boolean>(total).fill(false)
  // keep the treasure from being fully walled in: never put hazards on all of its neighbours
  const tn = new Set(neighbors8(treasure, n))
  let placed = 0
  let tnPlaced = 0
  for (let k = 1; k < cells.length && placed < count; k++) {
    const c = cells[k]
    if (tn.has(c)) {
      if (tnPlaced >= Math.max(0, tn.size - 2)) continue
      tnPlaced++
    }
    hazard[c] = true
    placed++
  }
  const numbers = Array.from({ length: total }, (_, i) => neighbors8(i, n).filter((j) => hazard[j]).length)
  const tx = treasure % n
  const ty = Math.floor(treasure / n)
  const heat = Array.from({ length: total }, (_, i) => Math.max(Math.abs((i % n) - tx), Math.abs(Math.floor(i / n) - ty)))
  return { n, hazard, treasure, numbers, heat }
}

/** Cells revealed by digging `start` (flood through zero cells, never through hazards). */
export function floodReveal(board: DigBoard, start: number, alreadyDug: (i: number) => boolean): number[] {
  if (board.hazard[start] || board.numbers[start] !== 0) return [start]
  const out: number[] = []
  const seen = new Set<number>([start])
  const q = [start]
  while (q.length) {
    const i = q.shift() as number
    out.push(i)
    if (board.numbers[i] !== 0) continue
    for (const j of neighbors8(i, board.n)) {
      if (seen.has(j) || board.hazard[j] || alreadyDug(j)) continue
      seen.add(j)
      q.push(j)
    }
  }
  return out
}

// ---------------------------------------------------------------- route
/** Connection bitmask: N=1, E=2, S=4, W=8 */
export const N = 1
export const E = 2
export const S = 4
export const W = 8

export function rotateMask(mask: number, times: number): number {
  let m = mask
  for (let t = 0; t < ((times % 4) + 4) % 4; t++) m = ((m << 1) | (m >> 3)) & 15
  return m
}

export type RouteBoard = {
  n: number
  /** base tile shape masks */
  base: number[]
  /** scrambled initial rotation (0-3) */
  initialRot: number[]
  /** cells on the intended solution path */
  solution: number[]
  fromRow: number
  toRow: number
}

export function generateRoute(gridSize: number, seed: string): RouteBoard {
  const n = Math.max(3, Math.min(8, Math.floor(gridSize)))
  const rng = makeRng('route:' + seed)
  const fromRow = rng.int(n)
  const toRow = rng.int(n)
  // randomized DFS for a simple path from (0,fromRow) to (n-1,toRow)
  let path: number[] = []
  for (let attempt = 0; attempt < 40 && !path.length; attempt++) {
    const visited = new Set<number>()
    const stack: number[] = []
    const dfs = (i: number): boolean => {
      visited.add(i)
      stack.push(i)
      const x = i % n
      const y = Math.floor(i / n)
      if (x === n - 1 && y === toRow) return true
      const steps = rng.shuffle([[1, 0], [0, 1], [0, -1], [1, 0], [-1, 0]] as const)
      for (const [dx, dy] of steps) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue
        const j = ny * n + nx
        if (visited.has(j)) continue
        if (dfs(j)) return true
      }
      stack.pop()
      return false
    }
    if (dfs(fromRow * n)) path = stack.slice()
  }
  const base = new Array<number>(n * n).fill(0)
  const dirBit = (a: number, b: number) => {
    const ax = a % n
    const ay = Math.floor(a / n)
    const bx = b % n
    const by = Math.floor(b / n)
    if (bx > ax) return E
    if (bx < ax) return W
    if (by > ay) return S
    return N
  }
  path.forEach((c, k) => {
    let m = 0
    m |= k === 0 ? W : dirBit(c, path[k - 1])
    m |= k === path.length - 1 ? E : dirBit(c, path[k + 1])
    base[c] = m
  })
  const shapes = [N | S, N | E, N | E | S, N | S, N | E]
  for (let i = 0; i < n * n; i++) if (!base[i]) base[i] = rng.pick(shapes)
  const initialRot = Array.from({ length: n * n }, () => rng.int(4))
  // make sure it does not start solved
  if (routeReach(n, base, initialRot, fromRow, toRow).connected) initialRot[path[0]] = (initialRot[path[0]] + 1) % 4
  return { n, base, initialRot, solution: path, fromRow, toRow }
}

/** Flood from the left entry through matching connections. */
export function routeReach(n: number, base: number[], rot: number[], fromRow: number, toRow: number): { reached: Set<number>; connected: boolean } {
  const reached = new Set<number>()
  const start = fromRow * n
  const mask = (i: number) => rotateMask(base[i], rot[i] ?? 0)
  if (!(mask(start) & W)) return { reached, connected: false }
  const q = [start]
  reached.add(start)
  while (q.length) {
    const i = q.shift() as number
    const m = mask(i)
    const x = i % n
    const y = Math.floor(i / n)
    const moves: [number, number, number, number][] = [
      [N, S, 0, -1],
      [E, W, 1, 0],
      [S, N, 0, 1],
      [W, E, -1, 0],
    ]
    for (const [out, inn, dx, dy] of moves) {
      if (!(m & out)) continue
      const nx = x + dx
      const ny = y + dy
      if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue
      const j = ny * n + nx
      if (reached.has(j) || !(mask(j) & inn)) continue
      reached.add(j)
      q.push(j)
    }
  }
  const exit = toRow * n + (n - 1)
  return { reached, connected: reached.has(exit) && !!(mask(exit) & E) }
}
