/**
 * MUSEUM STATIONS — a code-level skin applied when a stock tale is loaded (src/ways.ts), so the shipped way JSON
 * (served from S3/CloudFront) never has to change.
 *
 * A day is "museum-themed" when its place or title names a museum / gallery / statue / sculpture / plinth / exhibit /
 * wax figure (the matching is deliberately narrow), or when the tale itself is set in a museum and the day happens in
 * the `hall` zone. On each such day exactly ONE hands-on station (never a text / AI station, never more than one
 * per day) is re-skinned as a `spell` station: the dormant marble statue the group wakes by casting runes.
 *
 * What changes: kind -> 'spell', data, and the four texts (title/instructions/winText/scale2/scale6 + `why` only when it
 * is missing). What never changes: the station id, story, meterReward and its slot in the day — so progress rules,
 * clue counts and rewards stay exactly as the tale's author planned. The same input always gives the same output
 * (statue and spell length are hashed from the station id), and applying it twice is a no-op.
 * The solve itself is verified server-side like every hands-on kind (play/verify.ts, docs/SOLVE-INTEGRITY.md).
 */
import type { Way, Activity } from '../schema'
import { STATUES } from '../schema'
import { hashStr } from '../rng'

const MUSEUM_RE = /museum|gallery|\bwax\b|statue|sculpt|plinth|exhibit|curio/i
/** hands-on kinds that may give up their slot, in order of preference (the quieter ones first) */
const SWAPPABLE = ['hidden', 'match', 'sequence', 'route', 'dig', 'catch', 'maze', 'rhythm'] as const

const NAMES: Record<(typeof STATUES)[number], string> = { lion: 'the Marble Lion', owl: 'the Marble Owl', queen: 'the Snow Queen statue', deer: 'the Marble Deer' }

export function isMuseumDay(way: Way, dayIdx: number): boolean {
  const d = way.days[dayIdx]!
  if (MUSEUM_RE.test(`${d.locationName} ${d.title}`)) return true
  return d.zone === 'hall' && MUSEUM_RE.test(`${way.setting.name} ${way.title}`)
}

function asSpell(a: Activity): Activity {
  const h = hashStr(`spell:${a.id}`)
  const statue = STATUES[h % STATUES.length]!
  const length = 3 + ((h >>> 5) % 3) // 3..5 runes
  const name = NAMES[statue]
  return {
    ...a,
    kind: 'spell',
    data: { statue, statueName: name, length },
    title: `Wake ${name}`,
    instructions: `${name} stands dormant on its plinth, cracked and grey. Read the ${length} glowing runes on its base, then draw each rune in the air in that order (or tap them, or press the number keys). A true rune glows; a clumsy one fizzles. Three fizzles and the spell collapses, so light a fresh incantation and try again. Friends can cast the runes together.`,
    winText: `Cast all ${length} runes in order and ${name} awakens.`,
    scale2: 'With two, take turns: any friend may cast the next rune.',
    scale6: 'With many hands, split the runes between friends: any of you may cast the next one.',
  } as Activity
}

/** Re-skin museum stations of a freshly loaded stock tale (idempotent; mutates and returns `way`). */
export function applyMuseumSpells(way: Way): Way {
  way.days.forEach((d, di) => {
    if (d.activities.some((a) => a.kind === 'spell') || !isMuseumDay(way, di)) return
    for (const kind of SWAPPABLE) {
      const i = d.activities.findIndex((a) => a.kind === kind)
      if (i >= 0) { d.activities[i] = asSpell(d.activities[i]!); return }
    }
  })
  return way
}
