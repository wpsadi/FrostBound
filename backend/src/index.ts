import * as ChatTr from './game/chatTr'
import { Hono, type Context } from 'hono'
import { cors } from 'hono/cors'
import { isLang } from './i18n/lang'
import { logger } from 'hono/logger'
import type { ModelMessage } from 'ai'
import { env } from './env'
import { UsersRepo, initRepos, hookShutdownSignals, flushWrites } from './repo'
import { login, logout, auth, bearerOf, publicUser, requireAuth, userFromToken, type AuthEnv } from './auth'
import { getWay, allWayIds, loadWays } from './ways'
import { pickFreshWay, markSeen } from './game/talePicker'
import * as R from './game/rooms'
import { wasMember, roomsOf } from './game/history'
import * as ai from './ai'
import { websocket, attachServer, type WsData } from './ws'
import { voiceUpgradeData } from './voice'
import { transcribeRoute } from './transcribe'
import { startCustomWay, getJob, activeJobFor } from './game/custom'
import type { Pace } from './game/protocol'
import { registerStorybook } from './storybook'
import { startPrewarm, preloadShippedTr } from './i18n/ways'
import { registerMcp, registerCompanionAct } from './mcp'
import * as Companion from './game/companion'
import * as Collab from './game/collab'
import { z } from 'zod'

await loadWays() // static content from DATA_BASE_URL | S3_PUBLIC_URL (boot fails loudly if unavailable)
await preloadShippedTr()

const app = new Hono<AuthEnv>()
// Browser access: ONLY the origins listed in FRONTEND_ORIGIN (env allowlist). Auth is a Bearer token (no cookies), so no
// credentialed cross-site state exists; credentials stay allowed for explicit origins only. Non-browser clients send no Origin.
export const originAllowed = (o: string | null | undefined) => !!o && env.frontendOrigins.includes(o.replace(/\/+$/, ''))
app.use('*', cors({
  origin: (o) => (originAllowed(o) ? o : ''),
  credentials: true,
  allowHeaders: ['Content-Type', 'Authorization', 'Last-Event-ID', 'Mcp-Session-Id', 'Mcp-Protocol-Version', 'Accept'],
  allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  exposeHeaders: ['X-Reply-Id', 'Content-Type'],
  maxAge: 600,
}))
// the pairing code (?pair=…) is a secret: never let it reach the access log
if (process.env.LOG_HTTP) app.use('*', logger((str, ...rest) => console.log(str.replace(/([?&]pair=)[^\s&]+/gi, '$1***'), ...rest)))

app.get('/api/health', (c) => c.json({ ok: true, ways: allWayIds().length, ai: ai.aiEnabled() }))

// ---------- public invite card (shared links / link previews; no auth) ----------
// Deliberately minimal: the tale's title + tagline and the room's headcount. No way content, no member list, no state.
app.get('/api/rooms/:code/invite', async (c) => {
  const room = await R.readRoom(c.req.param('code'))
  if (!room) return c.json({ error: 'No room with that code' }, 404, { 'Cache-Control': 'public, max-age=30' })
  const ms = R.members(room)
  const host = ms.find((m) => m.id === room.hostId) ?? ms[0]
  c.header('Cache-Control', 'public, max-age=30')
  return c.json({
    code: room.code, title: room.way.title, tagline: room.way.tagline, theme: room.way.theme, host: host?.username ?? null,
    members: ms.length, status: room.state.status, seatsLeft: Math.max(0, R.MAX_MEMBERS - ms.length),
  })
})

// public storybook of a finished tale (no auth; see storybook.ts)
registerStorybook(app)

// AI companions (docs/COMPANION.md): remote MCP at /mcp + the WebMCP page's REST bridge, both authed by pairing code
registerMcp(app)
registerCompanionAct(app)

// ---------- auth (better-auth; see auth.ts) ----------
// The public contract the frontend uses (/login auto-registers) are thin routes over better-auth's server API,
// registered BEFORE better-auth's own handler so they win. `token` = the better-auth session token (Bearer).
app.post('/api/auth/login', async (c) => {
  const srv = c.env as { requestIP?: (r: Request) => { address: string } | null } | undefined
  const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || srv?.requestIP?.(c.req.raw)?.address || '127.0.0.1'
  // abuse limit: better-auth's database-backed rateLimit (table rate_limit), keyed by IP + path
  const limited = await auth.handler(new Request(new URL('/api/auth/rl/login', auth.options.baseURL).toString(), { method: 'POST', headers: { 'x-forwarded-for': ip } }))
  if (limited.status === 429) return c.json({ error: 'Too many attempts — have some cocoa and try again in a minute.' }, 429)
  const body = (await c.req.json().catch(() => ({}))) as Record<string, any>
  const r = await login(String(body.username ?? ''), String(body.password ?? ''), ip)
  if ('error' in r) return c.json({ error: r.error }, 400)
  c.header('cache-control', 'no-store')
  return c.json({ token: r.token, user: publicUser(r.user), created: r.created, roomCode: r.user.room_code, roomStatus: await roomStatusOf(r.user.room_code) })
})
/** Sign out: revokes the session row in Postgres (the token is dead for REST, WS and voice afterwards). */
app.post('/api/auth/logout', async (c) => {
  await logout(bearerOf(c))
  c.header('cache-control', 'no-store')
  return c.json({ ok: true })
})

/** 'finished' tells the client not to auto-enter the room: a finished tale is a chronicle, not a place to wait. */
async function roomStatusOf(code: string | null): Promise<'lobby' | 'playing' | 'finished' | null> {
  return code ? (await R.readRoom(code))?.state.status ?? null : null
}

app.get('/api/auth/me', requireAuth, async (c) => {
  const u = c.get('user')
  // pastRooms: this user's earlier tales (newest first) for chronicle links; finished ones only
  const pastRooms = (await Promise.all((await roomsOf(u.id)).filter((code) => code !== u.room_code).map((code) => R.readRoom(code))))
    .filter((r): r is R.Room => !!r && r.state.status === 'finished')
    .map((r) => ({ code: r.code, title: r.way.title, theme: r.way.theme, win: !!r.state.result?.win }))
  return c.json({ user: publicUser(u), roomCode: u.room_code, roomStatus: await roomStatusOf(u.room_code), pastRooms })
})
app.post('/api/auth/avatar', requireAuth, async (c) => {
  const u = c.get('user')
  const b = (await c.req.json().catch(() => ({}))) as Record<string, any>
  const hats = ['beanie', 'santa', 'antlers', 'top-hat', 'earmuffs', 'crown', 'none']
  const hex = (s: unknown, d: string) => (typeof s === 'string' && /^#[0-9a-fA-F]{6}$/.test(s) ? s : d)
  const cur = JSON.parse(u.avatar)
  const look = { body: hex(b.body, cur.body), accent: hex(b.accent, cur.accent), hat: hats.includes(b.hat) ? b.hat : cur.hat, scarf: typeof b.scarf === 'boolean' ? b.scarf : cur.scarf }
  await UsersRepo.setAvatar(u, JSON.stringify(look))
  return c.json({ avatar: look })
})

// better-auth's own endpoints, allow-listed: sign-up / sign-in are ONLY via /login (username rules + game row), and
// profile mutation (update-user, change-email, delete-user) is not exposed.
const AUTH_ALLOW = new Set(['GET /ok', 'GET /get-session', 'POST /sign-out', 'POST /change-password', 'GET /list-sessions', 'POST /revoke-session', 'POST /revoke-sessions', 'POST /revoke-other-sessions'])
app.on(['GET', 'POST'], '/api/auth/*', (c) => {
  const p = new URL(c.req.url).pathname.slice('/api/auth'.length)
  if (!AUTH_ALLOW.has(`${c.req.method} ${p}`)) return c.json({ error: 'Not found' }, 404)
  return auth.handler(c.req.raw)
})

const authed = new Hono<AuthEnv>()
authed.use('*', requireAuth)

/** PATCH /api/me {lang} — the player's UI language (en | hi | hinglish). */
authed.patch('/me', async (c) => {
  const u = c.get('user')
  const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
  if (b.lang !== undefined) {
    if (!isLang(b.lang)) return c.json({ error: 'lang must be en, hi or hinglish' }, 400)
    await UsersRepo.setLang(u, b.lang)
    R.langChanged(u.room_code) // the room re-sends this player's tale / pages in the new language
  }
  return c.json({ user: publicUser(u) })
})

// ---------- ways (compat: the storyline list for the lobby; random tales are the default now) ----------
authed.get('/ways', (c) => c.json(allWayIds().sort((a, b) => a - b).map((id) => getWay(id)!).map((w) => ({ id: w.id, title: w.title, theme: w.theme, tagline: w.tagline, setting: w.setting.name, palette: w.palette }))))
authed.get('/ways/:id', (c) => {
  const w = getWay(Number(c.req.param('id')))
  if (!w) return c.json({ error: 'Not found' }, 404)
  return c.json({
    id: w.id, title: w.title, theme: w.theme, tagline: w.tagline, setting: w.setting, hook: w.hook, palette: w.palette,
    meter: w.meter, roles: w.roles, days: w.days.map((d) => ({ day: d.day, title: d.title, locationName: d.locationName, zone: d.zone, kinds: d.activities.map((a) => a.kind) })),
    npcs: w.npcs.map((n) => ({ name: n.name, title: n.title, look: n.look })),
  })
})

// ---------- rooms ----------
authed.get('/rooms/open', async (c) => c.json(await R.roomSummaries()))

authed.post('/rooms', async (c) => {
  const u = c.get('user')
  // a finished tale doesn't hold you: start the next one (the old room stays as your chronicle)
  if (await R.holdsMember(u.room_code)) return c.json({ error: `You're already in room ${u.room_code}. One username, one group!`, code: u.room_code }, 409)
  const b = (await c.req.json().catch(() => ({}))) as Record<string, any>
  const pace: Pace = b.pace === 'daily' ? 'daily' : 'marathon'
  const trickster = b.trickster !== false
  let way
  if (b.wayId === 'ai') {
    const prompt = String(b.prompt ?? '').trim().slice(0, 400)
    if (prompt.length < 8) return c.json({ error: 'Tell the Story Spirits a little more (8+ characters).' }, 400)
    const theme = b.theme === 'dark' ? 'dark' : 'light'
    const existing = activeJobFor(u.id)
    if (existing) return c.json({ jobId: existing.id })
    const job = startCustomWay(u, prompt, theme, async (w, custom) => {
      const fresh = (await UsersRepo.byId(u.id))!
      if (await R.holdsMember(fresh.room_code)) return fresh.room_code!
      // custom=false: the Spirits fell back to a hand-made tale (stored by id, rerollable like any other)
      return (await R.createRoom(fresh, { way: w, customWay: custom, name: String(b.name ?? '').trim() || w.title, pace, trickster })).code
    })
    return c.json({ jobId: job.id })
  } else if (b.wayId === 'random' || b.wayId == null) {
    way = await pickFreshWay(u.id)
  } else {
    way = getWay(Number(b.wayId))
  }
  if (!way) return c.json({ error: 'Unknown storyline' }, 400)
  await markSeen(u.id, way.id)
  const room = await R.createRoom(u, { way, customWay: false, name: String(b.name ?? '').trim() || way.title, pace, trickster })
  // the lobby's "snow globe" reveal shows the chosen tale before entering the room
  return c.json({ code: room.code, wayId: way.id, title: way.title, tagline: way.tagline, theme: way.theme, setting: way.setting.name })
})

authed.get('/jobs/:id', (c) => {
  const j = getJob(c.req.param('id'))
  if (!j || j.userId !== c.get('user').id) return c.json({ error: 'Unknown job' }, 404)
  return c.json({ status: j.status, progress: j.progress.slice(-6), code: j.code, error: j.error, notice: j.notice, custom: j.custom, elapsed: Date.now() - j.startedAt })
})

authed.post('/rooms/:code/join', async (c) => {
  const r = await R.joinRoom(c.get('user'), c.req.param('code'))
  if ('error' in r) return c.json({ error: r.error }, r.status as 404 | 409)
  return c.json({ code: r.room.code })
})
authed.post('/rooms/leave', async (c) => { const e = await R.leaveRoom(c.get('user')); if (e) return c.json({ error: e }, 409); return c.json({ ok: true }) })

async function memberRoom(c: { get: (k: 'user') => import('./schema').UserRow; req: { param: (k: string) => string } }) {
  const u = c.get('user')
  const room = await R.readRoom(c.req.param('code'))
  if (!room) return null
  // past members can still read a finished tale after moving on to their next one
  if (u.room_code !== room.code && !(room.state.status === 'finished' && await wasMember(room.code, u.id))) return null
  return room
}
/** member check + run `fn` on the freshly loaded room, persisting what it changed (see game/rooms.ts withRoom) */
async function inRoom<T>(c: Parameters<typeof memberRoom>[0], fn: (room: R.Room) => T | Promise<T>): Promise<T | null> {
  const room = await memberRoom(c)
  return room ? R.withRoom(room.code, fn) : null
}

// "Another tale, same friends?" — from a finished room: start the group's next tale (or join the one a friend already started)
authed.post('/rooms/:code/again', async (c) => {
  const r = await inRoom(c, (room) => R.startAgain(room, c.get('user')))
  if (!r) return c.json({ error: 'Not a member of this room' }, 403)
  if ('error' in r) return c.json({ error: r.error }, r.status as 409 | 500)
  const w = r.room.way
  return c.json({ code: r.room.code, created: r.created, wayId: w.id, title: w.title, tagline: w.tagline, theme: w.theme, setting: w.setting.name })
})

authed.get('/rooms/:code', async (c) => {
  const room = await memberRoom(c)
  if (!room) return c.json({ error: 'Not a member of this room' }, 403)
  return c.json(R.snapshot(room, c.get('user'), true))
})
authed.get('/rooms/:code/chronicle', async (c) => {
  const room = await memberRoom(c)
  if (!room) return c.json({ error: 'Not a member of this room' }, 403)
  const s = room.state
  return c.json({
    title: room.way.title, theme: room.way.theme, palette: room.way.palette, hook: room.way.hook, setting: room.way.setting,
    entries: s.chronicle, result: s.result, meter: s.meter, meterName: room.way.meter.name, tokens: s.tokens, tokenName: room.way.tokenName,
    members: R.members(room).map((m) => ({ username: m.username, avatar: JSON.parse(m.avatar), role: room.way.roles.find((r) => r.id === s.roles[m.username])?.name ?? null })),
    rewards: s.status === 'finished' && s.result?.win ? room.way.rewards : [],
    days: room.way.days.map((d) => ({ day: d.day, title: d.title, revealed: d.day < s.day || (d.day === s.day && (s.phase === 'twist' || s.phase === 'finale')) || s.status === 'finished' ? d.clue : null })),
  })
})

authed.post('/rooms/:code/hint/:activityId', async (c) => {
  const r = await inRoom(c, (room) => R.hint(room, c.get('user'), c.req.param('activityId')))
  if (!r) return c.json({ error: 'Not a member of this room' }, 403)
  if (r.error) return c.json({ error: r.error }, 400)
  return c.json({ hint: r.hint })
})

// per-user burst limit on NPC chat (on top of the daily question allowance): one reply at a time, ≤ 6 a minute
const npcBurst = new Map<string, { hits: number[]; busy: number }>()
function npcBurstGate(userId: string): string | null {
  const now = Date.now()
  const b = npcBurst.get(userId) ?? { hits: [], busy: 0 }
  b.hits = b.hits.filter((t) => now - t < 60_000)
  if (b.busy && now - b.busy < 30_000) return 'is still answering your last question'
  if (b.hits.length >= 6) return 'holds up a mitten — "One question at a time, please! Catch your breath."'
  b.hits.push(now); b.busy = now; npcBurst.set(userId, b)
  if (npcBurst.size > 5000) npcBurst.clear()
  return null
}
const npcBurstDone = (userId: string) => { const b = npcBurst.get(userId); if (b) b.busy = 0 }

authed.post('/rooms/:code/npc/:npcId/chat', async (c) => {
  const room = await memberRoom(c)
  if (!room) return c.json({ error: 'Not a member of this room' }, 403)
  const u = c.get('user')
  const npc = room.way.npcs.find((n) => n.id === c.req.param('npcId'))
  if (!npc) return c.json({ error: 'Nobody by that name here' }, 404)
  const raw: unknown = await c.req.json().catch(() => ({}))
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>
  const message = String(b.message ?? '').trim().slice(0, 400)
  if (!message) return c.json({ error: 'Say something!' }, 400)
  // parse history before spending the burst slot / question allowance: a malformed entry must never throw past them
  const history: ModelMessage[] = (Array.isArray(b.history) ? (b.history as unknown[]) : [])
    .slice(-8)
    .filter((m): m is { role: 'user' | 'assistant'; content: string } =>
      !!m && typeof m === 'object' && ((m as { role?: unknown }).role === 'user' || (m as { role?: unknown }).role === 'assistant') && typeof (m as { content?: unknown }).content === 'string')
    .map((m) => ({ role: m.role, content: m.content.slice(0, 600) }))
  const uid = String(u.id)
  const gate = await R.withRoom(room.code, (r) => {
    const allow = R.npcAllowance(r, u)
    if (!allow.ok) return { status: 429 as const, error: `${npc.name} yawns: "Come back tomorrow, I've talked myself hoarse!" (daily question limit reached)` }
    const burst = npcBurstGate(uid)
    if (burst) return { status: 429 as const, error: `${npc.name} ${burst}` }
    R.countNpcQuestion(r, u)
    R.bumpStat(r, u.username, 'npcChats')
    R.roomLog(r, 'ai', `${u.username} chatted with ${npc.name}.`, u.username)
    return { allow }
  })
  if (!gate) return c.json({ error: 'Not a member of this room' }, 403)
  if ('error' in gate) return c.json({ error: gate.error }, gate.status)
  const allow = gate.allow
  try {
    // works with AI off too: npcChat then answers with an in-character canned line from the way file
    const solved = Object.entries(room.state.activities ?? {}).filter(([, st]) => st?.status === 'done').map(([id]) => id)
    const result = ai.npcChat({ ...R.storyCtxFor(room, R.langOf(u)), solved }, npc, u.username, message, history) // replies in the asker's language
    void result.text.finally(() => npcBurstDone(uid))
    // friends near the villager overhear the first line; the asker may pin the reply (WS npc:pin with this id)
    const replyId = Collab.newReplyId()
    void result.text.then((t) => Collab.npcReplied(room.code, u.username, npc, replyId, t, room.state.day), () => {})
    // X-Perk: the role that granted this (extra) question, URI-encoded (headers must stay ASCII)
    return result.toTextStreamResponse({ headers: { 'X-Questions-Left': String(allow.left - 1), 'X-Reply-Id': replyId, ...(allow.perk ? { 'X-Perk': encodeURIComponent(allow.perk) } : {}), 'Cache-Control': 'no-cache' } })
  } catch (e) {
    npcBurstDone(uid)
    console.error('[npc]', e)
    return c.text(`${npc.name} is lost in thought… try again in a moment.`)
  }
})

// ---------- AI companion pairing (the player's own session) ----------
/** Where MCP clients reach this backend: PUBLIC_URL, else (dev) the origin the request came in on. */
function backendOrigin(c: { req: { header: (k: string) => string | undefined; url: string } }) {
  if (env.publicUrl) return env.publicUrl
  const host = c.req.header('x-forwarded-host') ?? c.req.header('host')
  if (host && /^[a-z0-9.:-]+$/i.test(host)) return `${c.req.header('x-forwarded-proto') === 'https' ? 'https' : 'http'}://${host}`
  return new URL(c.req.url).origin
}
const PairBody = z.object({ kind: z.enum(['claude', 'chatgpt']), name: z.string().max(60).optional() })
const SettingsBody = z.object({ paused: z.boolean().optional(), canVote: z.boolean().optional(), talk: z.boolean().optional(), listenFriends: z.boolean().optional() })
authed.post('/companion/pair', async (c) => {
  const b = PairBody.safeParse(await c.req.json().catch(() => null))
  if (!b.success) return c.json({ error: 'Choose your companion: kind must be "claude" or "chatgpt".' }, 400)
  const r = await Companion.pair(c.get('user'), b.data.kind, b.data.name, { api: backendOrigin(c), web: env.frontendOrigins[0]! })
  if ('error' in r) return c.json({ error: r.error }, r.status)
  return c.json(r, 200, { 'Cache-Control': 'no-store' })
})
authed.delete('/companion/pair', async (c) => { await Companion.unpair(c.get('user')); return c.json({ ok: true }) })
authed.get('/companion', async (c) => c.json(await Companion.info(c.get('user')), 200, { 'Cache-Control': 'no-store' }))
authed.post('/companion/settings', async (c) => {
  const b = SettingsBody.safeParse(await c.req.json().catch(() => null))
  if (!b.success) return c.json({ error: 'Expected {paused?, canVote?, talk?, listenFriends?: boolean}' }, 400)
  const err = await Companion.settings(c.get('user'), b.data)
  if (err) return c.json({ error: err }, 404)
  return c.json(await Companion.info(c.get('user')))
})

authed.post('/voice/transcribe', transcribeRoute) // speech-to-text for the call + "talk to your pet" (docs/VOICE.md)

authed.post('/translate', async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
  if (!isLang(b.to)) return c.json({ error: 'bad lang' }, 400)
  const r = await ChatTr.translateOnce(c.get('user').username, String(b.text ?? ''), b.to, isLang(b.from) ? b.from : undefined)
  return 'error' in r ? c.json({ error: r.error }, r.status as 400) : c.json(r)
})
app.route('/api', authed)
app.notFound((c) => c.json({ error: 'Not found' }, 404))
app.onError((e, c) => { console.error('[http]', e); return c.json({ error: 'Something went wrong in the snow' }, 500) })

process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e))
process.on('uncaughtException', (e) => console.error('[uncaughtException]', e))

// Postgres: migrate, then warm the in-memory read caches (users, rooms, chat, …) BEFORE the first request is served
await initRepos()
hookShutdownSignals() // SIGTERM/SIGINT: persist every dirty room, drain the write queue, close the pool

const server = Bun.serve<WsData>({
  port: env.port,
  idleTimeout: 120,
  async fetch(req, srv) {
    const url = new URL(req.url)
    if ((url.pathname === '/ws' || url.pathname === '/voice') && req.headers.get('origin') && !originAllowed(req.headers.get('origin'))) {
      return new Response('Origin not allowed', { status: 403 }) // browsers always send Origin on a WebSocket upgrade
    }
    if (url.pathname === '/ws') {
      const user = await userFromToken(url.searchParams.get('token'))
      const code = (url.searchParams.get('room') ?? '').toUpperCase()
      if (!user || !code || user.room_code !== code) return new Response('Unauthorized', { status: 401 })
      if (srv.upgrade(req, { data: { userId: user.id, username: user.username, code } })) return
      return new Response('Upgrade failed', { status: 400 })
    }
    if (url.pathname === '/voice') {
      // realtime voice relay (docs/VOICE.md): same token auth as /ws; membership is enforced in voice.ts (4003)
      const user = await userFromToken(url.searchParams.get('token'))
      const code = (url.searchParams.get('room') ?? '').toUpperCase().slice(0, 12)
      if (!user || !code) return new Response('Unauthorized', { status: 401 })
      if (srv.upgrade(req, { data: voiceUpgradeData(user, code, url.searchParams.get('listen') === '1') })) return
      return new Response('Upgrade failed', { status: 400 })
    }
    return app.fetch(req, srv)
  },
  websocket,
})
attachServer(server)
// low-priority Hinglish pre-translation of the tales recent rooms play (TR_PREWARM=0 disables; skipped in tests via FB_TEST_JUDGE)
if (!process.env.FB_TEST_JUDGE) startPrewarm()
console.log(`❄️  Frostbound backend on http://localhost:${server.port} (AI ${ai.aiEnabled() ? 'on' : 'OFF'})`)
