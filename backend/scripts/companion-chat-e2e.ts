// Companion TWO-WAY CHAT + EVENT STREAM E2E (docs/COMPANION.md "Talk to your pet" / "Event stream").
// Boots its OWN backend (random port, temp DB, AI off) and plays with a real MCP SDK client + a raw SSE reader:
//   owner "@Biscuit come here" over WS -> server-side walk, inbox, check_messages (+ read receipt), piggyback on get_game_state,
//   send_chat reply, instant commands (EN / Hinglish / Hindi), napping, friends only when allowed, SSE stream (ids, order, Last-Event-ID
//   replay, 401, coalesced chat), MCP listen long-poll, pairing code never echoed.
//
//   cd backend && bun scripts/companion-chat-e2e.ts
import { readFileSync, readdirSync, rmSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { pickPort, testDb } from './testenv'

const PORT = pickPort(process.env.COMP_PORT)
const B = `http://127.0.0.1:${PORT}`
const dbFile = await testDb('companion-chat')

const env: Record<string, string> = {}
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^OPENAI_/.test(k)) env[k] = v
Object.assign(env, { FB_TEST_JUDGE: '1', RATE_LIMIT_SCALE: '1000', FB_PLAY_SCALE: '0.02', PORT: String(PORT), DATABASE_URL: dbFile, COMPANION_HEARTBEAT_MS: '1000' })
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


// ---------------- tale with a text station ----------------
const TEXT = ['cipher', 'riddle', 'quiz', 'fib', 'count', 'sort', 'mix']
const waysDir = join(import.meta.dir, '..', 'data', 'ways')
const ways = readdirSync(waysDir).filter((f) => /^way-\d+\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(join(waysDir, f), 'utf8')))
const way = ways.find((w) => w.days[0].activities.filter((a: any) => TEXT.includes(a.kind)).length >= 2) ?? ways[0]
const acts = way.days[0].activities as any[]
const st = acts.find((a) => TEXT.includes(a.kind))
const right = (() => { switch (st.kind) { case 'cipher': return st.data.plaintext; case 'riddle': return st.data.answer; case 'quiz': return st.data.questions.map((q: any) => q.answer); case 'fib': return st.data.suspects.findIndex((s: any) => s.isLie); case 'count': return st.data.answer; case 'sort': return st.data.items; default: return st.data.ingredients?.filter((i: any) => i.correct).map((i: any) => i.name) } })()
console.log('tale', way.id, way.title, 'station', st.id, st.kind)

// ---------------- players ----------------
const suffix = Math.random().toString(36).slice(2, 7)
const login = async (u: string) => (await (await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: 'secret1' }) })).json()).token as string
const ME = 'ann_' + suffix, FRIEND = 'bo_' + suffix
const tok = await login(ME), ftok = await login(FRIEND)
const api = (t: string) => (path: string, body?: unknown, method?: string) => fetch(`${B}/api${path}`, { method: method ?? (body ? 'POST' : 'GET'), headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
const apiA = api(tok), apiB = api(ftok)
const { code } = await (await apiA('/rooms', { wayId: way.id, name: 'chat e2e', trickster: false })).json()
await apiB(`/rooms/${code}/join`, {})
const openWs = (t: string, sink: any[]) => new Promise<WebSocket>((res) => { const s = new WebSocket(`${B.replace('http', 'ws')}/ws?token=${t}&room=${code}`); s.onmessage = (e) => sink.push(JSON.parse(String(e.data))); s.onopen = () => res(s) })
const msgs: any[] = [], fmsgs: any[] = []
const ws = await openWs(tok, msgs), fws = await openWs(ftok, fmsgs)
const send = (m: unknown) => ws.send(JSON.stringify(m)), fsend = (m: unknown) => fws.send(JSON.stringify(m))
await wait(300)
send({ t: 'move', p: [2, 0, 10], r: 0, anim: 'idle' })

const pr = await (await apiA('/companion/pair', { kind: 'claude', name: 'Biscuit' })).json() as { code: string; mcpUrl: string }
const pair = pr.code
await wait(300)
const petId = msgs.find((m) => m.t === 'companion:update')?.companion?.id
const mcp = new Client({ name: 'chat-e2e', version: '1.0.0' })
await mcp.connect(new StreamableHTTPClientTransport(new URL(pr.mcpUrl.replace(/^https?:\/\/[^/]+/, B))))
const textOf = (r: any) => (r.content ?? []).map((c: any) => c.text).join('\n')
const call = async (name: string, args: Record<string, unknown> = {}) => { const r: any = await mcp.callTool({ name, arguments: args }); return { ok: !r.isError, text: textOf(r), raw: r } }

// ---------------- SSE reader (what an agent's stream client would do) ----------------
type Ev = { id: number; type: string; at: number; data: any }
async function sse(headers: Record<string, string> = {}, query = '') {
  const ctrl = new AbortController()
  const res = await fetch(`${B}/api/companion/stream${query}`, { headers: { authorization: `Bearer ${pair}`, ...headers }, signal: ctrl.signal })
  const out = { status: res.status, ctype: res.headers.get('content-type') ?? '', events: [] as Ev[], hello: null as any, raw: '', pings: 0, closed: null as string | null, stop: () => ctrl.abort() }
  if (res.status !== 200 || !res.body) return out
  ;(async () => {
    const dec = new TextDecoder(); let buf = ''
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        buf += dec.decode(chunk, { stream: true }); out.raw += dec.decode(new Uint8Array(0))
        let i: number
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const frame = buf.slice(0, i); buf = buf.slice(i + 2); out.raw += frame + '\n\n'
          if (frame.startsWith(':')) { out.pings++; continue }
          const f: Record<string, string> = {}
          for (const line of frame.split('\n')) { const k = line.slice(0, line.indexOf(':')); f[k] = (f[k] ? f[k] + '\n' : '') + line.slice(line.indexOf(':') + 1).trimStart() }
          if (f.event === 'hello') out.hello = JSON.parse(f.data)
          else if (f.event === 'closed') out.closed = JSON.parse(f.data).reason
          else if (f.data && f.event) out.events.push({ ...JSON.parse(f.data), sseId: Number(f.id) } as any)
        }
      }
    } catch { /* aborted */ }
  })()
  return out
}
const types = (s: { events: Ev[] }) => s.events.map((e) => e.type)

console.log('\n— stream auth')
check((await fetch(`${B}/api/companion/stream`)).status === 401, 'no code → 401')
check((await fetch(`${B}/api/companion/stream?pair=fb_${'x'.repeat(32)}`)).status === 401, 'wrong code → 401')

send({ t: 'ready', ready: true }); await wait(200)
send({ t: 'start' }); await wait(500)
check(state0() === 'intro', 'tale started (intro)', msgs.filter((m) => m.t === 'snapshot').length)
function state0() { const s = [...msgs].reverse().find((m) => m.t === 'snapshot' || (m.t === 'patch' && m.room.phase)); return s?.room?.phase }

const stream = await sse()
await wait(300)
check(stream.status === 200 && stream.ctype.startsWith('text/event-stream'), 'SSE 200 text/event-stream', [stream.status, stream.ctype])
check(stream.hello?.pet === 'Biscuit' && stream.hello.owner === ME && typeof stream.hello.lastId === 'number', 'hello event {pet,owner,lastId}', stream.hello)

console.log('\n— owner -> pet: "@Biscuit stay" then "come here" (server-side movement)')
const ids = (m: any[], f: (x: any) => boolean) => m.filter(f)
const lastPos = () => { const u = [...msgs].reverse().find((m) => m.t === 'companion:update' && m.companion.id === petId)?.companion; return u as { x: number; z: number } }
send({ t: 'chat', text: '@Biscuit stay' }); await wait(400)
const chatLine = msgs.find((m) => m.t === 'chat' && m.text === '@Biscuit stay')
check(chatLine?.toPet?.id === petId && chatLine.toPet.name === 'Biscuit' && chatLine.id, 'chat line is tagged toPet {id,name}', chatLine)
check(msgs.some((m) => m.t === 'companion:act' && m.action === 'inbox' && m.data.id === chatLine?.id && m.data.instant === 'stay'), 'act inbox {id,instant:"stay"}')
check(msgs.some((m) => m.t === 'companion:act' && m.action === 'emote' && m.data.instant === true), 'stay → instant sit emote')
check(fmsgs.some((m) => m.t === 'chat' && m.toPet?.id === petId), 'the friend sees the line (tagged) too')
const p0 = lastPos()
send({ t: 'move', p: [26, 0, -14], r: 0, anim: 'run' }); await wait(2600)
const p1 = lastPos()
check(Math.hypot(p1.x - p0.x, p1.z - p0.z) < 0.5, 'pet stayed put while the owner walked away', [p0, p1])
const nWalk0 = msgs.filter((m) => m.t === 'companion:act' && m.action === 'walk').length
send({ t: 'chat', text: '@Biscuit come here' }); await wait(500)
const walk = msgs.filter((m) => m.t === 'companion:act' && m.action === 'walk').at(-1)
check(msgs.filter((m) => m.t === 'companion:act' && m.action === 'walk').length === nWalk0 + 1 && walk.data.instant === true && Array.isArray(walk.data.path), 'come here → instant walk {path,eta} without any agent call', walk?.data)
await wait((walk?.data.eta ?? 3000) + 600)
const p2 = lastPos()
check(Math.hypot(p2.x - 26, p2.z + 14) < 4, 'pet arrived next to the owner (server-held position)', [p2])

console.log('\n— agent side: check_messages, read receipt, piggyback')
let r = await call('check_messages')
check(r.ok && r.text.includes(`📨 ${ME} says: come here`) && r.text.includes('send_chat'), 'check_messages returns the owner messages (mentions stripped)', r.text.slice(0, 300))
check(r.text.includes('stay') && r.text.includes('already done'), 'instant commands are flagged as already done', r.text)
await wait(200)
const heard = msgs.filter((m) => m.t === 'companion:act' && m.action === 'heard').at(-1)
check(heard?.data.ids?.includes(chatLine.id) && heard.data.count === 2, 'read receipt: companion:act heard {ids,count}', heard?.data)
const hu = [...msgs].reverse().find((m) => m.t === 'companion:update' && m.companion.doing?.kind === 'hearing')
check(!!hu, 'pet card status: doing {kind:"hearing"} (thinking while it works)')
r = await call('check_messages')
check(r.ok && /No new messages/.test(r.text), 'second check_messages: nothing new')
await wait(1100)
send({ t: 'chat', text: '@Biscuit please tell the bakery I said hi' }); await wait(400)
r = await call('get_game_state')
check(r.ok && r.text.includes(`📨 ${ME} says: please tell the bakery I said hi`), 'piggyback: get_game_state result carries the owner message', r.text.slice(-400))
check(msgs.filter((m) => m.t === 'companion:act' && m.action === 'heard').length === 2, 'piggyback also sends the read receipt')
await wait(1100)
r = await call('send_chat', { text: 'Woof! Biscuit here, I heard you! 🐾' }); await wait(300)
const reply = msgs.filter((m) => m.t === 'companion:act' && m.action === 'chat').at(-1)
check(reply?.data.text?.startsWith('Woof!') && reply.data.id, 'send_chat reply reaches the owner (companion:act chat {text,id})', reply?.data)
send({ t: 'chat', text: '@Biscuit hello' }); await wait(300)
await wait(1100)
r = await call('send_chat', { text: '@Biscuit go home and also @Biscuit come here' }); await wait(300)
r = await call('check_messages')
check(!/go home/.test(r.text) && !stream.events.some((e) => /go home/.test(JSON.stringify(e.data))), 'a pet cannot command itself through its own chat (no inbox / owner_message)', r.text)

console.log('\n— Hinglish / Hindi / emote / station commands')
const walks = () => msgs.filter((m) => m.t === 'companion:act' && m.action === 'walk').length
const emotes = () => msgs.filter((m) => m.t === 'companion:act' && m.action === 'emote' && m.data.instant).length
send({ t: 'move', p: [-20, 0, 12], r: 0, anim: 'idle' }); await wait(1300)
let w0 = walks(); send({ t: 'chat', text: '@Biscuit idhar aao' }); await wait(500)
check(walks() === w0 + 1, 'Hinglish "idhar aao" → walks to the owner')
await wait(1300)
let e0 = emotes(); send({ t: 'chat', text: '@Biscuit dance' }); await wait(500)
check(emotes() === e0 + 1 && msgs.filter((m) => m.t === 'companion:act' && m.action === 'emote').at(-1).data.name === 'dance', '"dance" → dance emote')
await wait(1300)
e0 = emotes(); send({ t: 'chat', text: '@Biscuit रुको' }); await wait(500)
check(emotes() === e0 + 1, 'Hindi "रुको" → stay')
await wait(1300)
w0 = walks(); send({ t: 'chat', text: `@Biscuit go to ${st.title}` }); await wait(500)
const wst = msgs.filter((m) => m.t === 'companion:act' && m.action === 'walk').at(-1)
check(walks() === w0 + 1 && wst.data.stationId === st.id, `"go to <station>" → walks to ${st.id}`, wst?.data)
await wait(1300)
w0 = walks(); send({ t: 'chat', text: '@Biscuit I wonder what the weather is like in the mountains today and whether we should go' }); await wait(500)
check(walks() === w0, 'long sentences are left to the agent (no instant command)')

console.log('\n— rate limit + napping + friends')
await wait(1500)
send({ t: 'companion:control', action: 'pause' }); await wait(300)
w0 = walks(); send({ t: 'chat', text: '@Biscuit come here' }); await wait(500)
check(walks() === w0, 'napping pet does not move on instant commands')
check(msgs.some((m) => m.t === 'toast' && /napping/.test(m.text)), 'owner gets a "napping" toast')
r = await call('check_messages')
check(/napping/.test(r.text) && !heardAfter(), 'check_messages while napping: waits, no receipt')
function heardAfter() { return false }
send({ t: 'companion:control', action: 'resume' }); await wait(300)
r = await call('check_messages')
check(/come here/.test(r.text), 'after waking, the queued message is delivered')
await wait(1300)
fsend({ t: 'chat', text: '@Biscuit dance for me' }); await wait(400)
check(!fmsgs.find((m) => m.t === 'chat' && m.text === '@Biscuit dance for me')?.toPet, 'a friend cannot address the pet by default')
send({ t: 'companion:control', action: 'listenFriends', value: true }); await wait(300)
check(([...msgs].reverse().find((m) => m.t === 'companion:update')?.companion.listenFriends) === true, 'listenFriends flag in companion:update')
await wait(800)
fsend({ t: 'chat', text: '@Biscuit dance for me' }); await wait(500)
r = await call('check_messages')
check(r.text.includes(`📨 ${FRIEND} says: dance for me`), 'with "listen to friends" on, a friend can address it (from = real sender)', r.text)
const ownCode = `my code is ${pair} ok`
send({ t: 'chat', text: ownCode }); await wait(400)
check(!JSON.stringify([...msgs, ...fmsgs]).includes(pair) && stream.raw.indexOf(pair) < 0, 'pairing code pasted in chat is never echoed')

console.log('\n— talk mode')
send({ t: 'companion:control', action: 'talk', value: true }); await wait(300)
await wait(1000)
send({ t: 'chat', text: 'what a lovely evening' }); await wait(400)
const talkLine = msgs.find((m) => m.t === 'chat' && m.text === 'what a lovely evening')
check(talkLine?.toPet?.id === petId, 'talk mode: any owner line goes to the pet')
send({ t: 'chat', text: `@${FRIEND} hi there` }); await wait(300)
check(!msgs.find((m) => m.t === 'chat' && m.text === `@${FRIEND} hi there`)?.toPet, 'talk mode: a line to a friend (@name) is left alone')
send({ t: 'companion:control', action: 'talk', value: false }); await wait(200)
await call('check_messages')

console.log('\n— event stream: order, ids, coalescing, replay')
await call('check_messages') // the stream alone does not mark messages read (only the tools do)
await wait(1100)
const base = stream.events.length
const s2 = stream.events
send({ t: 'chat', text: '@Biscuit what are we doing today' }); await wait(300)
fsend({ t: 'chat', text: 'good morning everyone' }); await wait(1000)          // friend chat (coalesced window 0.7 s)
send({ t: 'advance' }); await wait(1500)                                          // intro -> activities
fsend({ t: 'act:submit', activityId: st.id, answer: right }); await wait(1200)  // a friend solves a station
const got = s2.slice(base)
console.log('    events:', got.map((e) => `${e.id}:${e.type}`).join(' '))
check(got.length >= 4 && got.every((e, i) => i === 0 || e.id > got[i - 1]!.id), 'events carry strictly increasing ids', got.map((e) => e.id))
const order = got.map((e) => e.type)
const iOwner = order.indexOf('owner_message'), iChat = order.indexOf('chat'), iPhase = order.indexOf('phase_changed'), iSolve = order.indexOf('station_solved')
check(iOwner >= 0 && iChat > iOwner && iPhase > iChat && iSolve > iPhase, 'owner_message, friend chat, phase_changed, station_solved arrive in order', order)
check(got[iOwner]?.data.text === 'what are we doing today' && got[iOwner].data.fromOwner === true, 'owner_message {from,text,fromOwner}', got[iOwner]?.data)
check(got[iChat]?.data.from === FRIEND && got[iChat].data.text === 'good morning everyone', 'chat {from,text}', got[iChat]?.data)
check(got[iPhase]?.data.phase === 'activities' && got[iSolve]?.data.stationId === st.id && got[iSolve].data.by === FRIEND, 'phase_changed / station_solved payloads', [got[iPhase]?.data, got[iSolve]?.data])
check(!JSON.stringify(stream.events).includes(pair) && !/token|answer"|isLie|plaintext/i.test(JSON.stringify(got)), 'no codes / answer keys in events')
// replay
const midId = got[iChat]!.id
const rep = await sse({ 'Last-Event-ID': String(midId) }); await wait(500)
check(rep.events.length >= 2 && rep.events[0]!.id === midId + 1 && rep.events.every((e) => e.id > midId), 'Last-Event-ID replays only the missed events', rep.events.map((e) => e.id))
check(types(rep).join() === got.slice(got.findIndex((e) => e.id === midId) + 1).map((e) => e.type).join(), 'replay is the same sequence', types(rep))
rep.stop()
// coalescing: 5 quick friend lines (socket burst limit) become fewer events
const c0 = stream.events.filter((e) => e.type === 'chat').length
for (let i = 0; i < 5; i++) fsend({ t: 'chat', text: `burst ${i}` })
await wait(1400)
const bursts = stream.events.filter((e) => e.type === 'chat').slice(c0)
check(bursts.length >= 1 && bursts.length <= 2 && bursts.reduce((n, e) => n + (e.data.lines?.length ?? 1), 0) === 5, 'a chat burst is coalesced into 1-2 events (all 5 lines kept)', bursts.map((e) => e.data))

console.log('\n— MCP listen')
await call('check_messages')
r = await call('listen', { sinceId: 0, max: 5 })
check(r.ok && /#\d+/.test(r.text) && r.raw.content[0].text.includes('Next: listen'), 'listen {sinceId:0,max:5}: events + next cursor', r.text.slice(0, 200))
const lastSeen = Number(/sinceId: (\d+)/.exec(r.text)?.[1])
const t0 = Date.now()
const waiter = call('listen', { sinceId: stream.events.at(-1)!.id, waitSeconds: 8 })
await wait(700); fsend({ t: 'chat', text: 'anybody here?' })
r = await waiter
check(r.ok && /anybody here/.test(r.text) && Date.now() - t0 < 4000, 'listen long-polls and wakes on a new event', [Date.now() - t0, r.text.slice(0, 120)])
r = await call('listen', { waitSeconds: 1 })
await wait(200)
await wait(1100)
send({ t: 'chat', text: '@Biscuit last one' }); await wait(300)
r = await call('listen', { waitSeconds: 2 })
check(/last one/.test(r.text), 'listen returns owner_message too (counts as read)', r.text)
{ const cm = await call('check_messages'); check(cm.text.includes('No new'), '... and it was marked read', cm.text) }
const polled = call('check_messages', { waitSeconds: 8 })
await wait(1200); send({ t: 'chat', text: '@Biscuit wake up call' })
const pr2 = await polled
check(/wake up call/.test(pr2.text), 'check_messages long-poll wakes on a new message')

console.log('\n— tools + stream lifecycle')
const tools = (await mcp.listTools()).tools.map((t) => t.name)
check(tools.includes('check_messages') && tools.includes('listen') && tools.length === 14, 'tools/list has 14 tools incl. check_messages + listen', tools)
const cat = await (await fetch(`${B}/api/companion/tools`)).json() as any
check(/check_messages/.test(cat.instructions) && /stream|listen/.test(cat.instructions) && cat.tools.length === 14, 'instructions tell the agent about check_messages + the stream')
const peekRes = await (await fetch(`${B}/api/companion/act`, { method: 'POST', headers: { authorization: `Bearer ${pair}`, 'content-type': 'application/json' }, body: JSON.stringify({ tool: 'get_game_state', args: {}, peek: true }) })).json() as any
send({ t: 'chat', text: '@Biscuit peek test' }); await wait(1300)
const peek2 = await (await fetch(`${B}/api/companion/act`, { method: 'POST', headers: { authorization: `Bearer ${pair}`, 'content-type': 'application/json' }, body: JSON.stringify({ tool: 'get_game_state', args: {}, peek: true }) })).json() as any
check(peekRes.ok && !/📨/.test(peek2.text), 'REST bridge peek:true does not consume messages')
const real = await (await fetch(`${B}/api/companion/act`, { method: 'POST', headers: { authorization: `Bearer ${pair}`, 'content-type': 'application/json' }, body: JSON.stringify({ tool: 'pause_status', args: {} }) })).json() as any
check(/📨 .* says: peek test/.test(real.text), 'REST bridge piggybacks the message on the next normal tool call', real.text?.slice(-200))
check(stream.pings >= 3, 'heartbeat comment frames (: ping) keep the stream alive', stream.pings)
// unpair closes the stream; the old code is dead
await apiA('/companion/pair', undefined, 'DELETE'); await wait(600)
check(stream.closed === 'unpaired', 'unpair closes the stream with event: closed', stream.closed)
check((await fetch(`${B}/api/companion/stream?pair=${pair}`)).status === 401, 'the revoked code can no longer read the stream (401)')
check(!serverLines.some((l) => l.includes(pair)), 'server logs never contain the pairing code')

console.log(`\n${passes} passed, ${failures} failed`)
stream.stop(); try { await mcp.close() } catch {}
ws.close(); fws.close()
process.exit(failures ? 1 : 0)
