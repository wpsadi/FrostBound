/**
 * Collaboration beats that make private work visible to the group (wave-7 review #7 and #11):
 *  - villager replies: friends nearby "overhear" a one-line bubble over the villager (`npc:say`), and the
 *    asker can pin the reply to the shared clue board (`npc:pin` → a clue credited to them, `npc:pinned`);
 *  - "🔔 Call for help" from inside a station (`help` → `help` broadcast: toast, beacon, minimap ping).
 * The pinned text is always the server's own (redacted) copy of the reply, never client-supplied text.
 */
import type { UserRow } from '../schema'
import type { ServerMsg } from './protocol'
import * as R from './rooms'

type Bus = { broadcast(code: string, msg: ServerMsg): void; refresh(code: string): void }
let bus: Bus = { broadcast() {}, refresh() {} }
export const attachCollab = (b: Bus) => { bus = b }

// ---------------- villager replies ----------------
type Reply = { u: string; npcId: string; npcName: string; text: string; day: number; at: number; pinned: boolean }
const replies = new Map<string, Map<string, Reply>>() // code -> replyId -> reply
const REPLIES_PER_ROOM = 60
const REPLY_TTL_MS = 3 * 3600_000
let seq = 0

export const PIN_MARK = '🗣️'
export const PIN_MAX = 220
export const PINS_PER_PLAYER_DAY = 4
export const PINS_PER_ROOM = 40
export const OVERHEAR_MAX = 90

/** Opaque id the NPC chat endpoint hands out in `X-Reply-Id` before the reply has streamed. */
export function newReplyId(): string {
  return `${Date.now().toString(36)}${(seq++ % 1296).toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

/** Spoken words only (no *stage directions*), whitespace collapsed. */
const spoken = (text: string) => text.replace(/\*[^*]*\*?/g, ' ').replace(/\s+/g, ' ').trim()
function clip(s: string, max: number) {
  if (s.length <= max) return s
  const cut = s.slice(0, max - 1)
  const sp = cut.lastIndexOf(' ')
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:—-]+$/u, '')}…`
}
/** The first sentence of a reply, at most `max` chars — what a friend walking past would catch. */
export function firstLine(text: string, max = OVERHEAR_MAX): string {
  const s = spoken(text)
  const m = /^.+?[.!?…](?=\s|$)/u.exec(s)
  return clip((m?.[0] ?? s).trim(), max)
}

/** A villager finished answering `username`: remember it (for pinning) and let nearby friends overhear. */
export function npcReplied(room: R.Room, username: string, npc: { id: string; name: string }, replyId: string, text: string) {
  const line = firstLine(text)
  if (!line) return
  let m = replies.get(room.code)
  if (!m) replies.set(room.code, (m = new Map()))
  m.set(replyId, { u: username, npcId: npc.id, npcName: npc.name, text: spoken(text), day: room.state.day, at: Date.now(), pinned: false })
  while (m.size > REPLIES_PER_ROOM) m.delete(m.keys().next().value!)
  bus.broadcast(room.code, { t: 'npc:say', npcId: npc.id, u: username, text: line })
}

/** Pin a villager's reply (one the player received themselves) to the group's clue board. */
export function pinReply(room: R.Room, user: UserRow, replyId: string): string | null {
  const s = room.state
  if (s.status !== 'playing') return 'The clue board is closed.'
  const r = replies.get(room.code)?.get(String(replyId).slice(0, 40))
  if (!r || r.u !== user.username || Date.now() - r.at > REPLY_TTL_MS) return 'That letter has blown away.'
  if (r.pinned) return null // double tap / resend
  const pins = s.clues.filter((c) => c.text.startsWith(PIN_MARK))
  if (pins.filter((c) => c.by === user.username && c.day === s.day).length >= PINS_PER_PLAYER_DAY) return `You've pinned ${PINS_PER_PLAYER_DAY} letters today.`
  if (pins.length >= PINS_PER_ROOM) return 'The clue board is full.'
  r.pinned = true
  s.clues.push({ day: s.day, text: `${PIN_MARK} ${r.npcName}: “${clip(r.text, PIN_MAX)}”`, by: user.username })
  R.roomLog(room, 'system', `${user.username} pinned ${r.npcName}'s words to the clue board.`, user.username)
  R.save(room)
  bus.refresh(room.code)
  bus.broadcast(room.code, { t: 'npc:pinned', u: user.username, npcId: r.npcId, npcName: r.npcName })
  return null
}

// ---------------- call for help ----------------
export const HELP_USER_MS = 45_000
export const HELP_STATION_MS = 20_000
const helpAt = new Map<string, number>() // `${code}|u:${name}` / `${code}|a:${id}` -> last call

export function callHelp(room: R.Room, user: UserRow, activityId: string): string | null {
  const s = room.state
  if (s.status !== 'playing' || s.phase !== 'activities') return 'Stations are resting right now.'
  const id = String(activityId).slice(0, 40)
  if (!R.isTodayActivity(room, id)) return 'Not one of today’s stations.'
  if (s.activities[id]?.status === 'done') return 'Already solved!'
  if (!R.presenceOf(room.code, id).includes(user.username)) return 'Step inside the station first.'
  const now = Date.now()
  const ku = `${room.code}|u:${user.username}`, ka = `${room.code}|a:${id}`
  if (now - (helpAt.get(ku) ?? 0) < HELP_USER_MS || now - (helpAt.get(ka) ?? 0) < HELP_STATION_MS) return 'The bell is still ringing.'
  helpAt.set(ku, now); helpAt.set(ka, now)
  const title = room.way.days[s.day - 1]?.activities.find((a) => a.id === id)?.title ?? 'a station'
  R.roomLog(room, 'system', `🔔 ${user.username} called for help at ${title}.`, user.username)
  R.save(room)
  bus.broadcast(room.code, { t: 'help', u: user.username, activityId: id, title, at: now })
  return null
}

// side tables never outlive their use
setInterval(() => {
  const now = Date.now()
  for (const [k, at] of helpAt) if (now - at > HELP_USER_MS) helpAt.delete(k)
  for (const [code, m] of replies) {
    for (const [id, r] of m) if (now - r.at > REPLY_TTL_MS) m.delete(id)
    if (!m.size) replies.delete(code)
  }
}, 10 * 60_000).unref?.()
