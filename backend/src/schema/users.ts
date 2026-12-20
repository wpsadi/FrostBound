import { pgTable, serial, text, bigint, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { user } from './auth'

/** Accounts. `room_code` is the user's *current* group (one username, one group at a time). Column keys are snake_case on purpose: the row type is the app-wide `UserRow`. */
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  username: text('username').notNull(),
  pass_hash: text('pass_hash').notNull(),
  /** JSON-encoded AvatarLook (kept as text: it is parsed by callers) */
  avatar: text('avatar').notNull(),
  room_code: text('room_code'),
  created_at: bigint('created_at', { mode: 'number' }).notNull(),
  lang: text('lang'),
  /** link to the better-auth `user` row (credentials / sessions live there). `pass_hash` is only the legacy bcrypt hash source for the import. */
  auth_user_id: text('auth_user_id').references(() => user.id, { onDelete: 'set null' }),
}, (t) => [
  uniqueIndex('users_username_lower').on(sql`lower(${t.username})`),
  index('users_room').on(t.room_code),
  uniqueIndex('users_auth_user_id').on(t.auth_user_id),
])
