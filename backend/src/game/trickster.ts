/**
 * A fair Trickster: forged clues carry learnable "tells", so attentive friends can deduce who it is by Day 4–5.
 *
 * Every forged note in a room shares the SAME three slips (fixed when the Trickster is chosen):
 *  1. a sign-off    – an odd, identical flourish on every forgery ("…toodle-pip!") → tells forgeries apart
 *  2. a colour      – a scrap of wool in the Trickster's REAL hat/scarf accent colour → narrows the suspects
 *  3. a doodle      – from Day 3 on, the Trickster's role emoji in the margin → names the role card
 * The unmask then lists the tells, so the friends who missed them learn how it could have been done.
 */
import type { Way } from './schema'
import { hashStr, mulberry32 } from './rng'

export type Tells = { sign: string; colour: string; doodle: string; roleName: string }

const SIGNOFFS = ['…toodle-pip!', '— yours in tinsel', '(smells faintly of peppermint)', '— P.S. no peeking!', '~ ho ho, hum ~', '— signed with a wobbly star ☆']
/** the colour words players would use for the avatar accents (backend/src/auth.ts ACCENT + common picks) */
const NAMED: [string, [number, number, number]][] = [
  ['snow-white', [250, 250, 245]], ['golden', [255, 209, 102]], ['mint-green', [6, 214, 160]], ['rose-pink', [239, 71, 111]],
  ['sea-blue', [17, 138, 178]], ['peach', [255, 180, 162]], ['cherry-red', [216, 50, 60]], ['plum-purple', [142, 68, 173]],
  ['pine-green', [39, 120, 70]], ['coal-black', [40, 40, 48]], ['tangerine', [240, 140, 40]], ['sky-blue', [120, 190, 240]],
]

export function colourName(hex: string | undefined): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? '').trim())
  if (!m) return 'cherry-red'
  const n = parseInt(m[1]!, 16)
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  let best = NAMED[0]!, bd = Infinity
  for (const e of NAMED) {
    const d = (e[1][0] - c[0]!) ** 2 * 0.3 + (e[1][1] - c[1]!) ** 2 * 0.59 + (e[1][2] - c[2]!) ** 2 * 0.11
    if (d < bd) { bd = d; best = e }
  }
  return best[0]
}

export function makeTells(roomCode: string, accentHex: string | undefined, role: { emoji: string; name: string } | null): Tells {
  return {
    sign: SIGNOFFS[hashStr(roomCode + ':sign') % SIGNOFFS.length]!,
    colour: colourName(accentHex),
    doodle: role?.emoji || '✶',
    roleName: role?.name ?? 'a mystery role',
  }
}

const PLACES: Record<string, string> = { cottage: 'cottage', market: 'market', forest: 'forest', lake: 'lake', tower: 'tower', hall: 'hall' }

/** One forged clue for `day`: a red herring that carries the room's tells (doodle from day 3). */
export function forgedClue(way: Way, roomCode: string, day: number, t: Tells): string {
  const rnd = mulberry32(hashStr(`${roomCode}:${day}:forge`))
  const zones = Object.keys(PLACES).filter((z) => z !== way.days[day - 1]?.zone)
  const place = PLACES[zones[Math.floor(rnd() * zones.length)]!]!
  const suspects = way.npcs.filter((n) => n.isSuspect)
  const npc = (suspects.length ? suspects : way.npcs)[Math.floor(rnd() * Math.max(1, (suspects.length ? suspects : way.npcs).length))]
  const bodies = [
    `Glittery tracks lead toward the ${place}, and a tuft of ${t.colour} wool is caught on a nail.`,
    `A hurried note: "Look closer at ${npc?.name ?? 'the quiet one'}." It's tied with a ${t.colour} thread.`,
    `Someone swears they saw a figure in a ${t.colour} scarf slipping off toward the ${place}.`,
    `A torn scrap reads "…not who you think…", its edge smudged with ${t.colour} crayon.`,
  ]
  const body = bodies[(day - 1 + (hashStr(roomCode) % bodies.length)) % bodies.length]!
  const doodle = day >= 3 ? ` A tiny ${t.doodle} is doodled in the margin.` : ''
  return `${body}${doodle} ${t.sign}`
}

/** The tells, as the unmask lists them. */
export function tellLines(t: Tells): string[] {
  return [`Every forged note signed off "${t.sign}"`, `Each one carried a scrap of ${t.colour}, their hat-and-scarf colour`, `From Day 3, a tiny ${t.doodle} in the margin: ${t.roleName}`]
}

const CAUGHT = [
  'Fine, fine. In my defence, it was VERY funny.',
  'I regret nothing. Especially the glitter.',
  'You got me! Who wants cocoa? My treat. As an apology. Sort of.',
  'Was it the doodles? It was the doodles, wasn\'t it.',
]
const ESCAPED = [
  'takes a deep, smug bow. The glitter was them. The glitter was always them.',
  'curtsies to the crowd: "Thank you, thank you. I\'ll be here all Christmas."',
  'grins and pulls a spare mask from a pocket. "For next year."',
]

/** A kind, cheeky reveal line. Nobody is humiliated: it is a game role, and they played it well. */
export function unmaskLine(way: Way, roomCode: string, u: string, caught: boolean): string {
  const k = hashStr(`${roomCode}:unmask`)
  return caught
    ? `The mask pops off: it's ${u}, ${way.trickster.name} all along! "${CAUGHT[k % CAUGHT.length]}"`
    : `Nobody guessed it: ${u} was ${way.trickster.name} all along, and ${ESCAPED[k % ESCAPED.length]}`
}
