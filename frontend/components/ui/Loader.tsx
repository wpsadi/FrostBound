'use client'
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { prefersReducedMotion } from './a11y'
import { cn } from './cn'
import s from './loader.module.css'
import { useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'

/**
 * The one Frostbound loader: a snow globe that keeps filling with swirling snow, a cottage window
 * flickering inside (and, in spooky tales, a tiny ghost bobbing past), plus a short rotating line.
 *
 *   <Loader />                                  inline globe + rotating cosy/spooky line
 *   <Loader size="button" label="Sending…" />   1em globe for inside buttons
 *   <FullscreenLoader title="Building the village…" />   whole-screen, night-sky backdrop
 *   <DelayedLoader busy={waiting} />            only appears after 200ms, then stays ≥400ms (never strobes)
 *
 * Compositor-only motion (transform/opacity on HTML boxes), no canvas. The mood follows
 * <html data-theme="cosy|spooky"> purely in CSS, so it is SSR-safe. Reduced motion (OS or
 * <html data-motion="reduce">) → a still, glowing globe with settled snow + the words.
 */

export type LoaderSize = 'inline' | 'button' | 'fullscreen'
export type LoaderLines = string[] | { cosy: string[]; spooky: string[] }

export const COSY_LINES = [
  'Warming the cocoa…',
  'Untangling the fairy lights…',
  'Shaking the snow globe…',
  'Knitting one more scarf…',
  'Polishing the baubles…',
  'Stoking the hearth…',
  'Counting the gingerbread…',
  'Hanging the stockings…',
]
export const SPOOKY_LINES = [
  'Lighting the ghost-lanterns…',
  'Asking the owls, nicely…',
  'Dusting off the cobwebs…',
  'Waking the friendly spirits…',
  'Following the will-o’-wisps…',
  'Hushing the creaky stairs…',
  'Brewing moonlight cocoa…',
  'Polishing the crystal ball…',
]

export type LoaderProps = {
  size?: LoaderSize
  /** static headline (inline / fullscreen); the rotating line sits under it */
  title?: ReactNode
  /** a fixed line instead of the rotating ones (buttons usually pass their busy text here) */
  label?: ReactNode
  /** custom rotating lines: one list for both moods, or per mood */
  lines?: LoaderLines
  /** fade in after this many ms (pure CSS) */
  delay?: number
  /** screen-reader text (default: the label/title, else "Loading") */
  srLabel?: string
  className?: string
  style?: CSSProperties
}

// deterministic flakes (SSR-safe): x%, y%, size%, orbit seconds, direction, twinkle seconds
const FLAKES: Array<[number, number, number, number, 0 | 1, number]> = [
  [22, 30, 5, 3.6, 0, 1.3], [64, 22, 4, 5.2, 1, 1.7], [40, 54, 6, 4.4, 0, 1.1], [72, 48, 3.5, 3.1, 1, 1.9],
  [30, 70, 4.5, 6.0, 0, 1.4], [56, 36, 3, 2.7, 1, 1.2], [18, 46, 3, 4.9, 1, 1.6], [48, 18, 3.5, 3.9, 0, 2.1],
  [80, 62, 4, 5.6, 0, 1.5], [36, 38, 2.5, 2.4, 1, 1.0], [60, 70, 3, 4.1, 1, 1.8], [26, 58, 2.5, 3.3, 0, 1.25],
]

function Globe() {
  const gid = `fb-lg-${useId().replace(/:/g, '')}`
  return (
    <span className={s.globe} aria-hidden>
      <span className={s.halo} />
      <span className={s.sphere}>
        <span className={s.fill} />
        <svg className={s.scene} viewBox="0 0 100 100">
          {/* cosy: a snug cottage under a fir */}
          <g className={s.cosy}>
            <path className={s.tree} d="M24 76 L31 56 L27 57 L33 44 L29 45 L35 32 L41 45 L37 44 L43 57 L39 56 L46 76 Z" />
            <rect className={s.house} x="40" y="58" width="22" height="18" />
            <path className={s.roof} d="M37 60 L51 46 L65 60 Z" />
            <rect className={s.house} x="56" y="48" width="3.5" height="7" />
          </g>
          {/* spooky: a crooked little house and a bare, curling tree */}
          <g className={s.spooky}>
            <path className={s.tree} d="M30 78 L32 56 Q26 50 24 44 L26 43 Q29 49 32.5 52 L33 42 Q30 36 31 32 L33 33 Q33 38 35 41 Q38 36 42 35 L42.5 37 Q38 39 36 44 L36 78 Z" />
            <path className={s.house} d="M40 76 L41 58 L62 57 L63 76 Z" />
            <path className={s.roof} d="M37 60 L53 44 L66 59 L63 60 L53 49 L40 61 Z" />
          </g>
        </svg>
        <span className={s.window} />
        <span className={s.ghost}>
          <svg viewBox="0 0 20 24"><path d="M2 22 V10 A8 8 0 0 1 18 10 V22 L15 19.5 L12.5 22 L10 19.5 L7.5 22 L5 19.5 Z" fill="#eef4ff" /><circle cx="7.3" cy="10" r="1.4" fill="#1b1530" /><circle cx="12.7" cy="10" r="1.4" fill="#1b1530" /></svg>
        </span>
        {FLAKES.map(([x, y, z, d, dir, t], i) => (
          <span key={i} className={s.orbit} style={{ '--d': `${d}s`, '--dir': dir ? 'reverse' : 'normal', '--dl': `${-i * 0.37}s` } as CSSProperties}>
            <span className={s.flake} style={{ '--x': `${x}%`, '--y': `${y}%`, '--z': `${z}%`, '--t': `${t}s` } as CSSProperties} />
          </span>
        ))}
        <span className={s.shine} />
      </span>
      <svg className={s.base} viewBox="0 0 100 30" preserveAspectRatio="none">
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className={s.base1} />
            <stop offset="1" className={s.base2} />
          </linearGradient>
        </defs>
        <path d="M14 4 Q50 -2 86 4 L96 28 Q50 32 4 28 Z" fill={`url(#${gid})`} />
        <path className={s.band} d="M11 11 Q50 6 89 11 L90.5 14.5 Q50 9.5 9.5 14.5 Z" />
      </svg>
    </span>
  )
}

/** Rotates through lines every ~2.4s (stays on the first under reduced motion). */
function useLineIndex(count: number, on: boolean) {
  const [i, setI] = useState(0)
  useEffect(() => {
    if (!on || count < 2 || prefersReducedMotion()) return
    const t = setInterval(() => setI((n) => n + 1), 2400)
    return () => clearInterval(t)
  }, [count, on])
  return i
}

const COSY_LINE_KEYS: DictKey[] = ['loader.cosy.1', 'loader.cosy.2', 'loader.cosy.3', 'loader.cosy.4', 'loader.cosy.5', 'loader.cosy.6', 'loader.cosy.7', 'loader.cosy.8']
const SPOOKY_LINE_KEYS: DictKey[] = ['loader.spooky.1', 'loader.spooky.2', 'loader.spooky.3', 'loader.spooky.4', 'loader.spooky.5', 'loader.spooky.6', 'loader.spooky.7', 'loader.spooky.8']

function Lines({ lines }: { lines?: LoaderLines }) {
  const t = useT()
  const cosy = Array.isArray(lines) ? lines : lines?.cosy ?? COSY_LINE_KEYS.map((k) => t(k))
  const spooky = Array.isArray(lines) ? lines : lines?.spooky ?? SPOOKY_LINE_KEYS.map((k) => t(k))
  const i = useLineIndex(Math.max(cosy.length, spooky.length), true)
  if (cosy === spooky) return <span key={i} className={s.line}>{cosy[i % cosy.length]}</span>
  return (
    <>
      <span key={`c${i}`} className={cn(s.line, s.lineCosy)}>{cosy[i % cosy.length]}</span>
      <span key={`s${i}`} className={cn(s.line, s.lineSpooky)}>{spooky[i % spooky.length]}</span>
    </>
  )
}

export function Loader({ size = 'inline', title, label, lines, delay, srLabel, className, style }: LoaderProps) {
  const t = useT()
  const sizeCls = size === 'button' ? s.button : size === 'fullscreen' ? s.fullscreen : s.inline
  const rootStyle = delay ? ({ '--lg-delay': `${delay}ms`, ...style } as CSSProperties) : style
  if (size === 'button') {
    // buttons carry aria-busy themselves: the globe is decoration, the label is the button's text
    return (
      <span className={cn(s.root, sizeCls, className)} style={rootStyle}>
        <Globe />
        {label != null && <span className={s.line}>{label}</span>}
      </span>
    )
  }
  const sr = srLabel ?? (typeof label === 'string' ? label : typeof title === 'string' ? title : t('loader.srDefault'))
  return (
    <span role="status" className={cn(s.root, sizeCls, className)} style={rootStyle}>
      <span className="sr-only">{sr}</span>
      <Globe />
      <span className={s.words} aria-hidden>
        {title != null && <span className={s.title}>{title}</span>}
        <span className={s.lineBox}>{label != null ? <span className={s.line}>{label}</span> : <Lines lines={lines} />}</span>
      </span>
    </span>
  )
}

// falling snow behind the full-screen loader (deterministic: x%, size px, seconds, delay, sway px)
const SCREEN_SNOW: Array<[number, number, number, number, number]> = [
  [6, 3, 11, -2, 30], [14, 2, 14, -9, -20], [23, 4, 9, -5, 40], [31, 2, 13, -1, -30], [40, 3, 10, -7, 25],
  [49, 2, 15, -3, -15], [57, 4, 12, -11, 35], [66, 2, 9, -4, -40], [74, 3, 13, -8, 20], [82, 2, 11, -6, -25],
  [90, 4, 14, -2, 30], [96, 2, 10, -10, -10], [10, 2, 16, -13, 15], [45, 2, 17, -14, -35], [70, 3, 15, -12, 10],
]

export type FullscreenLoaderProps = Omit<LoaderProps, 'size'> & {
  /** cover the viewport as an overlay (position: fixed) instead of filling the flow */
  fixed?: boolean
  /** actions under the words (e.g. "Back to lobby") */
  children?: ReactNode
}

/** Whole-screen loader on a night-sky (cosy) / violet-moon (spooky) backdrop with drifting snow. Drop-in for route loading.tsx. */
export function FullscreenLoader({ fixed, children, className, style, ...rest }: FullscreenLoaderProps) {
  return (
    <div className={cn(s.screen, fixed && s.screenFixed, className)} style={style}>
      <div className={s.screenSnow} aria-hidden>
        {SCREEN_SNOW.map(([x, z, d, dl, sway], i) => (
          <span key={i} className={s.screenFlake} style={{ '--x': `${x}%`, '--z': `${z}px`, '--d': `${d}s`, '--dl': `${dl}s`, '--sway': `${sway}px` } as CSSProperties} />
        ))}
      </div>
      <div className="relative flex flex-col items-center">
        <Loader size="fullscreen" {...rest} />
        {children && <div className={s.screenChildren}>{children}</div>}
      </div>
    </div>
  )
}

/**
 * Never strobe: becomes true only after `busy` has held for `delay` ms, then stays true for at least
 * `min` ms once shown (even if `busy` drops sooner).
 */
export function useDelayedFlag(busy: boolean, { delay = 200, min = 400 }: { delay?: number; min?: number } = {}) {
  const [shown, setShown] = useState(false)
  const since = useRef(0)
  useEffect(() => {
    if (busy) {
      if (shown) return
      const t = setTimeout(() => { since.current = performance.now(); setShown(true) }, delay)
      return () => clearTimeout(t)
    }
    if (!shown) return
    const left = Math.max(0, min - (performance.now() - since.current))
    const t = setTimeout(() => setShown(false), left)
    return () => clearTimeout(t)
  }, [busy, shown, delay, min])
  return shown
}

/** A Loader that only appears for waits that are actually noticeable (≥200ms) and then stays ≥400ms. */
export function DelayedLoader({ busy, delay, min, fallback = null, ...props }: LoaderProps & { busy: boolean; min?: number; fallback?: ReactNode }) {
  const shown = useDelayedFlag(busy, { delay: delay ?? 200, min: min ?? 400 })
  return <>{shown ? <Loader {...props} /> : fallback}</>
}

/** Skeleton for a code-split mini-game: same shell, corner panel and control strip as the real engine, globe in the middle. */
export function EngineSkeleton({ family = 'puzzle', lines }: { family?: 'puzzle' | 'action'; lines?: LoaderLines }) {
  return (
    <div className={cn(s.engineSkel, family === 'puzzle' ? 'min-h-[480px]' : 'min-h-[60vh]', '[@media(orientation:landscape)_and_(max-height:500px)]:min-h-0')}>
      {family === 'puzzle' ? (
        <>
          <span className={s.skelBlock} style={{ top: 12, right: 12, width: 148, height: 44 }} />
          <span className={s.skelBlock} style={{ bottom: 14, left: '50%', width: 'min(36rem, 86%)', height: 58, transform: 'translateX(-50%)' }} />
        </>
      ) : (
        <>
          <span className={s.skelBlock} style={{ top: 16, left: 12, width: 112, height: 38 }} />
          <span className={s.skelBlock} style={{ top: 16, left: 132, width: 96, height: 38 }} />
        </>
      )}
      <Loader lines={lines} delay={150} />
    </div>
  )
}
