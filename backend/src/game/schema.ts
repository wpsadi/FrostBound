/**
 * SHARED CONTRACT — source of truth for storyline ("Way") content.
 * Mirrored as plain TS types in frontend/lib/game/types.ts. Keep in sync.
 */
import { z } from 'zod'

/** Small collectible / prop meshes provided by the front-end asset library (ItemModel). */
export const ASSET_KEYS = [
  'present', 'candycane', 'bell', 'ornament', 'mitten', 'stocking', 'star', 'lantern', 'cookie', 'mug',
  'key', 'book', 'scarf', 'pinecone', 'snowglobe', 'candle', 'teddy', 'train', 'nutcracker', 'gingerbread',
  'wreath', 'hat', 'letter', 'note', 'clock', 'ribbon', 'compass', 'map', 'feather', 'crystal',
  'gear', 'mask', 'acorn', 'berry', 'boot', 'snowflake', 'toy-soldier', 'drum', 'horn', 'carrot',
  'ember', 'rune', 'shard', 'potion', 'scroll', 'pawprint', 'mirror', 'locket', 'button', 'tag',
] as const
export const AssetKey = z.enum(ASSET_KEYS)
export type AssetKey = z.infer<typeof AssetKey>

/** World zones built by the front-end; each day happens in one. */
export const ZONES = ['cottage', 'market', 'forest', 'lake', 'tower', 'hall'] as const
export const Zone = z.enum(ZONES)
export type Zone = z.infer<typeof Zone>

export const AMBIENCES = ['morning', 'afternoon', 'dusk', 'night', 'blizzard', 'aurora', 'fog'] as const
export const Ambience = z.enum(AMBIENCES)

export const ABILITY_KINDS = ['reveal', 'chatter', 'restore', 'snapshot', 'double', 'scout'] as const
/**
 * reveal   – once/day: free hint on any activity
 * chatter  – +3 extra NPC questions per day (rooms.ts NPC_CHATTER_EXTRA)
 * restore  – once/day: +10 meter (cocoa break)
 * snapshot – can pin a private note/photo of any clue to the shared board
 * double   – double meter reward on sequence/rhythm/catch activities
 * scout    – +20% time on timed activities, sees one extra hidden item highlight
 */
export const AbilityKind = z.enum(ABILITY_KINDS)

export const ACTIVITY_KINDS = [
  'cipher', 'riddle', 'sequence', 'rhythm', 'hidden', 'match', 'sort', 'catch',
  'dig', 'route', 'quiz', 'fib', 'sketch', 'pitch', 'count', 'mix', 'maze', 'spell',
] as const
export const ActivityKind = z.enum(ACTIVITY_KINDS)
export type ActivityKind = z.infer<typeof ActivityKind>

/** How the result is validated. */
export const VALIDATION: Record<ActivityKind, 'server' | 'ai' | 'client'> = {
  cipher: 'server', riddle: 'server', quiz: 'server', fib: 'server', count: 'server', sort: 'server', mix: 'server',
  sketch: 'ai', pitch: 'ai',
  sequence: 'client', rhythm: 'client', hidden: 'client', match: 'client', catch: 'client', dig: 'client', route: 'client', maze: 'client', spell: 'client',
}

// ---------- per-kind data ----------
export const CipherData = z.object({
  cipherType: z.enum(['caesar', 'reverse', 'atbash', 'symbols', 'anagram']),
  /** The secret answer, 2-6 words, letters and spaces only. Ciphertext is computed by the server. */
  plaintext: z.string(),
  hint: z.string(),
})
export const RiddleData = z.object({ riddle: z.string(), answer: z.string(), accept: z.array(z.string()), hint: z.string() })
export const SequenceData = z.object({
  instrument: z.enum(['bells', 'chimes', 'ornaments', 'candles', 'drums']),
  rounds: z.number().int().min(3).max(7),
  startLength: z.number().int().min(2).max(5),
})
export const RhythmData = z.object({ song: z.string(), beats: z.number().int().min(8).max(16), required: z.number().int(), bpm: z.number().int().min(70).max(140) })
export const HiddenData = z.object({
  room: z.string(),
  items: z.array(z.object({ name: z.string(), asset: AssetKey })).min(5).max(14),
  required: z.number().int(),
})
export const MatchData = z.object({ theme: z.string(), pairs: z.array(z.object({ a: z.string(), b: z.string() })).min(4).max(8) })
export const SortData = z.object({ prompt: z.string(), items: z.array(z.string()).min(4).max(7) /* correct order */ })
export const CatchData = z.object({ catchItem: AssetKey, avoidItem: AssetKey, target: z.number().int().min(8).max(30), seconds: z.number().int().min(30).max(90) })
export const DigData = z.object({ gridSize: z.number().int().min(5).max(8), treasure: AssetKey, treasureName: z.string(), hazards: z.number().int().min(3).max(14) })
export const RouteData = z.object({ gridSize: z.number().int().min(4).max(6), from: z.string(), to: z.string() })
export const QuizData = z.object({
  questions: z.array(z.object({ q: z.string(), options: z.array(z.string()).length(4), answer: z.number().int().min(0).max(3), explain: z.string() })).min(3).max(6),
  passRatio: z.number().min(0.4).max(1),
})
export const FibData = z.object({
  suspects: z.array(z.object({ name: z.string(), statement: z.string(), isLie: z.boolean() })).min(3).max(5),
  reveal: z.string(),
})
export const SketchData = z.object({ subject: z.string(), features: z.array(z.string()).min(3).max(6) })
export const PitchData = z.object({ prompt: z.string(), criteria: z.string(), minWords: z.number().int().min(5).max(60) })
export const CountData = z.object({ asset: AssetKey, decoy: AssetKey, question: z.string(), answer: z.number().int().min(5).max(30) })
export const MixData = z.object({
  prompt: z.string(),
  clue: z.string(),
  ingredients: z.array(z.object({ name: z.string(), asset: AssetKey, correct: z.boolean() })).min(5).max(9),
})
/** Museum stations (see game/play/museum.ts): wake a dormant marble statue by casting its runes. The incantation itself is seeded server-side (play/runes.ts). */
export const STATUES = ['lion', 'owl', 'queen', 'deer'] as const
export const SpellData = z.object({ statue: z.enum(STATUES), statueName: z.string(), length: z.number().int().min(3).max(5) })
export const MazeData = z.object({ size: z.number().int().min(7).max(15), goalName: z.string(), goalAsset: AssetKey })

export const ACTIVITY_DATA = {
  cipher: CipherData, riddle: RiddleData, sequence: SequenceData, rhythm: RhythmData, hidden: HiddenData,
  match: MatchData, sort: SortData, catch: CatchData, dig: DigData, route: RouteData, quiz: QuizData,
  fib: FibData, sketch: SketchData, pitch: PitchData, count: CountData, mix: MixData, maze: MazeData, spell: SpellData,
} as const

export const ActivityBase = z.object({
  id: z.string(), // e.g. "d1a1"
  title: z.string(),
  kind: ActivityKind,
  story: z.string(), // 1-2 sentence in-world framing
  instructions: z.string(), // how to play
  winText: z.string(), // win condition in words
  scale2: z.string(), // 2-player change
  scale6: z.string(), // 6-player change
  meterReward: z.number().int().min(5).max(20),
  /** Story framing shown on the station: why this matters to the tale (1 sentence). */
  why: z.string().optional(),
  data: z.unknown(),
})

export const Activity = z.discriminatedUnion('kind', [
  ActivityBase.extend({ kind: z.literal('cipher'), data: CipherData }),
  ActivityBase.extend({ kind: z.literal('riddle'), data: RiddleData }),
  ActivityBase.extend({ kind: z.literal('sequence'), data: SequenceData }),
  ActivityBase.extend({ kind: z.literal('rhythm'), data: RhythmData }),
  ActivityBase.extend({ kind: z.literal('hidden'), data: HiddenData }),
  ActivityBase.extend({ kind: z.literal('match'), data: MatchData }),
  ActivityBase.extend({ kind: z.literal('sort'), data: SortData }),
  ActivityBase.extend({ kind: z.literal('catch'), data: CatchData }),
  ActivityBase.extend({ kind: z.literal('dig'), data: DigData }),
  ActivityBase.extend({ kind: z.literal('route'), data: RouteData }),
  ActivityBase.extend({ kind: z.literal('quiz'), data: QuizData }),
  ActivityBase.extend({ kind: z.literal('fib'), data: FibData }),
  ActivityBase.extend({ kind: z.literal('sketch'), data: SketchData }),
  ActivityBase.extend({ kind: z.literal('pitch'), data: PitchData }),
  ActivityBase.extend({ kind: z.literal('count'), data: CountData }),
  ActivityBase.extend({ kind: z.literal('mix'), data: MixData }),
  ActivityBase.extend({ kind: z.literal('maze'), data: MazeData }),
  ActivityBase.extend({ kind: z.literal('spell'), data: SpellData }),
])
export type Activity = z.infer<typeof Activity>

export const Role = z.object({
  id: z.string(),
  name: z.string(), // "The Tracker"
  ability: z.string(), // flavour text from the planner
  abilityKind: AbilityKind,
  emoji: z.string(),
  bestFor: z.string(),
  /** Who you are in THIS story, second person (1–2 sentences) — shown on the role card. */
  storyRole: z.string().optional(),
})

export const Npc = z.object({
  id: z.string(),
  name: z.string(),
  title: z.string(), // "the baker", "Mabel's beagle"
  personality: z.string(),
  speechStyle: z.string(),
  /** What they know / hide. Only revealed by the AI progressively (knowsFromDay). */
  knowledge: z.string(),
  secret: z.string(),
  knowsFromDay: z.number().int().min(1).max(5),
  zone: Zone,
  isSuspect: z.boolean(),
  /** PUBLIC intro (non-spoiler, 1–2 sentences): who they are and how they know the friends. */
  bio: z.string().optional(),
  /** PUBLIC: what they want or worry about this Christmas (non-spoiler, 1 sentence). */
  wants: z.string().optional(),
  look: z.object({
    kind: z.enum(['human', 'elf', 'animal', 'snowman', 'spirit', 'automaton']),
    primary: z.string(), // hex color
    secondary: z.string(),
    accessory: z.enum(['scarf', 'beanie', 'top-hat', 'crown', 'apron', 'glasses', 'hood', 'antlers', 'none']),
    /** animal NPCs only: which creature to draw (portrait + 2D sprite). Missing → generic critter. */
    species: z.enum(['cat', 'dog', 'fox', 'bird', 'owl', 'penguin', 'deer', 'rodent', 'rabbit', 'bear', 'seal', 'hoofed', 'marten']).optional(),
  }),
})

export const Day = z.object({
  day: z.number().int().min(1).max(5),
  title: z.string(),
  zone: Zone,
  locationName: z.string(), // in-world name of the place
  ambience: Ambience,
  event: z.string(), // cutscene narration 2-4 sentences
  /** "Previously…" recap shown before this day's event (days 2–5; 1–2 sentences, no spoilers of today). */
  recap: z.string().optional(),
  /** Today's clear goal for the group (1 sentence, imperative). */
  goal: z.string().optional(),
  activities: z.array(Activity).length(3),
  clue: z.string(), // clue / reveal after activities
  twist: z.string(), // end of day twist
  vote: z.object({
    question: z.string(),
    options: z.array(z.object({ id: z.string(), label: z.string(), outcome: z.string(), meterDelta: z.number().int().min(-10).max(10) })).min(2).max(4),
  }),
})

export const Way = z.object({
  id: z.number().int().min(1).max(999),
  title: z.string(),
  theme: z.enum(['light', 'dark']),
  tagline: z.string(),
  setting: z.object({ name: z.string(), description: z.string() }),
  hook: z.string(),
  /** Opening "story so far": who the friends are, what is at stake, what the five days are for. */
  premise: z.object({ who: z.string(), stakes: z.string(), goal: z.string() }).optional(),
  /** Minor named characters mentioned in the text who are not interactive NPCs. */
  cast: z.array(z.object({ name: z.string(), who: z.string() })).optional(),
  palette: z.object({ sky: z.string(), accent: z.string(), glow: z.string() }), // hex colors for the world mood
  meter: z.object({ name: z.string(), start: z.number().int(), winAt: z.number().int() }),
  tokenName: z.string(), // "Clue Cards"
  cluesNeeded: z.number().int().min(5).max(15),
  roles: z.array(Role).length(6),
  npcs: z.array(Npc).min(4).max(7),
  trickster: z.object({ name: z.string(), pranks: z.array(z.string()).min(3).max(6) }),
  days: z.array(Day).length(5),
  finale: z.object({ winText: z.string(), softLoseText: z.string() }),
  rewards: z.array(z.string()).min(2).max(6),
})
export type Way = z.infer<typeof Way>
export type Day = z.infer<typeof Day>
export type Npc = z.infer<typeof Npc>
export type Role = z.infer<typeof Role>

// ---------- village decorations (earned together, placed together; see rooms.ts "decor") ----------
/** Decorations the group earns by finishing stations, then hangs around the village for everyone to see. */
export const DECOR_KINDS = ['wreath', 'garland', 'lantern', 'candles', 'starlights', 'snowman'] as const
export const DecorKind = z.enum(DECOR_KINDS)
export type DecorKind = z.infer<typeof DecorKind>
/** Where each decoration goes: on a house door, along a house's eaves, or out on the open snow. */
export type DecorSpotKind = 'door' | 'eave' | 'ground'
export const DECOR_SPOT: Record<DecorKind, DecorSpotKind> = {
  wreath: 'door', garland: 'eave', starlights: 'eave', lantern: 'ground', candles: 'ground', snowman: 'ground',
}
export const DECOR_INFO: Record<DecorKind, { label: string; emoji: string; blurb: string }> = {
  wreath: { label: 'Wreath', emoji: '💐', blurb: 'Hang it on a cottage door' },
  garland: { label: 'Garland', emoji: '🎀', blurb: 'Drape it along a roof' },
  starlights: { label: 'Star lights', emoji: '✨', blurb: 'String them under the eaves' },
  lantern: { label: 'Lantern', emoji: '🏮', blurb: 'Light a corner of the snow' },
  candles: { label: 'Candles', emoji: '🕯️', blurb: 'A little cluster of warm glow' },
  snowman: { label: 'Snowman', emoji: '⛄', blurb: 'A new friend for the plaza' },
}
/** The i-th station of day d rewards DECOR_BY_DAY[d-1][i % 3]; finishing every station of a day adds a snowman. */
export const DECOR_BY_DAY: DecorKind[][] = [
  ['wreath', 'garland', 'lantern'],
  ['lantern', 'wreath', 'candles'],
  ['garland', 'starlights', 'wreath'],
  ['candles', 'lantern', 'starlights'],
  ['starlights', 'garland', 'candles'],
]
/** Spot keys: `door:<house>`, `eave:<house>`, `g:<ground spot>` (indices into the client's deterministic spot list). */
export const DECOR_SPOT_RE = /^(door|eave|g):(\d{1,3})$/
export const DECOR_MAX_PLACED = 120
/** Decorations stay inside the village disc (world units from the tree). */
export const DECOR_MIN_R = 2
export const DECOR_MAX_R = 56
