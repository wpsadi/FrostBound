'use client'
/**
 * Snowball mini-mode HUD: a small chip with the room's shared "snow score" (every hit by anyone,
 * all-vs-the-village) plus a keyboard/touch "throw" button. Scores come from the server's per-player
 * stats, so nobody needs a new message; the toss itself is the engine's existing `fb:throw`.
 */
import { useEffect, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
import { useT } from '@/lib/i18n/client'

export function SnowChip() {
  const tr = useT()
  const stats = useGame((s) => s.room?.stats)
  const me = useGame((s) => s.user?.username)
  const total = stats ? Object.values(stats).reduce((n, p) => n + (p.hits || 0), 0) : 0
  const mine = (me && stats?.[me]?.hits) || 0
  const prev = useRef(total)
  const [pop, setPop] = useState(false)
  useEffect(() => {
    if (total > prev.current) { setPop(true); const t = window.setTimeout(() => setPop(false), 600); prev.current = total; return () => clearTimeout(t) }
    prev.current = total
  }, [total])
  return (
    <div style={{ bottom: 'calc(var(--hud-b, 0.75rem) + var(--hud-act-h, 3.75rem) + 3.5rem)' }} data-hud-chip className="pointer-events-auto absolute left-1/2 z-[18] flex max-w-[calc(100%-2rem)] -translate-x-1/2 whitespace-nowrap items-center gap-2 rounded-full bg-black/45 py-1 pl-1 pr-3 text-xs text-white backdrop-blur-sm">
      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event('fb:throw'))}
        aria-label={tr('a11y.throwSpace')}
        className="grid size-8 place-items-center [@media(pointer:coarse)]:hidden rounded-full bg-white/90 text-base shadow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:scale-90 motion-reduce:transition-none"
      >
        ❄️
      </button>
      <span role="status" aria-live="polite" className={`tabular-nums transition-transform motion-reduce:transition-none ${pop ? 'scale-110' : ''}`}>
        Snow score <b>{total}</b>
        <span className="opacity-70"> · you {mine}</span>
      </span>
    </div>
  )
}
