import { pgTable, text, bigint, integer, timestamp, primaryKey, index } from 'drizzle-orm/pg-core'

/**
 * Fixed-window rate-limit counters (see middlewares/rateLimit.ts, repo/rateLimits.ts). One row per (key, window).
 * key = `<policy>:<windowSec>:<subject>`, subject = `u:<userId>` | `ip:<hmac(ip)>` | `pair:<hmac(code)>` | `room:<code>` (never a raw IP / pairing code).
 * window_start = epoch SECONDS of the window start (computed by the database clock). expires_at lets a cheap DELETE prune old rows.
 * Needs a migration: export `rateLimits` from schema/index.ts (`rateLimitSchema` below is the note for the lead).
 */
export const rateLimits = pgTable('rate_limits', {
  key: text('key').notNull(),
  window_start: bigint('window_start', { mode: 'number' }).notNull(),
  count: integer('count').notNull().default(0),
  expires_at: timestamp('expires_at', { withTimezone: true }).notNull(),
}, (t) => [
  primaryKey({ columns: [t.key, t.window_start] }),
  index('rate_limits_expires_idx').on(t.expires_at),
])

/** Wire-up note: `export * from './rateLimits'` in src/schema/index.ts, then `drizzle-kit generate`. */
export const rateLimitSchema = { table: 'rate_limits', file: 'src/schema/rateLimits.ts' } as const
