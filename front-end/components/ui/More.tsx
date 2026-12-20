'use client'
import { useId, useState, type ReactNode } from 'react'
import { cn } from './cn'

/** Tiny inline disclosure: essentials first, detail behind "more ›".
 *  `inline` keeps the toggle in the text flow (for a sentence tail);
 *  otherwise the detail opens as a block below the button. */
export function More({ children, label = 'more', less = 'less', inline = false, className }: {
  children: ReactNode
  label?: string
  less?: string
  inline?: boolean
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const Wrap = inline ? 'span' : 'div'
  return (
    <Wrap className={cn(inline ? 'inline' : 'mt-1 block', className)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o) }}
        className="cursor-pointer rounded-sm px-0.5 text-[0.85em] font-bold whitespace-nowrap not-italic opacity-80 underline decoration-dotted underline-offset-2 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-current"
      >
        {open ? `${less} ‹` : `${label} ›`}
      </button>
      <Wrap id={id} hidden={!open} className={inline ? undefined : 'mt-1 animate-pop'}>
        {inline ? <> {children}</> : children}
      </Wrap>
    </Wrap>
  )
}
