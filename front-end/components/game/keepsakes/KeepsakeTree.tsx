'use client'
/**
 * The group's tree, hand-drawn in SVG (wobbly ink outline, scalloped boughs, snow on the shoulders,
 * a garland of fairy lights, a gift-box tub) with up to 18 ornament slots on top.
 * Ornaments can fly in from an origin (a player's gift tag) with the Web Animations API, then swing.
 * Colours come from theme tokens, so cosy = pine & gold, spooky = teal & lavender automatically.
 */
import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import type { Ornament } from './awards'
import { OrnamentBauble } from './Ornament'

const W = 300
const H = 360
/** Hanging points (viewBox units), in the order they fill: middle first, then outward, the crown last. */
export const SLOTS: [number, number][] = [
  [150, 160], [110, 178], [192, 175], [128, 128], [172, 126], [95, 232], [205, 230], [150, 236], [132, 204],
  [170, 206], [80, 266], [222, 264], [125, 252], [180, 254], [112, 280], [190, 280], [150, 96], [150, 280],
]

const TIERS: [number, number, number][] = [[40, 132, 56], [86, 218, 88], [150, 300, 118]]

function tierPath(ay: number, by: number, hw: number) {
  const n = 5
  let d = `M150 ${ay}Q${150 + hw * 0.42} ${ay + (by - ay) * 0.6} ${150 + hw} ${by}`
  for (let i = 0; i < n; i++) {
    const x0 = 150 + hw - (2 * hw * i) / n
    const x1 = 150 + hw - (2 * hw * (i + 1)) / n
    d += `Q${(x0 + x1) / 2} ${by + 10} ${x1} ${by}`
  }
  return d + `Q${150 - hw * 0.42} ${ay + (by - ay) * 0.6} 150 ${ay}Z`
}
function scallops(by: number, hw: number) {
  let d = `M${150 + hw} ${by}`
  for (let i = 0; i < 5; i++) {
    const x0 = 150 + hw - (2 * hw * i) / 5
    const x1 = 150 + hw - (2 * hw * (i + 1)) / 5
    d += `Q${(x0 + x1) / 2} ${by + 10} ${x1} ${by}`
  }
  return d
}
/** sagging garland across a tier + light positions along it */
function garland(ay: number, by: number, hw: number, t: number) {
  const y = ay + (by - ay) * t
  const half = hw * ((y - ay) / (by - ay)) * 0.92
  const p0 = [150 - half, y - 4], c = [150, y + 18], p1 = [150 + half, y + 6]
  const lights: [number, number][] = []
  for (let i = 1; i < 7; i++) {
    const s = i / 7
    lights.push([(1 - s) ** 2 * p0[0]! + 2 * (1 - s) * s * c[0]! + s * s * p1[0]!, (1 - s) ** 2 * p0[1]! + 2 * (1 - s) * s * c[1]! + s * s * p1[1]! + 1.5])
  }
  return { d: `M${p0[0]} ${p0[1]}Q${c[0]} ${c[1]} ${p1[0]} ${p1[1]}`, lights }
}
const GARLANDS = [garland(40, 132, 56, 0.62), garland(86, 218, 88, 0.62), garland(150, 300, 118, 0.6)]
const LIGHT_COLORS = ['var(--berry)', 'var(--glow)', 'var(--rim)', '#ffffff']
const STAR = 'M150 12l5.6 11.6 12.8 1.7-9.3 8.9 2.3 12.6-11.4-6.1-11.4 6.1 2.3-12.6-9.3-8.9 12.8-1.7z'

export type HangItem = { key: string; orn: Ornament; username: string; player: number }

export type KeepsakeTreeProps = {
  items: HangItem[]
  /** how many of `items` are on the tree */
  placed: number
  starLit: boolean
  /** no flight animations (skip / reduced motion / static page) */
  instant?: boolean
  /** viewport point an ornament flies from */
  originFor?: (player: number) => { x: number; y: number } | null
  onLand?: (index: number, el: HTMLElement) => void
  starRef?: React.Ref<SVGGElement>
  className?: string
  style?: CSSProperties
}

export function KeepsakeTree({ items, placed, starLit, instant, originFor, onLand, starRef, className = '', style }: KeepsakeTreeProps) {
  return (
    <div className={`ks-tree relative ${starLit ? 'ks-lit' : ''} ${className}`} style={{ aspectRatio: `${W} / ${H}`, ...style }}>
      <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 size-full overflow-visible" aria-hidden>
        <defs>
          <filter id="ks-rough" x="-5%" y="-5%" width="110%" height="110%">
            <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="7" />
            <feDisplacementMap in="SourceGraphic" scale="3.2" />
          </filter>
          <linearGradient id="ks-bough" x1="0" y1="0" x2="0.35" y2="1">
            <stop offset="0" style={{ stopColor: 'color-mix(in srgb, var(--leaf) 80%, white)' }} />
            <stop offset="0.55" style={{ stopColor: 'var(--leaf)' }} />
            <stop offset="1" style={{ stopColor: 'color-mix(in srgb, var(--leaf) 45%, black)' }} />
          </linearGradient>
          <radialGradient id="ks-halo" cx="50%" cy="50%" r="50%">
            <stop offset="0" style={{ stopColor: 'var(--glow)', stopOpacity: 0.85 }} />
            <stop offset="1" style={{ stopColor: 'var(--glow)', stopOpacity: 0 }} />
          </radialGradient>
          <linearGradient id="ks-gold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fff3c0" />
            <stop offset="0.45" style={{ stopColor: 'var(--rim)' }} />
            <stop offset="1" stopColor="#9a6a16" />
          </linearGradient>
        </defs>
        {/* warm halo behind the tree once the star is lit */}
        <ellipse className="ks-glow" cx="150" cy="190" rx="150" ry="170" fill="url(#ks-halo)" />
        <ellipse cx="150" cy="352" rx="96" ry="8" fill="#000" opacity="0.28" />
        {/* trunk + gift-box tub */}
        <g filter="url(#ks-rough)">
          <rect x="139" y="292" width="22" height="30" fill="#6b4226" stroke="#2b170c" strokeWidth="2" />
          <path d="M116 318h68l-5 32h-58z" style={{ fill: 'var(--ribbon)' }} stroke="#2b170c" strokeWidth="2" strokeLinejoin="round" />
          <path d="M150 318v32M118.5 332h63" style={{ stroke: 'var(--rim)' }} strokeWidth="4" />
          <path d="M150 318c-8-9-20-8-17-1 2 4 11 3 17 1 6 2 15 3 17-1 3-7-9-8-17 1z" style={{ fill: 'var(--rim)' }} stroke="#2b170c" strokeWidth="1.4" />
        </g>
        {/* boughs: bottom tier first so upper tiers overlap */}
        <g filter="url(#ks-rough)">
          {[...TIERS].reverse().map(([ay, by, hw]) => (
            <g key={ay}>
              <path d={tierPath(ay, by, hw)} fill="url(#ks-bough)" stroke="#1d2a1a" strokeWidth="2.4" strokeLinejoin="round" />
              {/* a second, slightly-off ink pass: the hand-drawn look */}
              <path d={tierPath(ay, by, hw)} fill="none" stroke="#1d2a1a" strokeOpacity="0.35" strokeWidth="1" transform="translate(1.5 1)" />
              <path d={scallops(by, hw)} fill="none" style={{ stroke: 'var(--cap)' }} strokeWidth="4" strokeLinecap="round" opacity="0.85" transform="translate(0 -2)" />
              {/* needle hatching */}
              {[0.3, 0.55, 0.8].map((t) => <path key={t} d={`M${150 - hw * t * 0.5} ${ay + (by - ay) * t + 6}l6 -5M${150 + hw * t * 0.45} ${ay + (by - ay) * t + 2}l-6 -5`} stroke="#1d2a1a" strokeOpacity="0.35" strokeWidth="1.4" strokeLinecap="round" />)}
            </g>
          ))}
        </g>
        {/* garlands + fairy lights */}
        {GARLANDS.map((g, gi) => (
          <g key={gi}>
            <path d={g.d} className="ks-garland" fill="none" style={{ stroke: 'var(--rim)', animationDelay: `${0.25 + gi * 0.3}s` }} strokeWidth="2" strokeDasharray="3 2.5" strokeLinecap="round" />
            {g.lights.map(([x, y], i) => (
              <circle key={i} cx={x} cy={y} r="3.1" className="ks-light" style={{ fill: LIGHT_COLORS[(i + gi) % LIGHT_COLORS.length], animationDelay: `${((i * 7 + gi * 3) % 10) * 0.17}s` }} />
            ))}
          </g>
        ))}
        {/* the star */}
        <g ref={starRef} className="ks-star">
          <g className="ks-rays">
            {Array.from({ length: 12 }, (_, i) => (
              <path key={i} d="M150 30L147.5 -6L152.5 -6z" style={{ fill: 'var(--glow)' }} opacity="0.5" transform={`rotate(${i * 30} 150 30)`} />
            ))}
          </g>
          <path d={STAR} fill="url(#ks-gold)" stroke="#6b4a10" strokeWidth="1.6" strokeLinejoin="round" className="ks-star-body" />
          <path d={STAR} fill="none" strokeWidth="1.6" strokeDasharray="3 3" className="ks-star-ghost" style={{ stroke: 'var(--frame-text)' }} />
        </g>
      </svg>
      {items.slice(0, Math.min(placed, SLOTS.length)).map((it, i) => (
        <Hanging key={it.key} index={i} item={it} fly={!instant} originFor={originFor} onLand={onLand} />
      ))}
    </div>
  )
}

function Hanging({ index, item, fly, originFor, onLand }: { index: number; item: HangItem; fly: boolean; originFor?: KeepsakeTreeProps['originFor']; onLand?: KeepsakeTreeProps['onLand'] }) {
  const ref = useRef<HTMLDivElement>(null)
  const [x, y] = SLOTS[index]!
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !fly) return
    const from = originFor?.(item.player)
    const r = el.getBoundingClientRect()
    const dx = from ? from.x - (r.left + r.width / 2) : 0
    const dy = from ? from.y - (r.top + r.height / 2) : r.height * 3
    const anim = el.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(1.9) rotate(-28deg)`, opacity: 0 },
        { offset: 0.12, opacity: 1 },
        { offset: 0.62, transform: `translate(${dx * 0.32}px, ${dy * 0.32 - 70}px) scale(1.35) rotate(16deg)` },
        { offset: 0.88, transform: 'translate(0, 6px) scale(0.94) rotate(-4deg)' },
        { transform: 'translate(0, 0) scale(1) rotate(0deg)', opacity: 1 },
      ],
      { duration: 980, easing: 'cubic-bezier(.35,.7,.3,1)', fill: 'backwards' },
    )
    anim.onfinish = () => onLand?.(index, el)
    return () => anim.cancel()
    // fly exactly once, on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <div
      ref={ref}
      className="absolute"
      style={{ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%`, width: '10.5%', translate: '-50% -10%', zIndex: 2 + index }}
      title={`${item.username} · ${item.orn.title}`}
    >
      <div className="ks-swing" style={{ animationDelay: `${-(index * 0.37) % 3}s` }}>
        <OrnamentBauble orn={item.orn} label={`${item.username}: ${item.orn.title}`} className="block w-full drop-shadow-[0_3px_3px_rgba(0,0,0,0.45)]" />
        <span className="ks-name" aria-hidden style={{ animationDelay: `${(index * 0.53) % 3}s` }}>{item.username}</span>
      </div>
    </div>
  )
}
