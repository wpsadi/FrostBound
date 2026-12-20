import { pgTable, text, integer, bigint, boolean, doublePrecision, jsonb, index, primaryKey } from 'drizzle-orm/pg-core'

/**
 * One row per room. The hot / important parts of a room's state are real columns (status, phase, day, pace, meter, …);
 * station state lives in `room_activities`, paired pets in `room_companions`; the open-ended rest (votes, chronicle, log,
 * decor, AI memory, …) is the `state` jsonb remainder. repo/roomCodec.ts splits a RoomState into these parts and joins it back.
 */
export const rooms = pgTable('rooms', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
  way_id: integer('way_id').notNull(),
  /** the whole Way for AI-written tales; null for hand-made ones (looked up by way_id) */
  custom_way: jsonb('custom_way'),
  host_id: integer('host_id').notNull(),
  /** lobby | playing | finished */
  status: text('status').notNull().default('lobby'),
  /** intro | activities | vote | … (see game/protocol Phase) */
  phase: text('phase').notNull().default('intro'),
  day: integer('day').notNull().default(1),
  pace: text('pace').notNull().default('marathon'),
  trickster_enabled: boolean('trickster_enabled').notNull().default(true),
  started_at: bigint('started_at', { mode: 'number' }),
  day_unlocks_at: bigint('day_unlocks_at', { mode: 'number' }),
  meter: doublePrecision('meter').notNull().default(0),
  tokens: integer('tokens').notNull().default(0),
  /** final result (win/lose text) once finished */
  result: jsonb('result'),
  /** shared puzzle state per station: { activityId: {...} } */
  shared: jsonb('shared').notNull().default({}),
  /** the day's tree keepsake (ornaments) */
  keepsake: jsonb('keepsake'),
  /** everything else in RoomState */
  state: jsonb('state').notNull().default({}),
  created_at: bigint('created_at', { mode: 'number' }).notNull(),
  updated_at: bigint('updated_at', { mode: 'number' }).notNull(),
}, (t) => [
  index('rooms_updated').on(t.updated_at),
  index('rooms_created').on(t.created_at),
  index('rooms_host').on(t.host_id),
  index('rooms_status').on(t.status),
])

/** Per-station status + attempts (the only place a station is marked done is rooms.submitActivity). */
export const roomActivities = pgTable('room_activities', {
  room_code: text('room_code').notNull().references(() => rooms.code, { onDelete: 'cascade' }),
  activity_id: text('activity_id').notNull(),
  /** open | done | failed */
  status: text('status').notNull(),
  attempts: integer('attempts').notNull().default(0),
  score: doublePrecision('score').notNull().default(0),
  /** usernames credited with the solve */
  solved_by: jsonb('solved_by').notNull().default([]),
  submitter: text('submitter'),
  solved_at: bigint('solved_at', { mode: 'number' }),
  day: integer('day'),
  phase: text('phase'),
}, (t) => [primaryKey({ columns: [t.room_code, t.activity_id] })])

/** Who has ever belonged to which room (a finished tale keeps its cast). */
export const roomMembers = pgTable('room_members', {
  room_code: text('room_code').notNull(),
  user_id: integer('user_id').notNull(),
  joined_at: bigint('joined_at', { mode: 'number' }).notNull(),
}, (t) => [primaryKey({ columns: [t.room_code, t.user_id] }), index('room_members_user').on(t.user_id, t.joined_at)])
