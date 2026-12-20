/**
 * Snowball Frolic: an optional 90-second mini-mode anyone can start from the plaza. Authoritative, in-memory
 * round state per room (never persisted: a restart just means no round). It only counts snowballs the room
 * already throws, so it can never block a station or touch the story; the only story trace is one warm line
 * in the chronicle when the round ends.
 *  - teams: Lanterns vs Snowdrifts (auto-balanced); a hit on a friend of the other team scores 1 for yours.
 *  - giant: everyone vs the giant snowman; each snowball that lands on it chips its snow, it "melts into giggles" at 0 (everyone wins).
 * Nobody is hurt, there is no losing screen: a round that runs out ends in a hug.
 */
import type { FrolicMode, FrolicPublic, FrolicResult, ServerMsg } from './protocol'
import * as R from './rooms'

type Bus = { broadcast(code: string, msg: ServerMsg): void; refresh(code: string): void; online(code: string): Set<string> }
let bus: Bus = { broadcast() {}, refresh() {}, online: () => new Set() }
export const attachFrolic = (b: Bus) => { bus = b }

export const FROLIC_MS = Number(process.env.FROLIC_MS) || 90_000
export const FROLIC_COOLDOWN_MS = Number(process.env.FROLIC_COOLDOWN_MS) || 15_000
export const TEAM_NAMES = ['Lanterns', 'Snowdrifts'] as const
const PER_PLAYER_GAP_MS = 250 // a player's scoring actions are at most 4/s, whatever the socket allows
const BROADCAST_GAP_MS = 250 // score updates coalesce to 4/s per room (26 players safe)
const MAX_PLAYERS = 40

type Round = {
  id: string; mode: FrolicMode; startedBy: string; startedAt: number; endsAt: number
  teams: Record<string, 0 | 1>; per: Record<string, number>; score: [number, number]
  giantHp: number; giantMax: number
  lastAct: Map<string, number>; timer: ReturnType<typeof setTimeout>; flush: ReturnType<typeof setTimeout> | null; lastSent: number
}
const rounds = new Map<string, Round>()
const endedAt = new Map<string, number>()
let seq = 0

const pub = (r: Round): FrolicPublic => ({ id: r.id, mode: r.mode, startedBy: r.startedBy, endsAt: r.endsAt, teams: r.teams, per: r.per, score: r.score, giant: r.mode === 'giant' ? { hp: r.giantHp, max: r.giantMax } : undefined })

/** Current round as sent to a (re)connecting client, or null. */
export const current = (code: string): FrolicPublic | null => { const r = rounds.get(code); return r ? pub(r) : null }

function assign(r: Round, u: string) {
  if (r.mode !== 'teams' || r.teams[u] !== undefined || Object.keys(r.teams).length >= MAX_PLAYERS) return
  const n = [0, 0]; for (const t of Object.values(r.teams)) n[t]++
  r.teams[u] = n[0] < n[1] ? 0 : n[1] < n[0] ? 1 : (Math.random() < 0.5 ? 0 : 1)
}
/** Late arrivals (and anyone who first acts mid-round) join the smaller team; null if no round. */
export function join(code: string, u: string) { const r = rounds.get(code); if (!r) return; if (r.mode === 'teams') { assign(r, u); push(code, r) } else r.per[u] ??= 0 }

function push(code: string, r: Round, now = false) {
  const wait = r.lastSent + BROADCAST_GAP_MS - Date.now()
  if (now || wait <= 0) { if (r.flush) { clearTimeout(r.flush); r.flush = null } r.lastSent = Date.now(); bus.broadcast(code, { t: 'frolic:state', f: pub(r) }); return }
  if (!r.flush) r.flush = setTimeout(() => { r.flush = null; if (rounds.get(code) === r) { r.lastSent = Date.now(); bus.broadcast(code, { t: 'frolic:state', f: pub(r) }) } }, wait)
}

export function start(room: R.Room, username: string, modeIn: unknown): string | null {
  const code = room.code
  if (rounds.has(code)) return 'A frolic is already underway, join in!'
  if (Date.now() - (endedAt.get(code) ?? 0) < FROLIC_COOLDOWN_MS) return 'The snow needs a breather before the next frolic.'
  const mode: FrolicMode = modeIn === 'giant' ? 'giant' : 'teams'
  const online = [...bus.online(code)].slice(0, MAX_PLAYERS)
  if (!online.includes(username)) return null
  const now = Date.now()
  const r: Round = {
    id: `f${now.toString(36)}${(seq++ % 1296).toString(36)}`, mode, startedBy: username, startedAt: now, endsAt: now + FROLIC_MS,
    teams: {}, per: {}, score: [0, 0], giantHp: 0, giantMax: 0, lastAct: new Map(), flush: null, lastSent: 0,
    timer: setTimeout(() => finish(code), FROLIC_MS + 50),
  }
  // shuffle so the same names do not always land on the same side
  const order = online.map((u) => [Math.random(), u] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1])
  for (const u of order) { r.per[u] = 0; assign(r, u) }
  // a giant with about 5 scoops of snow per friend: 90 s of throwing at ~1 per 1.5 s each is a fair, winnable fight
  r.giantMax = r.giantHp = Math.max(20, order.length * 14)
  rounds.set(code, r)
  push(code, r, true)
  return null
}

const ok = (r: Round, u: string) => { const now = Date.now(); if (now >= r.endsAt || now - (r.lastAct.get(u) ?? 0) < PER_PLAYER_GAP_MS) return false; r.lastAct.set(u, now); return true }

/** A validated hit (target is online, not self). Returns true if it scored. */
export function onHit(code: string, u: string, target: string): boolean {
  const r = rounds.get(code)
  if (!r || r.mode !== 'teams' || !ok(r, u)) return false
  assign(r, u); assign(r, target)
  const a = r.teams[u], b = r.teams[target]
  if (a === undefined || b === undefined || a === b) return false
  r.score[a]++; r.per[u] = (r.per[u] ?? 0) + 1
  push(code, r)
  return true
}

/** A snowball that reached the giant's hit-circle (reported by the thrower's client) chips the giant. */
export function onGiantHit(code: string, u: string): boolean {
  const r = rounds.get(code)
  if (!r || r.mode !== 'giant' || r.giantHp <= 0 || !ok(r, u)) return false
  r.giantHp--; r.score[0]++; r.per[u] = (r.per[u] ?? 0) + 1
  if (r.giantHp <= 0) { finish(code); return true }
  push(code, r)
  return true
}

export function finish(code: string) {
  const r = rounds.get(code); if (!r) return
  rounds.delete(code); clearTimeout(r.timer); if (r.flush) clearTimeout(r.flush)
  endedAt.set(code, Date.now())
  const top = Object.entries(r.per).sort((a, b) => b[1] - a[1])[0]
  const mvp = top && top[1] > 0 ? { u: top[0], pts: top[1] } : null
  const total = r.score[0] + r.score[1]
  const giantDown = r.mode === 'giant' && r.giantHp <= 0
  const winner: FrolicResult['winner'] = r.mode === 'giant' ? (giantDown ? 'all' : 'giant') : r.score[0] === r.score[1] ? 'tie' : r.score[0] > r.score[1] ? 0 : 1
  const team = (u: string) => (r.mode === 'teams' && r.teams[u] !== undefined ? r.teams[u] : undefined)
  const result: FrolicResult = { id: r.id, mode: r.mode, winner, score: r.score, giantLeft: r.mode === 'giant' ? r.giantHp : undefined, giantMax: r.mode === 'giant' ? r.giantMax : undefined, mvp: mvp ? { ...mvp, team: team(mvp.u) } : null, per: r.per, teams: r.teams, players: Object.keys(r.per).length, line: '' }
  result.line = lineFor(result)
  bus.broadcast(code, { t: 'frolic:state', f: null })
  bus.broadcast(code, { t: 'frolic:end', result })
  if (total > 0) {
    void R.withRoom(code, (room) => {
      room.state.chronicle.push({ day: room.state.day, text: result.line })
      if (room.state.chronicle.length > 200) room.state.chronicle.splice(0, room.state.chronicle.length - 200)
      R.log(room, 'system', `❄️ ${result.line}`)
      bus.refresh(code)
    }).catch((e) => console.error('[frolic]', e))
  }
}

function lineFor(x: FrolicResult): string {
  const mv = x.mvp ? ` ${x.mvp.u} threw the brightest snowballs (${x.mvp.pts}).` : ''
  if (x.mode === 'giant') return x.winner === 'all'
    ? `Together the friends melted the giant snowman into giggles with ${x.score[0]} snowballs.${mv}`
    : `The giant snowman stood tall through the Snowball Frolic, chuckling at ${x.score[0]} snowballs. Next time!${mv}`
  const [a, b] = x.score
  if (x.winner === 'tie') return `The Snowball Frolic ended in a tie, Lanterns ${a}, Snowdrifts ${b}, and everyone shared cocoa.${mv}`
  return `The ${TEAM_NAMES[x.winner as 0 | 1]} won the Snowball Frolic, ${Math.max(a, b)} to ${Math.min(a, b)}, and everyone shared cocoa.${mv}`
}

/** Room emptied: drop the round quietly. */
export function dropRoom(code: string) { const r = rounds.get(code); if (r) { clearTimeout(r.timer); if (r.flush) clearTimeout(r.flush); rounds.delete(code) } endedAt.delete(code) }
