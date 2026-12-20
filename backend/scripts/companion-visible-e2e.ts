// Companion VISIBLE-WORK E2E (every tool must emit a typed companion:act to ALL room members; reasoning capped; napping reads clearly).
// Based on companion-e2e.ts. Companion E2E: a solo player pairs their AI companion and plays Day 1 alongside it over the real MCP
// Streamable HTTP transport (official SDK client). Boots its OWN backend on a spare port with a throwaway DB
// (AI off: --no-env-file, OPENAI_* stripped) and checks:
//   pairing (hash-only, mcpUrl/companionUrl), bad code → 401, oversized body → 413, tools/list,
//   get_game_state (no answer keys), walk/open/submit (credited solves, fail path), interactive-only refusal,
//   NPC talk (counts against the owner's allowance), chat, emote, rate limit, pause/resume over WS,
//   vote refused unless canVote, WS companion:update / companion:act / companion:gone, unpair revokes.
//
//   cd backend && bun scripts/companion-e2e.ts        (free random port + DB under /tmp/frostbound-qa; COMP_PORT=… to override)
import { readFileSync, readdirSync, rmSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { pickPort, testDb } from './testenv'

const PORT = pickPort(process.env.COMP_PORT)
const B = `http://127.0.0.1:${PORT}`
const dbFile = await testDb('companion')

const env: Record<string, string> = {}
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^OPENAI_/.test(k)) env[k] = v
Object.assign(env, { FB_TEST_JUDGE: '1', FB_PLAY_SCALE: '0.02', RATE_LIMIT_SCALE: '1000', AUTH_LOGIN_RATE_MAX: '100000', PORT: String(PORT), DATABASE_URL: dbFile })
if (await fetch(`${B}/api/health`).then(() => true, () => false)) { console.error(`port ${PORT} is busy — set COMP_PORT`); process.exit(2) }
const server = Bun.spawn(['bun', '--no-env-file', 'src/index.ts'], { cwd: join(import.meta.dir, '..'), env, stdout: 'pipe', stderr: 'pipe' })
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
function cleanup() { server.kill();}
process.on('exit', cleanup)
process.on('SIGINT', () => process.exit(130))
for (let i = 0; i < 60; i++) { if (await fetch(`${B}/api/health`).then((r) => r.ok, () => false)) break; await Bun.sleep(200) }

// ---------------- tiny assert harness ----------------
let failures = 0, passes = 0
function check(cond: unknown, label: string, extra?: unknown) {
  if (cond) { passes++; console.log(`  ✓ ${label}`) } else { failures++; console.log(`  ✗ ${label}`, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)) }
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

// ---------------- pick a tale whose Day 1 has text stations AND a hands-on one ----------------
const TEXT = ['cipher', 'riddle', 'quiz', 'fib', 'count', 'sort', 'mix']
const waysDir = join(import.meta.dir, '..', 'data', 'ways')
const ways = readdirSync(waysDir).filter((f) => /^way-\d+\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(join(waysDir, f), 'utf8')))
const way = ways.find((w) => { const k = w.days[0].activities.map((a: any) => a.kind); return k.filter((x: string) => TEXT.includes(x)).length >= 2 && k.some((x: string) => !TEXT.includes(x) && x !== 'pitch' && x !== 'sketch') })
  ?? ways.find((w) => w.days[0].activities.some((a: any) => TEXT.includes(a.kind)))
if (!way) { console.error('no suitable tale'); process.exit(2) }
console.log('tale', way.id, way.title, way.days[0].activities.map((a: any) => `${a.id}:${a.kind}`).join(' '))

// ---------------- player + room ----------------
const suffix = Math.random().toString(36).slice(2, 7)
const ME = 'ann_' + suffix
const tok = (await (await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: ME, password: 'secret1' }) })).json()).token as string
const api = (path: string, body?: unknown, method?: string) => fetch(`${B}/api${path}`, { method: method ?? (body ? 'POST' : 'GET'), headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
console.log('\n— pairing before a room')
check((await api('/companion/pair', { kind: 'claude' })).status === 409, 'pairing without a room is refused (409)')
const { code } = await (await api('/rooms', { wayId: way.id, name: 'companion e2e', trickster: false })).json()
console.log('room', code)

let state: any = null
const msgs: any[] = []
const ws = await new Promise<WebSocket>((res) => {
  const s = new WebSocket(`${B.replace('http', 'ws')}/ws?token=${tok}&room=${code}`)
  s.onmessage = (e) => {
    const m = JSON.parse(String(e.data))
    msgs.push(m)
    if (m.t === 'snapshot') state = m.room; else if (m.t === 'patch') state = { ...state, ...m.room }
    if (m.t === 'error') console.log('    ws error:', m.message)
  }
  s.onopen = () => res(s)
})
const send = (m: unknown) => ws.send(JSON.stringify(m))
await wait(300)
send({ t: 'move', p: [2, 0, 10], r: 0, anim: 'idle' })

console.log('\n— pairing')
check(((await (await api('/companion')).json()) as any).paired === false, 'GET /companion before pairing: paired=false')
check((await api('/companion/pair', { kind: 'robot' })).status === 400, 'bad kind → 400')
const pr = await (await api('/companion/pair', { kind: 'claude', name: 'Biscuit' })).json() as { code: string; expiresAt: number; mcpUrl: string; companionUrl: string }
check(/^fb_[A-Za-z0-9_-]{32}$/.test(pr.code), 'code is 192-bit base64url', pr.code?.length)
check(pr.expiresAt - Date.now() > 1.9 * 3600_000 && pr.expiresAt - Date.now() <= 2 * 3600_000 + 1000, 'expires in 2h')
check(pr.mcpUrl?.endsWith(`/mcp?pair=${pr.code}`) && pr.companionUrl?.endsWith(`/companion?pair=${pr.code}`), 'mcpUrl + companionUrl', pr)
{
  const { SQL } = await import('bun')
  const raw = new SQL({ url: dbFile, max: 1 })
  await Bun.sleep(700) // the pairing is written behind the response; let the queue drain
  const rows = (await raw`SELECT * FROM companion_pairs`) as any[]
  const dump = JSON.stringify(rows) + JSON.stringify(await raw`SELECT state, shared, keepsake FROM rooms`) + JSON.stringify(await raw`SELECT data FROM room_companions`)
  check(rows.length === 1 && rows[0].code_hash.length === 64 && !dump.includes(pr.code), 'only a SHA-256 of the code is stored (never the raw code)')
  await raw.close()
}
await wait(300)
const spawn = msgs.find((m) => m.t === 'companion:update')
check(spawn?.companion?.name === 'Biscuit' && spawn.companion.kind === 'claude' && spawn.companion.owner === ME, 'WS companion:update on spawn', spawn)
const petId = spawn?.companion?.id
check(state.companions?.length === 1 && state.companions[0].id === petId, 'snapshot carries companions[]', state.companions)
const info0 = await (await api('/companion')).json() as any
check(info0.paired && info0.kind === 'claude' && info0.name === 'Biscuit' && info0.paused === false && info0.canVote === false && info0.connected === false, 'GET /companion after pairing', info0)

// ---------------- MCP client (official SDK, Streamable HTTP, code in the URL like a URL-only connector) ----------------
async function connectMcp(url: string, headers?: Record<string, string>) {
  const client = new Client({ name: 'companion-e2e', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), headers ? { requestInit: { headers } } : undefined))
  return client
}
const mcp = await connectMcp(pr.mcpUrl.replace(/^https?:\/\/[^/]+/, B))
const textOf = (r: any) => (r.content ?? []).map((c: any) => c.text).join('\n')
const call = async (name: string, args: Record<string, unknown> = {}) => {
  const r: any = await mcp.callTool({ name, arguments: args })
  return { ok: !r.isError, text: textOf(r) }
}

// a SECOND room member watching: every companion:act must reach all members, not only the owner
const FRIEND = 'bo_' + suffix
const ftok = (await (await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: FRIEND, password: 'secret1' }) })).json()).token as string
const jr = await fetch(`${B}/api/rooms/${code}/join`, { method: 'POST', headers: { authorization: `Bearer ${ftok}`, 'content-type': 'application/json' }, body: '{}' })
const fmsgs: any[] = []
const fws = await new Promise<WebSocket>((res) => { const s2 = new WebSocket(`${B.replace('http', 'ws')}/ws?token=${ftok}&room=${code}`); s2.onmessage = (e) => fmsgs.push(JSON.parse(String(e.data))); s2.onopen = () => res(s2) })
await wait(300)
check(jr.ok, 'friend joined the room', jr.status)

send({ t: 'ready', ready: true }); await wait(200)
send({ t: 'start' }); await wait(500)
send({ t: 'advance' }); await wait(500)
check(state.status === 'playing' && state.phase === 'activities', 'Day 1 activities open', [state.status, state.phase])

const acts = way.days[0].activities as any[]
const text = acts.filter((a) => TEXT.includes(a.kind))
const st = text[0]
const hands = acts.find((a) => !TEXT.includes(a.kind))
const names = (m: any[], a: string) => m.filter((x) => x.t === 'companion:act' && x.action === a)
const LONG = 'because '.repeat(30)
const every = (a: string, f: (m: any) => boolean = () => true) => names(msgs, a).length > 0 && names(msgs, a).every(f) && names(fmsgs, a).length === names(msgs, a).length

console.log('\n— tools emit typed companion:act to every member')
let r = await call('get_game_state'); await wait(150)
check(every('read', (m) => m.data.what === 'state' && m.data.paused === false), 'get_game_state → read {what,paused} to owner + friend', names(fmsgs, 'read'))
r = await call('walk_to_station', { stationId: st.id, reasoning: 'Heading to ' + st.title }); await wait(150)
const walk = names(fmsgs, 'walk').at(-1)
check(r.ok && walk?.data.stationId === st.id && walk.data.title === st.title && walk.data.reasoning?.startsWith('Heading') && Array.isArray(walk.data.path), 'walk_to_station → walk {stationId,title,reasoning,path}', walk)
r = await call('open_station', { stationId: st.id, reasoning: LONG }); await wait(150)
const open = names(fmsgs, 'open').at(-1)
check(r.ok && open?.data.stationId === st.id && open.data.reasoning.length <= 160 && open.data.reasoning.endsWith('…'), 'open_station → open, reasoning capped at 160', open?.data.reasoning?.length)
const pubDoing = state.companions?.[0]
await wait(100)
const upd = [...fmsgs].reverse().find((m) => m.t === 'companion:update')
check(upd?.companion?.doing?.stationId === st.id && upd.companion.doing.kind === 'reading', 'companion:update carries doing {kind,stationId}', upd?.companion?.doing)
const wrong = st.kind === 'count' ? 99999 : st.kind === 'quiz' ? st.data.questions.map(() => 99) : 'definitely not it'
r = await call('submit_answer', { stationId: st.id, answer: wrong, reasoning: '<img src=x onerror=alert(1)> maybe' }); await wait(200)
const tr1 = names(fmsgs, 'try').at(-1), fail = names(fmsgs, 'fail').at(-1)
check(tr1?.data.stationId === st.id && typeof tr1.data.answer === 'string' && tr1.data.reasoning.includes('<img'), 'submit_answer → try {answer,reasoning} (client renders as text)', tr1?.data)
check(fail?.data.stationId === st.id && fail.data.title === st.title, 'wrong answer → fail {stationId,title}', fail?.data)
r = await call('ask_oracle', { stationId: st.id, reasoning: 'Stuck, asking nicely' }); await wait(300)
const orc = names(fmsgs, 'oracle').at(-1)
check(r.ok && orc?.data.stationId === st.id && orc.data.reasoning === 'Stuck, asking nicely' && names(fmsgs, 'think').some((m) => m.data.oracle), 'ask_oracle → think{oracle} then oracle {stationId,hint?}', orc?.data)
await wait(1000)
r = await call('ring_bell', { stationId: st.id }); await wait(200)
const bell = names(fmsgs, 'bell').at(-1)
check(r.ok && bell?.data.stationId === st.id && fmsgs.some((m) => m.t === 'help' && m.activityId === st.id), 'ring_bell → bell + the normal help broadcast', bell?.data)
await wait(1000)
r = await call('send_chat', { text: 'woof!' }); await wait(150)
check(names(fmsgs, 'chat').at(-1)?.data.text === 'woof!', 'send_chat → chat')
await wait(1000)
r = await call('emote', { name: 'cheer' }); await wait(150)
check(names(fmsgs, 'emote').at(-1)?.data.name === 'cheer', 'emote → emote')
await wait(1000)
r = await call('talk_to_npc', { npcId: way.npcs[0].id, message: 'Hello?', reasoning: 'say hi' }); await wait(300)
const talk = names(fmsgs, 'talk').at(-1)
check(talk?.data.npcId === way.npcs[0].id && talk.data.reasoning === 'say hi', 'talk_to_npc → talk {npcId,npcName,reasoning}', talk?.data)
r = await call('pause_status'); await wait(100)
check(names(fmsgs, 'read').some((m) => m.data.what === 'status' || m.data.what === 'state'), 'pause_status → read')
// correct answer from a fresh station (the first one was closed by the wrong answer?)
const st2 = text.find((a) => a.id !== st.id) ?? st
await wait(1000)
const right = (() => { switch (st2.kind) { case 'cipher': return st2.data.plaintext; case 'riddle': return st2.data.answer; case 'quiz': return st2.data.questions.map((q: any) => q.answer); case 'fib': return st2.data.suspects.findIndex((s: any) => s.isLie); case 'count': return st2.data.answer; case 'sort': return st2.data.items; default: return st2.data.ingredients?.filter((i: any) => i.correct).map((i: any) => i.name) } })()
r = await call('submit_answer', { stationId: st2.id, answer: right, reasoning: 'I decoded it' }); await wait(300)
const solve = names(fmsgs, 'solve').at(-1)
check(r.ok && solve?.data.stationId === st2.id && solve.data.reasoning === 'I decoded it' && solve.data.paused === false, 'correct answer → solve {stationId,title,reasoning}', solve?.data)
await wait(2800)
const lastUpd = [...fmsgs].reverse().find((m) => m.t === 'companion:update')?.companion
check(lastUpd && !lastUpd.doing, 'doing cleared after the work is done', lastUpd)

console.log('\n— napping reads clearly')
send({ t: 'companion:control', action: 'pause' }); await wait(300)
check(names(fmsgs, 'nap').length >= 1 && names(fmsgs, 'nap')[0].data.paused === true, 'pause → nap {paused:true} to everyone')
const before = names(fmsgs, 'nap').length
await wait(3200)
r = await call('send_chat', { text: 'hello?' }); await wait(200)
check(!r.ok && /nap/i.test(r.text), 'tool while paused refused with a napping message')
check(names(fmsgs, 'nap').length > before && names(fmsgs, 'nap').at(-1).data.tool === 'send_chat', 'refused tool emits nap {tool}', names(fmsgs, 'nap').at(-1)?.data)
check([...fmsgs].reverse().find((m) => m.t === 'companion:update')?.companion.paused === true, 'companion:update paused:true')
send({ t: 'companion:control', action: 'resume' }); await wait(300)
check(names(fmsgs, 'wake').length === 1 && names(fmsgs, 'wake')[0].data.paused === false, 'resume → wake')

const tools = (await mcp.listTools()).tools.map((t) => t.name)
check(tools.includes('ask_oracle') && tools.includes('ring_bell') && tools.length === 14, 'tools/list has the 14 tools', tools)
check(!JSON.stringify([...msgs, ...fmsgs]).includes(pr.code), 'pairing code never appears on the wire')

console.log(`\n${passes} passed, ${failures} failed`)
try { await mcp.close() } catch {}
ws.close(); fws.close()
process.exit(failures ? 1 : 0)
