import type { Server, ServerWebSocket } from 'bun'
import type { UserRow } from './schema'
import { UsersRepo, ChatRepo } from './repo'
import type { ClientMsg, PlayerPos, RoomSnapshot, ServerMsg, Vec3 } from './game/protocol'
import * as R from './game/rooms'
import * as ai from './ai'
import * as Companion from './game/companion'
import * as Collab from './game/collab'
import * as Frolic from './game/frolic'
import * as ChatTr from './game/chatTr'
import { voiceOpen, voiceMessage, voiceClose, voicePetsChanged, type VoiceData } from './voice'
import { onWayReady } from './i18n/ways'

export type WsData = { userId: number; username: string; code: string; voice?: VoiceData } // voice set → a /voice socket (voice.ts)
type WS = ServerWebSocket<WsData>

// keep in sync with frontend/components/game/keepsakes/moments.ts (the 'Kind Word' keepsake); chat itself lives in the chat table, not room.log
const KIND_RE = /\b(thank(s|you| you)?|thx|well done|nice one|great (job|work)|good (job|work)|love (it|you|this)|you rock|awesome|amazing|cheers|proud of|no worries|take your time|sorry|together|dhanyavaad|shukriya|shabash|badhiya)\b|धन्यवाद|शुक्रिया|शाबाश|<3|[❤💖💛🙏🎉👏🤗]/i
const sockets = new Map<string, Map<string, WS>>() // code -> username -> socket
const positions = new Map<string, Map<string, PlayerPos>>()
let server: Server<WsData> | null = null

export function attachServer(s: Server<WsData>) { server = s }

/** one room-wide broadcast; companions' event feeds listen in (game/companion.ts observe) */
function pubRoom(code: string, msg: ServerMsg) {
  server?.publish(`room:${code}`, JSON.stringify(msg))
  Companion.observe(code, msg)
}

function send(ws: WS, msg: ServerMsg) { try { ws.send(JSON.stringify(msg)) } catch { /* closed */ } }

R.setBus({
  broadcast(code, msg) { pubRoom(code, msg) },
  sendTo(code, username, msg) { const ws = sockets.get(code)?.get(username); if (ws) send(ws, msg) },
  refresh(code, withWay) { scheduleRefresh(code, !!withWay) },
  online(code) { return new Set(sockets.get(code)?.keys() ?? []) },
})
// live chat translation (game/chatTr.ts): sends chat:tr to the sockets of players reading another language
ChatTr.attach({
  sendTo(code, username, msg) { const ws = sockets.get(code)?.get(username); if (ws) send(ws, msg) },
  online(code) { return new Set(sockets.get(code)?.keys() ?? []) },
})
// overheard villager lines, clue-board pins, calls for help (game/collab.ts)
Collab.attachCollab({
  broadcast(code, msg) { pubRoom(code, msg) },
  refresh(code) { R.afterCommit(code, () => scheduleRefresh(code, false)) },
})
// Snowball Frolic rounds (game/frolic.ts)
Frolic.attachFrolic({
  broadcast(code, msg) { pubRoom(code, msg) },
  refresh(code) { R.afterCommit(code, () => scheduleRefresh(code, false)) },
  online(code) { return new Set(sockets.get(code)?.keys() ?? []) },
})
// AI companions follow their owner's last reported position (see game/companion.ts)
Companion.attach({
  broadcast(code, msg) { pubRoom(code, msg) },
  sendTo(code, username, msg) { const ws = sockets.get(code)?.get(username); if (ws) send(ws, msg) },
  refresh(code) { R.afterCommit(code, () => { scheduleRefresh(code, false); void voicePetsChanged(code) }) }, // a pet (un)paired: the call roster follows
  online(code) { return new Set(sockets.get(code)?.keys() ?? []) },
  ownerPos(code, username) { const p = sockets.get(code)?.has(username) ? positions.get(code)?.get(username) : null; return p ? { p: p.p, r: p.r } : null },
  liveCodes() { return [...sockets.keys()] },
})

// ---------------- per-socket state refresh (coalesced + diffed) ----------------
// Game code calls bus.refresh() after every mutation, often several times in one handler. Refreshes are
// coalesced to one per room per tick, and each socket only receives the top-level snapshot keys whose
// JSON changed since the last snapshot/patch it got ('patch' is a shallow merge, so this is wire-compatible).
const lastSent = new WeakMap<WS, Map<string, string>>()
const refreshQ = new Map<string, boolean>() // code -> withWay
function scheduleRefresh(code: string, withWay: boolean) {
  const had = refreshQ.has(code)
  refreshQ.set(code, withWay || (refreshQ.get(code) ?? false))
  if (!had) queueMicrotask(() => { const w = refreshQ.get(code) ?? false; refreshQ.delete(code); void refreshNow(code, w).catch((e) => console.error('[refresh]', (e as Error).message)) })
}
function remember(ws: WS, snap: Record<string, unknown>) {
  const m = new Map<string, string>()
  for (const [k, v] of Object.entries(snap)) if (k !== 'way') m.set(k, JSON.stringify(v ?? null))
  lastSent.set(ws, m)
}
const sentLang = new WeakMap<WS, string>() // language of the tale this socket last got in a snapshot
function sendSnapshot(ws: WS, room: R.Room, user: UserRow, rows?: UserRow[], online?: Set<string>) {
  const snap = R.snapshot(room, user, true, rows, online)
  remember(ws, snap as unknown as Record<string, unknown>)
  sentLang.set(ws, R.langOf(user))
  send(ws, { t: 'snapshot', room: snap })
}
async function refreshNow(code: string, withWay: boolean) {
  const conns0 = sockets.get(code); if (!conns0?.size) return
  let room = await R.readRoom(code); if (!room) return // always a fresh read from the database
  // a buddy that must step aside / come back is a state change: persist it (snapshots alone never write)
  if (R.buddyDirty(room)) { await R.withRoom(code, (r) => R.buddySync(r)); room = await R.readRoom(code); if (!room) return }
  const conns = sockets.get(code); if (!conns?.size) return
  const rows = R.members(room)
  const byName = new Map(rows.map((r) => [r.username, r]))
  const online = new Set(conns.keys())
  for (const [username, ws] of conns) {
    const user = byName.get(username)
    if (!user) { send(ws, { t: 'error', message: 'You are no longer in this room' }); ws.close(4001, 'left'); continue }
    // a full snapshot also when the player switched language (PATCH /api/me): the tale itself changes
    if (withWay || sentLang.get(ws) !== R.langOf(user)) { sendSnapshot(ws, room, user, rows, online); continue }
    const snap = R.snapshot(room, user, false, rows, online) as unknown as Record<string, unknown>
    const prev = lastSent.get(ws) ?? new Map<string, string>()
    const diff: Record<string, unknown> = {}
    let n = 0
    for (const [k, v] of Object.entries(snap)) {
      if (k === 'way' || k === 'wayLang') continue // these two travel together: snapshot or way:tr
      const j = JSON.stringify(v ?? null)
      if (prev.get(k) === j) continue
      prev.set(k, j); diff[k] = v; n++
    }
    lastSent.set(ws, prev)
    if (n) send(ws, { t: 'patch', room: diff as Partial<RoomSnapshot> })
  }
}

// A tale finished translating (i18n/ways.ts): hand it to every socket reading that language in a room playing it,
// then refresh so clues / outcomes / pages switch language too. Gameplay never waited for this.
onWayReady((way, lang, view) => {
  for (const [code, conns] of sockets) void (async () => {
    const room = await R.readRoom(code)
    if (!room || (room.way !== way && (room.customWay || room.wayId !== way.id))) return
    const rows = R.members(room)
    let sent = 0
    for (const r of rows) {
      const ws = conns.get(r.username)
      if (!ws || R.langOf(r) !== lang) continue
      send(ws, { t: 'way:tr', lang, way: view.pub }); sentLang.set(ws, lang); sent++
    }
    if (sent) scheduleRefresh(code, false)
  })().catch(() => {})
})

const isVec3 = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 500)

export const websocket = {
  idleTimeout: 120,
  maxPayloadLength: 512 * 1024,
  async open(ws: WS) {
    if (ws.data.voice) return voiceOpen(ws)
    try { await openSocket(ws) } catch (e) { console.error('[ws open]', e); try { ws.close(1011, 'error') } catch { /* closed */ } }
  },
  async message(ws: WS, raw: string | Buffer) {
    if (ws.data.voice) return voiceMessage(ws, raw)
    let msg: ClientMsg
    try { msg = JSON.parse(String(raw)) } catch { return }
    if (!msg || typeof msg !== 'object' || typeof (msg as { t?: unknown }).t !== 'string') return
    try { await handleMsg(ws, msg) } catch (e) { console.error('[ws]', e) }
  },
  close(ws: WS) {
    if (ws.data.voice) return voiceClose(ws)
    R.touchOnline(ws.data.code)
    closeSocket(ws)
  },
}

async function openSocket(ws: WS) {
    const { code, username, userId } = ws.data
    const [user, room] = await Promise.all([UsersRepo.byId(userId), R.readRoom(code)])
    if (!user || !room || user.room_code !== code) { send(ws, { t: 'error', message: 'Join the room first' }); ws.close(4003, 'not a member'); return }
    let conns = sockets.get(code); if (!conns) sockets.set(code, (conns = new Map()))
    const prev = conns.get(username)
    if (prev && prev !== ws) { send(prev, { t: 'error', message: 'Opened in another tab' }); prev.close(4000, 'replaced') }
    conns.set(username, ws)
    R.touchOnline(code)
    // a fresh socket starts outside every station (the replaced tab never sent act:leave)
    R.clearPresence(code, username)
    ws.subscribe(`room:${code}`)
    // an overdue daily-pace dawn opens now; a friend who joined mid-tale gets the village's welcome
    await R.withRoom(code, (r) => { R.arrive(r, username); R.buddySync(r) }) // may open an overdue dawn / welcome a mid-tale joiner

    let pos = positions.get(code); if (!pos) positions.set(code, (pos = new Map()))
    const avatar = JSON.parse(user.avatar)
    const spawnAngle = Math.random() * Math.PI * 2
    const me: PlayerPos = pos.get(username) ?? { u: username, avatar, p: [Math.cos(spawnAngle) * 6, 0, Math.sin(spawnAngle) * 6 + 8], r: 0, anim: 'idle', roleId: room.state.roles[username] ?? null }
    me.avatar = avatar; me.roleId = room.state.roles[username] ?? null
    pos.set(username, me)

    sendSnapshot(ws, room, user)
    send(ws, { t: 'presence', players: [...pos.values()].filter((p) => conns!.has(p.u)) })
    const fr = Frolic.current(code); if (fr) { Frolic.join(code, username); send(ws, { t: 'frolic:state', f: Frolic.current(code) }) }
    for (const c of (voiceNotes.get(code) ?? []).slice(-6)) send(ws, c)
    for (const m of await ChatRepo.recent(code)) send(ws, { t: 'chat', u: m.username, text: m.text, at: m.at, id: String(m.id), ...ChatTr.replayTr(m.text) })
    // who is inside which station + shared puzzle state for today's stations
    for (const p of R.presenceAll(code)) send(ws, { t: 'act:presence', activityId: p.activityId, users: p.users })
    for (const [activityId, state] of Object.entries(room.state.shared)) if (R.isTodayActivity(room, activityId)) send(ws, { t: 'act:shared', activityId, state, by: '' })
    ws.publish(`room:${code}`, JSON.stringify({ t: 'joined', player: me } satisfies ServerMsg))
    Companion.observe(code, { t: 'joined', player: me })
    serverRefreshSoon(code)
    void R.onlineChanged(code)
}

/** voice notes live here only (per room, newest 20) and go away with the room's last connection */
const voiceNotes = new Map<string, Extract<ServerMsg, { t: 'vnote' }>[]>()

// simple per-socket token buckets
const buckets = new WeakMap<WS, Record<string, { n: number; t: number }>>()
function allow(ws: WS, key: string, perSec: number, burst: number) {
  let b = buckets.get(ws); if (!b) buckets.set(ws, (b = {}))
  const now = Date.now()
  const cur = b[key] ?? { n: burst, t: now }
  cur.n = Math.min(burst, cur.n + ((now - cur.t) / 1000) * perSec); cur.t = now
  b[key] = cur
  if (cur.n < 1) return false
  cur.n -= 1
  return true
}

// [tokens per second, burst] per message type; anything unlisted shares DEFAULT_LIMIT, and every socket is
// capped at 60 msg/s overall (10 Hz movement + a busy shared puzzle stays far below that).
const LIMITS: Record<string, [number, number]> = {
  move: [20, 40], chat: [1, 5], emote: [2, 5], snowball: [3, 6], hit: [3, 6], 'act:shared': [15, 40], 'act:submit': [1, 6],
  'act:enter': [3, 10], 'act:leave': [3, 10], ability: [1, 3], prank: [1, 3], vote: [2, 6], 'vote:reason': [0.5, 3], advance: [1, 3], ready: [2, 4],
  reroll: [0.5, 2], start: [1, 3], 'trickster-guess': [1, 4], ping: [1, 4], 'decor:place': [0.5, 3],
  note: [0.2, 2], bell: [1, 4], 'companion:control': [2, 5],
  'npc:pin': [0.2, 3], 'frolic:start': [0.2, 2], help: [0.1, 2], vnote: [0.15, 2],
}
const DEFAULT_LIMIT: [number, number] = [2, 5]

async function handleMsg(ws: WS, msg: ClientMsg) {
    const { code, username, userId } = ws.data
    const fail = (e: string | null) => { if (e) send(ws, { t: 'error', message: e }) }
    const lim = LIMITS[msg.t] ?? DEFAULT_LIMIT
    if (!allow(ws, '*', 60, 120) || !allow(ws, msg.t in LIMITS ? msg.t : '?', lim[0], lim[1])) { if (msg.t === 'act:submit' || msg.t === 'chat' || msg.t === 'decor:place' || msg.t === 'note' || msg.t === 'bell' || msg.t === 'npc:pin' || msg.t === 'help' || msg.t === 'frolic:start') fail('Easy there — the snow needs a moment to settle!'); return }
    const pub = (m: ServerMsg) => ws.publish(`room:${code}`, JSON.stringify(m))
    // socket-only messages: no room state, no database
    if (msg.t === 'ping') { send(ws, { t: 'pong' }); return }
    if (msg.t === 'move') {
      if (!isVec3(msg.p)) return
      const me = positions.get(code)?.get(username)
      const r = Number.isFinite(Number(msg.r)) ? Number(msg.r) : 0, anim = String(msg.anim).slice(0, 10)
      if (me) { me.p = msg.p; me.r = r; me.anim = anim }
      pub({ t: 'moved', u: username, p: msg.p, r, anim })
      return
    }
    const user = await UsersRepo.byId(userId)
    if (!user || user.room_code !== code) return
    if (msg.t === 'vnote') { handleVnote(ws, msg, fail); return }
    // every other message loads the room fresh from the database, mutates it, and persists before returning
    await R.withRoom(code, async (room) => { await dispatch(ws, msg, room, user, fail, pub) })
}

type Fail = (e: string | null) => void
function handleVnote(ws: WS, msg: Extract<ClientMsg, { t: 'vnote' }>, fail: Fail) {
    const { code, username } = ws.data
    // voice note: relayed to the room, kept in memory only (last 20 clips per room), nothing in the DB
        const data = typeof msg.data === 'string' ? msg.data : ''
        const mime = /^audio\/(webm|ogg|mp4|mpeg|wav|x-ulaw16k)(;.*)?$/.test(String(msg.mime)) ? String(msg.mime).slice(0, 48) : ''
        const ms = Math.max(0, Math.min(30500, Math.round(Number(msg.ms) || 0)))
        if (!data || !mime || ms < 300 || data.length > 330_000 || !/^[A-Za-z0-9+/=]+$/.test(data)) { fail('That voice note could not be sent'); return }
        const wave = Array.isArray(msg.wave) ? msg.wave.slice(0, 48).map((n) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)))) : undefined
        const clip = { t: 'vnote', id: `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, u: username, at: Date.now(), ms, mime, data, wave } as const
        let list = voiceNotes.get(code); if (!list) voiceNotes.set(code, (list = []))
        list.push(clip); while (list.length > 20) list.shift()
        server?.publish(`room:${code}`, JSON.stringify(clip satisfies ServerMsg))
}

async function dispatch(ws: WS, msg: ClientMsg, room: R.Room, user: UserRow, fail: Fail, pub: (m: ServerMsg) => void) {
    const { code, username } = ws.data
    switch (msg.t) {
      case 'chat': {
        const text = Companion.scrubChat(String(msg.text ?? '')).slice(0, 280) // pairing codes are never echoed
        if (!text) return
        const id = R.chatLog(room, username, text)
        R.bumpStat(room, username, 'chats')
        if (KIND_RE.test(text)) R.bumpStat(room, username, 'kindWords')
        ai.noteChat(room.state.aiMemory ??= ai.emptyMemory(), username, text, room.state.day)
        // the original goes out at once; translations for friends reading another language follow as chat:tr
        // addressed to the player's AI pet ("@Biscuit …", or talk mode)? queued in its inbox + instant commands (game/companion.ts routeChat)
        const toPet = Companion.routeChat(room, user, text, id)
        pubRoom(code, { t: 'chat', u: username, text, at: Date.now(), id, src: ChatTr.sourceOf(text), ...(toPet ? { toPet } : {}) })
        ChatTr.translateChat(code, { id, u: username, text })
        break
      }
      case 'emote': R.bumpStat(room, username, 'emotes'); pub({ t: 'emote', u: username, emoji: String(msg.emoji).slice(0, 8) }); break
      case 'snowball': if (isVec3(msg.from) && isVec3(msg.dir)) { R.bumpStat(room, username, 'snowballs'); pub({ t: 'snowball', u: username, from: msg.from, dir: msg.dir }) } break
      case 'hit': {
        // only friends who are actually here can be hit (no more broadcasting arbitrary names)
        const target = String(msg.target).slice(0, 40)
        // giant frolic: a ball that really reached the giant's hit-circle (client-side test; the server rate-limits and counts)
        if (target === '@giant') { Frolic.onGiantHit(code, username); return }
        if (target === username || !sockets.get(code)?.has(target)) return
        ai.noteHit(room.state.aiMemory ??= ai.emptyMemory(), username, target); R.bumpStat(room, username, 'hits'); Frolic.onHit(code, username, target)
        server?.publish(`room:${code}`, JSON.stringify({ t: 'hit', u: username, target } satisfies ServerMsg)); break
      }
      case 'start': fail(R.startGame(room, user)); break
      case 'ready': fail(R.setReady(room, user, !!(msg as { ready?: boolean }).ready)); break
      case 'reroll': fail(await R.rerollWay(room, user)); break
      case 'advance': fail(await R.advance(room, user, (msg as { from?: string }).from, (msg as { day?: number }).day)); break
      case 'act:enter': if (!R.isTodayActivity(room, String(msg.activityId))) return; R.markOpened(room, String(msg.activityId), username); R.setPresence(code, String(msg.activityId), username, true); send(ws, { t: 'act:shared', activityId: String(msg.activityId), state: R.sharedState(room, String(msg.activityId)), by: '' }); break
      case 'act:leave': if (R.presenceOf(code, String(msg.activityId)).includes(username)) R.setPresence(code, String(msg.activityId), username, false); break
      case 'act:shared': if (msg.patch && typeof msg.patch === 'object') R.patchShared(room, user, String(msg.activityId), msg.patch); break
      case 'act:submit': fail(await R.submitActivity(room, user, String(msg.activityId), { answer: msg.answer, success: msg.success, score: msg.score })); break
      case 'vote': fail(R.vote(room, user, String(msg.optionId))); break
      case 'vote:reason': fail(R.voteReason(room, user, String((msg as { text?: unknown }).text ?? ''))); break
      case 'trickster-guess': fail(R.tricksterGuess(room, user, String(msg.username))); break
      case 'ability': {
        const r = R.useAbility(room, user, { activityId: msg.activityId, note: msg.note })
        if (r.error) fail(r.error)
        if (r.hint) r.hint.then((h) => send(ws, { t: 'toast', tone: 'magic', text: `🔍 ${h}` }))
        break
      }
      case 'prank': fail(R.prank(room, user, String(msg.prank ?? ''))); break
      case 'decor:place': fail(R.placeDecor(room, user, msg, positions.get(code)?.get(username)?.p ?? null)); break
      case 'note': fail(R.addNote(room, user, String(msg.text ?? ''))); break
      case 'bell': fail(await R.ringBell(room, user)); break
      case 'companion:control': fail(await Companion.control(room, user, msg.action, msg.value)); break
      case 'npc:pin': fail(Collab.pinReply(room, user, String(msg.replyId ?? ''))); break
      case 'frolic:start': fail(Frolic.start(room, username, (msg as { mode?: unknown }).mode)); break
      case 'help': fail(Collab.callHelp(room, user, String(msg.activityId ?? ''))); break
    }
}

function closeSocket(ws: WS) {
    const { code, username } = ws.data
    const conns = sockets.get(code)
    if (conns?.get(username) === ws) {
      conns.delete(username)
      R.clearPresence(code, username)
      pubRoom(code, { t: 'left', u: username })
      serverRefreshSoon(code)
      if (conns.size === 0) { voiceNotes.delete(code); sockets.delete(code); positions.delete(code); Frolic.dropRoom(code); R.clearRoomPresence(code) }
      void R.onlineChanged(code)
    }
}

const pending = new Set<string>()
function serverRefreshSoon(code: string) {
  if (pending.has(code)) return
  pending.add(code)
  setTimeout(() => { pending.delete(code); scheduleRefresh(code, false) }, 150)
}
