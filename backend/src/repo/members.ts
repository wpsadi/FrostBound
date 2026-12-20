import { and, eq, sql } from 'drizzle-orm'
import { db } from '../db'
import { roomMembers, users } from '../schema'
import type { UserRow } from '../schema'
import * as WQ from './queue'
import { UsersRepo } from './users'

/**
 * Who has ever belonged to which room. `users.room_code` is the *current* group; this remembers past groups too,
 * so a finished tale keeps its cast. Rows are never deleted for finished rooms. In-memory index, written through.
 */
const byRoom = new Map<string, Map<number, number>>() // code -> userId -> joinedAt

export const RoomMembersRepo = {
  async load() {
    byRoom.clear()
    for (const r of await db.select().from(roomMembers)) { let m = byRoom.get(r.room_code); if (!m) byRoom.set(r.room_code, (m = new Map())); m.set(r.user_id, r.joined_at) }
  },
  was: (code: string, userId: number) => !!byRoom.get(code)?.has(userId),
  cast(code: string): UserRow[] {
    const ids = new Set(byRoom.get(code)?.keys() ?? [])
    for (const u of UsersRepo.inRoom(code)) ids.add(u.id)
    return UsersRepo.byIds(ids)
  },
  /** this user's rooms, newest first (max 12) */
  roomsOf(userId: number): string[] {
    const out: { code: string; at: number }[] = []
    for (const [code, m] of byRoom) { const at = m.get(userId); if (at !== undefined) out.push({ code, at }) }
    return out.sort((a, b) => b.at - a.at).slice(0, 12).map((x) => x.code)
  },
  /** Join: user's current room + membership history in ONE transaction. */
  join(user: UserRow, code: string): void {
    UsersRepo.setRoom(user, code, false)
    const had = byRoom.get(code)?.has(user.id)
    let m = byRoom.get(code); if (!m) byRoom.set(code, (m = new Map()))
    const at = Date.now(); if (!had) m.set(user.id, at)
    WQ.fire('members.join', (d) => d.transaction(async (tx) => {
      await tx.update(users).set({ room_code: code }).where(eq(users.id, user.id))
      await tx.insert(roomMembers).values({ room_code: code, user_id: user.id, joined_at: at }).onConflictDoNothing()
    }))
  },
  add(code: string, userId: number, write = true): void {
    let m = byRoom.get(code); if (!m) byRoom.set(code, (m = new Map()))
    if (m.has(userId)) return
    const at = Date.now(); m.set(userId, at)
    if (write) WQ.fire('members.add', (d) => d.insert(roomMembers).values({ room_code: code, user_id: userId, joined_at: at }).onConflictDoNothing())
  },
  remove(code: string, userId: number): void {
    byRoom.get(code)?.delete(userId)
    WQ.fire('members.remove', (d) => d.delete(roomMembers).where(and(eq(roomMembers.room_code, code), eq(roomMembers.user_id, userId))))
  },
  async countDb() { return Number((await db.execute(sql`select count(*) as n from room_members`))[0]!.n) },
}
