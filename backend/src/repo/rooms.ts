import { eq, notInArray, and, sql, desc, isNull } from 'drizzle-orm'
import { db, type Tx } from '../db'
import { rooms, roomActivities, roomCompanions, users, roomMembers, type RoomRow } from '../schema'
import type { Way } from '../game/schema'
import type { RoomState } from '../game/rooms'
import { splitState, joinState } from './roomCodec'
import type { UserRow } from '../schema'

/** A room as the game sees it, minus derived fields (the `way` of a hand-made tale is looked up by wayId). */
export type StoredRoom = { code: string; name: string; wayId: number; customWay: Way | null; hostId: number; createdAt: number; updatedAt: number; state: RoomState }

/**
 * Rooms. NO cache: the database is the single source of truth. game/rooms.ts `withRoom()` loads a room (fresh, under a
 * per-room async mutex), the game code mutates it, and `persist()` writes back in ONE transaction (rooms row + changed
 * station rows + pets), diffing against the snapshot taken at load time so untouched rows are never rewritten.
 */
export type Snapshot = { meta: string; acts: Map<string, string>; comps: Map<string, string> }

function metaKey(s: StoredRoom, parts: ReturnType<typeof splitState>) {
  return JSON.stringify([s.name, s.wayId, s.customWay ? 1 : 0, s.hostId, parts.room])
}
export function snapshotOf(s: StoredRoom): Snapshot {
  const parts = splitState(s.state)
  return { meta: metaKey(s, parts), acts: new Map(parts.activities.map((a) => [a.activity_id, JSON.stringify(a)])), comps: new Map(parts.companions.map((c) => [c.owner, JSON.stringify(c)])) }
}

async function writeTx(tx: Tx, s: StoredRoom, before: Snapshot | null): Promise<void> {
  const parts = splitState(s.state)
  const row: typeof rooms.$inferInsert = { code: s.code, name: s.name, way_id: s.wayId, custom_way: s.customWay, host_id: s.hostId, created_at: s.createdAt, updated_at: s.updatedAt, ...parts.room }
  const { code: _c, created_at: _ca, ...upd } = row
  if (!before || before.meta !== metaKey(s, parts)) await tx.insert(rooms).values(row).onConflictDoUpdate({ target: rooms.code, set: upd })
  const actKeys = new Map(parts.activities.map((a) => [a.activity_id, JSON.stringify(a)]))
  const changed = parts.activities.filter((a) => before?.acts.get(a.activity_id) !== actKeys.get(a.activity_id))
  if (changed.length) {
    await tx.insert(roomActivities).values(changed.map((a) => ({ ...a, room_code: s.code }))).onConflictDoUpdate({
      target: [roomActivities.room_code, roomActivities.activity_id],
      set: { status: sql`excluded.status`, attempts: sql`excluded.attempts`, score: sql`excluded.score`, solved_by: sql`excluded.solved_by`, submitter: sql`excluded.submitter`, solved_at: sql`excluded.solved_at`, day: sql`excluded.day`, phase: sql`excluded.phase` },
    })
  }
  if (before && [...before.acts.keys()].some((k) => !actKeys.has(k))) {
    const ids = parts.activities.map((a) => a.activity_id)
    await tx.delete(roomActivities).where(and(eq(roomActivities.room_code, s.code), ids.length ? notInArray(roomActivities.activity_id, ids) : sql`true`))
  }
  const compKeys = new Map(parts.companions.map((c) => [c.owner, JSON.stringify(c)]))
  const compChanged = parts.companions.filter((c) => before?.comps.get(c.owner) !== compKeys.get(c.owner))
  if (compChanged.length) {
    await tx.insert(roomCompanions).values(compChanged.map((c) => ({ ...c, room_code: s.code }))).onConflictDoUpdate({
      target: [roomCompanions.room_code, roomCompanions.owner],
      set: { pair_id: sql`excluded.pair_id`, kind: sql`excluded.kind`, name: sql`excluded.name`, paused: sql`excluded.paused`, can_vote: sql`excluded.can_vote`, expires_at: sql`excluded.expires_at`, data: sql`excluded.data` },
    })
  }
  if (before && [...before.comps.keys()].some((k) => !compKeys.has(k))) {
    const owners = parts.companions.map((c) => c.owner)
    await tx.delete(roomCompanions).where(and(eq(roomCompanions.room_code, s.code), owners.length ? notInArray(roomCompanions.owner, owners) : sql`true`))
  }
}

export type OpenRoomRow = { code: string; name: string; wayId: number; wayTitle: string | null; theme: string | null; hostId: number; hostName: string | null; members: number; status: string; updatedAt: number }

export const RoomsRepo = {
  /** One fresh read of a room (+ stations + pets). */
  async load(code: string): Promise<StoredRoom | null> {
    const r = (await db.select().from(rooms).where(eq(rooms.code, code)).limit(1))[0]
    if (!r) return null
    const [acts, comps] = await Promise.all([db.select().from(roomActivities).where(eq(roomActivities.room_code, code)), db.select().from(roomCompanions).where(eq(roomCompanions.room_code, code))])
    return { code: r.code, name: r.name, wayId: r.way_id, customWay: (r.custom_way as Way | null) ?? null, hostId: r.host_id, createdAt: r.created_at, updatedAt: r.updated_at, state: joinState(r as RoomRow, acts, comps) }
  },
  async exists(code: string): Promise<boolean> { return (await db.select({ c: rooms.code }).from(rooms).where(eq(rooms.code, code)).limit(1)).length > 0 },
  /** Rooms still open (not finished), newest activity first, with member count + host name — the lobby list. */
  async openRooms(limit: number): Promise<OpenRoomRow[]> {
    const rows = await db.execute(sql`select r.code, r.name, r.way_id, r.custom_way->>'title' as way_title, r.custom_way->>'theme' as theme, r.host_id, h.username as host_name,
      (select count(*) from users u where u.room_code = r.code) as members, r.status, r.updated_at
      from rooms r left join users h on h.id = r.host_id where r.status <> 'finished' order by r.updated_at desc limit ${limit}`)
    return rows.map((x) => ({ code: x.code as string, name: x.name as string, wayId: Number(x.way_id), wayTitle: (x.way_title as string | null) ?? null, theme: (x.theme as string | null) ?? null, hostId: Number(x.host_id), hostName: (x.host_name as string | null) ?? null, members: Number(x.members), status: x.status as string, updatedAt: Number(x.updated_at) }))
  },
  /** way ids of the hand-made tales most recently active (translation pre-warm) */
  async recentStockWayIds(n: number): Promise<number[]> {
    return (await db.select({ w: rooms.way_id }).from(rooms).where(isNull(rooms.custom_way)).orderBy(desc(rooms.updated_at)).limit(n)).map((r) => r.w)
  },
  /** way ids of the hand-made tales most recently started (newest first) */
  async recentStockWayIdsByCreated(n: number): Promise<number[]> {
    return (await db.select({ w: rooms.way_id }).from(rooms).where(isNull(rooms.custom_way)).orderBy(desc(rooms.created_at)).limit(n)).map((r) => r.w)
  },
  /**
   * Register a brand-new room and make it durable in ONE transaction together with the host's membership
   * (rooms row, station rows, users.room_code, room_members).
   */
  async create(s: StoredRoom, host: UserRow): Promise<void> {
    await db.transaction(async (tx) => {
      await writeTx(tx, s, null)
      await tx.update(users).set({ room_code: s.code }).where(eq(users.id, host.id))
      await tx.insert(roomMembers).values({ room_code: s.code, user_id: host.id, joined_at: Date.now() }).onConflictDoNothing()
    })
  },
  /** Write the changes made since `before` (the snapshot taken at load) in one transaction. Returns the new snapshot. Throws on failure. */
  async persist(s: StoredRoom, before: Snapshot): Promise<Snapshot> {
    const now = snapshotOf(s)
    if (now.meta === before.meta && now.acts.size === before.acts.size && [...now.acts].every(([k, v]) => before.acts.get(k) === v) && now.comps.size === before.comps.size && [...now.comps].every(([k, v]) => before.comps.get(k) === v)) return before
    s.updatedAt = Date.now()
    await db.transaction((tx) => writeTx(tx, s, before))
    return snapshotOf(s)
  },
  async countDb() { return Number((await db.execute(sql`select count(*) as n from rooms`))[0]!.n) },
  async countActivitiesDb() { return Number((await db.execute(sql`select count(*) as n from room_activities`))[0]!.n) },
  /** direct database read of one room's structured columns (verification scripts) */
  async fetchRow(code: string) { return (await db.select().from(rooms).where(eq(rooms.code, code)))[0] },
  async fetchActivities(code: string) { return db.select().from(roomActivities).where(eq(roomActivities.room_code, code)) },
}
