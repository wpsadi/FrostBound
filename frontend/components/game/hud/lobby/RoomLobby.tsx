'use client'
import { openInviteEmail } from '../../invite/store'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
import { send } from '@/lib/net'
import { sfx } from '@/lib/audio/sfx'
import { prefersReducedMotion } from '@/components/ui/a11y'
import { Hearth, MAX_SEATS } from './Hearth'
import { BusyButton } from '@/components/ui/BusyButton'
import { apiWithin, copyText } from '@/components/app/scene/util'
import s from './roomlobby.module.css'
import { useT } from '@/lib/i18n/client'
import { CompanionNudge } from '../../companion'

const MAX = MAX_SEATS
const EMPTY_READY: Record<string, boolean> = {}

/**
 * The room's waiting hall, shown while room.status === 'lobby':
 * the tale as a storybook on the mantelpiece (flips when the host shakes the snow globe) · the hearth, where every
 * friend sits as a chibi and stands up when their lantern is lit (see Hearth.tsx) · the invite gift-tag (a robin
 * flies off with the link) · host controls (begin / reroll). Collapsible so players can wander the village.
 */
export function RoomLobby() {
  const room = useGame((st) => st.room)
  const errorSeq = useGame((st) => st.errorSeq)
  const [mini, setMini] = useState(false)
  const t = useT()

  if (!room || room.status !== 'lobby') return null
  const me = room.you.username
  const ready = room.ready ?? EMPTY_READY
  const isHost = room.members.some((m) => m.username === me && m.isHost) || room.hostId === room.you.userId
  const host = room.members.find((m) => m.isHost)?.username ?? t('room.theHost')
  const lit = room.members.filter((m) => ready[m.username]).length

  if (mini) {
    return (
      <button onClick={() => { setMini(false); sfx.play('open') }} className={`${s.mini} chip flex items-center gap-2 px-4 py-2 text-sm font-bold`}>
        🏮 {t('room.miniLanterns', { lit, total: room.members.length })} · <span className="font-mono tracking-widest">{room.code}</span> · {t('room.open')}
      </button>
    )
  }

  return (
    <div className={s.root} role="region" aria-label={t('room.regionLabel')}>
      <div className={s.veil} aria-hidden />
      {/* Desktop / tablet: a scrolling stage (book over invite tag | the hearth) above a real footer (the host bar) that
          reserves its own height, so nothing ever slides under it. Phones held sideways flatten all three wrappers
          (display: contents) into one no-scroll grid: book | invite + host bar | hearth. */}
      <div className="relative flex h-full flex-col phone-l:grid phone-l:h-dvh phone-l:grid-cols-[minmax(0,0.85fr)_minmax(0,0.9fr)_minmax(0,1.4fr)] phone-l:grid-rows-[minmax(0,1fr)_auto] phone-l:gap-2 phone-l:pt-[var(--fb-st)] phone-l:pr-[var(--fb-sr)] phone-l:pb-[var(--fb-sb)] phone-l:pl-[var(--fb-sl)]">
        <div className={`${s.stage} min-h-0 flex-1 overflow-y-auto overscroll-contain phone-l:contents`}>
          <div className="relative mx-auto grid max-w-6xl items-start gap-x-6 gap-y-5 px-4 pt-20 pb-6 max-sm:pt-[4.75rem] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:grid-rows-[auto_1fr] phone-l:contents">
            <button onClick={() => { setMini(true); sfx.play('close') }} className="chip absolute top-6 right-4 z-10 px-3 py-1.5 text-xs font-bold max-lg:hidden phone-l:hidden" title={t('room.peekTitle')}>
              {t('room.peek')}
            </button>
            <TaleCard isHost={isHost} errorSeq={errorSeq} />
            <Hearth members={room.members} ready={ready} me={me} mood={room.way.theme === 'dark' ? 'dark' : 'light'} errorSeq={errorSeq} />
            <InviteTag code={room.code} count={room.members.length} />
          </div>
        </div>
        <footer className={`${s.footer} shrink-0 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] phone-l:contents`}>
          <div className="mx-auto max-w-6xl phone-l:contents">
            {/* in the footer (reserves its own height) so it can never cover tale cards / ready-ups; hidden on phones held sideways (no room in the 3-col grid) */}
            <CompanionNudge where="lobby" className="mb-2 max-h-[7.5rem] phone-l:hidden" />
            <HostBar isHost={isHost} host={host} total={room.members.length} lit={lit} errorSeq={errorSeq} onPeek={() => { setMini(true); sfx.play('close') }} />
          </div>
        </footer>
      </div>
    </div>
  )
}

// ---------------- tale card ----------------
function TaleCard({ isHost, errorSeq }: { isHost: boolean; errorSeq: number }) {
  const t = useT()
  const way = useGame((st) => st.room?.way)
  const [rerolling, setRerolling] = useState(false)
  const first = useRef(true)
  const title = way?.title

  // a new tale landed (our reroll or the host's) → magic chime
  useEffect(() => {
    if (first.current) { first.current = false; return }
    setRerolling(false)
    sfx.play('magic'); sfx.paper('flip', { volume: 0.9 })
  }, [title])
  useEffect(() => { setRerolling(false) }, [errorSeq])
  useEffect(() => {
    if (!rerolling) return
    const t = setTimeout(() => setRerolling(false), 6000)
    return () => clearTimeout(t)
  }, [rerolling])

  if (!way) return null
  const reroll = () => {
    if (rerolling) return
    setRerolling(true)
    sfx.play('whoosh'); sfx.play('bell', { volume: 0.3, pitch: 1.6 })
    send({ t: 'reroll' })
  }
  const dark = way.theme === 'dark'
  return (
    <div className={`${s.shelf} lg:col-start-1 lg:row-start-1 phone-l:col-start-1 phone-l:row-span-2 phone-l:row-start-1 phone-l:flex phone-l:min-h-0 phone-l:flex-col`} data-mood={dark ? 'dark' : 'light'}>
      <section className={`${s.book} paper p-6 pl-9 sm:p-8 sm:pl-11 [@media(max-height:1000px)]:sm:py-6 phone-l:flex phone-l:min-h-0 phone-l:flex-1 phone-l:flex-col phone-l:overflow-y-auto phone-l:p-3 phone-l:pl-5 phone-l:[scrollbar-width:thin] ${rerolling ? s.rerolling : ''}`} aria-live="polite" aria-label={t('room.tonightsTale')}>
        <span className={s.ribbon} aria-hidden />
        {rerolling && <span className={s.riffle} aria-hidden><i /><i /><i /></span>}
        <div key={title} className={`${s.page} phone-l:flex phone-l:min-h-0 phone-l:flex-1 phone-l:flex-col`}>
          <p className="text-xs font-bold tracking-[0.3em] uppercase opacity-65 phone-l:text-[9px] phone-l:tracking-[0.2em]">{t('room.mantel')}</p>
          <h1 className="mt-1 font-display text-4xl leading-tight font-normal sm:text-5xl phone-l:mt-0.5 phone-l:line-clamp-3 phone-l:text-[1.3rem] phone-l:leading-[1.1]">{way.title}</h1>
          <p className="mt-2 font-display text-xl italic opacity-85 phone-l:mt-1 phone-l:line-clamp-2 phone-l:text-[13px] phone-l:leading-snug">{way.tagline}</p>
          <div className="mt-4 flex flex-wrap gap-2 text-sm phone-l:mt-1.5 phone-l:gap-1 phone-l:text-[10px] phone-l:[&>span]:px-1.5 phone-l:[&>span]:py-0.5">
            <span className="chip px-3 py-1 font-semibold">📍 {way.setting.name}</span>
            <span className={`chip px-3 py-1 font-semibold ${s.moodChip}`}>{dark ? t('room.gentlySpooky') : t('room.cosy')}</span>
            <span className="chip px-3 py-1 font-semibold phone-l:hidden">{t('room.fiveDays')}</span>
          </div>
          <p className="mt-4 line-clamp-4 [@media(max-height:1000px)]:line-clamp-3 max-w-prose text-[15px] leading-relaxed opacity-85 phone-l:mt-1.5 phone-l:line-clamp-3 phone-l:text-[11px] phone-l:leading-snug" title={way.setting.description}>{way.setting.description}</p>
        </div>
        {isHost && (
          <BusyButton onClick={reroll} busy={rerolling} busyLabel={t('room.shaking')}
            className="mt-5 text-sm font-bold underline decoration-dotted underline-offset-4 opacity-75 hover:opacity-100 disabled:opacity-50 phone-l:mt-auto phone-l:min-h-10 phone-l:self-start phone-l:pt-1 phone-l:text-left phone-l:text-[11px]">
            <span>{t('room.shakeGlobe')}<span className="phone-l:hidden"> {t('room.forAnotherTale')}</span></span>
          </BusyButton>
        )}
      </section>
      <div className={s.ledge} aria-hidden><span className={s.candle} /><span className={s.candle} /></div>
    </div>
  )
}

// ---------------- invite gift tag ----------------
function InviteTag({ code, count }: { code: string; count: number }) {
  const t = useT()
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null)
  const [robin, setRobin] = useState(0)
  const [canShare, setCanShare] = useState(false)
  useEffect(() => { setCanShare(typeof navigator !== 'undefined' && typeof navigator.share === 'function') }, [])
  useEffect(() => {
    if (!robin) return
    const t = setTimeout(() => setRobin(0), 2400)
    return () => clearTimeout(t)
  }, [robin])
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(null), 2200)
    return () => clearTimeout(t)
  }, [copied])

  const link = () => `${location.origin}/room/${code}`
  const copy = async () => {
    const title = useGame.getState().room?.way.title
    const ok = await copyText(title ? t('room.inviteCopyWithTitle', { title, link: link() }) : t('room.inviteCopy', { link: link() }))
    setCopied(ok ? 'ok' : 'fail')
    sfx.play(ok ? 'coin' : 'fail')
    openInviteEmail(code, ok)
    if (!ok) return
    // a robin takes the invite and flies it off to your friends
    if (!prefersReducedMotion()) setRobin(Date.now())
    sfx.play('whoosh', { volume: 0.35, pitch: 1.4 })
    setTimeout(() => sfx.play('chime', { volume: 0.22, pitch: 2.4 }), 160)
    setTimeout(() => sfx.play('chime', { volume: 0.18, pitch: 2.9 }), 300)
  }
  const share = async () => {
    sfx.play('click')
    if (!prefersReducedMotion()) setRobin(Date.now())
    let shared = false
    try { await navigator.share({ title: t('room.shareTitle'), text: t('room.shareText', { code }), url: link() }); shared = true } catch { /* dismissed */ }
    if (shared) openInviteEmail(code, false)
  }

  return (
    <section className={`${s.tag} paper relative mt-10 px-6 pt-12 pb-6 [@media(max-height:1000px)]:pt-10 [@media(max-height:1000px)]:pb-4 text-center lg:col-start-1 lg:row-start-2 lg:mt-10 [@media(max-height:1000px)]:lg:mt-8 lg:self-start phone-l:col-start-2 phone-l:row-start-1 phone-l:mt-5 phone-l:self-center phone-l:px-3 phone-l:pt-6 phone-l:pb-2.5`}>
      <span className={s.twine} aria-hidden />
      <span className={s.hole} aria-hidden />
      <p className="text-xs font-bold tracking-[0.3em] uppercase opacity-65 phone-l:text-[10px] phone-l:tracking-[0.18em]">
        <span className="phone-l:hidden">{t('room.inviteTag')}</span>
        <span className="hidden phone-l:inline">{count < MAX ? t('room.inviteSeatsLeft', { n: MAX - count }) : t('room.inviteHallFull')}</span>
      </p>
      <p className="mt-3 flex justify-center gap-1.5 font-mono text-4xl font-bold sm:text-5xl [@media(max-height:1000px)]:text-3xl phone-l:mt-1 phone-l:gap-1 phone-l:text-[1.5rem]" aria-label={t('room.roomCodeAria', { code: code.split('').join(' ') })}>
        {code.split('').map((ch, i) => <span key={i} className={s.tile} aria-hidden>{ch}</span>)}
      </p>
      <div className="relative mt-5 flex flex-wrap justify-center gap-2 [@media(max-height:1000px)]:mt-3 phone-l:mt-2 phone-l:flex-nowrap phone-l:gap-1.5">
        {robin > 0 && <Robin key={robin} />}
        <BusyButton onClick={() => copy()} className="btn-primary px-6 py-3 text-base phone-l:min-h-10 phone-l:min-w-0 phone-l:flex-1 phone-l:px-3 phone-l:py-2 phone-l:text-sm phone-l:leading-tight">
          {copied === 'ok' ? t('room.copiedRobin') : copied === 'fail' ? t('room.copyFailed') : t('room.copyInvite')}
        </BusyButton>
        {canShare && <BusyButton onClick={() => share()} className="chip px-4 py-3 text-sm font-bold phone-l:min-h-10 phone-l:px-3 phone-l:py-2 phone-l:text-xs">{t('room.share')}</BusyButton>}
      </div>
      <p className="mt-3 text-sm opacity-75 phone-l:hidden [@media(max-height:1000px)]:hidden">
        {t('room.friendsOpenLink')} <b>{t('room.joinFriends')}</b>. {count < MAX ? t('room.roomForMore', { n: MAX - count }) : t('room.hallFull')}
      </p>
    </section>
  )
}

/** a little robin carrying a sealed invite flutters up and away (decorative) */
function Robin() {
  return (
    <span className={s.robin} aria-hidden>
      <svg viewBox="0 0 48 40" width="44" height="37">
        <g className={s.wing}><path d="M20 16 Q14 2 28 6 Q30 12 26 18 Z" fill="#6b4a33" /></g>
        <ellipse cx="22" cy="22" rx="13" ry="10" fill="#7a5638" />
        <ellipse cx="18" cy="25" rx="8" ry="6.5" fill="#e4572e" />
        <circle cx="31" cy="16" r="7" fill="#7a5638" />
        <circle cx="33" cy="15" r="1.4" fill="#1d120c" />
        <path d="M37 16 l6 1.5 l-6 1.5 Z" fill="#e8a23a" />
        <path d="M9 21 l-8 -3 l2 6 Z" fill="#5a3d28" />
        <g transform="translate(26 26) rotate(12)">
          <rect width="14" height="10" rx="1.5" fill="#fffaf0" stroke="#c9a76a" />
          <path d="M0 0 L7 6 L14 0" fill="none" stroke="#c9a76a" />
          <circle cx="7" cy="6" r="2" fill="#c8323e" />
        </g>
      </svg>
    </span>
  )
}

// ---------------- host bar ----------------
function HostBar({ isHost, host, total, lit, errorSeq, onPeek }: { isHost: boolean; host: string; total: number; lit: number; errorSeq: number; onPeek: () => void }) {
  const t = useT()
  const router = useRouter()
  const [starting, setStarting] = useState(false)
  const [rang, setRang] = useState(false)
  const [leaveArmed, setLeaveArmed] = useState(false)
  const [leaving, setLeaving] = useState(false)

  useEffect(() => { setStarting(false); setLeaving(false) }, [errorSeq])
  useEffect(() => {
    if (!starting) return
    const t = setTimeout(() => setStarting(false), 8000)
    return () => clearTimeout(t)
  }, [starting])
  useEffect(() => {
    if (!rang) return
    const t = setTimeout(() => setRang(false), 10000)
    return () => clearTimeout(t)
  }, [rang])
  useEffect(() => {
    if (!leaveArmed) return
    const t = setTimeout(() => setLeaveArmed(false), 4000)
    return () => clearTimeout(t)
  }, [leaveArmed])

  const begin = () => {
    if (starting) return
    setStarting(true)
    sfx.play('unlock')
    send({ t: 'start' })
  }
  const ring = () => {
    setRang(true)
    sfx.play('bell')
    send({ t: 'chat', text: t('room.ringChat') })
  }
  const leave = async () => {
    if (!leaveArmed) { setLeaveArmed(true); sfx.play('tick'); return }
    setLeaving(true)
    try {
      await apiWithin('/rooms/leave', {}, 8000)
      sfx.play('close')
      router.push('/lobby')
    } catch (e) {
      setLeaving(false); setLeaveArmed(false)
      useGame.getState().toast((e as Error).message, 'bad'); sfx.play('fail')
    }
  }
  const dark = total - lit
  const allLit = total > 0 && dark === 0
  const nudge = total <= 1
    ? t('room.nudgeSolo')
    : dark > 0
      ? t(dark === 1 ? 'room.nudgeDark.one' : 'room.nudgeDark.other', { n: dark })
      : t('room.nudgeAllLit')

  return (
    <section className="frame frame-flat flex flex-col items-center gap-3 px-4 py-3 text-center sm:flex-row sm:justify-between sm:gap-4 sm:px-6 sm:py-4 sm:text-left phone-l:col-span-1 phone-l:col-start-2 phone-l:row-start-2 phone-l:flex-col phone-l:items-stretch phone-l:gap-1.5 phone-l:px-2.5 phone-l:pt-2.5 phone-l:pb-0.5 phone-l:text-center">
      {isHost ? (
        <>
          <div className="min-w-0">
            <p className="font-display text-2xl phone-l:text-base phone-l:leading-tight">{t('room.youreHost')}</p>
            <p className="text-sm opacity-80 phone-l:line-clamp-2 phone-l:text-[11px] phone-l:leading-snug" title={nudge}>{nudge}</p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 phone-l:flex-nowrap phone-l:gap-1.5">
            {total > 1 && dark > 0 && (
              <button onClick={ring} disabled={rang} aria-label={rang ? t('room.bellRung') : t('room.ringBell')} title={t('room.ringBell')} className="chip px-4 py-3 text-sm font-bold phone-l:grid phone-l:size-11 phone-l:shrink-0 phone-l:place-items-center phone-l:p-0 phone-l:text-lg">
                <span className="phone-l:hidden">{rang ? t('room.rungBtn') : t('room.ringBellBtn')}</span><span className="hidden phone-l:inline" aria-hidden>{rang ? '✓' : '🔔'}</span>
              </button>
            )}
            <BusyButton onClick={begin} busy={starting} busyLabel={t('room.lightingLanterns')} className={`${allLit && !starting ? s.glowing : ''} btn-primary px-8 py-4 text-lg phone-l:min-h-11 phone-l:min-w-0 phone-l:flex-1 phone-l:px-3 phone-l:py-1.5 phone-l:text-base phone-l:leading-tight`}>
              <span>{t('room.begin')}<span className="phone-l:hidden"> {t('room.theAdventure')}</span></span>
            </BusyButton>
          </div>
        </>
      ) : (
        <div className="min-w-0">
          <p className="font-display text-2xl phone-l:text-base phone-l:leading-tight">{t('room.waitingFor', { host })}<span className={s.pip}>…</span></p>
          <p className="text-sm opacity-80 phone-l:text-[11px] phone-l:leading-snug">{allLit ? t('room.guestAllLit') : t('room.guestLight', { lit, total })}</p>
        </div>
      )}
      <div className="flex shrink-0 items-center justify-center gap-1 lg:contents phone-l:flex">
        <button onClick={onPeek} className="min-h-10 px-2 text-xs font-semibold opacity-75 underline-offset-4 hover:underline lg:hidden phone-l:inline-block" title={t('room.peekTitle')}>{t('room.peek')}</button>
        <span className="opacity-40 lg:hidden phone-l:inline" aria-hidden>·</span>
        <BusyButton onClick={() => leave()} busy={leaving} className="shrink-0 text-sm font-semibold opacity-70 underline-offset-4 hover:underline hover:opacity-100 phone-l:min-h-10 phone-l:px-2 phone-l:text-xs">
          {leaveArmed ? t('room.tapToLeave') : t('room.leaveRoom')}
        </BusyButton>
      </div>
    </section>
  )
}
