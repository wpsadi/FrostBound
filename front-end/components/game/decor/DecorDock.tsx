'use client'
/**
 * The group's decoration box — the HUD half of "decorate the village together".
 *
 *  - a chip ("🎄 Decorate") with the shared box count; it bounces and floats a "+1 💐" when a finished
 *    station drops something in, and shows how festive the village already is
 *  - the tray: every kind the group holds, with counts; picking one enters placement mode
 *    (store.decorMode → the world engine shows rings on free spots + a ghost; click / tap to hang it,
 *    you walk over and put it up yourself)
 *  - the placement hint banner while the mode is on (Esc or Cancel leaves it)
 *
 * Server truth lives in room.decor (inventory is shared by the whole group); nothing here mutates it.
 */
import { useEffect, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { prefersReducedMotion } from '@/components/ui/a11y'
import { Loader, useDelayedFlag } from '@/components/ui/Loader'
import { ActionSlot } from '@/components/game/hud/hudUi'
import { DECOR_INFO, DECOR_KINDS, DECOR_SPOT, type DecorKind } from '@/lib/game/schema'
import { useT } from '@/lib/i18n/client'

const WHERE: Record<'door' | 'eave' | 'ground', { mouse: string; touch: string }> = {
  door: { mouse: 'Click a glowing cottage door', touch: 'Tap a glowing door, then tap again to hang it' },
  eave: { mouse: 'Click a glowing roof edge', touch: 'Tap a glowing roof edge, then tap again' },
  ground: { mouse: 'Click a glowing spot in the snow', touch: 'Tap a glowing spot, then tap again to set it down' },
}

let toldOnce = false

export function DecorDock() {
  const tr = useT()
  const decor = useGame((s) => s.room?.decor)
  const status = useGame((s) => s.room?.status)
  const mode = useGame((s) => s.decorMode)
  const gift = useGame((s) => s.decorGift)
  const [open, setOpen] = useState(false)
  const [pop, setPop] = useState<{ text: string; key: number } | null>(null)
  const lastGift = useRef(gift)

  // a fresh gift: bounce + "+1 💐" + (first time) a toast that says where the box lives
  useEffect(() => {
    if (!gift || gift === lastGift.current) return
    lastGift.current = gift
    if (Date.now() - gift.at > 4000) return
    const counts = new Map<DecorKind, number>()
    for (const k of gift.kinds) counts.set(k, (counts.get(k) ?? 0) + 1)
    const text = [...counts].map(([k, n]) => `+${n} ${DECOR_INFO[k].emoji}`).join('  ')
    setPop({ text, key: gift.at })
    sfx.play('coin', { volume: 0.45 })
    const t = setTimeout(() => setPop(null), 2600)
    if (!toldOnce) {
      toldOnce = true
      const first = gift.kinds[0]!
      useGame.getState().toast(tr('toast.decor.thanks', { item: DECOR_INFO[first].label.toLowerCase() }), 'good')
    }
    return () => clearTimeout(t)
  }, [gift])

  if (!decor || status === 'lobby') return null
  const held = DECOR_KINDS.filter((k) => (decor.inv[k] ?? 0) > 0)
  const total = held.reduce((n, k) => n + (decor.inv[k] ?? 0), 0)
  if (!decor.earned && !decor.placed.length) return null
  const calm = prefersReducedMotion()
  const helpers = new Set(decor.placed.map((d) => d.by)).size

  const choose = (k: DecorKind) => {
    useGame.getState().setDecorMode(k)
    setOpen(false)
    sfx.play('open', { volume: 0.4 })
  }

  return (
    <>
      {/* lives in the Actions zone (bottom-centre bar); the box opens upward out of it */}
      <ActionSlot>
      <div className="pointer-events-auto relative flex items-center">
        <button
          type="button"
          onClick={() => { setOpen((o) => !o); sfx.play('click', { volume: 0.35 }) }}
          aria-expanded={open}
          aria-label={`Decorate the village: ${total} decoration${total === 1 ? '' : 's'} in the group's box`}
          className={`chip relative flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold phone-l:px-2.5 phone-l:py-1 ${pop && !calm ? 'animate-bounce' : ''}`}
        >
          <span aria-hidden className="text-base leading-none">🎄</span>
          <span className="max-md:hidden">Decorate</span>
          <span className={`grid min-w-5 place-items-center rounded-full px-1 text-[11px] tabular-nums ${total ? 'bg-[var(--wax)] text-[var(--wax-text)] shadow-[0_0_8px_var(--glow)]' : 'bg-black/15'}`}>{total}</span>
          {pop && (
            <span key={pop.key} aria-live="polite" className="pointer-events-none absolute right-0 -top-7 animate-pop whitespace-nowrap rounded-full bg-[var(--paper)] px-2 py-0.5 text-xs font-extrabold text-[var(--paper-ink)] shadow-md">
              {pop.text}
            </span>
          )}
        </button>
        {open && (
          <div role="dialog" aria-label={tr('a11y.decorBox')} className="paper absolute bottom-[calc(100%+0.75rem)] left-1/2 z-30 w-[15.5rem] -translate-x-1/2 animate-pop p-3 text-[var(--paper-ink)] phone-l:max-h-[calc(100dvh-var(--hud-act-h)-var(--hud-b)-var(--hud-t)-1.5rem)] phone-l:overflow-y-auto" style={{ rotate: '0.6deg' }}>
            <div className="font-display text-lg leading-tight">Deck the village</div>
            <p className="mb-2 text-[11px] leading-snug opacity-75">Every finished station drops a decoration in the group's box. Anyone can hang them — everyone sees it.</p>
            {held.length ? (
              <ul className="flex flex-col gap-1">
                {held.map((k) => (
                  <li key={k}>
                    <button type="button" onClick={() => choose(k)}
                      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-black/10 focus-visible:outline-2 focus-visible:outline-[var(--rim)] ${mode === k ? 'bg-black/10' : ''}`}>
                      <span aria-hidden className="text-xl leading-none">{DECOR_INFO[k].emoji}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-bold leading-tight">{DECOR_INFO[k].label}</span>
                        <span className="block truncate text-[10.5px] opacity-70">{DECOR_INFO[k].blurb}</span>
                      </span>
                      <span className="rounded-full bg-black/10 px-1.5 text-xs font-extrabold tabular-nums">×{decor.inv[k]}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-lg bg-black/5 px-2 py-2 text-xs italic opacity-80">The box is empty — solve a station to earn more!</p>
            )}
            <div className="garland-rule garland-rule-ink my-2" aria-hidden />
            <div className="text-[11px] opacity-80">
              <b>{decor.placed.length}</b> hung{helpers ? <> by <b>{helpers}</b> friend{helpers === 1 ? '' : 's'}</> : ''} · {decor.earned} earned together
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-black/10" aria-hidden>
              <div className="h-full rounded-full bg-[var(--glow)] shadow-[0_0_6px_var(--glow)] transition-[width] duration-700" style={{ width: `${Math.min(100, decor.earned ? (decor.placed.length / decor.earned) * 100 : 0)}%` }} />
            </div>
          </div>
        )}
      </div>
      </ActionSlot>
      {mode && <PlaceHint kind={mode} left={decor.inv[mode] ?? 0} />}
    </>
  )
}

function PlaceHint({ kind, left }: { kind: DecorKind; left: number }) {
  const touch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches
  const info = DECOR_INFO[kind]
  const where = WHERE[DECOR_SPOT[kind]]
  const cancel = () => { useGame.getState().setDecorMode(null); sfx.play('click', { volume: 0.3 }) }
  // the box ran dry under us (a friend hung the last one): leave the mode
  useEffect(() => { if (left <= 0) useGame.getState().setDecorMode(null) }, [left])
  // busy from the moment my character reaches the spot and sends it, until the server's echo (decorFx by me) or 5s
  const me = useGame((s) => s.user?.username)
  const fx = useGame((s) => s.decorFx)
  const [sentAt, setSentAt] = useState(0)
  useEffect(() => {
    const on = () => setSentAt(Date.now())
    window.addEventListener('fb:decor-place', on)
    return () => window.removeEventListener('fb:decor-place', on)
  }, [])
  useEffect(() => {
    if (!sentAt) return
    const t = setTimeout(() => setSentAt(0), 5000)
    return () => clearTimeout(t)
  }, [sentAt])
  const placing = useDelayedFlag(!!sentAt && !(fx && fx.d.by === me && fx.at >= sentAt), { delay: 120 })
  return (
    <div role="status" className="hud-z-cheer note pointer-events-auto! flex animate-pop items-center gap-2.5 px-3.5 py-2 text-sm">
      <span aria-hidden className="grid text-2xl leading-none">{placing ? <Loader size="button" /> : info.emoji}</span>
      <span className="leading-tight" aria-busy={placing || undefined}>
        <b>{placing ? `Hanging up the ${info.label.toLowerCase()}…` : `Hanging a ${info.label.toLowerCase()}`}</b> <span className="opacity-70">(×{left})</span>
        <span className="block text-xs opacity-80">{touch ? where.touch : where.mouse} — you'll walk over and put it up.{touch ? '' : ' Esc to stop.'}</span>
      </span>
      <button type="button" onClick={cancel} className="chip px-2.5 py-1 text-xs font-bold">Cancel</button>
    </div>
  )
}
