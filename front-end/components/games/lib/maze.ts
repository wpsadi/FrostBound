/** Perfect-maze generator (recursive backtracker) on a block grid. Pure TS, deterministic. */
import { makeRng } from './rng'

export type Maze = {
  /** cells per side (logical) */
  size: number
  /** block grid dimension = 2*size+1 */
  dim: number
  /** true = wall block; index = y*dim + x */
  walls: boolean[]
  start: { x: number; y: number }
  goal: { x: number; y: number }
  /** BFS distance (in blocks) from start for each open block, -1 for walls */
  dist: number[]
}

export function generateMaze(size: number, seed: string): Maze {
  const n = Math.max(3, Math.min(25, Math.floor(size)))
  const dim = 2 * n + 1
  const rng = makeRng('maze:' + seed)
  const walls = new Array<boolean>(dim * dim).fill(true)
  const visited = new Array<boolean>(n * n).fill(false)
  const open = (cx: number, cy: number) => {
    walls[(2 * cy + 1) * dim + (2 * cx + 1)] = false
  }
  const stack: [number, number][] = [[0, 0]]
  visited[0] = true
  open(0, 0)
  const dirs: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]]
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1]
    const options = rng.shuffle(dirs).filter(([dx, dy]) => {
      const nx = cx + dx
      const ny = cy + dy
      return nx >= 0 && ny >= 0 && nx < n && ny < n && !visited[ny * n + nx]
    })
    if (!options.length) {
      stack.pop()
      continue
    }
    const [dx, dy] = options[0]
    const nx = cx + dx
    const ny = cy + dy
    visited[ny * n + nx] = true
    open(nx, ny)
    walls[(2 * cy + 1 + dy) * dim + (2 * cx + 1 + dx)] = false
    stack.push([nx, ny])
  }
  // a few extra openings (loops) so groups can split up and meet again
  const extra = Math.floor(n / 3)
  for (let k = 0; k < extra; k++) {
    const x = 1 + rng.int(dim - 2)
    const y = 1 + rng.int(dim - 2)
    if ((x % 2 === 0) !== (y % 2 === 0)) walls[y * dim + x] = false
  }
  const start = { x: 1, y: 1 }
  const dist = bfs(walls, dim, start)
  // goal = the farthest open cell centre
  let goal = { x: dim - 2, y: dim - 2 }
  let best = -1
  for (let y = 1; y < dim; y += 2)
    for (let x = 1; x < dim; x += 2) {
      const d = dist[y * dim + x]
      if (d > best) {
        best = d
        goal = { x, y }
      }
    }
  return { size: n, dim, walls, start, goal, dist }
}

function bfs(walls: boolean[], dim: number, from: { x: number; y: number }): number[] {
  const dist = new Array<number>(dim * dim).fill(-1)
  const q: number[] = [from.y * dim + from.x]
  dist[q[0]] = 0
  for (let h = 0; h < q.length; h++) {
    const i = q[h]
    const x = i % dim
    const y = Math.floor(i / dim)
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx
      const ny = y + dy
      if (nx < 0 || ny < 0 || nx >= dim || ny >= dim) continue
      const j = ny * dim + nx
      if (walls[j] || dist[j] >= 0) continue
      dist[j] = dist[i] + 1
      q.push(j)
    }
  }
  return dist
}
