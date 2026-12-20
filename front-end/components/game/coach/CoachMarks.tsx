'use client'
/**
 * First-time coach marks: a one-time, skippable tour that points at each control with 2–4 words.
 * Two tours: `touch` (joystick, thumb buttons, menu, sound) and `keys` (WASD/E/Space/1–6/Enter + menu, sound).
 *
 * - Targets are found by selector (`[data-coach="stick"]`, `[data-hud-menu-btn]`, `.fb-sound-plaque` …); a step
 *   whose target is missing is skipped on touch, or shown as a centred card on desktop (keys need no target).
 * - Remembered per user and per tour in localStorage (`fb.coach.v1.<uid>.<touch|keys>`), try/catch'd.
 * - Never at the same time as Wick: it starts only when the screen is clear (no panel / cutscene / dialog /
 *   ceremony / daily card / photo / cinema) and Wick isn't on screen. Starts ~0.8 s after the screen settles,
 *   i.e. before Wick's own 1.4 s settle, and while it is up it is a role="dialog" (Wick steps aside for those)
 *   and raises the shared `useCoach().active` flag (./store.ts).
 * - `replayCoachMarks()` (Menu › Help) plays it again.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { Kbd } from '@/components/ui/Field'
import { useTouch } from '../mobile/media'
import { useCeremony } from '../ceremony/store'
import { useDaily } from '../daily/store'
import { IconHand, IconMic, IconMove, IconSmile, IconSnowball } from '../mobile/ControlIcons'
import { coachSeen, markCoachSeen, setCoachActive, useCoach } from './store'
import { useT } from '@/lib/i18n/client'

type Step = { id: string; target?: string; title: string; icon: ReactNode; keys?: ReactNode; needTarget?: boolean }

const TOUCH_STEPS: Step[] = [
  { id: 'stick', target: '[data-coach="stick"]', title: 'Drag to walk', icon: <IconMove size={22} />, needTarget: true },
  { id: 'interact', target: '[data-coach="interact"]', title: 'Tap to talk to villagers', icon: <IconHand size={22} />, needTarget: true },
  { id: 'throw', target: '[data-coach="throw"]', title: 'Throw a snowball', icon: <IconSnowball size={22} />, needTarget: true },
  { id: 'emote', target: '[data-coach="emote"]', title: 'Wave, cheer, dance', icon: <IconSmile size={22} />, needTarget: true },
  { id: 'voice', target: '[data-coach="voice"] [data-voice-button]', title: 'Hold to talk', icon: <IconMic size={22} />, needTarget: true },
  { id: 'menu', target: '[data-hud-menu-btn]', title: 'Open the menu', icon: <span className="text-lg">☰</span>, needTarget: true },
  { id: 'sound', target: '.fb-sound-plaque', title: 'Music & sound', icon: <span className="text-lg">🔔</span>, needTarget: true },
]
const KEY_STEPS: Step[] = [
  { id: 'walk', title: 'Walk around', icon: <IconMove size={22} />, keys: <><Kbd>W</Kbd><Kbd>A</Kbd><Kbd>S</Kbd><Kbd>D</Kbd><span className="mx-1 text-xs opacity-70">or click the ground</span></> },
  { id: 'interact', title: 'Talk to villagers', icon: <IconHand size={22} />, keys: <><Kbd>E</Kbd><span className="mx-1 text-xs opacity-70">when something glows</span></> },
  { id: 'throw', title: 'Throw a snowball', icon: <IconSnowball size={22} />, keys: <Kbd>Space</Kbd> },
  { id: 'emote', title: 'Wave, cheer, dance', icon: <IconSmile size={22} />, keys: <><Kbd>1</Kbd>–<Kbd>6</Kbd><Kbd>Z</Kbd></> },
  { id: 'chat', target: '.hud-z-chat', title: 'Chat with friends', icon: <span className="text-lg">💬</span>, keys: <Kbd>Enter</Kbd> },
  { id: 'menu', target: '[data-hud-menu-btn]', title: 'Open the menu', icon: <span className="text-lg">☰</span>, keys: <span className="text-xs opacity-70">map, storybook, help</span> },
  { id: 'sound', target: '.fb-sound-plaque', title: 'Music & sound', icon: <span className="text-lg">🔔</span> },
]

const visible = (el: Element | null): el is HTMLElement => {
  if (!el) return false
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(el).visibility !== 'hidden'
}

/** something else owns the screen (same rules Wick uses), or Wick himself is talking */
function screenBusy(ignoreWick: boolean): boolean {
  const g = useGame.getState()
  if (g.panel || g.cutscenes.length || g.room?.status !== 'playing') return true
  if (useCeremony.getState().stage) return true
  const d = useDaily.getState()
  if (d.recapOpen || d.cardOpen) return true
  const root = document.documentElement.dataset
  if (root.cinema || root.photo) return true
  if (document.querySelector('[role="dialog"]:not([data-wick]):not([data-coach-overlay]), [aria-modal="true"]')) return true
  return !ignoreWick && visible(document.querySelector('[data-wick]'))
}

export function CoachMarks() {
  const uid = useGame((s) => s.user?.id ?? 0)
  const touch = useTouch()
  const run = useCoach((s) => s.run)
  const [on, setOn] = useState(false)
  const mode = touch ? 'touch' : 'keys'

  // wait for a calm screen, then start (once per user per tour, unless replayed)
  useEffect(() => {
    if (!uid) return
    const forced = useCoach.getState().forced
    if (!forced && coachSeen(uid, mode)) return
    let calm = 0
    const t = window.setInterval(() => {
      if (screenBusy(forced)) { calm = 0; return }
      if ((calm += 200) < 800) return
      window.clearInterval(t)
      setOn(true)
    }, 200)
    return () => window.clearInterval(t)
  }, [uid, mode, run])

  const finish = useCallback(() => {
    setOn(false)
    useCoach.setState({ forced: false })
    if (uid) markCoachSeen(uid, mode)
  }, [uid, mode])

  if (!on) return null
  return <Tour key={`${mode}-${run}`} steps={touch ? TOUCH_STEPS : KEY_STEPS} touch={touch} onDone={finish} />
}

/** a surface that must win over the tour: the Menu modal, a dialog/panel, the emote wheel, a picture-in-chat call chip */
const YIELD_TO = '[role="dialog"]:not([data-coach-overlay]):not([data-wick]), [aria-modal="true"], [role="menu"], [data-hud-yield]'
const mustYield = () => !!document.querySelector(YIELD_TO) || useGame.getState().panel != null

function Tour({ steps: all, touch, onDone }: { steps: Step[]; touch: boolean; onDone: () => void }) {
  const tr = useT()
  // drop touch steps whose control isn't on screen (e.g. no voice button yet)
  const [steps] = useState(() => all.filter((s) => !s.needTarget || visible(document.querySelector(s.target!))))
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(false)
  const [rect, setRect] = useState<DOMRect | null>(null)
  const card = useRef<HTMLDivElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  const [cardBox, setCardBox] = useState({ w: 240, h: 110 })
  const step = steps[i]

  useEffect(() => {
    setCoachActive(true)
    sfx.play('open', { volume: 0.4 })
    return () => setCoachActive(false)
  }, [])
  useEffect(() => { if (!steps.length) onDone() }, [steps.length, onDone])

  // follow the target (it may animate / reflow)
  useLayoutEffect(() => {
    if (!step) return
    let raf = 0
    const tick = () => {
      const el = step.target ? document.querySelector(step.target) : null
      const r = visible(el) ? el.getBoundingClientRect() : null
      setRect((p) => (p && r && p.x === r.x && p.y === r.y && p.width === r.width && p.height === r.height) || (!p && !r) ? p : r)
      if (card.current) {
        const w = card.current.offsetWidth, h = card.current.offsetHeight
        setCardBox((b) => (b.w === w && b.h === h ? b : { w, h }))
      }
      const y = mustYield()
      setPaused((p) => (p === y ? p : y))
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [step])
  useEffect(() => { if (!paused) next.current?.focus({ preventScroll: true }) }, [i, paused])

  const go = useCallback(() => {
    sfx.play('tick', { volume: 0.5 })
    if (i + 1 >= steps.length) { sfx.play('magic', { volume: 0.4 }); onDone() } else setI(i + 1)
  }, [i, steps.length, onDone])
  const skip = useCallback(() => { sfx.play('close', { volume: 0.4 }); onDone() }, [onDone])

  // the tour owns the keyboard while it's up (Enter/→ next, Esc skip) — nothing leaks into the game
  useEffect(() => {
    if (paused) return
    const key = (e: KeyboardEvent) => {
      e.stopPropagation()
      if (e.key === 'Escape') { e.preventDefault(); skip() }
      else if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go() }
    }
    const up = (e: KeyboardEvent) => e.stopPropagation()
    window.addEventListener('keydown', key, true)
    window.addEventListener('keyup', up, true)
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('keyup', up, true) }
  }, [go, skip, paused])

  if (!step || paused) return null

  // card placement: above the target if there's room, else below; clamped to the screen
  const pad = 6
  const ring = rect && { left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }
  let left: number, top: number, arrow: { left: number; top: number; rot: number } | null = null
  const W = innerWidth, H = innerHeight, gap = 16
  if (ring) {
    const cx = ring.left + ring.width / 2
    left = Math.min(Math.max(12, cx - cardBox.w / 2), W - cardBox.w - 12)
    const above = ring.top - gap - cardBox.h >= 8
    top = above ? ring.top - gap - cardBox.h : Math.min(ring.top + ring.height + gap, H - cardBox.h - 8)
    arrow = { left: Math.min(Math.max(14, cx - left - 7), cardBox.w - 28), top: above ? cardBox.h - 7 : -7, rot: above ? 135 : -45 }
  } else {
    left = (W - cardBox.w) / 2
    top = H * 0.56 - cardBox.h / 2
  }

  return (
    <div className="fb-coach" role="dialog" aria-modal="false" aria-label={tr('a11y.controlsTour')} data-coach-overlay
      onPointerDown={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('fb-coach-veil')) { e.preventDefault(); go() } }}>
      {ring ? <div className="fb-coach-ring" style={ring} aria-hidden /> : <div className="fb-coach-veil" aria-hidden />}
      <div ref={card} className="fb-coach-card" style={{ left, top }} data-coach-card>
        {arrow && <span aria-hidden className="fb-coach-arrow" style={{ left: arrow.left, top: arrow.top, rotate: `${arrow.rot}deg` }} />}
        <div className="flex items-center gap-2.5">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full text-[var(--wax-text)] shadow-[inset_0_-2px_3px_rgba(0,0,0,.3)]" style={{ background: 'radial-gradient(circle at 35% 30%, color-mix(in srgb, var(--wax) 70%, white), var(--wax) 60%, var(--wax-2))' }}>
            {step.icon}
          </span>
          <div className="min-w-0">
            <p aria-live="polite" className="font-display text-lg leading-tight">{step.title}</p>
            {step.keys && !touch && <div className="mt-0.5 flex flex-wrap items-center gap-0.5 text-sm">{step.keys}</div>}
          </div>
        </div>
        <div className="mt-2 flex items-center gap-2">
          <div className="flex items-center gap-1" aria-label={`Step ${i + 1} of ${steps.length}`} role="img">
            {steps.map((s, k) => <span key={s.id} className="fb-coach-dot" data-on={k === i} />)}
          </div>
          <button type="button" onClick={skip} className="ml-auto rounded-full px-2 py-1 text-xs font-bold opacity-70 hover:opacity-100">Skip tour</button>
          <button ref={next} type="button" onClick={go} className="btn-primary px-3 py-1 text-sm">
            {i + 1 >= steps.length ? 'Got it!' : 'Next ›'}
          </button>
        </div>
      </div>
    </div>
  )
}
