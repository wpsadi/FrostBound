'use client'
import { useState } from 'react'
import { useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { burst } from '@/components/ui/burst'
import { enterLandscape, fullscreenSupported } from './fullscreen'
import { useT } from '@/lib/i18n/client'

const NO_MEMBERS: never[] = []
// deterministic "random" snow so every render is the same
const FLAKES = Array.from({ length: 22 }, (_, i) => ({
  left: (i * 37) % 92 + 4,
  delay: -((i * 53) % 70) / 10,
  dur: 4.5 + ((i * 29) % 30) / 10,
  size: 2 + ((i * 17) % 4),
  drift: ((i * 13) % 9) - 4,
}))

/**
 * Portrait phones on the game route: the village sits inside a snow globe while a little phone inside it
 * turns sideways (and its screen lights up with the village). The game keeps running underneath
 * (socket, store, cutscene queue) — it is only hidden. Lifts the instant the phone is rotated.
 */
export function RotateGate() {
  const tr = useT()
  const room = useGame((s) => s.room)
  const members = useGame((s) => s.room?.members ?? NO_MEMBERS)
  const me = useGame((s) => s.room?.you.username)
  const [shake, setShake] = useState(0)
  const [canFs] = useState(() => fullscreenSupported())
  const day = room ? room.way.days[room.day - 1] : undefined
  const friends = members.filter((m) => m.online && m.username !== me)

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="fb-rotate-title" className="fb-rotate fixed inset-0 z-[90] flex flex-col items-center justify-center overflow-hidden px-6 text-center">
      <div aria-hidden className="fb-rotate-sky" />
      <button
        type="button"
        aria-label={tr('a11y.shakeGlobe')}
        onClick={(e) => {
          setShake((n) => n + 1)
          sfx.play('chime', { volume: 0.5 })
          burst(e.currentTarget, { glyphs: ['❄', '✦', '❅', '✧'], count: 10, spread: 90 })
          try { navigator.vibrate?.([12, 40, 12]) } catch { /* no haptics */ }
        }}
        className="fb-globe-wrap relative"
      >
        <div key={shake} className={`fb-globe ${shake ? 'fb-globe-shake' : ''}`}>
          <div className="fb-globe-snowfield" aria-hidden>
            {FLAKES.map((f, i) => (
              <span key={i} className="fb-flake" style={{ left: `${f.left}%`, width: f.size, height: f.size, animationDelay: `${f.delay}s`, animationDuration: `${shake ? f.dur / 3 : f.dur}s`, ['--drift' as string]: `${f.drift * 3}px` }} />
            ))}
          </div>
          <svg className="fb-globe-scene" viewBox="0 0 120 120" aria-hidden>
            {/* snowy hills + pines inside the globe */}
            <path d="M0 96 Q30 84 60 92 T120 90 V120 H0Z" fill="#eaf3f8" opacity=".95" />
            <path d="M0 102 Q40 94 72 100 T120 98 V120 H0Z" fill="#cfe1ec" />
            {[[14, 90], [24, 94], [98, 88], [108, 93]].map(([x, y], i) => (
              <g key={i} transform={`translate(${x} ${y})`}>
                <path d="M0 -14 L6 -2 H-6Z M0 -9 L7 2 H-7Z" fill="#2f5d46" />
                <path d="M0 -14 L3 -8 H-3Z" fill="#fff" opacity=".85" />
              </g>
            ))}
            {/* the little phone that turns sideways */}
            <g className="fb-phone">
              <rect x="42" y="24" width="36" height="66" rx="7" fill="#1c1410" stroke="var(--rim, #e5b454)" strokeWidth="1.6" />
              <rect x="45.5" y="30" width="29" height="54" rx="2.5" fill="#0b1530" />
              <circle cx="60" cy="27" r="1" fill="#555" />
              <g className="fb-phone-arrow">
                <path d="M53 57 a7 7 0 1 1 7 7" fill="none" stroke="var(--glow, #ffd68a)" strokeWidth="2" strokeLinecap="round" />
                <path d="M60 60.5 l0 7 l-4.5 -3.5z" fill="var(--glow, #ffd68a)" />
              </g>
            </g>
            {/* what the screen shows once sideways: the village wakes up */}
            <g className="fb-phone-scene">
              <rect x="31" y="45.5" width="58" height="29" rx="2.5" fill="#14244a" />
              <circle cx="80" cy="51" r="3" fill="#fff6d8" />
              <path d="M31 69 Q50 63 70 67 T89 66 V74.5 H31Z" fill="#eaf3f8" />
              <path d="M40 68 v-6 l5 -4 l5 4 v6z" fill="#7a4a2a" />
              <path d="M39 62.4 l6 -5 l6 5" fill="none" stroke="#fff" strokeWidth="1.4" />
              <rect className="fb-window" x="43.6" y="63" width="2.8" height="2.8" fill="#ffd68a" />
              <path d="M58 67 v-5 l4 -3.4 l4 3.4 v5z" fill="#8c3b2e" />
              <rect className="fb-window fb-window-2" x="60.6" y="62.6" width="2.6" height="2.6" fill="#ffd68a" />
              <path d="M75 68 l3 -8 l3 8z" fill="#2f5d46" />
              <circle cx="52" cy="66" r="1.2" fill="#e5b454" />
              <circle cx="69" cy="66" r="1.2" fill="#b8323f" />
            </g>
          </svg>
          <span aria-hidden className="fb-globe-shine" />
        </div>
        <div aria-hidden className="fb-globe-base">
          <span className="fb-globe-plate">Frostbound</span>
        </div>
      </button>

      <h1 id="fb-rotate-title" className="gilded relative mt-7 font-display text-[1.9rem] leading-tight">Turn your phone sideways</h1>
      <p className="relative mt-1 font-display text-lg text-frost/85 italic">…to step into the village.</p>

      {room && (
        <div className="relative mt-5 flex flex-col items-center gap-2 text-sm text-frost/75">
          {friends.length > 0 && (
            <span className="flex -space-x-2" aria-hidden>
              {friends.slice(0, 6).map((m) => (
                <span key={m.userId} className="portrait size-8 text-xs" style={{ background: m.avatar.body }}>{m.username[0]?.toUpperCase()}</span>
              ))}
            </span>
          )}
          <span>
            {friends.length === 0 ? 'The village is waiting for you' : friends.length === 1 ? `${friends[0]!.username} is waiting` : `${friends.length} friends are waiting`}
            {day ? <> at <b className="text-candle">{day.locationName}</b></> : null}
          </span>
        </div>
      )}

      {canFs ? (
        <button type="button" onClick={() => { sfx.play('whoosh'); enterLandscape() }} className="btn-primary relative mt-6 px-6 py-3 text-base font-bold">
          ⤢ Go full screen &amp; sideways
        </button>
      ) : (
        <p className="relative mt-6 max-w-xs text-xs leading-relaxed text-frost/55">Nothing happening? Swipe the rotation lock off in Control Centre, then turn your phone.</p>
      )}
      <p className="relative mt-3 text-[11px] text-frost/45">Your friends can still see you while you turn.</p>
    </div>
  )
}
