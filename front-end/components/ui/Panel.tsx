'use client'
import { useId, useRef, type ComponentProps, type ReactNode } from 'react'
import { IconButton } from './Button'
import { IconClose } from './icons'
import { cn } from './cn'
import { useDialog } from './a11y'

export type Material = 'frame' | 'paper' | 'chip' | 'well'

/** A surface made of the village's materials: snow-capped walnut / misted iron (frame), parchment, gingerbread, or a recessed well. */
export function Panel({ material = 'frame', flat, className, ...rest }: ComponentProps<'div'> & { material?: Material; flat?: boolean }) {
  return <div {...rest} className={cn(material, material === 'frame' && flat && 'frame-flat', className)} />
}

/** Holly garland divider. */
export function GarlandRule({ className }: { className?: string }) {
  return <div aria-hidden className={cn('garland-rule', className)} />
}

/**
 * The crafted modal: veil + snow-capped frame, medallion icon, gilded title, twig close button,
 * Escape (topmost dialog only), focus moved in, Tab trapped, and focus restored on close.
 */
export function Modal({ title, subtitle, icon, onClose, children, wide, footer, bodyClassName, closeLabel = 'Close' }: {
  title: ReactNode
  subtitle?: ReactNode
  icon?: ReactNode
  onClose: () => void
  children: ReactNode
  wide?: boolean
  footer?: ReactNode
  bodyClassName?: string
  closeLabel?: string
}) {
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  // focus in, Tab trapped, Escape closes only the topmost dialog, focus restored to the opener on close
  useDialog(box, onClose)
  return (
    <div className="modal-veil absolute inset-0 z-40 flex items-center justify-center p-3 sm:p-5" onClick={onClose}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-t`}
        tabIndex={-1}
        className={cn('frame flex max-h-[90vh] w-full flex-col animate-pop outline-none', wide ? 'max-w-4xl' : 'max-w-xl')}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center gap-3 px-4 pt-4 pb-2 sm:px-5">
          {icon && <span aria-hidden className="medallion">{icon}</span>}
          <div className="min-w-0 flex-1">
            <h2 id={`${id}-t`} className="gilded font-display text-2xl leading-tight sm:text-[1.7rem]">{title}</h2>
            {subtitle && <div className="mt-0.5 truncate text-xs text-frame-text/80">{subtitle}</div>}
          </div>
          <IconButton label={closeLabel} title={`${closeLabel} (Esc)`} onClick={onClose} sound={null}><IconClose size={16} /></IconButton>
        </header>
        <GarlandRule className="mx-4 sm:mx-5" />
        <div className={cn('scroll-thin min-h-0 overflow-y-auto p-4 sm:p-5', bodyClassName)}>{children}</div>
        {footer && <div className="px-4 pb-4 sm:px-5">{footer}</div>}
      </div>
    </div>
  )
}
