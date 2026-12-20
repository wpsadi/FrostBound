// Voice relay test (docs/VOICE.md). Boots its OWN backend (throwaway Postgres DB, --no-env-file, AI off) on a spare
// port, then: 6 members, 6 voice sockets straight to the backend's /voice, each sending 50 frames/s
// of 200-byte fake payloads for 30 s. It checks fan-out (right slot, never your own frames), mute / deaf /
// mic-off / hostmute / listen-only, speaking + joined/left events, validation, the rate cap, replacement (4000),
// non-members (4003 / rejected), leave → 4001, and server health. It measures relay latency p50/p95 and backend CPU% / RSS. Exits 1 on any failure.
//
//   bun scripts/voice-test.ts      (free random port + throwaway Postgres DB; VOICE_PORT= VOICE_SECS=30 to override)
import { readFileSync, rmSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { pickPort, testDb } from './testenv'

const PORT = pickPort(process.env.VOICE_PORT)
const SECS = Number(process.env.VOICE_SECS ?? 30)
const B = `http://127.0.0.1:${PORT}`
const G = B // no gateway process any more: sockets connect straight to the backend
const dbFile = await testDb('voice')

// ---------------- processes ----------------
const baseEnv: Record<string, string> = {}
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^OPENAI_/.test(k)) baseEnv[k] = v
if (await fetch(B + '/api/health').then(() => true, () => false)) { console.error(`${B} is busy — set VOICE_PORT`); process.exit(2) }
const backend = Bun.spawn(['bun', '--no-env-file', 'src/index.ts'], {
  cwd: join(import.meta.dir, '..'), env: { ...baseEnv, PORT: String(PORT), DATABASE_URL: dbFile, BETTER_AUTH_SECRET: randomBytes(24).toString("hex") }, stdout: 'pipe', stderr: 'pipe',
})
function cleanup() {
  backend.kill()
}
process.on('exit', cleanup)
process.on('SIGINT', () => process.exit(130))
const serverLines: string[] = []
for (const [tag, proc] of [['backend', backend]] as const) for (const stream of [proc.stdout, proc.stderr]) {
  ;(async () => {
    const dec = new TextDecoder(); let buf = ''
    for await (const chunk of stream as ReadableStream<Uint8Array>) {
      buf += dec.decode(chunk); const lines = buf.split('\n'); buf = lines.pop()!
      for (const l of lines) if (l.trim()) serverLines.push(`[${tag}] ${l}`)
    }
  })()
}
let health: { ok?: boolean; ai?: boolean } = {}
for (let i = 0; i < 80; i++) {
  health = await fetch(`${G}/api/health`).then((r) => r.json()).catch(() => ({}))
  if (health.ok) break
  await Bun.sleep(200)
}
if (!health.ok) { console.error('backend did not come up'); console.error(serverLines.join('\n')); process.exit(2) }
if (health.ai) { console.error('AI is enabled in the test server — refusing to run'); process.exit(2) }

// ---------------- helpers ----------------
const fails: string[] = []
const ok = (cond: boolean, what: string) => { if (cond) console.log('  ✓', what); else { fails.push(what); console.log('  ✗', what) } }
const wait = (ms: number) => Bun.sleep(ms)
async function waitFor(cond: () => boolean, ms: number) { const end = Date.now() + ms; while (Date.now() < end) { if (cond()) return true; await wait(20) } return cond() }
const pct = (a: number[], p: number) => { if (!a.length) return NaN; const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]! }
const suffix = Math.random().toString(36).slice(2, 6)
let ipSeq = 1
async function login(u: string) {
  const r = await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.77.0.${ipSeq++}` }, body: JSON.stringify({ username: u, password: 'secret1' }) })
  return (await r.json()).token as string
}
const api = (t: string, path: string, body?: unknown) => fetch(`${B}/api${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json())

function procSampler(pid: number) {
  const samples: { cpu: number; rss: number }[] = []
  let lastTicks = 0, lastAt = 0
  const tick = () => {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1]!.split(' ')
      const ticks = Number(stat[11]) + Number(stat[12])
      const rss = Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))![1]) / 1024
      const now = performance.now()
      if (lastAt) samples.push({ cpu: ((ticks - lastTicks) / 100) / ((now - lastAt) / 1000) * 100, rss })
      lastTicks = ticks; lastAt = now
    } catch { /* exited */ }
  }
  return { samples, tick, reset() { samples.length = 0 } }
}
const beProc = procSampler(backend.pid)

type Roster = { t: 'roster'; host: string | null; slots: { slot: number; user: string; inCall: boolean; mic: boolean; muted: boolean; deaf: boolean; hostMuted: boolean; speaking: boolean }[] }
class V {
  ws!: WebSocket
  roster: Roster | null = null
  texts: any[] = []
  closeCode = 0
  bySlot = new Map<number, number>() // slot → frames received
  wrongSender = 0
  ownFrames = 0
  lat: number[] | null = null
  seq = 0
  constructor(public idx: number, public name: string, public token: string, public code: string) {}
  get slot() { return this.roster?.slots.find((s) => s.user === this.name)?.slot ?? -1 }
  open(base = G, extra = ''): Promise<boolean> {
    this.roster = null; this.closeCode = 0
    const ws = new WebSocket(`${base.replace('http', 'ws')}/voice?token=${this.token}&room=${this.code}${extra}`)
    ws.binaryType = 'arraybuffer'
    this.ws = ws
    ws.onmessage = (e) => {
      if (typeof e.data === 'string') {
        const m = JSON.parse(e.data)
        if (m.t === 'roster') this.roster = m
        else this.texts.push(m)
        return
      }
      const b = new Uint8Array(e.data as ArrayBuffer)
      const dv = new DataView(b.buffer, b.byteOffset)
      const slot = b[1]!
      // payload: [f64 send time][u8 sender index] …
      const sentAt = dv.getFloat64(8), from = b[16]!
      if (this.lat) this.lat.push(performance.now() - sentAt)
      this.bySlot.set(slot, (this.bySlot.get(slot) ?? 0) + 1)
      if (slot === this.slot || from === this.idx) this.ownFrames++
      const sender = clients[from]
      if (!sender || sender.slot !== slot || b[0] !== 1 || b.byteLength !== 8 + 200) this.wrongSender++
    }
    return new Promise((res) => {
      ws.onclose = (e) => { this.closeCode = e.code; res(false) }
      const t = setInterval(() => { if (this.roster) { clearInterval(t); res(true) } else if (this.closeCode) clearInterval(t) }, 10)
    })
  }
  frame(len = 200, codec = 1): Uint8Array {
    const b = new Uint8Array(7 + len)
    const dv = new DataView(b.buffer)
    b[0] = codec; dv.setUint16(1, this.seq++ & 0xffff); dv.setUint32(3, Date.now() >>> 0)
    if (len >= 9) { dv.setFloat64(7, performance.now()); b[15] = this.idx }
    return b
  }
  send() { if (this.ws.readyState === WebSocket.OPEN) this.ws.send(this.frame()) }
  json(m: unknown) { this.ws.send(JSON.stringify(m)) }
  got(slot: number) { return this.bySlot.get(slot) ?? 0 }
  resetCounts() { this.bySlot.clear(); this.wrongSender = 0; this.ownFrames = 0 }
  take(t: string) { const i = this.texts.findIndex((m) => m.t === t); return i < 0 ? null : this.texts.splice(i, 1)[0] }
}

// ---------------- setup: 6 members + an outsider ----------------
console.log(`voice test — backend :${PORT}`)
const names = Array.from({ length: 6 }, (_, i) => `v${i}_${suffix}`)
const tokens = await Promise.all(names.map(login))
const code = (await api(tokens[0]!, '/rooms', { name: 'voice test' })).code as string
for (const t of tokens.slice(1)) await api(t, `/rooms/${code}/join`, {})
const clients = names.map((n, i) => new V(i, n, tokens[i]!, code))
const opened = await Promise.all(clients.map((c) => c.open()))
ok(opened.every(Boolean), '6 voice sockets open straight to the backend and receive a roster')
await waitFor(() => clients.every((c) => c.roster?.slots.length === 6), 2000)
const slots = clients.map((c) => c.slot)
ok(new Set(slots).size === 6 && slots.every((s) => s >= 0 && s < 6), `6 distinct slots 0–5 (${slots.join(',')})`)
ok(clients[1]!.roster!.host === names[0], 'roster names the host')
ok(clients[0]!.roster!.slots.every((s) => s.inCall && s.mic && !s.muted && !s.deaf && !s.hostMuted && !s.speaking), 'everyone starts in the call, mic on')

let sending: Set<V> = new Set(clients)
// paced at a true 50 frames/s: a late timer tick catches up (at most 3 frames per tick), like a real 20 ms capture clock
let clock = performance.now(), ticks = 0
const timer = setInterval(() => {
  const due = Math.floor((performance.now() - clock) / 20)
  for (let n = 0; n < 3 && ticks < due; n++, ticks++) for (const c of sending) c.send()
  ticks = Math.max(ticks, due - 3)
}, 10)
async function burst(ms: number, who: V[] = clients) {
  sending = new Set(who)
  for (const c of clients) c.resetCounts()
  await wait(ms)
  sending = new Set()
  await wait(250) // let in-flight frames land
}

// ---------------- load: 6 speakers × 50 fps × SECS ----------------
console.log(`\nload: 6 speakers × 50 frames/s × 200 B for ${SECS}s direct`)
sending = new Set()
await wait(200)
for (const c of clients) { c.resetCounts(); c.lat = [] }
beProc.tick(); beProc.reset()
const sampler = setInterval(() => { beProc.tick() }, 1000)
const sentBefore = clients.map((c) => c.seq)
sending = new Set(clients)
await wait(SECS * 1000)
sending = new Set()
await wait(300)
clearInterval(sampler)
const sent = clients.map((c, i) => c.seq - sentBefore[i]!)
const allLat = clients.flatMap((c) => c.lat!)
for (const c of clients) c.lat = null
let fanoutOk = true, minRatio = 1
for (const c of clients) {
  for (const o of clients) {
    if (o === c) continue
    const ratio = c.got(o.slot) / sent[o.idx]!
    minRatio = Math.min(minRatio, ratio)
    if (ratio < 0.99) fanoutOk = false
  }
}
const totalRecv = clients.reduce((n, c) => n + [...c.bySlot.values()].reduce((a, b) => a + b, 0), 0)
ok(clients.every((c) => c.ownFrames === 0 && c.got(c.slot) === 0), 'nobody receives their own frames')
ok(clients.every((c) => c.wrongSender === 0), 'every frame carries the right speaker slot / codec / size')
ok(fanoutOk, `each listener got ≥99% of every other speaker's frames (min ${(minRatio * 100).toFixed(2)}%)`)
const cpu = (s: { cpu: number }[]) => ({ avg: s.reduce((a, b) => a + b.cpu, 0) / (s.length || 1), max: Math.max(...s.map((x) => x.cpu)) })
const rss = (s: { rss: number }[]) => Math.max(...s.map((x) => x.rss))
const beCpu = cpu(beProc.samples)
const loadNumbers = {
  framesSent: sent.reduce((a, b) => a + b, 0), framesRecv: totalRecv,
  latP50: pct(allLat, 50), latP95: pct(allLat, 95), latP99: pct(allLat, 99), latMax: pct(allLat, 100),
  backendCpuAvg: beCpu.avg, backendCpuMax: beCpu.max, backendRssMax: rss(beProc.samples),
}
console.log(`  frames sent ${loadNumbers.framesSent}, received ${loadNumbers.framesRecv} (expected ≈ ${loadNumbers.framesSent * 5})`)
console.log(`  relay latency direct (send → other client): p50 ${loadNumbers.latP50.toFixed(2)} ms · p95 ${loadNumbers.latP95.toFixed(2)} ms · p99 ${loadNumbers.latP99.toFixed(2)} ms · max ${loadNumbers.latMax.toFixed(1)} ms`)
console.log(`  backend CPU avg ${beCpu.avg.toFixed(1)}% · max ${beCpu.max.toFixed(1)}% · RSS max ${loadNumbers.backendRssMax.toFixed(0)} MB`)

// ---------------- behaviour checks ----------------
console.log('\nbehaviour')
const [c0, c1, c2, c3, c4, c5] = clients as [V, V, V, V, V, V]
const others = (x: V) => clients.filter((c) => c !== x)
const rosterOf = (c: V, who: V) => c.roster?.slots.find((s) => s.user === who.name)
const base = { mic: true, muted: false, deaf: false }

// mute
c1.json({ t: 'state', ...base, muted: true })
ok(await waitFor(() => clients.every((c) => rosterOf(c, c1)?.muted === true), 1000), 'mute → roster updates for everyone')
await burst(800)
ok(others(c1).every((c) => c.got(c1.slot) === 0), 'muted speaker is not relayed')
ok(others(c1).filter((c) => c !== c0).every((c) => c.got(c0.slot) > 20), 'others still relayed while one is muted')
c1.json({ t: 'state', ...base })

// mic off
c3.json({ t: 'state', ...base, mic: false })
await waitFor(() => rosterOf(c0, c3)?.mic === false, 1000)
await burst(800)
ok(others(c3).every((c) => c.got(c3.slot) === 0), 'mic-off speaker is not relayed')
c3.json({ t: 'state', ...base })

// deaf
c2.json({ t: 'state', ...base, deaf: true })
await waitFor(() => rosterOf(c0, c2)?.deaf === true, 1000)
await burst(800)
ok([...c2.bySlot.values()].reduce((a, b) => a + b, 0) === 0, 'deafened listener receives no audio')
ok(others(c2).every((c) => c.got(c2.slot) > 20), 'deafened user can still talk')
c2.json({ t: 'state', ...base })

// hostmute
c4.texts.length = 0
c4.json({ t: 'hostmute', user: c5.name, value: true })
ok(!!(await waitFor(() => c4.texts.some((m) => m.t === 'error'), 1000)), 'non-host hostmute → error')
c0.json({ t: 'hostmute', user: c5.name, value: true })
ok(await waitFor(() => clients.every((c) => rosterOf(c, c5)?.hostMuted === true), 1000), 'host-mute → roster hostMuted for everyone')
c5.json({ t: 'state', ...base }) // trying to unmute yourself doesn't lift a host-mute
await burst(800)
ok(others(c5).every((c) => c.got(c5.slot) === 0), 'host-muted speaker is not relayed')
c0.json({ t: 'hostmute', user: 'nobody_here', value: true })
c0.json({ t: 'hostmute', user: c5.name, value: false })
ok(await waitFor(() => rosterOf(c0, c5)?.hostMuted === false, 1000), 'host can lift the host-mute')
await burst(600)
ok(others(c5).every((c) => c.got(c5.slot) > 10), 'lifted host-mute → relayed again')

// speaking
for (const c of clients) c.texts.length = 0
c1.json({ t: 'speaking', value: true })
ok(await waitFor(() => clients.every((c) => c.texts.some((m) => m.t === 'speaking' && m.slot === c1.slot && m.value === true && m.user === c1.name)), 1000), 'speaking edge reaches every voice socket')
c1.json({ t: 'state', ...base, muted: true })
ok(await waitFor(() => c0.texts.some((m) => m.t === 'speaking' && m.slot === c1.slot && m.value === false), 1000), 'muting forces speaking:false')
for (const c of clients) c.texts.length = 0
c1.json({ t: 'speaking', value: true })
await wait(300)
ok(!c0.texts.some((m) => m.t === 'speaking' && m.value === true), 'a muted user cannot claim to be speaking')
c1.json({ t: 'state', ...base })
for (let i = 0; i < 30; i++) c2.json({ t: 'speaking', value: i % 2 === 0 })
await wait(400)
const edges = c0.texts.filter((m) => m.t === 'speaking' && m.slot === c2.slot).length
ok(edges <= 6, `speaking flood is capped (${edges} of 30 edges relayed)`)

// listen-only via state
await wait(1100)
c2.json({ t: 'speaking', value: false })
for (const c of clients) c.texts.length = 0
c3.json({ t: 'state', ...base, inCall: false })
ok(await waitFor(() => c0.texts.some((m) => m.t === 'left' && m.user === c3.name && m.slot === c3.slot), 1000), 'inCall:false → others get {t:left}')
ok(!c3.texts.some((m) => m.t === 'left'), 'the leaver does not get their own left event')
await burst(800)
ok([...c3.bySlot.values()].reduce((a, b) => a + b, 0) === 0, 'listen-only socket receives no audio')
ok(others(c3).every((c) => c.got(c3.slot) === 0), 'listen-only socket cannot transmit')
ok(rosterOf(c3, c3)?.inCall === false && c3.roster!.slots.length === 6, 'listen-only socket still gets the full roster')
c3.json({ t: 'state', ...base, inCall: true })
ok(await waitFor(() => c0.texts.some((m) => m.t === 'joined' && m.user === c3.name), 1000), 'inCall:true → others get {t:joined}')

// ping
c0.json({ t: 'ping', at: 1234.5 })
const pong = await waitFor(() => c0.texts.some((m) => m.t === 'pong'), 1000) ? c0.take('pong') : null
ok(!!pong && pong.at === 1234.5 && Math.abs(pong.serverAt - Date.now()) < 5000, 'ping → pong {at, serverAt}')

// validation
for (const c of clients) c.resetCounts()
c0.ws.send(new Uint8Array([9, 0, 1, 0, 0, 0, 1, 42, 42])) // unknown codec
c0.ws.send(new Uint8Array(5)) // too short
c0.ws.send(new Uint8Array(1300).fill(1)) // too big
c0.ws.send(new Uint8Array([1, 0, 1, 0, 0, 0, 1])) // header only
for (const junk of ['nope', '[]', 'null', '{"t":"state","mic":"yes","muted":false,"deaf":false}', '{"t":"hostmute","user":5,"value":true}', '{"t":"ping","at":"x"}', '{"t":"zzz"}', JSON.stringify({ t: 'ping', at: 1, pad: 'x'.repeat(2000) })]) c0.ws.send(junk)
c1.ws.send(c1.frame(1193)) // exactly 1200 bytes: allowed
await wait(400)
ok(others(c0).every((c) => c.got(c0.slot) === 0), 'malformed / oversized frames are dropped')
ok(others(c1).every((c) => c.got(c1.slot) === 1), 'a 1200-byte frame is relayed (with an ignorable payload mismatch)')
for (const c of clients) c.wrongSender = 0
ok(c0.ws.readyState === WebSocket.OPEN, 'junk does not kill the socket')

// rate cap: 200 frames at once
for (const c of clients) c.resetCounts()
for (let i = 0; i < 200; i++) c4.send()
await wait(500)
const capped = c0.got(c4.slot)
ok(capped >= 15 && capped <= 40, `burst of 200 frames is capped by the 60/s bucket (${capped} relayed)`)
await wait(1000)

// replacement → 4000, the new socket keeps the slot
const oldWs = c2.ws, oldSlot = c2.slot
let oldCode = 0
oldWs.onclose = (e) => { oldCode = e.code }
for (const c of clients) c.texts.length = 0
await c2.open()
ok(await waitFor(() => oldCode === 4000, 2000), `replaced socket gets close 4000 (got ${oldCode})`)
ok(c2.slot === oldSlot, 'replacing socket keeps the speaker slot')
ok(!c0.texts.some((m) => m.t === 'left' || m.t === 'joined'), 'replacing a socket does not play left/joined to others')
await burst(600)
ok(others(c2).every((c) => c.got(c2.slot) > 10), 'replacing socket is relayed')

// host-mute survives reconnecting
c0.json({ t: 'hostmute', user: c4.name, value: true })
await waitFor(() => rosterOf(c0, c4)?.hostMuted === true, 1000)
await c4.open()
await burst(500)
ok(others(c4).every((c) => c.got(c4.slot) === 0) && rosterOf(c4, c4)?.hostMuted === true, 'host-mute survives the target reconnecting')
c0.json({ t: 'hostmute', user: c4.name, value: false })

// non-members
const outsiderTok = await login(`vx_${suffix}`)
const out = new V(9, `vx_${suffix}`, outsiderTok, code)
ok(!(await out.open()) && out.closeCode === 4003, `non-member (no room) rejected with 4003 direct (got ${out.closeCode})`)
const otherRoom = (await api(outsiderTok, '/rooms', { name: 'elsewhere' })).code as string
ok(!(await out.open()) && out.closeCode === 4003, `member of another room rejected with 4003 (got ${out.closeCode})`)
const bad = new V(9, 'bad', 'not-a-token', code)
ok(!(await bad.open()) && bad.closeCode !== 0, `bad token rejected direct (close ${bad.closeCode})`)
const direct401 = await fetch(`${B}/voice?token=nope&room=${code}`, { headers: { upgrade: 'websocket', connection: 'Upgrade', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', 'sec-websocket-version': '13' } })
ok(direct401.status === 401, `bad token → HTTP 401 at the backend (${direct401.status})`)
const out2 = new V(9, `vx_${suffix}`, outsiderTok, otherRoom)
ok(await out2.open(), 'the outsider can open voice in their own room')
await burst(400, [out2])
ok(clients.every((c) => [...c.bySlot.values()].reduce((a, b) => a + b, 0) === 0), 'rooms are isolated')
out2.ws.close()

// leave → 4001 immediately (hooked into R.leaveRoom), others hear them go
const leaver = clients[5]!
for (const c of clients) c.texts.length = 0
const t0 = performance.now()
const left = await api(leaver.token, '/rooms/leave', {})
ok(left.ok === true, 'member leaves the room (lobby)')
ok(await waitFor(() => leaver.closeCode === 4001, 1500), `leaver's voice socket closed with 4001 (got ${leaver.closeCode}) in ${(performance.now() - t0).toFixed(0)} ms`)
ok(performance.now() - t0 < 1000, 'revocation is immediate (not the 2 s sweep)')
ok(await waitFor(() => clients[0]!.texts.some((m) => m.t === 'left' && m.user === leaver.name) && clients[0]!.roster!.slots.length === 5, 1000), 'others get {t:left} and a 5-slot roster')

// a newcomer joins listen-only (listen=1) → gets the roster, no audio; joined fires when they enter the call
const nTok = await login(`vn_${suffix}`)
await api(nTok, `/rooms/${code}/join`, {})
const nc = new V(5, `vn_${suffix}`, nTok, code)
clients[5] = nc
for (const c of clients) c.texts.length = 0
ok(await nc.open(G, '&listen=1'), 'listen=1 socket opens direct')
ok(rosterOf(nc, nc)?.inCall === false && nc.roster!.slots.length === 6, 'listen-only newcomer sees the full roster')
await wait(200)
ok(!clients[0]!.texts.some((m) => m.t === 'joined'), 'listen-only connect does not announce joined')
await burst(600, clients.slice(0, 5))
ok([...nc.bySlot.values()].reduce((a, b) => a + b, 0) === 0, 'listen-only newcomer receives no audio')
nc.json({ t: 'state', ...base, inCall: true })
ok(await waitFor(() => clients[0]!.texts.some((m) => m.t === 'joined' && m.user === nc.name), 1000), 'newcomer enters the call → {t:joined}')
await burst(600)
ok(nc.got(clients[0]!.slot) > 10 && clients[0]!.got(nc.slot) > 10, 'newcomer hears and is heard')

// health
clearInterval(timer)
const h = await fetch(`${G}/api/health`).then((r) => r.json()).catch(() => ({}))
ok(h.ok === true, 'server healthy after the run')
const errs = serverLines.filter((l) => /error|exception|unhandled/i.test(l))
ok(errs.length === 0, `no server errors logged${errs.length ? ': ' + errs.slice(0, 5).join(' | ') : ''}`)
ok(!serverLines.some((l) => /voice/i.test(l)), 'the relay logged nothing')

console.log('\nnumbers', JSON.stringify(Object.fromEntries(Object.entries(loadNumbers).map(([k, v]) => [k, Math.round(v * 100) / 100]))))
console.log(fails.length ? `\n✗ ${fails.length} failed:\n  - ${fails.join('\n  - ')}` : '\n✓ all voice checks passed')
process.exit(fails.length ? 1 : 0)
