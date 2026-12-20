// Companion E2E: a solo player pairs their AI companion and plays Day 1 alongside it over the real MCP
// Streamable HTTP transport (official SDK client). Boots its OWN backend on a spare port with a throwaway DB
// (AI off: --no-env-file, OPENAI_* stripped) and checks:
//   pairing (hash-only, mcpUrl/companionUrl), bad code → 401, oversized body → 413, tools/list,
//   get_game_state (no answer keys), walk/open/submit (credited solves, fail path), interactive-only refusal,
//   NPC talk (counts against the owner's allowance), chat, emote, rate limit, pause/resume over WS,
//   vote refused unless canVote, WS companion:update / companion:act / companion:gone, unpair revokes.
//
//   cd backend && bun scripts/companion-e2e.ts        (free random port + DB under /tmp/frostbound-qa; COMP_PORT=… to override)
import { playToWin } from './lib/handson'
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

console.log('\n— auth + limits on /mcp')
const init = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } }
const post = (url: string, body: unknown, headers: Record<string, string> = {}) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) })
check((await post(`${B}/mcp`, init)).status === 401, 'no code → 401')
check((await post(`${B}/mcp`, init, { authorization: 'Bearer fb_' + 'A'.repeat(32) })).status === 401, 'unknown (well-formed) code → 401')
check((await post(`${B}/mcp?pair=nope`, init)).status === 401, 'garbage ?pair= → 401')
check((await post(`${B}/mcp?pair=${pr.code}`, 'x'.repeat(40_000))).status === 413, 'oversized body → 413')
check((await post(`${B}/mcp`, init, { authorization: `Bearer ${pr.code}` })).status === 200, 'Bearer code → 200')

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
console.log('\n— tools')
const tools = (await mcp.listTools()).tools.map((t) => t.name).sort()
const WANT = ['ask_oracle', 'check_messages', 'emote', 'get_game_state', 'get_story_so_far', 'listen', 'open_station', 'pause_status', 'ring_bell', 'send_chat', 'submit_answer', 'talk_to_npc', 'vote', 'walk_to_station']
check(JSON.stringify(tools) === JSON.stringify(WANT), 'tools/list = the 14 companion tools', tools)
check(/kind/i.test(mcp.getInstructions() ?? '') && /spam/i.test(mcp.getInstructions() ?? ''), 'server instructions (kind, no spam)')
// bearer auth through the SDK too
const mcpB = await connectMcp(`${B}/mcp`, { authorization: `Bearer ${pr.code}` })
check(/awake/.test(textOf(await mcpB.callTool({ name: 'pause_status', arguments: {} }))), 'SDK client with Bearer header works')
await mcpB.close()
await wait(300)
check(state.companions?.[0]?.connected === true, 'companion shows connected after MCP traffic', state.companions?.[0])

// lobby → playing → activities
send({ t: 'ready', ready: true }); await wait(200)
send({ t: 'start' }); await wait(500)
send({ t: 'advance' }); await wait(500)
check(state.status === 'playing' && state.phase === 'activities' && state.day === 1, 'Day 1 activities open', [state.status, state.phase])

console.log('\n— game state (player-visible only)')
let gs = await call('get_game_state')
check(gs.ok && /"stations"/.test(gs.text), 'get_game_state ok')
const secrets: string[] = []
for (const a of way.days[0].activities) {
  if (a.kind === 'cipher') secrets.push(a.data.plaintext)
  if (a.kind === 'riddle' && a.data.answer.length > 5) secrets.push(`"${a.data.answer}"`)
}
for (const n of way.npcs) if (n.secret && n.secret.length > 12) secrets.push(n.secret.slice(0, 40))
check(!secrets.some((x) => gs.text.includes(x)) && !/isLie|"correct":\s*true|"answer":/.test(gs.text), 'no answer keys / NPC secrets in get_game_state')
const story = await call('get_story_so_far')
check(story.ok && story.text.includes(way.title), 'get_story_so_far ok')
check(msgs.some((m) => m.t === 'companion:act' && m.action === 'read' && m.id === petId), 'WS companion:act read')

console.log('\n— Day 1, side by side')
const companionName = `Biscuit (${ME}'s companion)`
const acts = way.days[0].activities as any[]
const textActs = acts.filter((a) => TEXT.includes(a.kind))
const handsOn = acts.filter((a) => !TEXT.includes(a.kind))
const answerOf = (a: any): unknown => {
  switch (a.kind) {
    case 'cipher': return a.data.plaintext
    case 'riddle': return a.data.answer
    case 'quiz': return a.data.questions.map((q: any) => q.answer)
    case 'fib': return a.data.suspects.findIndex((s: any) => s.isLie)
    case 'count': return a.data.answer
    case 'sort': return a.data.items
    case 'mix': return a.data.ingredients.filter((i: any) => i.correct).map((i: any) => i.name)
  }
}
const wrongOf = (a: any): unknown => (a.kind === 'quiz' ? a.data.questions.map((q: any) => (q.answer + 1) % q.options.length) : a.kind === 'count' ? a.data.answer + 7 : a.kind === 'fib' ? a.data.suspects.findIndex((s: any) => !s.isLie) : a.kind === 'sort' || a.kind === 'mix' ? ['nope'] : 'definitely not it')

// a hands-on station refuses politely
if (handsOn[0]) {
  const r = await call('submit_answer', { stationId: handsOn[0].id, answer: 'win' })
  check(!r.ok && /played in the village|hands-on|drawing/.test(r.text), `interactive-only station (${handsOn[0].kind}) → clear message`, r.text)
}
let first = true
for (const a of textActs) {
  const w = await call('walk_to_station', { stationId: a.id })
  check(w.ok && /arrived/.test(w.text), `walk_to_station ${a.id}`, w.text)
  const o = await call('open_station', { stationId: a.id })
  check(o.ok && o.text.includes(a.title) && /answerFormat/.test(o.text), `open_station ${a.id} (${a.kind})`, o.text.slice(0, 200))
  if (first) {
    const bad = await call('submit_answer', { stationId: a.id, answer: wrongOf(a) as any })
    check(!bad.ok && /Not yet/.test(bad.text), 'wrong answer → fail, same rules as players', bad.text)
    first = false
    await wait(1100)
  }
  const r = await call('submit_answer', { stationId: a.id, answer: answerOf(a) as any })
  check(r.ok && /Solved/.test(r.text), `submit_answer ${a.id} (${a.kind}) solved`, r.text)
  await wait(1200) // stay under 1 action/s on average
}
// the human plays the hands-on stations
for (const a of handsOn) { await playToWin(a, { send: (m) => send(m), wait, me: ME, members: [ME] }); await wait(600) }
await wait(500)
for (const a of textActs) {
  const st = state.activities[a.id]
  check(st?.status === 'done' && st.by.includes(companionName) && st.submitter === companionName, `credited solve on ${a.id}`, st)
}
check(state.log.some((l: any) => l.kind === 'success' && l.text.includes(companionName)), 'room log / chronicle source credits the companion')
check(!(state.stats?.[companionName]), 'companion is not a player (no stats row)')
check(msgs.some((m) => m.t === 'companion:act' && m.action === 'walk' && Array.isArray(m.data.path) && m.data.eta > 0), 'WS companion:act walk (path + eta)')
check(msgs.some((m) => m.t === 'companion:act' && m.action === 'open'), 'WS companion:act open')
check(msgs.some((m) => m.t === 'companion:act' && m.action === 'solve' && m.owner === ME), 'WS companion:act solve')
check(msgs.some((m) => m.t === 'companion:act' && m.action === 'fail'), 'WS companion:act fail')
check(msgs.some((m) => m.t === 'act:result' && m.ok && m.by === companionName), 'act:result broadcast with the credited name')
check(acts.every((a) => state.activities[a.id].status === 'done'), 'all Day 1 stations done (human + companion)')

console.log('\n— villagers, chat, emotes')
await wait(2000)
const npc = way.npcs[0]
const before = state.members.find((m: any) => m.username === ME).npcQuestionsToday
const t1 = await call('talk_to_npc', { npcId: npc.id, message: 'Hello! What do you love most about this village?' })
check(t1.ok && t1.text.startsWith(`${npc.name}:`), 'talk_to_npc reply (canned with AI off)', t1.text.slice(0, 160))
await wait(300)
check(state.members.find((m: any) => m.username === ME).npcQuestionsToday === before + 1, "NPC talk counts against the owner's allowance")
check(msgs.some((m) => m.t === 'companion:act' && m.action === 'talk' && m.data.npcId === npc.id && typeof m.data.reply === 'string'), 'WS companion:act talk {npcId,text,reply}')
check((await call('talk_to_npc', { npcId: 'nobody', message: 'hi' })).ok === false, 'unknown NPC refused')
const ch = await call('send_chat', { text: 'Woof! I solved a station — your turn on the mini-game!' })
check(ch.ok, 'send_chat')
await wait(1100)
const em = await call('emote', { name: 'wag' })
check(em.ok, 'emote wag')
await wait(300)
check(msgs.some((m) => m.t === 'companion:act' && m.action === 'chat' && /Woof/.test(m.data.text)), 'WS companion:act chat')
check(msgs.some((m) => m.t === 'companion:act' && m.action === 'emote' && m.data.name === 'wag'), 'WS companion:act emote')
let emBad: any = null
try { emBad = await mcp.callTool({ name: 'emote', arguments: { name: 'explode' } }) } catch (e) { emBad = { isError: true } }
check(emBad?.isError, 'zod rejects an unknown emote')

console.log('\n— rate limit (1 action/s, burst 5)')
await wait(5500) // refill the bucket
const burst = await Promise.all(Array.from({ length: 8 }, () => call('emote', { name: 'jump' })))
const slowed = burst.filter((r) => !r.ok && /Easy there/.test(r.text)).length
check(burst.filter((r) => r.ok).length <= 5 && slowed >= 3, `burst of 8 → ${burst.filter((r) => r.ok).length} ok, ${slowed} slowed`)
const ro = await call('get_game_state')
check(ro.ok, 'read-only tools are not throttled by the action bucket')

console.log('\n— pause / resume (owner over WS)')
send({ t: 'companion:control', action: 'pause' }); await wait(300)
check(msgs.some((m) => m.t === 'companion:update' && m.companion.paused === true), 'WS companion:update paused')
await wait(1100)
const pz = await call('emote', { name: 'wave' })
check(!pz.ok && /nap|paused/.test(pz.text), 'paused → friendly refusal', pz.text)
check(/nap|paused/.test((await call('pause_status')).text), 'pause_status reports paused')
send({ t: 'companion:control', action: 'resume' }); await wait(300)
check((await call('emote', { name: 'wave' })).ok, 'resumed → actions work again')

console.log('\n— the evening vote')
send({ t: 'advance' }); await wait(500)
check(state.phase === 'vote', 'phase vote', state.phase)
const opt = way.days[0].vote.options[1] ?? way.days[0].vote.options[0]
await wait(1100)
const v1 = await call('vote', { optionId: opt.id })
check(!v1.ok && /allowed/.test(v1.text), 'vote refused without canVote', v1.text)
const st1 = await (await api('/companion/settings', { canVote: true })).json() as any
check(st1.canVote === true, 'POST /companion/settings canVote')
check((await api('/companion/settings', { canVote: 'yes' })).status === 400, 'settings validated by zod')
await wait(1100)
const v2 = await call('vote', { optionId: opt.id })
check(v2.ok, 'vote accepted with canVote', v2.text)
await wait(300)
check(state.votes['1']?.[companionName] === opt.id, 'companion ballot recorded under its credited name', state.votes)
check(msgs.some((m) => m.t === 'companion:act' && m.action === 'vote'), 'WS companion:act vote')
send({ t: 'vote', optionId: opt.id }); await wait(600)
check(state.phase === 'twist' && state.voteResults['1']?.optionId === opt.id, 'vote closed with the friends’ (and companion’s) choice', state.voteResults)

console.log('\n— REST bridge (WebMCP page)')
const br = await fetch(`${B}/api/companion/act`, { method: 'POST', headers: { authorization: `Bearer ${pr.code}`, 'content-type': 'application/json' }, body: JSON.stringify({ tool: 'pause_status', args: {} }) })
check(br.status === 200 && ((await br.json()) as any).ok === true, 'POST /api/companion/act pause_status')
check((await fetch(`${B}/api/companion/act`, { method: 'POST', headers: { authorization: 'Bearer fb_' + 'B'.repeat(32), 'content-type': 'application/json' }, body: '{}' })).status === 401, 'bridge: bad code → 401')
const cat = await (await fetch(`${B}/api/companion/tools`)).json() as any
check(cat.tools?.length === 14 && cat.tools.every((t: any) => t.inputSchema?.type === 'object'), 'GET /api/companion/tools catalogue')

console.log('\n— unpair revokes')
const goneBefore = msgs.filter((m) => m.t === 'companion:gone').length
check((await api('/companion/pair', undefined, 'DELETE')).status === 200, 'DELETE /companion/pair')
await wait(300)
check(msgs.filter((m) => m.t === 'companion:gone' && m.id === petId).length === goneBefore + 1, 'WS companion:gone')
check(!state.companions?.length, 'snapshot companions empty')
check((await post(`${B}/mcp?pair=${pr.code}`, init)).status === 401, 'revoked code → 401')
check(((await (await api('/companion')).json()) as any).paired === false, 'GET /companion paired=false')
// re-pair: the new code works, the old one stays dead; one companion per player
const pr2 = await (await api('/companion/pair', { kind: 'chatgpt' })).json() as any
const pr3 = await (await api('/companion/pair', { kind: 'chatgpt', name: 'Pixel' })).json() as any
check((await post(`${B}/mcp?pair=${pr2.code}`, init)).status === 401 && (await post(`${B}/mcp?pair=${pr3.code}`, init)).status === 200, 're-pairing revokes the previous code')
await wait(300)
check(state.companions?.length === 1 && state.companions[0].name === 'Pixel' && state.companions[0].kind === 'chatgpt', 'one active companion per player', state.companions)
send({ t: 'companion:control', action: 'unpair' }); await wait(300)
check(!state.companions?.length && (await post(`${B}/mcp?pair=${pr3.code}`, init)).status === 401, 'WS companion:control unpair revokes too')

await mcp.close().catch(() => {})
ws.close()
await wait(300)
const errs = serverLines.filter((l) => /\[(ws|http|mcp tool|companion|unhandledRejection|uncaughtException)|error/i.test(l) && !/OPENAI|AI OFF/i.test(l))
check(errs.length === 0, 'no server errors logged', errs.slice(0, 5))
const leaked = serverLines.some((l) => l.includes(pr.code) || l.includes(pr3.code))
check(!leaked, 'pairing codes never appear in server logs')
console.log(`\n${failures ? '❌' : '✅'} companion e2e: ${passes} passed, ${failures} failed`)
process.exit(failures ? 1 : 0)
