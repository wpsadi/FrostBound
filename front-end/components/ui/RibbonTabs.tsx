'use client'
import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { sfx } from '@/lib/audio/sfx'
import { cn } from './cn'

export type RibbonTab<T extends string> = { id: T; label: ReactNode; icon?: ReactNode; badge?: ReactNode }

/** Satin ribbon tabs with notched tails. Arrow keys / Home / End move between tabs (roving focus, selection follows focus). */
export function RibbonTabs<T extends string>({ tabs, value, onChange, label, className, idBase }: {
  tabs: readonly RibbonTab<T>[]
  value: T | null
  onChange: (id: T) => void
  label: string
  className?: string
  /** prefix for tab / panel ids (aria-controls = `${idBase}-panel`) */
  idBase?: string
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const n = e.key === 'ArrowRight' ? (i + 1) % tabs.length
      : e.key === 'ArrowLeft' ? (i - 1 + tabs.length) % tabs.length
      : e.key === 'Home' ? 0
      : e.key === 'End' ? tabs.length - 1
      : -1
    if (n < 0 || n === i) return
    e.preventDefault()
    refs.current[n]?.focus()
    const t = tabs[n]
    if (t) { sfx.play('tick', { volume: 0.5 }); onChange(t.id) }
  }
  return (
    <div role="tablist" aria-label={label} aria-orientation="horizontal" className={cn('flex items-center gap-1', className)}>
      {tabs.map((t, i) => {
        const sel = t.id === value
        return (
          <button
            key={t.id}
            ref={(el) => { refs.current[i] = el }}
            type="button"
            role="tab"
            id={idBase ? `${idBase}-tab-${t.id}` : undefined}
            aria-selected={sel}
            aria-controls={idBase ? `${idBase}-panel` : undefined}
            tabIndex={sel || (value === null && i === 0) ? 0 : -1}
            onKeyDown={(e) => onKey(e, i)}
            onClick={() => { if (!sel) sfx.play('tick', { volume: 0.6 }); onChange(t.id) }}
            className="ribbon-tab"
          >
            {t.icon && <span aria-hidden className="text-[0.95em] leading-none">{t.icon}</span>}
            {t.label}
            {t.badge}
          </button>
        )
      })}
    </div>
  )
}
