// Test helper: PLAYS a hands-on station the way a real game does — by writing its genuine game state through
// `act:shared` patches (one legal step at a time) — and only then reports the result with `act:submit {success:true}`.
// The server decides from that state (src/game/play/verify.ts); nothing here is a shortcut around it.
import { generateDig, generateMaze, generateRoute } from '../../src/game/play/boards'
import { makeRng } from '../../src/game/play/rng'
import { minSeconds, playScale } from '../../src/game/play/verify'
import { RUNES, spellFor } from '../../src/game/play/runes'

export type PlayCtx = {
  send: (msg: Record<string, unknown>) => void
  wait: (ms: number) => Promise<unknown>
  me: string
  members: string[]
  /** skip the final act:submit (the caller sends its own) */
  noSubmit?: boolean
  /** called when the player walks into the station (so a harness can keep its own presence bookkeeping) */
  onEnter?: (activityId: string) => void
}
export const HANDS_ON = ['sequence', 'rhythm', 'hidden', 'match', 'catch', 'dig', 'route', 'maze', 'spell'] as const

/** A hand-drawn-looking stroke for rune `n`: the template resampled to ≤ 28 integer points in 0..100 with a little wobble (what the client records). */
export function strokeFor(n: number, rng = makeRng(`stroke:${n}`), wobble = 2): [number, number][] {
  const P = RUNES[n]!.pts, pts: [number, number][] = []
  const per = P.length > 12 ? 1 : 8
  for (let i = 0; i < P.length - 1; i++) for (let k = 0; k < per; k++) pts.push([P[i]![0] + ((P[i + 1]![0] - P[i]![0]) * k) / per, P[i]![1] + ((P[i + 1]![1] - P[i]![1]) * k) / per])
  pts.push(P.at(-1)!)
  const out: [number, number][] = []
  const step = Math.max(1, Math.ceil(pts.length / 28))
  for (let i = 0; i < pts.length; i += step) out.push([Math.round(Math.max(0, Math.min(100, pts[i]![0] * 100 + (rng.next() - 0.5) * wobble))), Math.round(Math.max(0, Math.min(100, pts[i]![1] * 100 + (rng.next() - 0.5) * wobble)))])
  const last = pts.at(-1)!; out.push([Math.round(last[0] * 100), Math.round(last[1] * 100)])
  return out
}
/** pause (ms) a human-paced player leaves between two writes of this station (a drawn rune needs ≥ 450 ms server-side) */
export const stepGap = (a: { kind: string }) => (a.kind === 'spell' ? 520 : 70)

/** Sequence of patch objects (each is one act:shared message) that constitutes a genuine win. `cur` = state so far (for attempt counters). */
export function winPatches(a: any, me: string, members: string[], cur: Record<string, any> = {}): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  const pc = members.length
  switch (a.kind) {
    case 'hidden': {
      const need = a.data.required
      for (const it of a.data.items.slice(0, need)) out.push({ [`found:${it.name}`]: me })
      return out
    }
    case 'route': {
      const b = generateRoute(a.data.gridSize, a.id)
      const rot = b.initialRot.map((r, i) => (typeof cur[`rot:${i}`] === 'number' ? ((cur[`rot:${i}`] % 4) + 4) % 4 : r)) // continue from the board as it stands
      for (let round = 0; round < 3; round++) {
        const patch: Record<string, unknown> = {}
        rot.forEach((r, i) => { if (r !== 0) { rot[i] = (r + 1) % 4; patch[`rot:${i}`] = rot[i]; patch[`rotby:${i}`] = me } })
        if (Object.keys(patch).length) { patch[`rmoves:${me}`] = Number(cur[`rmoves:${me}`] ?? 0) + round + 1; out.push(patch) }
      }
      return out
    }
    case 'dig': {
      const attempt = Number(cur['dig:attempt'] ?? 0)
      const hz = Math.max(2, a.data.hazards + (pc >= 5 ? 1 : pc <= 2 ? -1 : 0))
      const b = generateDig(a.data.gridSize, hz, attempt ? `${a.id}:${attempt}` : a.id)
      out.push({ [`cell:${b.treasure}`]: { by: me, a: attempt } })
      return out
    }
    case 'match': {
      const attempt = Number(cur['match:attempt'] ?? 0)
      a.data.pairs.forEach((_: unknown, k: number) => out.push({ [`pair:${attempt}:${k}`]: me, [`moves:${attempt}:${me}`]: k + 1 }))
      return out
    }
    case 'catch': {
      for (let n = 2; n < a.data.target + 2; n += 2) out.push({ [`catch:${me}`]: Math.min(n, a.data.target) })
      return out
    }
    case 'rhythm': {
      out.push({ [`rhythm:${me}`]: { hits: a.data.required, best: a.data.required, score: a.data.required * 100 } })
      return out
    }
    case 'sequence': {
      const attempt = Number(cur['seq:attempt'] ?? 0) + 1
      out.push({ 'seq:attempt': attempt, 'seq:roster': [me], turn: null })
      const { rounds, startLength } = a.data
      const pads = 4 + (startLength >= 4 || pc >= 4 ? 1 : 0) + (pc >= 6 ? 1 : 0)
      const rng = makeRng(`${a.id}:seq:${attempt}`)
      const melody: number[] = []
      for (let i = 0; i < startLength + rounds; i++) {
        let n = rng.int(pads)
        if (i > 0 && n === melody[i - 1] && rng.chance(0.6)) n = (n + 1 + rng.int(pads - 1)) % pads
        melody.push(n)
      }
      for (let r = 0; r < rounds; r++) for (let i = 0; i < startLength + r; i++) out.push({ [`seq:p:${attempt}:${r}:${i}`]: { n: melody[i], by: me } })
      return out
    }
    case 'spell': {
      const attempt = Number(cur['spell:attempt'] ?? 0) + 1
      out.push({ 'spell:attempt': attempt })
      const spell = spellFor(a.id, attempt, Number(cur._srv?.opened ?? 0), a.data.length)
      spell.forEach((n, i) => out.push({ [`spell:c:${attempt}:${i}`]: { n, by: me, g: strokeFor(n) } }))
      return out
    }
    case 'maze': {
      const size = Math.max(5, Math.min(16, a.data.size + (pc <= 2 ? -1 : pc >= 5 ? 1 : 0)))
      const m = generateMaze(size, a.id)
      // walk back from the goal along decreasing BFS distance → the start-to-goal path, one block per patch
      const path: { x: number; y: number }[] = [{ ...m.goal }]
      while (m.dist[path[0]!.y * m.dim + path[0]!.x]! > 0) {
        const c = path[0]!, d = m.dist[c.y * m.dim + c.x]!
        const next = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([dx, dy]) => ({ x: c.x + dx, y: c.y + dy })).find((p) => m.dist[p.y * m.dim + p.x] === d - 1)!
        path.unshift(next)
      }
      for (const p of path) out.push({ [`pos:${me}`]: { x: p.x + 0.5, z: p.y + 0.5, t: Date.now() } })
      return out
    }
  }
  return out
}

/** Open the station, play it through, report the win. Resolves when the final act:submit has been sent. */
export async function playToWin(a: any, ctx: PlayCtx, cur: Record<string, any> = {}) {
  const t0 = Date.now()
  ctx.send({ t: 'act:enter', activityId: a.id })
  ctx.onEnter?.(a.id)
  await ctx.wait(120)
  const gap = a.kind === 'spell' ? stepGap(a) : a.kind === 'maze' ? 85 : a.kind === 'sequence' ? 75 : 70
  for (const patch of winPatches(a, ctx.me, ctx.members, cur)) { ctx.send({ t: 'act:shared', activityId: a.id, patch }); await ctx.wait(gap) }
  const need = minSeconds(a) * playScale() * 1000 + (a.kind === 'maze' ? 0 : 0)
  const left = need - (Date.now() - t0)
  await ctx.wait(Math.max(250, left + 250))
  if (!ctx.noSubmit) ctx.send({ t: 'act:submit', activityId: a.id, success: true, score: 100 })
}
