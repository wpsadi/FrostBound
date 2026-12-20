'use client'
import dynamic from 'next/dynamic'
import { createElement, type ComponentType } from 'react'
import { EngineSkeleton } from '@/components/ui/Loader'
import type { ActivityKind } from '@/lib/game/schema'
import type { EngineProps } from './types'

/**
 * Mini-game engines, each code-split: a station's engine (and three.js, which most of them use)
 * is only downloaded when a player actually opens that station — never with the village itself.
 */
type C = ComponentType<EngineProps>
type Family = 'puzzle' | 'action'
/** while a station's chunk downloads: a skeleton shaped like that engine's own shell, with a themed line */
const L = (load: () => Promise<C>, family: Family, cosy: string[], spooky: string[]): C =>
  dynamic(load, { ssr: false, loading: () => createElement(EngineSkeleton, { family, lines: { cosy, spooky } }) }) as C

export const LAZY_ENGINES: Record<ActivityKind, C> = {
  cipher: L(() => import('./puzzles/CipherGame').then((m) => m.CipherGame as unknown as C), 'puzzle', ["Inking the cipher wheel…", "Shuffling the secret letters…"], ["Scratching runes into the frost…", "Whispering the secret code…"]),
  riddle: L(() => import('./puzzles/RiddleGame').then((m) => m.RiddleGame as unknown as C), 'puzzle', ["Waking the riddling snowman…", "Polishing the riddle tablet…"], ["The snowman clears his throat…", "Dusting off an old riddle…"]),
  quiz: L(() => import('./puzzles/QuizGame').then((m) => m.QuizGame as unknown as C), 'puzzle', ["Sharpening the quiz pencils…", "Shuffling the question cards…"], ["The owl is thinking of questions…", "Shuffling the moonlit cards…"]),
  fib: L(() => import('./puzzles/FibGame').then((m) => m.FibGame as unknown as C), 'puzzle', ["Gathering the storytellers…", "Spotting the fibber…"], ["Gathering round the candle…", "Someone here is fibbing…"]),
  count: L(() => import('./puzzles/CountGame').then((m) => m.CountGame as unknown as C), 'puzzle', ["Lining things up to count…", "Counting twice, to be sure…"], ["Counting the shadows…", "Something keeps moving…"]),
  sort: L(() => import('./puzzles/SortGame').then((m) => m.SortGame as unknown as C), 'puzzle', ["Sorting the cookie tins…", "Straightening the shelves…"], ["Sorting the potion bottles…", "Tidying the haunted pantry…"]),
  mix: L(() => import('./puzzles/MixGame').then((m) => m.MixGame as unknown as C), 'puzzle', ["Warming the mixing bowl…", "Measuring the cinnamon…"], ["Stirring the cauldron…", "Adding a pinch of moonlight…"]),
  sketch: L(() => import('./puzzles/SketchGame').then((m) => m.SketchGame as unknown as C), 'puzzle', ["Sharpening the charcoal…", "Pinning up fresh paper…"], ["Mixing shadow-ink…", "Pinning up spooky parchment…"]),
  pitch: L(() => import('./puzzles/PitchGame').then((m) => m.PitchGame as unknown as C), 'puzzle', ["Gathering round the fire…", "Clearing a spot to speak…"], ["The fire leans in to listen…", "The crowd hushes…"]),
  sequence: L(() => import('./action/SequenceGame').then((m) => m.SequenceGame as unknown as C), 'action', ["Tuning the bells…", "Lighting the sequence lanterns…"], ["Tuning the ghostly chimes…", "The lanterns flicker in order…"]),
  rhythm: L(() => import('./action/RhythmGame').then((m) => m.RhythmGame as unknown as C), 'action', ["Tightening the drum…", "Counting in: one, two…"], ["The skeleton band tunes up…", "Counting in, very quietly…"]),
  hidden: L(() => import('./action/HiddenGame').then((m) => m.HiddenGame as unknown as C), 'action', ["Hiding things in the snow…", "Tucking secrets under blankets…"], ["Hiding things in the dark…", "Something is hiding well…"]),
  match: L(() => import('./action/MatchGame').then((m) => m.MatchGame as unknown as C), 'action', ["Shuffling the memory cards…", "Laying out the cards…"], ["Shuffling the spirit cards…", "Laying out cards by candlelight…"]),
  catch: L(() => import('./action/CatchGame').then((m) => m.CatchGame as unknown as C), 'action', ["Loosening the snowfall…", "Getting the baskets ready…"], ["Shaking the starfall loose…", "Readying the lantern nets…"]),
  dig: L(() => import('./action/DigGame').then((m) => m.DigGame as unknown as C), 'action', ["Fetching the shovels…", "Smoothing the fresh snow…"], ["Fetching the old lanterns…", "The snow hides something…"]),
  route: L(() => import('./action/RouteGame').then((m) => m.RouteGame as unknown as C), 'action', ["Laying the garland paths…", "Untangling the fairy lights…"], ["Following the will-o’-wisps…", "Tracing the ghost trail…"]),
  maze: L(() => import('./action/MazeGame').then((m) => m.MazeGame as unknown as C), 'action', ["Shaping the hedge maze…", "Stamping the snowy paths…"], ["The maze rearranges itself…", "Lighting the corridor candles…"]),
  spell: L(() => import('./action/SpellGame').then((m) => m.SpellGame as unknown as C), 'action', ["Dusting the marble statue…", "Lighting the plinth runes…"], ["The statue stirs in its sleep…", "The runes glow, very faintly…"]),
}
