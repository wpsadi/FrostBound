import { eq, sql } from 'drizzle-orm'
import { db } from '../db'
import { users, type UserRow } from '../schema'
import * as WQ from './queue'

/**
 * Accounts. All users are held in memory (a few hundred bytes each) so the many synchronous lookups in the game
 * (`byId` on every websocket message) never touch the database; every change is written through the write queue.
 * Callers receive the shared cached row object, so `user.room_code` is always current.
 */
const byId = new Map<number, UserRow>()
const byLower = new Map<string, UserRow>()
const inRoom = new Map<string, Set<UserRow>>()
const lower = (s: string) => s.toLowerCase()

function index(u: UserRow) {
  byId.set(u.id, u); byLower.set(lower(u.username), u)
  if (u.room_code) { let s = inRoom.get(u.room_code); if (!s) inRoom.set(u.room_code, (s = new Set())); s.add(u) }
}

export const UsersRepo = {
  async load() {
    byId.clear(); byLower.clear(); inRoom.clear()
    for (const u of await db.select().from(users)) index(u)
  },
  byId: (id: number): UserRow | undefined => byId.get(id),
  byName: (name: string): UserRow | undefined => byLower.get(lower(name)),
  /** members of a room, ordered by id */
  inRoom: (code: string): UserRow[] => [...(inRoom.get(code) ?? [])].sort((a, b) => a.id - b.id),
  /** everyone who has ever been in `code` (current + past, see RoomMembersRepo) — ordered by id */
  byIds: (ids: Iterable<number>): UserRow[] => [...ids].map((i) => byId.get(i)).filter((u): u is UserRow => !!u).sort((a, b) => a.id - b.id),
  /** Sign-up. Awaited: resolves with the new row, or null when the (case-insensitive) name was taken a moment earlier. */
  async create(username: string, passHash: string, avatar: string): Promise<UserRow | null> {
    const row = await WQ.run('users.create', async (d) => {
      const r = await d.insert(users).values({ username, pass_hash: passHash, avatar, created_at: Date.now() }).onConflictDoNothing().returning()
      return r[0] ?? null
    })
    if (row) index(row)
    return row
  },
  setRoom(user: UserRow, code: string | null, write = true): void {
    if (user.room_code === code) return
    if (user.room_code) { const s = inRoom.get(user.room_code); s?.delete(user); if (s && !s.size) inRoom.delete(user.room_code) }
    user.room_code = code
    if (code) { let s = inRoom.get(code); if (!s) inRoom.set(code, (s = new Set())); s.add(user) }
    if (write) WQ.fire('users.setRoom', (d) => d.update(users).set({ room_code: code }).where(eq(users.id, user.id)))
  },
  setAvatar(user: UserRow, avatarJson: string): void {
    user.avatar = avatarJson
    WQ.fire('users.setAvatar', (d) => d.update(users).set({ avatar: avatarJson }).where(eq(users.id, user.id)))
  },
  setLang(user: UserRow, lang: string): void {
    user.lang = lang
    WQ.fire('users.setLang', (d) => d.update(users).set({ lang }).where(eq(users.id, user.id)))
  },
  count: () => byId.size,
  /** one user straight from the database (import / verification scripts) */
  async fetch(id: number) { return (await db.select().from(users).where(eq(users.id, id)))[0] },
  async countDb() { return Number((await db.execute(sql`select count(*) as n from users`))[0]!.n) },
}
