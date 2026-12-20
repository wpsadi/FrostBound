'use client'
import type { AvatarLook } from '@/lib/game/protocol'
import { useT } from '@/lib/i18n/client'
import s from './scene/chibi.module.css'

/**
 * A hand-drawn SVG chibi of the player's winter look — no WebGL. Used in the lobby wardrobe,
 * the header badge and the room-lobby lanterns. `hopKey` changes → a happy little hop.
 */
export function AvatarPreview({ look, name, size = 160, hopKey, headOnly = false, className = '' }: {
  look: AvatarLook
  name?: string
  size?: number
  hopKey?: string | number
  headOnly?: boolean
  className?: string
}) {
  const t = useT()
  const vb = headOnly ? '18 0 84 92' : '0 0 120 152'
  const coat = look.body
  const trim = look.accent
  return (
    <svg viewBox={vb} width={size} height={headOnly ? size * (92 / 84) : size * (152 / 120)} className={`${s.svg} ${className}`} role="img" aria-label={name ? t('wardrobe.avatar.named', { name }) : t('wardrobe.avatar.default')}>
      {!headOnly && <ellipse cx={60} cy={146} rx={30} ry={5} fill="rgba(0,0,0,0.25)" />}
      <g key={hopKey} className={hopKey !== undefined ? s.hop : undefined}>
        <g className={s.bob}>
          {!headOnly && (
            <>
              {/* boots */}
              <ellipse cx={48} cy={141} rx={10} ry={6} fill="#3b2418" />
              <ellipse cx={72} cy={141} rx={10} ry={6} fill="#3b2418" />
              {/* coat */}
              <path d="M34 88 Q60 76 86 88 L94 132 Q60 142 26 132 Z" fill={coat} />
              <path d="M34 88 Q60 76 86 88 L88 96 Q60 86 32 96 Z" fill="rgba(255,255,255,0.18)" />
              <path d="M26 132 Q60 142 94 132 L95 137 Q60 148 25 137 Z" fill={trim} />
              <line x1={60} y1={88} x2={60} y2={138} stroke="rgba(0,0,0,0.18)" strokeWidth={1.5} />
              {[100, 112, 124].map((y) => <circle key={y} cx={60} cy={y} r={2.4} fill={trim} stroke="rgba(0,0,0,0.25)" strokeWidth={0.6} />)}
              {/* arms + mittens */}
              <path d="M34 92 Q22 104 24 120" stroke={coat} strokeWidth={11} strokeLinecap="round" fill="none" />
              <path d="M86 92 Q98 104 96 120" stroke={coat} strokeWidth={11} strokeLinecap="round" fill="none" />
              <circle cx={24} cy={122} r={6.5} fill={trim} stroke="rgba(0,0,0,0.2)" />
              <circle cx={96} cy={122} r={6.5} fill={trim} stroke="rgba(0,0,0,0.2)" />
            </>
          )}
          {/* scarf (behind head bottom) */}
          {look.scarf && (
            <>
              {!headOnly && <path className={s.tail} d="M70 86 q4 14 -2 30 l9 1 q5 -16 0 -31 Z" fill={trim} stroke="rgba(0,0,0,0.15)" />}
              <rect x={36} y={78} width={48} height={11} rx={5.5} fill={trim} stroke="rgba(0,0,0,0.18)" />
              <path d="M44 79 v9 M52 79 v9 M68 79 v9 M76 79 v9" stroke="rgba(255,255,255,0.35)" strokeWidth={2} />
            </>
          )}
          {/* head */}
          <circle cx={60} cy={52} r={29} fill="#f7d4b8" />
          <ellipse cx={46} cy={62} rx={5.5} ry={3.5} fill="#f19a9a" opacity={0.6} />
          <ellipse cx={74} cy={62} rx={5.5} ry={3.5} fill="#f19a9a" opacity={0.6} />
          <g className={s.eyes}>
            <ellipse cx={50} cy={54} rx={3.2} ry={4.2} fill="#2a1a14" />
            <ellipse cx={70} cy={54} rx={3.2} ry={4.2} fill="#2a1a14" />
            <circle cx={51.2} cy={52.4} r={1.1} fill="#fff" />
            <circle cx={71.2} cy={52.4} r={1.1} fill="#fff" />
          </g>
          <path d="M55 64 Q60 69 65 64" stroke="#7a3b2c" strokeWidth={2} strokeLinecap="round" fill="none" />
          <circle className={s.breath} cx={70} cy={68} r={3} />
          <Hat look={look} />
        </g>
      </g>
    </svg>
  )
}

export function Hat({ look }: { look: AvatarLook }) {
  const c = look.body
  const a = look.accent
  switch (look.hat) {
    case 'beanie':
      return (
        <g>
          <path d="M31 46 Q32 16 60 16 Q88 16 89 46 Z" fill={c} />
          <path d="M44 20 v24 M52 17 v27 M60 16 v28 M68 17 v27 M76 20 v24" stroke="rgba(0,0,0,0.12)" strokeWidth={2} />
          <rect x={29} y={40} width={62} height={10} rx={5} fill={a} stroke="rgba(0,0,0,0.15)" />
          <circle cx={60} cy={13} r={7} fill={a} />
        </g>
      )
    case 'santa':
      return (
        <g>
          <path d="M32 42 Q40 10 66 12 Q86 14 96 36 L84 34 Q76 22 66 24 L88 42 Z" fill="#c8323e" />
          <rect x={29} y={38} width={62} height={10} rx={5} fill="#fff" />
          <circle cx={96} cy={38} r={6.5} fill="#fff" />
        </g>
      )
    case 'antlers':
      return (
        <g stroke="#8a5a34" strokeWidth={4} strokeLinecap="round" fill="none">
          <path d="M44 28 Q38 14 32 6 M38 16 Q30 16 26 12 M36 11 Q36 4 40 0" />
          <path d="M76 28 Q82 14 88 6 M82 16 Q90 16 94 12 M84 11 Q84 4 80 0" />
          <circle cx={60} cy={59} r={3.6} fill="#e23d3d" stroke="none" />
        </g>
      )
    case 'top-hat':
      return (
        <g>
          <rect x={30} y={30} width={60} height={7} rx={3.5} fill="#1d1a22" />
          <rect x={41} y={2} width={38} height={30} rx={3} fill="#1d1a22" />
          <rect x={41} y={22} width={38} height={6} fill={a} />
          <path d="M72 24 l6 -4 l-1 7 Z" fill="#3c8a4d" />
        </g>
      )
    case 'earmuffs':
      return (
        <g>
          <path d="M33 46 Q33 18 60 18 Q87 18 87 46" stroke="#55402f" strokeWidth={4} fill="none" />
          <circle cx={32} cy={50} r={9} fill={a} stroke="rgba(0,0,0,0.15)" />
          <circle cx={88} cy={50} r={9} fill={a} stroke="rgba(0,0,0,0.15)" />
        </g>
      )
    case 'crown':
      return (
        <g>
          <path d="M38 34 L40 14 L50 26 L60 10 L70 26 L80 14 L82 34 Z" fill="#f2c14e" stroke="#a87a1c" strokeWidth={1.5} />
          <circle cx={60} cy={26} r={3} fill="#d63a5a" />
          <circle cx={47} cy={29} r={2} fill="#4bb3e0" />
          <circle cx={73} cy={29} r={2} fill="#4bb3e0" />
        </g>
      )
    default:
      return <path d="M34 44 Q36 22 60 22 Q84 22 86 44 Q74 32 60 34 Q46 32 34 44 Z" fill="#6b4226" />
  }
}
