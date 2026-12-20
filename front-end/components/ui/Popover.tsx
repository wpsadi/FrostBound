'use client'
import { useEffect, useRef, type ReactNode } from 'react'
import { cn } from './cn'

/**
 * Controlled parchment popover anchored to its trigger. Closes on outside pointer-down and Escape.
 * Render the trigger yourself (pass `aria-expanded={open}`), and toggle `open` from it.
 */
export function Popover({ open, onClose, trigger, children, label, side = 'top', align = 'end', className, cardClassName }: {
  open: boolean
  onClose: () => void
  trigger: ReactNode
  children: ReactNode
  label: string
  side?: 'top' | 'bottom'
  align?: 'start' | 'center' | 'end'
  className?: string
  cardClassName?: string
}) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => { if (root.current && !root.current.contains(e.target as Node)) onClose() }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
      ;(root.current?.querySelector('[aria-expanded]') as HTMLElement | null)?.focus()
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key, true)
    return () => { window.removeEventListener('pointerdown', down, true); window.removeEventListener('keydown', key, true) }
  }, [open, onClose])
  const pos = cn(
    side === 'top' ? 'bottom-[calc(100%+10px)]' : 'top-[calc(100%+10px)]',
    align === 'end' ? 'right-0' : align === 'start' ? 'left-0' : 'left-1/2 -translate-x-1/2',
  )
  return (
    <div ref={root} className={cn('relative', className)}>
      {trigger}
      {open && (
        <div role="dialog" aria-label={label} className={cn('pop-card', pos, cardClassName)}>
          {children}
        </div>
      )}
    </div>
  )
}
