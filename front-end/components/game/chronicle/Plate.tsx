'use client'
/**
 * A storybook "plate": a small hand-drawn-looking SVG vignette for one day of the tale,
 * composed from the day's zone (cottage / market / forest / lake / tower / hall), its ambience
 * (morning … aurora / fog / blizzard) and the tale's mood (cosy = warm windows & fairy lights,
 * spooky = moonlight, a friendly ghost and cobwebs). Deterministic per (day, zone) so print = screen.
 * Animated bits (snow, flicker, ghost bob) carry `cb-anim` and stop for reduced motion / print.
 */
import type { ReactNode } from 'react'
import type { Mood } from './model'
import { useT } from '@/lib/i18n/client'

const W = 400
const H = 190
const GROUND = 150

function rng(seed: string) {
  let a = 2166136261
  for (let i = 0; i < seed.length; i++) a = Math.imul(a ^ seed.charCodeAt(i), 16777619)
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Sky = { top: string; bottom: string; dark: boolean }
const SKIES: Record<Mood, Record<string, Sky>> = {
  cosy: {
    morning: { top: '#8fc3ef', bottom: '#ffe2c4', dark: false },
    afternoon: { top: '#7fb4e6', bottom: '#eaf4ff', dark: false },
    dusk: { top: '#3a2f6b', bottom: '#f39a6b', dark: true },
    night: { top: '#0e1738', bottom: '#33467e', dark: true },
    blizzard: { top: '#8e9db3', bottom: '#dfe6ee', dark: false },
    aurora: { top: '#0b1630', bottom: '#1f3d5a', dark: true },
    fog: { top: '#aeb8c4', bottom: '#eceff2', dark: false },
  },
  spooky: {
    morning: { top: '#4f5f8c', bottom: '#c9c3e6', dark: false },
    afternoon: { top: '#46557f', bottom: '#b5bfe0', dark: false },
    dusk: { top: '#1d1540', bottom: '#7a4f8c', dark: true },
    night: { top: '#05070f', bottom: '#1a1f3d', dark: true },
    blizzard: { top: '#353c51', bottom: '#8f97ad', dark: true },
    aurora: { top: '#030712', bottom: '#14263a', dark: true },
    fog: { top: '#252a3a', bottom: '#6f7590', dark: true },
  },
}

type Ink = Record<'body' | 'roof' | 'far' | 'snow' | 'shade' | 'win' | 'trunk' | 'pine', string>
const INK: Record<Mood, Ink> = { cosy: { body: '#5b3426', roof: '#8c2f39', far: '#7d8fb3', snow: '#fbfcff', shade: '#d6def0', win: '#ffcf6b', trunk: '#4a2e22', pine: '#2f5d4a' },
  spooky: { body: '#2a2340', roof: '#3d2f63', far: '#4d5577', snow: '#dfe5f5', shade: '#9fa9c7', win: '#8ff5e0', trunk: '#1d1830', pine: '#1f3340' } }

function Window({ x, y, w = 10, h = 12, ink, flick }: { x: number; y: number; w?: number; h?: number; ink: Ink; flick?: boolean }) {
  return (
    <g>
      <circle cx={x + w / 2} cy={y + h / 2} r={w * 1.5} fill={ink.win} opacity={0.22} className={flick ? 'cb-anim cb-flicker' : undefined} />
      <rect x={x} y={y} width={w} height={h} rx={1.5} fill={ink.win} />
      <path d={`M${x + w / 2} ${y}V${y + h}M${x} ${y + h / 2}H${x + w}`} stroke={ink.body} strokeWidth={1} />
    </g>
  )
}

function House({ x, w, h, ink, r, smoke = true }: { x: number; w: number; h: number; ink: Ink; r: () => number; smoke?: boolean }) {
  const top = GROUND - h
  const roofH = w * 0.45
  const cx = x + w * 0.68
  return (
    <g>
      <rect x={cx} y={top - roofH * 0.7} width={w * 0.13} height={roofH * 0.7} fill={ink.body} />
      {smoke && [0, 1, 2].map((i) => (
        <circle key={i} className="cb-anim cb-smoke" style={{ animationDelay: `${i * -1.3}s` }} cx={cx + w * 0.07 + i * 4} cy={top - roofH * 0.8 - 8 - i * 9} r={3 + i * 2} fill={ink.shade} opacity={0.5 - i * 0.12} />
      ))}
      <rect x={x} y={top} width={w} height={h} fill={ink.body} />
      <polygon points={`${x - 5},${top + 1} ${x + w / 2},${top - roofH} ${x + w + 5},${top + 1}`} fill={ink.roof} />
      <path d={`M${x - 5} ${top + 1}L${x + w / 2} ${top - roofH}L${x + w + 5} ${top + 1}`} stroke={ink.snow} strokeWidth={4} fill="none" strokeLinejoin="round" strokeLinecap="round" />
      <Window x={x + w * 0.16} y={top + h * 0.28} ink={ink} flick={r() > 0.5} />
      <rect x={x + w * 0.58} y={top + h * 0.42} width={w * 0.22} height={h * 0.58} rx={3} fill={ink.roof} />
      <circle cx={x + w * 0.69} cy={top + h * 0.55} r={3.2} fill="none" stroke="#4f8a5b" strokeWidth={2} />
    </g>
  )
}

function Pine({ x, h, ink, base = GROUND }: { x: number; h: number; ink: Ink; base?: number }) {
  return (
    <g>
      <rect x={x - 2} y={base - h * 0.14} width={4} height={h * 0.14} fill={ink.trunk} />
      {[0, 1, 2].map((i) => {
        const t = base - h + i * h * 0.24
        const hw = h * (0.2 + i * 0.09)
        const b = t + h * 0.4
        return (
          <g key={i}>
            <polygon points={`${x - hw},${b} ${x},${t} ${x + hw},${b}`} fill={ink.pine} />
            <polygon points={`${x - hw * 0.35},${t + h * 0.13} ${x},${t} ${x + hw * 0.35},${t + h * 0.13}`} fill={ink.snow} opacity={0.85} />
          </g>
        )
      })}
    </g>
  )
}

function zone(z: string, ink: Ink, mood: Mood, r: () => number): ReactNode {
  switch (z) {
    case 'market':
      return (
        <g>
          {[30, 120, 210, 300].map((x, i) => {
            const stripe = i % 2 ? '#c9473f' : '#2f6b4f'
            return (
              <g key={x}>
                <rect x={x} y={GROUND - 34} width={70} height={34} fill={ink.body} />
                <rect x={x + 10} y={GROUND - 24} width={50} height={10} fill={mood === 'spooky' ? '#3a3358' : '#e8c48a'} />
                <path d={`M${x - 6} ${GROUND - 34}h82l-6 -16h-70z`} fill={mood === 'spooky' ? '#4b3d75' : stripe} />
                {[0, 1, 2, 3].map((k) => <path key={k} d={`M${x + 4 + k * 18} ${GROUND - 50}h9l-2 16h-9z`} fill={ink.snow} opacity={0.75} />)}
                <path d={`M${x - 6} ${GROUND - 34}q41 10 82 0`} stroke={ink.snow} strokeWidth={3} fill="none" />
              </g>
            )
          })}
          <path d="M0 52 Q100 82 200 60 T400 58" stroke={ink.body} strokeWidth={1.2} fill="none" />
          {Array.from({ length: 18 }, (_, i) => {
            const x = 10 + i * 22
            const y = 52 + Math.sin((i / 17) * Math.PI * 2) * 9 + 9
            const c = mood === 'spooky' ? (i % 2 ? '#8ff5e0' : '#c7a6ff') : ['#ff5a5f', '#ffd166', '#6bdc8b', '#6ec8ff'][i % 4]
            return <circle key={i} cx={x} cy={y} r={2.6} fill={c} className="cb-anim cb-twinkle" style={{ animationDelay: `${(i % 5) * 0.3}s` }} />
          })}
        </g>
      )
    case 'forest':
      return (
        <g>
          {Array.from({ length: 9 }, (_, i) => <Pine key={`b${i}`} x={i * 50 + r() * 20} h={60 + r() * 30} ink={{ ...ink, pine: ink.far }} base={GROUND - 6} />)}
          {Array.from({ length: 7 }, (_, i) => <Pine key={`f${i}`} x={20 + i * 60 + r() * 24} h={80 + r() * 40} ink={ink} />)}
          {[150, 200, 250].map((x, i) => (
            <g key={x}>
              <rect x={x - 1} y={GROUND - 22 + i * 4} width={2} height={22 - i * 4} fill={ink.trunk} />
              <circle cx={x} cy={GROUND - 24 + i * 4} r={9} fill={ink.win} opacity={0.25} className="cb-anim cb-flicker" />
              <rect x={x - 3.5} y={GROUND - 29 + i * 4} width={7} height={8} rx={2} fill={ink.win} />
            </g>
          ))}
        </g>
      )
    case 'lake':
      return (
        <g>
          <Pine x={30} h={80} ink={ink} /><Pine x={60} h={60} ink={ink} /><Pine x={370} h={90} ink={ink} />
          <ellipse cx={210} cy={GROUND + 14} rx={150} ry={20} fill={mood === 'spooky' ? '#9fb4d9' : '#cfe8f7'} />
          <ellipse cx={210} cy={GROUND + 14} rx={150} ry={20} fill="none" stroke={ink.snow} strokeWidth={3} />
          <path d="M120 162 q40 -10 80 2 t80 -2 M150 170 q30 6 60 -2" stroke="#ffffff" strokeWidth={1.2} fill="none" opacity={0.8} />
          <rect x={300} y={GROUND + 2} width={44} height={4} fill={ink.trunk} />
          {[304, 318, 332].map((x) => <rect key={x} x={x} y={GROUND + 4} width={2.5} height={10} fill={ink.trunk} />)}
        </g>
      )
    case 'tower':
      return (
        <g>
          <House x={40} w={60} h={34} ink={ink} r={r} />
          <House x={290} w={70} h={40} ink={ink} r={r} smoke={false} />
          <rect x={175} y={GROUND - 90} width={50} height={90} fill={ink.body} />
          <polygon points={`168,${GROUND - 89} 200,${GROUND - 128} 232,${GROUND - 89}`} fill={ink.roof} />
          <path d={`M168 ${GROUND - 89}L200 ${GROUND - 128}L232 ${GROUND - 89}`} stroke={ink.snow} strokeWidth={4} fill="none" strokeLinejoin="round" />
          <circle cx={200} cy={GROUND - 64} r={15} fill={ink.win} />
          <circle cx={200} cy={GROUND - 64} r={24} fill={ink.win} opacity={0.2} className="cb-anim cb-flicker" />
          <path d={`M200 ${GROUND - 64}v-10M200 ${GROUND - 64}l7 4`} stroke={ink.body} strokeWidth={2} strokeLinecap="round" />
          <path d={`M193 ${GROUND}v-22a7 7 0 0 1 14 0v22z`} fill={ink.roof} />
          <path d="M200 -6 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3z" transform={`translate(0 ${GROUND - 145})`} fill={mood === 'spooky' ? '#b9f3ea' : '#ffd58a'} />
        </g>
      )
    case 'hall':
      return (
        <g>
          <rect x={90} y={GROUND - 70} width={220} height={70} fill={ink.body} />
          <polygon points={`80,${GROUND - 69} 200,${GROUND - 118} 320,${GROUND - 69}`} fill={ink.roof} />
          <path d={`M80 ${GROUND - 69}L200 ${GROUND - 118}L320 ${GROUND - 69}`} stroke={ink.snow} strokeWidth={4} fill="none" strokeLinejoin="round" />
          {[110, 145, 240, 275].map((x) => (
            <g key={x}>
              <circle cx={x + 7} cy={GROUND - 40} r={16} fill={ink.win} opacity={0.18} className="cb-anim cb-flicker" />
              <path d={`M${x} ${GROUND - 22}v-26a7 7 0 0 1 14 0v26z`} fill={ink.win} />
            </g>
          ))}
          <path d={`M186 ${GROUND}v-34a14 14 0 0 1 28 0v34z`} fill={ink.roof} />
          <circle cx={200} cy={GROUND - 86} r={9} fill="none" stroke="#4f8a5b" strokeWidth={4} />
          <path d={`M196 ${GROUND - 79}l4 6 4 -6`} fill="#c9473f" />
          <Pine x={50} h={70} ink={ink} /><Pine x={350} h={76} ink={ink} />
        </g>
      )
    case 'cottage':
    default:
      return (
        <g>
          <Pine x={36} h={74} ink={ink} />
          <House x={120} w={92} h={52} ink={ink} r={r} />
          <House x={250} w={64} h={38} ink={ink} r={r} smoke={false} />
          <Pine x={360} h={84} ink={ink} />
          <g transform={`translate(226 ${GROUND - 26})`}>
            <path d="M0 26 v-18 M8 26 v-18" stroke={ink.trunk} strokeWidth={2} />
            <circle cx={4} cy={-2} r={10} fill={ink.snow} /><circle cx={4} cy={14} r={13} fill={ink.snow} />
            <circle cx={1} cy={-4} r={1.2} fill="#222" /><circle cx={7} cy={-4} r={1.2} fill="#222" />
            <path d="M4 -1 l6 2 -6 1z" fill="#ff8a3d" />
            <path d="M-4 5 h16" stroke="#c9473f" strokeWidth={3} strokeLinecap="round" />
          </g>
        </g>
      )
  }
}

export function Plate({ day, zone: z, ambience, mood, className = '' }: { day: number; zone: string; ambience: string; mood: Mood; className?: string }) {
  const t = useT()
  const r = rng(`${day}:${z}:${ambience}:${mood}`)
  const sky = SKIES[mood][ambience] ?? SKIES[mood].dusk!
  const ink = INK[mood]
  const id = `cbp${day}`
  const stars = sky.dark ? Array.from({ length: 26 }, () => ({ x: r() * W, y: r() * 90, s: 0.5 + r() * 1.2, o: 0.4 + r() * 0.6 })) : []
  const flakes = Array.from({ length: ambience === 'blizzard' ? 40 : 22 }, () => ({ x: r() * W, y: r() * H, s: 0.8 + r() * 1.8, d: 5 + r() * 6, delay: -r() * 10 }))
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={`cb-plate-svg ${className}`} role="img" aria-label={t('chronicle.plateAria', { day, zone: z, ambience })} preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={sky.top} /><stop offset="1" stopColor={sky.bottom} /></linearGradient>
        <radialGradient id={`${id}g`}><stop offset="0" stopColor="#fff" stopOpacity={0.55} /><stop offset="1" stopColor="#fff" stopOpacity={0} /></radialGradient>
        <linearGradient id={`${id}a`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#5fffc1" stopOpacity={0} /><stop offset="0.3" stopColor="#5fffc1" stopOpacity={0.55} />
          <stop offset="0.7" stopColor={mood === 'spooky' ? '#b98cff' : '#ff8ad8'} stopOpacity={0.45} /><stop offset="1" stopColor="#5fffc1" stopOpacity={0} />
        </linearGradient>
      </defs>
      <rect width={W} height={H} fill={`url(#${id}s)`} />
      {stars.map((s, i) => <circle key={i} cx={s.x} cy={s.y} r={s.s} fill="#fff" opacity={s.o} />)}
      {ambience === 'aurora' && (
        <g className="cb-anim cb-aurora">
          <path d="M-20 60 C 80 10, 160 70, 240 30 S 380 40, 420 20 L420 50 C 360 70, 300 50, 240 70 S 80 50, -20 90Z" fill={`url(#${id}a)`} />
          <path d="M-20 40 C 100 0, 200 50, 300 20 S 400 30, 420 10 L420 26 C 340 50, 260 30, 180 52 S 40 40, -20 60Z" fill={`url(#${id}a)`} opacity={0.6} />
        </g>
      )}
      {/* sun / moon */}
      {sky.dark ? (
        <g>
          <circle cx={330} cy={42} r={40} fill={`url(#${id}g)`} />
          {mood === 'spooky'
            ? <circle cx={330} cy={42} r={17} fill="#eef4ff" />
            : <path d="M330 26a16 16 0 1 0 14 22a13 13 0 0 1 -14 -22z" fill="#fff1d0" />}
        </g>
      ) : ambience !== 'fog' && ambience !== 'blizzard' ? (
        <g><circle cx={70} cy={44} r={44} fill={`url(#${id}g)`} /><circle cx={70} cy={44} r={15} fill="#fff6d8" /></g>
      ) : null}
      {mood === 'spooky' && sky.dark && (
        <g fill="#0b0a16">
          {[[290, 30, 1], [365, 68, 0.7]].map(([bx, by, k]) => (
            <path key={bx} className="cb-anim cb-bob" d={`M${bx} ${by} q${-5 * k} ${-6 * k} ${-11 * k} ${-2 * k} q${3 * k} ${2 * k} ${2 * k} ${5 * k} q${4 * k} ${-3 * k} ${9 * k} ${-3 * k} q${5 * k} 0 ${9 * k} ${3 * k} q0 ${-3 * k} ${2 * k} ${-5 * k} q${-6 * k} ${-4 * k} ${-11 * k} ${2 * k}z`} />
          ))}
        </g>
      )}
      {/* distant hills */}
      <path d={`M0 ${GROUND - 20} C 80 ${GROUND - 50}, 150 ${GROUND - 30}, 220 ${GROUND - 44} S 360 ${GROUND - 30}, 400 ${GROUND - 46} V ${H} H 0Z`} fill={ink.far} opacity={0.55} />
      {zone(z, ink, mood, r)}
      {/* snow ground */}
      <path d={`M0 ${GROUND} C 90 ${GROUND - 6}, 180 ${GROUND + 6}, 280 ${GROUND - 2} S 380 ${GROUND + 2}, 400 ${GROUND} V ${H} H 0Z`} fill={ink.snow} />
      <path d={`M0 ${GROUND + 18} C 120 ${GROUND + 12}, 240 ${GROUND + 24}, 400 ${GROUND + 16} V ${H} H 0Z`} fill={ink.shade} opacity={0.5} />
      {/* footprints of the friends, wandering through */}
      {Array.from({ length: 9 }, (_, i) => (
        <ellipse key={i} cx={40 + i * 36 + (i % 2) * 6} cy={GROUND + 10 + (i % 2) * 5} rx={3} ry={1.6} fill={ink.shade} />
      ))}
      {mood === 'spooky' && (
        <g className="cb-anim cb-ghost">
          <path d="M60 120 q0 -22 16 -22 q16 0 16 22 v16 l-5 -4 -5 4 -6 -4 -6 4 -5 -4 -5 4z" fill="#f4f1ff" opacity={0.92} />
          <circle cx={71} cy={116} r={2} fill="#221a3a" /><circle cx={81} cy={116} r={2} fill="#221a3a" />
          <ellipse cx={76} cy={123} rx={2.4} ry={1.6} fill="#221a3a" opacity={0.6} />
        </g>
      )}
      {mood === 'spooky' && (
        <g stroke="#e9e4ff" strokeWidth={0.7} fill="none" opacity={0.55}>
          <path d="M0 0 L46 34 M0 0 L22 46 M0 0 L52 10 M10 7 Q 14 16 6 22 M22 16 Q 30 30 12 36 M34 25 Q 40 14 46 8" />
        </g>
      )}
      {ambience === 'fog' && (
        <g className="cb-anim cb-drift">
          <rect x={-40} y={GROUND - 34} width={480} height={18} rx={9} fill="#fff" opacity={0.35} />
          <rect x={-20} y={GROUND - 4} width={460} height={14} rx={7} fill="#fff" opacity={0.3} />
        </g>
      )}
      {ambience === 'blizzard' && (
        <g stroke="#fff" strokeWidth={1} opacity={0.45}>
          {Array.from({ length: 24 }, (_, i) => { const x = r() * W, y = r() * H; return <path key={i} d={`M${x} ${y} l-14 6`} /> })}
        </g>
      )}
      <g fill="#fff">
        {flakes.map((f, i) => (
          <circle key={i} className="cb-anim cb-fall" cx={f.x} cy={f.y} r={f.s} opacity={0.85} style={{ animationDuration: `${f.d}s`, animationDelay: `${f.delay}s` }} />
        ))}
      </g>
    </svg>
  )
}
