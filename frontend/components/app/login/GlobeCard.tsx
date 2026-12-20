'use client'
import { useEffect, useState, type ReactNode, type Ref } from 'react'
import { prefersReducedMotion } from '@/components/ui/a11y'
import s from './card.module.css'

const FLECKS = Array.from({ length: 10 }, (_, i) => ({ x: `${6 + ((i * 37) % 88)}%`, r: `${3 + (i % 3)}px`, t: `${7 + ((i * 5) % 5)}s`, d: `${-((i * 1.9) % 8)}s` }))
const WINS: [number, number][] = [[52, 26], [66, 26], [196, 22], [212, 22], [140, 30]]

/** Error shake (a quick left-right rattle of the whole globe). No-op under reduced motion. */
export function rattle(el: HTMLElement | null) {
  if (!el || prefersReducedMotion()) return
  el.animate(
    [{ transform: 'none' }, { transform: 'translateX(-9px) rotate(-1.2deg)' }, { transform: 'translateX(8px) rotate(1deg)' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(3px)' }, { transform: 'none' }],
    { duration: 460, easing: 'cubic-bezier(.36,.07,.19,.97)' },
  )
}
/** Success flash: the dome lights up before the door opens. */
export function flare(el: HTMLElement | null) {
  if (!el || prefersReducedMotion()) return
  el.animate([{ filter: 'brightness(1)' }, { filter: 'brightness(1.5) saturate(1.2)' }, { filter: 'brightness(1)' }], { duration: 700, easing: 'ease-out' })
}

/** A glass snow globe holding the login form: frosted arch, snow inside, a lit village on the floor, a walnut base. */
export function GlobeCard({ domeRef, children, after }: { domeRef?: Ref<HTMLDivElement>; children: ReactNode; after?: ReactNode }) {
  const [lite, setLite] = useState(false)
  useEffect(() => { if ((navigator.hardwareConcurrency ?? 8) <= 4) setLite(true) }, [])
  return (
    <div className={`${s.wrap} ${lite ? s.lite : ''}`}>
      <div ref={domeRef} className={s.dome}>
        <div className={s.flecks} aria-hidden>
          {FLECKS.map((f, i) => <i key={i} style={{ ['--x' as string]: f.x, ['--r' as string]: f.r, ['--t' as string]: f.t, ['--d' as string]: f.d }} />)}
        </div>
        <svg className={s.village} viewBox="0 0 300 56" preserveAspectRatio="none" aria-hidden focusable="false">
          <g className={s.vHouse}><path d="M40 56V34l24-16 24 16v22zM184 56V32l26-17 26 17v24zM120 56V40l18-12 18 12v16z" /></g>
          <g className={s.vSnow}><path d="M36 35l28-19 28 19-8-3-8 3-6-4-6 4-8-3-8 3zM180 33l30-20 30 20-9-3-9 3-6-4-6 4-9-3-9 3z" /></g>
          {WINS.map(([x, y], i) => <rect key={i} className={s.vWin} x={x} y={y} width="8" height="9" rx="1.5" />)}
          <path className={s.vSnow} d="M0 56V48Q40 42 90 48T200 47T300 48V56z" />
        </svg>
        <div className={s.content}>{children}</div>
      </div>
      <div className={s.base} aria-hidden />
      {after}
    </div>
  )
}
