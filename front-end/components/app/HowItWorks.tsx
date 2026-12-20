'use client'
import { useId, type ReactNode } from 'react'
import { useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'
import f from './scene/front.module.css'

/**
 * "How it works" in three papercut beats. Pure SVG, no state, no JS animation: the tags sway via a
 * compositor-only CSS rotate. `hanging` = three paper tags dangling under the login sign on strings;
 * `inline` = a compact row for short landscape phones, where the sign already fills the height.
 */
const BEATS: { key: string; text: DictKey; art: (sh: string) => ReactNode }[] = [
  { key: 'globe', text: 'howto.globe', art: (sh) => <GlobeArt sh={sh} /> },
  { key: 'days', text: 'howto.days', art: (sh) => <DaysArt sh={sh} /> },
  { key: 'fire', text: 'howto.fire', art: (sh) => <FireArt sh={sh} /> },
]

export function HowItWorks({ variant = 'hanging', className = '' }: { variant?: 'hanging' | 'inline'; className?: string }) {
  const t = useT()
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const sh = `fb-cut-${id}`
  const defs = (
    <svg width={0} height={0} className="pointer-events-none absolute" aria-hidden focusable="false">
      <defs>
        {/* the papercut lift: every layer casts a crisp, slightly warm shadow onto the one below */}
        <filter id={sh} x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx={0.9} dy={1.3} stdDeviation={0.25} floodColor="#2a1608" floodOpacity={0.42} />
        </filter>
      </defs>
    </svg>
  )
  if (variant === 'inline') {
    return (
      <>{defs}<ol className={`${f.beatRow} ${className}`} aria-label={t('howto.label')}>
        {BEATS.map((b, i) => (
          <li key={b.key} className={f.beatInline}>
            <span className={f.beatNum} aria-hidden>{i + 1}</span>
            <svg viewBox="0 0 64 56" className={f.beatArtSm} aria-hidden>{b.art(sh)}</svg>
            <span>{t(b.text)}</span>
          </li>
        ))}
      </ol></>
    )
  }
  return (
    <>{defs}<ol className={`${f.tags} ${className}`} aria-label={t('howto.label')}>
      {BEATS.map((b, i) => (
        <li key={b.key} className={f.tagWrap} style={{ ['--d' as string]: `${-i * 1.3}s`, ['--tilt' as string]: `${[-1.6, 1.1, -0.8][i]}deg` }}>
          <span className={f.string} aria-hidden />
          <div className={f.tag}>
            <span className={f.tagNum} aria-hidden>{i + 1}</span>
            <svg viewBox="0 0 64 56" className={f.beatArt} aria-hidden>{b.art(sh)}</svg>
            <p className={f.tagText}>{t(b.text)}</p>
          </div>
        </li>
      ))}
    </ol></>
  )
}

// ---------- art: flat paper layers, each lifted with the shared drop-shadow filter ----------

function GlobeArt({ sh }: { sh: string }) {
  const fl = `url(#${sh})`
  return (
    <g>
      {/* stand */}
      <path filter={fl} d="M17 47 L47 47 L43 39 L21 39 Z" fill="#7a4a2c" />
      <rect filter={fl} x={14} y={46} width={36} height={5} rx={2} fill="#5a3420" />
      <rect x={24} y={41.5} width={16} height={2.4} rx={1.2} fill="#e5b454" />
      {/* glass */}
      <circle filter={fl} cx={32} cy={23} r={18} fill="#cfe6ee" />
      <path d="M14.4 26 Q32 33 49.6 26 A18 18 0 0 1 14.4 26 Z" fill="#f7fbff" />
      {/* the tale inside: a tiny curled scroll + a pine */}
      <path filter={fl} d="M22 14 l5 -1.6 l0 13 l-5 1.6 Z" fill="#2f5d46" />
      <g filter={fl}>
        <rect x={26} y={15} width={15} height={11} rx={1} fill="#f2e3c2" />
        <circle cx={26} cy={15.2} r={1.8} fill="#e6d0a1" />
        <circle cx={41} cy={25.8} r={1.8} fill="#e6d0a1" />
      </g>
      <path d="M29 18.5 h9 M29 21 h7 M29 23.5 h8" stroke="#b98f55" strokeWidth={1} strokeLinecap="round" />
      {/* swirling snow + a highlight */}
      {[[19, 12], [44, 15], [37, 9], [20, 22], [46, 22], [31, 8]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i % 2 ? 1 : 1.4} fill="#fff" />)}
      <path d="M21 10 Q25 6 30 6" stroke="#fff" strokeWidth={1.6} strokeLinecap="round" fill="none" opacity={0.85} />
    </g>
  )
}

function DaysArt({ sh }: { sh: string }) {
  const fl = `url(#${sh})`
  // five little day-stars in an arc over three lit cottages (the day's stations)
  const stars = [[12, 15], [22, 9], [32, 7], [42, 9], [52, 15]]
  return (
    <g>
      {stars.map(([x, y], i) => (
        <path key={i} filter={fl} transform={`translate(${x} ${y}) scale(${i === 2 ? 1.15 : 0.9})`}
          d="M0 -4 L1.1 -1.2 L4 -1.2 L1.7 0.6 L2.5 3.5 L0 1.8 L-2.5 3.5 L-1.7 0.6 L-4 -1.2 L-1.1 -1.2 Z" fill={i < 2 ? '#ffd68a' : '#f2e3c2'} />
      ))}
      {/* snowy ground */}
      <path filter={fl} d="M2 50 Q18 44 32 47 Q46 50 62 45 L62 56 L2 56 Z" fill="#f7fbff" />
      {([[8, '#b8323f'], [25, '#2f5d46'], [42, '#7a4a2c']] as const).map(([x, c], i) => (
        <g key={i} filter={fl} transform={`translate(${x} ${i === 1 ? 26 : 30})`}>
          <rect x={1} y={8} width={14} height={13} fill={c} />
          <path d="M-1 9 L8 0 L17 9 Z" fill="#f7fbff" />
          <rect x={5} y={12} width={6} height={5} rx={0.8} fill="#ffd68a" />
          <path d="M8 12 v5 M5 14.5 h6" stroke={c} strokeWidth={0.8} />
        </g>
      ))}
    </g>
  )
}

function FireArt({ sh }: { sh: string }) {
  const fl = `url(#${sh})`
  return (
    <g>
      {/* a villager's speech bubble */}
      <g filter={fl}>
        <path d="M4 6 h22 a3 3 0 0 1 3 3 v9 a3 3 0 0 1 -3 3 h-13 l-5 4 l1 -4 h-5 a3 3 0 0 1 -3 -3 v-9 a3 3 0 0 1 3 -3 Z" fill="#f7fbff" />
      </g>
      {[10, 15, 20].map((x) => <circle key={x} cx={x} cy={13.5} r={1.5} fill="#5a3420" />)}
      {/* a raised mitten: "I vote this way!" */}
      <g filter={fl} transform="translate(46 3) rotate(12)">
        <path d="M2 18 L2 8 Q2 2 7 2 Q12 2 12 8 L12 18 Z" fill="#b8323f" />
        <path d="M2 11 Q-2 10 -1.5 6 Q-1 3.5 2 5" fill="#b8323f" />
        <rect x={1} y={16.5} width={12} height={4} rx={1.4} fill="#f2e3c2" />
      </g>
      {/* bonfire */}
      <path filter={fl} d="M18 50 L46 42 M18 42 L46 50" stroke="#6b4226" strokeWidth={5} strokeLinecap="round" />
      <path filter={fl} d="M32 18 Q41 30 40 38 Q39 46 32 46 Q25 46 24 38 Q23 31 29 26 Q29 31 32 32 Q30 24 32 18 Z" fill="#e8673c" />
      <path d="M32 29 Q37 35 36.5 40 Q36 44 32 44 Q28 44 27.8 40 Q27.6 36 31 33 Q31 36 33 36.5 Q31.5 32 32 29 Z" fill="#ffc96b" />
      {[[20, 24], [44, 28], [38, 15]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={1} fill="#ffd68a" />)}
    </g>
  )
}
