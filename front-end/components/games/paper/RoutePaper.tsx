'use client'
/**
 * Route, paper edition: an old paper map pinned to the desk. Each square is a little card with an ink path;
 * tap it to turn it. Where the lantern-light reaches, the ink string becomes a lit garland of bulbs.
 * Same board as the 3D RouteGame (generateRoute(gridSize, activity.id)), same shared keys
 * (`rot:<i>`, `rotby:<i>`, `rmoves:<user>`) and the same `{ success: true, score }` submit.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { sfx } from '@/lib/audio/sfx'
import type { EngineProps, EngineResult } from '../types'
import { E, N, S, W, generateRoute, routeReach } from '../lib/boards'
import { useOptimisticShared } from '../lib/optimistic'
import { celebrate, good, oops } from '../ui/juice'
import { ResultBanner } from '../ui/PuzzleKit'
import { cssVars } from '../ui/Materials'
import { PaperStage } from './PaperKit'
import { useT } from '@/lib/i18n/client'

function userColor(name: string): string {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0
  return `hsl(${h % 360} 85% 62%)`
}
const readNum = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)

// ── the same submit guard + win fallback as action/common.tsx (copied: that file pulls in three.js) ──
function useSubmitOnce<P>(submit: (p: P) => void) {
  const sent = useRef<Set<string>>(new Set())
  return useCallback((attemptKey: string, payload: P) => {
    if (sent.current.has(attemptKey)) return false
    sent.current.add(attemptKey)
    submit(payload)
    return true
  }, [submit])
}
function useWinFallback<P>(opts: { won: boolean; attemptKey: string; payload: () => P; me: string; present: string[]; busy: boolean; lastResult: EngineResult; submitOnce: (key: string, p: P) => boolean }) {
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
function useTimeouts() {
  const ids = useRef<number[]>([])
  useEffect(() => { const list = ids.current; return () => list.forEach((id) => window.clearTimeout(id)) }, [])
  return useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => { ids.current = ids.current.filter((x) => x !== id); fn() }, ms)
    ids.current.push(id)
  }, [])
}

const CSS = `
.rp-spin { transition: rotate 0.38s cubic-bezier(0.3, 1.5, 0.5, 1); }
.rp-bulb { animation: rp-bulb 1.6s ease-in-out infinite; }
.rp-gate { animation: fb-sway 5s ease-in-out infinite; transform-origin: 50% 0; }
@keyframes rp-bulb { 0%, 100% { opacity: 0.55 } 50% { opacity: 1 } }
`

const ARMS: [number, [number, number]][] = [[N, [0, -1]], [E, [1, 0]], [S, [0, 1]], [W, [-1, 0]]]

/** one map square: ink string (dim) or a lit garland with bulbs */
function Square({ mask, turns, lit, connected, glow, accent, dark, turner, n, onTurn, label }: {
  mask: number; turns: number; lit: number; connected: boolean; glow: string; accent: string; dark: boolean; turner: string | null; n: number; onTurn: (el: HTMLElement) => void; label: string
}) {
  const on = lit >= 0
  const col = on ? (connected ? glow : accent) : dark ? '#8d86c9' : '#6b4a2f'
  const bulbs = ['#b8323f', '#e5b454', '#2f7a4f', '#7fd3ff']
  return (
    <button type="button" aria-label={label} className="pp-tile relative aspect-square w-full p-0" onClick={(e) => onTurn(e.currentTarget)}
      style={on ? { boxShadow: `inset 0 1px 0 #fff, 0 2px 0 rgba(90,60,30,.6), 0 0 ${connected ? 18 : 10}px -2px ${col}` } : undefined}>
      <svg viewBox="-50 -50 100 100" className="rp-spin absolute inset-0 size-full" style={{ rotate: `${turns * 90}deg` }}>
        {ARMS.filter(([bit]) => mask & bit).map(([bit, [dx, dy]]) => (
          <g key={bit}>
            <path d={`M0 0 Q ${dy * 8} ${dx * 8} ${dx * 50} ${dy * 50}`} fill="none" stroke={col} strokeWidth={on ? 9 : 6} strokeLinecap="round" strokeDasharray={on ? undefined : '1 9'} opacity={on ? 1 : 0.75} />
            {on && [0.35, 0.72].map((t, k) => (
              <circle key={k} className="rp-bulb" cx={dx * 50 * t + dy * 6} cy={dy * 50 * t + dx * 6} r={n > 6 ? 6 : 7} fill={bulbs[(bit + k) % bulbs.length]} style={{ animationDelay: `${-(lit * 0.15 + k * 0.4)}s` }} />
            ))}
          </g>
        ))}
        <circle r={on ? 12 : 9} fill={on ? col : dark ? '#d2ccdb' : '#fffaf0'} stroke={col} strokeWidth="4" />
      </svg>
      {turner && <span aria-hidden className="absolute right-[7%] bottom-[7%] size-2 rounded-full ring-1 ring-black/30" style={{ background: userColor(turner) }} />}
    </button>
  )
}

export function RoutePaper(props: EngineProps<'route'>) {
  const t = useT()
  const { activity, me, present, shared, patchShared, submit, busy, lastResult, theme, accent } = props
  const { gridSize, from, to } = activity.data
  const dark = theme === 'dark'
  const glow = dark ? '#9df5e2' : '#ffd68a'
  const board = useMemo(() => generateRoute(gridSize, activity.id), [gridSize, activity.id])
  const n = board.n

  const [state, setPending] = useOptimisticShared(shared as Record<string, unknown>)
  const rot = useMemo(
    () => board.base.map((_, i) => {
      const v = state[`rot:${i}`]
      return typeof v === 'number' ? ((v % 4) + 4) % 4 : board.initialRot[i]
    }),
    [state, board],
  )
  const lastTurner = (i: number) => {
    const v = state[`rotby:${i}`]
    return typeof v === 'string' ? v : null
  }
  const reach = useMemo(() => routeReach(n, board.base, rot, board.fromRow, board.toRow), [n, board, rot])
  const order = useMemo(() => {
    const m = new Map<number, number>()
    Array.from(reach.reached).forEach((c, k) => m.set(c, k))
    return m
  }, [reach])
  const connected = reach.connected
  const moves = Object.entries(state).filter(([k]) => k.startsWith('rmoves:')).reduce((s, [, v]) => s + readNum(v), 0)
  const myMoves = readNum(state[`rmoves:${me}`])

  // unwrapped turn counts, so a 3 → 0 turn keeps spinning clockwise instead of rewinding
  const turnsRef = useRef<{ rot: number[]; turns: number[] }>({ rot: rot.slice(), turns: rot.slice() })
  const turns = useMemo(() => {
    const t = turnsRef.current
    const out = rot.map((r, i) => (t.turns[i] ?? r) + ((r - (t.rot[i] ?? r) + 4) % 4))
    turnsRef.current = { rot: rot.slice(), turns: out }
    return out
  }, [rot])

  const later = useTimeouts()
  const submitOnce = useSubmitOnce(submit)
  const best = useRef(reach.reached.size)
  const boardRef = useRef<HTMLDivElement>(null)
  const [popup, setPopup] = useState({ text: '', k: 0 })
  useWinFallback({ won: connected, attemptKey: `route:${activity.id}`, payload: () => ({ success: true, score: Math.max(50, 1000 - moves * 12) }), me, present, busy, lastResult, submitOnce })

  const turn = (i: number, el: HTMLElement) => {
    if (connected || busy || lastResult?.ok) return
    const nr = (rot[i] + 1) % 4
    const nm = myMoves + 1
    const patch: Record<string, unknown> = { [`rot:${i}`]: nr, [`rotby:${i}`]: me, [`rmoves:${me}`]: nm }
    setPending((p) => ({ ...p, ...patch }))
    patchShared(patch)
    sfx.play('click', { pitch: 0.9 + Math.random() * 0.2 })
    const nextRot = rot.slice()
    nextRot[i] = nr
    const r = routeReach(n, board.base, nextRot, board.fromRow, board.toRow)
    if (r.connected) {
      sfx.play('unlock')
      sfx.play('cheer')
      const cells = Array.from(r.reached)
      cells.forEach((c, k) => later(() => good(boardRef.current?.querySelector(`[data-cell="${c}"]`), { sound: null, count: 6, spread: 30, colors: [glow, accent, '#fff'] }), k * 60))
      setPopup((q) => ({ text: t('game.route.open'), k: q.k + 1 }))
      celebrate(boardRef.current, undefined, { ms: 0, sound: null, colors: [glow, accent, '#ffffff', '#ffd68a'] })
      const payload = { success: true, score: Math.max(50, 1000 - (moves + 1) * 12) }
      later(() => submitOnce(`route:${activity.id}`, payload), 750)
    } else if (r.reached.size > best.current) {
      sfx.note(Math.min(7, r.reached.size % 8), 'chimes', 0.35)
      good(el, { sound: null, count: 8, spread: 30, colors: [accent, glow, '#fff'] })
    } else if (r.reached.size < reach.reached.size) {
      oops(el, { volume: 0.4, amount: 0.6 })
    } else {
      good(el, { sound: null, count: 3, spread: 16, glyphs: ['❄', '·'], bounce: 0.4 })
    }
    best.current = Math.max(best.current, r.reached.size)
  }

  const prevSize = useRef(reach.reached.size)
  useEffect(() => {
    if (reach.reached.size > prevSize.current && !connected) sfx.play('chime', { volume: 0.5 })
    prevSize.current = reach.reached.size
  }, [reach.reached.size, connected])

  return (
    <PaperStage theme={theme} accent={accent}>
      <style>{CSS}</style>
      <div className="absolute inset-0 flex flex-col items-center gap-2 px-2 pt-11 pb-2 sm:px-4 phone-l:flex-row phone-l:items-stretch phone-l:pt-8 phone-l:pb-1.5" style={cssVars({ '--glow': glow })}>
        {/* legend */}
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-1.5 text-sm font-bold phone-l:w-[28%] phone-l:flex-col phone-l:items-stretch phone-l:justify-start phone-l:text-xs">
          <div className="pp-card fb-tag px-3 py-1.5 phone-l:px-2 phone-l:py-1"><span className="font-display text-base font-normal phone-l:text-sm">◉ {from} → ★ {to}</span></div>
          <div className="pp-card flex gap-3 px-3 py-1.5 phone-l:flex-col phone-l:gap-0.5 phone-l:px-2 phone-l:py-1">
            <span>💡 {reach.reached.size}/≥{board.solution.length}</span>
            <span>🔄 {moves}<span className="opacity-70"> · you {myMoves}</span></span>
          </div>
          <p className="text-center text-[11px] opacity-70 max-sm:hidden phone-l:block">Tap a square to turn it. Light ◉ to ★.</p>
        </div>

        {/* the map */}
        <div className="relative flex min-h-0 w-full flex-1 items-center justify-center [container-type:size]">
          <div className="pp-card relative p-[4%]" style={{ width: 'min(92cqw, 92cqh)', aspectRatio: '1', rotate: '0.5deg', background: `var(--grain), repeating-radial-gradient(circle at 20% 80%, transparent 0 22px, color-mix(in srgb, var(--paper-edge) 18%, transparent) 22px 23px), linear-gradient(175deg, var(--paper), var(--paper-2))` }}>
            {/* compass rose */}
            <svg aria-hidden viewBox="-20 -20 40 40" className="absolute top-[0.5%] right-[0.5%] size-[7%] opacity-50"><path d="M0 -18 L4 0 L0 18 L-4 0 Z M-18 0 L0 4 L18 0 L0 -4 Z" fill="currentColor" /></svg>
            {/* gates: pinned tags at the board edges */}
            <span className="rp-gate absolute left-0 z-10 -translate-x-1/2 -translate-y-1/2 rounded-full px-1.5 py-0.5 text-xs font-black text-white shadow-md" style={{ top: `calc(4% + 92% * ${(board.fromRow + 0.5) / n})`, background: accent, boxShadow: `0 0 12px ${accent}` }} title={from}>◉</span>
            <span className="rp-gate absolute right-0 z-10 translate-x-1/2 -translate-y-1/2 rounded-full px-1.5 py-0.5 text-xs font-black text-white shadow-md" style={{ top: `calc(4% + 92% * ${(board.toRow + 0.5) / n})`, background: connected ? glow : '#8b8b8b', color: connected ? '#3a2415' : '#fff', boxShadow: connected ? `0 0 16px ${glow}` : undefined }} title={to}>★</span>
            <div ref={boardRef} className="relative grid size-full gap-[2%]" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
              {board.base.map((mask, i) => (
                <div key={i} data-cell={i} className="flex items-center justify-center">
                  <Square mask={mask} turns={turns[i]} lit={order.get(i) ?? -1} connected={connected} glow={glow} accent={accent} dark={dark} turner={lastTurner(i)} n={n}
                    label={t('game.route.square', { c: (i % n) + 1, r: Math.floor(i / n) + 1, lit: order.has(i) ? t('game.route.litSuffix') : '' })} onTurn={(el) => turn(i, el)} />
                </div>
              ))}
            </div>
            {popup.text && (
              <div key={popup.k} className="pointer-events-none absolute inset-x-0 top-[38%] flex justify-center">
                <span className="pp-pop font-display text-3xl sm:text-4xl phone-l:text-2xl" style={{ color: glow, textShadow: '0 2px 0 rgba(40,20,5,.7), 0 0 20px rgba(255,214,138,.8)' }}>{popup.text}</span>
              </div>
            )}
          </div>
          {(connected || lastResult?.ok || busy) && (
            <div className="absolute inset-x-2 bottom-1 flex justify-center">
              {busy || lastResult ? <ResultBanner result={lastResult} theme={theme} accent={accent} busy={busy} className="max-w-lg" />
                : <div className="pp-card pp-pop px-4 py-2 font-display text-xl">{t('game.route.openBig')}</div>}
            </div>
          )}
        </div>
      </div>
    </PaperStage>
  )
}
