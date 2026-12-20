'use client'
import { useEffect, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
import { send } from '@/lib/net'
import { sfx, ambient } from '@/lib/audio/sfx'
import { Button } from '@/components/ui/Button'
import { IconBook } from '@/components/ui/icons'
import { Kbd } from '@/components/ui/Field'
import { stationsOf } from '@/components/world2d/interact'
import { usePhoneLandscape, useTouch } from '../mobile/media'
import { useHudUi, registerActionSlot } from './hudUi'
import { GameMenu } from './menu/GameMenu'
import { walkTo } from './Minimap'
import { useChatUnread } from './ChatBox'
import { BonfireBell } from '@/components/game/daily'
import { useT } from '@/lib/i18n/client'
import { richT } from '@/lib/i18n/rich'

function Countdown({ at }: { at: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const s = Math.max(0, Math.floor((at - now) / 1000))
  return <span className="font-mono font-bold text-candle tabular-nums">{Math.floor(s / 3600)}h {Math.floor((s % 3600) / 60)}m {s % 60}s</span>
}

/** a little candle-lit caption used for "waiting…" states */
function Waiting({ children }: { children: React.ReactNode }) {
  return <span className="flex items-center gap-2 px-1 text-sm"><span aria-hidden className="animate-flicker text-candle">🕯️</span>{children}</span>
}

export function PhaseBar() {
  const t = useT()
  const room = useGame((s) => s.room)!
  const phone = usePhoneLandscape()
  const touch = useTouch()
  const nearby = useGame((s) => s.nearby)
  const panel = useGame((s) => s.panel)
  const menuOpen = useHudUi((s) => s.menuOpen)
  const setMenu = useHudUi((s) => s.setMenu)
  const L = phone ? 'sm' : 'lg' // big buttons shrink on phones held sideways
  const M = phone ? 'sm' : 'md'
  const me = room.members.find((m) => m.username === room.you.username)
  const isHost = !!me?.isHost
  const day = room.way.days[room.day - 1]!
  const doneCount = day.activities.filter((a) => room.activities[a.id]?.status === 'done').length
  const allTried = day.activities.every((a) => (room.activities[a.id]?.attempts ?? 0) > 0)
  const voted = room.votes[String(room.day)] ?? {}
  const go = () => { sfx.play('click'); send({ t: 'advance', from: room.phase, day: room.day }) }
  const open = (p: Parameters<ReturnType<typeof useGame.getState>['setPanel']>[0]) => { sfx.play('open'); useGame.getState().setPanel(p) }

  // the village marks the hours: a dawn peal (one strike per day), the bonfire bell for the vote,
  // night's own voice (chimes when cosy, an owl when spooky), and a full peal for the finale
  const phaseKey = `${room.status}:${room.day}:${room.phase}`
  const spooky = room.way.theme === 'dark'
  const prevPhase = useRef(phaseKey)
  useEffect(() => {
    if (prevPhase.current === phaseKey) return
    prevPhase.current = phaseKey
    if (room.status !== 'playing') return
    switch (room.phase) {
      case 'intro': ambient.ringBells(room.day); break
      case 'vote': ambient.event('bells'); break
      case 'twist': ambient.event(spooky ? 'owl' : 'chimes'); break
      case 'finale': ambient.ringBells(5); break
    }
  }, [phaseKey, room.status, room.phase, room.day, spooky])

  let main: React.ReactNode = null
  // the lobby (Begin / Leave / Ready / reroll / waiting) lives in hud/lobby/RoomLobby.tsx
  if (room.status === 'lobby') return null
  if (room.status === 'playing') {
    switch (room.phase) {
      case 'intro':
        main = <Button size={L} sound={null} sparkle onClick={go} icon={<span>☀️</span>}>{t('hud.bar.beginDay', { day: room.day })}</Button>
        break
      case 'activities':
        // the host gathers everyone once each station has been tried; until then the primary is "Walk to …" (below)
        main = isHost && (allTried || doneCount >= 3)
          ? <Button variant="pine" size={M} sound={null} onClick={go} icon={<span>🔥</span>}>{t('hud.bar.gatherVote')}</Button>
          : doneCount >= 3 ? <Waiting>{t('hud.bar.waitGather')}</Waiting> : null
        break
      case 'vote':
        main = (
          <div className="flex items-center gap-2">
            <Button size={M} sound={null} onClick={() => open({ kind: 'vote' })} icon={<span>🗳️</span>} aria-label={t('hud.bar.voteAria', { n: Object.keys(voted).length, total: room.members.length })}>{t('hud.bar.vote')} <span className="rounded-full bg-black/20 px-1.5 text-xs tabular-nums">{Object.keys(voted).length}/{room.members.length}</span></Button>
            {isHost && <Button variant="ghost" size={M} sound={null} onClick={go}>{t('hud.bar.closeVote')}</Button>}
          </div>
        )
        break
      case 'twist':
        main = isHost
          ? room.dayUnlocksAt && Date.now() < room.dayUnlocksAt
            ? <Waiting>{richT(t, 'hud.bar.unlocksIn', { countdown: <Countdown at={room.dayUnlocksAt} /> }, { day: room.day + 1 })}</Waiting>
            : <Button size={L} sound={null} sparkle onClick={go} icon={<span>{room.day >= 5 ? '🎭' : '🌙'}</span>}>{room.day >= 5 ? t('hud.bar.toFinale') : t('hud.bar.sleep', { day: room.day + 1 })}</Button>
          : <Waiting>{room.dayUnlocksAt && Date.now() < room.dayUnlocksAt ? <>{richT(t, 'hud.bar.nextDayIn', { countdown: <Countdown at={room.dayUnlocksAt} /> })}</> : t('hud.bar.waitTurn')}</Waiting>
        break
      case 'finale':
        main = (
          <div className="flex flex-wrap items-center justify-center gap-2">
            {room.tricksterEnabled && <Button variant="plum" size={M} sound={null} onClick={() => open({ kind: 'vote' })} icon={<span>🎭</span>}>{t('hud.bar.unmask')}</Button>}
            {isHost && <Button size={M} sound={null} sparkle={{ glyphs: ['✨', '✦', '❄', '⭐'], count: 12, spread: 60 }} onClick={go} icon={<span>✨</span>}>{t('hud.bar.revealEnding')}</Button>}
          </div>
        )
        break
    }
  } else {
    main = <Button size={L} sound={null} onClick={() => open({ kind: 'book' })} icon={<IconBook size={18} />}>{t('hud.bar.readBook')}</Button>
  }

  // ONE primary action: what is in reach right now, else what the day needs next
  const day0 = day
  const nextStation = room.status === 'playing' && room.phase === 'activities'
    ? stationsOf(room).find((st) => room.activities[st.a.id]?.status !== 'done') ?? null : null
  if (nearby && !panel) {
    const talk = (
      <Button size={M} sound={null} sparkle onClick={() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e' })); window.dispatchEvent(new KeyboardEvent('keyup', { key: 'e' })) }}
        icon={touch ? <span aria-hidden>✋</span> : <Kbd>E</Kbd>} aria-label={t(touch ? 'hud.bar.tapAria' : 'hud.bar.pressAria', { label: nearby.label })} className="max-w-[min(22rem,60vw)] [&>span:last-child]:truncate">
        <span className="truncate">{nearby.label}</span>
      </Button>
    )
    // never hide what moves the day forward (host: "Begin Day", "Gather at the bonfire", "Close vote"…) behind a
    // nearby prompt: keep both, the phase action first and the nearby one beside it
    main = main ? <div className="flex min-w-0 items-center gap-2 phone-l:gap-1.5">{main}{talk}</div> : talk
  } else if (room.phase === 'activities' && room.status === 'playing' && !(isHost && (allTried || doneCount >= 3)) && nextStation) {
    main = (
      <Button variant="secondary" size={M} sound={null} onClick={() => { sfx.play('click'); walkTo(nextStation.pos[0], nextStation.pos[2], { kind: 'activity', id: nextStation.a.id }) }}
        icon={<span aria-hidden>🧭</span>} aria-label={t('hud.bar.walkTo', { title: nextStation.a.title })} title={t('hud.bar.walkToAt', { title: nextStation.a.title, place: day0.locationName })}>
        <span className="phone-l:hidden">{t('hud.bar.walkPrefix')} </span><span className="max-w-[14rem] truncate phone-l:max-w-[9rem]">{nextStation.a.title}</span>
      </Button>
    )
  }

  return (
    <div className="hud-z-actions pointer-events-none [&>*]:pointer-events-auto">
      <div role="group" aria-label={t('hud.bar.actions')} className="frame relative flex items-center gap-2 px-2.5 py-1.5 phone-l:gap-1.5 phone-l:px-1.5 phone-l:py-1">
        {main && <div className="flex min-w-0 items-center">{main}</div>}
        <BonfireBell />
        {/* contextual extras portal in here via <ActionSlot>: the evening chip ("Talk together?" call invite), the decoration box, the bonfire bell.
            The call itself is not here: Party panel on desktop, the Talk popover on touch (voice/RoomCall.tsx) */}
        <div ref={registerActionSlot} className="flex items-center gap-1.5 empty:hidden" />
        {phone && <ChatButton />}
        <span aria-hidden className="h-7 w-px bg-frame-text/20" />
        <div className="relative">
          <button type="button" data-hud-menu-btn aria-expanded={menuOpen} aria-haspopup="dialog" onClick={() => { sfx.play(menuOpen ? 'close' : 'open', { volume: 0.5 }); setMenu(!menuOpen) }}
            className={`chip flex items-center gap-1.5 px-3 py-1.5 text-sm font-bold phone-l:px-2.5 phone-l:py-1 phone-l:text-xs ${menuOpen ? 'chip-lit' : ''}`}>
            <span aria-hidden className="text-base leading-none">☰</span> {t('hud.bar.menu')}
          </button>
        </div>
        <GameMenu />
      </div>
    </div>
  )
}

/** Phones: the chat drawer's handle lives in the Actions bar (unread count on it). */
function ChatButton() {
  const t = useT()
  const open = useHudUi((s) => s.chatOpen)
  const unread = useChatUnread()
  return (
    <button type="button" aria-expanded={open} aria-controls="hudchat-drawer" onClick={() => { sfx.play(open ? 'close' : 'open', { volume: 0.45 }); useHudUi.getState().setChat(!open) }}
      aria-label={open ? t('hud.bar.closeChat') : unread ? t('hud.bar.chatNew', { n: unread }) : t('hud.bar.chat')}
      className={`chip relative flex items-center gap-1 px-2.5 py-1 text-xs font-bold ${open ? 'chip-lit' : ''}`}>
      <span aria-hidden>💬</span> {t('hud.bar.chat')}
      {!open && unread > 0 && <span className="badge" aria-hidden>{unread > 9 ? '9+' : unread}</span>}
    </button>
  )
}
