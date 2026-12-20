/**
 * Sets npc.look.species on every animal NPC of backend/data/ways/way-XXX.json (portrait + 2D sprite art).
 * Also promotes human/elf NPCs whose TITLE is plainly an animal ("the bakery cat") to kind 'animal'.
 * Run: cd backend && bun scripts/set-species.ts   (then: bun ../tools/validate-ways.ts)
 */
import { readdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { classifySpecies, speciesIn, isSpecies, type Species } from '../src/game/species'

const DIR = join(import.meta.dir, '..', 'data', 'ways')

/** Hand-mapped stragglers the word classifier can't decide: "<wayId>:<npcId>" → species. */
const OVERRIDES: Record<string, Species> = {
  // way 21 "The Penguin Delivery Detour": the courier team are penguins; Nori's text never says so.
  '21:nori': 'penguin',
  '21:pip': 'penguin',
}

const rows: string[][] = []
const unclassified: string[] = []
const promoted: string[] = []
const counts: Record<string, number> = {}
let changedFiles = 0

const files = readdirSync(DIR).filter((f) => /^way-\d{3}\.json$/.test(f)).sort()
for (const f of files) {
  const path = join(DIR, f)
  const src = readFileSync(path, 'utf8')
  const way = JSON.parse(src)
  for (const npc of way.npcs ?? []) {
    const look = npc.look
    if (!look) continue
    // A non-animal whose title ends in an animal noun ("the bakery cat") is really an animal.
    if (look.kind === 'human' || look.kind === 'elf') {
      const tail = String(npc.title ?? '').trim().split(/[\s,]+/).pop()
      if (tail && speciesIn(tail) && !/wind-?up|clockwork|toy|statue|carved|automaton/i.test(npc.title)) {
        promoted.push(`way ${way.id} ${npc.id} "${npc.name}" — ${npc.title} (was ${look.kind})`)
        look.kind = 'animal'
      }
    }
    if (look.kind !== 'animal') {
      if ('species' in look) delete look.species
      continue
    }
    const sp = OVERRIDES[`${way.id}:${npc.id}`] ?? classifySpecies(npc)
    const how = OVERRIDES[`${way.id}:${npc.id}`] ? 'override' : speciesIn(npc.title) ? 'title' : sp ? 'text' : '—'
    if (isSpecies(sp)) { look.species = sp; counts[sp] = (counts[sp] ?? 0) + 1 }
    else { delete look.species; unclassified.push(`way ${way.id} ${npc.id} "${npc.name}" — ${npc.title}`) }
    rows.push([String(way.id).padStart(3), npc.name, npc.title, sp ?? '???', how])
  }
  const out = JSON.stringify(way, null, 2) + (src.endsWith('\n') ? '\n' : '')
  if (out !== src) {
    const tmp = `${path}.tmp-${process.pid}`
    writeFileSync(tmp, out)
    renameSync(tmp, path)
    changedFiles++
  }
}

const w = [3, 18, 52, 8, 8]
const line = (r: string[]) => r.map((c, i) => c.slice(0, w[i]).padEnd(w[i])).join(' | ')
console.log(line(['way', 'name', 'title', 'species', 'via']))
console.log(w.map((n) => '-'.repeat(n)).join('-+-'))
for (const r of rows) console.log(line(r))
console.log(`\n${rows.length} animal NPCs; per species:`, Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}=${v}`).join(' '))
console.log(`promoted to animal: ${promoted.length}`); for (const p of promoted) console.log('  ' + p)
console.log(`unclassified (generic critter): ${unclassified.length}`); for (const u of unclassified) console.log('  ' + u)
console.log(`files written: ${changedFiles}/${files.length}`)
