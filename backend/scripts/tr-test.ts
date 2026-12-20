/**
 * Story translation test with REAL AI (costs tokens — max 2 tales).
 *   bun scripts/tr-test.ts [wayId=1] [--fresh]
 * Translates one tale into hinglish and hi, validates the result and prints samples + timings, then runs one
 * Hinglish NPC chat. Uses a throwaway Postgres DB; translations land in data/tr/ (reused by the live server).
 * --fresh: write to a temp TR_DIR instead (forces real calls even when data/tr already has the tale).
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const args = process.argv.slice(2)
const wayIds = args.filter((a) => /^\d+$/.test(a)).map(Number).slice(0, 2)
if (!wayIds.length) wayIds.push(1)
const tmp = mkdtempSync(join(tmpdir(), 'tr-test-'))
const { createTestDb } = await import('./lib/testdb')
const tdb = await createTestDb()
process.env.DATABASE_URL = tdb.url
process.on('exit', () => { Bun.spawnSync(['bun', join(import.meta.dir, 'lib', 'dropdb.ts'), tdb.url]) })
if (args.includes('--fresh')) process.env.TR_DIR = join(tmp, 'tr')

await (await import('../src/repo')).initRepos()
const { getWay } = await import('../src/ways')
const tr = await import('../src/i18n/ways')
const { aiEnabled } = await import('../src/ai/core')
const { npcChat } = await import('../src/ai/npc')
const { stripWay } = await import('../src/game/strip')
const { DEVANAGARI, devanagariShare } = await import('../src/i18n/glossary')

let failures = 0
const check = (ok: boolean, msg: string) => { console.log(`  ${ok ? '✔' : '✘'} ${msg}`); if (!ok) failures++ }
const clip = (s: string, n = 160) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

if (!aiEnabled()) { console.error('AI is off (no OPENAI_API_KEY in backend/.env) — this test needs real AI.'); process.exit(2) }

/** every leaf path of a JSON value */
function leaves(v: unknown, p = '', out = new Map<string, unknown>()) {
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) leaves(x, p ? `${p}.${k}` : k, out)
  else out.set(p, v)
  return out
}

for (const id of wayIds) {
  const way = getWay(id)
  if (!way) { console.error(`no way ${id}`); process.exit(2) }
  const file = join(import.meta.dir, '..', 'data', 'ways', `way-${String(id).padStart(3, '0')}.json`)
  const srcHash = createHash('sha1').update(readFileSync(file)).digest('hex')
  const fields = tr.collect(way)
  const fieldSet = new Set(fields.map((f) => f.path))
  console.log(`\n=== way ${id} "${way.title}" — ${fields.length} translatable fields, ${fields.reduce((n, f) => n + f.text.length, 0)} chars ===`)

  for (const lang of ['hinglish', 'hi'] as const) {
    const t0 = Date.now()
    const view = await tr.ensureWay(way, lang)
    const ms = Date.now() - t0
    const st = tr.lastTranslateStats()
    console.log(`\n[${lang}] ${view ? 'ready' : 'FAILED'} in ${(ms / 1000).toFixed(1)}s (${st?.translated ?? 0} fields translated now in ${st?.calls ?? 0} calls; rest from cache)`)
    check(!!view, 'translation produced')
    if (!view) continue
    const src = leaves(way), out = leaves(view.way)
    // 1. every field present & translated
    const missing = fields.filter((f) => { const t = out.get(f.path); return typeof t !== 'string' || !t.trim() })
    const same = fields.filter((f) => out.get(f.path) === f.text && f.text.length > 25)
    check(missing.length === 0, `all ${fields.length} fields present${missing.length ? ` (missing: ${missing.slice(0, 5).map((f) => f.path).join(', ')})` : ''}`)
    check(same.length <= Math.ceil(fields.length * 0.02), `fields actually translated (${same.length} long ones left identical${same.length ? `: ${same.slice(0, 3).map((f) => f.path).join(', ')}` : ''})`)
    // 2. ids / answers / mechanics untouched
    const changed = [...src.keys()].filter((k) => !fieldSet.has(k) && JSON.stringify(src.get(k)) !== JSON.stringify(out.get(k)))
    check(changed.length === 0 && src.size === out.size, `ids, answers, names, numbers untouched (${src.size - fieldSet.size} non-text leaves)${changed.length ? ` CHANGED: ${changed.slice(0, 6).join(', ')}` : ''}`)
    const answers = way.days.flatMap((d) => d.activities.flatMap((a) => (a.kind === 'riddle' ? [a.data.answer, ...a.data.accept] : a.kind === 'cipher' ? [a.data.plaintext] : [])))
    const pubJson = JSON.stringify(view.pub)
    check(JSON.stringify(stripWay(way)).length > 0 && !way.days.some((d) => d.activities.some((a) => a.kind === 'riddle' && pubJson.includes(`"answer":"${a.data.answer}"`))), `public copy still stripped (${answers.length} answers hidden)`)
    check(way.npcs.every((n, i) => view.way.npcs[i]!.name === n.name), 'NPC names kept')
    // 3. script
    const texts = fields.map((f) => String(out.get(f.path) ?? ''))
    if (lang === 'hinglish') {
      const bad = fields.filter((f) => DEVANAGARI.test(String(out.get(f.path) ?? '')))
      check(bad.length === 0, `no Devanagari in Hinglish${bad.length ? ` (${bad.map((f) => f.path).slice(0, 4).join(', ')})` : ''}`)
      const hindiWords = (texts.join(' ').toLowerCase().match(/\b(hai|hain|ka|ki|ke|ko|mein|se|aur|nahi|kya|karo|chalo|yeh|woh|tum)\b/g) ?? []).length
      check(hindiWords > fields.length, `reads as Hindi in Roman letters (${hindiWords} common Hindi words)`)
    } else {
      const share = devanagariShare(texts.join(' '))
      check(share > 0.6, `Hindi is Devanagari (${Math.round(share * 100)}% of letters)`)
      const hindiWords = (texts.join(' ').match(/(है|हैं|का|की|के|को|में|से|और|नहीं|तुम)/g) ?? []).length
      check(hindiWords > fields.length, `proper Hindi grammar words present (${hindiWords})`)
    }
    // 4. samples
    const d1 = view.way.days[0]!
    const riddle = view.way.days.flatMap((d) => d.activities).find((a) => a.kind === 'riddle')
    console.log(`  — title: ${view.way.title}`)
    console.log(`  — hook: ${clip(view.way.hook)}`)
    console.log(`  — day 1 "${d1.title}" @ ${d1.locationName}: ${clip(d1.event)}`)
    console.log(`  — station "${d1.activities[0]!.title}": ${clip(d1.activities[0]!.instructions, 120)}`)
    if (riddle && riddle.kind === 'riddle') console.log(`  — riddle: ${clip(riddle.data.riddle, 140)}  [answer kept: ${riddle.data.answer}]`)
    console.log(`  — ${view.way.npcs[0]!.name}, ${view.way.npcs[0]!.title}: ${clip(view.way.npcs[0]!.speechStyle, 100)}`)
    console.log(`  — vote: ${clip(d1.vote.question, 100)} → ${d1.vote.options.map((o) => o.label).join(' / ')}`)
  }

  // accepted answer equivalents (server-only)
  const t1 = Date.now()
  await tr.ensureAnswers(way)
  const ans = way.days.flatMap((d) => d.activities).filter((a) => a.kind === 'riddle' || a.kind === 'cipher')
  console.log(`\n[answers] equivalents for ${ans.length} riddle/cipher answers in ${((Date.now() - t1) / 1000).toFixed(1)}s`)
  for (const a of ans.slice(0, 3)) console.log(`  — ${a.kind === 'riddle' ? a.data.answer : a.kind === 'cipher' ? a.data.plaintext : ''} → ${tr.answerAlts(way, a.id).join(', ')}`)
  check(ans.every((a) => tr.answerAlts(way, a.id).length > 0), 'every riddle/cipher has equivalents')

  check(createHash('sha1').update(readFileSync(file)).digest('hex') === srcHash, `source way-${id} file untouched`)
}

// one Hinglish NPC chat
{
  const way = getWay(wayIds[0]!)!
  const view = tr.wayView(way, 'hinglish', false)
  const npc = way.npcs[0]!
  const t0 = Date.now()
  const r = npcChat({ way: view?.way ?? way, day: 1, clues: [], members: ['Asha', 'Ben'], log: [], lang: 'hinglish' }, npc, 'Asha', 'Hi! Aaj kya ho raha hai village mein? Koi hint?', [])
  const text = await r.text
  console.log(`\n[npc] ${npc.name} (hinglish, ${((Date.now() - t0) / 1000).toFixed(1)}s): ${text}`)
  check(!DEVANAGARI.test(text) && text.length > 10, 'Hinglish NPC reply, no Devanagari')
}

rmSync(tmp, { recursive: true, force: true })
console.log(failures ? `\n✘ ${failures} check(s) failed` : '\n✔ all checks passed')
process.exit(failures ? 1 : 0)
