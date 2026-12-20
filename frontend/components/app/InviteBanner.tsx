'use client'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { api, ApiError } from '@/lib/api'
import { sfx } from '@/lib/audio/lazy'
import { useT, rich } from '@/lib/i18n/client'
import type { TFn } from '@/lib/i18n/dict'
import { apiUrl } from '@/lib/endpoint'

/** Public invite card for a room (backend GET /api/rooms/:code/invite — no auth). */
export type RoomInvite = {
  code: string
  title: string
  tagline: string
  theme: 'light' | 'dark'
  host: string | null
  members: number
  status: 'lobby' | 'playing' | 'finished'
  seatsLeft: number
}

/** null = no such room. Throws only on network trouble. */
export async function fetchRoomInvite(code: string, signal?: AbortSignal): Promise<RoomInvite | null> {
  const res = await fetch(apiUrl(`/api/rooms/${encodeURIComponent(code.toUpperCase())}/invite`), { signal })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`invite ${res.status}`)
  return (await res.json()) as RoomInvite
}

export const inviteJoinable = (inv: RoomInvite | null) => !!inv && inv.status !== 'finished' && inv.seatsLeft > 0

const seats = (t: TFn, n: number) => (n === 1 ? t('lobby.seats.one') : t('lobby.seats.other', { count: n }))

/**
 * Login page: the warm "{host} invited you to {tale}" tag hung above the door.
 * Reports what it found so the login can send an un-joinable invite straight to the lobby.
 */
export function InviteBanner({ code, onResolved }: { code: string; onResolved?: (inv: RoomInvite | null) => void }) {
  const t = useT()
  const [inv, setInv] = useState<RoomInvite | null | undefined>(undefined)
  useEffect(() => {
    const ctrl = new AbortController()
    fetchRoomInvite(code, ctrl.signal)
      .then((r) => { setInv(r); onResolved?.(r) })
      .catch(() => { if (!ctrl.signal.aborted) setInv(undefined) }) // offline: just the normal door
    return () => ctrl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code])

  if (inv === undefined) return null
  const spooky = inv?.theme === 'dark'
  const tone = spooky
    ? 'border-[#8ff5e0]/40 bg-[linear-gradient(135deg,#1d1a33,#0f1a2a)] text-[#ece6ff] shadow-[0_0_28px_-6px_rgba(143,245,224,.45)]'
    : 'border-[#ffd58a]/50 bg-[linear-gradient(135deg,#7a2630,#4a1c26)] text-[#fff4e4] shadow-[0_0_28px_-6px_rgba(255,180,107,.55)]'

  let icon = spooky ? '🕯️' : '🎟️'
  let body: React.ReactNode
  if (!inv) {
    icon = '🌨️'
    body = <>{rich(t('invite.banner.melted'), { code: <b className="font-mono tracking-widest">{code.toUpperCase()}</b> })}</>
  } else if (inv.status === 'finished') {
    icon = '📜'
    body = <>{rich(t('invite.banner.finished'), { host: <b>{inv.host ?? t('invite.yourFriends')}</b>, title: <i className="font-display">{inv.title}</i> })}</>
  } else if (inv.seatsLeft <= 0) {
    icon = '🔥'
    body = <>{rich(t('invite.banner.full'), { title: <i className="font-display">{inv.title}</i> })}</>
  } else {
    body = (
      <>
        {rich(t('invite.banner.invited'), { host: <b>{inv.host ?? t('invite.aFriend')}</b>, title: <i className="font-display text-[1.15em]">{inv.title}</i> })}
        <span className="mt-1 block text-[0.82em] opacity-80">{inv.tagline}</span>
        <span className="mt-1.5 block text-[0.82em] font-bold opacity-90">
          {t('invite.banner.pickName')} · {t(inv.members === 1 ? 'invite.banner.friendsInside.one' : 'invite.banner.friendsInside.other', { count: inv.members })} · {seats(t, inv.seatsLeft)}{inv.status === 'playing' ? ` · ${t('invite.banner.underWay')}` : ''}
        </span>
      </>
    )
  }
  return (
    <div role="status" className={`animate-pop mb-5 flex items-start gap-3 rounded-2xl border-2 px-4 py-3 text-sm leading-snug ${tone}`}>
      <span aria-hidden className="mt-0.5 animate-swing text-2xl">{icon}</span>
      <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">{body}</p>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------
// In the room: why a shared link could not be joined, and what to do about it.

export type JoinProblem =
  | { kind: 'other'; target: RoomInvite | null; other: string; otherInv: RoomInvite | null }
  | { kind: 'full' | 'finished'; target: RoomInvite }
  | { kind: 'unknown' }
  | { kind: 'error'; message: string }

/** Turn a failed POST /rooms/:code/join into a friendly problem, or null if it's something else entirely. */
export async function joinProblem(err: unknown, code: string, myRoom: string | null): Promise<JoinProblem | null> {
  if (!(err instanceof ApiError)) return null
  if (err.status === 404) return { kind: 'unknown' }
  if (err.status !== 409) return null
  const safe = (c: string) => fetchRoomInvite(c).catch(() => null)
  if (myRoom && myRoom !== code) {
    const [target, otherInv] = await Promise.all([safe(code), safe(myRoom)])
    // a finished tale can't be joined, so never offer to leave your group for it
    if (target?.status === 'finished') return { kind: 'finished', target }
    return { kind: 'other', target, other: myRoom, otherInv }
  }
  const target = await safe(code)
  if (target?.status === 'finished') return { kind: 'finished', target }
  if (target && target.seatsLeft <= 0) return { kind: 'full', target }
  return { kind: 'error', message: err.message }
}

/** Full-screen, tale-themed card for a join problem. `onJoined` → the caller re-enters the room. */
export function JoinProblemCard({ problem, code, onJoined }: { problem: JoinProblem; code: string; onJoined: () => void }) {
  const t = useT()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const target = 'target' in problem ? problem.target : null
  const spooky = target?.theme === 'dark'
  const title = target?.title ?? t('invite.room', { code })
  const lobby = () => { sfx.play('click'); router.push('/lobby') }

  const switchRooms = async () => {
    if (busy) return
    setBusy(true); setErr(null); sfx.play('click')
    try {
      await api('/rooms/leave', {})
      await api(`/rooms/${code}/join`, {})
      sfx.play('magic')
      onJoined()
    } catch (e) {
      setErr((e as Error).message); sfx.play('fail')
      setBusy(false)
    }
  }

  let icon = '🌨️', heading = '', text: React.ReactNode = null, actions: React.ReactNode
  switch (problem.kind) {
    case 'other': {
      const otherName = problem.otherInv?.title ?? t('invite.room', { code: problem.other })
      icon = '🧣'
      heading = t('invite.other.heading')
      text = <>{rich(t('invite.other.text'), { other: <b>{otherName}</b>, otherWith: problem.otherInv?.host ? t('invite.with', { name: problem.otherInv.host }) : null, title: <b>{title}</b>, targetWith: target?.host ? t('invite.with', { name: target.host }) : null })}</>
      actions = (
        <>
          <button onClick={() => void switchRooms()} disabled={busy} aria-busy={busy} className="btn-primary max-w-full px-5 py-2.5 font-bold leading-tight [overflow-wrap:anywhere]">
            {busy ? t('invite.other.busy') : t('invite.other.leaveJoin', { title: target?.title ?? code })}
          </button>
          <button onClick={() => { sfx.play('click'); router.push(`/room/${problem.other}`) }} className="btn-ghost max-w-full rounded-xl px-5 py-2.5 font-semibold leading-tight [overflow-wrap:anywhere]">
            {t('invite.other.back', { title: problem.otherInv?.title ?? t('invite.myGroup') })}
          </button>
        </>
      )
      break
    }
    case 'full':
      icon = spooky ? '🕯️' : '🔥'
      heading = spooky ? t('invite.full.spookyHeading') : t('invite.full.heading')
      text = <>{rich(t('invite.full.text', { where: spooky ? t('invite.full.candle') : t('invite.full.fire') }), { title: <b>{title}</b> })}</>
      actions = <button onClick={lobby} className="btn-primary max-w-full px-5 py-2.5 font-bold leading-tight [overflow-wrap:anywhere]">{t('invite.full.find')}</button>
      break
    case 'finished':
      icon = '📜'
      heading = t('invite.finished.heading')
      text = <>{rich(t('invite.finished.text'), { title: <b>{title}</b>, sawIt: target?.host ? t('invite.finished.sawIt', { host: target.host }) : null })}</>
      actions = (
        <>
          <a href={`/room/${code}/chronicle`} className="chip px-5 py-2.5 font-bold">{t('invite.finished.storybook')}</a>
          <button onClick={lobby} className="btn-primary max-w-full px-5 py-2.5 font-bold leading-tight [overflow-wrap:anywhere]">{t('lobby.finished.startNew')}</button>
        </>
      )
      break
    case 'unknown':
      icon = '❄️'
      heading = t('invite.unknown.heading')
      text = <>{rich(t('invite.unknown.text'), { code: <b className="font-mono tracking-widest">{code}</b> })}</>
      actions = <button onClick={lobby} className="btn-primary max-w-full px-5 py-2.5 font-bold leading-tight [overflow-wrap:anywhere]">{t('invite.toLobby')}</button>
      break
    case 'error':
      heading = t('invite.error.heading')
      text = problem.message
      actions = <button onClick={lobby} className="btn-primary max-w-full px-5 py-2.5 font-bold leading-tight [overflow-wrap:anywhere]">{t('lobby.backToLobby')}</button>
      break
  }

  return (
    <div className={`flex h-svh w-full items-center justify-center p-6 ${spooky ? 'bg-[radial-gradient(ellipse_at_70%_10%,#1d2a4a,#05070f_70%)]' : 'bg-[radial-gradient(ellipse_at_50%_100%,#5a2f3c,#0b1530_70%)]'}`}>
      <div role="alert" className="frame w-full max-w-md animate-pop p-7 text-center">
        <div className="animate-float text-5xl" aria-hidden>{icon}</div>
        <h1 className="mt-3 font-display text-3xl font-normal">{heading}</h1>
        <p className="mt-2 leading-relaxed text-[color:var(--frame-text)]/85">{text}</p>
        {err && <p className="paper mt-4 px-3 py-2 text-sm font-semibold">🧊 {err}</p>}
        <div className="mt-6 flex flex-wrap justify-center gap-3">{actions}</div>
      </div>
    </div>
  )
}
