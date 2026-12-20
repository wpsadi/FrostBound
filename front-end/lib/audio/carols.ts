// Public-domain carol melodies for the procedural music fallback.
// Notes are [midi | null(rest), beats].

export type Note = [number | null, number]
export interface Song {
  name: string
  meter: number // beats per bar
  notes: Note[]
  /** chord pitch-class sets; bass picks the first chord containing the bar's first melody note */
  chords: number[][]
  /** optional explicit bass roots (midi) per bar, cycled */
  bass?: number[]
}

const NAMES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
/** 'C#5' / 'Bb4' -> midi */
function m(s: string): number {
  const match = /^([A-G])([#b]?)(-?\d)$/.exec(s)
  if (!match) return 60
  const acc = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0
  return 12 * (Number(match[3]) + 1) + NAMES[match[1]] + acc
}
/** "E4:1 E4:1 E4:2 -:1" -> Note[] */
function seq(src: string): Note[] {
  return src
    .trim()
    .split(/\s+/)
    .map((tok) => {
      const [n, b] = tok.split(':')
      return [n === '-' ? null : m(n), Number(b ?? 1)] as Note
    })
}

const C_MAJ = [
  [0, 4, 7],
  [5, 9, 0],
  [7, 11, 2],
  [9, 0, 4],
]

export const JINGLE_BELLS: Song = {
  name: 'Jingle Bells',
  meter: 4,
  chords: C_MAJ,
  notes: seq(`
    E5:1 E5:1 E5:2  E5:1 E5:1 E5:2  E5:1 G5:1 C5:1.5 D5:0.5  E5:4
    F5:1 F5:1 F5:1.5 F5:0.5  F5:1 E5:1 E5:1 E5:0.5 E5:0.5  E5:1 D5:1 D5:1 E5:1  D5:2 G5:2
    E5:1 E5:1 E5:2  E5:1 E5:1 E5:2  E5:1 G5:1 C5:1.5 D5:0.5  E5:4
    F5:1 F5:1 F5:1.5 F5:0.5  F5:1 E5:1 E5:1 E5:0.5 E5:0.5  G5:1 G5:1 F5:1 D5:1  C5:4
  `),
}

export const DECK_THE_HALLS: Song = {
  name: 'Deck the Halls',
  meter: 4,
  chords: C_MAJ,
  notes: seq(`
    G5:1.5 F5:0.5 E5:1 D5:1  C5:1 D5:1 E5:1 C5:1  D5:0.5 E5:0.5 F5:0.5 D5:0.5 E5:1.5 D5:0.5  C5:1 B4:1 C5:2
    G5:1.5 F5:0.5 E5:1 D5:1  C5:1 D5:1 E5:1 C5:1  D5:0.5 E5:0.5 F5:0.5 D5:0.5 E5:1.5 D5:0.5  C5:1 B4:1 C5:2
    D5:1.5 E5:0.5 F5:1 D5:1  E5:1.5 F5:0.5 G5:1 D5:1  E5:0.5 F#5:0.5 G5:1 A5:0.5 B5:0.5 C6:1  B5:1 A5:1 G5:2
    G5:1.5 F5:0.5 E5:1 D5:1  C5:1 D5:1 E5:1 C5:1  A5:0.5 A5:0.5 A5:0.5 A5:0.5 G5:1.5 F5:0.5  E5:1 D5:1 C5:2
  `),
}

export const WE_WISH: Song = {
  name: 'We Wish You a Merry Christmas',
  meter: 3,
  chords: C_MAJ,
  notes: seq(`
    G4:1 C5:1 C5:0.5 D5:0.5 C5:0.5 B4:0.5  A4:1 A4:1 A4:1  D5:1 D5:0.5 E5:0.5 D5:0.5 C5:0.5
    B4:1 G4:1 G4:1  E5:1 E5:0.5 F5:0.5 E5:0.5 D5:0.5  C5:1 A4:1 G4:0.5 G4:0.5  A4:1 D5:1 B4:1  C5:2
  `),
}

export const O_CHRISTMAS_TREE: Song = {
  name: 'O Christmas Tree',
  meter: 3,
  chords: C_MAJ,
  notes: seq(`
    G4:1 C5:0.75 C5:0.25 C5:1.5 D5:0.5  E5:0.75 E5:0.25 E5:2
    E5:0.5 D5:0.5 E5:0.5 F5:1.5 B4:1  D5:1 C5:2
    G5:0.5 G5:0.5 E5:0.5 A5:1.5 G5:0.5  G5:0.5 F5:0.5 F5:1.5 F5:0.5
    F5:0.5 D5:0.5 G5:1.5 F5:0.5  F5:0.5 E5:0.5 E5:2
    G4:1 C5:0.75 C5:0.25 C5:1.5 D5:0.5  E5:0.75 E5:0.25 E5:2
    E5:0.5 D5:0.5 E5:0.5 F5:1.5 B4:1  D5:1 C5:3
  `),
}

const E_MIN = [
  [4, 7, 11],
  [9, 0, 4],
  [11, 3, 6],
  [2, 6, 9],
  [7, 11, 2],
]

export const GOD_REST_YE: Song = {
  name: 'God Rest Ye Merry Gentlemen',
  meter: 4,
  chords: E_MIN,
  notes: seq(`
    E4:1 E4:1 B4:1 B4:1  A4:1 G4:1 F#4:1 E4:1  D4:1 E4:1 F#4:1 G4:1  A4:1 B4:3
    E4:1 E4:1 B4:1 B4:1  A4:1 G4:1 F#4:1 E4:1  D4:1 E4:1 F#4:1 G4:1  A4:1 B4:3
    B4:1 C5:1 A4:1 B4:1  C5:1 D5:1 E5:1 B4:1  A4:1 G4:1 E4:1 F#4:1  G4:1 A4:2 G4:0.5 A4:0.5
    B4:2 C5:1 B4:1  B4:1 A4:1 G4:1 F#4:1  E4:2 G4:0.5 F#4:0.5 E4:1  A4:2 G4:1 A4:1
    B4:1 C5:1 D5:1 E5:1  B4:1 A4:1 G4:1 F#4:1  E4:4
  `),
}

/** Carol of the Bells (Shchedryk) ostinato, G minor, 3/4. */
export const CAROL_OF_BELLS: Song = {
  name: 'Carol of the Bells',
  meter: 3,
  chords: [
    [7, 10, 2],
    [5, 9, 0],
    [3, 7, 10],
    [2, 6, 9],
  ],
  bass: [m('G2'), m('F2'), m('Eb2'), m('D2')],
  notes: seq(`
    Bb4:1 A4:0.5 Bb4:0.5 G4:1  Bb4:1 A4:0.5 Bb4:0.5 G4:1  Bb4:1 A4:0.5 Bb4:0.5 G4:1  Bb4:1 A4:0.5 Bb4:0.5 G4:1
    Bb4:1 A4:0.5 Bb4:0.5 G4:1  Bb4:1 A4:0.5 Bb4:0.5 G4:1  Bb4:1 A4:0.5 Bb4:0.5 G4:1  Bb4:1 A4:0.5 Bb4:0.5 G4:1
    D5:1 C5:0.5 D5:0.5 Bb4:1  D5:1 C5:0.5 D5:0.5 Bb4:1  D5:1 C5:0.5 D5:0.5 Bb4:1  D5:1 C5:0.5 D5:0.5 Bb4:1
    G5:1 G5:0.5 G5:0.5 F5:0.5 Eb5:0.5  D5:1 D5:0.5 D5:0.5 C5:0.5 Bb4:0.5  C5:1 C5:0.5 C5:0.5 D5:0.5 C5:0.5  G4:1 A4:1 G4:1
  `),
}
