'use client'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { prefersReducedMotion } from '@/components/ui/a11y'
import { ceremonySfx } from './audio'
import { releaseStage, type PageTurnStage } from './store'
import { useT } from '@/lib/i18n/client'

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V']

/**
 * Between days: the storybook itself. Yesterday's page (with the path your group chose pressed into it like a
 * flower) turns over, and dawn light spills onto the next chapter's title page. Then the morning's story begins.
 */
export function PageTurn({ stage }: { stage: PageTurnStage }) {
  const room = useGame((s) => s.room)
  const t = useT()
  const reduced = useMemo(() => prefersReducedMotion(), [])
  const done = useRef(false)
  const finish = useCallback(() => { if (done.current) return; done.current = true; releaseStage() }, [])

  useEffect(() => {
    const ts = [
      setTimeout(() => sfx.paper('flip', { volume: 0.9 }), reduced ? 50 : 450),
      setTimeout(() => { sfx.duck(2600, 0.4); ceremonySfx.dawnTurn() }, reduced ? 200 : 900),
      setTimeout(finish, reduced ? 1700 : 3200),
    ]
    return () => ts.forEach(clearTimeout)
  }, [finish, reduced])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Escape') return
      // typing in chat: leave the keys alone
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      // capture phase + stop: the chat box / world snowball never see this key
      e.preventDefault(); e.stopImmediatePropagation(); finish()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [finish])

  if (!room) return null
  const prev = room.way.days[stage.from - 1]
  const next = room.way.days[stage.to - 1]
  const chose = prev?.vote.options.find((o) => o.id === room.voteResults[String(stage.from)]?.optionId)
  const spooky = room.way.theme === 'dark'

  return (
    <div role="dialog" aria-modal="true" aria-label={next ? t('ceremony.pageTurn.aria', { day: stage.to, title: next.title }) : t('ceremony.dayN', { day: stage.to })} onClick={finish}
      className="fbc-veil absolute inset-0 z-[55] flex cursor-pointer items-center justify-center overflow-hidden p-4 phone-l:p-2">
      <div className="fbc-dawn" />
      <div className="fbc-book relative aspect-[1.55] w-[min(760px,calc(100vw-2rem),calc((100dvh-2.5rem)*1.55))]">
        {/* the new chapter, waiting underneath */}
        <div className="paper paper-bordered absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center phone-l:gap-1 phone-l:p-3">
          <span className="fbc-rise font-display text-sm tracking-[0.4em] uppercase opacity-70 phone-l:text-[10px]" style={{ animationDelay: reduced ? '0s' : '1.3s' }}>{t('ceremony.chapter', { n: ROMAN[stage.to] ?? stage.to })}</span>
          <h2 className="fbc-rise font-display text-[clamp(2rem,7vw,4rem)] leading-none" style={{ animationDelay: reduced ? '0s' : '1.45s' }}>{t('ceremony.dayN', { day: stage.to })}</h2>
          {next && <p className="fbc-rise font-display text-[clamp(1.1rem,3vw,1.9rem)] italic" style={{ animationDelay: reduced ? '0s' : '1.6s' }}>{next.title}</p>}
          {next && <p className="fbc-rise text-sm opacity-75 phone-l:text-xs" style={{ animationDelay: reduced ? '0s' : '1.75s' }}>{spooky ? '☾' : '☀'} {next.locationName}</p>}
          <span aria-hidden className="fbc-rise mt-2 text-xl tracking-[0.5em] text-[color:var(--ribbon)] phone-l:mt-0" style={{ animationDelay: reduced ? '0s' : '1.9s' }}>❦ ✦ ❦</span>
        </div>
        {/* yesterday's page, turning over */}
        {!reduced && (
          <div className="fbc-page">
            <div className="paper paper-bordered absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center phone-l:gap-1.5 phone-l:p-3">
              <span className="font-display text-sm tracking-[0.4em] uppercase opacity-70 phone-l:text-[10px]">{t('ceremony.chapter', { n: ROMAN[stage.from] ?? stage.from })}</span>
              <h2 className="font-display text-[clamp(1.6rem,5vw,3rem)] leading-none">{t('ceremony.dayN', { day: stage.from })}</h2>
              {prev && <p className="font-display text-lg italic opacity-80 phone-l:text-sm">{prev.title}</p>}
              {chose && <p className="max-w-md font-display text-[15px] phone-l:text-xs">🌿 <i>{t('ceremony.pageTurn.pressed')}</i> “{chose.label}”</p>}
              <span className="wax-seal mt-1" style={{ ['--seal' as string]: '46px', fontSize: 15 }} aria-hidden>✓</span>
            </div>
            <div className="fbc-page-shade" />
          </div>
        )}
      </div>
      <p className="absolute bottom-3 left-1/2 -translate-x-1/2 font-display text-sm text-frame-text/70 phone-l:bottom-[var(--fb-sb)] phone-l:text-xs">{t('ceremony.pageTurn.tapToBegin')}</p>
    </div>
  )
}
