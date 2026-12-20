'use client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { burst } from '@/components/ui/burst'
import { prefersReducedMotion } from '@/components/ui/a11y'
import { Portrait } from '@/components/game/hud/story/Portrait'
import { playerLook } from '@/components/game/hud/story/cast'
import { ceremonySfx } from './audio'
import { releaseStage, useCeremony, type UnmaskStage } from './store'
import { useT } from '@/lib/i18n/client'

/**
 * The Trickster unmask: a drumroll, the masked portrait spins, the paper mask pops off with confetti,
 * then a cheeky, kind line and the tells their forged notes carried (so everyone learns the trick).
 * The village does the same in the world (world2d/unmask.ts via useCeremony.unmask). Click / Enter continues.
 */
export function Unmask({ stage }: { stage: UnmaskStage }) {
  const tr = useT()
  const room = useGame((s) => s.room)
  const reduced = useMemo(() => prefersReducedMotion(), [])
  const [step, setStep] = useState<'spin' | 'pop'>(reduced ? 'pop' : 'spin')
  const face = useRef<HTMLDivElement>(null)
  const done = useRef(false)
  const member = room?.members.find((m) => m.username === stage.u)
  const spooky = room?.way.theme === 'dark'

  const pop = useCallback(() => {
    setStep('pop')
    useCeremony.setState({ unmask: { u: stage.u, at: Date.now() } })
    sfx.play('magic'); sfx.cheer('medium')
    ceremonySfx.warmChord(spooky)
    requestAnimationFrame(() => burst(face.current, { glyphs: ['🎊', '✦', '🎉', '❄', '★'], count: 18, spread: 120, size: 20 }))
  }, [stage.u, spooky])

  useEffect(() => {
    ceremonySfx.hush()
    sfx.play('drum', { volume: 0.6, pitch: 0.7 })
    const t = setTimeout(pop, reduced ? 200 : 1700)
    return () => clearTimeout(t)
  }, [pop, reduced])

  const finish = useCallback(() => {
    if (done.current) return
    done.current = true
    sfx.play('close')
    releaseStage()
  }, [])
  const skip = useCallback(() => { if (step === 'spin') pop(); else finish() }, [step, pop, finish])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Escape') return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      e.preventDefault(); e.stopImmediatePropagation(); skip()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [skip])

  if (!room) return null
  return (
    <div role="dialog" aria-modal="true" aria-label={`The Trickster was ${stage.u}`} onClick={skip}
      className="fbc-veil absolute inset-0 z-[55] flex cursor-pointer flex-col items-center justify-center gap-3 overflow-hidden px-4 text-center">
      <style>{`
        @keyframes fbu-spin { 0% { transform: rotateY(0) } 100% { transform: rotateY(1440deg) } }
        @keyframes fbu-mask { 0% { translate: 0 0; rotate: 0; opacity: 1 } 100% { translate: 140px -180px; rotate: 300deg; opacity: 0 } }
        .fbu-spin { animation: fbu-spin 1.7s cubic-bezier(.3,.1,.2,1) both; }
        .fbu-mask { position: absolute; inset: 18% 8% auto 8%; font-size: calc(var(--fs) * .55); line-height: 1; filter: drop-shadow(0 4px 6px rgba(0,0,0,.5)); }
        .fbu-mask[data-off="true"] { animation: fbu-mask .9s cubic-bezier(.2,.7,.3,1) forwards; }
        @media (prefers-reduced-motion: reduce) { .fbu-spin, .fbu-mask[data-off="true"] { animation: none; } .fbu-mask[data-off="true"] { opacity: 0; } }
      `}</style>
      <p className="gilded fbc-rise font-display text-[clamp(1.2rem,3.6vw,2.2rem)]">🎭 Who was {room.way.trickster.name}?</p>
      <div ref={face} className="relative" style={{ ['--fs' as string]: 'clamp(110px, 26vmin, 190px)' }}>
        <div className={step === 'spin' ? 'fbu-spin' : 'animate-pop'}>
          <Portrait look={playerLook(stage.u, member?.avatar)} size={160} label={step === 'pop' ? stage.u : 'A masked friend'} />
        </div>
        <span aria-hidden className="fbu-mask" data-off={step === 'pop'}>🎭</span>
      </div>
      {step === 'pop' && (
        <>
          <p className="fbc-rise font-display text-[clamp(1.4rem,4vw,2.4rem)] text-candle">{stage.u}!</p>
          <p className="fbc-rise max-w-xl font-display text-[clamp(.95rem,2.2vw,1.2rem)] italic" style={{ animationDelay: '.3s' }}>{stage.line}</p>
          {stage.tells.length > 0 && (
            <ul className="fbc-rise paper mt-1 max-w-md rotate-[-0.5deg] space-y-0.5 px-4 py-2 text-left text-sm" style={{ animationDelay: '.7s' }} aria-label={tr('a11y.tells')}>
              {stage.tells.map((t) => <li key={t}>🔎 {t}</li>)}
            </ul>
          )}
        </>
      )}
      <button type="button" onClick={(e) => { e.stopPropagation(); skip() }}
        className="absolute right-4 bottom-4 rounded-full bg-black/45 px-4 py-1.5 font-display text-sm text-frame-text opacity-80 hover:opacity-100">
        {step === 'pop' ? 'Read on ›' : 'Skip ›'}
      </button>
    </div>
  )
}
