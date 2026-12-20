/**
 * Live cross-language chat. The ORIGINAL line is always broadcast first (ws.ts / companion.ts); this module then
 * translates it ONCE per distinct target language among the room's members and sends
 * `{t:'chat:tr', id, lang, text}` only to the sockets whose player reads that language.
 *
 * - source language: ai/translate.detectLang (Devanagari → hi, word lists for en vs hinglish); when unsure the
 *   model gets every member language with "return it unchanged if it already is", and identical results are dropped.
 * - cache: text hash + target language, in a memory LRU and the SQLite table chat_tr (so reconnect replays can
 *   attach `tr` to the chat lines without calling the model again).
 * - limits: per-user and per-room token buckets + a global in-flight cap; anything over the limit, any failure,
 *   or AI off → simply no translation (clients show the original).
 */
import { ChatTrRepo } from '../repo/chat'
import { UsersRepo } from '../repo/users'
import { isLang, DEFAULT_LANG, LANGS, type Lang } from '../i18n/lang'
import { aiEnabled } from '../ai/core'
import { detectLang, translateLine, untranslatable, type Detected } from '../ai/translate'
import type { ServerMsg } from './protocol'

setInterval(() => ChatTrRepo.prune(), 86_400_000).unref?.()

type Sink = { sendTo(code: string, username: string, msg: ServerMsg): void; online(code: string): Set<string> }
let sink: Sink | null = null
export function attach(s: Sink) { sink = s }

// ---------------- cache ----------------
const LRU_MAX = 3000
const lru = new Map<string, string>()
const textKey = (text: string) => Bun.hash(text.trim()).toString(36)
function cacheGet(h: string, lang: Lang): string | undefined {
  const k = `${h}|${lang}`
  const m = lru.get(k)
  if (m !== undefined) { lru.delete(k); lru.set(k, m); return m }
  const r = ChatTrRepo.get(h, lang); if (r !== undefined) { lruSet(k, r); return r }
  return undefined
}
function lruSet(k: string, v: string) {
  lru.delete(k); lru.set(k, v)
  if (lru.size > LRU_MAX) lru.delete(lru.keys().next().value!)
}
function cachePut(h: string, lang: Lang, text: string) {
  lruSet(`${h}|${lang}`, text)
  ChatTrRepo.put(h, lang, text)
}

// ---------------- limits ----------------
type Bucket = { n: number; t: number }
const buckets = new Map<string, Bucket>()
function take(key: string, perMin: number, burst: number, cost = 1): boolean {
  const now = Date.now()
  const b = buckets.get(key) ?? { n: burst, t: now }
  b.n = Math.min(burst, b.n + ((now - b.t) / 60_000) * perMin); b.t = now
  buckets.set(key, b)
  if (buckets.size > 5000) buckets.clear()
  if (b.n < cost) return false
  b.n -= cost
  return true
}
const USER_PER_MIN = 12, USER_BURST = 8 // lines per player
const ROOM_PER_MIN = 40, ROOM_BURST = 24 // model calls per room
const MAX_INFLIGHT = 24 // model calls server-wide
const MAX_LEN = 280
let inflight = 0
const pending = new Map<string, Promise<string | null>>() // `${h}|${lang}` → one shared call

export const stats = { calls: 0, cacheHits: 0, skipped: 0, failed: 0 }

// ---------------- language of players ----------------
async function roomLangs(code: string): Promise<Map<string, Lang>> {
  const m = new Map<string, Lang>()
  try { for (const r of await UsersRepo.inRoom(code)) m.set(r.username, isLang(r.lang) ? r.lang : DEFAULT_LANG) } catch { /* ignore */ }
  return m
}

/** Detected source language of a line (heuristic only). */
export const sourceOf = (text: string): Lang => detectLang(text).lang

/**
 * Replay helper for (re)connects: the line's src and every cached translation (no model calls).
 * Lines whose detected source is uncertain only carry translations that differ from the original.
 */
export function replayTr(text: string): { src: Lang; tr?: Partial<Record<Lang, string>> } {
  const src = detectLang(text).lang
  const h = textKey(text)
  let tr: Partial<Record<Lang, string>> | undefined
  for (const l of LANGS) {
    if (l === src) continue
    const t = cacheGet(h, l)
    if (t && t !== text) (tr ??= {})[l] = t
  }
  return tr ? { src, tr } : { src }
}

/**
 * Translate one freshly broadcast chat line for everyone in the room who reads another language.
 * Fire-and-forget: never throws, never blocks the original broadcast.
 */
export function translateChat(code: string, line: { id: string; u: string; text: string }, det: Detected = detectLang(line.text), opts: { owner?: string } = {}): void {
  void run(code, line, det, opts).catch(() => { stats.failed++ })
}

async function run(code: string, line: { id: string; u: string; text: string }, det: Detected, opts: { owner?: string }) {
  if (!aiEnabled() || !sink) return
  const text = line.text.trim()
  if (!text || text.length > MAX_LEN) return
  const langs = await roomLangs(code)
  const online = sink.online(code)
  const names = [...langs.keys(), line.u]
  if (untranslatable(text, names)) return
  // readers by language: every member but the author (offline ones too, so their reconnect replay finds the
  // translation cached); only online sockets are sent to. A companion's owner reads its pet's lines like anyone else.
  const readers = new Map<Lang, string[]>()
  for (const u of new Set([...langs.keys(), ...online])) {
    if (u === line.u) continue
    const l = langs.get(u) ?? DEFAULT_LANG
    if (det.sure && l === det.lang) continue
    const arr = readers.get(l); if (arr) arr.push(u); else readers.set(l, [u])
  }
  if (!readers.size) return
  const h = textKey(text)
  // cached first (free), then decide whether the misses may cost model calls
  const misses: Lang[] = []
  for (const [l, users] of readers) {
    const c = cacheGet(h, l)
    if (c === undefined) { misses.push(l); continue }
    stats.cacheHits++
    if (c !== text) for (const u of users) if (online.has(u)) sink.sendTo(code, u, { t: 'chat:tr', id: line.id, lang: l, text: c })
  }
  if (!misses.length) return
  const who = opts.owner ?? line.u
  if (!take(`u:${code}:${who}`, USER_PER_MIN, USER_BURST) || !take(`r:${code}`, ROOM_PER_MIN, ROOM_BURST, misses.length) || inflight + misses.length > MAX_INFLIGHT) { stats.skipped++; return }
  await Promise.all(misses.map(async (l) => {
    const k = `${h}|${l}`
    let p = pending.get(k)
    if (!p) {
      inflight++; stats.calls++
      p = translateLine(text, det.lang, l, { unsure: !det.sure, names }).finally(() => { inflight--; pending.delete(k) })
      pending.set(k, p)
    }
    const out = await p
    if (!out) { stats.failed++; return }
    cachePut(h, l, out)
    if (out === text) return // already in that language (unsure detection)
    const now = sink?.online(code) ?? new Set<string>()
    for (const u of readers.get(l) ?? []) if (now.has(u)) sink?.sendTo(code, u, { t: 'chat:tr', id: line.id, lang: l, text: out })
  }))
}

/** On-demand translation (POST /api/translate): same cache + in-flight dedupe as live chat, per-user bucket. */
export async function translateOnce(user: string, text: string, to: Lang, from?: Lang): Promise<{ text: string; src: Lang; cached: boolean } | { error: string; status: number }> {
  text = text.replace(/\s+/g, ' ').trim()
  if (!text || text.length > MAX_LEN) return { error: 'bad text', status: 400 }
  const det = from ? { lang: from, sure: true } : detectLang(text)
  if (det.sure && det.lang === to) return { text, src: det.lang, cached: true }
  const h = textKey(text)
  const hit = cacheGet(h, to)
  if (hit !== undefined) { stats.cacheHits++; return { text: hit, src: det.lang, cached: true } }
  if (!aiEnabled()) return { error: 'ai off', status: 503 }
  const k = `${h}|${to}`
  let p = pending.get(k)
  if (!p) {
    if (!take(`api:${user}`, 20, 10) || inflight >= MAX_INFLIGHT) return { error: 'slow down', status: 429 }
    inflight++; stats.calls++
    p = translateLine(text, det.lang, to, { unsure: !det.sure, names: [user] }).finally(() => { inflight--; pending.delete(k) })
    pending.set(k, p)
  }
  const out = await p
  if (!out) return { error: 'translation failed', status: 502 }
  cachePut(h, to, out)
  return { text: out, src: det.lang, cached: false }
}
