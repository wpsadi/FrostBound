/**
 * Client-visible activity data (server strips answers for server/ai-validated kinds).
 * Backend must produce exactly these shapes in stripWay() (backend/src/game/strip.ts).
 */
import type { ActivityKind, AssetKey } from './schema'

export type PublicData = {
  cipher: { cipherType: 'caesar' | 'reverse' | 'atbash' | 'symbols' | 'anagram'; ciphertext: string; hint: string; wordLengths: number[]; legend?: Record<string, string> }
  riddle: { riddle: string; hint: string }
  quiz: { questions: { q: string; options: string[] }[]; passRatio: number }
  fib: { suspects: { name: string; statement: string }[] }
  count: { asset: AssetKey; decoy: AssetKey; question: string; answer: number }
  sort: { prompt: string; items: string[] } // shuffled
  mix: { prompt: string; clue: string; ingredients: { name: string; asset: AssetKey }[] }
  sketch: { subject: string; features: string[] }
  pitch: { prompt: string; criteria: string; minWords: number }
  sequence: { instrument: 'bells' | 'chimes' | 'ornaments' | 'candles' | 'drums'; rounds: number; startLength: number }
  rhythm: { song: string; beats: number; required: number; bpm: number }
  hidden: { room: string; items: { name: string; asset: AssetKey }[]; required: number }
  match: { theme: string; pairs: { a: string; b: string }[] }
  catch: { catchItem: AssetKey; avoidItem: AssetKey; target: number; seconds: number }
  dig: { gridSize: number; treasure: AssetKey; treasureName: string; hazards: number }
  route: { gridSize: number; from: string; to: string }
  maze: { size: number; goalName: string; goalAsset: AssetKey }
  spell: { statue: 'lion' | 'owl' | 'queen' | 'deer'; statueName: string; length: number }
}

/** What each kind submits as `answer` (server/ai kinds) */
export type AnswerOf = {
  cipher: string; riddle: string; quiz: number[]; fib: number; count: number; sort: string[]; mix: string[]
  sketch: { image: string /* PNG data URL, <= 256x256 */ }; pitch: string
}

export type PublicActivity<K extends ActivityKind = ActivityKind> = {
  [P in K]: {
    id: string; title: string; kind: P; story: string; instructions: string; winText: string
    scale2: string; scale6: string; meterReward: number; why?: string; data: PublicData[P]
  }
}[K]
