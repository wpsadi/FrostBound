'use client'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from './cn'

/** Cosy inset input with a candle-glow focus ring. Optional leading glyph and trailing slot (e.g. a seal). */
export function Field({ lead, trail, className, inputClassName, ...rest }: ComponentProps<'input'> & { lead?: ReactNode; trail?: ReactNode; inputClassName?: string }) {
  if (!lead && !trail) return <input {...rest} className={cn('field min-w-0 px-3 py-2 text-sm', className)} />
  return (
    <div className={cn('relative flex min-w-0 items-center', className)}>
      {lead && <span aria-hidden className="pointer-events-none absolute left-3 grid place-items-center text-paper-ink/60">{lead}</span>}
      <input {...rest} className={cn('field w-full min-w-0 py-2 text-sm', lead ? 'pl-9' : 'pl-3', trail ? 'pr-12' : 'pr-3', inputClassName)} />
      {trail && <span className="absolute right-1 grid place-items-center">{trail}</span>}
    </div>
  )
}

/** Themed select (holly-berry chevron). */
export function Select({ className, children, ...rest }: ComponentProps<'select'>) {
  return <select {...rest} className={cn('field min-w-0 py-2 pl-3 text-sm', className)}>{children}</select>
}

/** Carved wooden (cosy) / bone (spooky) key cap. */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return <kbd className={cn('keycap', className)}>{children}</kbd>
}
