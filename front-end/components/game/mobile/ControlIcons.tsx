/**
 * Clear, chunky symbols for the touch controls and coach marks (24×24, currentColor + a festive accent).
 * Meant to read at a glance under a thumb: thick strokes, one idea each. All aria-hidden; label the button.
 */
import type { SVGProps } from 'react'

type P = SVGProps<SVGSVGElement> & { size?: number }
const svg = (size: number | undefined, rest: SVGProps<SVGSVGElement>) => ({
  width: size ?? 26, height: size ?? 26, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true, focusable: false, ...rest,
})

/** Interact: an open mitten-hand reaching out. */
export function IconHand({ size, ...rest }: P) {
  return (
    <svg {...svg(size, rest)}>
      <path d="M7 12.5V6.8a1.4 1.4 0 0 1 2.8 0V11M9.8 10.6V4.9a1.4 1.4 0 0 1 2.8 0v5.7M12.6 10.6V5.8a1.4 1.4 0 0 1 2.8 0v5.6M15.4 11.4V8.3a1.4 1.4 0 0 1 2.8 0v5.9c0 4-2.6 6.8-6.3 6.8-2.6 0-4.1-1.1-5.4-3.1L4.4 14.3a1.5 1.5 0 0 1 2.4-1.7L7 13" fill="rgba(255,255,255,.18)" strokeWidth={2.1} />
      <path d="M8.5 19.4h7" stroke="var(--berry, #d23a46)" strokeWidth={2.4} />
    </svg>
  )
}

/** Throw: a packed snowball with a motion swoosh. */
export function IconSnowball({ size, ...rest }: P) {
  return (
    <svg {...svg(size, rest)}>
      <path d="M2.5 9.5h4M1.8 13h3.6M3 16.5h3" strokeWidth={1.8} opacity={0.8} />
      <circle cx="14.5" cy="12.5" r="7" fill="#fbfdff" stroke="#5a7a98" strokeWidth={1.6} />
      <path d="M11 10.2c.8-1.4 2.1-2.2 3.7-2.3" stroke="#a9c4dc" strokeWidth={1.6} />
      <circle cx="16.8" cy="14.6" r="1" fill="#a9c4dc" stroke="none" />
      <circle cx="13" cy="15.8" r=".7" fill="#a9c4dc" stroke="none" />
    </svg>
  )
}

/** Emote: a round, rosy-cheeked smile. */
export function IconSmile({ size, ...rest }: P) {
  return (
    <svg {...svg(size, rest)}>
      <circle cx="12" cy="12" r="9" fill="rgba(255,255,255,.18)" strokeWidth={2.1} />
      <path d="M8 14.2c1 1.6 2.4 2.4 4 2.4s3-.8 4-2.4" strokeWidth={2.2} />
      <circle cx="9" cy="9.8" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="15" cy="9.8" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="6.9" cy="13" r="1.3" fill="var(--berry, #d23a46)" stroke="none" opacity={0.7} />
      <circle cx="17.1" cy="13" r="1.3" fill="var(--berry, #d23a46)" stroke="none" opacity={0.7} />
    </svg>
  )
}

/** Voice: a microphone. */
export function IconMic({ size, ...rest }: P) {
  return (
    <svg {...svg(size, rest)}>
      <rect x="9" y="3" width="6" height="11" rx="3" fill="rgba(255,255,255,.18)" strokeWidth={2.1} />
      <path d="M5.8 11.2a6.2 6.2 0 0 0 12.4 0M12 17.5V21M9 21h6" strokeWidth={2.1} />
    </svg>
  )
}

/** Move: a four-way cross of arrows (the joystick, in the coach marks). */
export function IconMove({ size, ...rest }: P) {
  return (
    <svg {...svg(size, rest)}>
      <path d="M12 3v18M3 12h18M12 3l-2.6 2.6M12 3l2.6 2.6M12 21l-2.6-2.6M12 21l2.6-2.6M3 12l2.6-2.6M3 12l2.6 2.6M21 12l-2.6-2.6M21 12l-2.6 2.6" />
    </svg>
  )
}
