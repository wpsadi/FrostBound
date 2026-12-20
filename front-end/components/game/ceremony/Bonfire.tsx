'use client'
import { useMemo, type CSSProperties } from 'react'

/** A living CSS bonfire: crossed logs, three licking flames + a white-hot core, a breathing glow and drifting embers. */
export function Bonfire({ size = 120, dim, flare, embers = 7, className, style }: { size?: number | string; dim?: boolean; flare?: boolean; embers?: number; className?: string; style?: CSSProperties }) {
  const bits = useMemo(() => Array.from({ length: embers }, (_, i) => ({
    x: `${38 + ((i * 37) % 24)}%`,
    dx: `${((i * 53) % 41) - 20}px`,
    rise: `${90 + ((i * 29) % 70)}%`,
    d: `${1.8 + ((i * 7) % 10) / 6}s`,
    dl: `${-((i * 0.47) % 2.4)}s`,
  })), [embers])
  return (
    <div aria-hidden className={`fbc-fire ${className ?? ''}`} data-dim={!!dim} data-flare={!!flare} style={{ ['--fs' as string]: typeof size === 'number' ? `${size}px` : size, ...style }}>
      <div className="fbc-glow" />
      <div className="fbc-stones" />
      <div className="fbc-flame" data-k="l" />
      <div className="fbc-flame" data-k="r" />
      <div className="fbc-flame" />
      <div className="fbc-flame" data-k="core" />
      <div className="fbc-log" data-k="a" />
      <div className="fbc-log" data-k="b" />
      {bits.map((b, i) => (
        <span key={i} className="fbc-ember" style={{ ['--x' as string]: b.x, ['--dx' as string]: b.dx, ['--rise' as string]: `calc(var(--fs) * ${parseInt(b.rise) / 100})`, ['--d' as string]: b.d, ['--dl' as string]: b.dl }} />
      ))}
    </div>
  )
}

/** One friend's lantern. Lit = their colour glowing through the glass; `mark` is drawn on the glass (initial or ballot letter). */
export function Lantern({ color, lit, mark, size = 30, fresh, waiting, away, sway = 0 }: {
  color: string; lit: boolean; mark?: string; size?: number; fresh?: boolean; waiting?: boolean; away?: boolean; sway?: number
}) {
  return (
    <div aria-hidden className="fbc-lantern" data-lit={lit} data-fresh={!!fresh} data-waiting={!!waiting} data-away={!!away}
      style={{ ['--c' as string]: color, ['--ls' as string]: `${size}px`, ['--sd' as string]: `${-sway}s` }}>
      <div className="fbc-l-cap" />
      <div className="fbc-l-glass">{mark}</div>
      <div className="fbc-l-base" />
    </div>
  )
}

/** Positions on an arc around a centre, in % of the container. Angles in degrees (0 = right, 90 = down). */
export function arcPositions(n: number, from: number, to: number, cx: number, cy: number, rx: number, ry: number) {
  return Array.from({ length: n }, (_, i) => {
    const t = n === 1 ? 0.5 : i / (n - 1)
    const a = ((from + (to - from) * t) * Math.PI) / 180
    return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) }
  })
}

/** A friend's colour: their avatar's coat, brightened so it glows through lantern glass. */
export function friendColor(body: string | undefined) {
  return body ? `color-mix(in srgb, ${body} 72%, #fff3d6)` : '#ffd68a'
}
