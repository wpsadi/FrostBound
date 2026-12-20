'use client'
/**
 * Snowball Frolic HUD: a small "Frolic" pill (picker: teams or giant), a live scoreboard chip with countdown while a
 * round runs, and a gentle result card at the end. Never modal, never over stations; Escape closes the card/picker.
 */
import { useEffect, useRef, useState } from 'react'
import { useFrolic } from '@/lib/frolic'
import { useGame } from '@/lib/store'
import { send } from '@/lib/net'
import { useT } from '@/lib/i18n/client'

const TEAM_EMOJI = ['🏮', '❄️'] as const

export function FrolicHud() {
  const t = useT()
  const f = useFrolic((s) => s.f)
  const result = useFrolic((s) => s.result)
  const myPop = useFrolic((s) => s.myPop)
  const closeResult = useFrolic((s) => s.closeResult)
  const me = useGame((s) => s.user?.username)
  const [picker, setPicker] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const pickBtn = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!f) return
    const id = window.setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [f])
  useEffect(() => {
    if (!picker && !result) return
    const on = (e: KeyboardEvent) => { if (e.key === 'Escape') { setPicker(false); closeResult() } }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [picker, result, closeResult])
  useEffect(() => { if (f) setPicker(false) }, [f])

  const bottom = 'calc(var(--hud-b, 0.75rem) + var(--hud-act-h, 3.75rem) + 6.25rem)'
  const secs = f ? Math.max(0, Math.ceil((f.endsAt - now) / 1000)) : 0
  const start = (mode: 'teams' | 'giant') => { send({ t: 'frolic:start', mode }); setPicker(false) }
  const mine = me && f ? f.per[me] ?? 0 : 0
  const myTeam = me && f?.mode === 'teams' ? f.teams[me] : undefined
  const sr = f && (secs === 60 || secs === 30 || secs === 10) ? t('frolic.secsLeft', { n: secs }) : ''
  const chip = 'pointer-events-auto absolute left-1/2 z-[18] flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full bg-black/55 px-3 py-1 text-xs text-white backdrop-blur-sm'

  return (
    <>
      {!f && !picker && (
        <button ref={pickBtn} type="button" onClick={() => setPicker(true)} style={{ bottom }} className={`${chip} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white hover:bg-black/70 motion-reduce:transition-none`}>
          ⛄ {t('frolic.start')}
        </button>
      )}
      {!f && picker && (
        <div role="dialog" aria-label={t('frolic.pickTitle')} style={{ bottom }} className="pointer-events-auto absolute left-1/2 z-[19] w-[min(22rem,calc(100%-2rem))] -translate-x-1/2 rounded-2xl bg-slate-900/85 p-3 text-white shadow-xl backdrop-blur-md">
          <p className="mb-2 text-sm font-bold">{t('frolic.pickTitle')}</p>
          <div className="grid gap-2">
            <button autoFocus type="button" onClick={() => start('teams')} className="rounded-xl bg-white/10 p-2 text-left hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white">
              <b>🏮 {t('frolic.teams')}</b><span className="block text-xs opacity-80">{t('frolic.teamsHint')}</span>
            </button>
            <button type="button" onClick={() => start('giant')} className="rounded-xl bg-white/10 p-2 text-left hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white">
              <b>⛄ {t('frolic.giant')}</b><span className="block text-xs opacity-80">{t('frolic.giantHint')}</span>
            </button>
            <button type="button" onClick={() => setPicker(false)} className="rounded-xl p-1 text-xs opacity-80 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-white">{t('frolic.cancel')}</button>
          </div>
        </div>
      )}
      {f && (
        <div style={{ bottom }} className={chip}>
          <span className="tabular-nums font-bold" role="timer" aria-label={t('frolic.secsLeft', { n: secs })}>{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span>
          {f.mode === 'teams' ? (
            <span className="flex items-center gap-2 tabular-nums">
              <span className={myTeam === 0 ? 'font-bold underline' : ''}>🏮 {t('frolic.team0')} {f.score[0]}</span>
              <span className="opacity-60">·</span>
              <span className={myTeam === 1 ? 'font-bold underline' : ''}>❄️ {t('frolic.team1')} {f.score[1]}</span>
            </span>
          ) : (
            <span className="flex items-center gap-2 tabular-nums">
              ⛄ <span className="relative inline-block h-2 w-20 overflow-hidden rounded-full bg-white/25" aria-hidden><span className="absolute inset-y-0 left-0 bg-white transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${f.giant ? Math.round((f.giant.hp / f.giant.max) * 100) : 0}%` }} /></span>
              <span>{f.giant?.hp ?? 0}</span>
            </span>
          )}
          <span key={myPop} className={`tabular-nums opacity-80 ${myPop ? 'animate-[pulse_0.5s_ease-out_1] motion-reduce:animate-none' : ''}`}>{t('frolic.you', { n: mine })}{myPop && Date.now() - myPop < 700 ? ' +1' : ''}</span>
          <span className="sr-only" role="status" aria-live="polite">{sr}</span>
        </div>
      )}
      {result && !f && (
        <div role="dialog" aria-label={t('frolic.resultTitle')} style={{ bottom }} className="pointer-events-auto absolute left-1/2 z-[19] w-[min(22rem,calc(100%-2rem))] -translate-x-1/2 rounded-2xl bg-slate-900/90 p-4 text-center text-white shadow-xl backdrop-blur-md">
          <p className="text-base font-bold">{t('frolic.resultTitle')}</p>
          <p className="mt-1 text-sm">
            {result.mode === 'giant'
              ? t(result.winner === 'all' ? 'frolic.giantDown' : 'frolic.giantStands', { n: result.score[0] })
              : result.winner === 'tie' ? t('frolic.tie', { a: result.score[0], b: result.score[1] })
              : t('frolic.winTeams', { team: t(result.winner === 0 ? 'frolic.team0' : 'frolic.team1'), hi: Math.max(...result.score), lo: Math.min(...result.score) })}
          </p>
          {result.mvp && <p className="mt-1 text-sm">🌟 {t('frolic.mvp', { name: result.mvp.u, n: result.mvp.pts })}</p>}
          <p className="mt-1 text-xs opacity-75">{t('frolic.chronicled')}</p>
          <button autoFocus type="button" onClick={closeResult} className="mt-3 rounded-full bg-white/90 px-4 py-1 text-sm font-semibold text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">{t('frolic.close')}</button>
        </div>
      )}
    </>
  )
}
