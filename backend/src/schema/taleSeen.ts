import { pgTable, integer, bigint, primaryKey } from 'drizzle-orm/pg-core'

/** Tales a user has met or shaken past (never offered again while fresh ones remain). */
export const taleSeen = pgTable('tale_seen', {
  user_id: integer('user_id').notNull(),
  way_id: integer('way_id').notNull(),
  at: bigint('at', { mode: 'number' }).notNull(),
}, (t) => [primaryKey({ columns: [t.user_id, t.way_id] })])
