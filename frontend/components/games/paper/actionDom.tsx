'use client'
/**
 * Three-free copies of the ACTION engines' DOM chrome and guards (components/games/action/common.tsx
 * imports three, so the paper engines can't import it). Behaviour is identical: same submit-once guard,
 * same win fallback (alphabetically-first player re-submits a shared win), same verdict cards.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { EngineResult } from '../types'
import { sfx } from '@/lib/audio/sfx'
import { cssVars, encouragement, Scrim, SnowBurst, WaxSeal } from '../ui/Materials'
import { Loader } from '@/components/ui/Loader'
import { useT } from '@/lib/i18n/client'

type Theme = 'light' | 'dark'

export function readNum(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

/** usernames → stable colours (same formula as action/common.tsx) */
export function userColor(name: string): string {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0
  return `hsl(${h % 360} 85% 62%)`
}

export const FESTIVE: Record<Theme, string[]> = {
  dark: ['#7cf2d8', '#b48cff', '#5fb4ff', '#ff7ab6', '#ffd36e', '#9cff8a'],
  light: ['#d7263d', '#1b9e5a', '#f2b134', '#3f7cd6', '#a855f7', '#ff7f50'],
}

function isTypingTarget(e: Event): boolean {
  const t = e.target as HTMLElement | null
  if (!t) return false
  return t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t.isContentEditable || t instanceof HTMLSelectElement
}

export function useKeys(onDown?: (key: string, e: KeyboardEvent) => void) {
  const cb = useRef(onDown)
  useEffect(() => { cb.current = onDown })
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (isTypingTarget(e)) return
      if (!e.repeat) cb.current?.(e.key.toLowerCase(), e)
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [])
}

/** Submit guard: only one submit per attempt key, ever. */
export function useSubmitOnce<P>(submit: (p: P) => void) {
  const sent = useRef<Set<string>>(new Set())
  return useCallback(
    (attemptKey: string, payload: P) => {
      if (sent.current.has(attemptKey)) return false
      sent.current.add(attemptKey)
      submit(payload)
      return true
    },
    [submit],
  )
}

/** Safety net for simultaneous final moves (see action/common.tsx useWinFallback). */
export function useWinFallback<P>(opts: {
  won: boolean
  attemptKey: string
  payload: () => P
  me: string
  present: string[]
  busy: boolean
  lastResult: EngineResult
  submitOnce: (key: string, p: P) => boolean
}) {
  const { won, attemptKey, me, present, busy, lastResult, submitOnce } = opts
  const payloadRef = useRef(opts.payload)
  useEffect(() => { payloadRef.current = opts.payload })
  const solved = !!lastResult?.ok
  const leader = [...present, me].filter(Boolean).sort()[0] === me
  useEffect(() => {
    if (!won || solved || busy || !leader) return
    const id = window.setTimeout(() => submitOnce(attemptKey, payloadRef.current()), 1500)
    return () => window.clearTimeout(id)
  }, [won, solved, busy, leader, attemptKey, submitOnce])
}

/** setTimeout that is cleared on unmount. */
export function useTimeouts() {
  const ids = useRef<number[]>([])
  useEffect(() => {
    const list = ids.current
    return () => list.forEach((id) => window.clearTimeout(id))
  }, [])
  return useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      ids.current = ids.current.filter((x) => x !== id)
      fn()
    }, ms)
    ids.current.push(id)
    return id
  }, [])
}

/** HUD tag: a little pinned paper label. */
export function PaperChip({ label, value, accent, pulse }: { label: string; value: ReactNode; accent?: string; pulse?: boolean }) {
  return (
    <div className={`pp-card pointer-events-auto max-w-[46vw] px-2.5 pt-1 pb-1.5 sm:max-w-none phone-l:px-2 phone-l:pt-0.5 phone-l:pb-1 ${pulse ? 'fb-throb' : ''}`} style={accent ? cssVars({ '--glow': accent }) : undefined}>
      <div className="flex items-center gap-1.5 font-display text-[13px] leading-tight opacity-80 phone-l:text-[11px]">
        {accent && <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: accent, boxShadow: `0 0 6px 1px ${accent}` }} />}
        <span className="truncate">{label}</span>
      </div>
      <div className="truncate text-[15px] leading-tight font-extrabold tabular-nums phone-l:text-[13px]">{value}</div>
    </div>
  )
}

/** Candy-stripe progress in a carved groove. */
export function Bar({ value, max, accent }: { value: number; max: number; accent: string }) {
  const pct = Math.max(0, Math.min(1, max ? value / max : 0)) * 100
  return (
    <div className="fb-groove mt-1 h-2.5 w-28 overflow-hidden p-[1.5px] phone-l:w-20">
      <div className="fb-fill h-full transition-[width] duration-300" style={cssVars({ '--fill': accent }, { width: `${pct}%` })} />
    </div>
  )
}

export function GlassButton({ children, onClick, accent, disabled, big }: { children: ReactNode; onClick: () => void; accent: string; disabled?: boolean; big?: boolean }) {
  const [ring, setRing] = useState(0)
  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={() => !disabled && sfx.play('click', { volume: 0.7 })}
      onClick={() => { setRing((r) => r + 1); onClick() }}
      className={`btn-primary pointer-events-auto relative min-h-11 min-w-11 touch-manipulation hover:-translate-y-0.5 ${big ? 'px-8 py-3 text-lg phone-l:py-2 phone-l:text-base' : 'px-5 py-2 text-sm'}`}
      style={cssVars({ '--glow': accent, '--ring': accent })}
    >
      {ring > 0 && <span key={ring} aria-hidden className="fb-ring" />}
      {children}
    </button>
  )
}

/** Centered parchment card over a soft scrim. */
export function Card({ children, accent, shake }: { children: ReactNode; accent: string; shake?: boolean }) {
  return (
    <>
      <Scrim />
      <div
        className={`paper pointer-events-auto relative max-h-full w-full max-w-md px-6 pt-6 pb-5 text-center phone-l:max-w-lg phone-l:overflow-y-auto phone-l:px-4 phone-l:pt-3 phone-l:pb-3 phone-l:text-[13px] ${shake ? 'fb-shake' : 'animate-rise'}`}
        style={{ boxShadow: `inset 0 0 0 1px rgba(255,255,255,.35), inset 0 0 30px rgba(120,80,30,.18), 0 0 0 3px ${accent}33, 0 26px 60px -18px rgba(0,0,0,.7)` }}
      >
        <span aria-hidden className="absolute -top-3 left-1/2 h-6 w-14 -translate-x-1/2 rounded-b-md" style={{ background: `linear-gradient(180deg, ${accent}, color-mix(in srgb, ${accent} 78%, black))`, boxShadow: '0 3px 6px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.4)' }} />
        <span aria-hidden className="pointer-events-none absolute inset-[6px] rounded-[5px_8px_6px_9px] border border-dashed border-current/20" />
        <div className="relative">{children}</div>
      </div>
    </>
  )
}

export function IntroCard({ theme, accent, title, lines, cta, onStart }: { theme: Theme; accent: string; title: string; lines: string[]; cta?: string; onStart: () => void }) {
  const t = useT()
  return (
    <Card accent={accent}>
      <div className="font-display text-2xl leading-tight sm:text-3xl phone-l:text-xl">{title}</div>
      <ul className="mx-auto mt-3 max-w-xs space-y-1.5 text-left text-sm leading-snug phone-l:mt-1.5 phone-l:text-xs">
        {lines.map((l) => (
          <li key={l} className="flex gap-2">
            <span aria-hidden className="mt-0.5 text-xs opacity-60">{theme === 'dark' ? '✦' : '❄'}</span>
            <span className="opacity-90">{l}</span>
          </li>
        ))}
      </ul>
      <div className="mt-5 phone-l:mt-2">
        <GlassButton big accent={accent} onClick={onStart}>{cta ?? t('game.start')}</GlassButton>
      </div>
    </Card>
  )
}

function WinCard({ accent, lastResult, score, doubled }: { accent: string; lastResult: NonNullable<EngineResult>; score?: number; doubled?: boolean }) {
  const t = useT()
  useEffect(() => { sfx.play('drum', { volume: 0.8 }) }, [])
  return (
    <Card accent={accent}>
      <SnowBurst colors={[accent, '#e5b454', '#ffffff', '#d7263d', '#7fd3ff']} count={36} spread={1.3} />
      <div className="-mt-2 flex justify-center phone-l:mt-0"><WaxSeal size={92} className="phone-l:size-14" /></div>
      <div className="mt-2 font-display text-2xl leading-tight sm:text-3xl phone-l:mt-1 phone-l:text-xl">{lastResult.message || t('game.youDidIt')}</div>
      {lastResult.feedback && <div className="fb-ink mt-2 px-3 py-2 text-sm leading-snug italic">“{lastResult.feedback}”</div>}
      {score != null && (
        <div className="fb-ink mt-3 inline-flex items-center gap-2 rounded-full px-3 py-1 text-base font-extrabold tabular-nums">
          <span aria-hidden>⭐</span> {doubled ? t('game.scoreDouble', { s: score, d: score * 2 }) : t('game.scoreLine', { s: score })}
        </div>
      )}
    </Card>
  )
}

function FailCard({ theme, accent, lastResult, detail, onRetry }: { theme: Theme; accent: string; lastResult: NonNullable<EngineResult>; detail?: string; onRetry?: () => void }) {
  const t = useT()
  const seed = `${lastResult.message}|${lastResult.feedback ?? ''}`
  return (
    <Card accent={accent} shake>
      <div aria-hidden className="text-3xl phone-l:text-2xl">{theme === 'dark' ? '🕯️' : '🌨️'}</div>
      <div className="mt-1 font-display text-2xl leading-tight phone-l:text-xl">{lastResult.message || t('game.soClose')}</div>
      {lastResult.feedback && <div className="fb-ink mt-2 px-3 py-2 text-sm leading-snug italic">{lastResult.feedback}</div>}
      {detail && <div className="mt-2 text-sm opacity-75">{detail}</div>}
      <div className="mt-2 text-xs font-bold opacity-65">{encouragement(seed, theme)}</div>
      {onRetry && <div className="mt-4"><GlassButton big accent={accent} onClick={onRetry}>{t('game.tryAgain')}</GlassButton></div>}
    </Card>
  )
}

/** true once `on` has stayed true for `ms` (a verdict that never comes must not leave a spinner forever) */
function useStuck(on: boolean, ms: number) {
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    if (!on) { setStuck(false); return }
    const id = window.setTimeout(() => setStuck(true), ms)
    return () => window.clearTimeout(id)
  }, [on, ms])
  return on && stuck
}

/** Result overlay — same rules as action/common.tsx ResultLayer. */
export function ResultLayer({ theme, accent, ended, localWin, busy, lastResult, onRetry, score, doubled, detail }: {
  theme: Theme; accent: string; ended: boolean; localWin: boolean | null; busy: boolean; lastResult: EngineResult
  onRetry?: () => void; score?: number; doubled?: boolean; detail?: string
}) {
  const t = useT()
  const stuck = useStuck(ended && !busy && !lastResult && !!localWin, 4000)
  if (lastResult?.ok) return <WinCard accent={accent} lastResult={lastResult} score={score} doubled={doubled} />
  if (!ended) return null
  if (busy || !lastResult) {
    return (
      <Card accent={accent}>
        {localWin && <SnowBurst colors={[accent, '#e5b454', '#ffffff', '#d7263d', '#7fd3ff']} count={24} spread={1.1} />}
        <div aria-hidden className={`text-3xl phone-l:text-2xl ${localWin ? 'inline-block animate-pop' : ''}`}>{localWin ? '🎉' : theme === 'dark' ? '🕯️' : '❄️'}</div>
        <div className="mt-1 font-display text-2xl leading-tight phone-l:text-xl">{localWin ? t('game.nicelyDone') : t('game.notQuite')}</div>
        {detail && <div className="mt-1 text-sm opacity-75">{detail}</div>}
        <div className="mt-3 flex justify-center text-sm font-bold opacity-90">
          <Loader size="inline" title={busy ? t('game.checkingRoom') : t('game.waitingVerdict')}
            lines={theme === 'dark' ? [t('game.wait.dark1'), t('game.wait.dark2')] : [t('game.wait.light1'), t('game.wait.light2')]} />
        </div>
        {stuck && <div className="mt-3"><GlassButton accent={accent} onClick={() => window.dispatchEvent(new Event('fb:recheck-win'))}>{t('activity.checkAgain')}</GlassButton></div>}
        {!localWin && onRetry && !busy && <div className="mt-3"><GlassButton accent={accent} onClick={onRetry}>{t('game.tryAgain')}</GlassButton></div>}
      </Card>
    )
  }
  return <FailCard key={`${lastResult.message}|${lastResult.feedback ?? ''}`} theme={theme} accent={accent} lastResult={lastResult} detail={detail} onRetry={onRetry} />
}

/** Big floating combo text, gold-leaf storybook lettering. */
export function Popup({ text, color, k }: { text: string; color: string; k: number }) {
  if (!text) return null
  return (
    <div key={k} className="pointer-events-none absolute inset-x-0 top-[22%] z-10 flex justify-center">
      <div className="animate-[pp-actionpop_0.7s_ease-out_forwards] font-display text-4xl tracking-tight sm:text-5xl phone-l:text-3xl" style={{ color, textShadow: `0 2px 0 rgba(40,20,5,.65), 0 -1px 0 rgba(255,255,255,.35), 0 0 22px ${color}` }}>
        {text}
      </div>
      <style>{`@keyframes pp-actionpop{0%{transform:scale(.4) translateY(10px) rotate(-6deg);opacity:0}25%{transform:scale(1.15) rotate(2deg);opacity:1}100%{transform:scale(1) translateY(-28px) rotate(0);opacity:0}}`}</style>
    </div>
  )
}

/** Paper action layout: HUD tags on top, a hint strip at the bottom, an overlay layer, the board in between. */
export function ActionFrame({ hud, bottom, overlay, children }: { hud?: ReactNode; bottom?: ReactNode; overlay?: ReactNode; children: ReactNode }) {
  return (
    <>
      {children}
      {hud && <div className="pointer-events-none absolute inset-x-3 top-9 z-10 flex flex-wrap items-start gap-x-2 gap-y-2 phone-l:inset-x-2 phone-l:top-2">{hud}</div>}
      {bottom && <div className="pointer-events-none absolute inset-x-3 bottom-3 z-10 flex flex-wrap items-end justify-center gap-2 phone-l:bottom-1.5 phone-l:justify-end">{bottom}</div>}
      {overlay && <div className="absolute inset-0 z-20 flex items-center justify-center p-4 phone-l:p-2">{overlay}</div>}
    </>
  )
}
