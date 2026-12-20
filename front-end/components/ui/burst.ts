/**
 * A little celebratory particle pop at a point or element — snowflakes, sparkles, hearts…
 * Pure DOM (no React state), self-cleaning, skipped under prefers-reduced-motion / data-motion="reduce".
 */
import { prefersReducedMotion } from './a11y'

const DEFAULT_GLYPHS = ['❄', '✦', '✧', '❅', '•']

export type BurstOptions = { glyphs?: readonly string[]; count?: number; spread?: number; colors?: readonly string[]; size?: number }

export function burst(at: Element | { x: number; y: number } | null | undefined, opts: BurstOptions = {}) {
  if (typeof window === 'undefined' || !at) return
  if (prefersReducedMotion()) return // OS setting or the music box's "Reduce motion"
  let x: number, y: number
  if ('getBoundingClientRect' in at) {
    const r = at.getBoundingClientRect()
    x = r.left + r.width / 2
    y = r.top + r.height / 2
  } else {
    x = at.x
    y = at.y
  }
  const glyphs = opts.glyphs?.length ? opts.glyphs : DEFAULT_GLYPHS
  const spooky = document.documentElement.dataset.theme === 'spooky'
  // default sparkles: candle-gold + berry (cosy) / ghost-teal + moon-lavender (spooky)
  const colors = opts.colors?.length ? opts.colors : spooky ? ['#f1fffc', '#9df5e2', '#ffffff', '#cfc6ff', '#b9a7ff'] : ['#fff7e0', '#ffd68a', '#ffffff', '#ffb3b8', '#bfe9ff']
  const count = Math.min(18, opts.count ?? 9)
  const spread = opts.spread ?? 46
  const size = opts.size ?? 14
  for (let i = 0; i < count; i++) {
    const el = document.createElement('span')
    el.className = 'burst-bit'
    el.setAttribute('aria-hidden', 'true')
    el.textContent = glyphs[i % glyphs.length] ?? '✦'
    const a = (i / count) * Math.PI * 2 + Math.random() * 0.6
    const d = spread * (0.55 + Math.random() * 0.6)
    el.style.left = `${x}px`
    el.style.top = `${y}px`
    el.style.fontSize = `${Math.round(size * (0.7 + Math.random() * 0.6))}px`
    el.style.color = colors[i % colors.length] ?? '#fff'
    el.style.setProperty('--dx', `${Math.cos(a) * d}px`)
    el.style.setProperty('--dy', `${Math.sin(a) * d - 14}px`)
    el.style.setProperty('--r', `${Math.round((Math.random() - 0.5) * 300)}deg`)
    el.style.setProperty('--dur', `${0.6 + Math.random() * 0.4}s`)
    document.body.appendChild(el)
    window.setTimeout(() => el.remove(), 1100)
  }
}
