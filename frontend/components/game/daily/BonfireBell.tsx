'use client'
/**
 * <BonfireBell/> — "Ring the bonfire bell". The host's buttons move the group on; when the host is online
 * but away (making tea…), every other friend can ring this bell instead. Once a majority of the friends
 * online have rung it, the server advances exactly as if the host had pressed the button (same rules: every
 * station tried, the daily-pace lock). In a duo the bell wins after a short wait once you have rung.
 *
 * Self-contained: renders nothing unless it is useful right now (playing, a phase that can advance, you are
 * not the host, the advance would be allowed). The HUD mounts it in the actions zone.
 */
import { useEffect, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
import { send } from '@/lib/net'
import { sfx } from '@/lib/audio/sfx'
import { burst } from '@/components/ui/burst'
import { Tooltip } from '@/components/ui/Tooltip'
import { DailyStyles } from './DailyStyles'
import { useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'

const WHAT: Record<string, DictKey> = { activities: 'daily.bell.what.activities', vote: 'daily.bell.what.vote', twist: 'daily.bell.what.twist', finale: 'daily.bell.what.finale' }

function useNow(on: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { if (!on) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [on])
  return now
}

export function BonfireBell({ className = '' }: { className?: string }) {
  const room = useGame((s) => s.room)
  const fx = useGame((s) => s.bellFx)
  const btn = useRef<HTMLButtonElement>(null)
  const [ring, setRing] = useState(0)
  const bell = room?.bell && room.bell.day === room.day && room.bell.phase === room.phase ? room.bell : null
  const now = useNow(!!bell?.patienceAt)
  const t = useT()

  // a friend rang: the bell swings and an ember drifts up from it
  useEffect(() => { if (fx && Date.now() - fx.at < 2000) setRing((n) => n + 1) }, [fx])

  if (!room || room.status !== 'playing' || !WHAT[room.phase]) return null
  const me = room.you.username
  const host = room.members.find((m) => m.isHost)
  if (!host || host.username === me) return null // the host's own buttons advance at once
  const day = room.way.days[room.day - 1]
  if (room.phase === 'activities' && day) {
    const st = day.activities.map((a) => room.activities[a.id])
    if (!st.every((x) => x?.status === 'done' || (x?.attempts ?? 0) > 0)) return null
  }
  if (room.phase === 'twist' && room.day < 5 && room.dayUnlocksAt && Date.now() < room.dayUnlocksAt) return null // the doors open by themselves

  const by = bell?.by ?? []
  const rang = by.includes(me)
  const online = room.members.filter((m) => m.online).length
  const need = bell?.need ?? Math.floor(online / 2) + 1
  const left = Math.max(0, need - by.length)
  const patience = bell?.patienceAt ? Math.max(0, Math.ceil((bell.patienceAt - now) / 1000)) : null
  const label = !by.length
    ? t('daily.bell.ring', { what: t(WHAT[room.phase]!) })
    : patience !== null && left > 0
      ? t('daily.bell.patience', { n: by.length, need, s: patience })
      : t('daily.bell.rang', { n: by.length, need, more: left === 1 ? t('daily.bell.oneMore') : t('daily.bell.nMore', { n: left }) })

  const ringIt = () => {
    sfx.play('click')
    setRing((n) => n + 1)
    burst(btn.current, { glyphs: ['✦', '•', '✧'], count: 7, spread: 30, size: 12 })
    send({ t: 'bell' })
  }

  return (
    <>
      <DailyStyles />
      <Tooltip label={rang ? t('daily.bell.tipWaiting', { host: host.username }) : t('daily.bell.tip')}>
        <button
          ref={btn}
          type="button"
          onClick={ringIt}
          aria-label={`${label}. ${by.length ? t('daily.bell.rungBy', { names: by.join(', ') }) : ''}`}
          className={`chip relative flex items-center gap-2 px-3 py-1.5 text-xs font-bold leading-tight whitespace-normal phone-l:px-2.5 phone-l:py-1 ${rang ? 'chip-lit' : ''} ${className}`}
        >
          <span key={ring} aria-hidden className="fbd-bell relative text-base leading-none" data-ring={ring > 0}>
            🔔
            {ring > 0 && <i className="fbd-ember" style={{ ['--ex' as string]: `${(ring % 3) * 6 - 6}px` }} />}
          </span>
          <span className="max-w-[11rem] text-left phone-l:max-w-[10rem] phone-l:truncate">{label}</span>
          {by.length > 0 && (
            <span aria-hidden className="flex gap-1">
              {Array.from({ length: need }, (_, i) => <span key={i} className="fbd-bell-dot" data-on={i < by.length} />)}
            </span>
          )}
        </button>
      </Tooltip>
    </>
  )
}
