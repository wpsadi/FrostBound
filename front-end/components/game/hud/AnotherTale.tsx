'use client'
/**
 * "Another tale, same friends?" — the way out of a finished tale.
 * POST /rooms/:code/again either starts the group's next tale (a fresh one none of them has played, same
 * pace, last tree's baubles carried along) or, when a friend already did (`room.nextRoom`), joins theirs.
 */
import { useState, type MouseEvent } from 'react'
import { useRouter } from 'next/navigation'
import { api } from '@/lib/api'
import { sfx } from '@/lib/audio/lazy'
import { useT } from '@/lib/i18n/client'
import { burst } from '@/components/ui/burst'
import type { NextRoom } from '@/lib/game/protocol'

type Again = { code: string; created: boolean; title: string }

export function useAnotherTale(code: string) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const go = async (e?: MouseEvent<HTMLElement>) => {
    if (busy) return
    if (e?.currentTarget) burst(e.currentTarget, { glyphs: ['❄', '✦', '🎄', '✧'], count: 14, spread: 80, size: 14 })
    setBusy(true); setError(null); sfx.play('magic')
    try {
      const r = await api<Again>(`/rooms/${code}/again`, {})
      // we are certainly a member now: let the room open its socket right away
      try { sessionStorage.setItem('fb:fresh-room', r.code) } catch { /* private mode */ }
      sfx.play('unlock')
      router.push(`/room/${r.code}`)
    } catch (err) {
      setError((err as Error).message); sfx.play('fail'); setBusy(false)
    }
  }
  return { go, busy, error }
}

/** The big finale button, or — once a friend shook the globe — the "join them" banner. */
export function AnotherTale({ code, next, me, compact = false }: { code: string; next?: NextRoom | null; me?: string; compact?: boolean }) {
  const t = useT()
  const { go, busy, error } = useAnotherTale(code)
  const friend = next && next.by !== me ? next : null
  const label = busy ? t('finale.again.shaking') : friend ? t('finale.again.joinFriend', { name: friend.by }) : t('finale.again.label')
  return (
    <div className={`flex flex-col items-center gap-1.5 ${compact ? '' : 'mt-4'}`}>
      {friend && !compact && (
        <p className="tag ks-rise py-1 pr-3 pl-5 text-[13px] font-bold" role="status">
          🎄 <b>{friend.by}</b> {t('finale.again.startedNew')} <i className="font-display">“{friend.title}”</i>. {t('finale.again.joinThem')}
        </p>
      )}
      <button
        type="button"
        onClick={(e) => void go(e)}
        disabled={busy}
        aria-busy={busy}
        className={`btn-primary btn-pine inline-flex items-center justify-center gap-2 font-bold ${compact ? 'px-4 py-2 text-sm shadow-lg' : 'px-6 py-3 text-lg'}`}
      >
        <span aria-hidden className={busy ? 'inline-block animate-spin' : ''}>{busy ? '❄' : '🎄'}</span>
        {compact && friend ? <span className="max-w-[70vw] truncate">{t('finale.again.compact', { name: friend.by, title: friend.title })}</span> : label}
      </button>
      {!compact && !friend && <p className="text-[12px] opacity-75">{t('finale.again.sub')}</p>}
      {error && <p role="alert" className="text-[12px] font-bold text-[color:var(--berry,#b8323f)]">{error}</p>}
    </div>
  )
}
