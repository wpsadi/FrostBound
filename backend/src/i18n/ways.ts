/**
 * Way (storyline) translation — lazy, cached, never blocking.
 *
 * Player-facing text of a tale is translated into hi / hinglish on first request and cached twice:
 *  • SQLite `tr_cache(key, lang, text, at)` — one row per field: key = `<scope>|<path>|<lang>|<srcHash>`
 *    (scope = `w<id>` for stock tales, `c<id>` for custom ones). Editing a source string changes its hash,
 *    so only that field is re-translated.
 *  • disk `data/tr/<lang>/way-XXX.json` (stock tales only) — { id, lang, at, fields: { path: { h, t } } },
 *    re-seeded into SQLite on load (hash-checked), so a fresh DB or another machine reuses translations.
 * Answer data, ids, numbers and mechanics are never touched: we only overwrite the string paths listed by
 * `collect()`. Strings used as shared-state keys / answers (sort items, mix ingredient names, hidden item
 * names, riddle answers, cipher plaintexts) stay canonical.
 *
 * Accepted answer alternates (riddle answers / cipher plaintexts in Hindi + Hinglish/romanised) are generated
 * once per tale, server-only (`ans.<activityId>` rows, lang '*', disk data/tr/answers/way-XXX.json).
 */
import { generateText, Output } from 'ai'
import { z } from 'zod'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { TrCacheRepo } from '../repo/chat'
import { RoomsRepo } from '../repo/rooms'
import { DATA_DIR } from '../env'
import { getWay, allWayIds } from '../ways'
import { fetchData, pool as runPool } from '../dataSource'
import type { Way, Activity } from '../game/schema'
import { stripWay } from '../game/strip'
import { model, aiEnabled, deadline, withTimeout } from '../ai/core'
import type { Lang } from './lang'
import { LANG_STYLE, NAME_RULE, glossaryBlock, DEVANAGARI, devanagariShare } from './glossary'

/** tr_cache lives in Postgres (repo/chat.ts, preloaded in memory); these two keep the old call shapes. */
const qGet = { get: (key: string): { text: string } | null => { const t = TrCacheRepo.get(key); return t === undefined ? null : { text: t } } }
const qPut = { run: (key: string, lang: string, text: string, _at: number) => TrCacheRepo.put(key, lang, text) }

const TR_DIR = process.env.TR_DIR || join(DATA_DIR, 'tr')
export type TrLang = Exclude<Lang, 'en'>
const hash = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 12)

// ---------------- which strings are player-facing ----------------
export type Field = { path: string; text: string }

/** Every translatable player-facing string of a tale, by JSON path. Names, ids, answers and keys are excluded. */
export function collect(way: Way): Field[] {
  const out: Field[] = []
  const add = (path: string, v: unknown) => { if (typeof v === 'string' && v.trim() && /\p{L}/u.test(v)) out.push({ path, text: v }) }
  add('title', way.title); add('tagline', way.tagline); add('setting.description', way.setting.description); add('hook', way.hook)
  if (way.premise) { add('premise.who', way.premise.who); add('premise.stakes', way.premise.stakes); add('premise.goal', way.premise.goal) }
  way.cast?.forEach((c, i) => add(`cast.${i}.who`, c.who))
  add('meter.name', way.meter.name); add('tokenName', way.tokenName)
  way.roles.forEach((r, i) => { const p = `roles.${i}.`; add(p + 'name', r.name); add(p + 'ability', r.ability); add(p + 'bestFor', r.bestFor); add(p + 'storyRole', r.storyRole) })
  way.npcs.forEach((n, i) => { const p = `npcs.${i}.`; add(p + 'title', n.title); add(p + 'personality', n.personality); add(p + 'speechStyle', n.speechStyle); add(p + 'bio', n.bio); add(p + 'wants', n.wants) })
  add('trickster.name', way.trickster.name)
  way.trickster.pranks.forEach((x, i) => add(`trickster.pranks.${i}`, x))
  way.days.forEach((d, di) => {
    const p = `days.${di}.`
    add(p + 'title', d.title); add(p + 'locationName', d.locationName); add(p + 'event', d.event); add(p + 'recap', d.recap); add(p + 'goal', d.goal)
    add(p + 'clue', d.clue); add(p + 'twist', d.twist); add(p + 'vote.question', d.vote.question)
    d.vote.options.forEach((o, oi) => { add(`${p}vote.options.${oi}.label`, o.label); add(`${p}vote.options.${oi}.outcome`, o.outcome) })
    d.activities.forEach((a, ai) => {
      const q = `${p}activities.${ai}.`
      add(q + 'title', a.title); add(q + 'story', a.story); add(q + 'instructions', a.instructions); add(q + 'winText', a.winText)
      add(q + 'scale2', a.scale2); add(q + 'scale6', a.scale6); add(q + 'why', a.why)
      dataFields(a, q + 'data.', add)
    })
  })
  add('finale.winText', way.finale.winText); add('finale.softLoseText', way.finale.softLoseText)
  way.rewards.forEach((r, i) => add(`rewards.${i}`, r))
  return out
}

function dataFields(a: Activity, p: string, add: (path: string, v: unknown) => void) {
  switch (a.kind) {
    case 'cipher': add(p + 'hint', a.data.hint); break // plaintext = answer
    case 'riddle': add(p + 'riddle', a.data.riddle); add(p + 'hint', a.data.hint); break // answer/accept = answers
    case 'rhythm': add(p + 'song', a.data.song); break
    case 'hidden': add(p + 'room', a.data.room); break // item names are shared-state keys
    case 'match': add(p + 'theme', a.data.theme); a.data.pairs.forEach((x, i) => { add(`${p}pairs.${i}.a`, x.a); add(`${p}pairs.${i}.b`, x.b) }); break // matched by index
    case 'sort': add(p + 'prompt', a.data.prompt); break // items = the answer order + shared-state keys
    case 'dig': add(p + 'treasureName', a.data.treasureName); break
    case 'route': add(p + 'from', a.data.from); add(p + 'to', a.data.to); break
    case 'quiz': a.data.questions.forEach((x, i) => { add(`${p}questions.${i}.q`, x.q); x.options.forEach((o, j) => add(`${p}questions.${i}.options.${j}`, o)); add(`${p}questions.${i}.explain`, x.explain) }); break // answered by index
    case 'fib': a.data.suspects.forEach((x, i) => add(`${p}suspects.${i}.statement`, x.statement)); add(p + 'reveal', a.data.reveal); break
    case 'sketch': add(p + 'subject', a.data.subject); a.data.features.forEach((x, i) => add(`${p}features.${i}`, x)); break
    case 'pitch': add(p + 'prompt', a.data.prompt); add(p + 'criteria', a.data.criteria); break
    case 'count': add(p + 'question', a.data.question); break
    case 'mix': add(p + 'prompt', a.data.prompt); add(p + 'clue', a.data.clue); break // ingredient names = answer keys
    case 'maze': add(p + 'goalName', a.data.goalName); break
    case 'spell': add(p + 'statueName', a.data.statueName); break
    default: break
  }
}

function setPath(obj: unknown, path: string, value: string) {
  const parts = path.split('.')
  let cur = obj as Record<string, unknown>
  for (let i = 0; i < parts.length - 1; i++) { cur = cur?.[parts[i]!] as Record<string, unknown>; if (!cur) return }
  const last = parts.at(-1)!
  if (typeof cur[last] === 'string') cur[last] = value
}

// ---------------- scope + views ----------------
/** stock tale (same object getWay returns) vs a room's custom tale */
/** translated clones -> their source tale (so a clone resolves to the same cache scope) */
const sourceOf = new WeakMap<Way, Way>()
const isStock = (way: Way) => getWay(way.id) === (sourceOf.get(way) ?? way)
const scopeOf = (way: Way) => (isStock(way) ? `w${way.id}` : `c${way.id}`)
const keyOf = (scope: string, path: string, lang: string, text: string) => `${scope}|${path}|${lang}|${hash(text)}`

export type WayView = {
  lang: TrLang
  /** full translated tale (answers / names / ids untouched) — server-side, e.g. for prompts */
  way: Way
  /** stripped client copy (stripWay of `way`) */
  pub: unknown
  /** English source string -> translated string (clues, outcomes, scene texts stored in English) */
  fwd: Map<string, string>
}
type Memo = { sig: string; view: WayView; recheckAt?: number }
const memo = new Map<string, Memo>() // `${scope}|${lang}` -> view
const inflight = new Map<string, Promise<WayView | null>>()
/** recent cache misses (skip the per-field SQLite scan on every snapshot while nothing changed) */
const misses = new Map<string, { sig: string; at: number }>()
const MISS_TTL_MS = 20_000
const failedAt = new Map<string, number>()
const RETRY_AFTER_FAIL_MS = 5 * 60_000
const sigOf = (fields: Field[]) => hash(fields.map((f) => f.path + '\u0001' + f.text).join('\u0002'))
const fieldsMemo = new WeakMap<Way, { fields: Field[]; sig: string }>()
function fieldsOf(way: Way) {
  let m = fieldsMemo.get(way)
  if (!m) { const fields = collect(way); m = { fields, sig: sigOf(fields) }; fieldsMemo.set(way, m) }
  return m
}

type ReadyListener = (way: Way, lang: TrLang, view: WayView) => void
const listeners: ReadyListener[] = []
/** Called once a tale's translation becomes available (ws hub pushes `way:tr` to sockets of that language). */
export function onWayReady(f: ReadyListener) { listeners.push(f) }

function diskFile(dir: string, id: number) { return join(TR_DIR, dir, `way-${String(id).padStart(3, '0')}.json`) }
type DiskFile = { id: number; lang: string; at: number; fields: Record<string, { h: string; t: string }> }
/** Shipped translations / answer alternates (data/tr/<dir>/way-XXX.json on S3 or DATA_BASE_URL), loaded once at boot by preloadShippedTr(). */
const shipped = new Map<string, DiskFile>()
/** Read-through: the locally generated file (TR_DIR, written by this process) first, else the shipped copy. */
function readDisk(dir: string, id: number): DiskFile | null {
  try { const f = diskFile(dir, id); if (existsSync(f)) return JSON.parse(readFileSync(f, 'utf8')) as DiskFile } catch { /* fall through */ }
  return shipped.get(`${dir}/${id}`) ?? null
}
/** Boot: fetch the shipped tr files that exist (missing = never generated, fine). A hard failure only warns: translations regenerate on demand. */
export async function preloadShippedTr() {
  const jobs = ['hi', 'hinglish', 'answers'].flatMap((dir) => allWayIds().map((id) => ({ dir, id })))
  let fails = 0
  await runPool(jobs, 8, async ({ dir, id }) => {
    try {
      const d = await fetchData(`data/tr/${dir}/way-${String(id).padStart(3, '0')}.json`, { optional: true })
      if (d && typeof d === 'object' && (d as DiskFile).fields) shipped.set(`${dir}/${id}`, d as DiskFile)
    } catch (e) { if (!fails++) console.warn('[tr] shipped translations unavailable:', (e as Error).message) }
  })
  console.log(`[tr] ${shipped.size} shipped translation files loaded${fails ? ` (${fails} failed, will regenerate)` : ''}`)
}
function writeDisk(dir: string, id: number, data: DiskFile) {
  try {
    mkdirSync(join(TR_DIR, dir), { recursive: true })
    const f = diskFile(dir, id), tmp = f + '.tmp'
    writeFileSync(tmp, JSON.stringify(data, null, 1)); renameSync(tmp, f)
  } catch (e) { console.warn('[tr] disk write failed', (e as Error).message) }
}

/** Cached translations for these fields (SQLite first, disk file as a seed). Missing fields are absent. */
function cachedFields(way: Way, lang: TrLang, fields: Field[]): Map<string, string> {
  const scope = scopeOf(way)
  const got = new Map<string, string>()
  let disk: DiskFile | null | undefined
  const now = Date.now()
  for (const f of fields) {
    const key = keyOf(scope, f.path, lang, f.text)
    const row = qGet.get(key)
    if (row) { got.set(f.path, row.text); continue }
    if (!isStock(way)) continue
    if (disk === undefined) disk = readDisk(lang, way.id)
    const d = disk?.fields[f.path]
    if (d && d.h === hash(f.text) && d.t) { got.set(f.path, d.t); try { qPut.run(key, lang, d.t, now) } catch { /* ignore */ } }
  }
  return got
}

function buildView(way: Way, lang: TrLang, fields: Field[], tr: Map<string, string>): WayView {
  const copy = structuredClone(way) as Way
  const fwd = new Map<string, string>()
  for (const f of fields) {
    const t = tr.get(f.path)
    if (!t) continue
    setPath(copy, f.path, t)
    fwd.set(f.text, t)
  }
  sourceOf.set(copy, sourceOf.get(way) ?? way)
  return { lang, way: copy, pub: stripWay(copy), fwd }
}

/**
 * Synchronous lookup: the translated view if every field is cached, else null (and, with `kick`, a background
 * translation starts; listeners fire when it is ready). English → null (callers use the source tale).
 */
export function wayView(way: Way, lang: Lang | null | undefined, kick = true): WayView | null {
  if (!lang || lang === 'en') return null
  const { fields, sig } = fieldsOf(way)
  const mk = `${scopeOf(way)}|${lang}`
  const m = memo.get(mk)
  if (m && m.sig === sig && (!m.recheckAt || Date.now() < m.recheckAt)) return m.view
  if (inflight.has(mk)) return m?.sig === sig ? m.view : null
  const miss = misses.get(mk)
  if (miss && miss.sig === sig && Date.now() - miss.at < MISS_TTL_MS) return null
  const tr = cachedFields(way, lang, fields)
  if (tr.size >= fields.length) {
    const view = buildView(way, lang, fields, tr)
    memo.set(mk, { sig, view })
    return view
  }
  if (kick) void ensureWay(way, lang)
  // nearly there (a stubborn field or two failed the script check): serve it, English for the gaps, recheck later
  if (tr.size >= fields.length * 0.97) {
    const view = buildView(way, lang, fields, tr)
    memo.set(mk, { sig, view, recheckAt: Date.now() + RETRY_AFTER_FAIL_MS })
    return view
  }
  misses.set(mk, { sig, at: Date.now() })
  return null
}

/** True while a translation for this tale/lang is being produced (or would be, given AI). */
export const wayPending = (way: Way, lang: Lang) => lang !== 'en' && !wayView(way, lang, false)

// ---------------- the translator ----------------
const CHUNK_FIELDS = 40
const CHUNK_CHARS = 6_500
const PARALLEL = 3

function chunks(fields: Field[]): Field[][] {
  const out: Field[][] = []
  let cur: Field[] = [], n = 0
  for (const f of fields) {
    if (cur.length && (cur.length >= CHUNK_FIELDS || n + f.text.length > CHUNK_CHARS)) { out.push(cur); cur = []; n = 0 }
    cur.push(f); n += f.text.length
  }
  if (cur.length) out.push(cur)
  return out
}

/** A translated string is acceptable for its language (script check). */
export function scriptOk(lang: TrLang, src: string, t: string): boolean {
  if (!t.trim()) return false
  if (lang === 'hinglish') return !DEVANAGARI.test(t)
  // Hindi: mostly Devanagari, except very short labels that may be all names/loanwords
  // (strings full of kept names — "Mayor of Holly Hollow" → "Holly Hollow की मेयर" — are mostly Latin; any Devanagari will do)
  const letters = (src.match(/\p{L}/gu) ?? []).length
  return letters < 14 || devanagariShare(t) >= 0.35 || (DEVANAGARI.test(t) && t !== src)
}

function systemFor(lang: TrLang, way: Way) {
  const names = [...new Set([...way.npcs.map((n) => n.name), ...(way.cast ?? []).map((c) => c.name), way.setting.name, ...way.days.map((d) => d.locationName)])].slice(0, 40)
  return `You translate a cosy Christmas adventure game ("${way.title}", ${way.theme === 'dark' ? 'gently spooky' : 'cosy'} theme) into ${lang === 'hi' ? 'Hindi (Devanagari)' : 'Hinglish (Roman letters)'}.
STYLE: ${LANG_STYLE[lang]}
RULES: ${NAME_RULE} Character and place names in this tale include: ${names.join(', ')}. Translate meaning and mood, not word-by-word; keep each string about the same length; keep line breaks. Never add stage directions, tone labels or actions in brackets or asterisks. Never add or drop facts — these strings are game text (instructions must stay exact about what to do). Never explain; return only the translations.
${glossaryBlock(lang)}`
}

async function translateChunk(way: Way, lang: TrLang, part: Field[], attempt = 0): Promise<Map<string, string>> {
  const keys = part.map((_, i) => `f${i}`)
  const schema = z.object(Object.fromEntries(keys.map((k) => [k, z.string()])))
  const src = Object.fromEntries(part.map((f, i) => [`f${i}`, f.text]))
  const r = await generateText({
    model: model(),
    output: Output.object({ schema }),
    system: systemFor(lang, way),
    prompt: `Translate every value of this JSON object (keep the same keys; every key is required):\n${JSON.stringify(src)}`,
    maxOutputTokens: 16_000,
    maxRetries: 1,
    abortSignal: deadline(150_000),
  })
  const o = (r.output ?? {}) as Record<string, unknown>
  const got = new Map<string, string>()
  const bad: Field[] = []
  part.forEach((f, i) => {
    const t = typeof o[`f${i}`] === 'string' ? (o[`f${i}`] as string).trim() : ''
    if (scriptOk(lang, f.text, t)) got.set(f.path, t)
    else bad.push(f)
  })
  if (bad.length && attempt < 1) for (const [k, v] of await translateChunk(way, lang, bad, attempt + 1)) got.set(k, v)
  return got
}

async function pool<T, R>(items: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let i = 0
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await f(items[k]!) }
  }))
  return out
}

export type TrStats = { ms: number; fields: number; translated: number; calls: number }
let lastStats: TrStats | null = null
export const lastTranslateStats = () => lastStats

/** Translate (only the missing fields of) a tale; resolves to the view, or null when AI is off / it failed. */
export function ensureWay(way: Way, lang: TrLang): Promise<WayView | null> {
  const mk = `${scopeOf(way)}|${lang}`
  const cur = inflight.get(mk)
  if (cur) return cur
  if (!aiEnabled()) return Promise.resolve(null)
  if (Date.now() - (failedAt.get(mk) ?? 0) < RETRY_AFTER_FAIL_MS) return Promise.resolve(null)
  const p = (async () => {
    const t0 = Date.now()
    const { fields } = fieldsOf(way)
    const have = cachedFields(way, lang, fields)
    const missing = fields.filter((f) => !have.has(f.path))
    const parts = chunks(missing)
    const scope = scopeOf(way)
    const results = await pool(parts, PARALLEL, (part) => translateChunk(way, lang, part).catch((e) => { console.warn('[tr] chunk failed', way.id, lang, (e as Error).message?.slice(0, 160)); return new Map<string, string>() }))
    const now = Date.now()
    let n = 0
    for (const m of results) for (const [path, t] of m) {
      const f = missing.find((x) => x.path === path)!
      try { qPut.run(keyOf(scope, path, lang, f.text), lang, t, now) } catch { /* ignore */ }
      have.set(path, t); n++
    }
    lastStats = { ms: Date.now() - t0, fields: fields.length, translated: n, calls: parts.length }
    if (isStock(way) && n > 0) {
      const disk: DiskFile = { id: way.id, lang, at: now, fields: {} }
      for (const f of fields) { const t = have.get(f.path); if (t) disk.fields[f.path] = { h: hash(f.text), t } }
      writeDisk(lang, way.id, disk)
    }
    inflight.delete(mk) // (so wayView below rebuilds from the cache instead of waiting on itself)
    misses.delete(mk)
    if (have.size < fields.length) {
      failedAt.set(mk, Date.now())
      console.warn(`[tr] way ${way.id} ${lang}: ${fields.length - have.size}/${fields.length} fields still missing`)
      if (have.size < fields.length * 0.97) return null
    }
    console.log(`[tr] way ${way.id} → ${lang}: ${n} fields in ${parts.length} calls, ${((Date.now() - t0) / 1000).toFixed(1)}s`)
    void ensureAnswers(way)
    const view = wayView(way, lang, false)
    if (view) for (const l of listeners) { try { l(way, lang, view) } catch (e) { console.warn('[tr] listener', e) } }
    return view
  })().catch((e) => { failedAt.set(mk, Date.now()); console.warn('[tr] failed', way.id, lang, (e as Error).message?.slice(0, 200)); return null })
    .finally(() => { if (inflight.get(mk) === p) inflight.delete(mk) })
  inflight.set(mk, p)
  return p
}

// ---------------- answer alternates (server-only) ----------------
type AnsSrc = { id: string; kind: 'riddle' | 'cipher'; answer: string; accept: string[] }
function answerSources(way: Way): AnsSrc[] {
  const out: AnsSrc[] = []
  for (const d of way.days) for (const a of d.activities) {
    if (a.kind === 'riddle') out.push({ id: a.id, kind: 'riddle', answer: a.data.answer, accept: a.data.accept ?? [] })
    if (a.kind === 'cipher') out.push({ id: a.id, kind: 'cipher', answer: a.data.plaintext, accept: [] })
  }
  return out
}
const ansKey = (way: Way, s: AnsSrc) => keyOf(scopeOf(way), `ans.${s.id}`, '*', `${s.answer}|${s.accept.join('|')}`)
const ansInflight = new Map<string, Promise<void>>()

/** Unicode-aware normalisation for translated / transliterated guesses (keeps Devanagari incl. matras). */
export const normAny = (s: string) => String(s ?? '').normalize('NFC').toLowerCase()
  .replace(/[^\p{L}\p{M}\p{N} ]/gu, ' ').replace(/\b(the|a|an)\b/g, ' ').replace(/\s+/g, ' ').trim()

/** Accepted Hindi / Hinglish / romanised equivalents of a riddle answer or cipher plaintext (cached only; kicks generation). */
export function answerAlts(way: Way, activityId: string): string[] {
  const s = answerSources(way).find((x) => x.id === activityId)
  if (!s) return []
  const row = qGet.get(ansKey(way, s))
  if (row) { try { return (JSON.parse(row.text) as string[]).filter((x) => typeof x === 'string') } catch { return [] } }
  if (isStock(way)) {
    const disk = readDisk('answers', way.id)?.fields[`ans.${s.id}`]
    if (disk && disk.h === hash(`${s.answer}|${s.accept.join('|')}`)) { try { qPut.run(ansKey(way, s), '*', disk.t, Date.now()) } catch { /* */ } try { return JSON.parse(disk.t) as string[] } catch { return [] } }
  }
  void ensureAnswers(way)
  return []
}

/** Copy a hash-matching disk entry into SQLite; true when found. */
function seedAnswer(way: Way, s: AnsSrc): boolean {
  if (!isStock(way)) return false
  const d = readDisk('answers', way.id)?.fields[`ans.${s.id}`]
  if (!d || d.h !== hash(`${s.answer}|${s.accept.join('|')}`)) return false
  try { qPut.run(ansKey(way, s), '*', d.t, Date.now()) } catch { /* */ }
  return true
}

/** All cached alternates of every unsolved riddle/cipher (NPC redaction uses these too). */
export function allAnswerAlts(way: Way, skip: string[] = []): string[] {
  const out: string[] = []
  for (const s of answerSources(way)) {
    if (skip.includes(s.id)) continue
    const row = qGet.get(ansKey(way, s))
    if (row) { try { out.push(...(JSON.parse(row.text) as string[])) } catch { /* */ } }
  }
  return out
}

export function ensureAnswers(way: Way): Promise<void> {
  const mk = scopeOf(way)
  const cur = ansInflight.get(mk)
  if (cur) return cur
  const srcs = answerSources(way).filter((s) => !qGet.get(ansKey(way, s)) && !seedAnswer(way, s))
  if (!srcs.length || !aiEnabled()) return Promise.resolve()
  const p = (async () => {
    const keys = srcs.map((_, i) => `a${i}`)
    const schema = z.object(Object.fromEntries(keys.map((k) => [k, z.array(z.string())])))
    const r = await generateText({
      model: model(),
      output: Output.object({ schema }),
      system: 'You list how Indian players might type the answer to a word puzzle in Hindi. For each English answer give 3–8 short equivalents: the natural Hindi translation in Devanagari, the same Hindi words romanised (Hinglish spelling variants, e.g. "chandi ki ghanti", "chaandi ki ghanti"), and common Hindi synonyms in both scripts. Only real equivalents of the same meaning — never vaguer or different answers. No English repeats.',
      prompt: `Answers (JSON):\n${JSON.stringify(Object.fromEntries(srcs.map((s, i) => [`a${i}`, [s.answer, ...s.accept].join(' / ')])))}`,
      maxOutputTokens: 4_000,
      maxRetries: 1,
      abortSignal: deadline(60_000),
    })
    const o = (r.output ?? {}) as Record<string, unknown>
    const now = Date.now()
    const disk: DiskFile = readDisk('answers', way.id) ?? { id: way.id, lang: '*', at: now, fields: {} }
    srcs.forEach((s, i) => {
      const list = Array.isArray(o[`a${i}`]) ? (o[`a${i}`] as unknown[]).map((x) => String(x).trim()).filter((x) => normAny(x).length >= 2).slice(0, 10) : []
      if (!list.length) return
      const text = JSON.stringify(list)
      try { qPut.run(ansKey(way, s), '*', text, now) } catch { /* */ }
      disk.fields[`ans.${s.id}`] = { h: hash(`${s.answer}|${s.accept.join('|')}`), t: text }
    })
    disk.at = now
    if (isStock(way)) writeDisk('answers', way.id, disk)
  })().catch((e) => console.warn('[tr] answers failed', way.id, (e as Error).message?.slice(0, 160))).finally(() => ansInflight.delete(mk))
  ansInflight.set(mk, p)
  return p
}

// ---------------- free text (chronicle chapters etc.) ----------------
const textInflight = new Map<string, Promise<string | null>>()
/** Translate one piece of generated prose (cached by content hash). Null when AI is off / failed. */
export function translateText(text: string, lang: TrLang, opts: { way?: Way; kind?: string; timeoutMs?: number } = {}): Promise<string | null> {
  const src = String(text ?? '').trim()
  if (!src) return Promise.resolve(null)
  const key = `t|${lang}|${hash(src)}`
  const row = qGet.get(key)
  if (row) return Promise.resolve(row.text)
  if (!aiEnabled()) return Promise.resolve(null)
  const cur = textInflight.get(key)
  if (cur) return cur
  const ms = opts.timeoutMs ?? 60_000
  const p = withTimeout(generateText({
    model: model(),
    output: Output.object({ schema: z.object({ text: z.string() }) }),
    system: `${opts.way ? systemFor(lang, opts.way) : `Translate game text into ${lang === 'hi' ? 'Hindi (Devanagari)' : 'Hinglish (Roman letters)'}. Never add stage directions, tone labels or actions in brackets or asterisks. STYLE: ${LANG_STYLE[lang]} ${NAME_RULE} ${glossaryBlock(lang)}`}${opts.kind ? `\nThis is ${opts.kind}.` : ''}`,
    prompt: `Translate:\n${src}`,
    maxOutputTokens: 4_000,
    maxRetries: 1,
    abortSignal: deadline(ms),
  }).then((r) => {
    const t = String((r.output as { text?: unknown } | undefined)?.text ?? '').trim()
    if (!scriptOk(lang, src, t)) return null
    try { qPut.run(key, lang, t, Date.now()) } catch { /* */ }
    return t
  }), ms + 500, null).finally(() => textInflight.delete(key))
  textInflight.set(key, p)
  return p
}

/** Sync lookup of an already-translated prose string. */
export function cachedText(text: string, lang: Lang): string | null {
  if (lang === 'en') return null
  return qGet.get(`t|${lang}|${hash(String(text ?? '').trim())}`)?.text ?? null
}

// ---------------- pre-warm ----------------
let prewarmTimer: ReturnType<typeof setTimeout> | null = null
/**
 * Low-priority background job: Hinglish for the tales of the 10 most recently active rooms, one tale at a time.
 * Disabled with TR_PREWARM=0 (and whenever AI is off).
 */
export function startPrewarm(opts: { firstDelayMs?: number; everyMs?: number } = {}) {
  if (process.env.TR_PREWARM === '0' || prewarmTimer) return
  const every = opts.everyMs ?? 20 * 60_000
  const tick = async () => {
    try {
      if (!aiEnabled()) return
      const ids = await RoomsRepo.recentStockWayIds(10)
      for (const id of [...new Set(ids)]) {
        const way = getWay(id)
        if (!way || !wayPending(way, 'hinglish')) continue
        if (inflight.size > 0) break // a player-triggered translation is running: stay out of its way
        await ensureWay(way, 'hinglish')
        await new Promise((r) => setTimeout(r, 5_000))
      }
    } catch (e) { console.warn('[tr] prewarm', (e as Error).message) }
    finally { prewarmTimer = setTimeout(tick, every) }
  }
  prewarmTimer = setTimeout(tick, opts.firstDelayMs ?? 90_000)
}

// ---------------- small fixed strings the story engine composes around tale text ----------------
const S = {
  day: { en: 'Day', hi: 'दिन', hinglish: 'Din' },
  twist: { en: 'The Twist', hi: 'मोड़', hinglish: 'Twist' },
  vote: { en: 'Evening Vote', hi: 'शाम का वोट', hinglish: 'Shaam ka Vote' },
  finale: { en: 'The Finale', hi: 'आख़िरी रात', hinglish: 'Finale' },
  win: { en: '🎉 You did it!', hi: '🎉 तुमने कर दिखाया!', hinglish: '🎉 Tumne kar dikhaya!' },
  late: { en: '🌨️ Fashionably Late', hi: '🌨️ थोड़ी देर से, पर शान से', hinglish: '🌨️ Thoda late, par style mein' },
  finaleTrickster: {
    en: 'One of you has been {name} all along! Vote for who you think the Trickster is, then the host reveals the ending.',
    hi: 'तुम में से एक शुरू से {name} था! वोट दो कि नटखट कौन है, फिर मेज़बान अंत खोलेगा।',
    hinglish: 'Tum mein se ek shuru se {name} tha! Vote karo ki Trickster kaun hai, phir host ending reveal karega.',
  },
  finalePlain: {
    en: 'The final moment arrives. The host can reveal the ending when everyone is ready.',
    hi: 'आख़िरी पल आ गया। सब तैयार हों तो मेज़बान अंत खोल सकता है।',
    hinglish: 'Aakhri pal aa gaya. Sab ready hon toh host ending reveal kar sakta hai.',
  },
  unmasked: { en: 'You unmasked {who} as {name}! (+10)', hi: 'तुमने {who} को {name} के रूप में पकड़ लिया! (+10)', hinglish: 'Tumne {who} ko {name} ke roop mein pakad liya! (+10)' },
  escaped: { en: '{who} was {name} all along and earns the Jolly Joker scarf! 🧣', hi: '{who} शुरू से {name} था और Jolly Joker मफ़लर जीतता है! 🧣', hinglish: '{who} shuru se {name} tha aur Jolly Joker scarf jeet gaya! 🧣' },
} as const
export type StoryStr = keyof typeof S
export function storyStr(lang: Lang, k: StoryStr, vars: Record<string, string> = {}): string {
  return S[k][lang].replace(/\{(\w+)\}/g, (_, v: string) => vars[v] ?? '')
}
