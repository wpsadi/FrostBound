'use client'
/**
 * "Halfway there, together!" — when the group meter passes 25/50/75% of its win target, a garland is strung
 * across the whole screen with every friend's portrait hanging from it like an ornament, fairy lights
 * twinkling between them, and a gold ribbon with the line. A rising bell arpeggio rings it in.
 */
import { useEffect, useState } from 'react'
import { useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { burst } from '@/components/ui/burst'
import { prefersReducedMotion } from '@/components/ui/a11y'
import { Portrait } from '../story/Portrait'
import { playerLook } from '../story/cast'
import { useSocial } from './socialStore'
import { useT } from '@/lib/i18n/client'

const SHOW_MS = 4800
const NO_MEMBERS: never[] = []
/** sag of the garland (px) at x ∈ [0,1] — a soft parabola */
const sag = (x: number, depth: number) => depth * (1 - (2 * x - 1) ** 2)

export function GarlandBanner() {
  const t = useT()
  const ms = useSocial((s) => s.milestone)
  const members = useGame((s) => s.room?.members ?? NO_MEMBERS)
  const palette = useGame((s) => s.room?.way.palette)
  const meterName = useGame((s) => s.room?.way.meter.name ?? '')
  const [leaving, setLeaving] = useState(false)

  useEffect(() => {
    if (!ms) return
    setLeaving(false)
    // ring it in: a little rising peal that climbs higher with each quarter
    const base = ms.frac === 0.25 ? 0 : ms.frac === 0.5 ? 2 : 4
    const sounds = [0, 2, 4, 7].map((d, i) => setTimeout(() => sfx.note(base + d, 'bells', 0.35), i * 120))
    sounds.push(setTimeout(() => sfx.cheer(ms.frac === 0.75 ? 'medium' : 'small', { volume: 0.7 }), 420))
    const pop = setTimeout(() => {
      document.querySelectorAll<HTMLElement>('[data-garland-orn]').forEach((el, i) => setTimeout(() => burst(el, { glyphs: ['✦', '❄', '✧'], count: 5, spread: 26, size: 12 }), i * 90))
    }, 500)
    const out = setTimeout(() => setLeaving(true), SHOW_MS - 600)
    const done = setTimeout(() => useSocial.setState((s) => (s.milestone?.id === ms.id ? { milestone: null } : s)), SHOW_MS)
    return () => { sounds.forEach(clearTimeout); clearTimeout(pop); clearTimeout(out); clearTimeout(done) }
  }, [ms])

  if (!ms) return null
  const still = prefersReducedMotion()
  const n = members.length
  const glow = palette?.glow ?? '#ffd68a'
  const accent = palette?.accent ?? '#d23a46'
  // fairy-light bulbs strung between the portraits
  const bulbs = Array.from({ length: 13 }, (_, i) => (i + 0.5) / 13)

  return (
    <div
      key={ms.id}
      aria-hidden
      className={`pointer-events-none absolute inset-x-[calc(var(--hud-side-w)+var(--hud-l)+var(--hud-gap))] top-[calc(var(--hud-t)+var(--hud-story-h)+0.25rem)] z-30 h-52 [--sag:64px] transition-opacity duration-500 phone-l:h-28 phone-l:[--sag:40px] ${leaving ? 'opacity-0' : 'opacity-100'}`}
    >
      <div className={`absolute inset-0 ${still ? '' : 'animate-note-in'}`} style={{ ['--tilt' as string]: '0deg' }}>
        {/* the garland itself: a sagging rope of pine with a glow under it */}
        <svg className="absolute inset-x-0 top-0 h-16 w-full overflow-visible phone-l:h-10" viewBox="0 0 100 20" preserveAspectRatio="none">
          <path d="M -2 0 Q 50 40 102 0" fill="none" stroke={glow} strokeOpacity="0.35" strokeWidth="5" vectorEffect="non-scaling-stroke" style={{ filter: 'blur(6px)' }} />
          <path d="M -2 0 Q 50 40 102 0" fill="none" stroke="var(--rope-1)" strokeWidth="9" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          <path d="M -2 0 Q 50 40 102 0" fill="none" stroke="var(--rope-2)" strokeWidth="4" strokeDasharray="2 5" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {/* fairy lights: y follows the same curve (Q-bezier, control at 40 → peak sag = the svg's full height = --sag) */}
        {bulbs.map((x, i) => (
          <span key={i} className={`absolute size-2 -translate-x-1/2 rounded-full ${still ? '' : 'animate-flicker'}`}
            style={{ left: `${x * 100}%`, top: `calc(var(--sag) * ${sag(x, 1).toFixed(3)} + 2px)`, background: i % 3 === 0 ? glow : i % 3 === 1 ? accent : 'var(--bulb-3)', boxShadow: `0 0 8px 2px ${i % 3 === 0 ? glow : i % 3 === 1 ? accent : 'var(--bulb-3)'}`, animationDelay: `${-i * 0.37}s` }} />
        ))}
        {/* every friend, hung on the garland like an ornament */}
        {members.map((m, i) => {
          const x = (i + 1) / (n + 1)
          return (
            <span key={m.userId} data-garland-orn className="absolute -translate-x-1/2" style={{ left: `${x * 100}%`, top: `calc(var(--sag) * ${sag(x, 1).toFixed(3)} - 2px)` }}>
              <span className={`flex flex-col items-center ${still ? '' : 'animate-swing'}`} style={{ transformOrigin: '50% 0', animationDelay: `${-i * 0.7}s` }}>
                <span className="h-3 w-px bg-[var(--twine)] phone-l:h-1.5" />
                <span style={{ opacity: m.online ? 1 : 0.6, filter: m.online ? `drop-shadow(0 0 10px ${glow})` : 'grayscale(.5)' }}>
                  <Portrait look={playerLook(m.username, m.avatar)} size={52} className="phone-l:size-8! phone-l:[&>svg]:size-full" />
                </span>
                <span className="mt-0.5 max-w-20 truncate rounded-full bg-black/45 px-1.5 text-[10px] font-bold text-white phone-l:hidden">{m.username}</span>
              </span>
            </span>
          )
        })}
      </div>
      {/* the line, on a gold ribbon hanging at the low point */}
      <div className="absolute top-[8.9rem] left-1/2 -translate-x-1/2 phone-l:top-[5.1rem]">
        <div className={`banner banner-gold font-display text-xl whitespace-nowrap phone-l:text-sm ${still ? '' : 'animate-pop [animation-delay:250ms]'}`}>
          <span aria-hidden>✨</span> {ms.text} <span aria-hidden>✨</span>
        </div>
        <div className="mt-1 text-center text-[11px] font-bold tracking-[0.18em] text-white/90 uppercase [text-shadow:0_1px_3px_rgba(0,0,0,.8)] phone-l:hidden">
          {t('social.ofTheWay', { meter: meterName, pct: Math.round(ms.frac * 100) })}
        </div>
      </div>
    </div>
  )
}
