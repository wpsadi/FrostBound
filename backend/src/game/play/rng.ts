// Server copy of front-end/components/games/lib/rng.ts (boards are generated from the activity id on both sides,
// so the server can replay a board and check the real win condition). Keep byte-for-byte compatible.
import { hashStr, mulberry32 } from '../rng'

export type PRng = { next: () => number; int: (n: number) => number; shuffle: <T>(a: readonly T[]) => T[]; pick: <T>(a: readonly T[]) => T; chance: (p: number) => boolean }

export function makeRng(seed: string | number): PRng {
  const next = mulberry32(typeof seed === 'number' ? seed : hashStr(seed))
  const int = (n: number) => Math.floor(next() * n)
  return {
    next, int,
    pick: (arr) => arr[int(arr.length)]!,
    shuffle: (arr) => {
      const out = arr.slice()
      for (let i = out.length - 1; i > 0; i--) { const j = int(i + 1); const t = out[i]!; out[i] = out[j]!; out[j] = t }
      return out
    },
    chance: (p) => next() < p,
  }
}
