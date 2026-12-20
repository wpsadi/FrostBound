/**
 * Validates backend/data/ways/way-001..100.json against the zod `Way` schema + semantic rules,
 * checks index.json, and prints an activity-kind frequency table.
 * Run: cd backend && bun ../tools/validate-ways.ts
 */
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { checkWay } from '../backend/src/game/waygen.ts'
import { ACTIVITY_KINDS, ZONES } from '../backend/src/game/schema.ts'

const DIR = join(import.meta.dir, '..', 'backend', 'data', 'ways')
const pad = (n: number) => String(n).padStart(3, '0')

let ok = 0
const bad: string[] = []
const kindCount: Record<string, number> = Object.fromEntries(ACTIVITY_KINDS.map((k) => [k, 0]))
const kindWays: Record<string, number> = Object.fromEntries(ACTIVITY_KINDS.map((k) => [k, 0]))
const zoneCount: Record<string, number> = Object.fromEntries(ZONES.map((z) => [z, 0]))
const titles = new Map<string, number>()

for (let n = 1; n <= 100; n++) {
  const f = join(DIR, `way-${pad(n)}.json`)
  if (!existsSync(f)) { bad.push(`way-${pad(n)}: MISSING`); continue }
  let w: any
  try { w = JSON.parse(readFileSync(f, 'utf8')) } catch (e) { bad.push(`way-${pad(n)}: invalid JSON`); continue }
  const iss = checkWay(w, { id: n, theme: n <= 50 ? 'light' : 'dark' })
  if (iss.length) { bad.push(`way-${pad(n)}: ` + iss.map((i) => `${i.where}: ${i.msg}`).join(' | ')); continue }
  ok++
  if (titles.has(w.title)) bad.push(`way-${pad(n)}: duplicate title with way ${titles.get(w.title)}`)
  titles.set(w.title, n)
  const seen = new Set<string>()
  for (const d of w.days) {
    zoneCount[d.zone]++
    for (const a of d.activities) { kindCount[a.kind]++; seen.add(a.kind) }
  }
  for (const k of seen) kindWays[k]++
}

// index.json
const idxFile = join(DIR, 'index.json')
if (!existsSync(idxFile)) bad.push('index.json: MISSING')
else {
  const idx = JSON.parse(readFileSync(idxFile, 'utf8'))
  if (!Array.isArray(idx) || idx.length !== 100) bad.push(`index.json: expected 100 entries, got ${idx?.length}`)
  else idx.forEach((e: any, i: number) => {
    for (const k of ['id', 'title', 'theme', 'tagline', 'setting', 'palette']) if (e[k] === undefined) bad.push(`index.json[${i}] missing ${k}`)
    if (e.id !== i + 1) bad.push(`index.json[${i}] id ${e.id}`)
    else {
      const f = join(DIR, `way-${pad(i + 1)}.json`)
      if (existsSync(f) && JSON.parse(readFileSync(f, 'utf8')).title !== e.title) bad.push(`index.json[${i}] title mismatch`)
    }
  })
}

console.log('\nActivity kind frequency (total activities / ways using it):')
for (const k of [...ACTIVITY_KINDS].sort((a, b) => kindCount[b] - kindCount[a]))
  console.log(`  ${k.padEnd(9)} ${String(kindCount[k]).padStart(4)}  ${String(kindWays[k]).padStart(3)} ways  ${'#'.repeat(Math.round(kindCount[k] / 4))}`)
console.log('\nZone usage (days):', Object.entries(zoneCount).map(([z, c]) => `${z}=${c}`).join(' '))
console.log(`\nValid: ${ok}/100`)
if (bad.length) {
  console.log(`\nFAILURES (${bad.length}):`)
  for (const b of bad) console.log('  ' + b)
  process.exit(1)
}
console.log('All ways valid.')
