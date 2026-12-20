import { and, eq, sql, desc, or } from 'drizzle-orm'
import { db } from '../db'
import { roomMembers, users } from '../schema'
import type { UserRow } from '../schema'

/**
 * Who has ever belonged to which room. `users.room_code` is the *current* group; this remembers past groups too,
 * so a finished tale keeps its cast. Rows are never deleted for finished rooms. No cache.
 */
export const RoomMembersRepo = {
  async was(code: string, userId: number): Promise<boolean> {
    return (await db.select({ n: sql`1` }).from(roomMembers).where(and(eq(roomMembers.room_code, code), eq(roomMembers.user_id, userId))).limit(1)).length > 0
  },
  /** current members plus everyone who ever belonged, ordered by id */
  async cast(code: string): Promise<UserRow[]> {
    return db.select().from(users).where(or(eq(users.room_code, code), sql`${users.id} in (select user_id from room_members where room_code = ${code})`)).orderBy(users.id)
  },
  /** this user's rooms, newest first (max 12) */
  async roomsOf(userId: number): Promise<string[]> {
    return (await db.select({ c: roomMembers.room_code }).from(roomMembers).where(eq(roomMembers.user_id, userId)).orderBy(desc(roomMembers.joined_at)).limit(12)).map((r) => r.c)
  },
  async add(code: string, userId: number): Promise<void> {
    await db.insert(roomMembers).values({ room_code: code, user_id: userId, joined_at: Date.now() }).onConflictDoNothing()
  },
  async remove(code: string, userId: number): Promise<void> {
    await db.delete(roomMembers).where(and(eq(roomMembers.room_code, code), eq(roomMembers.user_id, userId)))
  },
  /** Join: user's current room + membership history in ONE transaction. */
  async join(user: UserRow, code: string): Promise<void> {
    user.room_code = code
    await db.transaction(async (tx) => {
      await tx.update(users).set({ room_code: code }).where(eq(users.id, user.id))
      await tx.insert(roomMembers).values({ room_code: code, user_id: user.id, joined_at: Date.now() }).onConflictDoNothing()
    })
  },
  async countDb() { return Number((await db.execute(sql`select count(*) as n from room_members`))[0]!.n) },
}
