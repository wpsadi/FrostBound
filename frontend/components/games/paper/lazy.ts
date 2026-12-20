'use client'
import dynamic from 'next/dynamic'
import { createElement, type ComponentType } from 'react'
import { EngineSkeleton } from '@/components/ui/Loader'
import type { ActivityKind } from '@/lib/game/schema'
import type { EngineProps } from '../types'

/**
 * Paper-mode engines: the 2D parchment versions of the station puzzles (no three.js in their chunks).
 * Each one submits exactly what its 3D twin submits and reads/writes the same `shared` keys,
 * so a paper player and a 3D player can work the same station together.
 */
type C = ComponentType<EngineProps>
const L = (load: () => Promise<C>, cosy: string[], spooky: string[]): C =>
  dynamic(load, { ssr: false, loading: () => createElement(EngineSkeleton, { family: 'puzzle', lines: { cosy, spooky } }) }) as C

export const PAPER_ENGINES: Partial<Record<ActivityKind, C>> = {
  cipher: L(() => import('./CipherPaper').then((m) => m.CipherPaper as unknown as C), ['Cutting paper tiles…'], ['Inking the runes…']),
  riddle: L(() => import('./RiddlePaper').then((m) => m.RiddlePaper as unknown as C), ['Unfolding the riddle letter…'], ['Breaking the wax seal…']),
  quiz: L(() => import('./QuizPaper').then((m) => m.QuizPaper as unknown as C), ['Clipping the question cards…'], ['Shuffling the moonlit cards…']),
  fib: L(() => import('./FibPaper').then((m) => m.FibPaper as unknown as C), ['Pinning up the portraits…'], ['Someone here is fibbing…']),
  pitch: L(() => import('./PitchPaper').then((m) => m.PitchPaper as unknown as C), ['Building the paper soapbox…'], ['Cutting out the fire…']),
  sketch: L(() => import('./SketchPaper').then((m) => m.SketchPaper as unknown as C), ['Pinning up fresh paper…'], ['Sharpening the charcoal…']),
  sort: L(() => import('./SortPaper').then((m) => m.SortPaper as unknown as C), ['Pegging up the tags…'], ['Pegging up the tags…']),
  mix: L(() => import('./MixPaper').then((m) => m.MixPaper as unknown as C), ['Cutting out the cauldron…'], ['Lighting the paper fire…']),
  count: L(() => import('./CountPaper').then((m) => m.CountPaper as unknown as C), ['Folding the snowfield…'], ['Folding the night field…']),
  match: L(() => import('./MatchPaper').then((m) => m.MatchPaper as unknown as C), ['Cutting the memory cards…'], ['Shuffling the spirit cards…']),
  sequence: L(() => import('./SequencePaper').then((m) => m.SequencePaper as unknown as C), ['Hanging the paper bells…'], ['Tuning the ghostly chimes…']),
  hidden: L(() => import('./HiddenPaper').then((m) => m.HiddenPaper as unknown as C), ['Cutting out the parlour…'], ['Tucking things into the shadows…']),
  rhythm: L(() => import('./RhythmPaper').then((m) => m.RhythmPaper as unknown as C), ['Hanging the paper bell…'], ['Tuning the paper drums…']),
  dig: L(() => import('./DigPaper').then((m) => m.DigPaper as unknown as C), ['Folding the paper drifts…'], ['Burying the paper treasure…']),
  maze: L(() => import('./MazePaper').then((m) => m.MazePaper as unknown as C), ['Cutting out the hedges…'], ['Inking the moonlit maze…']),
  catch: L(() => import('./CatchPaper').then((m) => m.CatchPaper as unknown as C), ['Hitching the paper sleigh…'], ['Shaking the paper stars loose…']),
  route: L(() => import('./RoutePaper').then((m) => m.RoutePaper as unknown as C), ['Unfolding the old map…'], ['Inking the ghost trail…']),
  spell: L(() => import('./SpellPaper').then((m) => m.SpellPaper as unknown as C), ['Cutting out the little statue…'], ['Inking the glowing runes…']),
}
