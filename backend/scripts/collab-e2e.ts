// Collab E2E (wave-7 #7 / #11): overheard villager lines, clue-board pins, calls for help + their rate limits.
// Boots its own backend on :4170 (AI off → canned villager lines) with a throwaway Postgres database.
// Set API=http://host:port to test a running server instead.
import { join } from 'node:path'
import { testDb } from './testenv'
let server: ReturnType<typeof Bun.spawn> | null = null
const dbUrl = process.env.API ? '' : await testDb('collab')
process.on('exit', () => { server?.kill() })
process.on('SIGINT', () => process.exit(130))
const PORT = process.env.COLLAB_PORT ?? '4170'
if (!process.env.API) {
  server = Bun.spawn(['bun', 'src/index.ts'], { cwd: join(import.meta.dir, '..'), env: { ...process.env, PORT, DATABASE_URL: dbUrl, OPENAI_API_KEY: '', FB_TEST_JUDGE: '1', RATE_LIMIT_SCALE: '1000', FB_PLAY_SCALE: '0.02' }, stdout: 'ignore', stderr: 'inherit' })
  for (let i = 0; i < 60; i++) { if (await fetch(`http://127.0.0.1:${PORT}/api/health`).then((r) => r.ok, () => false)) break; await Bun.sleep(200) }
}
const B = process.env.API ?? `http://127.0.0.1:${PORT}`
const sfx = Math.random().toString(36).slice(2, 7)
const login = async (u: string) => ((await (await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: 'secret1' }) })).json()) as { token: string }).token
const api = (t: string, path: string, body?: unknown) => fetch(`${B}/api${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
let failures = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? '  ✓' : '  ✗'} ${what}`); if (!ok) failures++ }

const nA = 'cola_' + sfx, nB = 'colb_' + sfx
const tA = await login(nA), tB = await login(nB)
const { code } = (await (await api(tA, '/rooms', { name: 'collab', trickster: false })).json()) as { code: string }
await api(tB, `/rooms/${code}/join`, {})
type Client = { ws: WebSocket; msgs: any[]; state: any }
const connect = (t: string) => new Promise<Client>((res) => {
  const c: Client = { ws: new WebSocket(`${B.replace('http', 'ws')}/ws?token=${t}&room=${code}`), msgs: [], state: null }
  c.ws.onmessage = (e) => { const m = JSON.parse(String(e.data)); c.msgs.push(m); if (m.t === 'snapshot') c.state = m.room; else if (m.t === 'patch') c.state = { ...c.state, ...m.room } }
  c.ws.onopen = () => res(c)
})
const A = await connect(tA), Bc = await connect(tB)
const send = (c: Client, m: unknown) => c.ws.send(JSON.stringify(m))
const errs = (c: Client) => c.msgs.filter((m) => m.t === 'error').map((m) => m.message as string)
await wait(400)
send(Bc, { t: 'ready', ready: true }); await wait(200)
send(A, { t: 'start' }); await wait(400)
send(A, { t: 'advance' }); await wait(400)
console.log('room', code, 'day', A.state.day, 'phase', A.state.phase)
const npc = A.state.way.npcs[0]
const acts = A.state.way.days[A.state.day - 1].activities
const ask = async (t: string, q: string) => {
  const r = await api(t, `/rooms/${code}/npc/${npc.id}/chat`, { message: q })
  const body = await r.text()
  return { status: r.status, rid: r.headers.get('X-Reply-Id'), body }
}

console.log('#7 villager replies')
const r1 = await ask(tA, 'Seen anything odd?')
check(r1.status === 200 && !!r1.rid, `reply carries X-Reply-Id (${r1.rid})`)
await wait(300)
const say = Bc.msgs.find((m) => m.t === 'npc:say')
check(!!say && say.npcId === npc.id && say.u === nA && typeof say.text === 'string' && say.text.length > 0 && say.text.length <= 90, `friend overhears: ${JSON.stringify(say?.text)}`)
check(!say?.text.includes('\u001e'), 'overheard line has no metadata frame')

let e0 = errs(Bc).length
send(Bc, { t: 'npc:pin', replyId: r1.rid }); await wait(250)
check(errs(Bc).length === e0 + 1 && /blown away/.test(errs(Bc).at(-1)!), 'someone else cannot pin my letter')
send(Bc, { t: 'npc:pin', replyId: 'forged' }); await wait(250)
check(/blown away/.test(errs(Bc).at(-1)!), 'forged reply ids are refused')

send(A, { t: 'npc:pin', replyId: r1.rid }); await wait(300)
const pinned = Bc.msgs.find((m) => m.t === 'npc:pinned')
check(!!pinned && pinned.u === nA && pinned.npcName === npc.name, 'friend is told about the pin')
const pins = () => (Bc.state.clues as any[]).filter((c) => c.text.startsWith('🗣️'))
check(pins().length === 1 && pins()[0].by === nA && pins()[0].text.includes(npc.name), `pin on the friend's clue board: ${pins()[0]?.text.slice(0, 80)}`)
send(A, { t: 'npc:pin', replyId: r1.rid }); await wait(300)
check(pins().length === 1, 'pinning twice adds nothing')

// four pins per player per day: ask 4 more (5 questions/day), pin them all → the 5th pin is refused
const more: string[] = []
for (const q of ['Who was here last night?', 'What did you hear?', 'Any footprints?', 'Where should we look?']) { const r = await ask(tA, q); if (r.rid) more.push(r.rid) }
check(more.length === 4, 'four more replies')
e0 = errs(A).length
for (const rid of more) { send(A, { t: 'npc:pin', replyId: rid }); await wait(5200) } // npc:pin bucket: 0.2/s
check(pins().length === 4 && /pinned 4/.test(errs(A).at(-1) ?? ''), `daily pin cap holds (${pins().length} pins, "${errs(A).at(-1)}")`)
e0 = errs(Bc).length
for (let i = 0; i < 6; i++) send(Bc, { t: 'npc:pin', replyId: 'x' + i })
await wait(400)
check(errs(Bc).slice(e0).some((m) => /Easy there/.test(m)), 'npc:pin rate limit holds')

console.log('#11 call for help')
const st = acts[0].id
e0 = errs(A).length
send(A, { t: 'help', activityId: st }); await wait(250)
check(/Step inside/.test(errs(A).at(-1) ?? ''), 'must be inside the station to call')
await wait(10_500) // refill the help bucket (0.1/s)
send(A, { t: 'act:enter', activityId: st }); await wait(250)
send(A, { t: 'help', activityId: st }); await wait(300)
const help = Bc.msgs.find((m) => m.t === 'help')
check(!!help && help.u === nA && help.activityId === st && help.title === acts[0].title, `help broadcast to friends: ${help?.title}`)
check(A.msgs.some((m) => m.t === 'help'), 'caller hears their own bell')
await wait(10_500)
send(A, { t: 'help', activityId: st }); await wait(300)
check(/still ringing/.test(errs(A).at(-1) ?? '') && Bc.msgs.filter((m) => m.t === 'help').length === 1, 'per-player cooldown holds')
e0 = errs(Bc).length
for (let i = 0; i < 5; i++) send(Bc, { t: 'help', activityId: st })
await wait(400)
check(errs(Bc).slice(e0).some((m) => /Easy there/.test(m)), 'help rate limit holds')

A.ws.close(); Bc.ws.close()
console.log(failures ? `COLLAB E2E FAILED (${failures})` : 'COLLAB E2E OK')
process.exit(failures ? 1 : 0)
