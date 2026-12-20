/** Hand-drawn voice glyphs in the style of components/ui/icons (24×24, currentColor + a berry accent). */
import type { SVGProps } from 'react'

type P = SVGProps<SVGSVGElement> & { size?: number }
const base = (size: number | undefined, rest: SVGProps<SVGSVGElement>) => ({
  width: size ?? 18, height: size ?? 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2,
  strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true, focusable: false, ...rest,
})

/** A little carved microphone with a holly-berry grille. */
export function IconMic({ size, off, ...rest }: P & { off?: boolean }) {
  return (
    <svg {...base(size, rest)}>
      <rect x="8.5" y="3" width="7" height="11.5" rx="3.5" />
      <path d="M10.6 6.6h2.8M10.6 9h2.8" strokeWidth={1.3} opacity={0.7} />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.8 21h6.4" />
      {off && <path d="M4 4l16 16" stroke="var(--berry, #d23a46)" strokeWidth={2.6} />}
    </svg>
  )
}

/** Ear-muffs (deafen). */
export function IconMuffs({ size, off, ...rest }: P & { off?: boolean }) {
  return (
    <svg {...base(size, rest)}>
      <path d="M5 14V11a7 7 0 0 1 14 0v3" />
      <rect x="3" y="13" width="5" height="7" rx="2.5" fill="currentColor" fillOpacity={0.18} />
      <rect x="16" y="13" width="5" height="7" rx="2.5" fill="currentColor" fillOpacity={0.18} />
      {off && <path d="M4 4l16 16" stroke="var(--berry, #d23a46)" strokeWidth={2.6} />}
    </svg>
  )
}

/** Telephone handset laid down (leave the call). */
export function IconHangUp({ size, ...rest }: P) {
  return (
    <svg {...base(size, rest)}>
      <path d="M3.5 14.5c4.6-4.4 12.4-4.4 17 0l-1.8 2.6-3.6-1.4.2-2.2a9 9 0 0 0-6.6 0l.2 2.2-3.6 1.4z" fill="currentColor" fillOpacity={0.2} />
    </svg>
  )
}

/** A little loudspeaker: "mute for me" toggles it to a crossed-out one. */
export function IconSpeaker({ size, off, ...rest }: P & { off?: boolean }) {
  return (
    <svg {...base(size, rest)}>
      <path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z" fill="currentColor" fillOpacity={0.2} />
      {!off && <path d="M15.2 9.2a4 4 0 0 1 0 5.6M17.8 6.8a7.4 7.4 0 0 1 0 10.4" />}
      {off && <path d="M4 4l16 16" stroke="var(--berry, #d23a46)" strokeWidth={2.6} />}
    </svg>
  )
}

/** A paw print: the badge on a companion's call tile. */
export function IconPaw({ size, ...rest }: P) {
  return (
    <svg {...base(size, rest)} fill="currentColor" stroke="none">
      <ellipse cx="7" cy="10" rx="2" ry="2.6" /><ellipse cx="11" cy="6.6" rx="2" ry="2.7" /><ellipse cx="16" cy="7.2" rx="2" ry="2.7" /><ellipse cx="19" cy="11.4" rx="1.8" ry="2.4" />
      <path d="M12.6 11.2c2.6 0 5.2 3.6 4.6 6.2-.5 2-2.6 2.3-4.6 1.6-2 .7-4.1.4-4.6-1.6-.6-2.6 2-6.2 4.6-6.2z" />
    </svg>
  )
}
