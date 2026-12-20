'use client'
/**
 * Maze, paper edition: the hedge maze as a hand-cut paper map. Walk block by block with the arrow keys /
 * WASD, the on-screen pad, or tap a path square to be walked there. Friends show as coloured pins
 * (shared `pos:<username>`, same shape as the 3D game), and the same `{ success, score }` submit goes out
 * when you reach the goal.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { sfx } from '@/lib/audio/sfx'
import { useT } from '@/lib/i18n/client'
import type { EngineProps } from '../types'
import { generateMaze, type Maze } from '../lib/maze'
import { clamp } from '../lib/rng'
import { celebrate, nudge } from '../ui/juice'
import { cssVars, SandGlass } from '../ui/Materials'
import { PaperStage } from './PaperKit'
import { ActionFrame, Bar, PaperChip, Popup, ResultLayer, useSubmitOnce, useTimeouts, userColor } from './actionDom'
import { assetEmoji } from './assetEmoji'

type Pos = { x: number; z: number; t?: number }
const STEP_MS = 120

const CSS = `
.mz-w { background: var(--grain), linear-gradient(180deg, #5d9a6d, #2f6b45); box-shadow: inset 0 -2px 0 rgba(0,0,0,.25), inset 0 2px 0 rgba(255,255,255,.25); }
.mz-dark .mz-w { background: var(--grain), linear-gradient(180deg, #93b4ff, #4d6fd0); }
.mz-o { background: var(--paper); }
.mz-trail { background: color-mix(in srgb, var(--glow) 28%, var(--paper)); }
.mz-me { animation: mz-bob 0.8s ease-in-out infinite; filter: drop-shadow(0 2px 2px rgba(0,0,0,.45)); }
.mz-goal { animation: mz-bob 1.1s ease-in-out infinite; filter: drop-shadow(0 0 6px var(--glow)); }
@keyframes mz-bob { 0%,100% { translate: 0 0 } 50% { translate: 0 -8% } }
`

function fmtTime(s: number) {
  const m = Math.floor(s / 60)
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`
}

/** BFS distance from the goal to every open block */
function distFromGoal(maze: Maze): Int32Array {
  const { dim, walls } = maze
  const dist = new Int32Array(dim * dim).fill(-1)
  const q: number[] = [maze.goal.y * dim + maze.goal.x]
  dist[q[0]] = 0
  for (let h = 0; h < q.length; h++) {
    const i = q[h]
    const x = i % dim
    const y = (i - x) / dim
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy
      if (nx < 0 || ny < 0 || nx >= dim || ny >= dim) continue
      const j = ny * dim + nx
      if (walls[j] || dist[j] >= 0) continue
      dist[j] = dist[i] + 1
      q.push(j)
    }
  }
  return dist
}

export function MazePaper(props: EngineProps<'maze'>) {
  const { activity, playerCount, me, present, shared, patchShared, submit, busy, lastResult, theme, accent } = props
  const t = useT()
  const { size, goalName, goalAsset } = activity.data
  const dark = theme === 'dark'
  const glow = dark ? '#9df5e2' : '#f2b134'
  const scaled = clamp(size + (playerCount <= 2 ? -1 : playerCount >= 5 ? 1 : 0), 5, 16)
  const maze = useMemo(() => generateMaze(scaled, activity.id), [scaled, activity.id])
  const { dim } = maze
  const fromGoal = useMemo(() => distFromGoal(maze), [maze])
  const totalDist = Math.max(1, fromGoal[maze.start.y * dim + maze.start.x])

  const [pos, setPos] = useState({ x: maze.start.x, y: maze.start.y })
  const [trail, setTrail] = useState<Set<number>>(() => new Set([maze.start.y * dim + maze.start.x]))
  const [steps, setSteps] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const [reached, setReached] = useState(false)
  const [popup, setPopup] = useState({ text: '', color: accent, k: 0 })
  const [win, setWin] = useState(0)
  const startedAt = useRef(0)
  const posRef = useRef(pos)
  const walk = useRef<number[]>([])
  const walkTimer = useRef<number | undefined>(undefined)
  const lastKey = useRef(0)
  const boardRef = useRef<HTMLDivElement>(null)
  const submitOnce = useSubmitOnce(submit)
  const later = useTimeouts()
  const won = reached || !!lastResult?.ok

  useEffect(() => {
    startedAt.current = performance.now()
    const id = window.setInterval(() => setElapsed((performance.now() - startedAt.current) / 1000), 500)
    return () => window.clearInterval(id)
  }, [])
  useEffect(() => () => window.clearTimeout(walkTimer.current), [])

  const others = useMemo(() => {
    const out: { name: string; x: number; y: number }[] = []
    for (const name of present) {
      if (name === me) continue
      const v = shared[`pos:${name}`] as Pos | undefined
      if (v && typeof v.x === 'number' && typeof v.z === 'number') out.push({ name, x: Math.floor(v.x), y: Math.floor(v.z) })
    }
    return out
  }, [present, me, shared])

  const onReach = useCallback(() => {
    setReached(true)
    setWin((w) => w + 1)
    sfx.play('unlock'); sfx.play('cheer')
    setPopup((p) => ({ text: `${goalName}!`, color: glow, k: p.k + 1 }))
    celebrate(boardRef.current, undefined, { ms: 0, sound: null, colors: [glow, accent, '#ffffff', '#ffd68a'] })
    const secs = (performance.now() - startedAt.current) / 1000
    const payload = { success: true, score: Math.max(50, Math.round(1200 - secs * 6)) }
    later(() => submitOnce(`maze:${activity.id}`, payload), 750)
  }, [goalName, glow, accent, later, submitOnce, activity.id])

  const bestBand = useRef(0)
  const dHere = fromGoal[pos.y * dim + pos.x] ?? -1
  const warmth = dHere >= 0 ? Math.max(0, Math.min(1, 1 - dHere / totalDist)) : 0
  const band = Math.floor(warmth * 4)
  useEffect(() => {
    if (band <= bestBand.current || band >= 4) return
    bestBand.current = band
    sfx.play('chime', { volume: 0.55, pitch: 1 + band * 0.12 })
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPopup((q) => ({ text: band === 3 ? t('paper.maze.close') : band === 2 ? t('paper.maze.warmer') : t('paper.maze.trail'), color: glow, k: q.k + 1 }))
  }, [band, glow, t])

  const stepTo = useCallback((nx: number, ny: number): boolean => {
    if (won) return false
    if (nx < 0 || ny < 0 || nx >= dim || ny >= dim || maze.walls[ny * dim + nx]) {
      sfx.play('vote', { volume: 0.25, pitch: 0.8 })
      nudge(boardRef.current, 0.4)
      return false
    }
    posRef.current = { x: nx, y: ny }
    setPos(posRef.current)
    setTrail((s) => (s.has(ny * dim + nx) ? s : new Set(s).add(ny * dim + nx)))
    setSteps((s) => s + 1)
    sfx.play('tick', { volume: 0.2, pitch: 1.2 })
    patchShared({ [`pos:${me}`]: { x: nx + 0.5, z: ny + 0.5, t: Date.now() } })
    if (nx === maze.goal.x && ny === maze.goal.y) onReach()
    return true
  }, [won, dim, maze, patchShared, me, onReach])

  const move = useCallback((dx: number, dy: number) => {
    window.clearTimeout(walkTimer.current)
    walk.current = []
    stepTo(posRef.current.x + dx, posRef.current.y + dy)
  }, [stepTo])

  // arrows / WASD, repeat allowed (holding a key keeps walking)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tg = e.target as HTMLElement | null
      if (tg && (tg instanceof HTMLInputElement || tg instanceof HTMLTextAreaElement || tg.isContentEditable)) return
      const k = e.key.toLowerCase()
      const d = k === 'arrowup' || k === 'w' ? [0, -1] : k === 'arrowdown' || k === 's' ? [0, 1] : k === 'arrowleft' || k === 'a' ? [-1, 0] : k === 'arrowright' || k === 'd' ? [1, 0] : null
      if (!d) return
      e.preventDefault()
      const now = performance.now()
      if (e.repeat && now - lastKey.current < STEP_MS) return
      lastKey.current = now
      move(d[0], d[1])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [move])

  /** tap a path square: BFS from here, then walk the route one block at a time */
  const walkTo = (tx: number, ty: number) => {
    if (won || maze.walls[ty * dim + tx]) return
    const from = posRef.current
    const prev = new Map<number, number>([[from.y * dim + from.x, -1]])
    const q = [from.y * dim + from.x]
    for (let h = 0; h < q.length && !prev.has(ty * dim + tx); h++) {
      const i = q[h]
      const x = i % dim, y = (i - x) / dim
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy
        const j = ny * dim + nx
        if (nx < 0 || ny < 0 || nx >= dim || ny >= dim || maze.walls[j] || prev.has(j)) continue
        prev.set(j, i)
        q.push(j)
      }
    }
    const route: number[] = []
    for (let c = ty * dim + tx; c !== -1 && c !== undefined; c = prev.get(c) ?? -1) route.push(c)
    route.reverse().shift()
    window.clearTimeout(walkTimer.current)
    walk.current = route
    const tick = () => {
      const nxt = walk.current.shift()
      if (nxt === undefined) return
      const ok = stepTo(nxt % dim, Math.floor(nxt / dim))
      if (ok && walk.current.length) walkTimer.current = window.setTimeout(tick, STEP_MS)
    }
    tick()
  }

  const cellPct = 100 / dim
  const goalDist = maze.dist[maze.goal.y * dim + maze.goal.x]

  return (
    <PaperStage theme={theme} accent={accent} win={win}>
      <style href="frostbound-paper-maze" precedence="medium">{CSS}</style>
      <ActionFrame
        hud={<>
          <PaperChip label={t('paper.find')} value={`${assetEmoji(goalAsset)} ${goalName}`} accent={accent} />
          <PaperChip label={t('paper.time')} value={<span className="inline-flex items-center gap-1"><SandGlass className="text-xs" />{fmtTime(elapsed)}</span>} />
          <PaperChip label={warmth > 0.75 ? t('paper.maze.warmthHot') : t('paper.maze.warmth')} value={<Bar value={warmth} max={1} accent={glow} />} accent={glow} pulse={warmth > 0.85 && !won} />
          <span className="contents phone-l:hidden">
            <PaperChip label={t('paper.maze.steps')} value={steps} />
            <PaperChip label={t('paper.maze.size')} value={`${maze.size}×${maze.size}`} />
          </span>
          {others.length > 0 && (
            <div className="pp-card pointer-events-auto flex items-center gap-1 px-2.5 py-1.5">
              {others.map((o) => <span key={o.name} className="rounded-full px-2 py-0.5 text-xs font-bold text-white" style={{ background: userColor(o.name) }}>{o.name}</span>)}
            </div>
          )}
        </>}
        bottom={
          <div className="pointer-events-auto flex w-full items-end justify-between gap-3 phone-l:justify-end">
            <div className="grid touch-manipulation grid-cols-3 gap-1 select-none">
              <span />
              <PadBtn label={t('paper.maze.up')} onGo={() => move(0, -1)}>▲</PadBtn>
              <span />
              <PadBtn label={t('paper.maze.left')} onGo={() => move(-1, 0)}>◀</PadBtn>
              <PadBtn label={t('paper.maze.down')} onGo={() => move(0, 1)}>▼</PadBtn>
              <PadBtn label={t('paper.maze.right')} onGo={() => move(1, 0)}>▶</PadBtn>
            </div>
            <div className="pp-card pointer-events-none hidden rounded-[18px]! px-3 py-1 text-xs font-bold sm:block">{t('paper.maze.hint')}</div>
          </div>
        }
        overlay={won ? <ResultLayer theme={theme} accent={accent} ended={reached} localWin busy={busy} lastResult={lastResult} /> : null}
      >
        <div className="absolute inset-x-3 top-[5.6rem] bottom-32 flex items-center justify-center [container-type:size] phone-l:top-11 phone-l:right-40 phone-l:bottom-2">
          <div
            ref={boardRef}
            role="img"
            aria-label={t('paper.maze.board')}
            className={`pp-card relative p-1.5 ${dark ? 'mz-dark' : ''}`}
            style={{ width: 'min(100cqw, 100cqh)', aspectRatio: '1', ...cssVars({ '--glow': glow }) }}
          >
            <div className="relative h-full w-full" style={{ display: 'grid', gridTemplateColumns: `repeat(${dim}, 1fr)`, gridTemplateRows: `repeat(${dim}, 1fr)` }}>
              {maze.walls.map((w, i) => {
                const x = i % dim, y = Math.floor(i / dim)
                return w ? <div key={i} className="mz-w" /> : (
                  <div key={i} className={trail.has(i) ? 'mz-trail' : 'mz-o'} onClick={() => walkTo(x, y)} />
                )
              })}
              <Token x={maze.goal.x} y={maze.goal.y} pct={cellPct} className="mz-goal">{assetEmoji(goalAsset)}</Token>
              {others.map((o) => <Token key={o.name} x={o.x} y={o.y} pct={cellPct} ring={userColor(o.name)}>📍</Token>)}
              <Token x={pos.x} y={pos.y} pct={cellPct} className="mz-me" ring={accent}>🧝</Token>
            </div>
          </div>
        </div>
      </ActionFrame>
      <Popup text={popup.text} color={popup.color} k={popup.k} />
      {goalDist > 0 && !won && <div className="sr-only" aria-live="polite">{t('paper.maze.away', { name: goalName, n: dHere })}</div>}
    </PaperStage>
  )
}

function Token({ x, y, pct, children, className = '', ring }: { x: number; y: number; pct: number; children: React.ReactNode; className?: string; ring?: string }) {
  return (
    <div aria-hidden className={`pointer-events-none absolute flex items-center justify-center transition-[left,top] duration-100 ${className}`}
      style={{ left: `${x * pct}%`, top: `${y * pct}%`, width: `${pct}%`, height: `${pct}%`, fontSize: `min(${pct * 0.8}cqw, ${pct * 0.8}cqh)`, ...(ring ? { background: `radial-gradient(circle, ${ring}66, transparent 70%)` } : {}) }}>
      {children}
    </div>
  )
}

function PadBtn({ label, onGo, children }: { label: string; onGo: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onGo} className="pp-tile size-11 text-sm">
      {children}
    </button>
  )
}
