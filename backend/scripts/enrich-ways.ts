/**
 * Adds the "introductions" layer to the pre-made Ways: premise, cast, npc bio/wants, role storyRole,
 * day recap/goal and activity why (see src/game/schema.ts). Logic lives in src/game/waygen.ts (enrichWay).
 *
 * Run from backend/:  bun scripts/enrich-ways.ts [--force] [--only 1,2,3] [--concurrency 4]
 * Resumable: ways that already have every intro field are skipped unless --force.
 * Bun auto-loads backend/.env (OPENAI_API_KEY / OPENAI_BASE_URL / AI_MODEL). Never logs secrets.
 */
import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { openai } from '@ai-sdk/openai'
import { Way } from '../src/game/schema.ts'
import { enrichWay, hasIntros, checkWay, type EnrichStats } from '../src/game/waygen.ts'

const DIR = join(import.meta.dir, '..', 'data', 'ways')
const args = process.argv.slice(2)
const argVal = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined }
const FORCE = args.includes('--force')
const CONC = Number(argVal('--concurrency') ?? 4)
const ONLY = argVal('--only')?.split(',').map(Number)

if (!process.env.OPENAI_API_KEY) { console.error('OPENAI_API_KEY is not set (expected in backend/.env)'); process.exit(1) }
const model = openai(process.env.AI_MODEL ?? 'gpt-6-luna')

const pad = (n: number) => String(n).padStart(3, '0')
const file = (n: number) => join(DIR, `way-${pad(n)}.json`)

const totals = { enriched: 0, skipped: 0, failed: [] as number[], candidates: 0, cast: 0, soft: 0 }

async function one(n: number) {
  const raw = JSON.parse(readFileSync(file(n), 'utf8'))
  const way = Way.parse(raw)
  if (!FORCE && hasIntros(way)) { totals.skipped++; return }
  const t0 = Date.now()
  const stats: EnrichStats = { candidates: 0, cast: 0, attempts: 0, softIssues: [] }
  try {
    const out = await enrichWay(way, { model, log: (m) => console.log(`  · ${pad(n)} ${m.slice(0, 260)}`) }, stats)
    const iss = checkWay(out, { id: n, theme: way.theme })
    if (iss.length) throw new Error(`final check: ${iss.map((i) => `${i.where}: ${i.msg}`).join(' | ')}`)
    const tmp = file(n) + '.tmp'
    writeFileSync(tmp, JSON.stringify(Way.parse(out), null, 2) + '\n')
    renameSync(tmp, file(n))
    totals.enriched++; totals.candidates += stats.candidates; totals.cast += stats.cast
    if (stats.softIssues.length) totals.soft++
    console.log(`+ ${pad(n)} "${way.title}" cast=${stats.cast} audited=${stats.candidates} try=${stats.attempts}${stats.softIssues.length ? ` soft: ${stats.softIssues.join(' | ').slice(0, 200)}` : ''} (${((Date.now() - t0) / 1000).toFixed(0)}s)`)
  } catch (e: any) {
    totals.failed.push(n)
    console.log(`! ${pad(n)} FAILED: ${String(e?.message ?? e).slice(0, 300)}`)
  }
}

const queue = (ONLY ?? Array.from({ length: 100 }, (_, i) => i + 1)).slice()
await Promise.all(Array.from({ length: CONC }, async () => {
  while (queue.length) await one(queue.shift()!)
}))
console.log(`\nenriched ${totals.enriched}, skipped ${totals.skipped} (already done), failed ${totals.failed.length}${totals.failed.length ? ` [${totals.failed.join(',')}]` : ''}`)
console.log(`names audited ${totals.candidates}, cast entries ${totals.cast}, ways accepted with soft issues ${totals.soft}`)
if (totals.failed.length) process.exit(1)
