/**
 * The two-way link between a player and their AI pet (docs/COMPANION.md, "Talk to your pet"):
 *  - Feed:   a bounded per-pet event ring (what the pet could see in the village) with ids, long-poll waiters and live
 *            subscribers (the SSE stream GET /api/companion/stream). Chat bursts are coalesced; floods are capped.
 *  - Inbox:  the owner's messages for the pet, with read receipts.
 *  - parseCommand(): instant, server-side commands ("come here", "follow me", "stay", "go to the bakery", "sit", "idhar aao" …).
 * Pure (no game / db imports) so it can be unit-tested and so companion.ts stays readable.
 */
import type { CompanionEvent, CompanionEventType } from './protocol'

// ---------------------------------------------------------------- text hygiene
/** plain text only: no control chars, one line, pairing codes never echoed */
export function scrub(raw: unknown, max = 300): string {
  const t = String(raw ?? '').replace(/fb_[A-Za-z0-9_-]{16,}/g, '▒▒▒').replace(/[\u0000-\u001f\u007f\u200b\u200c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim()
  return t.length > max ? t.slice(0, max - 1) + '…' : t
}

// ---------------------------------------------------------------- feed
export type Sub = { send(ev: CompanionEvent): void; close(reason: string): void }
export const RING = 200
const FLOOD_WINDOW_MS = 10_000, FLOOD_MAX = 40
const CHAT_COALESCE_MS = 700, CHAT_BATCH_MAX = 8

export class Feed {
  seq = 0
  ring: CompanionEvent[] = []
  subs = new Set<Sub>()
  private waiters = new Set<() => void>()
  private win: number[] = []
  private skipped = 0
  private chatBuf: { from: string; text: string }[] = []
  private chatMore = 0
  private chatTimer: Timer | null = null
  closed = false

  /** append one event; `force` bypasses the flood cap (owner messages, state changes the pet must not miss) */
  push(type: CompanionEventType, data: Record<string, unknown>, force = false): CompanionEvent | null {
    if (this.closed) return null
    if (type !== 'chat') this.flushChat()
    const t = Date.now()
    if (!force) {
      this.win = this.win.filter((x) => t - x < FLOOD_WINDOW_MS)
      if (this.win.length >= FLOOD_MAX) { this.skipped++; return null }
      this.win.push(t)
    }
    const ev: CompanionEvent = { id: ++this.seq, type, at: t, data: this.skipped ? { ...data, skipped: this.skipped } : data }
    this.skipped = 0
    this.ring.push(ev)
    if (this.ring.length > RING) this.ring.splice(0, this.ring.length - RING)
    for (const s of this.subs) { try { s.send(ev) } catch { this.subs.delete(s) } }
    for (const w of [...this.waiters]) w()
    return ev
  }

  /** a room chat line: bursts within ~0.7 s become ONE event so a 26-player room cannot flood the pet */
  chat(from: string, text: string) {
    if (this.closed) return
    if (this.chatBuf.length >= CHAT_BATCH_MAX) { this.chatMore++; return }
    this.chatBuf.push({ from: scrub(from, 60), text: scrub(text, 240) })
    this.chatTimer ??= setTimeout(() => this.flushChat(), CHAT_COALESCE_MS)
    ;(this.chatTimer as { unref?: () => void }).unref?.()
  }
  flushChat() {
    if (this.chatTimer) { clearTimeout(this.chatTimer); this.chatTimer = null }
    const buf = this.chatBuf, more = this.chatMore
    this.chatBuf = []; this.chatMore = 0
    if (!buf.length) return
    const same = buf.every((l) => l.from === buf[0]!.from)
    const data: Record<string, unknown> = buf.length === 1
      ? { from: buf[0]!.from, text: buf[0]!.text }
      : { from: same ? buf[0]!.from : 'several friends', text: buf.map((l) => (same ? l.text : `${l.from}: ${l.text}`)).join(' / ').slice(0, 600), lines: buf, ...(more ? { more } : {}) }
    this.push('chat', data)
  }

  since(id: number, max = 50): CompanionEvent[] {
    // an id from before a restart (ids restart at 1) would hide everything: treat it as "from the start"
    const from = id > this.seq ? 0 : id
    return this.ring.filter((e) => e.id > from).slice(0, max)
  }
  /** resolves when an event newer than `seq` exists, the feed closes, or `ms` pass */
  wait(seq: number, ms: number): Promise<void> {
    if (this.closed || this.seq > seq || ms <= 0) return Promise.resolve()
    return new Promise((res) => {
      const done = () => { clearTimeout(t); this.waiters.delete(check); res() }
      const check = () => { if (this.closed || this.seq > seq) done() }
      const t = setTimeout(done, ms)
      this.waiters.add(check)
    })
  }
  close(reason: string) {
    this.closed = true
    if (this.chatTimer) clearTimeout(this.chatTimer)
    for (const s of this.subs) { try { s.close(reason) } catch { /* gone */ } }
    this.subs.clear()
    for (const w of [...this.waiters]) w()
  }
}

// ---------------------------------------------------------------- inbox
export type InMsg = { id: string; from: string; text: string; at: number; read: boolean; readAt?: number; instant?: string }
export const INBOX_MAX = 20
export class Link {
  feed = new Feed()
  inbox: InMsg[] = []
  /** last event id the agent has been shown (piggyback / listen) */
  cursor = 0
  /** world facts last seen, to turn room state changes into events (null until the first look: no events for the baseline) */
  seen: { status: string; phase: string; day: number; voteDays: Set<string>; clues: number } | null = null
  lastMsgAt = 0
  unread() { return this.inbox.filter((m) => !m.read) }
  add(m: InMsg) {
    this.inbox.push(m)
    if (this.inbox.length > INBOX_MAX) this.inbox.splice(0, this.inbox.length - INBOX_MAX)
  }
}

// ---------------------------------------------------------------- mentions
const L = '[\\p{L}\\p{M}\\p{N}]'
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** "@Biscuit go home" / "hey @biscuit, come" → the text without the mention, or null when the pet is not addressed */
export function mention(raw: string, petName: string): string | null {
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])@${esc(petName.normalize('NFKC')).replace(/ /g, '\\s+')}(?!${L})[\\s,:;!.\\-–—]*`, 'iu')
  const t = raw.normalize('NFKC')
  const m = re.exec(t)
  if (!m) return null
  return (t.slice(0, m.index) + t.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim()
}
/** the first "@word" of a line (to leave "@Maya hi" alone when talk mode is on) */
export const firstMention = (raw: string): string | null => /^\s*@([\p{L}\p{N}_.-]{1,40})/u.exec(raw)?.[1] ?? null

// ---------------------------------------------------------------- instant commands
export type Cmd = { k: 'come' } | { k: 'follow' } | { k: 'stay' } | { k: 'goto'; target: Target } | { k: 'emote'; name: string }
export type Target = { kind: 'station' | 'npc'; id: string; label: string }
export type TargetCand = Target & { names?: string[] }

const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()
const has = (n: string, phrases: string[]) => phrases.some((p) => new RegExp(`(?<!${L})${esc(p).replace(/ /g, '\\s+')}(?!${L})`, 'u').test(n))

const FOLLOW = ['follow me', 'follow', 'mere peeche aao', 'mere piche aao', 'mere peeche chalo', 'mere saath chalo', 'mere saath aao', 'saath chalo', 'peeche peeche aao', 'mere sath chalo', 'मेरे पीछे आओ', 'मेरे साथ चलो', 'पीछे चलो', 'पीछे आओ']
const STAY = ['stay', 'stay here', 'stay put', 'wait', 'wait here', 'stop', 'halt', 'hold on', 'ruko', 'ruk', 'ruk jao', 'ruko yahin', 'yahin ruko', 'yahan ruko', 'yaha ruko', 'thehro', 'theher jao', 'रुको', 'रुक जाओ', 'यहीं रुको', 'ठहरो']
const COME = ['come here', 'come to me', 'come back', 'come', 'here boy', 'here girl', 'aao', 'aajao', 'aa jao', 'idhar aao', 'idhar aa', 'idhar ao', 'yahan aao', 'yaha aao', 'yahaan aao', 'mere paas aao', 'mere paas aa', 'paas aao', 'इधर आओ', 'यहाँ आओ', 'यहां आओ', 'आओ', 'मेरे पास आओ', 'पास आओ']
const GO_VERBS = ['go', 'goto', 'walk', 'run', 'head', 'visit', 'trot', 'hurry', 'jao', 'jaao', 'ja', 'jaa', 'chalo', 'chal', 'जाओ', 'चलो', 'जा', 'दौड़ो']
const EMOTES: [string, string[]][] = [
  ['sit', ['sit', 'sit down', 'baith', 'baith jao', 'baitho', 'बैठो', 'बैठ जाओ']],
  ['dance', ['dance', 'boogie', 'naach', 'nacho', 'naacho', 'nach', 'nachho', 'नाचो', 'नाच', 'डांस']],
  ['wave', ['wave', 'say hi', 'say hello', 'hello', 'hi', 'hey', 'namaste', 'namaskar', 'haath hilao', 'hath hilao', 'हाथ हिलाओ', 'नमस्ते']],
  ['cheer', ['cheer', 'hooray', 'yay', 'shabash', 'शाबाश']],
  ['spin', ['spin', 'twirl', 'ghoom', 'ghumo', 'ghoomo', 'घूमो']],
  ['jump', ['jump', 'hop', 'kudo', 'kood', 'koodo', 'कूदो']],
  ['bow', ['bow', 'salaam', 'salam', 'झुको']],
  ['heart', ['heart', 'blow a kiss', 'love', 'pyaar', 'pyar', 'प्यार']],
  ['laugh', ['laugh', 'hasso', 'hanso', 'हंसो']],
  ['sleep', ['sleep', 'nap', 'so jao', 'soja', 'सो जाओ']],
  ['wag', ['wag', 'wag tail', 'poonch hilao', 'poonchh hilao']],
]
const STOP = new Set(['the', 'of', 'and', 'a', 'an', 'to', 'at', 'in', 'on', 'ka', 'ki', 'ke', 'ko', 'se', 'par', 'pe', 'me', 'ek', 'jao', 'go', 'visit'])
const sig = (s: string) => norm(s).split(' ').filter((w) => w.length >= 3 && !STOP.has(w))

/** the station / villager a message names ("go to the bakery"); fuzzy: shared words, 4-letter prefixes */
export function matchTarget(text: string, cands: TargetCand[]): Target | null {
  const words = sig(text)
  if (!words.length) return null
  let best: { c: TargetCand; score: number } | null = null
  for (const c of cands) {
    let score = 0
    for (const nm of [c.label, ...(c.names ?? [])]) {
      const toks = sig(nm)
      let s = 0
      for (const t of toks) if (words.some((w) => w === t || (w.length >= 4 && t.length >= 4 && (w.startsWith(t.slice(0, 4)) && t.startsWith(w.slice(0, 4)))))) s++
      if (s && toks.length) s += s / toks.length // fuller matches win ties
      score = Math.max(score, s)
    }
    if (score > 0 && (!best || score > best.score)) best = { c, score }
  }
  return best ? { kind: best.c.kind, id: best.c.id, label: best.c.label } : null
}

/** Short imperative messages only (long sentences are for the agent). English, Hindi (Devanagari) and Hinglish. */
export function parseCommand(raw: string, cands: TargetCand[]): Cmd | null {
  const n = norm(raw)
  if (!n) return null
  const words = n.split(' ').length
  if (words <= 10 && has(n, GO_VERBS)) { const t = matchTarget(n, cands); if (t) return { k: 'goto', target: t } }
  if (words <= 6) {
    if (has(n, FOLLOW)) return { k: 'follow' }
    if (has(n, STAY)) return { k: 'stay' }
    if (has(n, COME)) return { k: 'come' }
  }
  if (words <= 5) for (const [name, ws] of EMOTES) if (has(n, ws)) return { k: 'emote', name }
  return null
}
