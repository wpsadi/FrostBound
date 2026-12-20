/**
 * One-off bulk loading for scripts/import-sqlite.ts (the old bun:sqlite database -> Postgres). Idempotent: every insert is
 * ON CONFLICT DO NOTHING (rooms: refreshed only when the source copy is newer), so a rerun never clobbers newer data.
 */
import { sql, eq } from 'drizzle-orm'
import { db } from '../db'
import { users, rooms, roomActivities, roomCompanions, roomMembers, chat, chatTr, trCache, taleSeen, companionPairs } from '../schema'
import type { NewUser, ChatRow, PairRow } from '../schema'
import type { Way } from '../game/schema'
import type { RoomState } from '../game/rooms'
import { splitState } from './roomCodec'

const chunks = <T,>(a: T[], n = 500) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, (i + 1) * n))

export const ImportRepo = {
  async users(rows: NewUser[], overwrite: boolean) {
    for (const c of chunks(rows)) {
      const q = db.insert(users).values(c)
      if (overwrite) await q.onConflictDoUpdate({ target: users.id, set: { room_code: sql`excluded.room_code`, lang: sql`excluded.lang`, avatar: sql`excluded.avatar`, pass_hash: sql`excluded.pass_hash` } })
      else await q.onConflictDoNothing()
    }
    await db.execute(sql`select setval(pg_get_serial_sequence('users','id'), greatest((select coalesce(max(id),0) from users), 1))`)
  },
  async room(r: { code: string; name: string; wayId: number; customWay: Way | null; hostId: number; createdAt: number; updatedAt: number; state: RoomState }) {
    const parts = splitState(r.state)
    await db.transaction(async (tx) => {
      const row = { code: r.code, name: r.name, way_id: r.wayId, custom_way: r.customWay, host_id: r.hostId, created_at: r.createdAt, updated_at: r.updatedAt, ...parts.room }
      const done = await tx.insert(rooms).values(row).onConflictDoUpdate({
        target: rooms.code, set: { ...row, code: undefined, created_at: undefined }, setWhere: sql`excluded.updated_at > ${rooms.updated_at}`,
      }).returning({ code: rooms.code })
      if (!done.length) return // the Postgres copy is as new or newer: leave it (and its stations) alone
      await tx.delete(roomActivities).where(eq(roomActivities.room_code, r.code))
      if (parts.activities.length) await tx.insert(roomActivities).values(parts.activities.map((a) => ({ ...a, room_code: r.code })))
      await tx.delete(roomCompanions).where(eq(roomCompanions.room_code, r.code))
      if (parts.companions.length) await tx.insert(roomCompanions).values(parts.companions.map((c) => ({ ...c, room_code: r.code })))
    })
  },
  async members(rows: { room_code: string; user_id: number; joined_at: number }[]) { for (const c of chunks(rows)) await db.insert(roomMembers).values(c).onConflictDoNothing() },
  async chat(rows: ChatRow[]) {
    for (const c of chunks(rows)) await db.insert(chat).values(c).onConflictDoNothing()
    await db.execute(sql`select setval(pg_get_serial_sequence('chat','id'), greatest((select coalesce(max(id),0) from chat), 1))`)
  },
  async taleSeen(rows: { user_id: number; way_id: number; at: number }[]) { for (const c of chunks(rows)) await db.insert(taleSeen).values(c).onConflictDoNothing() },
  async pairs(rows: PairRow[]) { for (const c of chunks(rows)) await db.insert(companionPairs).values(c).onConflictDoNothing() },
  async chatTr(rows: { h: string; lang: string; text: string; at: number }[]) { for (const c of chunks(rows)) await db.insert(chatTr).values(c).onConflictDoNothing() },
  async trCache(rows: { key: string; lang: string; text: string; at: number }[]) { for (const c of chunks(rows, 300)) await db.insert(trCache).values(c).onConflictDoNothing() },
  /** row counts per table (verification) */
  async counts(): Promise<Record<string, number>> {
    const out: Record<string, number> = {}
    for (const t of ['users', 'rooms', 'room_activities', 'room_companions', 'room_members', 'chat', 'tale_seen', 'companion_pairs', 'chat_tr', 'tr_cache']) {
      out[t] = Number((await db.execute(sql.raw(`select count(*) as n from ${t}`)))[0]!.n)
    }
    return out
  },
}
