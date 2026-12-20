import type { UserRow } from '../schema'
import { UsersRepo, RoomsRepo, ChatRepo, onShutdown } from '../repo'
import { getWay, allWayIds } from '../ways'
import { pickFreshWay, markSeen, seenWays } from './talePicker'
import { rememberMember, forgetMember, castOf, joinMember } from './history'
import type { Way, Activity } from './schema'
import { VALIDATION, DECOR_BY_DAY, DECOR_KINDS, DECOR_MAX_PLACED, DECOR_MAX_R, DECOR_MIN_R, DECOR_SPOT, DECOR_SPOT_RE, type DecorKind } from './schema'
import type { ActivityState, LogEntry, Pace, Phase, RoomSnapshot, ServerMsg, RoomSummary, MemberState, PlayerStats, StatKey, PlacedDecor, DecorState, Vec3, RoomNote, NextRoom, Keepsake, KeepsakeOrnament, SceneEntry, SceneKind, BellState } from './protocol'
import { stripWay, encipher } from './strip'
import { companionsView, type CompanionStored, type CompanionCredit } from './companionView'
import { levenshtein, normLetters, normWords, shuffled, mulberry32, hashStr } from './rng'
import * as ai from '../ai'
import { verifyWin, sanitizePatch, srvOf, playScale } from './play/verify'
import { wayView, answerAlts, normAny, translateText, storyStr, type WayView, type TrLang } from '../i18n/ways'
import { isLang, type Lang } from '../i18n/lang'
import { consequenceFor, ensureTaleVoices, voicesNow, WARM_BONUS } from './consequences'
import { makeTells, forgedClue, tellLines, unmaskLine, type Tells } from './trickster'
import type { VoteVoice, VoteConsequence } from './protocol'
import type { BuddyMood } from './protocol'
import { pickBuddy, newBuddy, wantBuddy, buddyView, buddyKey, isBuddyKey, chooseVote, chapterCredit, buddyWho, takeAiLine, oneLine, buddyLines, BUDDY_VOTE_WEIGHT, SAY_GAP_MS, type BuddyStored } from './villagerBuddy'

export type RoomState = {
  status: 'lobby' | 'playing' | 'finished'
  pace: Pace
  tricksterEnabled: boolean
  day: number
  phase: Phase
  startedAt: number | null
  dayUnlocksAt: number | null
  meter: number
  tokens: number
  clues: { day: number; text: string; fake?: boolean; by?: string }[]
  activities: Record<string, ActivityState>
  votes: Record<string, Record<string, string>>
  voteResults: Record<string, { optionId: string; outcome: string }>
  tricksterGuesses: Record<string, string>
  result: RoomSnapshot['result']
  /** tr: the chapter translated for members reading another language (i18n; optional) */
  chronicle: { day: number; text: string; tr?: Partial<Record<TrLang, string>> }[]
  /** finished: the result text in other languages (i18n; optional) */
  resultTr?: Partial<Record<TrLang, string>>
  log: LogEntry[]
  roles: Record<string, string>
  trickster: string | null
  abilityUsed: Record<string, number>
  npcQ: Record<string, { day: number; count: number }>
  pranks: Record<string, number>
  hints: Record<string, number>
  shared: Record<string, Record<string, unknown>>
  dayLog: string[] // human-readable log for the AI chronicle (current day)
  ready?: Record<string, boolean> // lobby ready-ups
  /** per-player tallies (username -> stats); optional so rooms saved before it existed still load */
  stats?: Record<string, PlayerStats>
  /** village decorations: the shared box, what hangs where, and which rewards were already paid out (optional: older rooms) */
  decor?: DecorStore
  /** persistent notes for tomorrow (optional: older rooms) */
  notes?: RoomNote[]
  /** finished rooms: the group's next tale, once someone pressed "Another tale, same friends?" */
  nextRoom?: NextRoom
  /** last tale's tree ornaments, hung on this room's tree as "last year's baubles" */
  keepsake?: Keepsake
  /** narration pages as they were shown (personalised text once it arrives), for friends who were away (optional: older rooms) */
  scenes?: (SceneEntry & { tr?: Partial<Record<TrLang, { title: string; text: string }>> })[]
  /** the bonfire bell: who rang it (username -> when) for one day + phase (optional) */
  bell?: { day: number; phase: Phase; rings: Record<string, number>; since: number }
  /** late joiners: username -> the day they arrived, and whether the village has greeted them yet (optional) */
  arrivals?: Record<string, { day: number; at: number; greeted: boolean }>
  /** paired AI companions, keyed by owner username (optional: older rooms; see game/companion.ts) */
  companions?: Record<string, CompanionStored>
  /** companions' solves, kept after unpairing for the storybook's "with help from …" (key = credited name) */
  companionCredits?: Record<string, CompanionCredit>
  /** server-only AI memory (never in snapshots) */
  aiMemory?: ai.AiMemory
  /** evening-vote villager opinions, frozen per day when the vote opens (optional: older rooms; see consequences.ts) */
  voices?: Record<string, VoteVoice[]>
  /** one-line lantern reasons (day -> username -> text) */
  voteReasons?: Record<string, Record<string, string>>
  /** what each vote changed the next day (vote day -> consequence) */
  consequences?: Record<string, VoteConsequence>
  /** perks earned by yesterday's vote: the day on which the first Oracle hint is free (consumed on use) */
  freeHintDay?: number
  /** the Trickster's tells (server-only until the unmask; see trickster.ts) */
  tells?: Tells
  /** solo tales: the villager who tags along as a friend (optional; see villagerBuddy.ts) */
  buddy?: BuddyStored
}

export type Room = { code: string; name: string; wayId: number; way: Way; customWay: boolean; hostId: number; createdAt: number; state: RoomState; publicWay: unknown }

// ---------------- bus (set by ws hub) ----------------
type Bus = {
  broadcast(code: string, msg: ServerMsg): void
  sendTo(code: string, username: string, msg: ServerMsg): void
  refresh(code: string, withWay?: boolean): void // send fresh per-user state (patch, or full snapshot incl. way) to everyone
  online(code: string): Set<string>
}
let bus: Bus = { broadcast() {}, sendTo() {}, refresh() {}, online: () => new Set() }
export const setBus = (b: Bus) => { bus = b }
/** Someone stopped belonging to a room (left / moved to another room / kicked). The voice relay listens to cut them off at once. */
const goneHooks: ((code: string, username: string) => void)[] = []
export const onMemberGone = (f: (code: string, username: string) => void) => { goneHooks.push(f) }
function memberGone(code: string | null | undefined, username: string) { if (code) for (const f of goneHooks) { try { f(code, username) } catch { /* never block room flow */ } } }

// ---------------- cache / persistence ----------------
const rooms = new Map<string, Room>()
/** Tunables (env overrides exist for tests: scripts/stress.ts shortens the graces). */
const HOST_GRACE_MS = Number(process.env.HOST_GRACE_MS) || 60_000 // host offline this long → crown passes to someone online
const VOTE_GRACE_MS = Number(process.env.VOTE_GRACE_MS) || 15_000 // everyone online voted, someone offline hasn't → close after this
const ROOM_EVICT_MS = 20 * 60_000 // drop idle rooms from the in-memory cache (state lives in Postgres, see repo/rooms.ts)

export function loadRoom(code: string): Room | null {
  code = String(code ?? '').toUpperCase()
  if (!/^[A-Z0-9]{5}$/.test(code)) return null
  const cached = rooms.get(code)
  if (cached) return cached
  // every room is read from Postgres at boot (RoomsRepo.load); the Room wrapper is built on first use
  const row = RoomsRepo.get(code)
  if (!row) return null
  const way = row.customWay ?? getWay(row.wayId)
  if (!way) return null
  const room: Room = {
    code: row.code, name: row.name, wayId: row.wayId, way, customWay: Boolean(row.customWay), hostId: row.hostId,
    createdAt: row.createdAt, state: row.state, publicWay: stripWay(way),
  }
  rooms.set(code, room)
  return room
}

const saveTimers = new Map<string, Timer>()
/**
 * Persist a room. Debounced 400 ms (mutations come in bursts) unless `immediate`; the write itself is coalesced and
 * serialized on the repo's write queue. Returns a promise that resolves once the data is committed (never rejects).
 */
export function save(room: Room, immediate = false): Promise<void> {
  const write = () => { saveTimers.delete(room.code); return RoomsRepo.persist(room) }
  if (immediate) { clearTimeout(saveTimers.get(room.code)); return write() }
  if (!saveTimers.has(room.code)) saveTimers.set(room.code, setTimeout(write, 400))
  return Promise.resolve()
}
/** Write every room with a pending debounced save (SIGTERM). */
export async function flushAll() {
  const ps: Promise<void>[] = []
  for (const [code, t] of [...saveTimers]) { clearTimeout(t); saveTimers.delete(code); const r = rooms.get(code); if (r) ps.push(RoomsRepo.persist(r)) }
  await Promise.all(ps)
}
onShutdown(flushAll)
// a write that failed (database blip) is retried every few seconds until it lands
setInterval(() => RoomsRepo.retryFailed((c) => rooms.get(c)), 5_000).unref?.()

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
function newCode() {
  for (;;) {
    let c = ''
    for (let i = 0; i < 5; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]
    if (!RoomsRepo.has(c) && !rooms.has(c)) return c
  }
}

function freshState(way: Way, pace: Pace, trickster: boolean): RoomState {
  const activities: Record<string, ActivityState> = {}
  for (const d of way.days) for (const a of d.activities) activities[a.id] = { status: 'open', attempts: 0, by: [], score: 0 }
  return {
    status: 'lobby', pace, tricksterEnabled: trickster, day: 1, phase: 'intro', startedAt: null, dayUnlocksAt: null,
    meter: way.meter.start, tokens: 0, clues: [], activities, votes: {}, voteResults: {}, tricksterGuesses: {}, result: null,
    chronicle: [], log: [], roles: {}, trickster: null, abilityUsed: {}, npcQ: {}, pranks: {}, hints: {}, shared: {}, dayLog: [], stats: {}, notes: [],
  }
}

export const MAX_MEMBERS = 6

/** Lobby: a player lights (or snuffs) their ready lantern. */
export function setReady(room: Room, user: UserRow, ready: boolean): string | null {
  if (room.state.status !== 'lobby') return null
  room.state.ready = { ...(room.state.ready ?? {}), [user.username]: !!ready }
  if (!ready) delete room.state.ready[user.username]
  save(room)
  bus.refresh(room.code)
  return null
}

/** Host, lobby only: swap the room's tale for a different random one (the "shake the snow globe" reroll). */
export function rerollWay(room: Room, user: UserRow): string | null {
  if (room.state.status !== 'lobby') return 'The adventure has already begun'
  if (user.id !== room.hostId) return 'Only the host can shake the snow globe'
  if (room.customWay) return 'This tale was written just for you — it cannot be rerolled'
  markSeen(user.id, room.wayId)
  const next = pickFreshWay(user.id, [room.wayId])
  if (!next) return 'No other tales on the shelf'
  const renamed = room.name === room.way.title
  markSeen(user.id, next.id)
  room.way = next; room.wayId = next.id; room.publicWay = stripWay(next)
  if (renamed) room.name = next.title
  const keptLog = room.state.log
  const keptStats = room.state.stats ?? {}
  room.state = { ...freshState(next, room.state.pace, room.state.tricksterEnabled), log: keptLog, stats: keptStats }
  keptLog.push({ t: Date.now(), kind: 'system', text: `🎲 ${user.username} shook the snow globe — the tale is now “${next.title}”.` })
  save(room, true)
  bus.refresh(room.code, true)
  return null
}

export function createRoom(user: UserRow, opts: { way: Way; customWay: boolean; name: string; pace: Pace; trickster: boolean }) {
  const code = newCode()
  const state = freshState(opts.way, opts.pace, opts.trickster)
  const now = Date.now()
  if (user.room_code !== code) memberGone(user.room_code, user.username)
  UsersRepo.setRoom(user, code, false)
  // room + stations + host's membership + users.room_code: one transaction (callers `await flushWrites()` before replying)
  void RoomsRepo.create({ code, name: opts.name.slice(0, 40) || opts.way.title, wayId: opts.way.id, customWay: opts.customWay ? opts.way : null, hostId: user.id, createdAt: now, updatedAt: now, state }, user).catch(() => {})
  rememberMember(code, user.id, false)
  const room = loadRoom(code)!
  log(room, 'system', `${user.username} lit the lanterns and opened the room.`)
  void save(room, true)
  return room
}

/** Current members; a finished room keeps its whole cast, even friends who have since moved on to a new tale. */
export function members(room: Room): UserRow[] { return room.state.status === 'finished' ? castOf(room.code) : UsersRepo.inRoom(room.code) }

/** A finished tale no longer holds its members: they may start or join a new one (the old room stays as their chronicle). */
export function holdsMember(code: string | null | undefined): Room | null {
  if (!code) return null
  const room = loadRoom(code)
  return room && room.state.status !== 'finished' ? room : null
}

export function joinRoom(user: UserRow, code: string): { room: Room } | { error: string; status: number } {
  const room = loadRoom(code)
  if (!room) return { error: 'No room with that code', status: 404 }
  if (user.room_code && user.room_code !== room.code) {
    const other = holdsMember(user.room_code)
    if (other) return { error: `You're already part of room ${user.room_code}. One username can join only one group — leave it first.`, status: 409 }
  }
  if (user.room_code === room.code) return { room }
  const ms = members(room)
  if (ms.length >= MAX_MEMBERS) return { error: 'This room is full (6 friends max)', status: 409 }
  if (room.state.status === 'finished') return { error: 'This adventure has already finished', status: 409 }
  memberGone(user.room_code, user.username)
  joinMember(user, room.code) // users.room_code + room_members in one transaction
  if (!ms.some((m) => m.id === room.hostId)) room.hostId = user.id
  if (room.state.status === 'playing') {
    assignLateRole(room, user.username)
    // greeted by the whole village the first time their socket opens (see arrive())
    ;(room.state.arrivals ??= {})[user.username] = { day: room.state.day, at: Date.now(), greeted: false }
  }
  log(room, 'system', `${user.username} stomped the snow off their boots and joined!`)
  save(room)
  bus.refresh(room.code)
  return { room }
}

export function leaveRoom(user: UserRow): string | null {
  if (!user.room_code) return null
  const room = loadRoom(user.room_code)
  if (room && room.state.status === 'playing') return 'Your group is mid-adventure! One username stays with one group for the whole five-day event.'
  UsersRepo.setRoom(user, null)
  memberGone(user.room_code, user.username)
  if (!room) return null
  // a finished tale keeps its cast, roles and chronicle untouched: leaving just frees the player
  if (room.state.status === 'finished') return null
  forgetMember(room.code, user.id)
  log(room, 'system', `${user.username} waved goodbye and left the group.`)
  const rest = members(room)
  if (room.hostId === user.id && rest.length) {
    const online = bus.online(room.code)
    const next = rest.find((m) => online.has(m.username)) ?? rest[0]!
    room.hostId = next.id
    hostOfflineSince.delete(room.code)
    log(room, 'system', `👑 ${next.username} is now the host.`)
  }
  if (room.state.trickster === user.username) room.state.trickster = null
  delete room.state.roles[user.username]
  if (room.state.ready) delete room.state.ready[user.username]
  save(room, true)
  bus.refresh(room.code)
  return null
}

/** The previous tale's tree ornaments (one per solved station, in the solver's colours), oldest first. */
function keepsakeOf(room: Room): Keepsake {
  const cast = new Map(members(room).map((m) => [m.username, JSON.parse(m.avatar) as { body?: string; accent?: string }]))
  const done: (KeepsakeOrnament & { at: number })[] = []
  for (const d of room.way.days) for (const a of d.activities) {
    const st = room.state.activities[a.id]
    if (st?.status !== 'done') continue
    const by = st.submitter ?? st.by[0] ?? ''
    const look = cast.get(by)
    done.push({ by, title: a.title, body: look?.body ?? '#c0392b', accent: look?.accent ?? '#f4d35e', at: st.at ?? 0 })
  }
  done.sort((a, b) => a.at - b.at)
  return { from: room.code, title: room.way.title, ornaments: done.slice(0, 15).map(({ at: _at, ...o }) => o) }
}

/**
 * "Another tale, same friends?" — from a finished room, start (or join) the group's next tale.
 * The first friend to press it creates a room with a tale none of the group has played, in the same pace,
 * carrying the old tree's ornaments; everyone still in the old room sees `nextRoom` and joins with one tap.
 * Pressing it again (or a second friend pressing it) joins that same room instead of making another.
 */
export function startAgain(room: Room, user: UserRow): { room: Room; created: boolean } | { error: string; status: number } {
  const s = room.state
  if (s.status !== 'finished') return { error: 'This tale is still being told — finish it first!', status: 409 }
  const next = s.nextRoom ? loadRoom(s.nextRoom.code) : null
  if (next && user.room_code === next.code) return { room: next, created: false }
  const held = holdsMember(user.room_code)
  if (held) return { error: `You're already part of room ${held.code}. One username can join only one group.`, status: 409 }
  if (next && next.state.status === 'lobby' && members(next).length < MAX_MEMBERS) {
    const r = joinRoom(user, next.code)
    return 'error' in r ? r : { room: r.room, created: false }
  }
  // a tale none of them has met yet (the old one included)
  const cast = members(room)
  const exclude = new Set<number>([room.wayId])
  for (const m of cast) for (const id of seenWays(m.id)) exclude.add(id)
  const way = pickFreshWay(user.id, [...exclude])
  if (!way) return { error: 'No tales left on the shelf', status: 500 }
  markSeen(user.id, way.id)
  const name = room.name === room.way.title ? way.title : room.name
  const fresh = createRoom(user, { way, customWay: false, name, pace: s.pace, trickster: s.tricksterEnabled })
  const keep = keepsakeOf(room)
  if (keep.ornaments.length) {
    fresh.state.keepsake = keep
    log(fresh, 'system', `🎁 ${user.username} brought ${keep.ornaments.length} of last year's baubles from “${room.way.title}” for the tree.`)
  }
  save(fresh, true)
  s.nextRoom = { code: fresh.code, by: user.username, title: way.title, at: Date.now() }
  log(room, 'system', `🎄 ${user.username} shook the snow globe again — a new tale, “${way.title}”, is gathering in room ${fresh.code}.`)
  save(room, true)
  toast(room, `🎄 ${user.username} started a new tale — join them!`, 'magic')
  bus.refresh(room.code)
  return { room: fresh, created: true }
}

// When did someone last have this room open? (ws open/close). Rooms nobody has had open for
// LOBBY_IDLE_MS drop out of the lobby's "open rooms" list so abandoned rooms never pile up.
const LOBBY_IDLE_MS = 10 * 60_000
const lastOnline = new Map<string, number>()
export function touchOnline(code: string) { lastOnline.set(code, Date.now()) }

export function roomSummaries(): RoomSummary[] {
  const now = Date.now()
  return RoomsRepo.recent(60).map((r): RoomSummary | null => {
    const live = bus.online(r.code).size > 0
    if (!live && now - Math.max(lastOnline.get(r.code) ?? 0, r.updatedAt) > LOBBY_IDLE_MS) return null
    const room = loadRoom(r.code)
    if (!room) return null
    const ms = members(room)
    if (!ms.length || room.state.status === 'finished' || ms.length >= MAX_MEMBERS) return null
    const host = UsersRepo.byId(room.hostId)
    return { code: room.code, name: room.name, wayId: room.wayId, wayTitle: room.way.title, theme: room.way.theme, members: ms.length, status: room.state.status, host: host?.username ?? '?' }
  }).filter((x): x is RoomSummary => x !== null).slice(0, 30)
}

// ---------------- helpers ----------------
export function log(room: Room, kind: LogEntry['kind'], text: string, by?: string) {
  room.state.log.push({ t: Date.now(), kind, text, by })
  if (room.state.log.length > 120) room.state.log.splice(0, room.state.log.length - 120)
  if (kind !== 'chat') { room.state.dayLog.push(text); if (room.state.dayLog.length > 60) room.state.dayLog.splice(0, room.state.dayLog.length - 60) }
}
const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)))
const today = (room: Room) => room.way.days[room.state.day - 1]!
const findActivity = (room: Room, id: string): { a: Activity; day: number } | null => {
  for (const d of room.way.days) for (const a of d.activities) if (a.id === id) return { a, day: d.day }
  return null
}
export function isTodayActivity(room: Room, id: string) {
  return today(room).activities.some((a) => a.id === id)
}
function roleOf(room: Room, username: string) {
  const id = room.state.roles[username]
  return room.way.roles.find((r) => r.id === id) ?? null
}
export function storyCtx(room: Room): ai.StoryContext {
  return {
    way: room.way, day: room.state.day,
    clues: room.state.clues.filter((c) => !c.fake).map((c) => c.text),
    members: members(room).map((m) => m.username),
    log: room.state.dayLog,
    roomCode: room.code,
    memory: (room.state.aiMemory ??= ai.emptyMemory()),
    phase: room.state.phase, status: room.state.status,
    roles: Object.fromEntries(Object.entries(room.state.roles).map(([u, id]) => [u, room.way.roles.find((r) => r.id === id)?.name ?? ''])),
    votes: Object.fromEntries(Object.entries(room.state.votes).map(([d, byUser]) => [d, Object.fromEntries(Object.entries(byUser).map(([u, o]) => [u, room.way.days[Number(d) - 1]?.vote.options.find((x) => x.id === o)?.label ?? o]))])),
  }
}
const toast = (room: Room, text: string, tone: 'info' | 'good' | 'bad' | 'magic' = 'info') => bus.broadcast(room.code, { t: 'toast', text, tone })

// ---------------- languages (story translation lives in i18n/ways.ts) ----------------
export const langOf = (u: { lang?: string | null } | null | undefined): Lang => (u && isLang(u.lang) ? u.lang : 'en')
/** The tale in `lang` (null = English, or not translated yet — a background translation starts; never blocks). */
export function trView(room: Room, lang: Lang): WayView | null { return lang === 'en' ? null : wayView(room.way, lang) }
/** Story context in a player's language: prompts read the tale in that language and reply in it. */
export function storyCtxFor(room: Room, lang: Lang): ai.StoryContext {
  const ctx = storyCtx(room)
  if (lang === 'en') return ctx
  const v = trView(room, lang)
  return { ...ctx, lang, ...(v ? { way: v.way } : {}) }
}
/** A member switched language (PATCH /api/me): their socket gets a fresh snapshot with the tale in that language. */
export function langChanged(code: string | null | undefined) { if (code && rooms.has(code)) bus.refresh(code) }
/** English tale string -> its translation (clues, vote outcomes…), or the string itself. */
const trStr = (v: WayView | null, text: string) => (v?.fwd.get(text) ?? text)
/** Languages of the room's members (incl. offline ones, so kept pages get every translation). */
function roomLangs(room: Room, rows = members(room)): Set<Lang> { return new Set(rows.map(langOf)) }
/** Send `msg` to the online members reading `lang` (one broadcast when the whole room reads it). */
function sendLang(room: Room, lang: Lang, msg: ServerMsg, rows = members(room)) {
  if ([...roomLangs(room, rows)].every((l) => l === lang)) return bus.broadcast(room.code, msg)
  const online = bus.online(room.code)
  for (const r of rows) if (langOf(r) === lang && online.has(r.username)) bus.sendTo(room.code, r.username, msg)
}
type SceneText = { title: string; text: string }
/** The station as a player of `lang` sees it (translated texts, same answers/ids) — for the Oracle's prompt + fallback. */
function trActivity(room: Room, lang: Lang, a: Activity): Activity {
  const v = trView(room, lang)
  for (const d of v?.way.days ?? []) for (const x of d.activities) if (x.id === a.id) return x
  return a
}
/** Hindi / Hinglish answer equivalents: exact, as whole words inside the guess, or one typo away. */
function altMatch(alts: string[], guess: string): boolean {
  const g = normAny(guess)
  if (!g || !alts.length || g.split(' ').length > 8) return false
  return alts.map(normAny).filter((x) => x.length > 1).some((x) => x === g || ` ${g} `.includes(` ${x} `) || (x.length > 4 && levenshtein(x, g) <= (x.length > 9 ? 2 : 1)))
}
/** Per-player rate limit for the multilingual AI answer checks (one per 4 s, 30 per hour). */
const langJudgeUse = new Map<number, number[]>()
function allowLangJudge(userId: number): boolean {
  const now = Date.now()
  const recent = (langJudgeUse.get(userId) ?? []).filter((t) => now - t < 3_600_000)
  if (recent.length >= 30 || (recent.length && now - recent.at(-1)! < 4_000)) { langJudgeUse.set(userId, recent); return false }
  recent.push(now); langJudgeUse.set(userId, recent)
  return true
}
/** A fresh storybook chapter, translated in the background for each other language in the room (cached by text). */
function translateChapter(room: Room, day: number, text: string) {
  for (const lang of roomLangs(room)) {
    if (lang === 'en') continue
    void translateText(text, lang, { way: room.way, kind: 'a storybook chapter of the tale (keep the warm, witty novel voice)' }).then((t) => {
      const c = room.state.chronicle.find((x) => x.day === day && x.text === text)
      if (!t || !c) return
      ;(c.tr ??= {})[lang] = t
      save(room); bus.refresh(room.code)
    })
  }
}
/** Builds a scene in another language from the translated tale (null = keep English). */
type SceneLocal = (lang: TrLang, v: WayView) => SceneText | null

// ---------------- per-player stats ----------------
const emptyStats = (): PlayerStats => ({ snowballs: 0, hits: 0, chats: 0, emotes: 0, npcChats: 0, oracleUses: 0, fails: 0, solves: 0, abilityUses: 0, pranks: 0 })
/** Count one deed for a player. Persisted with the room (debounced save); shows up in the next snapshot/patch. */
export function bumpStat(room: Room, username: string, key: StatKey, n = 1) {
  if (!username) return
  const all = (room.state.stats ??= {})
  const st = (all[username] ??= emptyStats())
  st[key] = (Number(st[key]) || 0) + n
  save(room)
}
/** Stats as seen by `viewer`: the Trickster's prank count stays secret until the curtain falls. */
function statsFor(room: Room, viewer: string): Record<string, PlayerStats> {
  const s = room.state
  const out: Record<string, PlayerStats> = {}
  const reveal = s.status === 'finished'
  for (const [u, st] of Object.entries(s.stats ?? {})) out[u] = reveal || u === viewer ? { ...emptyStats(), ...st } : { ...emptyStats(), ...st, pranks: 0 }
  return out
}

// ---------------- personalised cutscenes ----------------
let cutsceneSeq = 0
/**
 * Broadcast the authored cutscene right away, then ask the narrator for a version that remembers what
 * THIS group did. If it comes back different (within ~7 s), send a `cutscene:update` so clients swap the
 * text of that queued / still-typing page. `wrap` re-attaches parts that must stay verbatim (clue line…).
 */
function storyCutscene(room: Room, msg: { title: string; text: string; ambience?: string }, kind: 'dawn' | 'twist' | 'finale', base: string, wrap: (t: string) => string = (t) => t, local?: (lang: TrLang, v: WayView) => { scene: SceneText; base: string; wrap: (t: string) => string } | null) {
  const locals = new Map<TrLang, { scene: SceneText; base: string; wrap: (t: string) => string }>()
  const rows = members(room)
  if (local) for (const lang of roomLangs(room, rows)) {
    if (lang === 'en') continue
    const v = trView(room, lang)
    const l = v && local(lang, v)
    if (l) locals.set(lang, l)
  }
  const id = playScene(room, kind === 'finale' ? 'ending' : kind, msg, locals.size ? (lang) => locals.get(lang)?.scene ?? null : undefined)
  const t0 = Date.now()
  // one personalised rewrite per language present in the room (English + each translated one)
  const variants: { lang: Lang; base: string; wrap: (t: string) => string; authored: string }[] = [{ lang: 'en', base, wrap, authored: msg.text }]
  for (const [lang, l] of locals) variants.push({ lang, base: l.base, wrap: l.wrap, authored: l.scene.text })
  const langs = roomLangs(room, rows)
  for (const vr of variants) {
    if (vr.lang === 'en' && locals.size && !langs.has('en')) continue // nobody reads the English page live; the kept page keeps the authored text
    let ctx: ai.StoryContext
    try { ctx = storyCtxFor(room, vr.lang) } catch { continue }
    ai.narrateCutscene(ctx, kind, vr.base, 7_000).then((out) => {
      const personal = String(out ?? '').trim()
      if (!personal || personal === vr.base.trim()) return
      const text = vr.wrap(personal)
      if (text === vr.authored) return
      // the kept page always gets the personal version (friends who were away read that one)…
      const kept = room.state.scenes?.find((x) => x.id === id)
      if (kept) {
        if (vr.lang === 'en') kept.text = text.slice(0, SCENE_MAX_CHARS)
        else { const tr = kept.tr?.[vr.lang]; if (tr) tr.text = text.slice(0, SCENE_MAX_CHARS) }
        save(room); bus.refresh(room.code)
      }
      // …live pages only while they can still be swapped in (each language gets its own rewrite)
      if (Date.now() - t0 <= 8_500) {
        if (locals.size) sendLang(room, vr.lang, { t: 'cutscene:update', id, text })
        else bus.broadcast(room.code, { t: 'cutscene:update', id, text })
      }
    }).catch(() => { /* authored text stays */ })
  }
}

/**
 * Show a narration page to everyone here AND keep it on the room (≤ SCENES_PER_DAY per day), so friends
 * who were offline get it later as "While you slept…" and late joiners in their catch-up chapter.
 * `local` builds the page for other languages (from the translated tale); each friend gets their own.
 */
const SCENES_PER_DAY = 6
const SCENE_MAX_CHARS = 2400
function playScene(room: Room, kind: SceneKind, msg: { title: string; text: string; ambience?: string }, local?: SceneLocal): string {
  const id = `${room.code}-${Date.now().toString(36)}-${++cutsceneSeq}`
  const rows = members(room)
  const tr: Partial<Record<TrLang, SceneText>> = {}
  if (local) for (const lang of roomLangs(room, rows)) {
    if (lang === 'en') continue
    const v = trView(room, lang)
    const m = v && local(lang, v)
    if (m) tr[lang] = { title: m.title.slice(0, 120), text: m.text.slice(0, SCENE_MAX_CHARS) }
  }
  if (!Object.keys(tr).length) bus.broadcast(room.code, { t: 'cutscene', id, ...msg })
  else {
    const online = bus.online(room.code)
    for (const r of rows) {
      if (!online.has(r.username)) continue
      const l = langOf(r)
      bus.sendTo(room.code, r.username, { t: 'cutscene', id, ...msg, ...(l !== 'en' && tr[l] ? tr[l] : {}) })
    }
  }
  const day = room.state.day
  const list = (room.state.scenes ??= [])
  list.push({ id, day, kind, title: msg.title.slice(0, 120), text: msg.text.slice(0, SCENE_MAX_CHARS), ...(msg.ambience ? { ambience: msg.ambience } : {}), at: Date.now(), ...(Object.keys(tr).length ? { tr } : {}) })
  const ofDay = list.filter((x) => x.day === day)
  if (ofDay.length > SCENES_PER_DAY) room.state.scenes = list.filter((x) => !ofDay.slice(0, ofDay.length - SCENES_PER_DAY).includes(x))
  save(room)
  return id
}

function assignRoles(room: Room) {
  const ms = shuffled(members(room).map((m) => m.username), Math.random)
  const roles = shuffled(room.way.roles.map((r) => r.id), Math.random)
  room.state.roles = {}
  ms.forEach((u, i) => { room.state.roles[u] = roles[i % roles.length]! })
}
function assignLateRole(room: Room, username: string) {
  const used = new Set(Object.values(room.state.roles))
  const free = room.way.roles.find((r) => !used.has(r.id)) ?? room.way.roles[Math.floor(Math.random() * room.way.roles.length)]!
  room.state.roles[username] = free.id
}

/** If the host has been offline, hand the crown to an online member so the group never gets stuck. Returns true if the host changed. */
const hostOfflineSince = new Map<string, number>()
const hostTimers = new Map<string, Timer>()
export function ensureHost(room: Room): boolean {
  const online = bus.online(room.code)
  const host = UsersRepo.byId(room.hostId)
  const ms = members(room)
  if (host && host.room_code === room.code && online.has(host.username)) { hostOfflineSince.delete(room.code); return false }
  if (!host || host.room_code !== room.code) {
    const next = ms.find((m) => online.has(m.username)) ?? ms[0]
    if (next && next.id !== room.hostId) { room.hostId = next.id; hostOfflineSince.delete(room.code); log(room, 'system', `👑 ${next.username} is now the host.`); save(room, true); return true }
    return false
  }
  const since = hostOfflineSince.get(room.code) ?? Date.now()
  hostOfflineSince.set(room.code, since)
  if (Date.now() - since >= HOST_GRACE_MS) {
    const next = ms.find((m) => online.has(m.username))
    if (next) { room.hostId = next.id; hostOfflineSince.delete(room.code); log(room, 'system', `👑 ${host.username} wandered off — ${next.username} is now the host.`); save(room, true); return true }
  } else scheduleHostCheck(room.code, since + HOST_GRACE_MS - Date.now())
  return false
}
function scheduleHostCheck(code: string, inMs: number) {
  if (hostTimers.has(code)) return
  hostTimers.set(code, setTimeout(() => {
    hostTimers.delete(code)
    const room = loadRoom(code)
    if (room && room.state.status !== 'finished' && ensureHost(room)) bus.refresh(code)
  }, Math.max(50, inMs + 20)))
}

/**
 * Hub → game: someone's socket opened or closed. Starts the host-grace clock when the host is away and
 * lets an open vote close if everyone still here has voted.
 */
export function onlineChanged(code: string) {
  const room = rooms.get(code)
  if (!room || room.state.status === 'finished') return
  if (ensureHost(room)) bus.refresh(code)
  maybeCloseVote(room)
  // someone left: a smaller majority may already have rung the bonfire bell
  if (room.state.bell) void maybeBellAdvance(room)
}

// ---------------- snapshot ----------------
function readyOf(s: RoomState, ms: MemberState[]) {
  const out: Record<string, boolean> = {}
  for (const m of ms) if (s.ready?.[m.username]) out[m.username] = true
  return out
}
/** `rows`/`online` may be passed in when snapshotting for many viewers at once (one DB query per refresh, not per viewer). */
export function snapshot(room: Room, user: UserRow, includeWay = true, rows?: UserRow[], online?: Set<string>): RoomSnapshot {
  const s = room.state
  online ??= bus.online(room.code)
  if (s.status === 'playing') buddySync(room, rows)
  const ms: MemberState[] = (rows ?? members(room)).map((m) => ({
    userId: m.id, username: m.username, avatar: JSON.parse(m.avatar), roleId: s.roles[m.username] ?? null,
    online: online.has(m.username), isHost: m.id === room.hostId,
    abilityUsedDay: s.abilityUsed[m.username] ?? 0,
    npcQuestionsToday: s.npcQ[m.username]?.day === s.day ? s.npcQ[m.username]!.count : 0,
  }))
  const isTrickster = s.trickster === user.username
  const finished = s.status === 'finished'
  // the viewer's language: tale text, clues, outcomes, pages and chapters (English until translated; never blocks)
  const lang = langOf(user)
  const tv = trView(room, lang)
  const tl = lang === 'en' ? null : (lang as TrLang)
  return {
    code: room.code, name: room.name, wayId: room.wayId, way: includeWay ? (tv?.pub ?? room.publicWay) : undefined,
    wayLang: lang === 'en' ? 'en' : tv ? lang : ai.aiEnabled() ? 'pending' : 'en',
    hostId: room.hostId, pace: s.pace, tricksterEnabled: s.tricksterEnabled && (s.status === 'lobby' || !!s.trickster), createdAt: room.createdAt,
    status: s.status, day: s.day, phase: s.phase, dayUnlocksAt: s.dayUnlocksAt, meter: s.meter, tokens: s.tokens,
    // fake clues look real to everyone except the trickster — until the end
    clues: s.clues.map((c) => (finished || isTrickster ? (tv ? { ...c, text: trStr(tv, c.text) } : c) : { day: c.day, text: trStr(tv, c.text), by: c.by })),
    activities: s.activities, votes: s.votes, voteResults: tv ? Object.fromEntries(Object.entries(s.voteResults).map(([d, r]) => [d, { ...r, outcome: trStr(tv, r.outcome) }])) : s.voteResults, ...guessView(room, user.username),
    result: s.result && tl && s.resultTr?.[tl] ? { ...s.result, text: s.resultTr[tl]! } : s.result,
    chronicle: s.chronicle.map((c) => ({ day: c.day, text: (tl && c.tr?.[tl]) || c.text })), members: ms, ready: s.status === 'lobby' ? readyOf(s, ms) : {},
    you: { userId: user.id, username: user.username, roleId: s.roles[user.username] ?? null, isTrickster, pranksLeftToday: isTrickster && s.status === 'playing' && (s.pranks[user.username] ?? 0) < s.day ? 1 : 0 },
    log: s.log.slice(-60),
    stats: statsFor(room, user.username),
    decor: decorView(room),
    notes: s.notes ?? [],
    nextRoom: s.nextRoom ?? null,
    keepsake: s.keepsake ?? null,
    scenes: (s.scenes ?? []).map(({ tr, ...x }) => (tl && tr?.[tl] ? { ...x, ...tr[tl] } : x)),
    bell: bellView(room, online, rows),
    arrivals: Object.fromEntries(Object.entries(s.arrivals ?? {}).map(([u, a]) => [u, a.day])),
    companions: companionsView(s.companions),
    voteVoices: s.voices ?? {},
    voteReasons: s.voteReasons ?? {},
    consequences: s.consequences ?? {},
    buddy: buddyView(s.buddy),
  }
}

/** Finale accusations stay secret until every friend has pointed (no herding); the tally shows after that. */
function guessView(room: Room, viewer: string): Pick<RoomSnapshot, 'tricksterGuesses' | 'tricksterGuessCount' | 'tricksterTallyHidden'> {
  const s = room.state
  const all = s.tricksterGuesses
  const n = Object.keys(all).length
  const hidden = s.status === 'playing' && !!s.trickster && !members(room).every((m) => all[m.username])
  return { tricksterGuesses: hidden ? (all[viewer] ? { [viewer]: all[viewer]! } : {}) : all, tricksterGuessCount: n, tricksterTallyHidden: hidden }
}

// ---------------- votes with consequences (consequences.ts) ----------------
/** Freeze today's ballot voices (best available now); upgrade them in place if the tale's AI voices land while the vote is open. */
function openVoices(room: Room) {
  const s = room.state
  const day = s.day
  const v = voicesNow(room.way, day)
  ;(s.voices ??= {})[String(day)] = v.voices
  if (v.ai) return
  ensureTaleVoices(room.way).then((tv) => {
    const got = tv?.days[String(day)]?.voices
    if (!got?.length || room.state !== s || s.day !== day || s.phase !== 'vote') return
    ;(s.voices ??= {})[String(day)] = got
    save(room); bus.refresh(room.code)
  }).catch(() => {})
}

/** A one-line reason on my lantern (vote phase only; empty clears it). */
export function voteReason(room: Room, user: UserRow, text: string): string | null {
  const s = room.state
  if (s.status !== 'playing' || s.phase !== 'vote') return 'Voting is closed'
  const t = String(text ?? '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60)
  const day = ((s.voteReasons ??= {})[String(s.day)] ??= {})
  if (t) day[user.username] = t
  else delete day[user.username]
  save(room); bus.refresh(room.code)
  return null
}

/** Dawn: yesterday's vote leaves its mark (once). Returns the line that opens the dawn page. */
function applyConsequence(room: Room): string | null {
  const s = room.state
  const c = s.consequences?.[String(s.day - 1)]
  if (!c) return null
  if (c.applied) return c.line
  c.applied = true
  switch (c.kind) {
    case 'clue': s.tokens += 1; break
    case 'hint': s.freeHintDay = s.day; break
    case 'warm': s.meter = clamp(s.meter + WARM_BONUS); break
    case 'decor': {
      const d = decorStore(room)
      d.inv.snowman = (d.inv.snowman ?? 0) + 1
      d.earned += 1
      bus.broadcast(room.code, { t: 'decor:gift', kinds: ['snowman'], by: 'the village' })
      break
    }
  }
  log(room, 'vote', `🧭 Yesterday's choice, “${c.label}”: ${c.effect}.`)
  return c.line
}

/** The Trickster's tells, fixed the first time they are needed (their real accent colour + role). */
function tellsOf(room: Room): Tells | null {
  const s = room.state
  if (!s.trickster) return null
  if (s.tells) return s.tells
  const row = members(room).find((m) => m.username === s.trickster)
  let accent: string | undefined
  try { accent = row ? (JSON.parse(row.avatar) as { accent?: string }).accent : undefined } catch { /* default colour */ }
  const role = roleOf(room, s.trickster)
  s.tells = makeTells(room.code, accent, role ? { emoji: role.emoji, name: role.name } : null)
  return s.tells
}

/** Plant today's forged clue (with the tells). auto = the Trickster skipped their prank: the mischief slips out anyway. */
function plantForgery(room: Room, auto: boolean) {
  const s = room.state
  const t = tellsOf(room)
  if (!t || s.clues.some((c) => c.fake && c.day === s.day)) return
  s.clues.push({ day: s.day, text: forgedClue(room.way, room.code, s.day, t), fake: true })
  if (auto) log(room, 'prank', 'Mischief afoot! A mysterious note turned up on the clue board.')
  if (s.trickster) bus.sendTo(room.code, s.trickster, { t: 'toast', tone: 'magic', text: `🖋️ Your forged note ${auto ? 'slipped onto the board' : 'is pinned'}… careful: your forgeries always sign off "${t.sign}".` })
}

// ---------------- game flow ----------------
function cutsceneForDay(room: Room, because?: string | null) {
  const d = today(room)
  // yesterday's vote opens the page verbatim ("Because you chose …"); only the event prose gets personalised
  const wrap = (t: string) => (because ? `${because}\n\n${t}` : t)
  storyCutscene(room, { title: `Day ${d.day} · ${d.title}`, text: wrap(d.event), ambience: d.ambience }, 'dawn', d.event, wrap, (lang, v) => {
    const ld = v.way.days[d.day - 1]!
    return { scene: { title: `${storyStr(lang, 'day')} ${d.day} · ${ld.title}`, text: wrap(ld.event) }, base: ld.event, wrap }
  })
}

export function startGame(room: Room, user: UserRow): string | null {
  ensureHost(room)
  if (user.id !== room.hostId) return 'Only the host can start the adventure'
  if (room.state.status !== 'lobby') return null
  const ms = members(room)
  assignRoles(room)
  const s = room.state
  s.status = 'playing'; s.day = 1; s.phase = 'intro'; s.startedAt = Date.now()
  if (s.tricksterEnabled && ms.length >= 3) {
    s.trickster = ms[Math.floor(Math.random() * ms.length)]!.username
    bus.sendTo(room.code, s.trickster, { t: 'toast', tone: 'magic', text: `🤫 Psst… you are secretly ${room.way.trickster.name}! Play one harmless prank per day — don't get caught.` })
  }
  log(room, 'system', `The adventure "${room.way.title}" begins with ${ms.length} friend${ms.length === 1 ? '' : 's'}!`)
  save(room, true)
  bus.refresh(room.code)
  cutsceneForDay(room)
  buddySync(room, ms)
  ensureTaleVoices(room.way).catch(() => {}) // one cached model call per tale: ballots get villagers' voices by evening
  return null
}

function dayActivities(room: Room) { return today(room).activities }
function dayComplete(room: Room) { return dayActivities(room).every((a) => room.state.activities[a.id]?.status === 'done') }

/** opts.bell: a majority rang the bonfire bell → this advance carries the host's authority (same guards). */
export async function advance(room: Room, user: UserRow, from?: string, fromDay?: number, opts?: { bell?: boolean }): Promise<string | null> {
  const s = room.state
  if (s.status !== 'playing') return 'Game is not running'
  if ((from && from !== s.phase) || (fromDay && fromDay !== s.day)) return null // stale double-click
  ensureHost(room)
  const isHost = user.id === room.hostId || !!opts?.bell
  switch (s.phase) {
    case 'intro':
      s.phase = 'activities'
      log(room, 'system', `Day ${s.day}: the stations at ${today(room).locationName} are glowing. Go!`)
      buddyMorning(room)
      break
    case 'activities': {
      if (!isHost) return 'Only the host can move the group on'
      const unfinished = dayActivities(room).filter((a) => s.activities[a.id]!.status !== 'done')
      if (unfinished.some((a) => s.activities[a.id]!.attempts === 0)) return 'Try every station at least once before moving on'
      for (const a of unfinished) s.activities[a.id]!.status = 'failed'
      s.phase = 'vote'
      openVoices(room)
      log(room, 'system', 'The friends gather around the bonfire for the evening vote.')
      playScene(room, 'vote', { title: 'Evening Vote', text: today(room).vote.question }, (lang, v) => ({ title: storyStr(lang, 'vote'), text: v.way.days[s.day - 1]!.vote.question }))
      buddyVote(room)
      break
    }
    case 'vote':
      if (!isHost) return 'Only the host can close the vote'
      closeVote(room)
      break
    case 'twist': {
      if (!isHost) return 'Only the host can turn the page'
      if (s.day >= 5) {
        s.phase = 'finale'
        const text = s.trickster
          ? `One of you has been ${room.way.trickster.name} all along! Vote for who you think the Trickster is, then the host reveals the ending.`
          : 'The final moment arrives. The host can reveal the ending when everyone is ready.'
        playScene(room, 'finale', { title: 'The Finale', text }, (lang, v) => ({ title: storyStr(lang, 'finale'), text: s.trickster ? storyStr(lang, 'finaleTrickster', { name: v.way.trickster.name }) : storyStr(lang, 'finalePlain') }))
        break
      }
      if (s.pace === 'daily' && s.dayUnlocksAt && Date.now() < s.dayUnlocksAt) return `Day ${s.day + 1} opens in ${untilText(s.dayUnlocksAt - Date.now())}`
      openNextDay(room)
      break
    }
    case 'finale':
      if (!isHost) return 'Only the host can reveal the ending'
      finish(room)
      break
    default:
      return 'Nothing to advance'
  }
  save(room, true)
  bus.refresh(room.code)
  return null
}

/** twist → the next day's intro (the host's "Sleep → Day N+1", the bonfire bell, or the daily-pace dawn). */
function openNextDay(room: Room) {
  const s = room.state
  s.day += 1; s.phase = 'intro'; s.dayUnlocksAt = null; s.dayLog = []
  clearTimeout(dawnTimers.get(room.code)); dawnTimers.delete(room.code)
  // yesterday's stations are closed for good: drop their shared scratch state and who-is-inside lists
  const keep = new Set(today(room).activities.map((a) => a.id))
  for (const id of Object.keys(s.shared)) if (!keep.has(id)) delete s.shared[id]
  clearRoomPresence(room.code, keep)
  s.meter = clamp(s.meter - 5)
  log(room, 'system', `☀️ Day ${s.day} dawns: ${today(room).title}. The cold creeps in overnight (-5 ${room.way.meter.name}).`)
  cutsceneForDay(room, applyConsequence(room))
}

/** "3 hours 20 minutes", "12 minutes", "40 seconds" (no time zones: every player reads it the same way) */
function untilText(ms: number) {
  const m = Math.ceil(Math.max(0, ms) / 60_000)
  if (m <= 1) return `${Math.max(1, Math.ceil(ms / 1000))} seconds`
  const h = Math.floor(m / 60), r = m % 60
  return h ? `${h} hour${h === 1 ? '' : 's'}${r ? ` ${r} minute${r === 1 ? '' : 's'}` : ''}` : `${m} minutes`
}

// ---------------- daily pace: the doors open by themselves ----------------
// When dayUnlocksAt passes and nobody turned the page, the server opens the day itself: by timer while the
// process lives, and on the next socket open after a restart. The evening is never cut short, though: if
// the unlock time already passed when the vote closed, the twist still gets DAWN_EVENING_MS on screen.
const DAWN_EVENING_MS = Number(process.env.DAWN_EVENING_MS) || 10 * 60_000
/** length of a tale-day in daily pace (env override for scripts/stress.ts only) */
const DAY_MS = Number(process.env.DAY_MS) || 24 * 3600 * 1000
const dawnTimers = new Map<string, Timer>()
function dawnAt(room: Room): number | null {
  const s = room.state
  if (s.status !== 'playing' || s.pace !== 'daily' || s.phase !== 'twist' || s.day >= 5 || !s.dayUnlocksAt) return null
  const twistAt = s.scenes?.find((x) => x.day === s.day && x.kind === 'twist')?.at ?? 0
  return Math.max(s.dayUnlocksAt, twistAt + DAWN_EVENING_MS)
}
function scheduleDawn(room: Room) {
  const at = dawnAt(room)
  clearTimeout(dawnTimers.get(room.code)); dawnTimers.delete(room.code)
  if (at === null) return
  const code = room.code, day = room.state.day
  dawnTimers.set(code, setTimeout(() => {
    dawnTimers.delete(code)
    const r = loadRoom(code)
    if (!r || r.state.day !== day) return
    if (!maybeAutoDawn(r)) scheduleDawn(r) // long waits are chunked (setTimeout caps at ~24.8 days)
  }, Math.min(Math.max(50, at - Date.now() + 50), 2 ** 31 - 1)))
}
/** Opens the next day if the daily unlock has passed and nobody did. Returns true if it did. */
export function maybeAutoDawn(room: Room): boolean {
  const at = dawnAt(room)
  if (at === null) return false
  if (Date.now() < at) { if (!dawnTimers.has(room.code)) scheduleDawn(room); return false }
  log(room, 'system', `🚪 The advent doors swung open by themselves — Day ${room.state.day + 1} has begun.`)
  openNextDay(room)
  save(room, true)
  bus.refresh(room.code)
  return true
}

// ---------------- the bonfire bell ----------------
// Advancing is the host's job, but a host who is online and away (making tea…) must not freeze the group:
// any member can ring the bell, and once a majority of the friends online right now have rung it (within
// BELL_WINDOW_MS), the group moves on exactly as if the host had pressed advance — same phase rules and
// guards. Duos (an away host + one friend) can never make a majority, so once everyone online except the
// host has rung, the bell also wins after BELL_PATIENCE_MS. The host's own ring is simply "advance".
const BELL_WINDOW_MS = Number(process.env.BELL_WINDOW_MS) || 5 * 60_000
const BELL_PATIENCE_MS = Number(process.env.BELL_PATIENCE_MS) || 90_000
const BELL_PHASES: Phase[] = ['activities', 'vote', 'twist', 'finale']
const bellTimers = new Map<string, Timer>()

/** Why the group can't move on right now (the host advance's own guards), or null. */
function advanceBlocked(room: Room): string | null {
  const s = room.state
  if (s.status !== 'playing') return 'Game is not running'
  if (!BELL_PHASES.includes(s.phase)) return 'Nothing to ring for right now'
  if (s.phase === 'activities' && dayActivities(room).some((a) => s.activities[a.id]!.status !== 'done' && s.activities[a.id]!.attempts === 0)) return 'Try every station at least once before moving on'
  if (s.phase === 'twist' && s.day < 5 && s.pace === 'daily' && s.dayUnlocksAt && Date.now() < s.dayUnlocksAt) return `Day ${s.day + 1} opens in ${untilText(s.dayUnlocksAt - Date.now())}`
  return null
}

/** Who rang for the current day + phase (online members only, inside the window), and what it takes. */
function bellTally(room: Room, online = bus.online(room.code), rows?: UserRow[]) {
  const s = room.state
  const b = s.bell && s.bell.day === s.day && s.bell.phase === s.phase && s.status === 'playing' ? s.bell : null
  const here = (rows ?? members(room)).filter((m) => online.has(m.username))
  const now = Date.now()
  const by = b ? here.filter((m) => now - (b.rings[m.username] ?? -Infinity) <= BELL_WINDOW_MS).map((m) => m.username) : []
  const need = Math.floor(here.length / 2) + 1
  const others = here.filter((m) => m.id !== room.hostId)
  const allButHost = others.length > 0 && others.every((m) => by.includes(m.username))
  const patienceAt = b && allButHost ? Math.max(...others.map((m) => b.rings[m.username]!)) + BELL_PATIENCE_MS : null
  return { by, need, online: here.length, patienceAt }
}

function bellView(room: Room, online: Set<string>, rows?: UserRow[]): BellState | null {
  const s = room.state
  if (!s.bell || s.status !== 'playing' || s.bell.day !== s.day || s.bell.phase !== s.phase) return null
  const t = bellTally(room, online, rows)
  return t.by.length ? { day: s.day, phase: s.phase, ...t } : null
}

/** Advance if the bell has won. Returns true when the group moved on. */
async function maybeBellAdvance(room: Room, ringer?: string): Promise<boolean> {
  const s = room.state
  if (!s.bell || s.status !== 'playing' || s.bell.day !== s.day || s.bell.phase !== s.phase) return false
  const t = bellTally(room)
  const won = t.by.length >= t.need || (t.patienceAt !== null && Date.now() >= t.patienceAt)
  if (!won || advanceBlocked(room)) return false
  const who = ringer && t.by.includes(ringer) ? ringer : t.by[t.by.length - 1]
  const user = members(room).find((m) => m.username === who)
  if (!user) return false
  const names = t.by.length > 2 ? `${t.by.slice(0, -1).join(', ')} and ${t.by[t.by.length - 1]}` : t.by.join(' and ')
  s.bell = undefined
  clearTimeout(bellTimers.get(room.code)); bellTimers.delete(room.code)
  log(room, 'system', `🔔 The bonfire wouldn't wait — ${names} rang the bell.`)
  const err = await advance(room, user, s.phase, s.day, { bell: true })
  if (err) { console.warn('[bell]', room.code, err); return false }
  return true
}

function scheduleBell(room: Room) {
  clearTimeout(bellTimers.get(room.code)); bellTimers.delete(room.code)
  const s = room.state
  if (!s.bell) return
  const t = bellTally(room)
  // wake at the patience deadline (duos), or when the oldest ring runs out (so the count shrinks visibly)
  const oldest = Math.min(...t.by.map((u) => s.bell!.rings[u]!))
  const at = Math.min(t.patienceAt ?? Infinity, Number.isFinite(oldest) ? oldest + BELL_WINDOW_MS : Infinity)
  if (!Number.isFinite(at)) return
  const code = room.code, key = `${s.day}:${s.phase}`
  bellTimers.set(code, setTimeout(() => {
    bellTimers.delete(code)
    const r = loadRoom(code)
    if (!r?.state.bell || `${r.state.day}:${r.state.phase}` !== key) return
    void maybeBellAdvance(r).then((moved) => { if (!moved) { bus.refresh(code); scheduleBell(r) } })
  }, Math.max(50, at - Date.now() + 50)))
}

/** A member rings the bonfire bell. The host's ring (and anyone's during the intro) is a plain advance. */
export async function ringBell(room: Room, user: UserRow): Promise<string | null> {
  const s = room.state
  if (s.status !== 'playing') return 'Game is not running'
  ensureHost(room)
  if (s.phase === 'intro' || user.id === room.hostId) return advance(room, user, s.phase, s.day)
  const blocked = advanceBlocked(room)
  if (blocked) return blocked
  if (!s.bell || s.bell.day !== s.day || s.bell.phase !== s.phase) s.bell = { day: s.day, phase: s.phase, rings: {}, since: Date.now() }
  const again = s.bell.rings[user.username] !== undefined && Date.now() - s.bell.rings[user.username]! <= BELL_WINDOW_MS
  s.bell.rings[user.username] = Date.now()
  if (await maybeBellAdvance(room, user.username)) return null
  const t = bellTally(room)
  if (!again) {
    bus.broadcast(room.code, { t: 'bell', u: user.username, n: t.by.length, need: t.need })
    const host = UsersRepo.byId(room.hostId)
    if (host && host.username !== user.username) {
      const what = s.phase === 'activities' ? 'gather for the vote' : s.phase === 'vote' ? 'close the vote' : s.phase === 'twist' ? (s.day >= 5 ? 'go to the finale' : 'turn the page') : 'reveal the ending'
      bus.sendTo(room.code, host.username, { t: 'toast', tone: 'magic', text: `🔔 ${user.username} rang the bonfire bell (${t.by.length}/${t.need}) — ready to ${what}?` })
    }
  }
  save(room)
  bus.refresh(room.code)
  scheduleBell(room)
  return null
}

// ---------------- arrivals (socket opened) ----------------
/**
 * Hub → game, when a member's socket opens (before their snapshot): opens an overdue daily-pace day, and
 * greets a friend who joined mid-tale the first time they step into the village.
 */
export function arrive(room: Room, username: string) {
  maybeAutoDawn(room)
  const a = room.state.arrivals?.[username]
  if (a && !a.greeted && room.state.status === 'playing') {
    a.greeted = true
    log(room, 'system', `🎉 ${username} has arrived — say hello!`)
    bus.broadcast(room.code, { t: 'welcome', u: username, day: a.day })
    save(room)
    bus.refresh(room.code)
  }
}

function closeVote(room: Room) {
  const s = room.state
  if (s.phase !== 'vote') return
  const d = today(room)
  const votes = s.votes[String(s.day)] ?? {}
  const tally = new Map<string, number>()
  for (const [u, o] of Object.entries(votes)) tally.set(o, (tally.get(o) ?? 0) + (isBuddyKey(u) ? BUDDY_VOTE_WEIGHT : 1))
  const hostName = UsersRepo.byId(room.hostId)?.username
  let best = d.vote.options[0]!
  let bestN = -1
  for (const o of d.vote.options) {
    const n = (tally.get(o.id) ?? 0) + (hostName && votes[hostName] === o.id ? 0.5 : 0)
    if (n > bestN) { best = o; bestN = n }
  }
  s.voteResults[String(s.day)] = { optionId: best.id, outcome: best.outcome }
  s.meter = clamp(s.meter + best.meterDelta)
  if (s.day <= 4) plantForgery(room, true) // the Trickster's mischief never skips a day: the tells must be learnable
  s.clues.push({ day: s.day, text: d.clue })
  const cq = consequenceFor(room.way, s.day, best, voicesNow(room.way, s.day).morrow[best.id])
  if (cq) (s.consequences ??= {})[String(s.day)] = cq
  log(room, 'vote', `The group chose "${best.label}". ${best.outcome}${cq ? ` Tomorrow: ${cq.effect}.` : ''}`)
  s.phase = 'twist'
  if (s.pace === 'daily' && s.day < 5) {
    // next day opens at the next 24h boundary from the game start
    s.dayUnlocksAt = (s.startedAt ?? Date.now()) + s.day * DAY_MS
    scheduleDawn(room)
  }
  // the clue line stays verbatim; only the outcome + twist prose gets personalised
  storyCutscene(room, { title: `Day ${s.day} · The Twist`, text: `${best.outcome}\n\n🔎 ${d.clue}\n\n${d.twist}` }, 'twist', `${best.outcome}\n\n${d.twist}`, (t) => `${t}\n\n🔎 ${d.clue}`, (lang, v) => {
    const ld = v.way.days[s.day - 1]!
    const outcome = trStr(v, best.outcome)
    return { scene: { title: `${storyStr(lang, 'day')} ${s.day} · ${storyStr(lang, 'twist')}`, text: `${outcome}\n\n🔎 ${ld.clue}\n\n${ld.twist}` }, base: `${outcome}\n\n${ld.twist}`, wrap: (t) => `${t}\n\n🔎 ${ld.clue}` }
  })
  // AI chronicle in the background
  const day = s.day
  const ctx = storyCtx(room)
  ai.chronicle(ctx, { clue: d.clue, twist: d.twist, voteOutcome: `${best.label}: ${best.outcome}${cq ? ` (It changes tomorrow: ${cq.line})` : ''}` }).then((chapter) => {
    const text = buddyCredit(room, day, chapter)
    s.chronicle = s.chronicle.filter((c) => c.day !== day).concat({ day, text }).sort((a, b) => a.day - b.day)
    save(room); bus.refresh(room.code)
    bus.broadcast(room.code, { t: 'toast', tone: 'magic', text: `📖 A new chapter was written in the storybook (Day ${day}).` })
    translateChapter(room, day, text)
  })
}

function finish(room: Room) {
  const s = room.state
  let tricksterLine = ''
  let unmask: { caught: boolean; unmaskLine: string; tells: string[] } | null = null
  if (s.trickster) {
    const tally = new Map<string, number>()
    for (const g of Object.values(s.tricksterGuesses)) tally.set(g, (tally.get(g) ?? 0) + 1)
    const top = [...tally.entries()].sort((a, b) => b[1] - a[1])[0]
    const caught = !!top && top[0] === s.trickster
    if (caught) { s.meter = clamp(s.meter + 10); tricksterLine = `You unmasked ${s.trickster} as ${room.way.trickster.name}! (+10)` }
    else tricksterLine = `${s.trickster} was ${room.way.trickster.name} all along and earns the Jolly Joker scarf! 🧣`
    const t = tellsOf(room)
    unmask = { caught, unmaskLine: unmaskLine(room.way, room.code, s.trickster, caught), tells: t ? tellLines(t) : [] }
  }
  const win = s.meter >= room.way.meter.winAt && s.tokens >= Math.min(room.way.cluesNeeded, 15)
  const ending = win ? room.way.finale.winText : room.way.finale.softLoseText
  const text = `${ending}${tricksterLine ? `\n\n${tricksterLine}` : ''}`
  s.result = { win, text, tricksterWas: s.trickster, ...(unmask ?? {}) }
  s.status = 'finished'; s.phase = 'done'
  log(room, 'system', win ? `🎉 ${room.way.title.replace(/^Frostbound:\s*/, '')}: solved, together — merry Christmas, friends!` : '🌨️ A bittersweet ending — but the friends sing anyway.')
  const tLine = (lang: Lang, v: WayView) => (!s.trickster ? '' : storyStr(lang, unmask?.caught ? 'unmasked' : 'escaped', { who: s.trickster, name: v.way.trickster.name }))
  storyCutscene(room, { title: win ? '🎉 You did it!' : '🌨️ Fashionably Late', text }, 'finale', ending, (t) => `${t}${tricksterLine ? `\n\n${tricksterLine}` : ''}`, (lang, v) => {
    const lEnding = win ? v.way.finale.winText : v.way.finale.softLoseText
    const line = tLine(lang, v)
    const wrapL = (t: string) => `${t}${line ? `\n\n${line}` : ''}`
    ;(s.resultTr ??= {})[lang] = wrapL(lEnding)
    return { scene: { title: storyStr(lang, win ? 'win' : 'late'), text: wrapL(lEnding) }, base: lEnding, wrap: wrapL }
  })
  const ctx = storyCtx(room)
  const d = today(room)
  buddyFinale(room, win)
  ai.chronicle(ctx, { clue: d.clue, twist: '', voteOutcome: '', final: text }).then((chapter) => {
    const t = buddyCredit(room, 6, chapter, true)
    s.chronicle = s.chronicle.filter((c) => c.day !== 6).concat({ day: 6, text: t })
    save(room); bus.refresh(room.code)
    translateChapter(room, 6, t)
  })
}

export function vote(room: Room, user: UserRow, optionId: string): string | null {
  const s = room.state
  if (s.phase !== 'vote') return 'Voting is closed'
  if (!today(room).vote.options.some((o) => o.id === optionId)) return 'Unknown option'
  const key = String(s.day)
  s.votes[key] = { ...(s.votes[key] ?? {}), [user.username]: optionId }
  buddyReact(room, user.username, optionId)
  if (!maybeCloseVote(room)) { save(room, true); bus.refresh(room.code) }
  return null
}

/**
 * Auto-close the evening vote: right away once every member voted; or, when only absent friends are
 * missing, after VOTE_GRACE_MS (if it is still true then) so one dropped connection never stalls the group.
 */
const voteTimers = new Map<string, Timer>()
function maybeCloseVote(room: Room): boolean {
  const s = room.state
  if (s.status !== 'playing' || s.phase !== 'vote') return false
  const key = String(s.day)
  const votes = s.votes[key] ?? {}
  const ms = members(room)
  if (ms.every((m) => votes[m.username])) { closeVote(room); save(room, true); bus.refresh(room.code); return true }
  const online = bus.online(room.code)
  const here = ms.filter((m) => online.has(m.username))
  if (!here.length || !here.every((m) => votes[m.username]) || voteTimers.has(room.code)) return false
  const day = s.day
  voteTimers.set(room.code, setTimeout(() => {
    voteTimers.delete(room.code)
    if (s !== room.state || s.phase !== 'vote' || s.day !== day) return
    const on = bus.online(room.code)
    const present = members(room).filter((m) => on.has(m.username))
    const v = s.votes[String(day)] ?? {}
    if (present.length && present.every((m) => v[m.username])) {
      log(room, 'system', 'Everyone at the bonfire has voted — the embers decide.')
      closeVote(room); save(room, true); bus.refresh(room.code)
    }
  }, VOTE_GRACE_MS))
  return false
}

export function tricksterGuess(room: Room, user: UserRow, target: string): string | null {
  const s = room.state
  if (s.phase !== 'finale' || !s.trickster) return 'No trickster to unmask right now'
  if (!members(room).some((m) => m.username === target)) return 'Unknown player'
  s.tricksterGuesses[user.username] = target
  save(room); bus.refresh(room.code)
  return null
}

// ---------------- activities ----------------
const VERDICT_TEXT = {
  ok: ['Brilliant!', 'Splendid teamwork!', 'Nailed it!', 'Jolly good!', 'The snow sparkles in approval!'],
  bad: ['Not quite…', 'So close!', 'The frost shakes its head.', 'Hmm, try again!'],
}
const pickOne = (a: string[]) => a[Math.floor(Math.random() * a.length)]!

/** Outcome of one submission (for callers that need it, e.g. an AI companion's tool reply). */
export type SubmitOutcome = { ok: boolean; message: string; feedback?: string; meterDelta: number; clue?: string }
/**
 * opts.as: submit on behalf of `user` under another credited name (an AI companion: "Biscuit (ann's companion)").
 * The same rules apply; the companion has no role perk and no player stats. opts.onResult receives the verdict.
 */
const failReportAt = new Map<string, number>()
setInterval(() => { const t = Date.now() - 600_000; for (const [k, at] of failReportAt) if (at < t) failReportAt.delete(k) }, 300_000).unref?.()

/** Shape check for one submission, before anything is counted. Returns what is wrong, or null. */
export function payloadProblem(a: Activity, p: { answer?: unknown; success?: unknown; score?: unknown }): string | null {
  const ans = p.answer
  const int = (x: unknown): number | null => typeof x === 'number' && Number.isInteger(x) && x >= 0 ? x : typeof x === 'string' && /^\s*\d{1,6}\s*$/.test(x) ? Number(x) : null
  switch (a.kind) {
    case 'cipher': case 'riddle': case 'pitch':
      return typeof ans === 'string' && ans.trim().length > 0 && ans.length <= 4000 ? null : 'Write an answer first.'
    case 'quiz':
      return Array.isArray(ans) && ans.length === a.data.questions.length && ans.every((x) => Number.isInteger(x) && x >= 0 && x <= 3) ? null : 'Answer every question first.'
    case 'fib': { const i = int(ans); return i !== null && i < a.data.suspects.length ? null : 'Pick a suspect first.' }
    case 'count': { const n = int(ans); return n !== null ? null : 'Enter a number first.' }
    case 'sort': return Array.isArray(ans) && ans.length === a.data.items.length && ans.every((x) => typeof x === 'string') ? null : 'Put every item in order first.'
    case 'mix': return Array.isArray(ans) && ans.length > 0 && ans.length <= a.data.ingredients.length && ans.every((x) => typeof x === 'string') ? null : 'Add some ingredients first.'
    case 'sketch': return ans && typeof ans === 'object' && typeof (ans as { image?: unknown }).image === 'string' && (ans as { image: string }).image.length > 0 ? null : 'Draw something first.'
    default: // hands-on: an explicit boolean verdict, nothing else is a verdict
      return typeof p.success === 'boolean' ? null : 'That is not a result.'
  }
}

export async function submitActivity(room: Room, user: UserRow, activityId: string, payload: { answer?: unknown; success?: unknown; score?: unknown }, opts?: { as?: string; onResult?: (r: SubmitOutcome) => void }): Promise<string | null> {
  const s = room.state
  const who = opts?.as ?? user.username
  const found = findActivity(room, activityId)
  if (!found) return 'Unknown activity'
  const { a, day } = found
  if (s.status !== 'playing' || s.phase !== 'activities' || day !== s.day) return 'This station is not open right now'
  const st = s.activities[a.id]!
  if (st.status === 'done') return 'Already solved by your group!'
  if (st.status !== 'open') return 'This station has closed for the day'
  if (!members(room).some((m) => m.id === user.id)) return 'You are not part of this adventure'
  const v = VALIDATION[a.kind]
  // A pet / companion never plays the hands-on stations, and nothing but a verified win may ever complete them.
  if (opts?.as && v === 'client') return 'That station can only be played in the village.'

  const reject = (message: string) => {
    bus.sendTo(room.code, user.username, { t: 'act:result', activityId: a.id, ok: false, by: who, message, meterDelta: 0 })
    opts?.onResult?.({ ok: false, message, meterDelta: 0 })
    return null
  }
  // Malformed / empty / wrong-type payloads are refused outright: no attempt counted, no penalty, nothing solved.
  const bad = payloadProblem(a, payload)
  if (bad) return reject(bad)

  // A hands-on verdict is only ever accepted from someone who is in the station; a win is replayed from the server's own state.
  let handsOn: { ok: true; score: number } | null = null
  if (v === 'client') {
    const failReport = payload.success === false
    if (failReport) {
      if (!presenceOf(room.code, a.id).includes(user.username)) return reject('Step inside the station first.')
      const fk = `${room.code}|${a.id}|${user.username}`
      if (Date.now() - (failReportAt.get(fk) ?? 0) < 4000 * playScale()) return reject('Easy — let the round play out.')
      failReportAt.set(fk, Date.now())
    }
    if (!failReport) {
      const sh = room.state.shared[a.id] ?? {}
      const names = members(room).map((m) => m.username)
      const w = verifyWin(a, sh, user.username, names)
      if (!w.ok) return reject(w.why)
      handsOn = w
    }
  }
  st.attempts += 1

  let ok = false
  let feedback: string | undefined
  let score = 0
  try {
    if (v === 'client') {
      ok = handsOn !== null
      score = handsOn?.score ?? 0
    } else {
      const ans = payload.answer
      switch (a.kind) {
        case 'cipher': {
          const want = normLetters(a.data.plaintext), got = normLetters(String(ans ?? ''))
          ok = got.length > 0 && levenshtein(want, got) <= Math.floor(want.length / 10)
          // the decoded message typed in Hindi / Hinglish counts too (cached equivalents, then a rate-limited AI check)
          if (!ok) ok = altMatch(answerAlts(room.way, a.id), String(ans ?? ''))
          if (!ok && langOf(user) !== 'en' && normAny(String(ans ?? '')).length > 1 && (s.hints['judge:' + a.id] ?? 0) < 8 && allowLangJudge(user.id)) {
            s.hints['judge:' + a.id] = (s.hints['judge:' + a.id] ?? 0) + 1
            ok = await ai.judgeTranslatedAnswer(a.data.plaintext, String(ans), langOf(user))
          }
          if (!ok) feedback = `The ice runes stay dark. (${encipher(a).wordLengths.join('-')} letters)`
          break
        }
        case 'riddle': {
          const g = normWords(String(ans ?? ''))
          const accepted = [a.data.answer, ...a.data.accept].map(normWords).filter((x) => x.length > 0)
          const gw = ` ${g} `
          ok = g.length > 0 && g.split(' ').length <= 6 && accepted.some((x) => x === g || gw.includes(` ${x} `) || (x.length > 4 && levenshtein(x, g) <= 1))
          // translated / transliterated equivalents ("मोमबत्ती", "mombatti") — any player, any language
          if (!ok) ok = altMatch(answerAlts(room.way, a.id), String(ans ?? ''))
          const aiCount = s.hints['judge:' + a.id] ?? 0
          const lang = langOf(user), ga = normAny(String(ans ?? ''))
          // English guesses: as before. Hindi / Hinglish players: also non-Latin guesses, with a per-player rate limit.
          const judgeable = lang === 'en' ? g.length > 1 && g.length < 80 : ga.length > 1 && ga.length < 80 && allowLangJudge(user.id)
          if (!ok && judgeable && aiCount < 8) {
            s.hints['judge:' + a.id] = aiCount + 1
            ok = await ai.judgeRiddle(a.data.riddle, a.data.answer, a.data.accept, String(ans), lang)
          }
          break
        }
        case 'quiz': {
          const arr = Array.isArray(ans) ? ans.map(Number) : []
          const correct = a.data.questions.filter((qq, i) => arr[i] === qq.answer).length
          ok = correct / a.data.questions.length >= a.data.passRatio - 1e-9
          score = correct
          feedback = ok
            ? a.data.questions.map((qq) => qq.explain).filter(Boolean).slice(0, 2).join(' ')
            : `${correct} of ${a.data.questions.length} correct — you need ${Math.ceil(a.data.passRatio * a.data.questions.length)}.`
          break
        }
        case 'fib': {
          const idx = Number(ans) // payloadProblem guarantees an integer in range
          ok = a.data.suspects[idx]?.isLie === true
          feedback = ok ? a.data.reveal : `${a.data.suspects[idx]?.name ?? 'They'} seems to be telling the truth…`
          break
        }
        case 'count':
          ok = Number(ans) === a.data.answer
          feedback = ok ? undefined : Number(ans) < a.data.answer ? 'Too few — look closer!' : 'Too many — some were decoys!'
          break
        case 'sort': {
          const arr = Array.isArray(ans) ? ans.map(String) : []
          const right = arr.filter((x, i) => x === a.data.items[i]).length
          ok = right === a.data.items.length && arr.length === a.data.items.length
          feedback = ok ? undefined : `${right} of ${a.data.items.length} are in the right place.`
          break
        }
        case 'mix': {
          const chosen = new Set(Array.isArray(ans) ? ans.map(String) : [])
          const correct = new Set(a.data.ingredients.filter((i) => i.correct).map((i) => i.name))
          ok = chosen.size > 0 && correct.size > 0 && chosen.size === correct.size && [...correct].every((x) => chosen.has(x))
          const right = [...chosen].filter((x) => correct.has(x)).length
          feedback = ok ? undefined : `${right} correct ingredient${right === 1 ? '' : 's'} in the pot, ${chosen.size - right} wrong.`
          break
        }
        case 'sketch': {
          const img = typeof ans === 'object' && ans && 'image' in ans ? String((ans as { image: unknown }).image) : ''
          if (img.length > 400_000) { st.attempts -= 1; return reject('Sketch too large — try a simpler drawing') }
          const n = s.hints['judge:' + a.id] ?? 0
          if (n >= 24) { st.attempts -= 1; return reject('The art judges have gone for cocoa — try again in a little while.') }
          s.hints['judge:' + a.id] = n + 1
          const verdict = await ai.judgeSketch(a.data.subject, a.data.features, img, langOf(user))
          if (verdict.unavailable) { st.attempts -= 1; s.hints['judge:' + a.id] = n; return reject('The art judges are away from their table right now — try again in a moment!') }
          ok = verdict.pass; feedback = verdict.feedback; score = verdict.score
          break
        }
        case 'pitch': {
          const text = String(ans ?? '').slice(0, 2000)
          const wordList = text.trim().toLowerCase().split(/\s+/).filter(Boolean)
          const words = wordList.length
          if (words < a.data.minWords) { ok = false; feedback = `Say a bit more — at least ${a.data.minWords} words.`; break }
          // padding / copy-paste of one phrase is not a pitch: a real argument uses a variety of words
          if (new Set(wordList).size < Math.ceil(a.data.minWords * 0.6)) { ok = false; feedback = 'Try making your case in your own words — a little more variety!'; break }
          const n = s.hints['judge:' + a.id] ?? 0
          if (n >= 24) { st.attempts -= 1; return reject('The crowd has gone hoarse — try again in a little while.') }
          s.hints['judge:' + a.id] = n + 1
          const verdict = await ai.judgePitch(a.data.prompt, a.data.criteria, text, storyCtxFor(room, langOf(user)))
          if (verdict.unavailable) { st.attempts -= 1; s.hints['judge:' + a.id] = n; return reject('The crowd is out getting cocoa right now — try your pitch again in a moment!') }
          ok = verdict.pass; feedback = verdict.feedback; score = verdict.score
          break
        }
      }
    }
  } catch (e) {
    console.error('[submit]', e)
    return reject('The magic fizzled — try again')
  }

  // No pity-solves: a station is only ever completed by a genuinely correct answer, a verified win or a real judge pass.
  // The room state may have changed while awaiting AI
  if ((st.status as string) === 'done') return null
  if (s.day !== day || s.phase !== 'activities' || s.status !== 'playing') return reject('Too late — the group already moved on')
  let delta: number
  let gift: DecorKind[] = []
  if (ok) {
    const role = roleOf(room, who)
    const doubled = role?.abilityKind === 'double' && ['sequence', 'rhythm', 'catch'].includes(a.kind)
    delta = Math.max(4, Math.round(a.meterReward * 0.6)) * (doubled ? 2 : 1)
    st.status = 'done'; st.score = score; st.at = Date.now()
    st.by = [...new Set([...(st.by ?? []), who, ...presenceOf(room.code, a.id)])]
    st.submitter = who; st.day = s.day; st.phase = s.phase
    if (!opts?.as) bumpStat(room, user.username, 'solves')
    gift = awardDecor(room)
    s.tokens += 1
    s.meter = clamp(s.meter + delta)
    if (a.kind === 'fib') s.clues.push({ day, text: a.data.reveal })
    log(room, 'success', `${st.by.join(' & ')} solved "${a.title}"${doubled ? ` with ${user.username}'s ${role!.name} knack (×2)` : ''}! +${delta} ${room.way.meter.name}`, who)
    // passive perks fire silently otherwise: credit the friend whose role helped
    if (doubled) toast(room, `${role!.emoji || '🔔'} ${user.username}'s ${role!.name} perk: ×2 — +${delta} ${room.way.meter.name}!`, 'good')
    ai.narratorQuip(storyCtx(room), `${st.by.join(' and ')} just completed "${a.title}" (${a.story})`).then((line) => {
      if (line) { log(room, 'ai', line); save(room); bus.refresh(room.code) }
    })
  } else {
    delta = -4
    s.meter = clamp(s.meter + delta)
    if (!opts?.as) bumpStat(room, user.username, 'fails')
    log(room, 'fail', `${who} tried "${a.title}" — not yet! (${delta})`, who)
  }
  // a solve is durable before anyone is told about it: the station row + meter / tokens / log commit as ONE transaction
  // (repo/rooms.ts persist), awaited here; a failed write is retried by the repo, never lost and never blocks play
  if (ok) await save(room, true)
  const message = ok ? pickOne(VERDICT_TEXT.ok) : pickOne(VERDICT_TEXT.bad)
  bus.broadcast(room.code, { t: 'act:result', activityId: a.id, ok, by: who, message, meterDelta: delta, feedback })
  opts?.onResult?.({ ok, message, feedback, meterDelta: delta, ...(ok && a.kind === 'fib' ? { clue: a.data.reveal } : {}) })
  if (!opts?.as) buddyAfterSubmit(room, user.username, ok, a.id, st.attempts)
  if (gift.length) bus.broadcast(room.code, { t: 'decor:gift', kinds: gift, by: who })
  if (ok && dayComplete(room)) {
    toast(room, `✨ All of today's stations are complete! Gather at the bonfire — the host can open the vote.`, 'magic')
  }
  save(room)
  bus.refresh(room.code)
  return null
}

// presence of players inside activities (kept by hub)
const actPresence = new Map<string, Map<string, Set<string>>>() // code -> activityId -> users
export function presenceOf(code: string, activityId: string) { return [...(actPresence.get(code)?.get(activityId) ?? [])] }
/** Every station that currently has someone inside (sent to a socket when it (re)connects). */
export function presenceAll(code: string): { activityId: string; users: string[] }[] {
  return [...(actPresence.get(code) ?? [])].filter(([, set]) => set.size > 0).map(([activityId, set]) => ({ activityId, users: [...set] }))
}
export function setPresence(code: string, activityId: string, username: string, inside: boolean) {
  let m = actPresence.get(code); if (!m) actPresence.set(code, (m = new Map()))
  let changedTarget = false
  for (const [id, set] of [...m]) {
    if (id === activityId) { if (!inside && set.delete(username)) changedTarget = true }
    else if (set.delete(username)) bus.broadcast(code, { t: 'act:presence', activityId: id, users: [...set] })
    if (set.size === 0) m.delete(id)
  }
  if (inside) {
    let s = m.get(activityId); if (!s) m.set(activityId, (s = new Set()))
    if (!s.has(username)) { s.add(username); changedTarget = true }
  }
  if (changedTarget || inside) bus.broadcast(code, { t: 'act:presence', activityId, users: presenceOf(code, activityId) })
  if (m.size === 0) actPresence.delete(code)
  if (inside && changedTarget) buddyStation(code, activityId, username)
}
export function clearPresence(code: string, username: string) {
  const m = actPresence.get(code); if (!m) return
  for (const [id, set] of [...m]) {
    if (set.delete(username)) bus.broadcast(code, { t: 'act:presence', activityId: id, users: [...set] })
    if (set.size === 0) m.delete(id)
  }
  if (m.size === 0) actPresence.delete(code)
}
/** Empty every station not in `keep` (a new day) — or all of them — and tell clients. */
export function clearRoomPresence(code: string, keep?: Set<string>) {
  const m = actPresence.get(code); if (!m) return
  for (const [id, set] of [...m]) {
    if (keep?.has(id)) continue
    m.delete(id)
    if (set.size) bus.broadcast(code, { t: 'act:presence', activityId: id, users: [] })
  }
  if (m.size === 0) actPresence.delete(code)
}

/** Server-held stamp: when a station was first opened today (the clock the hands-on verifier measures play time against). */
export function markOpened(room: Room, activityId: string, username?: string) {
  if (!isTodayActivity(room, activityId) || room.state.phase !== 'activities' || room.state.status !== 'playing') return
  const cur = (room.state.shared[activityId] ??= {})
  const srv = (cur._srv && typeof cur._srv === 'object' ? cur._srv : (cur._srv = {})) as { opened?: number; enter?: Record<string, number> }
  let dirty = false
  if (!srv.opened) { srv.opened = Date.now(); dirty = true }
  if (username) { srv.enter ??= {}; if (!srv.enter[username]) { srv.enter[username] = Date.now(); dirty = true } }
  if (dirty) save(room)
}

export function patchShared(room: Room, user: UserRow, activityId: string, patch: Record<string, unknown>) {
  if (!isTodayActivity(room, activityId) || room.state.phase !== 'activities' || room.state.status !== 'playing') return
  if (room.state.activities[activityId]?.status === 'done') return // a solved station is closed: its state is final
  const json = JSON.stringify(patch)
  if (json.length > 20_000) return
  markOpened(room, activityId, user.username)
  const cur = room.state.shared[activityId] ?? {}
  // only the writer's own keys / credit, counters at human speed (see play/verify.ts sanitizePatch)
  const names = members(room).map((m) => m.username)
  const { patch: clean } = sanitizePatch(findActivity(room, activityId)!.a, patch, user.username, names, cur)
  if (!Object.keys(clean).length) return
  const next = { ...cur }
  const srv = { ...srvOf(cur), walk: { ...srvOf(cur).walk }, at: { ...srvOf(cur).at } } as ReturnType<typeof srvOf> & { walk: Record<string, number>; at: Record<string, { v: number; t: number }> }
  const now = Date.now()
  for (const [k, v] of Object.entries(clean)) {
    if (v === null) { delete next[k]; delete srv.at[k]; continue }
    if (k === `pos:${user.username}` && v && typeof v === 'object') {
      // maze: measure how far this player really walked, at a walking pace (teleports and floods add nothing)
      const o = cur[k] as { x?: unknown; z?: unknown } | undefined, p = v as { x?: unknown; z?: unknown }
      if (o && typeof o.x === 'number' && typeof o.z === 'number' && typeof p.x === 'number' && typeof p.z === 'number') {
        const dt = srv.at[k] ? (now - srv.at[k]!.t) / 1000 : 0
        srv.walk[user.username] = (srv.walk[user.username] ?? 0) + Math.min(Math.hypot(p.x - o.x, p.z - o.z), 1.05 + 6 * dt)
      }
    }
    if (k.startsWith('catch:') || k.startsWith('pos:')) srv.at[k] = { v: typeof v === 'number' ? v : 0, t: now }
    next[k] = v
  }
  next._srv = srv
  if (Object.keys(next).length > 600 || JSON.stringify(next).length > 120_000) return
  room.state.shared[activityId] = next
  save(room)
  broadcastShared(room, activityId, user.username)
}
/**
 * Shared puzzle state is broadcast whole (clients replace it), so a busy station (6 friends sketching) is
 * coalesced: the first patch goes out at once, the rest within SHARED_EVERY_MS carry the latest state.
 */
const SHARED_EVERY_MS = 60
const sharedThrottle = new Map<string, { last: number; timer: Timer | null; by: string }>()
function broadcastShared(room: Room, activityId: string, by: string) {
  const key = `${room.code}:${activityId}`
  let t = sharedThrottle.get(key)
  if (!t) sharedThrottle.set(key, (t = { last: 0, timer: null, by }))
  t.by = by
  const flush = () => {
    t!.timer = null; t!.last = Date.now()
    bus.broadcast(room.code, { t: 'act:shared', activityId, state: room.state.shared[activityId] ?? {}, by: t!.by })
  }
  const wait = t.last + SHARED_EVERY_MS - Date.now()
  if (wait <= 0 && !t.timer) flush()
  else if (!t.timer) t.timer = setTimeout(() => { flush(); setTimeout(() => { if (!sharedThrottle.get(key)?.timer) sharedThrottle.delete(key) }, SHARED_EVERY_MS) }, Math.max(0, wait))
}
export function sharedState(room: Room, activityId: string) { return room.state.shared[activityId] ?? {} }

// ---------------- abilities / pranks / hints / npc ----------------
export function useAbility(room: Room, user: UserRow, opts: { activityId?: string; note?: string }): { error?: string; hint?: Promise<string> } {
  const s = room.state
  const role = roleOf(room, user.username)
  if (!role) return { error: 'You have no role yet' }
  if (s.status !== 'playing') return { error: 'The game is not running' }
  if ((s.abilityUsed[user.username] ?? 0) >= s.day) return { error: 'You already used your ability today' }
  switch (role.abilityKind) {
    case 'restore':
      s.abilityUsed[user.username] = s.day
      bumpStat(room, user.username, 'abilityUses')
      s.meter = clamp(s.meter + 10)
      log(room, 'ability', `${user.username} (${role.name}) served steaming cocoa for everyone ☕ +10 ${room.way.meter.name}`, user.username)
      toast(room, `☕ ${user.username} served cocoa! +10`, 'good')
      break
    case 'snapshot': {
      const note = String(opts.note ?? '').trim().slice(0, 160)
      if (!note) return { error: 'Write a note to pin' }
      s.abilityUsed[user.username] = s.day
      bumpStat(room, user.username, 'abilityUses')
      s.clues.push({ day: s.day, text: `📸 ${note}`, by: user.username })
      log(room, 'ability', `${user.username} (${role.name}) pinned a snapshot to the clue board.`, user.username)
      break
    }
    case 'reveal': {
      const f = opts.activityId ? findActivity(room, opts.activityId) : null
      if (!f || f.day !== s.day) return { error: 'Choose one of today\'s stations' }
      s.abilityUsed[user.username] = s.day
      bumpStat(room, user.username, 'abilityUses')
      log(room, 'ability', `${user.username} (${role.name}) used their keen eye on "${f.a.title}".`, user.username)
      save(room); bus.refresh(room.code)
      return { hint: ai.activityHint(storyCtxFor(room, langOf(user)), trActivity(room, langOf(user), f.a), 3) }
    }
    default:
      return { error: `${role.name}'s ability is passive — it's always on!` }
  }
  save(room); bus.refresh(room.code)
  return {}
}

export function prank(room: Room, user: UserRow, prankText: string): string | null {
  const s = room.state
  if (s.trickster !== user.username) return 'Only the Trickster can prank'
  if (s.status !== 'playing') return 'The curtain has fallen — no more pranks!'
  if ((s.pranks[user.username] ?? 0) >= s.day) return 'One prank per day!'
  // a Hindi / Hinglish Trickster picks from the translated list: map it back to the tale's prank (same index)
  const tvP = trView(room, langOf(user))
  const pi = tvP ? tvP.way.trickster.pranks.indexOf(prankText) : -1
  const p = room.way.trickster.pranks.find((x) => x === prankText) ?? (pi >= 0 ? room.way.trickster.pranks[pi] : undefined) ?? room.way.trickster.pranks[0]!
  s.pranks[user.username] = s.day
  bumpStat(room, user.username, 'pranks')
  plantForgery(room, false)
  log(room, 'prank', `Mischief afoot! ${p}`)
  bus.broadcast(room.code, { t: 'prank', prank: p })
  save(room); bus.refresh(room.code)
  return null
}

/** The Oracle's last, plainest whisper for a stuck station: what to type / pick. Text only, never submits anything. */
function revealText(a: Activity): string | null {
  switch (a.kind) {
    case 'riddle': return `The Snow Oracle takes pity: the answer is “${a.data.answer}”. Type it in yourselves!`
    case 'cipher': return `The Snow Oracle takes pity: the runes read “${a.data.plaintext}”. Write it out to open the way!`
    case 'count': return `The Snow Oracle takes pity: count ${a.data.answer}. Enter it yourselves!`
    case 'quiz': return `The Snow Oracle takes pity: ${a.data.questions.map((q, i) => `${i + 1}. ${'ABCD'[q.answer]} (${q.options[q.answer]})`).join('  ')}. Pick them yourselves!`
    case 'fib': { const l = a.data.suspects.find((x) => x.isLie); return l ? `The Snow Oracle takes pity: ${l.name} is the one fibbing. Accuse them yourselves!` : null }
    case 'sort': return `The Snow Oracle takes pity: the order is ${a.data.items.join(' → ')}. Arrange it yourselves!`
    case 'mix': return `The Snow Oracle takes pity: the pot needs ${a.data.ingredients.filter((i) => i.correct).map((i) => i.name).join(', ')}. Add them yourselves!`
    case 'sketch': return `The Snow Oracle takes pity: draw ${a.data.subject} and be sure to show ${a.data.features.slice(0, 3).join(', ')}.`
    case 'pitch': return `The Snow Oracle takes pity: speak to this — ${a.data.criteria}. In your own words, at least ${a.data.minWords} of them!`
    case 'hidden': return `The Snow Oracle takes pity: look for ${a.data.items.map((i) => i.name).join(', ')}.`
    default: return null
  }
}

export async function hint(room: Room, user: UserRow, activityId: string): Promise<{ hint?: string; error?: string }> {
  const f = findActivity(room, activityId)
  if (!f) return { error: 'Unknown activity' }
  const s = room.state
  if (s.status !== 'playing' || s.phase !== 'activities' || f.day !== s.day) return { error: 'The Oracle only whispers about today\'s open stations.' }
  const st = s.activities[activityId]
  if (st?.status === 'done') return { error: 'That station is already solved!' }
  if (st && st.status !== 'open') return { error: 'That station has closed for the day.' }
  const n = (s.hints[activityId] ?? 0) + 1
  // After three whispers AND four honest misses the Oracle spells the answer out — the friends still have to type /
  // play it themselves. (Hints never solve anything; there is no pity-solve any more, so this is the way out of a stuck station.)
  const reveal = n === 4 && (st?.attempts ?? 0) >= 4 ? revealText(f.a) : null
  if (n > 3 && !reveal) return { error: n === 4 ? 'The Oracle has said all it can — try the station a few more times and it may take pity (with a bigger hint).' : 'The Oracle has said all it can for this one.' }
  if (n > 4) return { error: 'The Oracle has said all it can for this one.' }
  s.hints[activityId] = n
  // yesterday's vote may have earned a free whisper today
  const free = s.freeHintDay === s.day
  if (free) s.freeHintDay = 0
  else s.meter = clamp(s.meter - 2)
  bumpStat(room, user.username, 'oracleUses')
  log(room, 'ai', `${user.username} consulted the Snow Oracle about "${f.a.title}" (${free ? 'free, thanks to yesterday\'s choice' : '-2'})`, user.username)
  save(room); bus.refresh(room.code)
  if (reveal) return { hint: reveal }
  return { hint: scrubHint(f.a, await ai.activityHint(storyCtxFor(room, langOf(user)), trActivity(room, langOf(user), f.a), n)) }
}

/** Levels 1-3 are nudges: if the model blurted the answer anyway, swap in the tale's own written hint. */
export function scrubHint(a: Activity, text: string): string {
  const flat = (x: string) => ` ${x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `
  const t = flat(text)
  const secrets: string[] = []
  if (a.kind === 'riddle') secrets.push(a.data.answer, ...a.data.accept)
  else if (a.kind === 'cipher') secrets.push(a.data.plaintext)
  else if (a.kind === 'count') secrets.push(String(a.data.answer))
  else if (a.kind === 'fib') { const l = a.data.suspects.find((x) => x.isLie); if (l) secrets.push(l.name) }
  else if (a.kind === 'sort') secrets.push(a.data.items.join(' '))
  else if (a.kind === 'mix') secrets.push(a.data.ingredients.filter((i) => i.correct).map((i) => i.name).join(' '))
  const leaked = secrets.map(flat).filter((x) => x.trim().length > 0).some((x) => t.includes(x))
  if (!leaked) return text
  const fallback = 'hint' in (a.data as object) ? String((a.data as { hint: string }).hint) : ''
  return fallback || 'The Oracle swirls the snow but the words melt away — work together, split the task and trust your eyes!'
}

/** daily villager questions; the 'chatter' role adds NPC_CHATTER_EXTRA (the tales' role text says "three extra") */
export const NPC_BASE_QUESTIONS = 5
export const NPC_CHATTER_EXTRA = 3
export function npcAllowance(room: Room, user: UserRow): { ok: boolean; left: number; perk: string | null } {
  const s = room.state
  const role = roleOf(room, user.username)
  const chatter = role?.abilityKind === 'chatter'
  const limit = NPC_BASE_QUESTIONS + (chatter ? NPC_CHATTER_EXTRA : 0)
  const cur = s.npcQ[user.username]
  const count = cur?.day === s.day ? cur.count : 0
  // this question only exists thanks to the role: say so (the client credits it visibly)
  const perk = chatter && count >= NPC_BASE_QUESTIONS ? `${role!.emoji || '💬'} ${role!.name}` : null
  return { ok: count < limit, left: limit - count, perk }
}
export function countNpcQuestion(room: Room, user: UserRow) {
  const s = room.state
  const cur = s.npcQ[user.username]
  s.npcQ[user.username] = { day: s.day, count: (cur?.day === s.day ? cur.count : 0) + 1 }
  save(room)
}

export const NOTE_MAX = 200
const NOTES_PER_PLAYER_DAY = 3
const NOTES_PER_ROOM = 30
/** Pin a note for tomorrow (persisted with the room, so it survives the 40-line chat replay window). */
export function addNote(room: Room, user: UserRow, text: string): string | null {
  const s = room.state
  const t = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX)
  if (!t) return null
  const notes = (s.notes ??= [])
  const day = s.day + 1
  if (notes.some((n) => n.by === user.username && n.day === day && n.text === t)) return null // duplicate resend
  if (notes.filter((n) => n.by === user.username && n.day === day).length >= NOTES_PER_PLAYER_DAY) return 'You have already pinned 3 notes for tomorrow.'
  if (notes.length >= NOTES_PER_ROOM) return 'The note board is full — no room for another pin.'
  notes.push({ day, text: t, by: user.username, at: Date.now() })
  save(room)
  bus.refresh(room.code)
  return null
}

/** Persist a chat line; returns its stable id (chat:tr translations reference it). */
export function chatLog(room: Room, username: string, text: string): string {
  return ChatRepo.insert(room.code, username, text, Date.now())
}
export { log as roomLog }

// ---------------- the villager buddy (solo tales; see villagerBuddy.ts) ----------------
// A solo player gets one of the tale's friendliest villagers as a friend: hello on Day 1, a line at each
// station, a cheer per solve, its own lantern at the bonfire (a tie-breaker only), a place in the storybook.
// It steps aside with a goodbye when an AI pet is paired or a friend joins, and comes back if they go.
function buddySay(room: Room, text: string, mood: BuddyMood) {
  const b = room.state.buddy
  if (!b) return
  b.last = Date.now()
  const msg: ServerMsg = { t: 'buddy:say', npcId: b.npcId, name: b.name, text, mood }
  queueMicrotask(() => bus.broadcast(room.code, msg)) // may be called while a refresh is being built
}
const buddyOn = (room: Room) => { const b = room.state.buddy; return b?.on && room.state.status === 'playing' ? b : null }
function buddyHello(room: Room, rows: UserRow[]) {
  const b = room.state.buddy
  if (!b) return
  const u = rows[0]?.username ?? 'friend'
  b.greeted = true
  if (!b.days.includes(room.state.day)) b.days.push(room.state.day)
  buddySay(room, buddyLines.hello(b, u, room.way.theme === 'dark'), 'hello')
  log(room, 'system', `🤝 ${buddyWho(b)} fell into step beside ${u}.`)
}

/** Create / dismiss / recall the buddy for who is here right now. Idempotent and cheap (snapshots call it). */
export function buddySync(room: Room, rows?: UserRow[]) {
  const s = room.state
  if (s.status !== 'playing') return
  const ms = rows ?? members(room)
  const pets = Object.values(s.companions ?? {})
  const want = wantBuddy(ms.length, pets.length)
  const b = s.buddy
  if (!b) {
    if (ms.length !== 1) return
    const npc = pickBuddy(room.way)
    if (!npc) return
    s.buddy = newBuddy(npc, want.on, want.why)
    if (want.on && s.phase === 'activities') buddyHello(room, ms)
    save(room)
    return
  }
  if (b.on === want.on) return
  const u = ms[0]?.username ?? 'friend'
  if (!want.on) {
    b.on = false; b.why = want.why
    if (b.greeted) {
      buddySay(room, buddyLines.bye(b, want.why ?? 'friends', pets[0]?.kind), 'bye')
      log(room, 'system', want.why === 'pet' ? `🏮 ${b.name} said hello to ${u}'s new companion and wandered home.` : `🏮 ${b.name} saw ${u}'s friends arrive and wandered home, smiling.`)
    }
  } else {
    b.on = true; b.why = null
    if (!b.greeted) { if (s.phase === 'activities') buddyHello(room, ms) }
    else if (ms.length === 1) {
      buddySay(room, buddyLines.back(b, u), 'back')
      log(room, 'system', `🏮 ${b.name} came back to walk with ${u}.`)
    }
  }
  save(room)
}

/** The stations open: hello on the first day together, good morning after that. */
function buddyMorning(room: Room) {
  buddySync(room)
  const b = buddyOn(room)
  if (!b) return
  const rows = members(room)
  if (!b.greeted) return buddyHello(room, rows)
  if (!b.days.includes(room.state.day)) b.days.push(room.state.day)
  buddySay(room, buddyLines.morning(b, rows[0]?.username ?? 'friend', room.state.day), 'morning')
}

/** The player stepped into a station: one short aside (canned; now and then the villager's own AI voice). */
function buddyStation(code: string, activityId: string, username: string) {
  const room = rooms.get(code)
  if (!room) return
  const b = buddyOn(room)
  const s = room.state
  if (!b || s.phase !== 'activities' || !isTodayActivity(room, activityId) || s.activities[activityId]?.status === 'done') return
  const key = `${s.day}:${activityId}`
  if (b.seen.includes(key)) return
  const wait = b.last + SAY_GAP_MS - Date.now()
  // just spoke: say it once the last line has had its moment (if the player is still at it)
  if (wait > 0) { setTimeout(() => { if (presenceOf(code, activityId).includes(username)) buddyStation(code, activityId, username) }, wait + 50); return }
  if (!members(room).some((m) => m.username === username)) return
  const a = findActivity(room, activityId)?.a
  if (!a) return
  b.seen.push(key)
  if (b.seen.length > 40) b.seen.splice(0, b.seen.length - 40)
  const canned = buddyLines.station(b, a.kind, key)
  const npc = room.way.npcs.find((n) => n.id === b.npcId)
  if (!npc || !ai.aiEnabled() || !takeAiLine(b, s.day)) { buddySay(room, canned, 'station'); save(room); return }
  b.last = Date.now() // hold the floor while the villager thinks
  const day = s.day
  const ask = `(An aside, not a question: you are walking with ${username} and you have both just reached the station "${a.title}", a ${a.kind} puzzle. Say ONE short, warm, in-character line to ${username}, at most 14 words. No hints, no answers.)`
  let reply: Promise<string>
  try { reply = ai.npcChat(storyCtx(room), npc, username, ask, []).text } catch { reply = Promise.resolve('') }
  Promise.race([reply, new Promise<string>((r) => setTimeout(() => r(''), 7_000))]).then((t) => {
    if (room.state.buddy !== b || !b.on || room.state.day !== day || room.state.phase !== 'activities') return
    buddySay(room, oneLine(t) ?? canned, 'station')
  }, () => buddySay(room, canned, 'station'))
  save(room)
}

/** A solve gets a cheer; a miss now and then gets a chin-up. */
function buddyAfterSubmit(room: Room, username: string, ok: boolean, activityId: string, attempts: number) {
  const b = buddyOn(room)
  if (!b) return
  const now = Date.now()
  if (ok) buddySay(room, buddyLines.cheer(b, username, activityId), 'cheer')
  else if (now - b.lastChin > 45_000 && now - b.last > SAY_GAP_MS) { b.lastChin = now; buddySay(room, buddyLines.chin(b, `${activityId}${attempts}`), 'chin') }
}

/** The vote opens: the buddy lights its own lantern, with a reason (it never outvotes the player). */
function buddyVote(room: Room) {
  const b = buddyOn(room)
  if (!b) return
  const s = room.state, day = s.day, dk = String(day)
  const pick = chooseVote(room.way, day, b, s.voices?.[dk])
  const label = pick && today(room).vote.options.find((o) => o.id === pick.optionId)?.label
  if (!pick || !label) return
  const key = buddyKey(b.name)
  s.votes[dk] = { ...(s.votes[dk] ?? {}), [key]: pick.optionId }
  ;((s.voteReasons ??= {})[dk] ??= {})[key] = pick.reason
  if (!b.days.includes(day)) b.days.push(day)
  log(room, 'vote', `🏮 ${b.name} lit a lantern for “${label}” — “${pick.reason}”`)
  buddySay(room, buddyLines.vote(label, pick.reason), 'vote')
}

/** The player lit their lantern: the buddy agrees, or graciously comes round. */
function buddyReact(room: Room, username: string, optionId: string) {
  const b = buddyOn(room)
  if (!b || Date.now() - b.last < 2_500) return
  const mine = room.state.votes[String(room.state.day)]?.[buddyKey(b.name)]
  if (!mine || !members(room).some((m) => m.username === username)) return
  buddySay(room, buddyLines.react(b, mine === optionId, `${room.state.day}${optionId}`), 'react')
}

/** The ending: one last line in the village. */
function buddyFinale(room: Room, win: boolean) {
  const b = room.state.buddy
  if (!b?.on || !b.days.length) return
  buddySay(room, buddyLines.finale(b, members(room)[0]?.username ?? 'friend', win), 'finale')
}

/** Storybook: the chapter credits the buddy as a friend if the narrator left them out (finale: a thank-you). */
function buddyCredit(room: Room, day: number, text: string, final = false): string {
  const b = room.state.buddy
  if (!b || !b.days.length || (!final && !b.days.includes(day))) return text
  const u = members(room)[0]?.username ?? 'friend'
  if (final) return text.includes(`thank you, ${b.name}`) || text.includes(`Thank you, ${b.name}`) ? text : `${text}\n\n${chapterCredit(b, u, undefined, true)}`
  if (text.includes(b.name)) return text
  const opt = room.state.votes[String(day)]?.[buddyKey(b.name)]
  const label = room.way.days[day - 1]?.vote.options.find((o) => o.id === opt)?.label
  return `${text}\n\n${chapterCredit(b, u, label)}`
}

// ---------------- idle cache eviction ----------------
// Rooms nobody has had open for ROOM_EVICT_MS release every per-room side table (the room itself stays: repo/rooms.ts holds all of them)
// so a long-running server doesn't grow without bound.
setInterval(() => {
  const now = Date.now()
  for (const [code, room] of rooms) {
    if (bus.online(code).size > 0 || saveTimers.has(code)) continue
    const idle = now - (lastOnline.get(code) ?? room.createdAt)
    if (idle < ROOM_EVICT_MS) continue
    hostOfflineSince.delete(code); clearTimeout(hostTimers.get(code)); hostTimers.delete(code)
    clearTimeout(voteTimers.get(code)); voteTimers.delete(code)
    actPresence.delete(code)
    if (idle > LOBBY_IDLE_MS) lastOnline.delete(code)
  }
}, 5 * 60_000).unref?.()

// ---------------- village decorations ----------------
// Every solved station drops one decoration into the group's shared box (kind by day + station slot, see
// DECOR_BY_DAY); finishing a whole day adds a snowman. Anyone in the room can hang one on a door, along the
// eaves or out on the snow. Payouts are idempotent (keyed by activity id / day), so rooms that existed
// before decorations get their earned box the first time they are touched.
type DecorStore = { inv: Partial<Record<DecorKind, number>>; placed: PlacedDecor[]; seq: number; earned: number; awarded: string[] }

/** The room's decoration box; rooms from before decorations get everything they already earned on first touch. */
function decorStore(room: Room): DecorStore {
  const s = room.state
  if (!s.decor) {
    s.decor = { inv: {}, placed: [], seq: 0, earned: 0, awarded: [] }
    awardDecor(room)
  }
  return s.decor
}

/** Pays out every reward that is due and not yet paid; returns the kinds just added. */
function awardDecor(room: Room): DecorKind[] {
  const s = room.state
  const d = (s.decor ??= { inv: {}, placed: [], seq: 0, earned: 0, awarded: [] })
  if (s.status === 'lobby') return []
  const paid = new Set(d.awarded)
  const out: DecorKind[] = []
  const give = (key: string, kind: DecorKind) => {
    if (paid.has(key)) return
    paid.add(key); d.awarded.push(key)
    d.inv[kind] = (d.inv[kind] ?? 0) + 1
    d.earned += 1
    out.push(kind)
  }
  room.way.days.forEach((day, di) => {
    const pool = DECOR_BY_DAY[di % DECOR_BY_DAY.length]!
    let all = day.activities.length > 0
    day.activities.forEach((a, i) => {
      if (s.activities[a.id]?.status === 'done') give(`a:${a.id}`, pool[i % pool.length]!)
      else all = false
    })
    if (all) give(`day:${di + 1}`, 'snowman')
  })
  return out
}

function decorView(room: Room): DecorState {
  const d = decorStore(room)
  return { inv: d.inv, placed: d.placed, earned: d.earned }
}

/** `near` = the placer's last known position (they walk over to hang it). */
export function placeDecor(room: Room, user: UserRow, msg: { kind?: unknown; x?: unknown; z?: unknown; spot?: unknown }, near: Vec3 | null): string | null {
  const s = room.state
  if (s.status === 'lobby') return 'Decorations arrive once the adventure begins'
  const kind = String(msg.kind) as DecorKind
  if (!(DECOR_KINDS as readonly string[]).includes(kind)) return 'Unknown decoration'
  const spot = String(msg.spot ?? '').slice(0, 12)
  const m = DECOR_SPOT_RE.exec(spot)
  if (!m || (m[1] === 'g' ? 'ground' : m[1]) !== DECOR_SPOT[kind]) return 'That does not hang there'
  const x = Number(msg.x), z = Number(msg.z)
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 'That spot is out of the village'
  const r = Math.hypot(x, z)
  if (r < DECOR_MIN_R || r > DECOR_MAX_R) return 'That spot is out of the village'
  if (near && Math.hypot(near[0] - x, near[2] - z) > 9) return 'Walk a little closer to hang it!'
  const d = decorStore(room)
  if ((d.inv[kind] ?? 0) < 1) return 'Your group has none of those left — finish a station to earn more!'
  if (d.placed.length >= DECOR_MAX_PLACED) return 'The village is decorated to the rooftops!'
  if (d.placed.some((p) => p.spot === spot)) return 'Someone already decorated that spot'
  if (m[1] === 'g' && d.placed.some((p) => p.spot.startsWith('g:') && Math.hypot(p.x - x, p.z - z) < 0.9)) return 'Too close to another decoration'
  d.inv[kind] = (d.inv[kind] ?? 0) - 1
  if (!d.inv[kind]) delete d.inv[kind]
  const placed: PlacedDecor = { id: ++d.seq, kind, x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, spot, by: user.username, at: Date.now(), day: s.day }
  d.placed.push(placed)
  const what: Record<DecorKind, string> = {
    wreath: 'hung a wreath on a cottage door', garland: 'draped a garland along a roof', starlights: 'strung star lights under the eaves',
    lantern: 'lit a lantern in the snow', candles: 'set out a cluster of candles', snowman: 'built a snowman',
  }
  log(room, 'system', `🎄 ${user.username} ${what[kind]}. (${d.placed.length} decorations in the village)`, user.username)
  bus.broadcast(room.code, { t: 'decor:placed', d: placed })
  save(room)
  bus.refresh(room.code)
  return null
}
