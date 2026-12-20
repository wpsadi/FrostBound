'use client'
import { useCallback, useEffect, useRef, useState, type ComponentProps, type MouseEvent, type ReactNode } from 'react'
import { Loader, useDelayedFlag } from './Loader'
import { cn } from './cn'
import s from './loader.module.css'

/**
 * Busy states for anything that talks to the network.
 *
 *  - `<BusyButton busy={sending} busyLabel="Sending…" className="btn-primary …">Send</BusyButton>`
 *    The pressed/busy look (sunk 1px, `aria-busy`, `data-busy`, `cursor: progress`) is applied in the
 *    same frame as the click. The label → snow-globe swap waits ~150ms and then holds ≥400ms, so a fast
 *    round-trip never flickers. Both faces share one grid cell, so the button never changes size.
 *  - `onClick` may return a Promise: the button is then busy by itself until it settles (no state needed).
 *  - `useBusy()` → `[busy, run]` for the same thing outside a button: `run(() => api(...))` ignores
 *    re-entry while one is in flight.
 *  - `<BusyFace busy busyLabel>` is just the face swap, for existing button components (e.g. BigButton).
 */

export function useBusy() {
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (inFlight.current) return undefined
    inFlight.current = true
    setBusy(true)
    try { return await fn() } finally {
      inFlight.current = false
      if (alive.current) setBusy(false)
    }
  }, [])
  return [busy, run] as const
}

/** Children, or (while busy) a tiny snow globe + `busyLabel`, overlaid in the same grid cell so nothing jumps. */
export function BusyFace({ busy, busyLabel, children, delay = 150, min = 400 }: { busy: boolean; busyLabel?: ReactNode; children: ReactNode; delay?: number; min?: number }) {
  const show = useDelayedFlag(busy, { delay, min })
  return (
    <span className={s.stack}>
      <span className={s.face} data-off={show || undefined}>{children}</span>
      <span className={s.face} data-off={!show || undefined} aria-hidden={!show}>
        {show ? <Loader size="button" label={busyLabel} /> : (
          // static stand-in with the busy face's footprint, so the swap never resizes the button
          <span className="inline-flex items-center gap-[0.45em]"><span className="inline-block h-[1.36em] w-[1.15em]" />{busyLabel}</span>
        )}
      </span>
    </span>
  )
}

export type BusyButtonProps = Omit<ComponentProps<'button'>, 'onClick'> & {
  busy?: boolean
  /** text next to the little globe while busy (default: globe only, over the hidden label) */
  busyLabel?: ReactNode
  /** may return a Promise → busy until it settles */
  onClick?: (e: MouseEvent<HTMLButtonElement>) => unknown
}

export function BusyButton({ busy: busyProp, busyLabel, onClick, disabled, className, children, type = 'button', ...rest }: BusyButtonProps) {
  const [self, setSelf] = useState(false)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const busy = !!busyProp || self
  return (
    <button
      type={type}
      {...rest}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      data-busy={busy || undefined}
      className={cn(s.busyBtn, className)}
      onClick={(e) => {
        if (busy) { e.preventDefault(); return }
        const r = onClick?.(e)
        if (r && typeof (r as Promise<unknown>).then === 'function') {
          setSelf(true)
          ;(r as Promise<unknown>).then(
            () => { if (alive.current) setSelf(false) },
            () => { if (alive.current) setSelf(false) },
          )
        }
      }}
    >
      <BusyFace busy={busy} busyLabel={busyLabel}>{children}</BusyFace>
    </button>
  )
}
