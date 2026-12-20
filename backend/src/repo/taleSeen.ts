import { sql } from 'drizzle-orm'
import { db } from '../db'
import { taleSeen } from '../schema'
import * as WQ from './queue'

/** Tales each user has met / shaken past (in-memory set per user, written through). */
const seen = new Map<number, Set<number>>()

export const TaleSeenRepo = {
  async load() {
    seen.clear()
    for (const r of await db.select().from(taleSeen)) { let s = seen.get(r.user_id); if (!s) seen.set(r.user_id, (s = new Set())); s.add(r.way_id) }
  },
  of: (userId: number): number[] => [...(seen.get(userId) ?? [])],
  mark(userId: number, wayId: number): void {
    let s = seen.get(userId); if (!s) seen.set(userId, (s = new Set()))
    s.add(wayId)
    const at = Date.now()
    WQ.fire('taleSeen.mark', (d) => d.insert(taleSeen).values({ user_id: userId, way_id: wayId, at }).onConflictDoUpdate({ target: [taleSeen.user_id, taleSeen.way_id], set: { at } }))
  },
  async countDb() { return Number((await db.execute(sql`select count(*) as n from tale_seen`))[0]!.n) },
}
