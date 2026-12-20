import { eq, notInArray, and, sql } from 'drizzle-orm'
import { db, type Tx } from '../db'
import { rooms, roomActivities, roomCompanions, users, roomMembers, type RoomRow } from '../schema'
import type { Way } from '../game/schema'
import type { RoomState } from '../game/rooms'
import * as WQ from './queue'
import { splitState, joinState } from './roomCodec'
import type { UserRow } from '../schema'

/** A room as the game sees it, minus derived fields (the `way` of a hand-made tale is looked up by wayId). */
export type StoredRoom = { code: string; name: string; wayId: number; customWay: Way | null; hostId: number; createdAt: number; updatedAt: number; state: RoomState }

/**
 * Rooms. Every room is held in memory (the live `state` object IS the cache — game code mutates it in place) and is
 * written through `persist()`: coalesced per room, serialized on the write queue, one transaction per write
 * (rooms row + station rows + pets), so a restart restores every room exactly. Hot paths never wait on the database.
 */
const store = new Map<string, StoredRoom>()
/** what was last written per room, so only changed station / pet rows are sent */
const written = new Map<string, { acts: Map<string, string>; comps: Map<string, string> }>()
const pending = new Map<string, Promise<void>>()
const failed = new Set<string>()

function toRow(s: StoredRoom, parts: ReturnType<typeof splitState>['room']): typeof rooms.$inferInsert {
  return { code: s.code, name: s.name, way_id: s.wayId, custom_way: s.customWay, host_id: s.hostId, created_at: s.createdAt, updated_at: s.updatedAt, ...parts }
}

async function writeTx(tx: Tx, s: StoredRoom) {
  const parts = splitState(s.state)
  const row = toRow(s, parts.room)
  const { code: _c, created_at: _ca, ...upd } = row
  await tx.insert(rooms).values(row).onConflictDoUpdate({ target: rooms.code, set: upd })
  const w = written.get(s.code)
  const actKeys = new Map(parts.activities.map((a) => [a.activity_id, JSON.stringify(a)]))
  const changed = parts.activities.filter((a) => w?.acts.get(a.activity_id) !== actKeys.get(a.activity_id))
  if (changed.length) {
    await tx.insert(roomActivities).values(changed.map((a) => ({ ...a, room_code: s.code }))).onConflictDoUpdate({
      target: [roomActivities.room_code, roomActivities.activity_id],
      set: { status: sql`excluded.status`, attempts: sql`excluded.attempts`, score: sql`excluded.score`, solved_by: sql`excluded.solved_by`, submitter: sql`excluded.submitter`, solved_at: sql`excluded.solved_at`, day: sql`excluded.day`, phase: sql`excluded.phase` },
    })
  }
  const ids = parts.activities.map((a) => a.activity_id)
  if (w && [...w.acts.keys()].some((k) => !actKeys.has(k))) {
    await tx.delete(roomActivities).where(and(eq(roomActivities.room_code, s.code), ids.length ? notInArray(roomActivities.activity_id, ids) : sql`true`))
  }
  const compKeys = new Map(parts.companions.map((c) => [c.owner, JSON.stringify(c)]))
  const compChanged = parts.companions.filter((c) => w?.comps.get(c.owner) !== compKeys.get(c.owner))
  if (compChanged.length) {
    await tx.insert(roomCompanions).values(compChanged.map((c) => ({ ...c, room_code: s.code }))).onConflictDoUpdate({
      target: [roomCompanions.room_code, roomCompanions.owner],
      set: { pair_id: sql`excluded.pair_id`, kind: sql`excluded.kind`, name: sql`excluded.name`, paused: sql`excluded.paused`, can_vote: sql`excluded.can_vote`, expires_at: sql`excluded.expires_at`, data: sql`excluded.data` },
    })
  }
  const owners = parts.companions.map((c) => c.owner)
  if (!w || [...w.comps.keys()].some((k) => !compKeys.has(k))) {
    await tx.delete(roomCompanions).where(and(eq(roomCompanions.room_code, s.code), owners.length ? notInArray(roomCompanions.owner, owners) : sql`true`))
  }
  return { acts: actKeys, comps: compKeys }
}

/** the live game Room (structural, so the repo never imports game code at runtime) */
export type PersistableRoom = { code: string; name: string; wayId: number; customWay: boolean; way: Way; hostId: number; state: RoomState }

export const RoomsRepo = {
  /** Read every room (+ stations + pets) and rebuild its RoomState. */
  async load() {
    store.clear(); written.clear()
    const [rs, acts, comps] = await Promise.all([db.select().from(rooms), db.select().from(roomActivities), db.select().from(roomCompanions)])
    const actsBy = new Map<string, typeof acts>(), compsBy = new Map<string, typeof comps>()
    for (const a of acts) { let l = actsBy.get(a.room_code); if (!l) actsBy.set(a.room_code, (l = [])); l.push(a) }
    for (const c of comps) { let l = compsBy.get(c.room_code); if (!l) compsBy.set(c.room_code, (l = [])); l.push(c) }
    for (const r of rs) {
      const state = joinState(r as RoomRow, actsBy.get(r.code) ?? [], compsBy.get(r.code) ?? [])
      store.set(r.code, { code: r.code, name: r.name, wayId: r.way_id, customWay: (r.custom_way as Way | null) ?? null, hostId: r.host_id, createdAt: r.created_at, updatedAt: r.updated_at, state })
      const parts = splitState(state)
      written.set(r.code, { acts: new Map(parts.activities.map((a) => [a.activity_id, JSON.stringify(a)])), comps: new Map(parts.companions.map((c) => [c.owner, JSON.stringify(c)])) })
    }
  },
  get: (code: string): StoredRoom | undefined => store.get(code),
  has: (code: string) => store.has(code),
  all: (): StoredRoom[] => [...store.values()],
  /** newest-activity first */
  recent: (limit: number): StoredRoom[] => [...store.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit),
  /** way ids of the hand-made tales most recently active (translation pre-warm) */
  recentStockWayIds: (n: number): number[] => [...store.values()].filter((r) => !r.customWay).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, n).map((r) => r.wayId),
  /** way ids of the hand-made tales most recently started (newest first) */
  recentStockWayIdsByCreated: (n: number): number[] => [...store.values()].filter((r) => !r.customWay).sort((a, b) => b.createdAt - a.createdAt).slice(0, n).map((r) => r.wayId),
  wayIdsHostedBy: (userId: number): number[] => [...store.values()].filter((r) => r.hostId === userId).map((r) => r.wayId),

  /**
   * Register a brand-new room and make it durable in ONE transaction together with the host's membership
   * (rooms row, station rows, users.room_code, room_members). Returns once committed.
   */
  async create(s: StoredRoom, host: UserRow): Promise<void> {
    store.set(s.code, s)
    await WQ.run('rooms.create', async (d) => {
      const w = await d.transaction(async (tx) => {
        const w = await writeTx(tx, s)
        await tx.update(users).set({ room_code: s.code }).where(eq(users.id, host.id))
        await tx.insert(roomMembers).values({ room_code: s.code, user_id: host.id, joined_at: Date.now() }).onConflictDoNothing()
        return w
      })
      written.set(s.code, w)
    })
  },

  /**
   * Write a room (rooms row + changed station rows + pets) in one transaction. Coalesced: if a write for this room is
   * already waiting in the queue, it will pick up the latest state and this call returns the same promise.
   * Never rejects (failures are logged and retried by the sweep below).
   */
  persist(room: PersistableRoom): Promise<void> {
    const s = store.get(room.code)
    if (!s) return Promise.resolve()
    s.name = room.name; s.wayId = room.wayId; s.customWay = room.customWay ? room.way : null; s.hostId = room.hostId; s.state = room.state
    s.updatedAt = Date.now()
    const waiting = pending.get(s.code)
    if (waiting) return waiting
    const p = WQ.run('rooms.persist', async (d) => {
      pending.delete(s.code)
      const w = await d.transaction((tx) => writeTx(tx, s))
      written.set(s.code, w); failed.delete(s.code)
    }).catch(() => { failed.add(s.code) })
    pending.set(s.code, p)
    return p
  },
  /** retry rooms whose last write failed (called by a timer) */
  retryFailed(room: (code: string) => PersistableRoom | undefined) {
    for (const code of [...failed]) { const r = room(code); if (r) void RoomsRepo.persist(r); else failed.delete(code) }
  },
  failedCount: () => failed.size,
  async countDb() { return Number((await db.execute(sql`select count(*) as n from rooms`))[0]!.n) },
  async countActivitiesDb() { return Number((await db.execute(sql`select count(*) as n from room_activities`))[0]!.n) },
  /** direct database read of one room's structured columns (verification scripts) */
  async fetchRow(code: string) { return (await db.select().from(rooms).where(eq(rooms.code, code)))[0] },
  async fetchActivities(code: string) { return db.select().from(roomActivities).where(eq(roomActivities.room_code, code)) },
}
