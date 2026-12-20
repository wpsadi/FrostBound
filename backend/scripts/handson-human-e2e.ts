// HANDS-ON "a legit human is never refused" e2e (docs/SOLVE-INTEGRITY.md → "Human-pace proof").
// Boots its OWN throwaway backend (random port, temp DB, AI off; never :4000) with PRODUCTION-STRICT verification
// (FB_PLAY_SCALE and FB_TEST_JUDGE are removed from the environment), then replays for every hands-on kind
// (sequence rhythm hidden match catch dig route maze) a human-paced win using the exact act:enter / act:shared /
// act:submit messages the real 3D game and the paper-mode game send (keys, order, per-player counters, peeks, ...):
//   near-min (min*1.1+0.1 s), normal (1.3x), slow (1.5x) and comfortable (2.5x) pace; two cooperating players where the
//   kind is collaborative (friend pushes most of the progress, the late finisher reports); a win reported just below
//   the minimum time is refused with a friendly message and a retry succeeds once enough time passed; a reconnect
//   mid-game keeps the state. Every win must be accepted ONCE with the right credit.
//   cd backend && bun scripts/handson-human-e2e.ts          (exit 0 = all green)
import { readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pickPort, testDb, aiOffEnv } from './testenv'
import { generateDig, generateMaze, generateRoute } from '../src/game/play/boards'
import { makeRng } from '../src/game/play/rng'
import { minSeconds, playScale } from '../src/game/play/verify'
import { spellFor } from '../src/game/play/runes'
import { applyMuseumSpells } from '../src/game/play/museum'
import { strokeFor } from './lib/handson'

delete process.env.FB_PLAY_SCALE; delete process.env.FB_TEST_JUDGE
const cwd = join(import.meta.dir, '..')
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
let failures = 0, passes = 0
const rows: { kind: string; scenario: string; detail: string; result: string }[] = []
const KINDS = ['sequence', 'rhythm', 'hidden', 'match', 'catch', 'dig', 'route', 'maze', 'spell'] as const
const COLLAB = ['sequence', 'hidden', 'match', 'catch', 'dig', 'route', 'spell']
const HANDS = [...KINDS] as string[]

// ---------------- backend (production-strict) ----------------
const port = pickPort(), db = await testDb('human')
const env = aiOffEnv({ PORT: String(port), DATABASE_URL: db }); delete env.FB_PLAY_SCALE; delete env.FB_TEST_JUDGE
const proc = Bun.spawn(['bun', '--no-env-file', 'src/index.ts'], { cwd, env, stdout: 'ignore', stderr: 'inherit' })
const B = `http://127.0.0.1:${port}`
function cleanup() { proc.kill();}
process.on('exit', cleanup); process.on('SIGINT', () => process.exit(130))
{
  let up = false
  for (let i = 0; i < 80 && !up; i++) { up = await fetch(`${B}/api/health`).then((r) => r.ok, () => false); if (!up) await wait(200) }
  if (!up) { console.error('backend did not come up'); process.exit(2) }
}
console.log('strict backend', B, 'playScale in this process =', playScale())
const suffix = Math.random().toString(36).slice(2, 6)

// ---------------- ways ----------------
const waysDir = join(cwd, 'data', 'ways')
const ways: any[] = readdirSync(waysDir).filter((f) => /^way-\d+\.json$/.test(f)).sort().map((f) => applyMuseumSpells(JSON.parse(readFileSync(f.startsWith('/') ? f : join(waysDir, f), 'utf8'))))
function slotFor(kind: string): { way: any; day: number; act: any } {
  let best: { way: any; day: number; act: any } | null = null
  for (const w of ways) w.days.forEach((d: any, di: number) => { const a = d.activities.find((x: any) => x.kind === kind); if (a && (!best || di + 1 < best.day)) best = { way: w, day: di + 1, act: a } })
  return best!
}

// ---------------- players ----------------
type Player = { name: string; token: string; ws: WebSocket; state: any; results: any[]; shared: Record<string, any> }
let ipSeq = 0
async function login(name: string) {
  // the login limiter is per client IP (x-forwarded-for): give every simulated player their own
  const r = await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.7.${(ipSeq >> 8) & 255}.${ipSeq++ & 255}` }, body: JSON.stringify({ username: name, password: 'secret1' }) })
  return (await r.json()).token as string
}
const api = (t: string, path: string, body?: unknown) => fetch(`${B}/api${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
async function connect(name: string, token: string, code: string, keep?: Player): Promise<Player> {
  const p: Player = keep ?? { name, token, ws: null as any, state: null, results: [], shared: {} }
  p.ws = await new Promise<WebSocket>((res, rej) => {
    const s = new WebSocket(`${B.replace('http', 'ws')}/ws?token=${token}&room=${code}`)
    s.onmessage = (e) => {
      const m = JSON.parse(String(e.data))
      if (m.t === 'snapshot') p.state = m.room; else if (m.t === 'patch') p.state = { ...p.state, ...m.room }
      else if (m.t === 'act:result') p.results.push(m)
      else if (m.t === 'act:shared') p.shared[m.activityId] = m.state
    }
    s.onopen = () => { const t0 = Date.now(); const iv = setInterval(() => { if (p.state || Date.now() - t0 > 15000) { clearInterval(iv); res(s) } }, 25) }; s.onerror = () => rej(new Error('ws error'))
  })
  return p
}
const send = (p: Player, m: unknown) => p.ws.send(JSON.stringify(m))
const stat = (p: Player, id: string) => p.state.activities[id]

// ---------------- minimum time the SERVER will demand (mirrors verifyWin for a 2-player room) ----------------
function mazeFor(a: any) { return generateMaze(Math.max(5, Math.min(16, a.data.size - 1)), a.id) }
function pathOf(m: ReturnType<typeof generateMaze>) {
  const path: { x: number; y: number }[] = [{ ...m.goal }]
  while (m.dist[path[0]!.y * m.dim + path[0]!.x]! > 0) {
    const c = path[0]!, d = m.dist[c.y * m.dim + c.x]!
    path.unshift(([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([dx, dy]) => ({ x: c.x + dx, y: c.y + dy })).find((p) => m.dist[p.y * m.dim + p.x] === d - 1)!)
  }
  return path
}
function minFull(a: any): number {
  let s = minSeconds(a)
  if (a.kind === 'maze') s = Math.max(s, (mazeFor(a).dist[mazeFor(a).goal.y * mazeFor(a).dim + mazeFor(a).goal.x] ?? 0) / 12)
  return s * playScale()
}

// ---------------- the exact emissions of the real clients, as a timeline ----------------
type Ev = { at: number; who: 'A' | 'B'; msg: Record<string, unknown> }
const jitter = (rng: ReturnType<typeof makeRng>, x: number) => x * (0.85 + 0.3 * rng.next())
/** n increasing times in [lo,hi] with human jitter */
function spread(rng: ReturnType<typeof makeRng>, n: number, lo: number, hi: number): number[] {
  if (n <= 0) return []
  if (n === 1) return [hi]
  const step = (hi - lo) / (n - 1)
  const out: number[] = []
  for (let i = 0; i < n; i++) out.push(Math.max(lo, Math.min(hi, lo + step * i + (i === 0 || i === n - 1 ? 0 : (rng.next() - 0.5) * step * 0.5))))
  return out.sort((x, y) => x - y)
}

function build(a: any, T: number, names: { A: string; B: string }, o: { mode: '3d' | 'paper'; split: number; salt?: number }): Ev[] {
  const rng = makeRng(`human:${a.id}:${T}`)
  const ev: Ev[] = []
  const nm = (w: 'A' | 'B') => names[w]
  const lo = Math.min(0.3, T * 0.1), hi = Math.max(lo + 0.05, T - (a.kind === 'route' || a.kind === 'maze' ? 0.75 : 0.7))
  const whoOf = (i: number, n: number): 'A' | 'B' => (i < Math.floor(n * o.split) ? 'B' : 'A')
  switch (a.kind) {
    case 'spell': {
      // the client lights the incantation (Start), then each rune is drawn (3D: a stroke; paper: a tap) ~0.6 s apart
      const spell = spellFor(a.id, 1, o.salt ?? 0, a.data.length)
      ev.push({ at: 0.15, who: 'A', msg: { 'spell:attempt': 1 } })
      spell.forEach((n, i) => { const w = whoOf(i, spell.length); ev.push({ at: 0.7 + 0.62 * i + rng.next() * 0.08, who: w, msg: { [`spell:c:1:${i}`]: o.mode === 'paper' ? { n, by: nm(w) } : { n, by: nm(w), g: strokeFor(n) } } }) })
      break
    }
    case 'hidden': {
      const items = rng.shuffle(a.data.items.slice(0, a.data.items.length)).slice(0, a.data.required) as any[]
      const ts = spread(rng, items.length, lo, hi)
      items.forEach((it, i) => { const w = whoOf(i, items.length); ev.push({ at: ts[i]!, who: w, msg: { [`found:${it.name}`]: nm(w) } }) })
      break
    }
    case 'catch': {
      const goods = a.data.target, avoids = Math.min(2, Math.floor(goods / 4))
      const seq: ('g' | 'b')[] = Array.from({ length: goods + avoids }, () => 'g')
      for (let k = 0; k < avoids; k++) seq.splice(Math.floor(((k + 1) * seq.length) / (avoids + 2)), 0, 'b')
      // the "avoid" can only come after a catch (the client floors at 0); also make sure the very last item is a catch
      seq.splice(0, seq.length, ...seq.filter((_, i) => i > 0 || seq[0] === 'g'))
      while (seq.at(-1) !== 'g') seq.pop()
      const ts = spread(rng, seq.length, Math.max(lo, 0.25), hi)
      const mine: Record<string, number> = {}
      for (const w of ['A', 'B'] as const) if (w === 'A' || o.split > 0) ev.push({ at: lo * 0.5, who: w, msg: { [`catch:${nm(w)}`]: 0 } }) // start() writes 0
      for (const w of ['A', 'B'] as const) mine[w] = 0
      // the good catches total exactly `goods`; whoever is first in the split catches the early ones
      let goodSeen = 0
      seq.forEach((k, i) => {
        const w = k === 'g' ? whoOf(goodSeen, goods) : (o.split > 0 && goodSeen < goods * o.split ? 'B' : 'A')
        if (k === 'g') { mine[w]!++; goodSeen++ } else mine[w] = Math.max(0, mine[w]! - 1)
        ev.push({ at: ts[i]!, who: w, msg: { [`catch:${nm(w)}`]: mine[w]! } })
      })
      break
    }
    case 'dig': {
      const hz = Math.max(2, a.data.hazards - 1) // 2 players
      const b = generateDig(a.data.gridSize, hz, a.id)
      const safe = b.hazard.map((h, i) => (!h && i !== b.treasure ? i : -1)).filter((i) => i >= 0)
      const hazards = b.hazard.map((h, i) => (h ? i : -1)).filter((i) => i >= 0)
      const picks = [...rng.shuffle(safe).slice(0, 3), ...(hazards.length ? [hazards[rng.int(hazards.length)]!] : [])]
      const order = rng.shuffle(picks)
      const all = [...order, b.treasure]
      const ts = spread(rng, all.length, lo, hi)
      all.forEach((cell, i) => { const w = whoOf(i, all.length); ev.push({ at: ts[i]!, who: w, msg: { [`cell:${cell}`]: { by: nm(w), a: 0 } } }) })
      break
    }
    case 'route': {
      const b = generateRoute(a.data.gridSize, a.id)
      const rot = [...b.initialRot]
      const clicks: number[] = []
      for (let round = 0; round < 3; round++) rot.forEach((r, i) => { if (r !== 0) { rot[i] = (r + 1) % 4; clicks.push(i) } })
      const ts = spread(rng, clicks.length, lo, hi)
      const cur = [...b.initialRot], moves: Record<string, number> = { A: 0, B: 0 }
      clicks.forEach((tile, i) => {
        const w = whoOf(i, clicks.length)
        cur[tile] = (cur[tile]! + 1) % 4; moves[w]!++
        ev.push({ at: ts[i]!, who: w, msg: { [`rot:${tile}`]: cur[tile], [`rotby:${tile}`]: nm(w), [`rmoves:${nm(w)}`]: moves[w] } })
      })
      break
    }
    case 'match': {
      const k = a.data.pairs.length
      const cards = a.data.pairs.flatMap((p: any, kk: number) => [{ pair: kk, side: 'a' }, { pair: kk, side: 'b' }])
      const deck: { pair: number; side: string }[] = makeRng(`${a.id}:match:0`).shuffle(cards)
      const idx = (pair: number, side: string) => deck.findIndex((c) => c.pair === pair && c.side === side)
      const budget = Math.round(k * 3) + 2 // 2 players
      const misses = Math.min(2, Math.max(0, budget - k - 1))
      type Mv = { match: boolean; i1: number; i2: number; pair: number }
      const moves: Mv[] = []
      for (let p = 0; p < k; p++) {
        if (p > 0 && p <= misses) moves.push({ match: false, i1: idx(p, 'a'), i2: idx((p + 1) % k, 'b'), pair: -1 })
        moves.push({ match: true, i1: idx(p, 'a'), i2: idx(p, 'b'), pair: p })
      }
      const ts = spread(rng, moves.length, lo, Math.max(lo + 0.05, T - 0.75))
      const slot = moves.length > 1 ? (ts[1]! - ts[0]!) || 0.3 : 0.5
      const nmv: Record<string, number> = { A: 0, B: 0 }
      moves.forEach((m, i) => {
        const w = whoOf(i, moves.length)
        nmv[w]!++
        const t = ts[i]!
        ev.push({ at: t, who: w, msg: { [`peek:${nm(w)}`]: { a: 0, i: [m.i1] } } })
        ev.push({ at: t + 0.3 * slot, who: w, msg: { [`peek:${nm(w)}`]: { a: 0, i: [m.i1, m.i2] } } })
        ev.push({ at: t + 0.35 * slot, who: w, msg: m.match ? { [`moves:0:${nm(w)}`]: nmv[w], [`pair:0:${m.pair}`]: nm(w) } : { [`moves:0:${nm(w)}`]: nmv[w] } })
        ev.push({ at: t + 0.6 * slot, who: w, msg: { [`peek:${nm(w)}`]: null } })
      })
      break
    }
    case 'sequence': {
      const { rounds, startLength } = a.data
      const pads = 4 + (startLength >= 4 ? 1 : 0)
      const r2 = makeRng(`${a.id}:seq:1`)
      const melody: number[] = []
      for (let i = 0; i < startLength + rounds; i++) { let n = r2.int(pads); if (i > 0 && n === melody[i - 1] && r2.chance(0.6)) n = (n + 1 + r2.int(pads - 1)) % pads; melody.push(n) }
      ev.push({ at: lo * 0.5, who: 'A', msg: { 'seq:attempt': 1, 'seq:roster': [nm('A'), nm('B')].sort(), turn: null } }) // the Start button
      const presses: { r: number; i: number }[] = []
      for (let r = 0; r < rounds; r++) for (let i = 0; i < startLength + r; i++) presses.push({ r, i })
      const ts = spread(rng, presses.length, lo, hi)
      presses.forEach((p, i) => { const w = whoOf(i, presses.length); ev.push({ at: ts[i]!, who: w, msg: { [`seq:p:1:${p.r}:${p.i}`]: { n: melody[p.i], by: nm(w) } } }) })
      break
    }
    case 'rhythm': {
      const hits = Math.min(a.data.beats, a.data.required + 1)
      ev.push({ at: hi, who: 'A', msg: { [`rhythm:${nm('A')}`]: { hits, best: Math.max(3, hits - 2), score: Math.round(hits * 92 + rng.int(60)) } } })
      break
    }
    case 'maze': {
      const m = mazeFor(a), path = pathOf(m)
      const L = path.length - 1, dur = Math.max(0.3, hi - 0.2)
      if (o.mode === 'paper') {
        // one patch per step (STEP_MS pacing), exact cell centres
        path.forEach((c, i) => { if (i > 0) ev.push({ at: 0.2 + (dur * i) / L, who: 'A', msg: { [`pos:${nm('A')}`]: { x: c.x + 0.5, z: c.y + 0.5, t: 0 } } }) })
      } else {
        // 3D: the avatar glides along the path, position shared at ~5 Hz
        const seg = (u: number) => { const f = Math.min(L, Math.max(0, u * L)); const i = Math.min(L - 1, Math.floor(f)); const p = path[i]!, q = path[i + 1]!; const r = f - i; return { x: p.x + (q.x - p.x) * r + 0.5, z: p.y + (q.y - p.y) * r + 0.5 } }
        for (let t = 0.2; t < dur; t += 0.2) { const pos = seg(t / dur); ev.push({ at: 0.2 + t, who: 'A', msg: { [`pos:${nm('A')}`]: { x: Math.round(pos.x * 100) / 100, z: Math.round(pos.z * 100) / 100, t: 0 } } }) }
        const g = path.at(-1)!; ev.push({ at: 0.2 + dur, who: 'A', msg: { [`pos:${nm('A')}`]: { x: g.x + 0.5, z: g.y + 0.5, t: 0 } } })
      }
      break
    }
  }
  return ev.sort((x, y) => x.at - y.at)
}

// a wrong-but-well-formed answer (counts as "tried" so the day can be passed)
const wrongOf = (a: any): any => {
  switch (a.kind) {
    case 'cipher': return { answer: 'not the message' }
    case 'riddle': return { answer: 'zxqv' }
    case 'quiz': return { answer: a.data.questions.map((q: any) => (q.answer + 1) % 4) }
    case 'fib': return { answer: a.data.suspects.findIndex((s: any) => !s.isLie) }
    case 'count': return { answer: a.data.answer + 7 }
    case 'sort': return { answer: [...a.data.items].reverse() }
    case 'mix': return { answer: ['nonexistent ingredient'] }
    case 'pitch': return { answer: 'too short' }
    case 'sketch': return { answer: { image: 'x' } }
    default: return { success: false }
  }
}

// ---------------- one scenario ----------------
type Sc = { kind: string; scenario: string; pace?: number; absT?: number; mode?: '3d' | 'paper'; coop?: boolean; refuse?: boolean; reconnect?: boolean; retryFail?: boolean }
const log: string[] = []
async function runScenario(sc: Sc, idx: number) {
  const slot = slotFor(sc.kind), a = slot.act, way = slot.way
  const buf: string[] = []
  const ck = (cond: unknown, label: string, extra?: unknown) => { if (cond) { passes++; buf.push(`  ✓ ${label}`) } else { failures++; buf.push(`  ✗ ${label} ${extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)}`) } return !!cond }
  const min = minFull(a)
  const T = sc.absT ?? (sc.pace ?? 1.3) * min + (sc.pace && sc.pace < 1.2 ? 0.1 : 0)
  const label = `${sc.kind} / ${sc.scenario}`
  buf.push(`\n=== ${label}  (tale ${way.id} day ${slot.day}, server minimum ${min.toFixed(2)} s, claim at ${T.toFixed(2)} s)`)
  let accepted = 'n/a', detail = `min ${min.toFixed(1)}s, T ${T.toFixed(1)}s`
  try {
    const names = { A: `hann${idx}${suffix}`, B: `hbob${idx}${suffix}` }
    const [tA, tB] = await Promise.all([login(names.A), login(names.B)])
    const created = await (await api(tA, '/rooms', { wayId: way.id, name: 'human', trickster: false })).json() as any
    const code = created.code as string
    await api(tB, `/rooms/${code}/join`, {})
    let A = await connect(names.A, tA, code); const Bo = await connect(names.B, tB, code)
    await wait(300); send(A, { t: 'ready', ready: true }); send(Bo, { t: 'ready', ready: true }); await wait(300)
    send(A, { t: 'start' }); await wait(500)
    for (let d = 1; d < slot.day; d++) {
      send(A, { t: 'advance' }); await wait(400)
      for (const x of way.days[d - 1].activities) {
        if (HANDS.includes(x.kind)) { send(A, { t: 'act:enter', activityId: x.id }); await wait(150); send(A, { t: 'act:submit', activityId: x.id, success: false }) }
        else send(A, { t: 'act:submit', activityId: x.id, ...wrongOf(x) })
        await wait(1100)
      }
      send(A, { t: 'advance' }); await wait(500)
      const opt = way.days[d - 1].vote.options[0].id
      send(A, { t: 'vote', optionId: opt }); send(Bo, { t: 'vote', optionId: opt }); await wait(900)
      send(A, { t: 'advance' }); await wait(600)
    }
    send(A, { t: 'advance' }); await wait(500)
    if (!ck(A.state.phase === 'activities' && A.state.day === slot.day, 'reached the stations phase of the day', [A.state.phase, A.state.day])) throw new Error('could not reach day')
    const id = a.id as string
    const tokens0 = A.state.tokens
    const playerOf = (w: 'A' | 'B') => (w === 'A' ? A : Bo)
    // ---- the player walks into the station (both, so presence is real); the server stamps "opened" here
    const t0 = performance.now()
    const at = (s: number) => wait(Math.max(0, t0 + s * 1000 - performance.now()))
    send(A, { t: 'act:enter', activityId: id }); send(Bo, { t: 'act:enter', activityId: id })
    if (a.kind === 'spell') await wait(350) // the statue's runes are salted with the server's own opened-at stamp, which arrives with the station state
    const events = build(a, T, names, { mode: sc.mode ?? '3d', split: sc.coop ? 0.6 : 0, salt: Number(A.shared[id]?._srv?.opened ?? 0) })
    const resultsBefore = A.results.length
    // optional first lost round (the "Try again" flow): a failed rhythm/match run, reported as success:false
    if (sc.retryFail) {
      if (a.kind === 'rhythm') send(A, { t: 'act:shared', activityId: id, patch: { [`rhythm:${names.A}`]: { hits: Math.max(0, a.data.required - 3), best: 2, score: 300 } } })
      await wait(500)
      send(A, { t: 'act:submit', activityId: id, success: false, score: 300 }); await wait(500)
      ck(stat(A, id).status === 'open', 'a lost round is not a solve and does not break the next run')
    }
    let reconnected = false
    for (let i = 0; i < events.length; i++) {
      const e = events[i]!
      await at(e.at)
      if (sc.reconnect && !reconnected && e.at >= T * 0.5) {
        reconnected = true
        const before = Object.keys(A.shared[id] ?? {}).filter((k) => !k.startsWith('_')).length
        A.ws.close(); await wait(250)
        A = await connect(names.A, tA, code, A); await wait(400)
        send(A, { t: 'act:enter', activityId: id }); await wait(300)
        const after = Object.keys(A.shared[id] ?? {}).filter((k) => !k.startsWith('_')).length
        ck(A.state?.activities?.[id]?.status === 'open', 'after the reconnect the snapshot is back, station still open')
        ck(after >= before && (before > 0 || a.kind === 'rhythm'), `after the reconnect the station's shared state is intact (${before} → ${after} keys)`, [before, after])
      }
      send(playerOf(e.who), { t: 'act:shared', activityId: id, patch: e.msg })
    }
    // submit at T (the final celebration beat of the real clients is already inside T)
    await at(T)
    send(A, { t: 'act:submit', activityId: id, success: true, score: 100 })
    await wait(700)
    const claimAt = (performance.now() - t0) / 1000
    if (sc.refuse) {
      const r = A.results.slice(resultsBefore).filter((x) => x.activityId === id)
      const last = r.at(-1)
      ck(stat(A, id).status === 'open', `claim after ${claimAt.toFixed(1)} s (< minimum ${min.toFixed(1)} s) is not accepted`, stat(A, id))
      ck(last && last.ok === false && typeof last.message === 'string' && last.message.length > 20, 'the refusal is NOT silent: an act:result ok:false with a message arrives', last)
      ck(/quick/i.test(last?.message ?? '') && /again|check/i.test(last?.message ?? '') && !/cheat|spoof|forg|illegal/i.test(last?.message ?? ''), 'the message is friendly (says it was quick, tells the player to check again)', last?.message)
      ck(stat(A, id).attempts === 0, 'a refused claim counts no attempt and costs nothing', stat(A, id).attempts)
      ck(A.state.tokens === tokens0, 'no tokens for a refused claim')
      await at(min * 1.15 + 0.35)
      const nBefore = A.results.length
      send(A, { t: 'act:submit', activityId: id, success: true, score: 100 })
      await wait(900)
      const st = stat(A, id)
      const okRes = A.results.slice(nBefore).filter((x) => x.activityId === id && x.ok)
      accepted = ck(st.status === 'done' && st.submitter === names.A && okRes.length === 1, `the retry after ${((performance.now() - t0) / 1000).toFixed(1)} s is accepted exactly once, credited to the player`, [st, A.results.at(-1)]) ? 'refused (friendly) → retry accepted' : 'FAILED'
    } else {
      const st = stat(A, id)
      const okRes = A.results.slice(resultsBefore).filter((x) => x.activityId === id && x.ok)
      const good = st.status === 'done' && st.submitter === names.A && st.by.includes(names.A) && okRes.length === 1
      accepted = ck(good, `win accepted once at ${claimAt.toFixed(1)} s, credited to ${st?.submitter}`, [st, A.results.slice(resultsBefore).map((x) => ({ ok: x.ok, m: x.message }))]) ? 'accepted' : 'REFUSED/FAILED'
      if (sc.coop) ck(Object.keys(A.shared[id] ?? {}).some((k) => new RegExp(`${names.B}`).test(k) || JSON.stringify(A.shared[id]![k]).includes(names.B)), 'the friend\'s progress is in the shared state that was verified')
    }
    // exactly once: repeat claims by both change nothing
    const tok = A.state.tokens, doneAt = stat(A, id).at
    ck(tok > tokens0, 'tokens were awarded', [tok, tokens0])
    send(A, { t: 'act:submit', activityId: id, success: true, score: 100 }); send(Bo, { t: 'act:submit', activityId: id, success: true, score: 100 }); await wait(700)
    ck(A.state.tokens === tok && stat(A, id).at === doneAt, 'repeat claims by both players change nothing (accepted exactly once)')
    A.ws.close(); Bo.ws.close()
  } catch (e) { failures++; buf.push(`  ✗ scenario crashed: ${(e as Error).stack?.split('\n').slice(0, 3).join(' | ')}`); accepted = 'CRASH' }
  rows.push({ kind: sc.kind, scenario: sc.scenario, detail, result: accepted })
  log.push(buf.join('\n'))
}

// ---------------- scenario list ----------------
const scenarios: Sc[] = []
for (const kind of KINDS) {
  scenarios.push({ kind, scenario: 'near-min (min*1.1)', pace: 1.1 }, { kind, scenario: 'normal (1.3x)', pace: 1.3 }, { kind, scenario: 'slow (1.5x)', pace: 1.5 }, { kind, scenario: 'comfortable (2.5x)', pace: 2.5 })
  // (maze: walking 3.3 blocks/s always takes longer than its minimum, so a too-quick maze claim cannot happen to a walker)
  if (kind !== 'maze') scenarios.push({ kind, scenario: 'just below min -> friendly refusal -> retry', absT: Math.max(1.0, minFull(slotFor(kind).act) * 0.6), refuse: true })
  if (COLLAB.includes(kind)) scenarios.push({ kind, scenario: '2 players, friend pushed 60%, late finisher reports', pace: 1.3, coop: true })
}
{ const m = mazeFor(slotFor('maze').act), L = pathOf(m).length - 1
  scenarios.push({ kind: 'maze', scenario: `real walking speed 3.3 blocks/s (${L} blocks)`, absT: L / 3.3 + 1 }, { kind: 'maze', scenario: 'paper-mode, real step pace (120 ms/step)', absT: L * 0.12 + 1, mode: 'paper' }) }
scenarios.push({ kind: 'maze', scenario: 'paper-mode steps (near-min)', pace: 1.1, mode: 'paper' }, { kind: 'maze', scenario: 'paper-mode steps (slow 1.5x)', pace: 1.5, mode: 'paper' })
scenarios.push({ kind: 'spell', scenario: 'paper-mode taps (accessible fallback)', pace: 1.3, mode: 'paper' }, { kind: 'hidden', scenario: 'reconnect mid-game', pace: 1.5, reconnect: true }, { kind: 'maze', scenario: 'reconnect mid-game', pace: 1.5, reconnect: true }, { kind: 'match', scenario: 'reconnect mid-game', pace: 1.5, reconnect: true }, { kind: 'rhythm', scenario: 'lost round first, then a win', pace: 1.5, retryFail: true })

const BATCH = 8
for (let i = 0; i < scenarios.length; i += BATCH) await Promise.all(scenarios.slice(i, i + BATCH).map((s, j) => runScenario(s, i + j)))
console.log(log.join('\n'))
console.log('\n=== results table')
for (const r of rows.sort((x, y) => (x.kind + x.scenario).localeCompare(y.kind + y.scenario))) console.log(`${r.kind.padEnd(9)} ${r.scenario.padEnd(52)} ${r.detail.padEnd(22)} ${r.result}`)
console.log(`\n${failures ? '✗' : '✓'} ${passes} passed, ${failures} failed`)
process.exit(failures ? 1 : 0)
