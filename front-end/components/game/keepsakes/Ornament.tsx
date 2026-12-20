'use client'
/**
 * A small hand-crafted glass bauble: hook + fluted metal cap, glass in the player's body colour,
 * a satin band and a stamped medallion in their accent colour, with an engraved icon
 * (dark cut + light bevel) and a specular glint. Pure SVG, scales to any size.
 */
import { useId, type CSSProperties, type ReactNode } from 'react'
import type { Ornament as OrnamentT, OrnamentIcon, OrnamentShape } from './awards'

// ───────── colour helpers ─────────
function rgb(hex: string): [number, number, number] {
  let h = hex.replace('#', '')
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  const n = parseInt(h.slice(0, 6), 16)
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [120, 120, 120]
}
/** amt > 0 lightens toward white, < 0 darkens toward black */
export function shade(hex: string, amt: number): string {
  const [r, g, b] = rgb(hex)
  const t = amt < 0 ? 0 : 255
  const p = Math.abs(amt)
  const f = (c: number) => Math.round(c + (t - c) * p).toString(16).padStart(2, '0')
  return `#${f(r)}${f(g)}${f(b)}`
}
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255
}

// ───────── engraved icons (24×24, stroke) ─────────
export const ICONS: Record<OrnamentIcon, ReactNode> = {
  key: <><circle cx="7.5" cy="12" r="3.5" /><path d="M11 12h9.5M17.5 12v3M20.5 12v2.5" /></>,
  quill: <path d="M19 4C12 5 7 10 6 18l-1.5 2.5M6 18c4-1 7-3 9-6M9.5 13.5l3 .5" />,
  mitten: <path d="M8 20v-9a4 4 0 0 1 8 0v2.5l2-2.2a1.6 1.6 0 0 1 2.3 2.2L16 18v2zM8 17h8" />,
  bell: <path d="M6 17c1.5-1.5 1.5-4 1.5-6a4.5 4.5 0 0 1 9 0c0 2 0 4.5 1.5 6zM10.5 19.5a1.6 1.6 0 0 0 3 0M12 4.5v2" />,
  brush: <path d="M18.5 4.5l-7.5 9M11 13.5c-2-.5-4 .5-4.5 3S5 19.5 4 20c3 .5 6.5-.5 7.5-3 .4-1-.1-2.6-.5-3.5z" />,
  boots: <><ellipse cx="8.5" cy="8" rx="2.3" ry="3.3" /><ellipse cx="8.5" cy="14.6" rx="1.6" ry="1.4" /><ellipse cx="15.5" cy="10.5" rx="2.3" ry="3.3" /><ellipse cx="15.5" cy="17.1" rx="1.6" ry="1.4" /></>,
  star: <path d="M12 3.5l2.5 5.3 5.8.7-4.3 4 1.1 5.7L12 16.4l-5.1 2.8 1.1-5.7-4.3-4 5.8-.7z" />,
  moon: <><path d="M14.5 4.5a7.8 7.8 0 1 0 5 13 6.4 6.4 0 0 1-5-13z" /><path d="M18.5 4.5l.5 1.3 1.3.5-1.3.5-.5 1.3-.5-1.3-1.3-.5 1.3-.5z" /></>,
  lantern: <path d="M9 6h6M10 6V4.5h4V6M8 8h8l-1 10H9zM8 18h8M12 11.5c-1 1.2-1 2.4 0 3.5 1-1.1 1-2.3 0-3.5z" />,
  rings: <><circle cx="9" cy="12" r="4.5" /><circle cx="15" cy="12" r="4.5" /></>,
  snowball: <><circle cx="12" cy="12" r="7" /><path d="M8 9.5l1.5 1M14 8l1 1.5M12.5 14l1.5.5M9 15l.5-1.5" /></>,
  heart: <path d="M12 19.5s-7-4.3-7-9.3A3.8 3.8 0 0 1 12 8a3.8 3.8 0 0 1 7 2.2c0 5-7 9.3-7 9.3z" />,
  bubble: <path d="M5 6.5h14v9h-8l-4 3v-3H5zM8.5 11h.01M12 11h.01M15.5 11h.01" />,
  crystal: <><circle cx="12" cy="11" r="6" /><path d="M8 19.5h8M9.5 17l-1 2.5M14.5 17l1 2.5M10 8.5a3 3 0 0 1 2.5-1.5" /></>,
  snowflake: <path d="M12 3.5v17M4.6 7.75l14.8 8.5M4.6 16.25l14.8-8.5M10 5l2 2 2-2M10 19l2-2 2 2" />,
  cocoa: <path d="M6 9h10v6a4 4 0 0 1-4 4h-2a4 4 0 0 1-4-4zM16 10.5h1.5a2 2 0 0 1 0 4H16M9 6.5c0-1 1-1 1-2M12.5 6.5c0-1 1-1 1-2" />,
  pin: <><circle cx="12" cy="8.5" r="3.5" /><path d="M12 12v8" /></>,
  flame: <path d="M12 20c-3.5 0-5.5-2.3-5.5-5 0-3.5 3.5-5 3.5-9 2.5 1.5 3 3.5 3 5 1-.5 1.5-1.5 1.5-2.5 1.8 1.5 3 3.8 3 6.5 0 2.7-2 5-5.5 5z" />,
  eye: <><path d="M3.5 12s3-5.5 8.5-5.5 8.5 5.5 8.5 5.5-3 5.5-8.5 5.5S3.5 12 3.5 12z" /><circle cx="12" cy="12" r="2.5" /></>,
  mask: <path d="M4 8.5c3 1 13 1 16 0 0 5-2 8-4.5 8-1.8 0-2.3-2-3.5-2s-1.7 2-3.5 2C6 16.5 4 13.5 4 8.5zM8 11.5h2M14 11.5h2" />,
  crown: <path d="M4.5 17.5L3.5 8l4.5 3.5L12 6l4 5.5L20.5 8l-1 9.5zM5 20h14" />,
  compass: <><circle cx="12" cy="12" r="7.5" /><path d="M14.5 9.5l-1.5 3.5-3.5 1.5 1.5-3.5z" /></>,
  gift: <path d="M5 10h14v9.5H5zM4 7.5h16V10H4zM12 7.5v12M12 7.5c-1-2.5-4-3.5-4.5-1.5S10 7.5 12 7.5c2 0 5-.5 4.5-1.5S13 5 12 7.5" />,
}

const BODY: Record<OrnamentShape, { d: string; cy: number; extra?: ReactNode }> = {
  round: { d: 'M32 26a24 24 0 1 1 0 48a24 24 0 1 1 0-48z', cy: 50 },
  drop: { d: 'M32 22C44 33 55 46 53 60C51 71 42 77 32 77C22 77 13 71 11 60C9 46 20 33 32 22z', cy: 55 },
  onion: { d: 'M32 21C36 29 56 36 56 52C56 66 45 75 32 75C19 75 8 66 8 52C8 36 28 29 32 21z', cy: 52 },
  bell: { d: 'M32 22C22 22 18 32 18 44C18 56 12 62 8 68L56 68C52 62 46 56 46 44C46 32 42 22 32 22z', cy: 46 },
}

export type OrnamentProps = {
  orn: Pick<OrnamentT, 'icon' | 'shape' | 'primary' | 'secondary' | 'title'>
  /** width in px (height = 1.25×); omit to fill the parent's width */
  size?: number
  className?: string
  style?: CSSProperties
  /** accessible label (defaults to the title); pass '' for decorative */
  label?: string
}

export function OrnamentBauble({ orn, size, className = '', style, label }: OrnamentProps) {
  const raw = useId()
  const id = 'o' + raw.replace(/[^a-zA-Z0-9]/g, '')
  const body = BODY[orn.shape] ?? BODY.round
  const glass = orn.primary
  const band = orn.secondary
  const cy = body.cy
  const ink = luminance(band) > 0.55 ? shade(band, -0.72) : shade(band, 0.85)
  const bevel = luminance(band) > 0.55 ? 'rgba(255,255,255,.7)' : 'rgba(0,0,0,.45)'
  const aria = label ?? orn.title
  return (
    <svg
      viewBox="0 0 64 82"
      width={size}
      height={size ? size * 1.28 : undefined}
      className={className}
      style={{ overflow: 'visible', ...style }}
      role={aria ? 'img' : undefined}
      aria-label={aria || undefined}
      aria-hidden={aria ? undefined : true}
    >
      <defs>
        <radialGradient id={`${id}g`} cx="34%" cy="30%" r="78%">
          <stop offset="0" stopColor={shade(glass, 0.6)} />
          <stop offset="0.35" stopColor={glass} />
          <stop offset="0.85" stopColor={shade(glass, -0.45)} />
          <stop offset="1" stopColor={shade(glass, -0.65)} />
        </radialGradient>
        <linearGradient id={`${id}c`} x1="0" x2="1">
          <stop offset="0" stopColor="#7a5418" />
          <stop offset="0.3" stopColor="#ffe9a8" />
          <stop offset="0.55" stopColor="#c99232" />
          <stop offset="1" stopColor="#5e3c0c" />
        </linearGradient>
        <radialGradient id={`${id}m`} cx="38%" cy="32%" r="75%">
          <stop offset="0" stopColor={shade(band, 0.55)} />
          <stop offset="0.6" stopColor={band} />
          <stop offset="1" stopColor={shade(band, -0.4)} />
        </radialGradient>
        <clipPath id={`${id}k`}><path d={body.d} /></clipPath>
      </defs>
      {/* hook */}
      <path d="M32 15c-4-1-5-7-1-9 3-1.5 5 1 4 3" fill="none" stroke="#c99232" strokeWidth="1.6" strokeLinecap="round" />
      {/* glass */}
      <path d={body.d} fill={`url(#${id}g)`} stroke={shade(glass, -0.7)} strokeWidth="0.8" />
      <g clipPath={`url(#${id}k)`}>
        {/* satin band */}
        <path d={`M0 ${cy + 6}Q32 ${cy + 13} 64 ${cy + 6}L64 ${cy + 12}Q32 ${cy + 19} 0 ${cy + 12}z`} fill={band} opacity="0.92" />
        <path d={`M0 ${cy + 7.5}Q32 ${cy + 14.5} 64 ${cy + 7.5}`} fill="none" stroke={shade(band, 0.5)} strokeWidth="0.6" strokeDasharray="1.4 1.6" />
        <path d={`M0 ${cy - 14}Q32 ${cy - 20} 64 ${cy - 14}`} fill="none" stroke={band} strokeWidth="1.2" strokeDasharray="0.2 3.2" strokeLinecap="round" opacity="0.9" />
        {/* inner reflection */}
        <ellipse cx="44" cy={cy + 14} rx="10" ry="6" fill="#fff" opacity="0.08" />
      </g>
      {body.extra}
      {orn.shape === 'bell' && <circle cx="32" cy="71" r="3" fill={`url(#${id}c)`} />}
      {orn.shape === 'onion' && <path d="M30 74.5L32 80L34 74.5z" fill={`url(#${id}c)`} />}
      {/* medallion */}
      <circle cx="32" cy={cy} r="11.5" fill={shade(band, -0.55)} />
      <circle cx="32" cy={cy} r="10.5" fill={`url(#${id}m)`} stroke="#e8c26a" strokeWidth="0.9" />
      <circle cx="32" cy={cy} r="8.8" fill="none" stroke={ink} strokeOpacity="0.25" strokeWidth="0.5" strokeDasharray="0.8 1.2" />
      <g transform={`translate(${32 - 7.8} ${cy - 7.8}) scale(0.65)`} fill="none" strokeLinecap="round" strokeLinejoin="round">
        <g stroke={bevel} strokeWidth="2.4" transform="translate(0 0.9)">{ICONS[orn.icon] ?? ICONS.star}</g>
        <g stroke={ink} strokeWidth="2.2">{ICONS[orn.icon] ?? ICONS.star}</g>
      </g>
      {/* cap */}
      <rect x="25.5" y="14" width="13" height="9" rx="1.8" fill={`url(#${id}c)`} stroke="#5e3c0c" strokeWidth="0.6" />
      <path d="M28 15v7M31 15v7M34 15v7M37 15v7" stroke="#5e3c0c" strokeOpacity="0.45" strokeWidth="0.6" />
      {/* glints */}
      <ellipse cx="21" cy={cy - 12} rx="5.5" ry="8" transform={`rotate(32 21 ${cy - 12})`} fill="#fff" opacity="0.38" />
      <circle cx="17.5" cy={cy - 3} r="1.6" fill="#fff" opacity="0.6" />
    </svg>
  )
}
