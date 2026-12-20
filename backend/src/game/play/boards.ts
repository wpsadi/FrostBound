// Server copy of front-end/components/games/lib/boards.ts + maze.ts (dig, route, maze generators and the route
// flood-fill). Pure + deterministic: the same activity id gives the same board here and in every browser.
import { makeRng } from './rng'

// ---------------------------------------------------------------- dig
export type DigBoard = { n: number; hazard: boolean[]; treasure: number }
function neighbors8(i: number, n: number): number[] {
  const x = i % n, y = Math.floor(i / n), out: number[] = []
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue
    const nx = x + dx, ny = y + dy
    if (nx >= 0 && ny >= 0 && nx < n && ny < n) out.push(ny * n + nx)
  }
  return out
}
export function generateDig(gridSize: number, hazards: number, seed: string): DigBoard {
  const n = Math.max(4, Math.min(10, Math.floor(gridSize)))
  const total = n * n
  const rng = makeRng('dig:' + seed)
  const cells = rng.shuffle(Array.from({ length: total }, (_, i) => i))
  const treasure = cells[0]!
  const count = Math.max(1, Math.min(hazards, Math.floor(total * 0.4)))
  const hazard = new Array<boolean>(total).fill(false)
  const tn = new Set(neighbors8(treasure, n))
  let placed = 0, tnPlaced = 0
  for (let k = 1; k < cells.length && placed < count; k++) {
    const c = cells[k]!
    if (tn.has(c)) { if (tnPlaced >= Math.max(0, tn.size - 2)) continue; tnPlaced++ }
    hazard[c] = true; placed++
  }
  return { n, hazard, treasure }
}

// ---------------------------------------------------------------- route
const N = 1, E = 2, S = 4, W = 8
function rotateMask(mask: number, times: number): number {
  let m = mask
  for (let t = 0; t < ((times % 4) + 4) % 4; t++) m = ((m << 1) | (m >> 3)) & 15
  return m
}
export type RouteBoard = { n: number; base: number[]; initialRot: number[]; fromRow: number; toRow: number }
export function generateRoute(gridSize: number, seed: string): RouteBoard {
  const n = Math.max(3, Math.min(8, Math.floor(gridSize)))
  const rng = makeRng('route:' + seed)
  const fromRow = rng.int(n)
  const toRow = rng.int(n)
  let path: number[] = []
  for (let attempt = 0; attempt < 40 && !path.length; attempt++) {
    const visited = new Set<number>()
    const stack: number[] = []
    const dfs = (i: number): boolean => {
      visited.add(i); stack.push(i)
      const x = i % n, y = Math.floor(i / n)
      if (x === n - 1 && y === toRow) return true
      const steps = rng.shuffle([[1, 0], [0, 1], [0, -1], [1, 0], [-1, 0]] as const)
      for (const [dx, dy] of steps) {
        const nx = x + dx, ny = y + dy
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
    const ax = a % n, ay = Math.floor(a / n), bx = b % n, by = Math.floor(b / n)
    if (bx > ax) return E
    if (bx < ax) return W
    if (by > ay) return S
    return N
  }
  path.forEach((c, k) => {
    let m = 0
    m |= k === 0 ? W : dirBit(c, path[k - 1]!)
    m |= k === path.length - 1 ? E : dirBit(c, path[k + 1]!)
    base[c] = m
  })
  const shapes = [N | S, N | E, N | E | S, N | S, N | E]
  for (let i = 0; i < n * n; i++) if (!base[i]) base[i] = rng.pick(shapes)
  const initialRot = Array.from({ length: n * n }, () => rng.int(4))
  if (routeConnected(n, base, initialRot, fromRow, toRow)) initialRot[path[0]!] = (initialRot[path[0]!]! + 1) % 4
  return { n, base, initialRot, fromRow, toRow }
}
export function routeConnected(n: number, base: number[], rot: number[], fromRow: number, toRow: number): boolean {
  const reached = new Set<number>()
  const start = fromRow * n
  const mask = (i: number) => rotateMask(base[i]!, rot[i] ?? 0)
  if (!(mask(start) & W)) return false
  const q = [start]
  reached.add(start)
  const moves: [number, number, number, number][] = [[N, S, 0, -1], [E, W, 1, 0], [S, N, 0, 1], [W, E, -1, 0]]
  while (q.length) {
    const i = q.shift() as number
    const m = mask(i)
    const x = i % n, y = Math.floor(i / n)
    for (const [out, inn, dx, dy] of moves) {
      if (!(m & out)) continue
      const nx = x + dx, ny = y + dy
      if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue
      const j = ny * n + nx
      if (reached.has(j) || !(mask(j) & inn)) continue
      reached.add(j); q.push(j)
    }
  }
  const exit = toRow * n + (n - 1)
  return reached.has(exit) && !!(mask(exit) & E)
}

// ---------------------------------------------------------------- maze
export type Maze = { size: number; dim: number; walls: boolean[]; start: { x: number; y: number }; goal: { x: number; y: number }; dist: number[] }
export function generateMaze(size: number, seed: string): Maze {
  const n = Math.max(3, Math.min(25, Math.floor(size)))
  const dim = 2 * n + 1
  const rng = makeRng('maze:' + seed)
  const walls = new Array<boolean>(dim * dim).fill(true)
  const visited = new Array<boolean>(n * n).fill(false)
  const open = (cx: number, cy: number) => { walls[(2 * cy + 1) * dim + (2 * cx + 1)] = false }
  const stack: [number, number][] = [[0, 0]]
  visited[0] = true
  open(0, 0)
  const dirs: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]]
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1]!
    const options = rng.shuffle(dirs).filter(([dx, dy]) => {
      const nx = cx + dx, ny = cy + dy
      return nx >= 0 && ny >= 0 && nx < n && ny < n && !visited[ny * n + nx]
    })
    if (!options.length) { stack.pop(); continue }
    const [dx, dy] = options[0]!
    const nx = cx + dx, ny = cy + dy
    visited[ny * n + nx] = true
    open(nx, ny)
    walls[(2 * cy + 1 + dy) * dim + (2 * cx + 1 + dx)] = false
    stack.push([nx, ny])
  }
  const extra = Math.floor(n / 3)
  for (let k = 0; k < extra; k++) {
    const x = 1 + rng.int(dim - 2), y = 1 + rng.int(dim - 2)
    if ((x % 2 === 0) !== (y % 2 === 0)) walls[y * dim + x] = false
  }
  const start = { x: 1, y: 1 }
  const dist = new Array<number>(dim * dim).fill(-1)
  const q: number[] = [start.y * dim + start.x]
  dist[q[0]!] = 0
  for (let h = 0; h < q.length; h++) {
    const i = q[h]!
    const x = i % dim, y = Math.floor(i / dim)
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx, ny = y + dy
      if (nx < 0 || ny < 0 || nx >= dim || ny >= dim) continue
      const j = ny * dim + nx
      if (walls[j] || dist[j]! >= 0) continue
      dist[j] = dist[i]! + 1
      q.push(j)
    }
  }
  let goal = { x: dim - 2, y: dim - 2 }
  let best = -1
  for (let y = 1; y < dim; y += 2) for (let x = 1; x < dim; x += 2) {
    const d = dist[y * dim + x]!
    if (d > best) { best = d; goal = { x, y } }
  }
  return { size: n, dim, walls, start, goal, dist }
}
