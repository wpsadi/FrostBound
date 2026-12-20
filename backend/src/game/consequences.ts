/**
 * Votes with consequences ("Voices at the bonfire").
 *
 *  - Before voting, every ballot shows 1–2 villager opinions. They are derived from the tale at once (so a
 *    ballot is never bare) and upgraded by ONE gpt call per tale, cached on disk (data/voices/), so every
 *    room playing that tale reuses them. Opinions hint at an option's worth through character, never numbers.
 *  - The winning option leaves a mark on TOMORROW (days 1–4), within existing systems: the best-valued option
 *    gives a head start (+1 clue token), the next a free Snow Oracle whisper, a middle one a warm start
 *    (+meter), and the silliest one leaves a snowman for the village box. Every path gives something; the
 *    meter delta still rewards the wise choice. The next dawn page opens with "Because you chose …".
 *
 * Pure helpers + the cache live here; rooms.ts owns the state changes.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Way } from './schema'
import type { ConsequenceKind, VoteConsequence, VoteVoice } from './protocol'
import { DATA_DIR } from '../env'
import { fetchData } from '../dataSource'
import { hashStr } from './rng'
import { stripStage } from '../ai/stage'
import { villagerVoices, type AiVoiceDay } from '../ai/voices'

type Option = Way['days'][number]['vote']['options'][number]

// ---------------- consequence kinds ----------------
/** kind by value rank (0 = highest meterDelta) for 2, 3 or 4 options */
const KIND_BY_RANK: Record<number, ConsequenceKind[]> = {
  2: ['clue', 'decor'],
  3: ['clue', 'hint', 'decor'],
  4: ['clue', 'hint', 'warm', 'decor'],
}
export const WARM_BONUS = 4

/** Rank options by meterDelta (ties keep authored order) → the consequence each would leave tomorrow. */
export function kindsFor(options: Option[]): Record<string, ConsequenceKind> {
  const ranked = options.map((o, i) => ({ o, i })).sort((a, b) => b.o.meterDelta - a.o.meterDelta || a.i - b.i)
  const table = KIND_BY_RANK[Math.min(4, Math.max(2, options.length))]!
  return Object.fromEntries(ranked.map((r, k) => [r.o.id, table[Math.min(k, table.length - 1)]!]))
}

const singular = (token: string) => token.replace(/ies$/i, 'y').replace(/(?<!s)s$/i, '')

export function effectText(way: Way, kind: ConsequenceKind): string {
  switch (kind) {
    case 'clue': return `+1 ${singular(way.tokenName)}`
    case 'hint': return 'First Oracle hint free'
    case 'warm': return `+${WARM_BONUS} ${way.meter.name}`
    case 'decor': return '⛄ A snowman for the village'
  }
}

function fallbackMorrow(way: Way, kind: ConsequenceKind): string {
  switch (kind) {
    case 'clue': return `the friends wake with a head start: one more ${singular(way.tokenName).toLowerCase()} already in hand.`
    case 'hint': return 'the Snow Oracle owes the group a favour: today, its first whisper is free.'
    case 'warm': return `the laughter kept everyone warm through the night (+${WARM_BONUS} ${way.meter.name}).`
    case 'decor': return 'somebody built a lopsided snowman overnight. It is waiting in the decoration box.'
  }
}

const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s)
const clip = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t }

/** The consequence the winning option leaves (days 1–4 only; day 5 has no tomorrow). */
export function consequenceFor(way: Way, day: number, opt: Option, morrow?: string): VoteConsequence | null {
  if (day >= 5) return null
  const d = way.days[day - 1]
  if (!d) return null
  const kind = kindsFor(d.vote.options)[opt.id] ?? 'warm'
  const body = clip(lowerFirst(morrow?.trim() || fallbackMorrow(way, kind)), 220)
  return { day, optionId: opt.id, label: opt.label, kind, effect: effectText(way, kind), line: `Because you chose “${clip(opt.label, 70)}”, ${body}`, applied: false }
}

// ---------------- villager voices ----------------
type Tier = 'good' | 'mid' | 'low'
function tierOf(options: Option[], o: Option): Tier {
  const max = Math.max(...options.map((x) => x.meterDelta))
  const min = Math.min(...options.map((x) => x.meterDelta))
  if (o.meterDelta === max && max > min) return 'good'
  if (o.meterDelta === min && (o.meterDelta < 0 || max - min >= 4)) return 'low'
  return 'mid'
}
const SPOKEN: Record<Tier, string[]> = {
  good: ['That\'s the steady choice. It\'ll pay off by morning, mark me.', 'Sensible boots, sensible plan. I\'d go this way.', 'I\'ve a good feeling about this one. Practical, too.'],
  mid: ['Harmless enough… though I doubt it gets you far.', 'Pleasant, yes. Clever? I\'m not so sure.', 'It won\'t hurt. Won\'t help much either, I\'d wager.'],
  low: ['Ha! Delightful chaos. Possibly too much chaos.', 'It\'ll make a lovely story… just maybe not progress.', 'Oh, what fun! Mind you, fun isn\'t the same as useful.'],
}
// animals say real words too (no narrated *actions*: the ballot shows only what a villager says)
const ACTED: Record<Tier, string[]> = {
  good: ['This one. Definitely this one. Firmly this one.', 'Yes, yes, yes, this ballot has my full approval!'],
  mid: ['Hm. It is fine. Polite, even. I wandered off halfway through.', 'Unimpressive, but not unkind. Next, please.'],
  low: ['Ooh, ooh, this one! I am suspiciously delighted!', 'Fun! Wonderful! Something may get knocked over!'],
}

const firstName = (n: string) => n.split(/\s+/)[0]!
function speakerFor(way: Way, day: number, o: Option, used: Set<string>, seed: number) {
  const text = `${o.label} ${o.outcome}`
  const named = way.npcs.find((n) => !used.has(n.id) && new RegExp(`\\b${firstName(n.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text))
  if (named) return named
  const met = way.npcs.filter((n) => n.knowsFromDay <= day && !used.has(n.id))
  const pool = met.length ? met : way.npcs.filter((n) => !used.has(n.id))
  const all = pool.length ? pool : way.npcs
  return all[seed % all.length]!
}

/** Opinions derived from the tale alone (instant; also the fallback when the model is unavailable). */
export function derivedVoices(way: Way, day: number): VoteVoice[] {
  const d = way.days[day - 1]
  if (!d || !way.npcs.length) return []
  const used = new Set<string>()
  return d.vote.options.map((o, i) => {
    const seed = hashStr(`${way.title}|${day}|${o.id}`)
    const npc = speakerFor(way, day, o, used, seed + i)
    used.add(npc.id)
    const tier = tierOf(d.vote.options, o)
    const animal = npc.look.kind === 'animal'
    const lines = animal ? ACTED[tier] : SPOKEN[tier]
    return { optionId: o.id, npcId: npc.id, name: npc.name, line: lines[seed % lines.length]! }
  })
}

// ---------------- AI voices: one call per tale, cached on disk ----------------
export type TaleVoices = { key: string; days: Record<string, { voices: VoteVoice[]; morrow: Record<string, string> }> }
const CACHE_DIR = process.env.VOICE_CACHE_DIR || join(DATA_DIR, 'voices')
const mem = new Map<string, TaleVoices>()
const inflight = new Map<string, Promise<TaleVoices | null>>()
/** hard cap on model calls per process-hour (each is one whole tale) */
const MAX_CALLS_PER_HOUR = Number(process.env.VOICE_AI_PER_HOUR ?? 24)
let calls: number[] = []

/** Cache key: the tale's votes + cast (a rewritten tale with the same id gets fresh voices). */
export function taleKey(way: Way) {
  return `${way.id}-${hashStr(JSON.stringify([way.title, way.npcs.map((n) => n.id), way.days.map((d) => d.vote)])).toString(36)}`
}
const cacheFile = (key: string) => join(CACHE_DIR, `${key.replace(/[^a-z0-9-]/gi, '')}.json`)

export function cachedVoices(way: Way): TaleVoices | null {
  const key = taleKey(way)
  const hit = mem.get(key)
  if (hit) return hit
  try {
    const f = cacheFile(key)
    if (!existsSync(f)) return null
    const v = JSON.parse(readFileSync(f, 'utf8')) as TaleVoices
    if (v?.key !== key) return null
    mem.set(key, v)
    return v
  } catch { return null }
}

function normalise(way: Way, raw: AiVoiceDay[]): TaleVoices['days'] {
  const out: TaleVoices['days'] = {}
  const byId = new Map(way.npcs.map((n) => [n.id, n]))
  for (const d of way.days) {
    const got = raw.find((r) => Number(r.day) === d.day)
    const derived = derivedVoices(way, d.day)
    const voices: VoteVoice[] = []
    const morrow: Record<string, string> = {}
    for (const o of d.vote.options) {
      const ro = got?.options.find((x) => x.optionId === o.id)
      const good = (ro?.voices ?? [])
        .filter((v) => byId.has(v.npcId) && typeof v.line === 'string' && v.line.trim().length >= 4)
        .slice(0, 2)
        .map((v) => ({ optionId: o.id, npcId: v.npcId, name: byId.get(v.npcId)!.name, line: clip(stripStage(v.line).replace(/^["“]|["”]$/g, ''), 140) }))
        .filter((v) => v.line.length >= 4)
      voices.push(...(good.length ? good : derived.filter((v) => v.optionId === o.id)))
      const m = String(ro?.morrow ?? '').trim()
      if (m.length >= 12 && !/\d+\s*(points?|%)/i.test(m)) morrow[o.id] = clip(m.replace(/^because you chose[^,]*,\s*/i, ''), 200)
    }
    out[String(d.day)] = { voices, morrow }
  }
  return out
}

/**
 * Kick off (or join) the one model call for this tale. Resolves to the cached voices, or null when the model
 * is off / over its hourly cap / failed (callers keep the derived voices). Never throws.
 */
export function ensureTaleVoices(way: Way): Promise<TaleVoices | null> {
  const hit = cachedVoices(way)
  if (hit) return Promise.resolve(hit)
  const key = taleKey(way)
  const running = inflight.get(key)
  if (running) return running
  const p = shippedVoices(key).then((v) => v ?? generateVoices(way, key)).finally(() => inflight.delete(key))
  inflight.set(key, p)
  return p
}

/** Read-through: voices shipped with the static data (data/voices/<key>.json on S3 / DATA_BASE_URL); null when absent or unreachable. */
const noShipped = new Set<string>()
async function shippedVoices(key: string): Promise<TaleVoices | null> {
  if (noShipped.has(key)) return null
  try {
    const v = await fetchData(`data/voices/${key.replace(/[^a-z0-9-]/gi, '')}.json`, { optional: true }) as TaleVoices | null
    if (v?.key !== key || !v.days) { noShipped.add(key); return null }
    mem.set(key, v)
    return v
  } catch (e) { console.warn('[voices] shipped copy unavailable:', (e as Error).message); return null }
}

function generateVoices(way: Way, key: string): Promise<TaleVoices | null> {
  const now = Date.now()
  calls = calls.filter((t) => now - t < 3_600_000)
  if (calls.length >= MAX_CALLS_PER_HOUR) return Promise.resolve(null)
  calls.push(now)
  const effects = Object.fromEntries(way.days.map((d) => [d.day, d.day >= 5 ? {} : Object.fromEntries(Object.entries(kindsFor(d.vote.options)).map(([id, k]) => [id, effectText(way, k)]))]))
  const p = villagerVoices(way, effects).then((raw) => {
    if (!raw || !raw.length) return null
    const v: TaleVoices = { key, days: normalise(way, raw) }
    mem.set(key, v)
    try { mkdirSync(CACHE_DIR, { recursive: true }); writeFileSync(cacheFile(key), JSON.stringify(v)) } catch { /* memory cache still holds */ }
    return v
  }).catch(() => null)
  return p
}

/** Best voices available right now for one day (AI-cached if present, else derived). */
export function voicesNow(way: Way, day: number): { voices: VoteVoice[]; morrow: Record<string, string>; ai: boolean } {
  const c = cachedVoices(way)?.days[String(day)]
  // older cached voices may still carry *stage directions*: show only the words, fall back per option when nothing is left
  const voices = (c?.voices ?? []).map((v) => ({ ...v, line: stripStage(v.line) })).filter((v) => v.line.length >= 4)
  if (voices.length) {
    const have = new Set(voices.map((v) => v.optionId))
    return { ...c!, voices: [...voices, ...derivedVoices(way, day).filter((v) => !have.has(v.optionId))], ai: true }
  }
  return { voices: derivedVoices(way, day), morrow: {}, ai: false }
}
