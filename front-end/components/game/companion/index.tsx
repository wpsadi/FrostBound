'use client'
/**
 * Companion entry points (feature: "Play along with your AI agent").
 *
 *   <CompanionLayer/>              mount once in the in-game HUD: hosts the pairing dialog + the pet card
 *                                  (`fb:companion-card` {id}). Safe to mount more than once: only one renders.
 *   <CompanionMenuItem/>           a row for the HUD Menu (opens the dialog; closes the menu)
 *   <CompanionNudge where="lobby"/> one-time prompt card in the room lobby (inline; brings its own layer)
 *   <CompanionNudge where="day1"/>  one-time card on Day 1 (floats bottom-right above the Actions bar)
 *   openCompanionDialog()          open it from anywhere (or window event 'fb:companion-open')
 */
import { useEffect, useId, useState } from 'react'
import { create } from 'zustand'
import { useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { Button } from '@/components/ui/Button'
import { useHudUi } from '../hud/hudUi'
import dynamic from 'next/dynamic'
import { CompanionStyles } from './CompanionStyles'
import { PetPortrait } from './PetPortrait'
import { openCompanionDialog, refreshCompanionStatus, useCompanionUi } from './store'
import { useT } from '@/lib/i18n/client'

export { openCompanionDialog, pushCompanionAct, openCompanionCard, useCompanionFeed } from './store'
export { formatCompanionAct, COMPANION_LOG } from './feed'
export { PetPortrait } from './PetPortrait'
export { StationPetWork, PetStatusDock } from './work'
export type { CompanionPublic, CompanionAct, CompanionKind } from './types'

// the pairing dialog (~13 KB) and the pet card only download the first time they are opened
const CompanionDialog = dynamic(() => import('./CompanionDialog').then((m) => m.CompanionDialog), { ssr: false })
const CompanionCard = dynamic(() => import('./CompanionCard').then((m) => m.CompanionCard), { ssr: false })

// ---- singleton host: whichever CompanionLayer mounted first renders; the next takes over when it unmounts ----
const useHosts = create<{ ids: string[] }>(() => ({ ids: [] }))
export function CompanionLayer() {
  const id = useId()
  const first = useHosts((s) => s.ids[0] === id)
  const dialogOpen = useCompanionUi((s) => s.dialogOpen)
  const cardOpen = useCompanionUi((s) => s.cardId !== null)
  useEffect(() => {
    useHosts.setState((s) => ({ ids: [...s.ids, id] }))
    return () => useHosts.setState((s) => ({ ids: s.ids.filter((x) => x !== id) }))
  }, [id])
  if (!first) return null
  return <><CompanionStyles />{dialogOpen && <CompanionDialog />}{cardOpen && <CompanionCard />}</>
}

/** HUD Menu row, styled like the menu's own rows. */
export function CompanionMenuItem() {
  const tr = useT()
  const paired = useCompanionUi((s) => !!s.status?.paired)
  const connected = useCompanionUi((s) => !!s.status?.connected)
  useEffect(() => { void refreshCompanionStatus() }, [])
  return (
    <button type="button" onClick={() => { sfx.play('tick', { volume: 0.4 }); useHudUi.getState().setMenu(false); openCompanionDialog() }}
      className="hud-menu-row hud-menu-row-btn flex min-h-[3rem] w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[15px] font-bold ring-1 ring-[var(--glow)]/50">
      <span aria-hidden className="grid w-7 shrink-0 place-items-center text-2xl leading-none">🐾</span>
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{paired ? tr('companion.menu.paired') : tr('companion.menu.bring')}</span>
      {paired && <span className="rounded-full bg-[var(--wax)] px-2 py-0.5 text-xs font-bold text-[var(--wax-text)]">{connected ? tr('companion.menu.on') : tr('companion.menu.pairedBadge')}</span>}
    </button>
  )
}

const nudgeKey = (where: string, uid: number | string) => `fb.companion.nudge.v1.${where}.${uid}`

/** One-time, dismissible prompt card ("lobby" inline / "day1" floating). Stored per user in localStorage. */
export function CompanionNudge({ where, className = '' }: { where: 'lobby' | 'day1'; className?: string }) {
  const tr = useT()
  const uid = useGame((s) => s.user?.id ?? s.room?.you.userId)
  const status = useGame((s) => s.room?.status)
  const day = useGame((s) => s.room?.day)
  const paired = useCompanionUi((s) => !!s.status?.paired)
  const checked = useCompanionUi((s) => s.status !== null)
  const [hidden, setHidden] = useState(true)
  useEffect(() => {
    if (uid == null) return
    let seen = false
    try { seen = localStorage.getItem(nudgeKey(where, uid)) === '1' } catch { /* private mode: show it, just won't remember */ }
    setHidden(seen)
    if (!seen) void refreshCompanionStatus()
  }, [uid, where])
  const dismiss = () => {
    setHidden(true)
    try { if (uid != null) localStorage.setItem(nudgeKey(where, uid), '1') } catch { /* ignore */ }
  }
  const relevant = where === 'lobby' ? status === 'lobby' : status === 'playing' && day === 1
  const menuOpen = useHudUi((s) => s.menuOpen)
  const show = !hidden && relevant && checked && !paired && !(where === 'day1' && menuOpen)
  const floating = where === 'day1'
  return (
    <>
      <CompanionLayer />
      {show && <CompanionStyles />}
      {show && <aside aria-label={tr('companion.menu.bring')}
        className={`fbc-nudge frame pointer-events-auto flex items-center gap-3 p-3 ${floating ? 'fixed z-30 w-[19rem] phone-l:w-[16rem] phone-l:p-2' : 'w-full'} ${className}`}
        style={floating ? { right: 'var(--hud-r, .75rem)', bottom: 'calc(var(--hud-b, .75rem) + var(--hud-act-h, 3.75rem) + 1rem)' } : undefined}>
        <div className="relative flex shrink-0 -space-x-4" aria-hidden>
          <PetPortrait kind="claude" size={floating ? 48 : 56} />
          <PetPortrait kind="chatgpt" size={floating ? 48 : 56} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-display text-[15px] leading-tight">{tr('companion.nudge.title')}</p>
          <p className="text-[11px] leading-snug text-frame-text/75">{tr('companion.nudge.body')}</p>
          <div className="mt-1.5 flex items-center gap-2">
            <Button size="sm" sparkle={{ glyphs: ['🐾', '✦'], count: 7 }} onClick={() => { dismiss(); openCompanionDialog() }}>{tr('companion.nudge.bring')}</Button>
            <button type="button" className="btn-ghost text-xs font-semibold" onClick={() => { sfx.play('tick', { volume: 0.4 }); dismiss() }}>{tr('voice.invite.notNow')}</button>
          </div>
        </div>
      </aside>}
    </>
  )
}
