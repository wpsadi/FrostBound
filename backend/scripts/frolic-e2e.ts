// Snowball Frolic E2E: two clients, teams + giant rounds, scoring rules, rate limits, result + chronicle line.
// Boots its own throwaway backend (AI off, short round via FROLIC_MS) on a free port.
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { aiOffEnv, pickPort, testDb } from './testenv'
const dbFile = await testDb('frolic')
const PORT = String(pickPort(process.env.FROLIC_PORT))
const server = Bun.spawn(['bun', '--no-env-file', 'src/index.ts'], { cwd: join(import.meta.dir, '..'), env: aiOffEnv({ PORT, DATABASE_URL: dbFile, FROLIC_MS: '3200', FROLIC_COOLDOWN_MS: '1500' }), stdout: 'ignore', stderr: 'inherit' })
process.on('exit', () => { server.kill();})
for (let i = 0; i < 60; i++) { if (await fetch(`http://127.0.0.1:${PORT}/api/health`).then((r) => r.ok, () => false)) break; await Bun.sleep(200) }
const B = `http://127.0.0.1:${PORT}`
const sfx = Math.random().toString(36).slice(2, 7)
const login = async (u: string) => ((await (await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: 'secret1' }) })).json()) as { token: string }).token
const api = (t: string, path: string, body?: unknown) => fetch(`${B}/api${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
let failures = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? '  ✓' : '  ✗'} ${what}`); if (!ok) failures++ }
const nA = 'fra_' + sfx, nB = 'frb_' + sfx
const tA = await login(nA), tB = await login(nB)
const { code } = (await (await api(tA, '/rooms', { name: 'frolic', trickster: false })).json()) as { code: string }
await api(tB, `/rooms/${code}/join`, {})
type Client = { ws: WebSocket; msgs: any[]; state: any }
const connect = (t: string) => new Promise<Client>((res) => {
  const c: Client = { ws: new WebSocket(`${B.replace('http', 'ws')}/ws?token=${t}&room=${code}`), msgs: [], state: null }
  c.ws.onmessage = (e) => { const m = JSON.parse(String(e.data)); c.msgs.push(m); if (m.t === 'snapshot') c.state = m.room; else if (m.t === 'patch') c.state = { ...c.state, ...m.room } }
  c.ws.onopen = () => res(c)
})
const A = await connect(tA), Bc = await connect(tB)
const send = (c: Client, m: unknown) => c.ws.send(JSON.stringify(m))
const of = (c: Client, t: string) => c.msgs.filter((m) => m.t === t)
await wait(400)

console.log('teams round')
send(A, { t: 'frolic:start', mode: 'teams' }); await wait(300)
const st = of(Bc, 'frolic:state').at(-1)?.f
check(!!st && st.mode === 'teams' && st.endsAt > Date.now(), 'B sees the round start')
check(st && st.teams[nA] !== undefined && st.teams[nB] !== undefined && st.teams[nA] !== st.teams[nB], 'two players auto-balanced onto different teams')
send(Bc, { t: 'frolic:start', mode: 'giant' }); await wait(200)
check(of(Bc, 'error').length === 1, 'second start refused while running')
send(A, { t: 'hit', target: nB }); await wait(100)
send(A, { t: 'hit', target: nA }); send(A, { t: 'hit', target: 'nobody' }); await wait(100)
send(Bc, { t: 'hit', target: nA }); await wait(400)
const st2 = of(A, 'frolic:state').at(-1)?.f
check(st2 && st2.per[nA] === 1 && st2.per[nB] === 1 && st2.score[st2.teams[nA]] === 1 && st2.score[st2.teams[nB]] === 1, `cross-team hits score 1 each (self/unknown ignored): ${JSON.stringify(st2?.score)}`)
for (let i = 0; i < 6; i++) send(A, { t: 'hit', target: nB }) // 5th lands, 6th is inside the 250ms gap caps it
await wait(3300)
const end = of(A, 'frolic:end').at(-1)?.result
check(!!end && end.mvp && end.line.includes('Snowball Frolic') && end.players === 2, `result with MVP: ${end?.line}`)
check(of(Bc, 'frolic:end').length === 1 && of(Bc, 'frolic:state').at(-1).f === null, 'B gets exactly one end + cleared state')
check(end.per[nA] <= 3, `burst rate-limited (A scored ${end?.per[nA]})`)
await wait(300)
check(A.state.chronicle.some((c: any) => /Snowball Frolic/.test(c.text)), 'chronicle line added')
send(A, { t: 'frolic:start', mode: 'teams' }); await wait(200)
check(of(A, 'error').length >= 1 && of(A, 'frolic:state').at(-1).f === null, 'cooldown refuses immediate restart')

console.log('giant round')
await wait(1600)
send(A, { t: 'frolic:start', mode: 'giant' }); await wait(200)
const g = of(Bc, 'frolic:state').at(-1)?.f
check(g?.mode === 'giant' && g.giant.hp === g.giant.max && g.giant.max >= 20, 'giant round with HP')
for (let i = 0; i < 2; i++) { send(A, { t: 'snowball', from: [0, 1, 0], dir: [1, 0, 0] }); await wait(60) }
await wait(150)
check(of(Bc, 'frolic:state').at(-1).f.giant.hp === g.giant.max, 'plain throws (misses) do not chip the giant')
for (let i = 0; i < 4; i++) { send(A, { t: 'hit', target: '@giant' }); await wait(270) }
send(A, { t: 'hit', target: '@giant' }); send(A, { t: 'hit', target: '@giant' }); await wait(100) // 5th lands, 6th is inside the 250ms gap
send(A, { t: 'hit', target: nB }); await wait(300)
const g2 = of(Bc, 'frolic:state').at(-1)?.f
check(g2.giant.hp === g.giant.max - 5 && g2.per[nA] === 5, `giant hits chip the giant, friend hits don't (hp ${g2?.giant.hp})`)
// late joiner reconnect sees the live round
const C = await connect(tB); await wait(300)
check(of(C, 'frolic:state').at(-1)?.f?.id === g.id, 'reconnect receives the live round')
await wait(3300)
check(of(A, 'frolic:end').length === 2 && of(A, 'frolic:end').at(-1).result.winner === 'giant', 'giant ends gently on timeout')
console.log(failures ? `FAILED ${failures}` : 'ALL OK')
process.exit(failures ? 1 : 0)
