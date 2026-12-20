/**
 * Everything Wick says. The rule: ONE short line per tip (≤ 60 characters of visible text, keycaps
 * included), at most one action button, no lore. Warm and a bit daft is fine; wordy is not.
 * The first tip ever doubles as the one-line hello.
 */
import type { ReactNode } from 'react'
import type { StepId } from './steps'

const K = ({ children }: { children: ReactNode }) => <kbd className="keycap text-[0.8em]">{children}</kbd>

export type Ctx = {
  touch: boolean
  spooky: boolean
  /** the very first tip: say hello in the same line */
  first: boolean
  station: { title: string; emoji: string } | null
  npc: string | null
  friend: string | null
}

/** `line` is the whole tip; `say` feeds Wick's little voice; `cta` is the single action button. */
export type Card = { line: ReactNode; say: string; cta?: string }

/** keep long names from breaking the one-line rule */
export const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

export function card(step: StepId, c: Ctx): Card {
  switch (step) {
    case 'move': {
      const hi = c.first ? <>Hi, I’m Wick! </> : null
      return c.touch
        ? { say: 'Hi! Let’s walk!', line: <>{hi}Drag the compass to walk.</> }
        : { say: 'Hi! Let’s walk!', line: <>{hi}Walk with <K>W</K><K>A</K><K>S</K><K>D</K> or click the snow.</> }
    }
    case 'station': {
      const s = c.station
      return {
        say: 'Ooh, a job!',
        cta: 'Take me there',
        line: s ? <><span aria-hidden>{s.emoji}</span> <b>{clip(s.title, 32)}</b> needs you.</> : <>A glowing job needs you.</>,
      }
    }
    case 'villager':
      return {
        say: 'Say hello!',
        line: c.touch
          ? <>Tap <b>✋</b> to chat with {clip(c.npc ?? 'them', 22)}.</>
          : <>Press <K>E</K> to chat with {clip(c.npc ?? 'them', 22)}.</>,
      }
    case 'snowball':
      return c.friend
        ? { say: 'Snowball o’clock!', cta: 'Sneak up', line: c.touch ? <>Tap <span aria-hidden>❄️</span> to snowball <b>{clip(c.friend, 18)}</b>!</> : <>Press <K>Space</K> to snowball <b>{clip(c.friend, 18)}</b>!</> }
        : { say: 'Snowball o’clock!', line: c.touch ? <>Tap <span aria-hidden>❄️</span> to throw a snowball.</> : <>Press <K>Space</K> to throw a snowball.</> }
    case 'bonfire':
      return {
        say: 'Vote time!',
        cta: 'Take me there',
        line: c.spooky ? <>The fire burns blue. Time to vote!</> : <>Vote time! Gather at the bonfire.</>,
      }
  }
}

export const PRAISE: Record<StepId, readonly string[]> = {
  move: ['Look at you go!', 'Splendid strides!', 'Practically a reindeer.'],
  station: ['You found it!', 'Job spotted. Go on!', 'Ooh, puzzles!'],
  villager: ['A natter well nattered.', 'Lovely chat!'],
  snowball: ['Splat! Glorious lob.', 'Ten points to you!'],
  bonfire: ['Your say’s in the fire!', 'Democracy, but toasty.'],
}

export const FAREWELL = 'That’s everything. Have a cracking time!'
export const SKIPPED = 'Righto, tips off. Merry Christmas!'
