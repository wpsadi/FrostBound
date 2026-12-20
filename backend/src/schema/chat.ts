import { pgTable, integer, text, bigint, index, primaryKey } from 'drizzle-orm/pg-core'

export const chat = pgTable('chat', {
  id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
  room_code: text('room_code').notNull(),
  username: text('username').notNull(),
  text: text('text').notNull(),
  at: bigint('at', { mode: 'number' }).notNull(),
}, (t) => [index('chat_room').on(t.room_code, t.id)])

/** translated chat lines (cache; hash of the text + target language) */
export const chatTr = pgTable('chat_tr', {
  h: text('h').notNull(),
  lang: text('lang').notNull(),
  text: text('text').notNull(),
  at: bigint('at', { mode: 'number' }).notNull(),
}, (t) => [primaryKey({ columns: [t.h, t.lang] })])

/** translated tale strings (cache) */
export const trCache = pgTable('tr_cache', {
  key: text('key').primaryKey(),
  lang: text('lang').notNull(),
  text: text('text').notNull(),
  at: bigint('at', { mode: 'number' }).notNull(),
})
