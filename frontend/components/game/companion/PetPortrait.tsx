'use client'
/**
 * Hand-drawn SVG portraits of the companion pets: Claude's orange dog and ChatGPT's white cat.
 * Each wears a knitted scarf and idles (breathing bob, blinks, ear flick / tail wag). Animations live in
 * CompanionStyles (prefix `fbc-`); reduced motion collapses them to the resting pose.
 */
import type { CompanionKind } from './types'
import { useT } from '@/lib/i18n/client'

export function PetPortrait({ kind, size = 96, state, className }: { kind: CompanionKind; size?: number; state?: string; className?: string }) {
  const tr = useT()
  const sleepy = state === 'napping' || state === 'paused'
  const thinking = state === 'thinking'
  return (
    <svg viewBox="0 0 120 120" width={size} height={size} className={`fbc-pet ${className ?? ''}`} data-sleepy={sleepy || undefined} role="img"
      aria-label={tr(kind === 'claude' ? 'companion.portrait.claude' : 'companion.portrait.chatgpt')}>
      <defs>
        <radialGradient id={`fbc-bg-${kind}`} cx="50%" cy="38%" r="70%">
          <stop offset="0" stopColor={kind === 'claude' ? '#ffe3b8' : '#dff3ff'} />
          <stop offset="1" stopColor={kind === 'claude' ? '#c9733a' : '#5f86a8'} />
        </radialGradient>
      </defs>
      <circle cx="60" cy="60" r="58" fill={`url(#fbc-bg-${kind})`} />
      {/* drifting snow behind */}
      <g className="fbc-snow" fill="#fff" opacity=".85">
        <circle cx="18" cy="20" r="1.6" /><circle cx="96" cy="14" r="1.2" /><circle cx="104" cy="44" r="1.8" /><circle cx="12" cy="58" r="1.2" />
      </g>
      <g className="fbc-bob">{kind === 'claude' ? <Dog /> : <Cat />}</g>
      {thinking && (
        <g className="fbc-think" fill="#fff">
          <circle cx="92" cy="30" r="3" /><circle cx="100" cy="22" r="4" /><circle cx="110" cy="12" r="5" />
        </g>
      )}
      {sleepy && <text x="86" y="34" fontSize="14" fill="#fff" className="fbc-zzz" fontFamily="var(--font-display)">z</text>}
    </svg>
  )
}

function Dog() {
  return (
    <g>
      {/* tail peeking up behind the shoulder */}
      <path className="fbc-wag" d="M92 96 q16 -10 12 -30" stroke="#d9772f" strokeWidth="9" strokeLinecap="round" fill="none" />
      {/* body + scarf */}
      <path d="M30 120 q2 -30 30 -32 q28 2 30 32z" fill="#e0843a" />
      <path d="M36 92 q24 12 48 0 l-2 10 q-22 10 -44 0z" fill="#c8323f" />
      <path d="M70 98 l6 18 l-8 1 l-4 -16z" fill="#a82533" />
      <path d="M38 95 h44 M40 99 h40" stroke="#f3d3a0" strokeWidth="1.2" strokeDasharray="2 3" opacity=".7" />
      {/* head */}
      <ellipse cx="60" cy="58" rx="30" ry="27" fill="#e8913f" />
      {/* floppy ears */}
      <path className="fbc-ear-l" d="M34 44 q-14 6 -10 30 q8 4 14 -6z" fill="#b85f22" />
      <path className="fbc-ear-r" d="M86 44 q14 6 10 30 q-8 4 -14 -6z" fill="#b85f22" />
      {/* forehead blaze + muzzle */}
      <path d="M60 34 q-5 10 -3 22 h6 q2 -12 -3 -22z" fill="#f7cf9c" />
      <ellipse cx="60" cy="70" rx="16" ry="12" fill="#f9d9ad" />
      <ellipse cx="60" cy="63" rx="6" ry="4.4" fill="#3a2415" />
      <ellipse cx="58.4" cy="61.8" rx="1.6" ry="1" fill="#fff" opacity=".7" />
      <path d="M60 67 v4 M60 71 q-5 4 -9 1 M60 71 q5 4 9 1" stroke="#3a2415" strokeWidth="1.8" strokeLinecap="round" fill="none" />
      <path className="fbc-tongue" d="M57 73 q3 8 6 0z" fill="#ef6f7d" />
      {/* eyes */}
      <g className="fbc-blink">
        <circle cx="48" cy="52" r="3.8" fill="#2a1a10" /><circle cx="72" cy="52" r="3.8" fill="#2a1a10" />
        <circle cx="49.2" cy="50.6" r="1.2" fill="#fff" /><circle cx="73.2" cy="50.6" r="1.2" fill="#fff" />
      </g>
      <g className="fbc-closed" stroke="#2a1a10" strokeWidth="2" strokeLinecap="round" fill="none">
        <path d="M44 52 q4 3 8 0" /><path d="M68 52 q4 3 8 0" />
      </g>
      <circle cx="42" cy="64" r="4" fill="#ff9e8a" opacity=".45" /><circle cx="78" cy="64" r="4" fill="#ff9e8a" opacity=".45" />
      {/* a snowflake caught on the head */}
      <path d="M66 33 l4 4 M70 33 l-4 4 M68 32 v6" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" />
    </g>
  )
}

function Cat() {
  return (
    <g>
      <path className="fbc-wag" d="M90 112 q22 -4 16 -26 q-3 -8 -9 -4" stroke="#f4f1ea" strokeWidth="8" strokeLinecap="round" fill="none" />
      <path d="M32 120 q2 -30 28 -32 q26 2 28 32z" fill="#f4f1ea" />
      <path d="M37 92 q23 11 46 0 l-2 10 q-21 10 -42 0z" fill="#1f8a86" />
      <path d="M48 98 l-6 18 l8 1 l4 -16z" fill="#16706d" />
      <path d="M39 95 h42 M41 99 h38" stroke="#bff0e8" strokeWidth="1.2" strokeDasharray="2 3" opacity=".7" />
      {/* ears */}
      <g className="fbc-ear-l"><path d="M34 50 l2 -26 l20 14z" fill="#f7f5f0" /><path d="M38 44 l1.5 -13 l10 8z" fill="#f5b7c4" /></g>
      <g className="fbc-ear-r"><path d="M86 50 l-2 -26 l-20 14z" fill="#f7f5f0" /><path d="M82 44 l-1.5 -13 l-10 8z" fill="#f5b7c4" /></g>
      <ellipse cx="60" cy="60" rx="29" ry="25" fill="#fbfaf6" />
      <ellipse cx="60" cy="60" rx="29" ry="25" fill="none" stroke="#d9dde3" strokeWidth="1" />
      {/* eyes: big frost-green almonds */}
      <g className="fbc-blink">
        <ellipse cx="48" cy="56" rx="5" ry="6" fill="#6cc4a4" /><ellipse cx="72" cy="56" rx="5" ry="6" fill="#6cc4a4" />
        <ellipse cx="48" cy="56.5" rx="1.8" ry="5" fill="#16302a" /><ellipse cx="72" cy="56.5" rx="1.8" ry="5" fill="#16302a" />
        <circle cx="49.6" cy="53.4" r="1.3" fill="#fff" /><circle cx="73.6" cy="53.4" r="1.3" fill="#fff" />
      </g>
      <g className="fbc-closed" stroke="#16302a" strokeWidth="2" strokeLinecap="round" fill="none">
        <path d="M43 57 q5 3 10 0" /><path d="M67 57 q5 3 10 0" />
      </g>
      <path d="M57 66 h6 l-3 3.4z" fill="#f08aa0" />
      <path d="M60 69.4 v2.4 M60 71.8 q-4 3.4 -7 0.6 M60 71.8 q4 3.4 7 0.6" stroke="#8a6f74" strokeWidth="1.5" strokeLinecap="round" fill="none" />
      <g stroke="#b8bcc6" strokeWidth="1" strokeLinecap="round">
        <path d="M44 68 l-16 -2 M44 71 l-15 3" /><path d="M76 68 l16 -2 M76 71 l15 3" />
      </g>
      <circle cx="42" cy="66" r="4" fill="#ffb3c4" opacity=".4" /><circle cx="78" cy="66" r="4" fill="#ffb3c4" opacity=".4" />
      <path d="M54 37 l4 4 M58 37 l-4 4 M56 36 v6" stroke="#9fc6e6" strokeWidth="1.3" strokeLinecap="round" />
    </g>
  )
}
