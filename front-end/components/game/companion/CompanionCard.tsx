'use client'
/**
 * The little pet card: opens on the window event `fb:companion-card` {id} (the world dispatches it when the
 * owner taps their pet). Portrait, state, last 5 actions (from `companion:act`), Pause/Resume, "Let it vote", Unpair.
 */
import { useEffect, useState } from 'react'
import { useGame } from '@/lib/store'
import { send } from '@/lib/net'
import { sfx } from '@/lib/audio/sfx'
import { Button, IconButton } from '@/components/ui/Button'
import { IconClose } from '@/components/ui/icons'
import { PetPortrait } from './PetPortrait'
import { Layer, Switch } from './bits'
import { ago, formatCompanionAct } from './feed'
import { PET, petStatus } from './types'
import { useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'
import { NO_ACTS, closeCompanionCard, openCompanionDialog, refreshCompanionStatus, unpairCompanion, updateCompanionSettings, useCompanionUi } from './store'

const STATE_LABEL: Record<string, DictKey> = {
  idle: 'companion.card.state.idle', thinking: 'companion.card.state.thinking', acting: 'companion.card.state.acting', paused: 'companion.card.state.paused', offline: 'companion.card.state.offline',
  walking: 'companion.card.state.walking', solving: 'companion.card.state.solving', napping: 'companion.card.state.paused', disconnected: 'companion.card.state.offline',
}

export function CompanionCard() {
  const id = useCompanionUi((s) => s.cardId)
  if (!id) return null
  return <Layer><CardBody id={id} /></Layer>
}

function CardBody({ id }: { id: string }) {
  const tr = useT()
  const c = useGame((s) => s.companions[id])
  const room = useGame((s) => s.room)
  const acts = useCompanionUi((s) => s.acts[id] ?? NO_ACTS)
  const status = useCompanionUi((s) => s.status)
  const me = useGame((s) => s.room?.you.username ?? s.user?.username)
  const queued = useCompanionUi((s) => Object.values(s.msgState).some((m) => m.s === 'queued' && m.pet === id))
  const [say, setSay] = useState('')
  const [, tick] = useState(0)
  const [busy, setBusy] = useState(false)
  useEffect(() => { void refreshCompanionStatus(); const t = setInterval(() => tick((n) => n + 1), 15000); return () => clearInterval(t) }, [])
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); closeCompanionCard() } }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [])

  const kind = c?.kind ?? status?.kind ?? 'claude'
  const name = c?.name || status?.name || PET[kind].defaultName
  const paused = c?.paused ?? !!status?.paused
  const canVote = c?.canVote ?? !!status?.canVote
  const connected = c?.connected ?? !!status?.connected
  const talk = c?.talk ?? !!status?.talk
  const listenFriends = c?.listenFriends ?? !!status?.listenFriends
  const mine = !c || c.owner === me
  const state: string = c ? petStatus({ ...c, paused, connected }) : paused ? 'napping' : !connected ? 'disconnected' : 'idle'
  const close = () => { sfx.play('close'); closeCompanionCard() }
  const hearing = !paused && c?.doing?.kind === 'hearing' && Date.now() - c.doing.since < 10_000
  const statusLine = hearing ? tr('companion.card.state.hearing', { name }) : queued && !paused ? tr('companion.card.unread', { name }) : STATE_LABEL[state] ? tr(STATE_LABEL[state]) : state
  const submitSay = () => {
    const t = say.trim()
    if (!t) return
    send({ t: 'chat', text: `@${name} ${t}`.slice(0, 280) }) // the same path as typing "@Biscuit …" in the chat
    sfx.play('pop', { volume: 0.6 }); setSay('')
  }

  return (
    <div className="pointer-events-none absolute inset-0 flex items-end justify-center p-3 pb-24 sm:items-center sm:pb-3 phone-l:items-center phone-l:pb-3" onPointerDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <div role="dialog" aria-label={tr('companion.card.aria', { name })} className="frame fbc-card pointer-events-auto w-full max-w-sm p-4 phone-l:max-w-md phone-l:p-3">
        <div className="flex items-start gap-3">
          <PetPortrait kind={kind} size={84} state={state} className="shrink-0 phone-l:size-16" />
          <div className="min-w-0 flex-1">
            <h2 className="gilded truncate font-display text-2xl leading-tight">{name}</h2>
            <div className="text-xs text-frame-text/80">{PET[kind].brand} · {c?.owner ? tr('companion.card.owner', { owner: c.owner, animal: tr(PET[kind].animal === 'dog' ? 'companion.dog' : 'companion.cat') }) : tr(PET[kind].animal === 'dog' ? 'companion.dog' : 'companion.cat')}</div>
            <div className="mt-1 flex items-center gap-1.5 text-xs font-bold">
              <span className="fbc-live-dot" data-off={state === 'napping' || state === 'disconnected' ? '' : undefined} aria-hidden /><span aria-live="polite">{statusLine}</span>
            </div>
          </div>
          <IconButton label={tr('common.close')} size={30} onClick={close} sound={null}><IconClose size={14} /></IconButton>
        </div>

        <h3 className="mt-3 mb-1 font-display text-[15px] text-candle">{tr('companion.card.lately')}</h3>
        <ol className="well grid gap-1 px-3 py-2 text-xs" aria-live="polite">
          {acts.length ? acts.slice().reverse().map((a, i) => (
            <li key={a.at + ':' + i} className="flex gap-1.5 text-[color:var(--log-companion,#fdc99a)]">
              <span aria-hidden>🐾</span>
              <span className="min-w-0 flex-1">{formatCompanionAct(a, { companions: c ? { [id]: c } : undefined, room }, { withOwner: false })}</span>
              <span className="shrink-0 tabular-nums opacity-60">{ago(a.at)}</span>
            </li>
          )) : <li className="italic opacity-70">{c?.lastAction?.label ? tr('companion.card.last', { label: c.lastAction.label }) : tr('companion.card.nothing')}</li>}
        </ol>

        {mine && (
          <>
            <form className="mt-3 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); submitSay() }}>
              <input value={say} onChange={(e) => setSay(e.target.value)} maxLength={240} placeholder={tr('companion.card.say.ph', { name })} aria-label={tr('companion.card.say.ph', { name })}
                onKeyDown={(e) => e.stopPropagation()} className="field min-w-0 flex-1 px-2.5 py-1.5 text-sm" />
              <Button size="sm" variant="secondary" type="submit" disabled={!say.trim()}>{tr('companion.card.say.send')}</Button>
            </form>
            <p className="mt-1 text-[11px] opacity-70">{tr('companion.card.say.tip', { name })}</p>
            <div className="mt-2 grid gap-0.5">
              <Switch glyph="💬" label={tr('companion.card.talk', { name })} on={talk} onFlip={() => { sfx.play('tick'); void updateCompanionSettings({ talk: !talk }).catch(() => {}) }} />
              <Switch glyph="👥" label={tr('companion.card.listen', { name })} on={listenFriends} onFlip={() => { sfx.play('tick'); void updateCompanionSettings({ listenFriends: !listenFriends }).catch(() => {}) }} />
              <Switch glyph="🔥" label={tr('companion.card.vote')} on={canVote} onFlip={() => { sfx.play('tick'); void updateCompanionSettings({ canVote: !canVote }).catch(() => {}) }} />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button size="sm" variant={paused ? 'pine' : 'secondary'} sparkle={{ glyphs: paused ? ['🐾', '✦'] : ['💤', 'z'], count: 6 }}
                onClick={() => void updateCompanionSettings({ paused: !paused }).catch(() => {})}>
                {paused ? tr('companion.card.wake') : tr('companion.card.pause')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => { closeCompanionCard(); openCompanionDialog() }}>{tr('companion.card.connection')}</Button>
              <span className="flex-1" />
              <Button size="sm" variant="ghost" disabled={busy} onClick={async () => { setBusy(true); try { await unpairCompanion() } finally { setBusy(false); closeCompanionCard() } }}>{tr('companion.card.unpair')}</Button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
