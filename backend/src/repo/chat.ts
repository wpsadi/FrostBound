import { lt, sql } from 'drizzle-orm'
import { db } from '../db'
import { chat, chatTr, trCache } from '../schema'
import * as WQ from './queue'

export const CHAT_KEEP = 500
const CHAT_PRUNE_EVERY = 50
const REPLAY = 40

export type ChatLine = { id: number; username: string; text: string; at: number }
/** newest REPLAY lines per room (what a reconnecting socket is sent) */
const recent = new Map<string, ChatLine[]>()
const inserts = new Map<string, number>()

// Chat ids come from the Postgres identity sequence in prefetched blocks, so insertChatLine can stay synchronous
// (the id is the stable chat line id clients merge `chat:tr` translations into) and two server processes never collide.
const BLOCK = 200
let ids: number[] = []
let refilling: Promise<void> | null = null
let fallback = 0
function refill(): Promise<void> {
  return (refilling ??= (async () => {
    try {
      const rows = await db.execute(sql`select nextval(pg_get_serial_sequence('chat', 'id')) as id from generate_series(1, ${BLOCK})`)
      const got = rows.map((r) => Number(r.id))
      ids.push(...got)
      fallback = Math.max(fallback, ...got)
    } catch (e) { console.error('[db] chat id refill failed:', (e as Error).message) }
    finally { refilling = null }
  })())
}
function nextId(): number {
  if (ids.length < BLOCK / 4) void refill()
  return ids.shift() ?? ++fallback
}

export const ChatRepo = {
  async load() {
    recent.clear(); ids = []
    const rows = await db.execute(sql`select id, room_code, username, text, at from (
      select *, row_number() over (partition by room_code order by id desc) rn from chat) t where rn <= ${REPLAY} order by id`)
    for (const r of rows) {
      let l = recent.get(r.room_code as string); if (!l) recent.set(r.room_code as string, (l = []))
      l.push({ id: Number(r.id), username: r.username as string, text: r.text as string, at: Number(r.at) })
    }
    await refill()
  },
  recent: (code: string): ChatLine[] => recent.get(code) ?? [],
  /** Insert one chat line (write-behind). Every CHAT_PRUNE_EVERY-th insert per room trims that room to its newest CHAT_KEEP lines. Returns the line id as a string. */
  insert(room: string, username: string, text: string, at: number): string {
    const id = nextId()
    let l = recent.get(room); if (!l) recent.set(room, (l = []))
    l.push({ id, username, text, at }); if (l.length > REPLAY) l.splice(0, l.length - REPLAY)
    WQ.fire('chat.insert', (d) => d.insert(chat).values({ id, room_code: room, username, text, at }).onConflictDoNothing())
    const n = (inserts.get(room) ?? 0) + 1
    // the first insert after a restart also prunes, so rooms that grew before this existed get trimmed once
    if (n === 1 || n >= CHAT_PRUNE_EVERY) {
      WQ.fire('chat.prune', (d) => d.execute(sql`delete from chat where room_code = ${room} and id <= (select id from chat where room_code = ${room} order by id desc limit 1 offset ${CHAT_KEEP})`))
      inserts.set(room, n === 1 ? 2 : 1)
    } else inserts.set(room, n)
    return String(id)
  },
  async countDb() { return Number((await db.execute(sql`select count(*) as n from chat`))[0]!.n) },
}

// ---------- translation caches (chat_tr: per chat line text hash; tr_cache: tale strings) ----------
const chatTrMem = new Map<string, string>()
const trMem = new Map<string, string>()
const KEEP_MS = 30 * 86_400_000

export const ChatTrRepo = {
  async load() {
    chatTrMem.clear()
    await db.delete(chatTr).where(lt(chatTr.at, Date.now() - KEEP_MS))
    for (const r of await db.select().from(chatTr)) chatTrMem.set(`${r.h}|${r.lang}`, r.text)
  },
  get: (h: string, lang: string): string | undefined => chatTrMem.get(`${h}|${lang}`),
  put(h: string, lang: string, text: string): void {
    chatTrMem.set(`${h}|${lang}`, text)
    const at = Date.now()
    WQ.fire('chatTr.put', (d) => d.insert(chatTr).values({ h, lang, text, at }).onConflictDoUpdate({ target: [chatTr.h, chatTr.lang], set: { text, at } }))
  },
  prune(): void { WQ.fire('chatTr.prune', (d) => d.delete(chatTr).where(lt(chatTr.at, Date.now() - KEEP_MS))) },
}

export const TrCacheRepo = {
  async load() {
    trMem.clear()
    for (const r of await db.select().from(trCache)) trMem.set(r.key, r.text)
  },
  get: (key: string): string | undefined => trMem.get(key),
  put(key: string, lang: string, text: string): void {
    trMem.set(key, text)
    const at = Date.now()
    WQ.fire('trCache.put', (d) => d.insert(trCache).values({ key, lang, text, at }).onConflictDoUpdate({ target: trCache.key, set: { lang, text, at } }))
  },
}
