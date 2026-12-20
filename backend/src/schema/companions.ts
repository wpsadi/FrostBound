import { pgTable, text, integer, bigint, boolean, jsonb, index, primaryKey } from 'drizzle-orm/pg-core'
import { rooms } from './rooms'

/** Pairing codes (SHA-256 hash only), expiring and revocable. */
export const companionPairs = pgTable('companion_pairs', {
  id: text('id').primaryKey(),
  code_hash: text('code_hash').notNull().unique(),
  user_id: integer('user_id').notNull(),
  room_code: text('room_code').notNull(),
  kind: text('kind').notNull(),
  name: text('name').notNull(),
  created_at: bigint('created_at', { mode: 'number' }).notNull(),
  expires_at: bigint('expires_at', { mode: 'number' }).notNull(),
  revoked_at: bigint('revoked_at', { mode: 'number' }),
}, (t) => [index('companion_pairs_user').on(t.user_id)])

/** The pets currently in a room: key columns + the full CompanionStored in `data`. */
export const roomCompanions = pgTable('room_companions', {
  room_code: text('room_code').notNull().references(() => rooms.code, { onDelete: 'cascade' }),
  owner: text('owner').notNull(),
  pair_id: text('pair_id').notNull(),
  kind: text('kind').notNull(),
  name: text('name').notNull(),
  paused: boolean('paused').notNull().default(false),
  can_vote: boolean('can_vote').notNull().default(false),
  expires_at: bigint('expires_at', { mode: 'number' }).notNull(),
  data: jsonb('data').notNull(),
}, (t) => [primaryKey({ columns: [t.room_code, t.owner] })])
