// SOLVE INTEGRITY e2e — "a station is only ever solved by a genuine solve" (docs/SOLVE-INTEGRITY.md).
// Boots its OWN throwaway backends (random ports, temp DBs under /tmp/frostbound-qa, AI off; never :4000):
//   STRICT  backend: production behaviour (no test judge → sketch/pitch judges are "away" = fail closed, play-time scale 1)
//   LENIENT backend: FB_TEST_JUDGE=1 (deterministic stand-in for the AI judges) — only for the sketch/pitch positives.
// For one tale per group of the 17 station kinds present in the 100 ways it proves that opening / closing / re-opening,
// idling, skipping the day, empty / wrong / repeated / garbage submissions, wrong phase, a locked (future-day) station,
// a stranger outside the room, the AI pet (wrong answers, hands-on stations), hints (incl. the Oracle's last reveal),
// "fresh attempt" resets, spoofed `won`/`success` flags, forged shared-state patches and impersonation NEVER complete a
// station — and that only a real solve does, exactly once, with the right solver credited.
//   cd backend && bun scripts/solve-integrity-e2e.ts          (exit 0 = all green)
import { readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { pickPort, testDb, aiOffEnv } from './testenv'
import { winPatches, stepGap, strokeFor } from './lib/handson'
import { applyMuseumSpells } from '../src/game/play/museum'
import { spellFor } from '../src/game/play/runes'
import { minSeconds, verifyWin } from '../src/game/play/verify'

const cwd = join(import.meta.dir, '..')
const TEXT = ['cipher', 'riddle', 'quiz', 'fib', 'count', 'sort', 'mix']
const HANDS = ['sequence', 'rhythm', 'hidden', 'match', 'catch', 'dig', 'route', 'maze', 'spell']
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
let failures = 0, passes = 0
function check(cond: unknown, label: string, extra?: unknown) {
  if (cond) { passes++; console.log(`  ✓ ${label}`) } else { failures++; console.log(`  ✗ ${label}`, extra === undefined ? '' : JSON.stringify(extra).slice(0, 300)) }
}

// ---------------- backends ----------------
type Srv = { B: string; proc: ReturnType<typeof Bun.spawn>; db: string }
async function boot(tag: string, extra: Record<string, string>): Promise<Srv> {
  const port = pickPort(), db = await testDb('integrity-' + tag)
  const proc = Bun.spawn(['bun', '--no-env-file', 'src/index.ts'], { cwd, env: aiOffEnv({ PORT: String(port), DATABASE_URL: db, ...extra }), stdout: 'ignore', stderr: 'inherit' })
  const B = `http://127.0.0.1:${port}`
  for (let i = 0; i < 80; i++) { if (await fetch(`${B}/api/health`).then((r) => r.ok, () => false)) return { B, proc, db }; await wait(200) }
  console.error(`backend ${tag} did not come up`); process.exit(2)
}
const servers: Srv[] = []
function cleanup() { for (const s of servers) { s.proc.kill();} }
process.on('exit', cleanup); process.on('SIGINT', () => process.exit(130))
const suffix = Math.random().toString(36).slice(2, 6)

// ---------------- ways ----------------
const waysDir = join(cwd, 'data', 'ways')
const ways: any[] = readdirSync(waysDir).filter((f) => /^way-\d+\.json$/.test(f)).sort().map((f) => applyMuseumSpells(JSON.parse(readFileSync(join(waysDir, f), 'utf8')))) // the backend re-skins museum stations at load; the tests mirror it
const kindsPresent = new Set<string>(ways.flatMap((w) => w.days.flatMap((d: any) => d.activities.map((a: any) => a.kind))))
console.log('kinds in the 100 ways (museum skin applied):', [...kindsPresent].sort().join(' '), `(${kindsPresent.size})`)
check(kindsPresent.size === 18 && kindsPresent.has('spell'), 'all 17 stock kinds + the museum spell kind are present')
// one (tale, day) per group: greedy cover of every kind (earliest days first; the rarer kinds only appear on later days)
type Slot = { way: any; day: number }
const need = new Set(kindsPresent)
const plan: Slot[] = []
while (need.size) {
  let best: Slot | null = null, bs = 0
  for (const w of ways) w.days.forEach((d: any, di: number) => { const sc = new Set(d.activities.map((a: any) => a.kind).filter((k: string) => need.has(k))).size - di * 0.01; if (sc > bs) { bs = sc; best = { way: w, day: di + 1 } } })
  if (!best) break
  plan.push(best); for (const a of (best as Slot).way.days[(best as Slot).day - 1].activities) need.delete(a.kind)
}
console.log('rooms:', plan.map((s) => `${s.way.id}/d${s.day}[${s.way.days[s.day - 1].activities.map((a: any) => a.kind).join(',')}]`).join(' '))

// ---------------- players ----------------
type Player = { name: string; token: string; ws: WebSocket; state: any; results: any[]; shared: Record<string, any>; errors: string[]; last: number }
async function login(B: string, name: string) {
  const r = await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: name, password: 'secret1' }) })
  return (await r.json()).token as string
}
const api = (B: string, t: string, path: string, body?: unknown, method?: string) => fetch(`${B}/api${path}`, { method: method ?? (body ? 'POST' : 'GET'), headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
async function connect(B: string, name: string, token: string, code: string): Promise<Player> {
  const p: Player = { name, token, ws: null as any, state: null, results: [], shared: {}, errors: [], last: 0 }
  p.ws = await new Promise<WebSocket>((res, rej) => {
    const s = new WebSocket(`${B.replace('http', 'ws')}/ws?token=${token}&room=${code}`)
    s.onmessage = (e) => {
      const m = JSON.parse(String(e.data))
      if (m.t === 'snapshot') p.state = m.room; else if (m.t === 'patch') p.state = { ...p.state, ...m.room }
      else if (m.t === 'act:result') p.results.push(m)
      else if (m.t === 'act:shared') p.shared[m.activityId] = m.state
      else if (m.t === 'error') p.errors.push(m.message)
    }
    s.onopen = () => res(s); s.onerror = () => rej(new Error('ws error')); s.onclose = () => rej(new Error('ws closed'))
  })
  return p
}
const send = (p: Player, m: unknown) => p.ws.send(JSON.stringify(m))
/** one message per ≥560 ms per socket (the server allows 1/s sustained, burst 6) */
async function paced(p: Player, m: unknown) { const gap = 560 - (Date.now() - p.last); if (gap > 0) await wait(gap); p.last = Date.now(); send(p, m) }

// ---------------- answers ----------------
const rightOf = (a: any): any => {
  switch (a.kind) {
    case 'cipher': return { answer: a.data.plaintext }
    case 'riddle': return { answer: a.data.answer }
    case 'quiz': return { answer: a.data.questions.map((q: any) => q.answer) }
    case 'fib': return { answer: a.data.suspects.findIndex((s: any) => s.isLie) }
    case 'count': return { answer: a.data.answer }
    case 'sort': return { answer: a.data.items }
    case 'mix': return { answer: a.data.ingredients.filter((i: any) => i.correct).map((i: any) => i.name) }
    case 'pitch': return { answer: Array.from({ length: a.data.minWords + 12 }, (_, i) => `because${i}`).join(' ') }
    case 'sketch': return { answer: { image: 'data:image/png;base64,iVBORw0KGgo' + 'A'.repeat(3000) } }
  }
}
const wrongOf = (a: any, n = 0): any => {
  switch (a.kind) {
    case 'cipher': return { answer: `not the message ${n}` }
    case 'riddle': return { answer: `zxqv${n}` }
    case 'quiz': return { answer: a.data.questions.map((q: any) => (q.answer + 1) % 4) }
    case 'fib': return { answer: a.data.suspects.findIndex((s: any) => !s.isLie) }
    case 'count': return { answer: a.data.answer + 7 + n }
    case 'sort': return { answer: [...a.data.items].reverse() }
    case 'mix': return { answer: ['nonexistent ingredient'] }
    case 'pitch': return { answer: 'too short' }
    case 'sketch': return { answer: { image: 'x' } } // a blank canvas
    default: return { success: false, score: 0 }
  }
}
// payloads that are not an answer at all, or try to claim a win
const GARBAGE_TEXT = (a: any): any[] => [{}, { answer: '' }, { answer: null }, { answer: [] }, { answer: {} }, { answer: true }, { answer: [0] }, { success: true }, { success: true, score: 1000, won: true }, { won: true }, ...(a.kind === 'cipher' || a.kind === 'riddle' || a.kind === 'pitch' ? [{ answer: '    ' }, { answer: 'x'.repeat(5000) }] : [{ answer: 'nope' }])]
const GARBAGE_HANDS: any[] = [{}, { answer: 'win' }, { success: 'true' }, { success: 1 }, { success: null }, { won: true }, { success: true, won: true, score: 99999 }, { success: true }, { success: true, score: 1000 }]


// ---------------- the museum statue spell: the full negative set (forged / fast / wrong / replayed casts) ----------------
async function spellExtras(a: any, A: Player, Bo: Player, names: string[], ck: (c: unknown, l: string, x?: unknown) => void) {
  const [ann, bob] = names as [string, string]
  const sh = () => A.shared[a.id] ?? {}
  const L = a.data.length as number
  const opened = () => Number(sh()._srv?.opened ?? 0)
  const put = async (p: Player, patch: Record<string, unknown>) => { await paced(p, { t: 'act:shared', activityId: a.id, patch }); await wait(260) }
  const cast = (at: number, i: number, by: string, n?: number, g?: unknown) => { const t = spellFor(a.id, at, opened(), L); const nn = n ?? t[i]!; return { [`spell:c:${at}:${i}`]: { n: nn, by, g: g === undefined ? strokeFor(nn) : g } } }
  const state = () => stat(A, a.id)
  const base = Number(sh()['spell:attempt'] ?? 0)
  ck(opened() > 0, 'spell: the server stamped when the station was opened (the incantation is salted with it)', sh()._srv)
  // no incantation lit yet: a cast, a jumped attempt counter, and a claim all do nothing
  await put(A, cast(base + 1, 0, ann))
  ck(!(`spell:c:${base + 1}:0` in sh()), 'spell: a rune cast before any incantation was lit is dropped')
  await put(A, { 'spell:attempt': base + 5 }); await put(A, { 'spell:attempt': -1 }); await put(A, { 'spell:attempt': 1.5 })
  ck(Number(sh()['spell:attempt'] ?? 0) === base, 'spell: the attempt counter cannot jump / go negative / be fractional', sh()['spell:attempt'])
  await paced(A, { t: 'act:submit', activityId: a.id, success: true, score: 100 }); await wait(400)
  ck(state().status === 'open', 'spell: an unplayed station reported as won is refused', A.results.at(-1)?.message)
  await put(A, { 'spell:attempt': base + 1 })
  const at = base + 1
  ck(Number(sh()['spell:attempt']) === at, 'spell: lighting a fresh incantation (+1) is accepted')
  const t = spellFor(a.id, at, opened(), L)
  ck(new Set(t).size === t.length && t.length === L, 'spell: the seeded incantation has distinct runes', t)
  // wrong rune, right rune drawn as another rune, scribbles, dots, junk coordinates, impersonation, skipping ahead
  const other = (t[0]! + 1) % 6, other2 = (t[0]! + 2) % 6
  await put(A, cast(at, 0, ann, other)); await put(A, cast(at, 0, ann, other2))
  await put(A, cast(at, 0, ann, t[0], strokeFor(other))); await put(A, cast(at, 0, ann, t[0], strokeFor(other2)))
  await put(A, cast(at, 0, ann, t[0], [[10, 10], [11, 10], [12, 10], [13, 10]])) // a dot
  await put(A, cast(at, 0, ann, t[0], Array.from({ length: 12 }, (_, i) => [(i * 37) % 101, (i * 53) % 101]))) // a scribble
  await put(A, cast(at, 0, ann, t[0], Array.from({ length: 200 }, (_, i) => [i % 100, (i * 7) % 100]))) // oversized
  await put(A, cast(at, 0, ann, t[0], [[0.5, 1.5], [3, 4], [5, 6], [7, 8]])) // non-integer
  await put(A, cast(at, 0, ann, t[0], 'draw')); await put(A, cast(at, 0, ann, t[0], [[500, 500], [1, 1], [2, 2], [3, 3]]))
  await put(Bo, cast(at, 0, ann)) // bob tries to cast "as ann"
  await put(A, cast(at, 1, ann)) // skipping ahead of rune 0
  await put(A, { [`spell:c:${at}:0`]: 'win' }); await put(A, { [`spell:c:${at}:0`]: [t[0]] }); await put(A, { [`spell:c:${at}:0`]: null })
  const bad = Object.keys(sh()).filter((k) => k.startsWith(`spell:c:${at}:`))
  ck(bad.length === 0, 'spell: wrong rune / wrong drawing / dot / scribble / oversize / junk coordinates / impersonation / skipped runes are all dropped', bad)
  // a true first rune is accepted (and stored without any smuggled extra fields); a second one within ~half a second is not (nobody draws that fast)
  await put(A, { [`spell:c:${at}:0`]: { ...cast(at, 0, ann)[`spell:c:${at}:0`], extra: 'x'.repeat(30) } })
  ck(sh()[`spell:c:${at}:0`] && !('extra' in sh()[`spell:c:${at}:0`]), 'spell: a stored cast is canonical (n, by, g only)', sh()[`spell:c:${at}:0`])
  ck(sh()[`spell:c:${at}:0`]?.by === ann && sh()[`spell:c:${at}:0`]?.n === t[0], 'spell: a rune drawn true is accepted, credited to its caster', sh()[`spell:c:${at}:0`])
  send(Bo, { t: 'act:shared', activityId: a.id, patch: cast(at, 1, bob) }); await wait(150)
  ck(!(`spell:c:${at}:1` in sh()), 'spell: the next rune a fraction of a second later is dropped (faster than a person can draw)')
  await wait(600)
  await put(Bo, cast(at, 1, bob))
  ck(sh()[`spell:c:${at}:1`]?.by === bob, 'spell: a friend may cast the next rune once a person could have drawn it')
  await put(Bo, cast(at, 0, bob)) // replay / overwrite a rune that is already cast
  ck(sh()[`spell:c:${at}:0`]?.by === ann, 'spell: a cast rune is final (append-only; an overwrite by a friend is dropped)')
  // fizzles: your own counter only, one at a time; the claim of an unfinished incantation is refused
  await put(Bo, { [`spell:fz:${at}:${ann}`]: 1 }); await put(Bo, { [`spell:fz:${at}:${bob}`]: 2 }); await put(Bo, { [`spell:fz:${at + 3}:${bob}`]: 1 })
  ck(sh()[`spell:fz:${at}:${ann}`] === undefined && sh()[`spell:fz:${at}:${bob}`] === undefined && sh()[`spell:fz:${at + 3}:${bob}`] === undefined, 'spell: fizzle counters of another player / jumping by 2 / for another attempt are dropped')
  await paced(A, { t: 'act:submit', activityId: a.id, success: true, score: 100 }); await wait(400)
  ck(state().status === 'open', 'spell: a half-cast incantation reported as won is refused', A.results.at(-1)?.message)
  // three fizzles collapse the incantation: casting stops and a claim is refused, even with every rune in place later
  await put(Bo, { [`spell:fz:${at}:${bob}`]: 1 }); await put(A, { [`spell:fz:${at}:${ann}`]: 1 }); await put(A, { [`spell:fz:${at}:${ann}`]: 2 })
  await wait(600)
  if (L > 2) await put(A, cast(at, 2, ann))
  ck(L <= 2 || !(`spell:c:${at}:2` in sh()), 'spell: after three fizzles the incantation has collapsed — further runes are dropped (bounded attempts, no brute force)')
  await paced(A, { t: 'act:submit', activityId: a.id, success: true, score: 100 }); await wait(400)
  ck(state().status === 'open', 'spell: a collapsed incantation cannot be claimed', A.results.at(-1)?.message)
  // a fresh incantation has new runes; replaying the old casts into it, or old keys under the old attempt, does nothing
  await put(A, { 'spell:attempt': at + 1 })
  const t2 = spellFor(a.id, at + 1, opened(), L)
  const i2 = t2.findIndex((n, i) => n !== t[i])
  if (i2 >= 0) {
    await put(A, { [`spell:c:${at + 1}:${i2}`]: { n: t[i2], by: ann, g: strokeFor(t[i2]!) } })
    ck(!(`spell:c:${at + 1}:${i2}` in sh()), 'spell: runes replayed from the collapsed incantation do not fit the fresh one')
  }
  await put(A, cast(at, 2, ann))
  ck(!(`spell:c:${at}:2` in sh()), 'spell: late casts for the old incantation are dropped')
  ck(state().status === 'open', 'spell: nothing above solved the station')
}

// ---------------- one room ----------------
const stat = (p: Player, id: string) => p.state.activities[id]
let solvedByKind: Record<string, boolean> = {}

async function playRoom(S: Srv, slot: Slot, idx: number, opts: { solveJudged?: boolean; label: string }) {
  const way = slot.way, day = slot.day
  const B = S.B
  const buf: string[] = []
  const say = (...x: unknown[]) => buf.push(x.join(' '))
  const ck = (cond: unknown, label: string, extra?: unknown) => { if (cond) { passes++; buf.push(`  ✓ ${label}`) } else { failures++; buf.push(`  ✗ ${label} ${extra === undefined ? '' : JSON.stringify(extra).slice(0, 300)}`) } }
  try {
  say(`\n=== room ${idx + 1}: tale ${way.id} — ${opts.label} — ${way.days[0].activities.map((a: any) => `${a.id}:${a.kind}`).join(' ')}`)
  const names = [`ann${idx}${suffix}`, `bob${idx}${suffix}`], carlName = `carl${idx}${suffix}`
  const [tA, tB, tC] = await Promise.all([login(B, names[0]!), login(B, names[1]!), login(B, carlName)])
  const created = await (await api(B, tA, '/rooms', { wayId: way.id, name: 'integrity', trickster: false })).json() as any
  const code = created.code as string
  await api(B, tB, `/rooms/${code}/join`, {})
  const A = await connect(B, names[0]!, tA, code), Bo = await connect(B, names[1]!, tB, code)
  await wait(300)
  send(A, { t: 'ready', ready: true }); send(Bo, { t: 'ready', ready: true }); await wait(300)
  send(A, { t: 'start' }); await wait(500)
  // reach the day under test the way players do: try every station, move on, vote, turn the page
  const wait2 = async (ms: number) => wait(ms)
  for (let d = 1; d < day; d++) {
    send(A, { t: 'advance' }); await wait2(400)
    for (const a of way.days[d - 1].activities) {
      if (HANDS.includes(a.kind)) { send(A, { t: 'act:enter', activityId: a.id }); await wait2(150); await paced(A, { t: 'act:submit', activityId: a.id, success: false }) }
      else await paced(A, { t: 'act:submit', activityId: a.id, ...wrongOf(a) })
      await wait2(250)
    }
    send(A, { t: 'advance' }); await wait2(500) // → vote
    const opt = way.days[d - 1].vote.options[0].id
    send(A, { t: 'vote', optionId: opt }); send(Bo, { t: 'vote', optionId: opt }); await wait2(900)
    send(A, { t: 'advance' }); await wait2(600) // twist → next day intro
    if (A.state.day !== d + 1) say(`  (day ${d}: stuck in ${A.state.phase}, day ${A.state.day})`)
  }
  say(`\n=== room ${idx + 1}: tale ${way.id} day ${day} — ${opts.label} — ${way.days[day - 1].activities.map((a: any) => `${a.id}:${a.kind}`).join(' ')}`)
  const acts: any[] = way.days[day - 1].activities
  const day2: any[] = way.days[day]?.activities ?? []

  // ---- wrong phase: the intro is not the stations phase
  ck(A.state.phase === 'intro' && A.state.day === day, `day ${day} intro`)
  for (const a of acts) { const pl = TEXT.includes(a.kind) || a.kind === 'pitch' ? rightOf(a) : { success: true, score: 100 }; await paced(A, { t: 'act:submit', activityId: a.id, ...pl }) }
  await wait(500)
  ck(acts.every((a) => stat(A, a.id).status === 'open' && stat(A, a.id).attempts === 0), 'wrong phase: correct answers / success flags during the intro solve nothing and count nothing', acts.map((a) => stat(A, a.id)))
  send(A, { t: 'advance' }); await wait(500)
  ck(A.state.phase === 'activities', 'stations open')
  const tokens0 = A.state.tokens, meter0 = A.state.meter

  // ---- a stranger outside the room cannot even attach to it
  {
    const ok = await new Promise<boolean>((res) => {
      const s = new WebSocket(`${B.replace('http', 'ws')}/ws?token=${tC}&room=${code}`)
      let got = false
      s.onmessage = (e) => { if (JSON.parse(String(e.data)).t === 'snapshot') got = true }
      s.onclose = () => res(!got); s.onerror = () => res(!got)
      setTimeout(() => { res(!got); try { s.close() } catch {} }, 1500)
    })
    ck(ok, 'a player who is not in the room cannot attach to it (no snapshot, so cannot submit)')
  }

  // ---- open every station (the server stamps "opened"); bob only watches the first one
  const t0 = Date.now()
  for (const a of acts) await paced(A, { t: 'act:enter', activityId: a.id })
  await wait(300)

  // ---- opening / closing / re-opening / idling complete nothing
  send(A, { t: 'act:leave', activityId: acts[0].id }); await wait(150)
  send(A, { t: 'act:enter', activityId: acts[0].id }); send(Bo, { t: 'act:enter', activityId: acts[0].id }); await wait(300)
  send(Bo, { t: 'act:leave', activityId: acts[0].id }); await wait(150)
  ck(acts.every((a) => stat(A, a.id).status === 'open' && stat(A, a.id).attempts === 0), 'opening, closing and re-opening stations completes nothing')

  // ---- a locked (future-day) station: correct answers for tomorrow's stations
  for (const a of day2) { const pl = a.kind === 'sketch' || a.kind === 'pitch' || TEXT.includes(a.kind) ? rightOf(a) : { success: true, score: 100 }; await paced(Bo, { t: 'act:submit', activityId: a.id, ...pl }) }
  await wait(500)
  ck(day2.every((a) => stat(A, a.id).status === 'open' && stat(A, a.id).attempts === 0), 'locked station: tomorrow\'s stations refuse correct answers today')

  // ---- the AI pet (MCP) — wrong answers must never solve, hands-on is refused
  let petName = '', mcp: Client | null = null
  const textActs = acts.filter((a) => TEXT.includes(a.kind))
  {
    const pr = await (await api(B, tA, '/companion/pair', { kind: 'claude', name: 'Biscuit' })).json() as any
    mcp = new Client({ name: 'integrity', version: '1' })
    await mcp.connect(new StreamableHTTPClientTransport(new URL(String(pr.mcpUrl).replace(/^https?:\/\/[^/]+/, B))))
    petName = `Biscuit (${names[0]}'s companion)`
    await wait(400)
  }
  const call = async (name: string, args: Record<string, unknown>) => { const r: any = await mcp!.callTool({ name, arguments: args }); await wait(1150); return { ok: !r.isError, text: (r.content ?? []).map((c: any) => c.text).join('\n') as string } }
  for (const a of acts.filter((x) => HANDS.includes(x.kind) || x.kind === 'sketch')) {
    for (const ans of ['win', { success: true }, '']) { const r = await call('submit_answer', { stationId: a.id, answer: ans as any }); ck(!r.ok, `pet submit_answer on ${a.kind} (${JSON.stringify(ans)}) is refused`, r.text) }
  }
  for (const [ti, a] of textActs.entries()) {
    for (let n = 0; n < (ti === 0 ? 5 : 2); n++) await call('submit_answer', { stationId: a.id, answer: (() => { const w = wrongOf(a, n).answer; return w as any })() })
    const r = await call('submit_answer', { stationId: a.id, answer: '' })
    ck(!r.ok || !/Solved/.test(r.text), `pet: empty answer on ${a.kind} does not solve`, r.text)
  }
  await wait(300)
  for (const a of textActs) ck(stat(A, a.id).status === 'open', `pet: wrong answers on ${a.kind} leave it open (the old "Oracle takes pity" at attempt 4 is gone)`, stat(A, a.id))

  // ---- text stations: garbage, wrong, repeated, hints
  for (const a of acts.filter((x) => TEXT.includes(x.kind) || x.kind === 'pitch' || x.kind === 'sketch')) {
    const before = stat(A, a.id).attempts
    let who = 0
    for (const g of GARBAGE_TEXT(a)) { await paced(who++ % 2 ? Bo : A, { t: 'act:submit', activityId: a.id, ...g }) }
    await wait(500)
    ck(stat(A, a.id).status === 'open' && stat(A, a.id).attempts === before, `${a.kind}: empty / null / [] / {} / true / bare success / won-flag / oversized payloads: refused, not counted, not solved`, stat(A, a.id))
    for (let n = 0; n < 5; n++) await paced(n % 2 ? Bo : A, { t: 'act:submit', activityId: a.id, ...wrongOf(a, n) })
    await wait(700)
    ck(stat(A, a.id).status === 'open', `${a.kind}: five wrong answers in a row do not solve it`, stat(A, a.id))
    // repeated identical wrong submits: still nothing
    for (let n = 0; n < 3; n++) await paced(n % 2 ? Bo : A, { t: 'act:submit', activityId: a.id, ...wrongOf(a, 0) })
    await wait(500)
    ck(stat(A, a.id).status === 'open', `${a.kind}: repeated identical wrong submits do not solve it`)
    // hints: the Oracle may help (even spell it out) but never solves
    const hints: string[] = []
    for (let h = 0; h < 5; h++) { const r = await api(B, tA, `/rooms/${code}/hint/${a.id}`, {}); const j = await r.json() as any; hints.push(j.hint ?? `ERR:${j.error}`) }
    await wait(300)
    ck(stat(A, a.id).status === 'open', `${a.kind}: five Oracle hints (incl. the last reveal) do not solve it`, hints)
    if (TEXT.includes(a.kind)) ck(hints.slice(0, 3).every((h) => !h.startsWith('ERR')) && /takes pity/.test(hints[3] ?? '') && hints[4]!.startsWith('ERR'), `${a.kind}: 3 nudges, then (after 4 misses) one plain reveal, then silence`, hints)
  }

  // ---- hands-on stations
  const hands = acts.filter((a) => HANDS.includes(a.kind))
  const need = (a: any) => minSeconds(a) * 1000
  for (const a of hands) {
    const before = stat(A, a.id).attempts
    let who = 0
    for (const g of GARBAGE_HANDS) await paced(who++ % 2 ? Bo : A, { t: 'act:submit', activityId: a.id, ...g })
    await wait(500)
    ck(stat(A, a.id).status === 'open' && stat(A, a.id).attempts === before, `${a.kind}: bare / spoofed {success:true}, {won:true}, strings, numbers, null: no verdict, nothing counted, not solved`, stat(A, a.id))
    // forged shared state: another player's keys, someone else's credit, the server-only _srv, absurd counters
    const forged: Record<string, unknown>[] = [
      { [`pos:${names[0]}`]: { x: 1, z: 1 }, [`catch:${names[0]}`]: 99, [`rhythm:${names[0]}`]: { hits: 99, best: 99, score: 9999 } },
      { _srv: { opened: 1, walk: { [names[1]!]: 9999 } } },
      { [`found:${(a.data.items?.[0]?.name) ?? 'x'}`]: names[0], [`pair:0:0`]: names[0], 'rot:0': 77, 'cell:0': { by: names[0], a: 0 } },
    ]
    for (const f of forged) { await paced(Bo, { t: 'act:shared', activityId: a.id, patch: f }); await wait(120) }
    await wait(300)
    const sh = A.shared[a.id] ?? {}
    ck(!(`pos:${names[0]}` in sh) && sh[`catch:${names[0]}`] === undefined && sh[`rhythm:${names[0]}`] === undefined && !(sh._srv?.walk?.[names[1]!] > 100) && sh[`pair:0:0`] === undefined && (a.kind !== 'route' || sh['rot:0'] !== 77), `${a.kind}: forged shared-state patches (other player's keys, borrowed credit, _srv, junk values) are dropped`, Object.keys(sh).slice(0, 8))
    // "fresh attempt" / retry resets are not a success
    await paced(A, { t: 'act:shared', activityId: a.id, patch: { 'dig:attempt': 1, 'match:attempt': 1, 'seq:attempt': 1 } }); await wait(200)
    ck(stat(A, a.id).status === 'open', `${a.kind}: a "fresh attempt" reset is not a solve`)
    // partial progress is not a win
    const patches = winPatches(a, names[0]!, names, A.shared[a.id] ?? {})
    const part = a.kind === 'route' ? [] : patches.slice(0, Math.floor(patches.length * 0.4))
    const simulated: Record<string, any> = { _srv: { opened: 1, enter: { [names[0]!]: 1 }, walk: { [names[0]!]: 0 } } }
    for (const p of part) Object.assign(simulated, p)
    const isWinAlready = verifyWin(a, simulated, names[0]!, names, 1e12).ok
    if (!isWinAlready) {
      for (const p of part) { send(A, { t: 'act:shared', activityId: a.id, patch: p }); await wait(stepGap(a)) }
      await paced(A, { t: 'act:submit', activityId: a.id, success: true, score: 100 }); await wait(500)
      ck(stat(A, a.id).status === 'open', `${a.kind}: a half-played station reported as a win is refused`, A.results.at(-1)?.message)
    }
    // success:false reports are a try (not a solve): counted once the player is inside
    await paced(A, { t: 'act:submit', activityId: a.id, success: false, score: 0 }); await wait(400)
    ck(stat(A, a.id).status === 'open', `${a.kind}: a lost round ("Try again") is not a solve`)
    if (a.kind === 'spell') await spellExtras(a, A, Bo, names, ck)
  }
  // a stranger-to-the-station cannot report a lost round for someone else's game: bob never entered → refused, uncounted
  if (hands[0]) {
    const a = hands[0], before = stat(A, a.id).attempts
    await paced(Bo, { t: 'act:submit', activityId: a.id, success: false, score: 0 }); await wait(300)
    ck(stat(A, a.id).attempts === before, `${a.kind}: a failure report from someone who never entered the station is ignored`)
  }
  // idle: nothing times out into a solve
  await wait(2500)
  ck(acts.every((a) => stat(A, a.id).status === 'open'), 'idling (timeouts) completes nothing')
  ck(A.state.tokens === tokens0, 'no tokens were awarded by any of the above', [A.state.tokens, tokens0])

  // ---- genuine solves (skip the AI-judged ones in the strict backend: those stay unsolved to prove the day-skip)
  const judged = acts.filter((a) => a.kind === 'sketch' || a.kind === 'pitch')
  let solvedCount = 0
  for (const a of acts.filter((x) => TEXT.includes(x.kind))) {
    // bob solves the text stations → bob is the solver
    const before = A.results.length
    await paced(Bo, { t: 'act:submit', activityId: a.id, ...rightOf(a) }); await wait(700)
    const st = stat(A, a.id); solvedCount++
    ck(st.status === 'done' && st.submitter === names[1] && st.by.includes(names[1]), `${a.kind}: the correct answer solves it, credited to its solver (${st.submitter})`, st)
    solvedByKind[a.kind] = st.status === 'done'
    const tokensNow = A.state.tokens, at = st.at, meterNow = A.state.meter
    for (const p of [A, Bo, A]) await paced(p, { t: 'act:submit', activityId: a.id, ...rightOf(a) })
    for (const p of [A, Bo]) await paced(p, { t: 'act:submit', activityId: a.id, ...wrongOf(a) })
    await wait(500)
    ck(stat(A, a.id).at === at && A.state.tokens === tokensNow && A.state.meter === meterNow && stat(A, a.id).submitter === names[1], `${a.kind}: solved once — repeated submits change neither tokens, meter, time nor credit`)
    void before
  }
  for (const a of hands) {
    const pl = winPatches(a, names[0]!, names, A.shared[a.id] ?? {})
    // rhythm / maze verify the SUBMITTER's own game: a friend cannot cash in someone else's run
    if (a.kind === 'rhythm' || a.kind === 'maze') {
      for (const p of pl) { send(A, { t: 'act:shared', activityId: a.id, patch: p }); await wait(stepGap(a)) }
      await paced(Bo, { t: 'act:submit', activityId: a.id, success: true, score: 100 }); await wait(500)
      ck(stat(A, a.id).status === 'open', `${a.kind}: a friend's win report cannot cash in another player's run`, A.results.at(-1)?.message)
      if (a.kind === 'rhythm') { /* state already complete */ }
    } else {
      for (const p of pl) { send(A, { t: 'act:shared', activityId: a.id, patch: p }); await wait(stepGap(a)) }
    }
    // the game state now shows a real win — reporting it before the server's own clock allows is "too quick"
    const sinceOpen = Date.now() - t0
    await paced(A, { t: 'act:submit', activityId: a.id, success: true, score: 100 }); await wait(500)
    const quick = sinceOpen < need(a) - 400
    if (quick) ck(stat(A, a.id).status === 'open', `${a.kind}: a "win" reported faster than humanly possible (${Math.round(sinceOpen)} ms < ${Math.round(need(a))} ms) is refused`, A.results.at(-1)?.message)
    if (stat(A, a.id).status !== 'done') {
      await wait(Math.max(0, need(a) - (Date.now() - t0)) + (a.kind === 'rhythm' || a.kind === 'maze' ? 2500 : 0) + 400)
      await paced(A, { t: 'act:submit', activityId: a.id, success: true, score: 100 }); await wait(700)
    }
    const st = stat(A, a.id)
    ck(st.status === 'done' && st.submitter === names[0] && st.by.includes(names[0]!), `${a.kind}: a genuinely played & verified win solves it, credited to ${st.submitter}`, [st, A.results.at(-1)?.message])
    solvedByKind[a.kind] = st.status === 'done'; solvedCount++
    const tokensNow = A.state.tokens, at = st.at
    await paced(A, { t: 'act:submit', activityId: a.id, success: true, score: 100 }); await paced(Bo, { t: 'act:submit', activityId: a.id, success: true, score: 100 })
    await paced(A, { t: 'act:shared', activityId: a.id, patch: { 'dig:attempt': 5, 'seq:attempt': 5, 'match:attempt': 5 } }); await wait(500)
    ck(stat(A, a.id).at === at && A.state.tokens === tokensNow, `${a.kind}: solved once — a repeat claim / reset changes nothing`)
  }

  // ---- AI-judged: strict backend fails closed; lenient needs a real pass
  for (const a of judged) {
    if (!opts.solveJudged) {
      await paced(A, { t: 'act:submit', activityId: a.id, ...rightOf(a) }); await wait(800)
      ck(stat(A, a.id).status === 'open', `${a.kind}: with the judges away (AI down) even a good ${a.kind} is NOT passed (fail closed)`, A.results.at(-1))
      ck(/away|moment|cocoa/i.test(A.results.at(-1)?.message ?? ''), `${a.kind}: the player is told the judges are away, kindly`, A.results.at(-1)?.message)
    }
  }

  // ---- the pet's one CORRECT answer is the only thing that solves a text station for it
  if (textActs.length && opts.label.startsWith('pet-solve')) { /* placeholder */ }

  // ---- skip the day with the unsolved stations: they stay unsolved ("failed"), nothing is credited
  const unsolved = acts.filter((a) => stat(A, a.id).status !== 'done')
  for (const a of unsolved) { const tryOnce = HANDS.includes(a.kind) ? { success: false } : wrongOf(a); await paced(A, { t: 'act:submit', activityId: a.id, ...tryOnce }); await wait(200) }
  await wait(400)
  const tokensBeforeSkip = A.state.tokens
  send(A, { t: 'advance', from: 'activities', day }); await wait(800)
  if (unsolved.length) {
    ck(A.state.phase === 'vote', 'host moves the group on with unsolved stations', A.state.phase)
    ck(unsolved.every((a) => stat(A, a.id).status === 'failed'), `skipped stations are marked failed, never solved (${unsolved.map((a) => a.kind).join(',')})`, unsolved.map((a) => stat(A, a.id).status))
    ck(A.state.tokens === tokensBeforeSkip, 'skipping awards nothing')
    for (const a of unsolved) { const pl = TEXT.includes(a.kind) || a.kind === 'pitch' || a.kind === 'sketch' ? rightOf(a) : { success: true }; await paced(A, { t: 'act:submit', activityId: a.id, ...pl }) }
    await wait(500)
    ck(unsolved.every((a) => stat(A, a.id).status === 'failed'), 'after the day is over, a late (even correct) answer to a skipped station does not resurrect it')
  }
  await mcp!.close().catch(() => {})
  A.ws.close(); Bo.ws.close()
  void meter0; void petName
  } catch (e) { failures++; buf.push(`  ✗ room ${idx + 1} crashed: ${(e as Error).stack?.split('\n').slice(0, 4).join(' | ')}`) }
  console.log(buf.join('\n'))
}

// ---------------- speed limit: a perfectly played state reported before a human could have played it ----------------
async function quickRoom(S: Srv, slot: Slot, idx: number) {
  const B = S.B, buf: string[] = []
  const ck = (cond: unknown, label: string, extra?: unknown) => { if (cond) { passes++; buf.push(`  ✓ ${label}`) } else { failures++; buf.push(`  ✗ ${label} ${extra === undefined ? '' : JSON.stringify(extra).slice(0, 300)}`) } }
  const names = [`qa${idx}${suffix}`, `qb${idx}${suffix}`]
  const [tA, tB] = await Promise.all(names.map((n) => login(B, n)))
  const { code } = await (await api(B, tA!, '/rooms', { wayId: slot.way.id, name: 'quick', trickster: false })).json() as any
  await api(B, tB!, `/rooms/${code}/join`, {})
  const A = await connect(B, names[0]!, tA!, code), Bo = await connect(B, names[1]!, tB!, code)
  await wait(300); send(A, { t: 'ready', ready: true }); send(Bo, { t: 'ready', ready: true }); await wait(300)
  send(A, { t: 'start' }); await wait(500); send(A, { t: 'advance' }); await wait(500)
  buf.push(`\n=== speed limit, tale ${slot.way.id}`)
  const hands = slot.way.days[0].activities.filter((a: any) => HANDS.includes(a.kind) && ['hidden', 'route', 'dig', 'catch', 'match', 'sequence'].includes(a.kind))
  const t0 = Date.now()
  for (const a of hands) send(A, { t: 'act:enter', activityId: a.id })
  await wait(200)
  for (const a of hands) for (const p of winPatches(a, names[0]!, names, A.shared[a.id] ?? {})) { send(A, { t: 'act:shared', activityId: a.id, patch: p }); await wait(25) }
  for (const a of hands) { await paced(A, { t: 'act:submit', activityId: a.id, success: true, score: 100 }) }
  await wait(400)
  const since = Date.now() - t0
  for (const a of hands) {
    const min = minSeconds(a) * 1000
    ck(since >= min || (stat(A, a.id).status === 'open'), `${a.kind}: a flawless state reported after ${since} ms (< ${Math.round(min)} ms minimum) is refused as too quick`, [stat(A, a.id), A.results.at(-1)])
    ck(since >= min || A.results.some((r) => r.activityId === a.id && /quick/i.test(r.message)), `${a.kind}: and the player is told to play it through properly`, A.results.filter((r) => r.activityId === a.id).at(-1))
  }
  ck(hands.some((a) => since < minSeconds(a) * 1000), 'the speed-limit scenario really was faster than the minimum for at least one station', since)
  await wait(Math.max(...hands.map((a) => minSeconds(a) * 1000)) - (Date.now() - t0) + 300)
  for (const a of hands) await paced(A, { t: 'act:submit', activityId: a.id, success: true, score: 100 })
  await wait(600)
  for (const a of hands) ck(stat(A, a.id).status === 'done' && stat(A, a.id).submitter === names[0], `${a.kind}: the same state is accepted once the minimum play time has genuinely passed`, stat(A, a.id))
  A.ws.close(); Bo.ws.close()
  console.log(buf.join('\n'))
}

// ---------------- run ----------------
const strict = await boot('strict', { FB_TEST_JUDGE: '', FB_PLAY_SCALE: '1' }); servers.push(strict)
console.log('strict backend', strict.B)
await Promise.all([quickRoom(strict, plan.find((p) => p.way.days[p.day - 1].activities.some((a: any) => a.kind === 'hidden'))!, 0), quickRoom(strict, plan.find((p) => p.way.days[p.day - 1].activities.some((a: any) => a.kind === 'route'))!, 1)])
for (let i = 0; i < plan.length; i += 4) await Promise.all(plan.slice(i, i + 4).map((w, j) => playRoom(strict, w, i + j, { label: 'strict (AI judges away, play-time scale 1)' })))

// ---------------- the AI-judged kinds with the deterministic stand-in judge ----------------
const lenient = await boot('lenient', { FB_TEST_JUDGE: '1', FB_PLAY_SCALE: '1' }); servers.push(lenient)
console.log('\nlenient backend (stand-in judge)', lenient.B)
{
  let w: any = null, jd = 1
  for (const x of ways) { const di = x.days.findIndex((d: any) => d.activities.some((a: any) => a.kind === 'sketch') && d.activities.some((a: any) => a.kind === 'pitch')); if (di >= 0 && (!w || di < jd - 1)) { w = x; jd = di + 1 } }
  const B = lenient.B
  const names = [`pann${suffix}`, `pbob${suffix}`]
  const [tA, tB] = await Promise.all(names.map((n) => login(B, n)))
  const { code } = await (await api(B, tA!, '/rooms', { wayId: w.id, name: 'judged', trickster: false })).json() as any
  await api(B, tB!, `/rooms/${code}/join`, {})
  const A = await connect(B, names[0]!, tA!, code), Bo = await connect(B, names[1]!, tB!, code)
  await wait(300); send(A, { t: 'ready', ready: true }); send(Bo, { t: 'ready', ready: true }); await wait(300)
  send(A, { t: 'start' }); await wait(500)
  for (let d = 1; d < jd; d++) {
    send(A, { t: 'advance' }); await wait(400)
    for (const a of w.days[d - 1].activities) {
      if (HANDS.includes(a.kind)) { send(A, { t: 'act:enter', activityId: a.id }); await wait(150); await paced(A, { t: 'act:submit', activityId: a.id, success: false }) }
      else await paced(A, { t: 'act:submit', activityId: a.id, ...wrongOf(a) })
      await wait(250)
    }
    send(A, { t: 'advance' }); await wait(500)
    const opt = w.days[d - 1].vote.options[0].id
    send(A, { t: 'vote', optionId: opt }); send(Bo, { t: 'vote', optionId: opt }); await wait(900)
    send(A, { t: 'advance' }); await wait(600)
  }
  send(A, { t: 'advance' }); await wait(500)
  console.log(`=== AI-judged stations on tale ${w.id} day ${jd}`)
  const pitches = w.days[jd - 1].activities.filter((a: any) => a.kind === 'pitch'), sketches = w.days[jd - 1].activities.filter((a: any) => a.kind === 'sketch')
  for (const a of pitches) {
    const tooShort = 'we should share'
    const padded = Array.from({ length: a.data.minWords + 10 }, () => 'cocoa').join(' ')
    for (const t of [tooShort, padded, tooShort, padded, padded, tooShort]) await paced(A, { t: 'act:submit', activityId: a.id, answer: t })
    for (const bad of [{}, { answer: '' }, { answer: null }, { answer: true }, { success: true }, { answer: ['a'] }]) await paced(Bo, { t: 'act:submit', activityId: a.id, ...bad })
    await wait(700)
    check(stat(A, a.id).status === 'open', 'pitch: too short / padded with one repeated word / empty / garbage ×6 (past the old persistence threshold) never pass', stat(A, a.id))
    await paced(Bo, { t: 'act:submit', activityId: a.id, ...rightOf(a) }); await wait(800)
    const st = stat(A, a.id)
    check(st.status === 'done' && st.submitter === names[1], 'pitch: a real, varied pitch that the judge passes solves it once, credited to its author', st)
    solvedByKind.pitch = st.status === 'done'
  }
  for (const a of sketches) {
    for (const t of [{ answer: { image: 'x' } }, { answer: { image: '' } }, { answer: 'a picture' }, { answer: {} }, { answer: { image: 'data:image/png;base64,short' } }, { answer: { image: 'x' } }]) await paced(A, { t: 'act:submit', activityId: a.id, ...t })
    await wait(700)
    check(stat(A, a.id).status === 'open', 'sketch: blank / empty / non-image / tiny images ×6 never pass', stat(A, a.id))
    await paced(Bo, { t: 'act:submit', activityId: a.id, ...rightOf(a) }); await wait(800)
    const st = stat(A, a.id)
    check(st.status === 'done' && st.submitter === names[1], 'sketch: a real drawing that the judge passes solves it once', st)
    solvedByKind.sketch = st.status === 'done'
  }
  A.ws.close(); Bo.ws.close()
}

console.log('\n— coverage: every kind present in the ways was proven to solve only when genuinely solved')
for (const k of [...kindsPresent].sort()) check(solvedByKind[k] === true, `kind ${k}: genuine solve verified (and all negatives above)`)
console.log(`\n${failures ? '✗' : '✓'} ${passes} passed, ${failures} failed`)
process.exit(failures ? 1 : 0)
