import type { ReactNode } from 'react'
import { cn } from './cn'

/**
 * Paper-label tooltip on hover / keyboard focus (CSS only, hidden on touch).
 * Purely visual — give the trigger its own aria-label.
 */
export function Tooltip({ label, side = 'top', children, className }: { label: ReactNode; side?: 'top' | 'bottom' | 'left' | 'right'; children: ReactNode; className?: string }) {
  return (
    <span className={cn('tip-wrap', className)}>
      {children}
      <span aria-hidden className="tip" data-side={side}>{label}</span>
    </span>
  )
}
