/**
 * Hand-drawn, on-theme inline icons (24×24, currentColor + a few festive accents).
 * Use instead of generic glyphs (✕ › ⚙ 🔊 …). All are aria-hidden; label the button instead.
 */
import type { SVGProps } from 'react'

type P = SVGProps<SVGSVGElement> & { size?: number }
const base = (size: number | undefined, rest: SVGProps<SVGSVGElement>) => ({
  width: size ?? 18,
  height: size ?? 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  focusable: false,
  ...rest,
})

/** Close: two crossed twigs tied with a red berry knot. */
export function IconClose({ size, ...rest }: P) {
  return (
    <svg {...base(size, rest)}>
      <path d="M5 5l14 14M19 5L5 19" strokeWidth={2.4} />
      <path d="M8.5 8.5l-.4-2.6M15.5 8.5l2.6-.4M15.5 15.5l.4 2.6M8.5 15.5l-2.6.4" strokeWidth={1.4} />
      <circle cx="12" cy="12" r="2.2" fill="var(--berry, #d23a46)" stroke="none" />
    </svg>
  )
}

/** Chevron as a stitched ribbon fold (collapse / expand / more). */
export function IconChevron({ size, dir = 'down', ...rest }: P & { dir?: 'up' | 'down' | 'left' | 'right' }) {
  const rot = { down: 0, up: 180, left: 90, right: -90 }[dir]
  return (
    <svg {...base(size, rest)} style={{ rotate: `${rot}deg`, transition: 'rotate .25s', ...rest.style }}>
      <path d="M5 9l7 7 7-7" strokeWidth={2.6} />
      <path d="M8 8.5l4 4 4-4" strokeWidth={1} strokeDasharray="1.5 1.8" opacity={0.6} />
    </svg>
  )
}

/** Quill feather — send / write. */
export function IconQuill({ size, ...rest }: P) {
  return (
    <svg {...base(size, rest)}>
      <path d="M20 3c-6 1-11 5-13 11l-2 7" />
      <path d="M20 3c0 6-4 11-10 12" fill="currentColor" fillOpacity={0.18} />
      <path d="M9 9.5l3 1M8 12.5l3.4.6" strokeWidth={1.3} />
    </svg>
  )
}

/** Ornament-headed push pin — clue board. */
export function IconPin({ size, ...rest }: P) {
  return (
    <svg {...base(size, rest)}>
      <path d="M12 13v8" strokeWidth={2.2} />
      <circle cx="12" cy="8.5" r="5.5" fill="var(--berry, #d23a46)" stroke="currentColor" strokeWidth={1.4} />
      <circle cx="10.2" cy="6.7" r="1.4" fill="#fff" stroke="none" opacity={0.85} />
      <path d="M10.5 2.6h3" strokeWidth={1.6} />
    </svg>
  )
}

/** Open storybook with a ribbon bookmark. */
export function IconBook({ size, ...rest }: P) {
  return (
    <svg {...base(size, rest)}>
      <path d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5z" fill="currentColor" fillOpacity={0.12} />
      <path d="M12 6.5v13" />
      <path d="M16 5.2v6l1.5-1.2L19 11.2V4.9" fill="var(--berry, #d23a46)" stroke="none" />
    </svg>
  )
}

/** Little lantern — help / connection. `lit` adds a flame. */
export function IconLantern({ size, lit = true, ...rest }: P & { lit?: boolean }) {
  return (
    <svg {...base(size, rest)}>
      <path d="M9 4.5h6M12 2v2.5" />
      <path d="M7.5 7.5c0-1.6 1-3 2-3h5c1 0 2 1.4 2 3v9c0 1.5-1 2.5-2.5 2.5h-4C8.5 19 7.5 18 7.5 16.5z" fill="currentColor" fillOpacity={0.1} />
      <path d="M7 19.5h10" strokeWidth={2.4} />
      {lit && <path d="M12 9.5c1.6 1.6 1.8 3.3.9 4.5-.5.6-1.4.6-1.9 0-.9-1.2-.6-2.9 1-4.5z" fill="var(--glow, #ffd68a)" stroke="none" />}
    </svg>
  )
}

/** Envelope with a wax seal — copy invite link. */
export function IconEnvelope({ size, ...rest }: P) {
  return (
    <svg {...base(size, rest)}>
      <rect x="3" y="6" width="18" height="13" rx="2" fill="currentColor" fillOpacity={0.1} />
      <path d="M3.5 7l8.5 6.5L20.5 7" />
      <circle cx="12" cy="13.6" r="2.6" fill="var(--wax, #b5222f)" stroke="none" />
    </svg>
  )
}

/** Check made of a holly sprig. */
export function IconCheck({ size, ...rest }: P) {
  return (
    <svg {...base(size, rest)}>
      <path d="M4.5 12.5l5 5L19.5 6.5" strokeWidth={2.8} />
      <circle cx="19.5" cy="6.5" r="1.8" fill="var(--berry, #d23a46)" stroke="none" />
    </svg>
  )
}

/** Wreath arrow — retry / fresh attempt. */
export function IconWreath({ size, ...rest }: P) {
  return (
    <svg {...base(size, rest)}>
      <path d="M19 12a7 7 0 1 1-2.1-5" />
      <path d="M17.5 3.5l-.6 3.6 3.6.4" />
      <circle cx="12" cy="5" r="1.3" fill="var(--berry, #d23a46)" stroke="none" />
      <circle cx="5.4" cy="14.5" r="1.3" fill="var(--berry, #d23a46)" stroke="none" />
      <circle cx="15.5" cy="18.2" r="1.3" fill="var(--berry, #d23a46)" stroke="none" />
    </svg>
  )
}

/** Music-box wind-up key — sound settings. */
export function IconWindKey({ size, ...rest }: P) {
  return (
    <svg {...base(size, rest)}>
      <path d="M12 12v9" strokeWidth={2.4} />
      <path d="M12 12c-1.5-4.5-7-5-7-1.5S10 13 12 12zM12 12c1.5-4.5 7-5 7-1.5S14 13 12 12z" fill="currentColor" fillOpacity={0.2} />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" />
      <path d="M10 18h4" />
    </svg>
  )
}

/** Scroll — controls / instructions. */
export function IconScroll({ size, ...rest }: P) {
  return (
    <svg {...base(size, rest)}>
      <path d="M7 4h11a2 2 0 0 1 0 4h-1v10a2 2 0 0 1-2 2H6a2 2 0 0 1 0-4h1z" fill="currentColor" fillOpacity={0.1} />
      <path d="M6 16h9M10 8h4M10 11.5h4" strokeWidth={1.5} />
    </svg>
  )
}

/** Snowflake decoration. */
export function IconSnowflake({ size, ...rest }: P) {
  return (
    <svg {...base(size, rest)} strokeWidth={1.6}>
      <path d="M12 2v20M3.3 7l17.4 10M3.3 17l17.4-10" />
      <path d="M9.5 3.8L12 5.6l2.5-1.8M9.5 20.2L12 18.4l2.5 1.8M4 10.5l2.6-.7-.5-2.8M20 13.5l-2.6.7.5 2.8M4 13.5l2.6.7-.5 2.8M20 10.5l-2.6-.7.5-2.8" />
    </svg>
  )
}

/** Star (goal marker). */
export function IconStar({ size, ...rest }: P) {
  return (
    <svg {...base(size, rest)} strokeWidth={1.4}>
      <path d="M12 2.8l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-2.9-5.4 2.9 1.1-6L3.2 9.2l6.1-.8z" fill="currentColor" />
    </svg>
  )
}

/** Small crown for the host. */
export function IconCrown({ size, ...rest }: P) {
  return (
    <svg {...base(size, rest)} strokeWidth={1.4}>
      <path d="M4 17l-1-9 5 4 4-7 4 7 5-4-1 9z" fill="var(--rim, #e5b454)" stroke="var(--brass-lo, #6e4710)" />
      <path d="M4 19.5h16" stroke="var(--brass-lo, #6e4710)" strokeWidth={2} />
    </svg>
  )
}
