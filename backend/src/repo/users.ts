import { eq, inArray, sql } from 'drizzle-orm'
import { db } from '../db'
import { users, type UserRow } from '../schema'

/** Accounts. No cache: every call reads / writes Postgres. Rows handed out are per-call snapshots. */
const lowerEq = (name: string) => sql`lower(${users.username}) = ${name.toLowerCase()}`

export const UsersRepo = {
  async byId(id: number): Promise<UserRow | undefined> { return (await db.select().from(users).where(eq(users.id, id)).limit(1))[0] },
  async byName(name: string): Promise<UserRow | undefined> { return (await db.select().from(users).where(lowerEq(name)).limit(1))[0] },
  /** members of a room, ordered by id */
  async inRoom(code: string): Promise<UserRow[]> { return db.select().from(users).where(eq(users.room_code, code)).orderBy(users.id) },
  async byIds(ids: number[]): Promise<UserRow[]> { return ids.length ? db.select().from(users).where(inArray(users.id, ids)).orderBy(users.id) : [] },
  /** Sign-up. Resolves with the new row, or null when the (case-insensitive) name was taken a moment earlier. */
  async create(username: string, passHash: string, avatar: string): Promise<UserRow | null> {
    const r = await db.insert(users).values({ username, pass_hash: passHash, avatar, created_at: Date.now() }).onConflictDoNothing().returning()
    return r[0] ?? null
  },
  async setRoom(user: UserRow, code: string | null): Promise<void> {
    user.room_code = code
    await db.update(users).set({ room_code: code }).where(eq(users.id, user.id))
  },
  async setAvatar(user: UserRow, avatarJson: string): Promise<void> { user.avatar = avatarJson; await db.update(users).set({ avatar: avatarJson }).where(eq(users.id, user.id)) },
  async setLang(user: UserRow, lang: string): Promise<void> { user.lang = lang; await db.update(users).set({ lang }).where(eq(users.id, user.id)) },
  async countDb() { return Number((await db.execute(sql`select count(*) as n from users`))[0]!.n) },
}
