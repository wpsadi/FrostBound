/**
 * Per-room "what this group actually did" memory, fed to NPCs and the narrator.
 *
 * Plain JSON (safe to persist in RoomState.aiMemory). If rooms.ts passes `ctx.memory`, that object is
 * mutated in place and persists with the room; otherwise an in-process registry keyed by room code is used.
 */
import { generateText } from 'ai'
import { model, aiEnabled, withTimeout, deadline, clip, userText, mentions, type StoryContext } from './core'

export type Moment = { d: number; k: 'solve' | 'vote' | 'fail' | 'ability' | 'prank' | 'oracle' | 'join'; t: string; who?: string[] }
export type NpcExchange = { d: number; u: string; q: string; a: string }
export type AiMemory = {
  v: 1
  /** ingest cursor: which day `seen` refers to, and how many times each dayLog line was already ingested */
  day: number
  seen: Record<string, number>
  moments: Moment[]
  /** "thrower>target" -> hits */
  hits: Record<string, number>
  chat: { d: number; u: string; t: string }[]
  npc: Record<string, { summary: string; recent: NpcExchange[]; n: number }>
  /** username -> number of chronicle chapters that named them */
  mentioned: Record<string, number>
  /** running "story so far" written by the narrator after each chapter */
  story: string
}

export const emptyMemory = (): AiMemory => ({ v: 1, day: 0, seen: {}, moments: [], hits: {}, chat: [], npc: {}, mentioned: {}, story: '' })

function normalize(m: Partial<AiMemory>): AiMemory {
  const e = emptyMemory()
  for (const k of Object.keys(e) as (keyof AiMemory)[]) if (m[k] === undefined || m[k] === null) (m as Record<string, unknown>)[k] = e[k]
  return m as AiMemory
}

const registry = new Map<string, AiMemory>()
const keyOf = (ctx: StoryContext) => ctx.roomCode ?? `${ctx.way.id}:${ctx.way.title}|${[...ctx.members].sort().join(',')}`

/** Get (and register) the memory for a story context. */
export function memFor(ctx: StoryContext): AiMemory {
  const key = keyOf(ctx)
  if (ctx.memory) { const m = normalize(ctx.memory); registry.set(key, m); return m }
  let m = registry.get(key)
  if (!m) {
    m = emptyMemory(); registry.set(key, m)
    if (registry.size > 600) registry.delete(registry.keys().next().value!)
  }
  return m
}
/** `target` is a persisted memory object or a room code. */
function resolve(target: AiMemory | string): AiMemory {
  if (typeof target !== 'string') return normalize(target)
  let m = registry.get(target)
  if (!m) { m = emptyMemory(); registry.set(target, m) }
  return m
}

// ---------------- ingest the room's dayLog ----------------
const RX = {
  solve: /^(.+?) solved "(.+?)"(.*)$/,
  vote: /^The group chose "(.+?)"\.\s*(.*)$/,
  fail: /^(.+?) tried "(.+?)" — not yet!/,
  ability: /^(\S+) \((.+?)\) (.+)$/,
  prank: /^Mischief afoot! (.+)$/,
  oracle: /^(\S+) consulted the Snow Oracle about "(.+?)"/,
  join: /^(\S+) stomped the snow off their boots and joined!/,
}

function parseLine(line: string, day: number): Moment | null {
  let m: RegExpMatchArray | null
  if ((m = line.match(RX.solve))) return { d: day, k: 'solve', t: m[2]! + (/Snow Oracle/.test(m[3]!) ? ' (with the Oracle’s help)' : ''), who: m[1]!.split(' & ').map((s) => s.trim()) }
  if ((m = line.match(RX.vote))) return { d: day, k: 'vote', t: `${m[1]} — ${clip(m[2], 140)}` }
  if ((m = line.match(RX.fail))) return { d: day, k: 'fail', t: m[2]!, who: [m[1]!] }
  if ((m = line.match(RX.oracle))) return { d: day, k: 'oracle', t: m[2]!, who: [m[1]!] }
  if ((m = line.match(RX.prank))) return { d: day, k: 'prank', t: clip(m[1], 140) }
  if ((m = line.match(RX.join))) return { d: day, k: 'join', t: 'joined the group', who: [m[1]!] }
  if ((m = line.match(RX.ability))) return { d: day, k: 'ability', t: clip(`${m[2]}: ${m[3]}`, 140), who: [m[1]!] }
  return null // narrator quips, system notices, "X chatted with Y" (exchanges are stored separately)
}

/** Pull new lines from ctx.log (today's dayLog) into memory. Idempotent. */
export function ingest(ctx: StoryContext): AiMemory {
  const mem = memFor(ctx)
  try {
    if (mem.day !== ctx.day) { mem.day = ctx.day; mem.seen = {} }
    const counts: Record<string, number> = {}
    for (const line of ctx.log ?? []) {
      if (typeof line !== 'string') continue
      counts[line] = (counts[line] ?? 0) + 1
      if (counts[line]! <= (mem.seen[line] ?? 0)) continue
      mem.seen[line] = counts[line]!
      const mo = parseLine(line, ctx.day)
      if (mo) mem.moments.push(mo)
    }
    // keep it bounded: drop low-value moments first
    while (mem.moments.length > 70) {
      const i = mem.moments.findIndex((x) => x.k === 'fail' || x.k === 'oracle' || x.k === 'join')
      mem.moments.splice(i >= 0 ? i : 0, 1)
    }
  } catch { /* never let memory break gameplay */ }
  return mem
}

// ---------------- hooks for ws.ts (chat / snowballs) ----------------
export function noteChat(target: AiMemory | string, username: string, text: string, day?: number) {
  const mem = resolve(target)
  const t = userText(text, 140)
  if (t.length < 4 || /^(lol|ok|k|yes|no|hi|hey|ha+|xd)\W*$/i.test(t)) return
  mem.chat.push({ d: day ?? mem.day, u: clip(username, 20), t })
  if (mem.chat.length > 14) mem.chat.splice(0, mem.chat.length - 14)
}
export function noteHit(target: AiMemory | string, thrower: string, victim: string) {
  if (!thrower || !victim || thrower === victim) return
  const mem = resolve(target)
  const k = `${clip(thrower, 20)}>${clip(victim, 20)}`
  mem.hits[k] = (mem.hits[k] ?? 0) + 1
  if (Object.keys(mem.hits).length > 40) delete mem.hits[Object.keys(mem.hits)[0]!]
}

// ---------------- NPC conversation memory ----------------
export function npcThread(mem: AiMemory, npcId: string) {
  return (mem.npc[npcId] ??= { summary: '', recent: [], n: 0 })
}

export function noteNpcExchange(mem: AiMemory, npcId: string, npcName: string, ex: NpcExchange) {
  const th = npcThread(mem, npcId)
  th.n += 1
  th.recent.push({ ...ex, q: userText(ex.q, 160), a: clip(ex.a, 220) })
  if (th.recent.length <= 8) return
  // fold the 4 oldest exchanges into the running summary (cheap background call, heuristic fallback)
  const old = th.recent.splice(0, 4)
  const prev = th.summary
  const heuristic = clip(`${th.summary} ${old.map((e) => `Day ${e.d}: ${e.u} asked “${clip(e.q, 50)}”.`).join(' ')}`, 500)
  th.summary = heuristic
  if (!aiEnabled()) return
  const p = generateText({
    model: model(),
    system: `You keep ${npcName}'s private memory of conversations with a group of players in a Christmas mystery game. Merge the old summary and new exchanges into at most 3 short sentences (max 70 words): who asked what, what ${npcName} told them, any promise or running joke. Use player names; refer to players with they/them. Plain text.`,
    prompt: `OLD SUMMARY: ${prev || '(none)'}\nNEW EXCHANGES:\n${old.map((e) => `Day ${e.d} — ${e.u}: ${e.q}\n${npcName}: ${e.a}`).join('\n')}`,
    maxOutputTokens: 300,
    maxRetries: 0,
    abortSignal: deadline(12_000),
  }).then((x) => clip(x.text, 500) || heuristic)
  void withTimeout(p, 13_000, heuristic).then((s) => { th.summary = s })
}

// ---------------- digests for prompts ----------------
const joinNames = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} & ${xs.at(-1)}`)

export function solvesBy(mem: AiMemory, user: string) {
  return mem.moments.filter((m) => m.k === 'solve' && m.who?.includes(user))
}

export function snowballDigest(mem: AiMemory, max = 3) {
  const top = Object.entries(mem.hits).sort((a, b) => b[1] - a[1]).slice(0, max)
  if (!top.length) return ''
  return top.map(([k, n]) => { const [a, b] = k.split('>'); return `${a} hit ${b} with ${n} snowball${n === 1 ? '' : 's'}` }).join('; ')
}

/** Compact chronological digest of what the group did (for prompts). */
export function groupDigest(mem: AiMemory, opts: { maxChars?: number; onlyDay?: number; members?: string[] } = {}) {
  const max = opts.maxChars ?? 900
  const byDay = new Map<number, string[]>()
  const fails = new Map<string, number>()
  for (const m of mem.moments) {
    if (opts.onlyDay && m.d !== opts.onlyDay) continue
    if (m.k === 'fail') { const k = `${m.d}|${m.t}`; fails.set(k, (fails.get(k) ?? 0) + 1); continue }
    if (m.k === 'join') continue
    const line = m.k === 'solve' ? `${joinNames(m.who ?? [])} solved "${m.t}"`
      : m.k === 'vote' ? `group vote: ${m.t}`
      : m.k === 'oracle' ? `${m.who?.[0]} begged the Snow Oracle for help on "${m.t}"`
      : m.k === 'ability' ? `${m.who?.[0]} used ${m.t}`
      : `prank: ${m.t}`
    const arr = byDay.get(m.d) ?? []; arr.push(line); byDay.set(m.d, arr)
  }
  for (const [k, n] of fails) if (n >= 2) { const [d, t] = k.split('|'); const arr = byDay.get(Number(d)) ?? []; arr.push(`"${t}" took ${n + 1} tries`); byDay.set(Number(d), arr) }
  const parts = [...byDay.entries()].sort((a, b) => a[0] - b[0]).map(([d, xs]) => `Day ${d}: ${xs.join('; ')}.`)
  const sb = snowballDigest(mem)
  if (sb && !opts.onlyDay) parts.push(`Snowball fight: ${sb}.`)
  // keep the most recent material when trimming
  let out = parts.join('\n')
  while (out.length > max && parts.length > 1) { parts.shift(); out = parts.join('\n') }
  return clip(out, max)
}

export function chatDigest(mem: AiMemory, n = 4, day?: number) {
  return mem.chat.filter((c) => day === undefined || c.d === day).slice(-n).map((c) => `${c.u}: “${c.t}”`).join(' / ')
}

/** NPC chats (all NPCs) worth a narrator's mention, e.g. "Ash asked Biscuit about the bell". */
export function npcTalkDigest(mem: AiMemory, npcNames: Record<string, string>, day?: number, n = 4) {
  const xs: string[] = []
  for (const [id, th] of Object.entries(mem.npc)) {
    for (const e of th.recent) if (day === undefined || e.d === day) xs.push(`${e.u} asked ${npcNames[id] ?? 'a villager'} “${clip(e.q, 60)}”`)
  }
  return xs.slice(-n).join('; ')
}

/** Who in `members` the chronicle has not named yet (fewest mentions first). */
export function leastMentioned(mem: AiMemory, members: string[]) {
  return [...members].sort((a, b) => (mem.mentioned[a] ?? 0) - (mem.mentioned[b] ?? 0)).filter((m) => !(mem.mentioned[m] ?? 0))
}
export function recordMentions(mem: AiMemory, members: string[], text: string) {
  for (const m of members) if (mentions(text, m)) mem.mentioned[m] = (mem.mentioned[m] ?? 0) + 1
}
export { joinNames }
