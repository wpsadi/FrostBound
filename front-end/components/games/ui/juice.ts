'use client'
/**
 * juice — one-line feedback for mini-game moments, so every engine feels the same under the thumb.
 *
 *   good(el)              correct action: chime + sparkle burst + springy bounce
 *   oops(el)              wrong action: soft wooden knock + gentle head-shake (never punishing)
 *   celebrate(el, then)   local win: fanfare + big burst + bounce, then `then()` after ≤ 900 ms
 *
 * Animations use WAAPI on the individual `scale` / `translate` properties, so they compose with any
 * transform an element already has (3D tilts, Tailwind rotate-*, etc.). Everything is SSR-safe and
 * respects prefers-reduced-motion (sound still plays — it's feedback, not decoration).
 */
import { burst, type BurstOptions } from '@/components/ui/burst'
import { sfx, type SfxName } from '@/lib/audio/sfx'

type At = Element | { x: number; y: number } | null | undefined

function reduced(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

function isEl(x: At): x is Element {
  return !!x && typeof (x as Element).getBoundingClientRect === 'function'
}

/** Springy "boing" on an element (composes with existing transforms). */
export function bounce(el: Element | null | undefined, amount = 1) {
  if (!el || reduced() || typeof (el as HTMLElement).animate !== 'function') return
  const a = 0.14 * amount
  ;(el as HTMLElement).animate(
    [{ scale: '1' }, { scale: `${1 + a}`, offset: 0.3 }, { scale: `${1 - a * 0.45}`, offset: 0.6 }, { scale: `${1 + a * 0.18}`, offset: 0.82 }, { scale: '1' }],
    { duration: 420, easing: 'ease-out' },
  )
}

/** Gentle "nuh-uh" head-shake (composes with existing transforms). */
export function nudge(el: Element | null | undefined, amount = 1) {
  if (!el || reduced() || typeof (el as HTMLElement).animate !== 'function') return
  const p = 5 * amount
  ;(el as HTMLElement).animate(
    [
      { translate: '0 0' },
      { translate: `${-p}px 0` },
      { translate: `${p * 0.8}px 0` },
      { translate: `${-p * 0.5}px 0` },
      { translate: `${p * 0.25}px 0` },
      { translate: '0 0' },
    ],
    { duration: 380, easing: 'ease-out' },
  )
}

export type GoodOpts = BurstOptions & { sound?: SfxName | null; volume?: number; pitch?: number; bounce?: number }

/** Correct action: sound + particle pop + bounce. `at` may be an element or a viewport point. */
export function good(at: At, opts: GoodOpts = {}) {
  const { sound = 'pop', volume = 0.75, pitch, bounce: b = 1, ...burstOpts } = opts
  if (sound) sfx.play(sound, { volume, pitch })
  burst(at, { count: 8, spread: 40, ...burstOpts })
  if (isEl(at)) bounce(at, b)
}

/** Wrong action: soft knock + gentle shake. Never loud, never red-flashing. */
export function oops(at: Element | null | undefined, opts: { sound?: SfxName | null; volume?: number; amount?: number } = {}) {
  const { sound = 'vote', volume = 0.45, amount = 1 } = opts
  if (sound) sfx.play(sound, { volume, pitch: 0.85 })
  nudge(at, amount)
}

const WIN_GLYPHS = ['❄', '✦', '★', '❅', '✧', '🎉']
/**
 * Local win: fanfare + a ring of bursts + bounce, then calls `then` after `ms` (clamped to 900).
 * Returns a cancel function (call it on unmount if you don't route through a cleared timer).
 */
export function celebrate(at: At, then?: () => void, opts: { ms?: number; colors?: string[]; sound?: SfxName | null } = {}): () => void {
  const ms = Math.min(900, Math.max(0, opts.ms ?? 750))
  if (opts.sound !== null) sfx.play(opts.sound ?? 'magic', { volume: 0.85 })
  let x = typeof window !== 'undefined' ? window.innerWidth / 2 : 0
  let y = typeof window !== 'undefined' ? window.innerHeight / 2 : 0
  if (isEl(at)) {
    const r = at.getBoundingClientRect()
    x = r.left + r.width / 2
    y = r.top + r.height / 2
    bounce(at, 0.25)
  } else if (at) {
    x = at.x
    y = at.y
  }
  const colors = opts.colors ?? ['#ffd68a', '#ffffff', '#ff8a9a', '#9fe8ff', '#b6ffb0']
  burst({ x, y }, { count: 18, spread: 110, size: 20, glyphs: WIN_GLYPHS, colors })
  const ids: number[] = []
  if (typeof window !== 'undefined') {
    ids.push(window.setTimeout(() => burst({ x: x - 70, y: y - 20 }, { count: 10, spread: 70, glyphs: WIN_GLYPHS, colors }), 160))
    ids.push(window.setTimeout(() => burst({ x: x + 70, y: y - 30 }, { count: 10, spread: 70, glyphs: WIN_GLYPHS, colors }), 300))
    ids.push(window.setTimeout(() => sfx.play('bell', { volume: 0.6 }), 260))
    if (then) ids.push(window.setTimeout(then, ms))
  } else then?.()
  return () => ids.forEach((id) => window.clearTimeout(id))
}
