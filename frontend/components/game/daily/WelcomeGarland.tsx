'use client'
/**
 * "🎉 Ivy has arrived at Hearthpine — say hello!" — when a friend joins mid-tale and first steps into the
 * village (server `welcome`), everyone already here sees a little garland swing down with the newcomer's
 * portrait hanging from it, a bell peal, and a one-tap 👋 (an emote over your head, so they see it too).
 */
import { useEffect, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
import { send } from '@/lib/net'
import { sfx } from '@/lib/audio/sfx'
import { burst } from '@/components/ui/burst'
import { Portrait } from '../hud/story/Portrait'
import { playerLook } from '../hud/story/cast'
import { DailyStyles } from './DailyStyles'
import { useT } from '@/lib/i18n/client'

const SHOW_MS = 9000

export function WelcomeGarland() {
  const t = useT()
  const welcome = useGame((s) => s.welcome)
  const member = useGame((s) => (welcome ? s.room?.members.find((m) => m.username === welcome.u) : undefined))
  const placeName = useGame((s) => s.room?.way.setting?.name)
  const place = placeName || t('daily.welcome.theVillage')
  const playing = useGame((s) => s.room?.status === 'playing')
  const [waved, setWaved] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const orn = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!welcome) return
    setWaved(false); setLeaving(false)
    const notes = [0, 4, 7, 12].map((d, i) => setTimeout(() => sfx.note(d, 'bells', 0.35), 300 + i * 130))
    const pop = setTimeout(() => burst(orn.current, { glyphs: ['✦', '❄', '🎉'], count: 10, spread: 46 }), 900)
    const out = setTimeout(() => setLeaving(true), SHOW_MS - 500)
    const done = setTimeout(() => useGame.setState((s) => (s.welcome?.at === welcome.at ? { welcome: null } : s)), SHOW_MS)
    return () => { notes.forEach(clearTimeout); clearTimeout(pop); clearTimeout(out); clearTimeout(done) }
  }, [welcome])

  if (!welcome || !playing) return null
  const wave = (el: HTMLElement) => {
    if (waved) return
    setWaved(true)
    sfx.play('pop')
    burst(el, { glyphs: ['👋', '✦'], count: 6, spread: 30 })
    send({ t: 'emote', emoji: '👋' })
  }

  return (
    <div role="status" className={`pointer-events-none absolute inset-x-0 top-[6.5rem] z-30 flex justify-center px-4 transition-opacity duration-500 max-md:top-[9.5rem] phone-l:top-[calc(var(--fb-st)+2.4rem)] ${leaving ? 'opacity-0' : 'opacity-100'}`}>
      <DailyStyles />
      <div className="fbd-swing-in relative flex flex-col items-center">
        {/* the garland: a pine rope with the newcomer hanging from it like an ornament */}
        <svg aria-hidden className="h-6 w-72 max-w-[80vw] overflow-visible" viewBox="0 0 100 10" preserveAspectRatio="none">
          <path d="M0 0 Q50 14 100 0" fill="none" stroke="#2f6b3f" strokeWidth="4" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          {[12, 30, 50, 70, 88].map((x, i) => <circle key={x} cx={x} cy={x === 50 ? 7 : 4 + (i % 2)} r="1.6" fill={i % 2 ? '#ffd166' : '#ef476f'} className="animate-flicker" />)}
        </svg>
        <span ref={orn} className="-mt-2"><Portrait look={playerLook(welcome.u, member?.avatar)} size={56} label={t('daily.welcome.portrait', { name: welcome.u })} /></span>
        <div className="pointer-events-auto mt-1.5 flex items-center gap-2 rounded-full frame px-3 py-1.5 text-sm font-bold shadow-lg">
          <span className="max-w-[60vw] truncate">{t('daily.welcome.arrived', { name: welcome.u, place })}</span>
          <button type="button" onClick={(e) => wave(e.currentTarget)} disabled={waved} aria-label={t('daily.welcome.wave', { name: welcome.u })} className="chip px-2 py-0.5 text-base disabled:opacity-60">{waved ? '✓' : '👋'}</button>
        </div>
      </div>
    </div>
  )
}
