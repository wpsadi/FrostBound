// Multiplayer stress test: boots its OWN backend (free random port) on a throwaway SQLite DB with AI disabled
// (no OPENAI key in its env, .env loading off), then drives 6 rooms (6,2,3,4,5,6 players) through all five
// days at once with 10 Hz movement, chat, emotes, snowball fights, shared puzzle state, votes, ready-ups,
// rerolls, random disconnects/reconnects (mid-activity and mid-vote), the host vanishing mid-game and
// a second tab for the same user. It measures server CPU/RSS, fan-out latency, message sizes and server
// errors, checks multiplayer invariants, and exits 1 if any invariant broke or the server logged an error.
//
//   bun scripts/stress.ts   (free random port + DB under /tmp/frostbound-qa; STRESS_PORT=…, STRESS_ROOMS=6,2,3,4,5,6 to override)
import { playToWin } from './lib/handson'
import { readFileSync, rmSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pickPort, testDb } from './testenv'

const PORT = pickPort(process.env.STRESS_PORT)
const SIZES = (process.env.STRESS_ROOMS ?? '6,2,3,4,5,6').split(',').map(Number)
const HOST_GRACE_MS = 4000, VOTE_GRACE_MS = 3000
const BELL_PATIENCE_MS = 1500, DAY_MS = 6000, DAWN_EVENING_MS = 1500 // bell / daily-pace scenarios (marathon rooms are unaffected)
const B = `http://127.0.0.1:${PORT}`
const dbFile = await testDb('stress')

// ---------------- server ----------------
const env: Record<string, string> = {}
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^OPENAI_/.test(k)) env[k] = v
Object.assign(env, { FB_TEST_JUDGE: '1', RATE_LIMIT_SCALE: '1000', FB_PLAY_SCALE: '0.02', PORT: String(PORT), DATABASE_URL: dbFile, HOST_GRACE_MS: String(HOST_GRACE_MS), VOTE_GRACE_MS: String(VOTE_GRACE_MS), BELL_PATIENCE_MS: String(BELL_PATIENCE_MS), DAY_MS: String(DAY_MS), DAWN_EVENING_MS: String(DAWN_EVENING_MS) })
if (await fetch(`${B}/api/health`).then(() => true, () => false)) { console.error(`port ${PORT} is busy — set STRESS_PORT`); process.exit(2) }
const server = Bun.spawn(['bun', '--no-env-file', 'src/index.ts'], { cwd: join(import.meta.dir, '..'), env, stdout: 'pipe', stderr: 'pipe' })
function cleanup() {
  server.kill()
}
process.on('exit', cleanup)
process.on('SIGINT', () => process.exit(130))
const serverLines: string[] = []
for (const stream of [server.stdout, server.stderr]) {
  ;(async () => {
    const dec = new TextDecoder(); let buf = ''
    for await (const chunk of stream as ReadableStream<Uint8Array>) {
      buf += dec.decode(chunk); const lines = buf.split('\n'); buf = lines.pop()!
      for (const l of lines) if (l.trim()) serverLines.push(l)
    }
  })()
}
let health: { ai?: boolean } = {}
for (let i = 0; i < 60; i++) {
  health = await fetch(`${B}/api/health`).then((r) => r.json(), () => ({}))
  if ((health as { ok?: boolean }).ok) break
  await Bun.sleep(200)
}
if (health.ai) { console.error('AI is enabled in the stress server — refusing to run (cost)'); process.exit(2) }

// ---------------- metrics ----------------
const procSamples: { cpu: number; rss: number }[] = []
let lastTicks = 0, lastAt = 0
function sampleProc() {
  try {
    const stat = readFileSync(`/proc/${server.pid}/stat`, 'utf8').split(') ')[1]!.split(' ')
    const ticks = Number(stat[11]) + Number(stat[12])
    const rss = Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${server.pid}/status`, 'utf8'))![1]) / 1024
    const now = performance.now()
    if (lastAt) procSamples.push({ cpu: ((ticks - lastTicks) / 100) / ((now - lastAt) / 1000) * 100, rss })
    lastTicks = ticks; lastAt = now
  } catch { /* exited */ }
}
const procTimer = setInterval(sampleProc, 1000)
const lat: Record<string, number[]> = { moved: [], chat: [], emote: [], 'act:shared': [] }
const sentAt = new Map<string, number>()
const bytes: Record<string, { n: number; total: number; max: number }> = {}
let totalRecv = 0
const issues: string[] = []
const issue = (s: string) => { issues.push(s); console.log('  ✗', s) }
const errorsSeen = new Map<string, number>()
const pct = (a: number[], p: number) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]! }

// ---------------- clients ----------------
const suffix = Math.random().toString(36).slice(2, 6)
let ipSeq = 0
async function login(u: string) {
  const r = await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.9.${ipSeq >> 8}.${ipSeq++ & 255}` }, body: JSON.stringify({ username: u, password: 'secret1' }) })
  return (await r.json()).token as string
}
const api = (t: string, path: string, body?: unknown) => fetch(`${B}/api${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json())
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function waitFor(cond: () => boolean, ms: number) { const end = Date.now() + ms; while (Date.now() < end) { if (cond()) return true; await wait(50) } return cond() }

class Client {
  ws: WebSocket | null = null
  room: any = null
  presence: Record<string, string[]> = {}
  station: string | null = null
  got: any[] = [] // bell / welcome / cutscene / error messages, for the scenario checks
  closeCodes: number[] = []
  online = false
  gen = 0
  connectedAt = 0
  seq = 0
  pos: [number, number, number] = [Math.random() * 10 - 5, 0, Math.random() * 10]
  shared: Record<string, any> = {}
  constructor(public name: string, public token: string, public code: string, public peers: Client[]) {}
  connect(): Promise<void> {
    const ws = new WebSocket(`${B.replace('http', 'ws')}/ws?token=${this.token}&room=${this.code}`)
    this.ws = ws; const gen = ++this.gen
    this.connectedAt = performance.now()
    this.station = null
    return new Promise((res) => {
      ws.onmessage = (e) => {
        const raw = String(e.data); totalRecv += raw.length
        const m = JSON.parse(raw)
        const b = (bytes[m.t] ??= { n: 0, total: 0, max: 0 }); b.n++; b.total += raw.length; b.max = Math.max(b.max, raw.length)
        const now = performance.now()
        if (m.t === 'bell' || m.t === 'welcome' || m.t === 'cutscene' || m.t === 'error') this.got.push(m)
        switch (m.t) {
          case 'snapshot': this.room = m.room; this.presence = {}; res(); break
          case 'patch': if (this.room) this.room = { ...this.room, ...m.room }; break
          case 'act:presence': this.presence[m.activityId] = m.users; break
          case 'moved': { const t = sentAt.get(`m:${m.u}:${m.p[1]}`); if (t) lat.moved!.push(now - t); break }
          case 'chat': { const t = sentAt.get(`c:${m.text}`); if (t && m.u !== this.name && t >= this.connectedAt) lat.chat!.push(now - t); break }
          case 'emote': { const t = sentAt.get(`e:${m.u}:${m.emoji}`); if (t) lat.emote!.push(now - t); break }
          case 'act:shared': { this.shared[m.activityId] = m.state; const ts = m.state?.[`ts:${m.by}`]; const t = sentAt.get(`s:${m.by}:${ts}`); if (t && m.by !== this.name) lat['act:shared']!.push(now - t); break }
          case 'error': errorsSeen.set(m.message, (errorsSeen.get(m.message) ?? 0) + 1); break
        }
      }
      ws.onopen = () => { this.online = true }
      ws.onclose = (e) => { this.closeCodes.push(e.code); if (gen === this.gen) { this.online = false; this.ws = null } res() }
    })
  }
  send(m: unknown) { if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)) }
  close() { const ws = this.ws; this.gen++; this.ws = null; this.online = false; this.station = null; ws?.close() }
  get isHost() { return this.room && this.room.hostId === this.room.you.userId }
}

const loadWay = (id: number) => JSON.parse(readFileSync(join(import.meta.dir, '..', 'data', 'ways', `way-${String(id).padStart(3, '0')}.json`), 'utf8'))
function payloadFor(a: any) {
  switch (a.kind) {
    case 'cipher': return { answer: a.data.plaintext }
    case 'riddle': return { answer: a.data.answer }
    case 'quiz': return { answer: a.data.questions.map((x: any) => x.answer) }
    case 'fib': return { answer: a.data.suspects.findIndex((s: any) => s.isLie) }
    case 'count': return { answer: a.data.answer }
    case 'sort': return { answer: a.data.items }
    case 'mix': return { answer: a.data.ingredients.filter((i: any) => i.correct).map((i: any) => i.name) }
    case 'sketch': return { answer: { image: 'data:image/png;base64,iVBORw0KGgo' + 'A'.repeat(3000) } }
    case 'pitch': return { answer: Array.from({ length: Math.max(40, a.data.minWords + 5) }, (_, i) => `friend${i}`).join(' ') }
    default: return null // hands-on: played for real (playToWin) — never a bare success flag
  }
}

// ---------------- per-room chaos (runs while the driver plays the game) ----------------
function chaos(cs: Client[], stop: { v: boolean; paused?: boolean }, protectedNames: Set<string>) {
  const timers: ReturnType<typeof setInterval>[] = []
  for (const c of cs) {
    timers.push(setInterval(() => { // 10 Hz movement; p[1] carries a sequence tag for latency matching
      if (!c.online) return
      c.seq = (c.seq + 1) % 4000
      c.pos[0] += Math.random() - 0.5; c.pos[2] += Math.random() - 0.5
      const tag = c.seq / 10
      sentAt.set(`m:${c.name}:${tag}`, performance.now())
      c.send({ t: 'move', p: [c.pos[0], tag, c.pos[2]], r: Math.random() * 6, anim: 'walk' })
    }, 100))
    timers.push(setInterval(() => {
      if (!c.online) return
      const r = Math.random()
      if (r < 0.25) { const text = `hello ${c.name} ${Math.random().toString(36).slice(2, 8)}`; sentAt.set(`c:${text}`, performance.now()); c.send({ t: 'chat', text }) }
      else if (r < 0.45) { const emoji = ['🎄', '⛄', '❄️', '🎁'][Math.floor(Math.random() * 4)]!; sentAt.set(`e:${c.name}:${emoji}`, performance.now()); c.send({ t: 'emote', emoji }) }
      else if (r < 0.8) {
        c.send({ t: 'snowball', from: c.pos, dir: [1, 0.2, 0] })
        const others = cs.filter((o) => o !== c)
        if (others.length) c.send({ t: 'hit', target: others[Math.floor(Math.random() * others.length)]!.name })
      }
    }, 700 + Math.random() * 600))
  }
  // random disconnect/reconnect every ~3 s per room
  timers.push(setInterval(() => {
    if (stop.v || stop.paused) return
    const cand = cs.filter((c) => c.online && !protectedNames.has(c.name))
    const c = cand[Math.floor(Math.random() * cand.length)]
    if (!c) return
    c.close()
    setTimeout(() => { if (!stop.v && !c.online && !protectedNames.has(c.name)) c.connect() }, 300 + Math.random() * 2200)
  }, 3000))
  return () => timers.forEach(clearInterval)
}

// ---------------- checks ----------------
const IGNORE = new Set(['you', 'way', 'members', 'stats'])
async function consistency(label: string, cs: Client[]) {
  await wait(600)
  for (const c of cs) {
    if (!c.online || !c.room) continue
    const fresh = await api(c.token, `/rooms/${c.code}`)
    for (const k of Object.keys(fresh)) {
      if (IGNORE.has(k)) continue
      if (JSON.stringify(fresh[k]) !== JSON.stringify(c.room[k])) { issue(`${label}: ${c.name} sees stale "${k}"`); break }
    }
    const strip = (ms: any[]) => JSON.stringify(ms.map(({ online: _o, ...m }: any) => m))
    if (strip(fresh.members) !== strip(c.room.members)) issue(`${label}: ${c.name} sees stale members`)
  }
}
function checkPresence(label: string, cs: Client[]) {
  const by = new Map(cs.map((c) => [c.name, c]))
  for (const c of cs) {
    if (!c.online) continue
    for (const [act, users] of Object.entries(c.presence)) for (const u of users) {
      const o = by.get(u)
      if (!o || !o.online || o.station !== act) { issue(`${label}: ${c.name} still sees ${u} inside ${act} (online=${o?.online}, station=${o?.station})`); return }
    }
    for (const o of cs) if (o.online && o.station && !(c.presence[o.station] ?? []).includes(o.name)) { issue(`${label}: ${c.name} does not see ${o.name} inside ${o.station}`); return }
  }
}

// ---------------- the game driver ----------------
async function playRoom(idx: number, size: number) {
  const tag = `r${idx}`
  const names = Array.from({ length: size }, (_, i) => `s${suffix}${idx}p${i}`)
  const tokens = await Promise.all(names.map(login))
  const created = await api(tokens[0]!, '/rooms', { name: `stress ${idx}`, trickster: true })
  const code = created.code as string
  for (const t of tokens.slice(1)) await api(t, `/rooms/${code}/join`, {})
  const cs: Client[] = []
  names.forEach((n, i) => cs.push(new Client(n, tokens[i]!, code, cs)))
  await Promise.all(cs.map((c) => c.connect()))
  const hostOf = () => cs.find((c) => c.online && c.isHost)
  const any = () => cs.find((c) => c.online && c.room)!
  const st = () => any().room
  const actor = async () => { await waitFor(() => !!hostOf(), 15000); return hostOf() }
  const protectedNames = new Set<string>([cs[0]!.name]) // the original host is driven manually
  const stop: { v: boolean; paused?: boolean } = { v: false }
  const stopChaos = chaos(cs, stop, protectedNames)

  // --- lobby: ready-ups, a reroll, a drop-in who readies and leaves ---
  for (const c of cs) c.send({ t: 'ready', ready: true })
  cs[1]?.send({ t: 'ready', ready: false }); cs[1]?.send({ t: 'ready', ready: true })
  await wait(300)
  cs[0]!.send({ t: 'reroll' }); await wait(400)
  if (size < 6) {
    const guestName = `s${suffix}${idx}g`
    const gt = await login(guestName)
    await api(gt, `/rooms/${code}/join`, {})
    const g = new Client(guestName, gt, code, [])
    await g.connect(); g.send({ t: 'ready', ready: true }); await wait(300)
    await api(gt, '/rooms/leave', {}); await wait(400)
    g.close()
    if (Object.keys(st().ready ?? {}).includes(guestName)) issue(`${tag}: departed guest still in ready map`)
  }
  if (idx === 0) { // two tabs for the same user: tab 1 enters a station first, then tab 2 takes over
    const c = cs[size - 1]!
    protectedNames.add(c.name)
    await waitFor(() => c.online, 5000)
    const old = c.ws!
    const oldCodes = c.closeCodes.length
    const tab2 = new Client(c.name, c.token, code, [])
    await tab2.connect()
    await waitFor(() => c.closeCodes.length > oldCodes, 2000)
    if (c.closeCodes.at(-1) !== 4000) issue(`${tag}: first tab closed with ${c.closeCodes.at(-1)} instead of 4000`)
    tab2.close(); void old
    await c.connect()
    protectedNames.delete(c.name)
  }
  await waitFor(() => cs[0]!.online, 5000)
  cs[0]!.send({ t: 'start' })
  if (!(await waitFor(() => st()?.status === 'playing', 5000))) { issue(`${tag}: game did not start`); stop.v = true; stopChaos(); return }
  const way = loadWay(st().wayId)

  for (let d = 1; d <= 5; d++) {
    (await actor())?.send({ t: 'advance', from: 'intro', day: d })
    if (!(await waitFor(() => st().phase === 'activities' && st().day === d, 5000))) { issue(`${tag}: day ${d} never reached activities (phase ${st().phase} day ${st().day})`); break }
    // a new day empties yesterday's stations server-side (rooms.ts openNextDay → clearRoomPresence, and the real
    // client unmounts yesterday's ActivityOverlay). Mirror that, or a player who doesn't happen to wander into a new
    // station today (often the protected host, who never reconnects) keeps a stale "inside d4a2" on day 5.
    for (const c of cs) c.station = null
    const acts = way.days[d - 1].activities
    // collaborative play: everyone wanders between stations streaming shared state
    const playEnd = Date.now() + 2500
    while (Date.now() < playEnd) {
      for (const c of cs) {
        if (!c.online) continue
        const a = acts[Math.floor(Math.random() * acts.length)]
        if (Math.random() < 0.3) { if (c.station) c.send({ t: 'act:leave', activityId: c.station }); c.station = a.id; c.send({ t: 'act:enter', activityId: a.id }) }
        if (c.station) {
          c.seq++
          sentAt.set(`s:${c.name}:${c.seq}`, performance.now())
          c.send({ t: 'act:shared', activityId: c.station, patch: { [`ts:${c.name}`]: c.seq, [`stroke:${c.name}:${c.seq % 40}`]: { c: '#fff', w: 3, p: Array.from({ length: 60 }, () => Math.round(Math.random() * 400)) } } })
        }
      }
      await wait(220)
    }
    // the stale-tab check: in room 0 on day 1, the last player enters a station and a second tab takes over
    if (idx === 0 && d === 1) {
      const c = cs[size - 1]!
      protectedNames.add(c.name)
      await waitFor(() => c.online, 5000)
      c.station = acts[0].id; c.send({ t: 'act:enter', activityId: acts[0].id }); await wait(200)
      await c.connect() // a reload: the new tab replaces the old one (code 4000) without a normal close first
      await wait(100)
      protectedNames.delete(c.name)
      await wait(300)
      checkPresence(`${tag} after tab swap`, cs)
    }
    // solve every station (real answers; AI-judged ones pass on persistence with AI off)
    for (const a of acts) {
      for (let tries = 0; tries < 6 && st().activities[a.id].status !== 'done'; tries++) {
        const solver = cs.filter((c) => c.online)[tries % cs.filter((c) => c.online).length]!
        const pl = payloadFor(a)
        if (pl) solver.send({ t: 'act:submit', activityId: a.id, ...pl })
        else await playToWin(a, { send: (m) => solver.send(m), wait, me: solver.name, members: cs.map((c) => c.name), onEnter: (id) => { solver.station = id } }, solver.shared[a.id] ?? {})
        await waitFor(() => st().activities[a.id].attempts > tries || st().activities[a.id].status === 'done', 2000)
        await wait(150)
      }
      if (st().activities[a.id].status !== 'done') issue(`${tag}: day ${d} station ${a.kind} never solved`)
    }
    for (const c of cs) if (c.station && Math.random() < 0.5) { c.send({ t: 'act:leave', activityId: c.station }); c.station = null }
    await wait(500)
    checkPresence(`${tag} day ${d}`, cs)
    await consistency(`${tag} day ${d} activities`, cs)

    // vote
    ;(await actor())?.send({ t: 'advance', from: 'activities', day: d })
    if (!(await waitFor(() => st().phase === 'vote', 5000))) { issue(`${tag}: day ${d} vote never opened (${st().phase})`); break }
    const opt = way.days[d - 1].vote.options[(idx + d) % way.days[d - 1].vote.options.length].id
    if (d === 2 && size > 1) {
      // a voter drops mid-vote (and stays away) → the vote must still close on its own
      const quitter = cs[size - 1]!
      stop.paused = true
      await waitFor(() => cs.every((c) => c.online || c === quitter), 4000)
      protectedNames.add(quitter.name); quitter.close()
      await wait(200)
      for (const c of cs) if (c.online) c.send({ t: 'vote', optionId: opt })
      const closed = await waitFor(() => st().phase !== 'vote', VOTE_GRACE_MS + 3000)
      if (!closed) { issue(`${tag}: vote stuck after a voter left (all online voted)`); (await actor())?.send({ t: 'advance', from: 'vote', day: d }) }
      await quitter.connect(); protectedNames.delete(quitter.name); stop.paused = false
    } else {
      for (const c of cs) { if (Math.random() < 0.3 && c.online && !protectedNames.has(c.name)) { c.close(); c.connect() } c.send({ t: 'vote', optionId: opt }) }
      await waitFor(() => st().phase !== 'vote', 3000)
      if (st().phase === 'vote') (await actor())?.send({ t: 'advance', from: 'vote', day: d })
    }
    if (!(await waitFor(() => st().phase === 'twist', 5000))) { issue(`${tag}: day ${d} never reached twist (${st().phase})`); break }

    if (d === 3 && size > 1) {
      // the host walks away mid-game → the crown must pass to someone online
      const host = cs[0]!
      const wasHost = host.isHost
      host.close()
      const moved = await waitFor(() => { const h = hostOf(); return !!h && h !== host }, HOST_GRACE_MS + 4000)
      if (wasHost && !moved) issue(`${tag}: host left mid-game and the crown never moved`)
      ;(await (async () => { const h = hostOf(); return h })())?.send({ t: 'advance', from: 'twist', day: d })
      await host.connect()
    } else (await actor())?.send({ t: 'advance', from: 'twist', day: d })
    if (d < 5 && !(await waitFor(() => st().day === d + 1, 8000))) {
      // the crown may still sit with an offline host on the old code; give the original host a go
      await waitFor(() => cs[0]!.online, 3000); cs[0]!.send({ t: 'advance', from: 'twist', day: d })
      if (!(await waitFor(() => st().day === d + 1, 4000))) { issue(`${tag}: stuck after day ${d} twist`); break }
    }
    await consistency(`${tag} day ${d} end`, cs)
  }
  if (st().phase === 'finale') {
    for (const c of cs) c.send({ t: 'trickster-guess', username: cs[0]!.name })
    await wait(300)
    ;(await actor())?.send({ t: 'advance', from: 'finale', day: 5 })
    await waitFor(() => st().status === 'finished', 5000)
  }
  stop.v = true; stopChaos()
  await wait(500)
  for (const c of cs) if (!c.online) await c.connect()
  await consistency(`${tag} final`, cs)
  if (st().status !== 'finished') issue(`${tag}: finished in status ${st().status}/${st().phase}`)
  const ready = st()
  console.log(`  ${tag} (${size}p) ${ready.status} meter ${ready.meter} tokens ${ready.tokens}`)
  for (const c of cs) c.close()
}

// ---------------- scenarios: the bonfire bell, late joiners, kept narration, the daily-pace dawn ----------------
async function solveDay(cs: Client[], st: () => any, way: any, d: number, tag: string) {
  for (const a of way.days[d - 1].activities) {
    for (let tries = 0; tries < 6 && st().activities[a.id].status !== 'done'; tries++) {
      const pl = payloadFor(a), who = cs[tries % cs.length]!
      if (pl) who.send({ t: 'act:submit', activityId: a.id, ...pl })
      else await playToWin(a, { send: (m) => who.send(m), wait, me: who.name, members: cs.map((c) => c.name), onEnter: (id) => { who.station = id } }, who.shared[a.id] ?? {})
      await waitFor(() => st().activities[a.id].attempts > tries || st().activities[a.id].status === 'done', 2000)
    }
    if (st().activities[a.id].status !== 'done') issue(`${tag}: day ${d} station ${a.kind} never solved`)
  }
}
async function setupRoom(tag: string, size: number, body: Record<string, unknown> = {}) {
  const names = Array.from({ length: size }, (_, i) => `b${suffix}${tag}${i}`)
  const tokens = await Promise.all(names.map(login))
  const code = (await api(tokens[0]!, '/rooms', { name: `bell ${tag}`, ...body })).code as string
  for (const t of tokens.slice(1)) await api(t, `/rooms/${code}/join`, {})
  const cs = names.map((n, i) => new Client(n, tokens[i]!, code, []))
  await Promise.all(cs.map((c) => c.connect()))
  cs[0]!.send({ t: 'start' })
  const st = () => cs.find((c) => c.online && c.room)!.room
  if (!(await waitFor(() => st()?.status === 'playing', 5000))) issue(`${tag}: did not start`)
  return { cs, st, code, way: loadWay(st().wayId) }
}
async function scenarios() {
  // 1) three friends, the host online but idle: a majority of bells moves the group through a whole day
  {
    const tag = 'bell3'
    const { cs, st, code, way } = await setupRoom(tag, 3)
    const [, p1, p2] = cs as [Client, Client, Client]
    p1.send({ t: 'bell' }) // intro: anyone may begin the day
    if (!(await waitFor(() => st().phase === 'activities', 3000))) issue(`${tag}: bell in the intro did not begin the day`)
    p1.got = []; p1.send({ t: 'bell' })
    await waitFor(() => p1.got.some((m) => m.t === 'error'), 2000)
    if (!p1.got.some((m) => m.t === 'error' && /every station/.test(m.message))) issue(`${tag}: bell skipped the "try every station" guard`)
    if (st().phase !== 'activities') issue(`${tag}: bell advanced although no station was tried`)
    await solveDay([p1, p2], st, way, 1, tag)
    p1.send({ t: 'bell' })
    await waitFor(() => (st().bell?.by ?? []).includes(p1.name), 2000)
    const b = st().bell
    if (!b || b.need !== 2 || b.by.length !== 1 || b.online !== 3) issue(`${tag}: bell state after one ring is ${JSON.stringify(b)}`)
    if (st().phase !== 'activities') issue(`${tag}: one bell of three advanced the group`)
    if (!cs[0]!.got.some((m) => m.t === 'bell' && m.u === p1.name && m.n === 1 && m.need === 2)) issue(`${tag}: host did not hear the bell`)
    p2.send({ t: 'bell' })
    if (!(await waitFor(() => st().phase === 'vote', 3000))) issue(`${tag}: majority bell did not open the vote (${st().phase})`)
    if (!st().log.some((l: any) => /bonfire wouldn't wait/.test(l.text))) issue(`${tag}: no bell log line`)
    if (st().bell) issue(`${tag}: bell not cleared after advancing`)
    await wait(1100); p1.send({ t: 'bell' }); p2.send({ t: 'bell' }) // (bells are rate-limited like a real hand on the rope)
    if (!(await waitFor(() => st().phase === 'twist', 3000))) issue(`${tag}: majority bell did not close the vote (${st().phase})`)
    if (!st().voteResults['1']) issue(`${tag}: vote closed by bell without a result`)
    await wait(1100); p1.send({ t: 'bell' }); p2.send({ t: 'bell' }) // (bells are rate-limited like a real hand on the rope)
    if (!(await waitFor(() => st().day === 2 && st().phase === 'intro', 3000))) issue(`${tag}: majority bell did not turn the page (${st().day}/${st().phase})`)
    const kinds = (st().scenes ?? []).map((x: any) => `${x.day}:${x.kind}`).join(',')
    for (const k of ['1:dawn', '1:vote', '1:twist', '2:dawn']) if (!kinds.split(',').includes(k)) issue(`${tag}: scene ${k} not kept (${kinds})`)
    // the host's own ring is an instant advance
    cs[0]!.send({ t: 'bell' })
    if (!(await waitFor(() => st().phase === 'activities', 3000))) issue(`${tag}: host bell did not begin day 2`)
    await solveDay([p1, p2], st, way, 2, tag)
    cs[0]!.send({ t: 'bell' })
    if (!(await waitFor(() => st().phase === 'vote', 3000))) issue(`${tag}: host bell is not an instant advance`)
    // a late joiner: the friends already here get the welcome, the snapshot remembers the day they came
    const lateName = `b${suffix}${tag}late`
    const lt = await login(lateName)
    await api(lt, `/rooms/${code}/join`, {})
    const late = new Client(lateName, lt, code, [])
    await late.connect()
    if (!(await waitFor(() => p1.got.some((m) => m.t === 'welcome' && m.u === lateName && m.day === 2), 2000))) issue(`${tag}: no welcome for the late joiner`)
    if (late.room?.arrivals?.[lateName] !== 2) issue(`${tag}: arrivals missing the late joiner (${JSON.stringify(late.room?.arrivals)})`)
    if (!(late.room?.scenes ?? []).some((x: any) => x.day === 1 && x.kind === 'twist')) issue(`${tag}: late joiner cannot read yesterday's twist`)
    late.close(); await late.connect()
    await wait(300)
    if (p1.got.filter((m) => m.t === 'welcome' && m.u === lateName).length !== 1) issue(`${tag}: late joiner welcomed twice`)
    await consistency(`${tag} end`, [...cs, late])
    console.log(`  ${tag}: day ${st().day} ${st().phase}`)
    for (const c of [...cs, late]) c.close()
  }
  // 2) a duo with an idle host: no majority possible, so the bell wins after BELL_PATIENCE_MS
  {
    const tag = 'bell2'
    const { cs, st, way } = await setupRoom(tag, 2)
    const p1 = cs[1]!
    p1.send({ t: 'bell' })
    await waitFor(() => st().phase === 'activities', 3000)
    await solveDay([p1], st, way, 1, tag)
    p1.send({ t: 'bell' })
    await waitFor(() => !!st().bell, 2000)
    if (st().phase !== 'activities' || !st().bell?.patienceAt) issue(`${tag}: duo bell state ${JSON.stringify(st().bell)} phase ${st().phase}`)
    if (!(await waitFor(() => st().phase === 'vote', BELL_PATIENCE_MS + 3000))) issue(`${tag}: duo bell never won on patience`)
    console.log(`  ${tag}: ${st().phase}`)
    for (const c of cs) c.close()
  }
  // 3) daily pace: nobody turns the page and everyone is away → the server opens the next day itself
  {
    const tag = 'dawn'
    const { cs, st, way } = await setupRoom(tag, 1, { pace: 'daily' })
    const c = cs[0]!
    c.send({ t: 'advance', from: 'intro', day: 1 })
    await waitFor(() => st().phase === 'activities', 3000)
    await solveDay([c], st, way, 1, tag)
    c.send({ t: 'advance', from: 'activities', day: 1 })
    await waitFor(() => st().phase === 'vote', 3000)
    c.send({ t: 'vote', optionId: way.days[0].vote.options[0].id })
    if (!(await waitFor(() => st().phase === 'twist', 3000))) issue(`${tag}: vote did not close`)
    const unlock = st().dayUnlocksAt
    if (!unlock) issue(`${tag}: no dayUnlocksAt in daily pace`)
    c.close()
    await wait(Math.max(0, (unlock ?? 0) - Date.now()) + DAWN_EVENING_MS + 800)
    await c.connect()
    if (c.room.day !== 2 || c.room.phase !== 'intro') issue(`${tag}: day did not open by itself (${c.room.day}/${c.room.phase})`)
    if (!c.room.log.some((l: any) => /advent doors swung open/.test(l.text))) issue(`${tag}: no auto-dawn log line`)
    if (!(c.room.scenes ?? []).some((x: any) => x.day === 2 && x.kind === 'dawn')) issue(`${tag}: the dawn page was not kept for the absent player`)
    c.close()
    console.log(`  ${tag}: day ${c.room.day} ${c.room.phase}`)
  }
}

console.log(`stress: rooms ${SIZES.join(',')} on :${PORT}`)
const t0 = performance.now()
await Promise.all(SIZES.map((n, i) => wait(i * 150).then(() => playRoom(i, n)).catch((e) => issue(`room ${i} crashed: ${e?.stack ?? e}`))))
await scenarios().catch((e) => issue(`scenarios crashed: ${e?.stack ?? e}`))
const secs = (performance.now() - t0) / 1000
await wait(800); sampleProc(); clearInterval(procTimer)

// ---------------- report ----------------
const serverErrors = serverLines.filter((l) => /error|exception|unhandled|\[ws\]|\[submit\]|TypeError|ReferenceError/i.test(l))
const cpu = procSamples.map((s) => s.cpu), rss = procSamples.map((s) => s.rss)
console.log('\n=== stress report ===')
console.log(`duration ${secs.toFixed(1)} s, players ${SIZES.reduce((a, b) => a + b, 0)}`)
console.log(`server CPU avg ${(cpu.reduce((a, b) => a + b, 0) / cpu.length).toFixed(1)}% p95 ${pct(cpu, 95).toFixed(1)}% max ${Math.max(...cpu).toFixed(1)}%`)
console.log(`server RSS start ${rss[0]?.toFixed(0)} MB, max ${Math.max(...rss).toFixed(0)} MB, end ${rss.at(-1)?.toFixed(0)} MB`)
for (const [k, a] of Object.entries(lat)) console.log(`latency ${k.padEnd(10)} n=${String(a.length).padStart(6)} p50 ${pct(a, 50).toFixed(1)} ms  p95 ${pct(a, 95).toFixed(1)} ms  max ${Math.max(...a).toFixed(1)} ms`)
console.log(`received ${(totalRecv / 1e6).toFixed(1)} MB total (${(totalRecv / 1e3 / secs).toFixed(0)} KB/s across all clients)`)
for (const [k, b] of Object.entries(bytes).sort((a, b) => b[1].total - a[1].total)) console.log(`  ${k.padEnd(14)} n=${String(b.n).padStart(6)} avg ${(b.total / b.n).toFixed(0).padStart(6)} B  max ${String(b.max).padStart(7)} B  total ${(b.total / 1e3).toFixed(0)} KB`)
console.log('error messages sent to clients:')
for (const [m, n] of errorsSeen) console.log(`  ${n}× ${m}`)
console.log(`server log error lines: ${serverErrors.length}`)
for (const l of serverErrors.slice(0, 15)) console.log('  ', l.slice(0, 240))
console.log(`invariant issues: ${issues.length}`)
for (const i of [...new Set(issues)]) console.log('  ✗', i)
void readdirSync
process.exit(issues.length || serverErrors.length ? 1 : 0)
