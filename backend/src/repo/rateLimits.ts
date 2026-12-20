import { sql } from 'drizzle-orm'
import { db } from '../db'

export type Hit = { count: number; windowStart: number; nowSec: number }

/** ALL rate-limit SQL. State lives only in Postgres (database clock = one truth across instances). */
export const RateLimitsRepo = {
  /** Atomically count one hit in the current fixed window of `windowSec` seconds for `key` and return the new count. */
  async hit(key: string, windowSec: number): Promise<Hit> {
    const rows = await db.execute(sql`
      INSERT INTO rate_limits (key, window_start, count, expires_at)
      SELECT ${key}, w.ws, 1, to_timestamp(w.ws + ${windowSec}::int + 60)
      FROM (SELECT (floor(extract(epoch from now()) / ${windowSec}::int) * ${windowSec}::int)::bigint AS ws) w
      ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limits.count + 1
      RETURNING count, window_start, extract(epoch from now())::float8 AS now_sec`)
    const r = rows[0]!
    return { count: Number(r.count), windowStart: Number(r.window_start), nowSec: Number(r.now_sec) }
  },
  /** Drop expired windows (cheap: index on expires_at). */
  async prune(): Promise<void> {
    await db.execute(sql`DELETE FROM rate_limits WHERE expires_at < now()`)
  },
}
