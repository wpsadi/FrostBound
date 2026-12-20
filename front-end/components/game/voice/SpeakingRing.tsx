'use client'
/**
 * <SpeakingRing user="ana" />   — a soft glowing halo that blooms while `user` talks in the room call.
 *
 * Two ways to use it:
 *   <span className="relative"><Portrait …/><SpeakingRing user={u} /></span>      overlay (fills the parent)
 *   <SpeakingRing user={u}><Portrait …/></SpeakingRing>                           wrapper
 * No re-renders while talking: a rAF loop writes the smoothed level into a CSS variable.
 */
import { useEffect, useRef, type ReactNode } from 'react'
import { voiceLevel } from '@/lib/voice/store'
import { cn } from '@/components/ui/cn'
import css from './voice.module.css'

export function SpeakingRing({ user, children, className, inset = -3 }: { user: string; children?: ReactNode; className?: string; inset?: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let raf = 0
    let shown = -1
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const el = ref.current
      if (!el) return
      const v = voiceLevel(user)
      const q = Math.round(v * 40) / 40
      if (q === shown) return
      shown = q
      el.style.setProperty('--lvl', String(q))
      el.dataset.speaking = q > 0.08 ? '1' : '0'
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [user])
  const ring = (
    <span
      ref={ref}
      aria-hidden
      data-voice-ring={user}
      className={cn(css.ring, 'pointer-events-none absolute rounded-full')}
      style={{ inset, ['--lvl' as string]: 0 }}
    />
  )
  if (!children) return <span className={cn('contents', className)}>{ring}</span>
  return (
    <span className={cn('relative inline-grid place-items-center', className)}>
      {children}
      {ring}
    </span>
  )
}
