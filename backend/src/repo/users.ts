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
  async byAuthId(authId: string): Promise<UserRow | undefined> { return (await db.select().from(users).where(eq(users.auth_user_id, authId)).limit(1))[0] },
  async setAuthUser(id: number, authId: string): Promise<void> { await db.update(users).set({ auth_user_id: authId }).where(eq(users.id, id)) },
  async remove(id: number): Promise<void> { await db.delete(users).where(eq(users.id, id)) },
  /** Idempotent: create the better-auth user + credential account (legacy bcrypt hash copied as-is) for every game user without a link. Returns how many were imported. */
  async importLegacy(onlyId?: number): Promise<number> {
    const only = onlyId === undefined ? sql`` : sql`and u.id = ${onlyId}`
    const r = await db.execute(sql`
      with todo as (
        select u.id as gid, 'lg_' || u.id as aid, u.username, u.pass_hash, u.created_at
        from users u where u.auth_user_id is null and u.pass_hash <> '' ${only}
      ), nu as (
        insert into "user" (id, name, email, email_verified, username, display_username, created_at, updated_at)
        select aid, username, lower(username) || '@users.frostbound.invalid', false, lower(username), username,
               to_timestamp(created_at / 1000.0), now() from todo
        on conflict do nothing returning id
      ), na as (
        insert into account (id, account_id, provider_id, user_id, password, created_at, updated_at)
        select aid, aid, 'credential', aid, pass_hash, now(), now() from todo
        where exists (select 1 from "user" x where x.id = todo.aid) or aid in (select id from nu)
        on conflict do nothing returning id
      )
      update users set auth_user_id = todo.aid from todo
      where users.id = todo.gid and (todo.aid in (select id from nu) or exists (select 1 from "user" x where x.id = todo.aid))
      returning users.id`)
    return r.length
  },
  async linkLegacy(id: number): Promise<void> { await UsersRepo.importLegacy(id) },
  async setRoom(user: UserRow, code: string | null): Promise<void> {
    user.room_code = code
    await db.update(users).set({ room_code: code }).where(eq(users.id, user.id))
  },
  async setAvatar(user: UserRow, avatarJson: string): Promise<void> { user.avatar = avatarJson; await db.update(users).set({ avatar: avatarJson }).where(eq(users.id, user.id)) },
  async setLang(user: UserRow, lang: string): Promise<void> { user.lang = lang; await db.update(users).set({ lang }).where(eq(users.id, user.id)) },
  async countDb() { return Number((await db.execute(sql`select count(*) as n from users`))[0]!.n) },
}
