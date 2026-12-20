import { sql } from 'drizzle-orm'
import { db } from '../db'
import { taleSeen } from '../schema'

export const TaleSeenRepo = {
  /** tales this user has met / shaken past, plus every tale they have hosted */
  async of(userId: number): Promise<number[]> {
    const rows = await db.execute(sql`select way_id from tale_seen where user_id = ${userId} union select way_id from rooms where host_id = ${userId}`)
    return rows.map((r) => Number(r.way_id))
  },
  async mark(userId: number, wayId: number): Promise<void> {
    const at = Date.now()
    await db.insert(taleSeen).values({ user_id: userId, way_id: wayId, at }).onConflictDoUpdate({ target: [taleSeen.user_id, taleSeen.way_id], set: { at } })
  },
  async countDb() { return Number((await db.execute(sql`select count(*) as n from tale_seen`))[0]!.n) },
}
