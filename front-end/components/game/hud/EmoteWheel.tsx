'use client'
/**
 * Emote wheel: hold G (or long-press the touch "Emote" bauble) for a radial menu of the six emotes + the dance.
 *  - Mouse / touch: move over a slice and let go of G (or tap it).
 *  - Keyboard only: tap G, then arrows / Tab / 1-7 to pick, Enter or Space to send, Esc to close.
 * Sending reuses the engine's own emote keys (1-6, Z) via a synthetic keydown, so the server, bubbles and
 * photo-mode posing all behave exactly like pressing the key.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'

const SLICES = [
  { k: '1', e: '👋', id: 'wave', c: '#4f9fd6' },
  { k: '2', e: '😂', id: 'laugh', c: '#e5b454' },
  { k: '3', e: '❤️', id: 'love', c: '#d23a46' },
  { k: '4', e: '🎉', id: 'party', c: '#8a5cd6' },
  { k: '5', e: '😮', id: 'wow', c: '#3f8a52' },
  { k: '6', e: '🤔', id: 'hmm', c: '#c77a3a' },
  { k: 'z', e: '💃', id: 'dance', c: '#a2387f' },
] as const
const R = 104
const typing = () => {
  const el = document.activeElement as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
}

export function EmoteWheel() {
  const t = useT()
  const playing = useGame((s) => s.room?.status === 'playing')
  const panel = useGame((s) => s.panel)
  const [open, setOpen] = useState(false)
  const [sel, setSel] = useState(0)
  const [held, setHeld] = useState(false)
  const openRef = useRef(false)
  const selRef = useRef(-1)
  const heldRef = useRef(false)
  const back = useRef<HTMLElement | null>(null)
  const btns = useRef<(HTMLButtonElement | null)[]>([])

  const show = useCallback((fromKey: boolean) => {
    if (openRef.current) return
    openRef.current = true; heldRef.current = fromKey; selRef.current = -1
    back.current = document.activeElement as HTMLElement | null
    setHeld(fromKey); setSel(0); setOpen(true); sfx.play('open', { volume: 0.4 })
  }, [])
  const hide = useCallback(() => {
    if (!openRef.current) return
    openRef.current = false; heldRef.current = false
    setOpen(false); setHeld(false)
    const b = back.current; back.current = null
    if (b && b !== document.body && b.isConnected) b.focus({ preventScroll: true })
  }, [])
  const send = useCallback((i: number) => {
    const m = SLICES[i]
    hide()
    if (!m) return
    window.dispatchEvent(new KeyboardEvent('keydown', { key: m.k }))
    setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { key: m.k })), 60)
  }, [hide])
  const pick = useCallback((i: number) => {
    const n = (i + SLICES.length) % SLICES.length
    selRef.current = n; setSel(n); btns.current[n]?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    if (!playing) return
    const down = (e: KeyboardEvent) => {
      if (openRef.current) {
        const k = e.key
        const n = Number(k)
        let used = true
        if (k === 'Escape') hide()
        else if (k === 'ArrowRight' || k === 'ArrowDown') pick(sel + 1)
        else if (k === 'ArrowLeft' || k === 'ArrowUp') pick(sel - 1)
        else if (k === 'Enter' || k === ' ') send(sel)
        else if (n >= 1 && n <= 7) send(n - 1)
        else if (k.toLowerCase() === 'z') send(6)
        else if (k.toLowerCase() === 'g') { if (e.repeat) { /* held */ } else hide() }
        else used = k !== 'Tab'
        if (used) { e.preventDefault(); e.stopImmediatePropagation() }
        return
      }
      if (e.key.toLowerCase() !== 'g' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing() || useGame.getState().panel) return
      e.preventDefault(); show(true)
    }
    const up = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'g' || !openRef.current || !heldRef.current) return
      heldRef.current = false; setHeld(false)
      if (selRef.current >= 0) send(selRef.current) // released on a slice → send it; otherwise stay open for the keyboard
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    return () => { window.removeEventListener('keydown', down, true); window.removeEventListener('keyup', up, true) }
  }, [playing, sel, show, hide, send, pick])

  // touch: long-press the Emote bauble (the short tap keeps fanning out the quick baubles)
  useEffect(() => {
    if (!playing) return
    let timer = 0
    let fired = false
    const clear = () => { clearTimeout(timer) }
    const onDown = (e: PointerEvent) => {
      if (!(e.target as HTMLElement | null)?.closest?.('[data-coach="emote"]')) return
      fired = false; clear()
      timer = window.setTimeout(() => { fired = true; show(false) }, 480)
    }
    const swallow = (e: Event) => {
      if (fired && (e.target as HTMLElement | null)?.closest?.('[data-coach="emote"]')) { fired = false; e.stopPropagation(); e.preventDefault() }
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('pointerup', clear, true)
    window.addEventListener('pointercancel', clear, true)
    window.addEventListener('click', swallow, true)
    return () => {
      clear()
      window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('pointerup', clear, true)
      window.removeEventListener('pointercancel', clear, true); window.removeEventListener('click', swallow, true)
    }
  }, [playing, show])

  // keep the keyboard focus inside the wheel; close if a panel opens
  useEffect(() => { if (open) btns.current[0]?.focus({ preventScroll: true }) }, [open])
  useEffect(() => { if (panel) hide() }, [panel, hide])

  if (!open) return null
  const cur = SLICES[sel]
  return (
    <div className="pointer-events-none fixed inset-0 z-[60] grid place-items-center" aria-live="polite">
      <div className="pointer-events-auto absolute inset-0 bg-black/30" onPointerDown={hide} aria-hidden />
      <div role="menu" aria-label={t('emote.wheel.title')} className="relative size-[260px] animate-pop select-none motion-reduce:animate-none" style={{ touchAction: 'none' }}>
        <div aria-hidden className="absolute inset-[34px] rounded-full border-2 border-white/30 bg-[radial-gradient(circle,rgba(255,214,138,0.28),rgba(10,20,45,0.72))] shadow-[0_0_60px_-6px_var(--glow,#ffd68a)] backdrop-blur-sm" />
        <div className="pointer-events-none absolute inset-0 grid place-items-center px-20 text-center font-display text-sm leading-tight text-white">
          {cur ? t(`emote.${cur.id}` as DictKey) : null}
        </div>
        {SLICES.map((m, i) => {
          const a = (i / SLICES.length) * Math.PI * 2 - Math.PI / 2
          const on = i === sel
          return (
            <button
              key={m.id}
              ref={(el) => { btns.current[i] = el }}
              type="button"
              role="menuitem"
              tabIndex={on ? 0 : -1}
              data-on={on}
              aria-label={`${t(`emote.${m.id}` as DictKey)} (${i + 1})`}
              className="fb-wheel-slice absolute grid size-14 place-items-center rounded-full text-2xl text-white shadow-lg outline-offset-2 focus-visible:outline-[3px] focus-visible:outline-white"
              style={{ left: 130 + Math.cos(a) * R, top: 130 + Math.sin(a) * R, transform: 'translate(-50%, -50%)', background: m.c, boxShadow: on ? `0 0 22px 2px ${m.c}` : undefined }}
              onPointerEnter={() => { selRef.current = i; setSel(i) }}
              onFocus={() => { selRef.current = i; setSel(i) }}
              onClick={() => send(i)}
            >
              <span aria-hidden>{m.e}</span>
            </button>
          )
        })}
      </div>
      <p className="pointer-events-none absolute bottom-[12%] max-w-[80vw] rounded-full bg-black/55 px-3 py-1 text-center text-xs text-white">{held ? t('emote.wheel.open') : t('emote.wheel.hint')}</p>
    </div>
  )
}
