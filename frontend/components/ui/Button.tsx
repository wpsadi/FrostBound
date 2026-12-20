'use client'
import type { ComponentProps, MouseEvent, PointerEvent, ReactNode } from 'react'
import { sfx, type SfxName } from '@/lib/audio/sfx'
import { burst, type BurstOptions } from './burst'
import { cn } from './cn'

type Feedback = {
  /** sound on click (default 'click'); pass null when the handler already plays one */
  sound?: SfxName | null
  /** soft sound on hover (default: on for primary / seals) */
  hoverSound?: boolean
  /** particle pop on click: true = snowflakes, or custom options */
  sparkle?: boolean | BurstOptions
}

function withFeedback<E extends HTMLElement>(
  { sound = 'click', hoverSound = false, sparkle = false }: Feedback,
  onClick: ((e: MouseEvent<E>) => void) | undefined,
  onPointerEnter: ((e: PointerEvent<E>) => void) | undefined,
) {
  return {
    onClick: (e: MouseEvent<E>) => {
      if (sound) sfx.play(sound, { volume: sound === 'click' ? 0.7 : 1 })
      if (sparkle) burst(e.currentTarget, sparkle === true ? undefined : sparkle)
      onClick?.(e)
    },
    onPointerEnter: (e: PointerEvent<E>) => {
      if (hoverSound && e.pointerType === 'mouse') sfx.play('hover', { volume: 0.25 })
      onPointerEnter?.(e)
    },
  }
}

export type ButtonVariant = 'primary' | 'pine' | 'plum' | 'secondary' | 'ghost'
export type ButtonSize = 'sm' | 'md' | 'lg'

const VARIANT: Record<ButtonVariant, string> = {
  primary: 'btn-primary',
  pine: 'btn-primary btn-pine',
  plum: 'btn-primary btn-plum',
  secondary: 'chip font-bold',
  ghost: 'btn-ghost font-semibold',
}
const SIZE: Record<ButtonSize, string> = {
  sm: 'px-3 py-1.5 text-xs gap-1.5',
  md: 'px-4 py-2 text-sm gap-2',
  lg: 'px-5 py-2.5 text-base gap-2',
}

export type ButtonProps = ComponentProps<'button'> & Feedback & { variant?: ButtonVariant; size?: ButtonSize; icon?: ReactNode }

/** The one button: glossy ornament (primary/pine/plum), iced gingerbread (secondary) or quiet ghost. */
export function Button({ variant = 'primary', size = 'md', icon, sound, hoverSound, sparkle, className, children, onClick, onPointerEnter, type = 'button', ...rest }: ButtonProps) {
  const isPrimary = variant === 'primary' || variant === 'pine' || variant === 'plum'
  const fb = withFeedback<HTMLButtonElement>({ sound, hoverSound: hoverSound ?? isPrimary, sparkle }, onClick, onPointerEnter)
  return (
    <button type={type} {...rest} {...fb} className={cn('inline-flex items-center justify-center whitespace-nowrap', VARIANT[variant], SIZE[size], className)}>
      {icon && <span aria-hidden className="inline-grid shrink-0 place-items-center">{icon}</span>}
      {children}
    </button>
  )
}

export type WaxSealButtonProps = ComponentProps<'button'> & Feedback & {
  /** px diameter (default 44) */
  size?: number
  /** accessible name (seals usually only show a glyph) */
  label: string
}

/** A round wax seal that tilts and presses — for confirm / send / cast actions. */
export function WaxSealButton({ size = 44, label, sound = 'pop', hoverSound = true, sparkle = true, className, style, children, onClick, onPointerEnter, type = 'button', ...rest }: WaxSealButtonProps) {
  const fb = withFeedback<HTMLButtonElement>({ sound, hoverSound, sparkle: sparkle === true ? { glyphs: ['✦', '❄', '✧'], count: 8, spread: 36 } : sparkle }, onClick, onPointerEnter)
  return (
    <button type={type} aria-label={label} title={rest.title ?? label} {...rest} {...fb} className={cn('wax-seal', className)} style={{ ['--seal' as string]: `${size}px`, fontSize: Math.round(size * 0.4), ...style }}>
      <span className="relative z-[1] grid place-items-center">{children}</span>
    </button>
  )
}

export type IconButtonProps = ComponentProps<'button'> & Feedback & {
  label: string
  /** px diameter (default 36) */
  size?: number
  /** on parchment surfaces */
  onPaper?: boolean
  badge?: ReactNode
}

/** Round carved knob (frame) or paper button (onPaper) holding a single icon, with optional count badge. */
export function IconButton({ label, size = 36, onPaper, badge, sound, hoverSound, sparkle, className, style, children, onClick, onPointerEnter, type = 'button', ...rest }: IconButtonProps) {
  const fb = withFeedback<HTMLButtonElement>({ sound, hoverSound, sparkle }, onClick, onPointerEnter)
  return (
    <button type={type} aria-label={label} {...rest} {...fb} className={cn('icon-btn', onPaper && 'icon-btn-paper', className)} style={{ ['--ib' as string]: `${size}px`, ...style }}>
      {children}
      {badge !== undefined && badge !== null && badge !== false && <span className="badge" aria-hidden>{badge}</span>}
    </button>
  )
}
