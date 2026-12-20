'use client'
import { cloneElement, isValidElement, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { cn } from './cn'

/**
 * <Tip label="Music & sound"><button aria-label="…">…</button></Tip>
 *
 * A paper-label tooltip for icon-only controls that works everywhere:
 *  - mouse: shows on hover (after a short delay), and on keyboard focus;
 *  - touch: shows on a long-press (~420 ms) and lingers 1.6 s after the finger lifts — a quick tap stays a tap;
 *  - accessible: the label gets an id and the trigger gets `aria-describedby` (role="tooltip").
 * Reuses the `.tip` paper style from globals.css; `data-show` (controls block) forces it visible on touch,
 * where the CSS-only `.tip` is hidden. `Tooltip` (ui/Tooltip.tsx) remains the CSS-only hover variant.
 */
export function Tip({ label, side = 'top', children, className, disabled }: {
  label: ReactNode
  side?: 'top' | 'bottom' | 'left' | 'right'
  children: ReactElement<{ 'aria-describedby'?: string }>
  className?: string
  disabled?: boolean
}) {
  const id = useId()
  const [show, setShow] = useState(false)
  const press = useRef<number | undefined>(undefined)
  const linger = useRef<number | undefined>(undefined)
  useEffect(() => () => { window.clearTimeout(press.current); window.clearTimeout(linger.current) }, [])
  // a tip that is showing hides again on the next scroll / Escape
  useEffect(() => {
    if (!show) return
    const off = (e: Event) => { if (e.type !== 'keydown' || (e as KeyboardEvent).key === 'Escape') setShow(false) }
    window.addEventListener('keydown', off)
    window.addEventListener('scroll', off, true)
    return () => { window.removeEventListener('keydown', off); window.removeEventListener('scroll', off, true) }
  }, [show])

  const child = isValidElement(children)
    ? cloneElement(children, { 'aria-describedby': [children.props['aria-describedby'], id].filter(Boolean).join(' ') })
    : children
  if (disabled) return children
  return (
    <span
      className={cn('tip-wrap', className)}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse') return
        window.clearTimeout(press.current); window.clearTimeout(linger.current)
        press.current = window.setTimeout(() => { setShow(true); try { navigator.vibrate?.(6) } catch { /* no haptics */ } }, 420)
      }}
      onPointerUp={(e) => {
        if (e.pointerType === 'mouse') return
        window.clearTimeout(press.current)
        linger.current = window.setTimeout(() => setShow(false), 1600)
      }}
      onPointerCancel={() => { window.clearTimeout(press.current); setShow(false) }}
      onContextMenu={(e) => { if (show) e.preventDefault() }}
    >
      {child}
      <span id={id} role="tooltip" className="tip" data-side={side} data-show={show || undefined}>{label}</span>
    </span>
  )
}
