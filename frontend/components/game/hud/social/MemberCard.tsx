'use client'
/**
 * Click a friend's gift tag → a little calling card hangs off it: portrait, role, what they've solved today,
 * where they are right now, and three warm things to do — walk over, wave, or cheer them on.
 * "Walk to them" asks the world engine to path there (`fb:walkto`), using the live position from `players`.
 */
import { useEffect, useRef } from 'react'
import { useGame, players, me as myPos } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { useDialog } from '@/components/ui/a11y'
import { burst } from '@/components/ui/burst'
import { IconCrown } from '@/components/ui/icons'
import { Portrait } from '../story/Portrait'
import { playerLook, abilityFlavour } from '../story/cast'
import { usePhoneLandscape } from '../../mobile/media'
import { useSocial, closeCard } from './socialStore'
import { sendWave, sendCheer } from './shouts'
import { SpeakingRing } from '../../voice/SpeakingRing'
import { VoiceMemberControls } from '../../voice/VoiceMemberControls'
import { useT } from '@/lib/i18n/client'

export function MemberCard() {
  const card = useSocial((s) => s.card)
  if (!card) return null
  return <Card key={card.u} />
}

function Card() {
  const card = useSocial((s) => s.card)!
  const room = useGame((s) => s.room)
  const presence = useGame((s) => s.presence)
  const phone = usePhoneLandscape()
  const box = useRef<HTMLDivElement>(null)
  const t = useT()
  useDialog(box, closeCard)

  // a tap anywhere else tucks the card away (the tag itself toggles via openCard)
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Element | null
      if (!box.current || box.current.contains(t) || t?.closest?.(`[data-fb-tag]`)) return
      closeCard()
    }
    window.addEventListener('pointerdown', down, true)
    return () => window.removeEventListener('pointerdown', down, true)
  }, [])
  useEffect(() => { sfx.paper('open', { volume: 0.5 }) }, [])

  if (!room) return null
  const m = room.members.find((x) => x.username === card.u)
  if (!m) return null
  const mine = m.username === room.you.username
  const role = room.way.roles.find((r) => r.id === m.roleId)
  const today = room.way.days[room.day - 1]
  const solvedToday = today ? today.activities.filter((a) => { const st = room.activities[a.id]; return st?.status === 'done' && (st.by.includes(m.username) || st.submitter === m.username) }) : []
  const allSolves = room.stats?.[m.username]?.solves
  // where are they? (inside a station, or just out in the snow)
  let at: string | null = null
  for (const id in presence) {
    if (!presence[id]?.includes(m.username)) continue
    for (const d of room.way.days) { const a = d.activities.find((x) => x.id === id); if (a) { at = a.title; break } }
    if (at) break
  }
  const pos = players.map.get(m.username)
  const canWalk = !mine && m.online && !!pos && room.status === 'playing'

  // placement: beside the tag on desktop, under the portrait row on phones held sideways; kept on screen
  const W = phone ? 300 : 256
  const vw = typeof window === 'undefined' ? 1200 : window.innerWidth
  const vh = typeof window === 'undefined' ? 800 : window.innerHeight
  const left = Math.max(8, Math.min(vw - W - 8, phone ? card.left - 8 : card.right + 10))
  const top = Math.max(8, Math.min(vh - (phone ? 150 : 300), phone ? card.bottom + 8 : card.top - 10))

  const walk = (el: HTMLElement) => {
    const p = players.map.get(m.username)
    if (!p) return
    const [tx, , tz] = p.target ?? p.p
    // stop a friendly arm's length short, on our side of them
    const dx = myPos.p[0] - tx, dz = myPos.p[2] - tz
    const l = Math.hypot(dx, dz) || 1
    const x = tx + (dx / l) * 1.4, z = tz + (dz / l) * 1.4
    window.dispatchEvent(new CustomEvent('fb:walkto', { detail: { x, z } }))
    sfx.play('click')
    burst(el, { glyphs: ['👣', '❄', '✦'], count: 6, spread: 34 })
    closeCard()
  }
  const wave = (el: HTMLElement) => {
    sendWave(m.username)
    sfx.play('pop', { volume: 0.6 })
    burst(el, { glyphs: ['👋', '✦', '❄'], count: 8, spread: 40, size: 16 })
  }
  // a friendly snowball, lobbed by the world engine at where they stand right now
  const snowball = (el: HTMLElement) => {
    const p = players.map.get(m.username)
    if (!p) return
    const [tx, , tz] = p.target ?? p.p
    window.dispatchEvent(new CustomEvent('fb:throwat', { detail: { x: tx, z: tz } }))
    burst(el, { glyphs: ['❄', '☃', '✦'], count: 8, spread: 40, size: 16 })
  }
  const cheer = (el: HTMLElement) => {
    sendCheer([m.username])
    sfx.cheer('small', { volume: 0.6 })
    burst(el, { glyphs: ['💖', '🎉', '✦', '💛'], count: 10, spread: 46, size: 16 })
  }

  return (
    <div
      ref={box}
      role="dialog"
      aria-modal="false"
      aria-label={mine ? t('social.nameYou', { name: m.username }) : m.username}
      tabIndex={-1}
      className="paper fixed z-40 animate-pop p-3 outline-none phone-l:flex phone-l:items-start phone-l:gap-2.5 phone-l:p-2"
      style={{ left, top, width: W, transformOrigin: phone ? 'top left' : 'left center', rotate: '-0.6deg' }}
    >
      {/* the twine it hangs from */}
      <span aria-hidden className="absolute top-1/2 -left-3 h-px w-3 bg-[var(--twine)] phone-l:hidden" />
      <button type="button" onClick={closeCard} aria-label={t('social.close')} className="absolute top-1 right-1.5 grid size-6 place-items-center rounded-full text-sm opacity-60 hover:bg-black/10 hover:opacity-100">×</button>
      <div className="flex items-center gap-3 phone-l:contents">
        <span className="relative shrink-0">
          <Portrait look={playerLook(m.username, m.avatar)} size={phone ? 44 : 60} label={t('social.portraitOf', { name: m.username })} />
          <SpeakingRing user={m.username} />
          {m.isHost && <IconCrown size={16} className="absolute -top-2 left-1/2 -translate-x-1/2 text-gold" />}
          <span className={`absolute right-0 bottom-0 size-3 rounded-full ring-2 ring-[var(--paper)] ${m.online ? 'bg-candle shadow-[0_0_6px_2px_var(--glow)]' : 'bg-stone-400'}`} />
        </span>
        <div className="min-w-0 flex-1 pr-4">
          <div className="truncate font-display text-xl leading-tight phone-l:text-base">{m.username}{mine && <span className="ml-1 text-xs opacity-80">{t('social.youParen')}</span>}</div>
          {role
            ? <div className="truncate text-xs font-semibold opacity-85"><span aria-hidden>{role.emoji}</span> {role.name}</div>
            : <div className="text-xs italic opacity-80">{t('social.noRole')}</div>}
          <div className="text-[11px] opacity-75">{m.online ? (at ? t('social.busyAt', { place: at }) : t('social.outInSnow')) : t('social.awayNow')}</div>
        </div>
      </div>
      <div className="phone-l:min-w-0 phone-l:flex-1">
        {role && abilityFlavour(role, room.way) && <p className="mt-2 line-clamp-2 text-[11px] leading-snug italic opacity-80 phone-l:hidden">{abilityFlavour(role, room.way)}</p>}
        <div className="garland-rule garland-rule-ink my-2 phone-l:my-1" aria-hidden />
        <div className="text-xs phone-l:text-[11px]">
          <b>{t('social.today')}</b>{' '}
          {solvedToday.length
            ? <span>{t('social.solvedCount', { n: solvedToday.length })} · <span className="opacity-80">{solvedToday.map((a) => a.title).join(', ')}</span></span>
            : <span className="opacity-75">{room.status === 'playing' ? t('social.warmingUp') : '—'}</span>}
          {typeof allSolves === 'number' && <span className="opacity-70"> · {t('social.inAll', { n: allSolves })}</span>}
        </div>
        {!mine && (
          <div className="mt-2.5 flex flex-wrap gap-1.5 phone-l:mt-1.5 phone-l:flex-nowrap">
            <button type="button" disabled={!canWalk} onClick={(e) => walk(e.currentTarget)}
              title={canWalk ? undefined : m.online ? t('social.notInSight') : t('social.theyAreAway')}
              className="chip flex items-center gap-1 px-2.5 py-1 text-xs font-bold disabled:opacity-50 phone-l:px-2">
              <span aria-hidden>👣</span> {t('social.walkTo')}
            </button>
            <button type="button" disabled={!m.online} onClick={(e) => wave(e.currentTarget)} className="chip flex items-center gap-1 px-2.5 py-1 text-xs font-bold disabled:opacity-50 phone-l:px-2">
              <span aria-hidden>👋</span> {t('social.wave')}
            </button>
            <button type="button" onClick={(e) => cheer(e.currentTarget)} className="chip flex items-center gap-1 px-2.5 py-1 text-xs font-bold phone-l:px-2">
              <span aria-hidden>🎉</span> {t('social.cheer')}
            </button>
            <button type="button" disabled={!canWalk} onClick={(e) => snowball(e.currentTarget)}
              title={canWalk ? t('social.lobSnowball') : m.online ? t('social.notInSight') : t('social.theyAreAway')}
              className="chip flex items-center gap-1 px-2.5 py-1 text-xs font-bold disabled:opacity-50 phone-l:px-2">
              <span aria-hidden>❄</span> {t('social.snowball')}
            </button>
          </div>
        )}
        {!mine && <VoiceMemberControls user={m.username} />}
      </div>
    </div>
  )
}
