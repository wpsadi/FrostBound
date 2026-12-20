'use client'
/**
 * Dig, paper edition: a grid of paper snow-drifts. Numbers count unstable neighbours; a warm glow on the
 * dug squares says how close the treasure is. Three collapses and the drift gives way.
 * Same board (`generateDig`), same shared keys (`cell:<i>`, `flag:<attempt>:<i>`, `dig:attempt`) and the
 * same `{ success, score }` submit as action/DigGame. Keyboard: arrows move, Enter/Space digs, F flags.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { sfx } from '@/lib/audio/sfx'
import { useT } from '@/lib/i18n/client'
import type { EngineProps } from '../types'
import { floodReveal, generateDig } from '../lib/boards'
import { useOptimisticShared } from '../lib/optimistic'
import { celebrate, good, nudge } from '../ui/juice'
import { cssVars } from '../ui/Materials'
import { PaperStage } from './PaperKit'
import { ActionFrame, PaperChip, Popup, ResultLayer, readNum, useSubmitOnce, useTimeouts, userColor } from './actionDom'
import { assetEmoji } from './assetEmoji'

const MAX_COLLAPSES = 3
const LONG_PRESS_MS = 420
type CellVal = { by: string; a: number }

const CSS = `
.dg-cell { position: relative; aspect-ratio: 1; display: flex; align-items: center; justify-content: center; font-weight: 900; line-height: 1; min-width: 0; touch-action: manipulation; }
.dg-cell[data-dug="false"] { background: var(--grain), radial-gradient(circle at 35% 25%, #fff, #e9f0fb 70%); border-radius: 30% 36% 28% 38% / 36% 28% 38% 30%; box-shadow: inset 0 -3px 0 rgba(90,120,170,.25), 0 3px 0 #b9c7de, 0 6px 8px -4px rgba(0,0,0,.45); cursor: pointer; }
[data-theme="dark"] .dg-cell[data-dug="false"], .dg-dark .dg-cell[data-dug="false"] { background: var(--grain), radial-gradient(circle at 35% 25%, #dfe8ff, #9fb1de 75%); }
@media (hover: hover) { .dg-cell[data-dug="false"]:hover { translate: 0 -2px; } }
.dg-cell[data-dug="false"]:active { translate: 0 2px; box-shadow: inset 0 -3px 0 rgba(90,120,170,.25), 0 0 0 #b9c7de; }
.dg-cell[data-dug="true"] { border-radius: 10px; box-shadow: inset 0 3px 6px rgba(60,30,10,.45); animation: pp-pop .3s cubic-bezier(.3,1.5,.5,1) both; }
.dg-cell:focus-visible { outline: 3px solid var(--focus-ink, #7a4a12); outline-offset: 2px; z-index: 2; }
.dg-hot { animation: dg-hot 1.4s ease-in-out infinite; }
@keyframes dg-hot { 0%,100% { filter: brightness(1) } 50% { filter: brightness(1.18) } }
`

/** warm = near the treasure (same idea as the 3D heat tint) */
const heatBg = (d: number, dark: boolean) => {
  const t = Math.min(1, d / 5)
  return `hsl(${Math.round(24 + t * 190)} ${dark ? 60 : 70}% ${dark ? 52 - t * 12 : 66 - t * 10}%)`
}

export function DigPaper(props: EngineProps<'dig'>) {
  const { activity, playerCount, me, shared, patchShared, submit, busy, lastResult, theme, accent } = props
  const t = useT()
  const { gridSize, treasure, treasureName, hazards } = activity.data
  const dark = theme === 'dark'

  const [state, setPending] = useOptimisticShared(shared as Record<string, unknown>)
  const attempt = readNum(state['dig:attempt'])
  const hz = Math.max(2, hazards + (playerCount >= 5 ? 1 : playerCount <= 2 ? -1 : 0))
  const board = useMemo(() => generateDig(gridSize, hz, attempt ? `${activity.id}:${attempt}` : activity.id), [gridSize, hz, activity.id, attempt])
  const n = board.n

  const dugBy = (i: number): string | null => {
    const v = state[`cell:${i}`] as CellVal | undefined
    return v && v.a === attempt ? v.by : null
  }
  const flagBy = (i: number): string | null => {
    const v = state[`flag:${attempt}:${i}`]
    return typeof v === 'string' && v ? v : null
  }
  const cells = Array.from({ length: n * n }, (_, i) => i)
  const collapses = cells.filter((i) => board.hazard[i] && dugBy(i)).length
  const found = !!dugBy(board.treasure)
  const won = found && collapses < MAX_COLLAPSES
  const lost = !won && collapses >= MAX_COLLAPSES
  const ended = won || lost
  const dugCount = cells.filter((i) => dugBy(i)).length

  const [popup, setPopup] = useState({ text: '', color: accent, k: 0 })
  const [flagMode, setFlagMode] = useState(false)
  const [cursor, setCursor] = useState(0)
  const [win, setWin] = useState(0)
  const [fail, setFail] = useState(0)
  const boardRef = useRef<HTMLDivElement>(null)
  const submitOnce = useSubmitOnce(submit)
  const later = useTimeouts()
  const bestHeat = useRef(99)
  const press = useRef<{ i: number; id: number; long: boolean } | null>(null)
  const pressTimer = useRef<number | undefined>(undefined)
  const cellEl = (i: number) => boardRef.current?.querySelector<HTMLElement>(`[data-cell="${i}"]`) ?? null

  const toggleFlag = (i: number) => {
    if (ended || dugBy(i)) return
    sfx.play(flagBy(i) ? 'tick' : 'pop', { volume: 0.6, pitch: 1.3 })
    try { navigator.vibrate?.(12) } catch { /* not supported */ }
    const patch = { [`flag:${attempt}:${i}`]: flagBy(i) ? null : me }
    setPending((q) => ({ ...q, ...patch }))
    patchShared(patch)
  }

  const dig = (i: number) => {
    if (flagMode) return toggleFlag(i)
    if (ended || busy || lastResult?.ok || dugBy(i) || flagBy(i)) return
    const patch: Record<string, unknown> = {}
    if (board.hazard[i]) {
      patch[`cell:${i}`] = { by: me, a: attempt } satisfies CellVal
      const c = collapses + 1
      sfx.play('splat', { volume: 0.6 })
      sfx.play('drum', { pitch: 0.6, volume: 0.7 })
      nudge(boardRef.current, 1.6)
      setPopup((q) => ({ text: c >= MAX_COLLAPSES ? t('paper.dig.collapsed') : t('paper.dig.collapse', { n: c, max: MAX_COLLAPSES }), color: '#ff6b6b', k: q.k + 1 }))
      if (c >= MAX_COLLAPSES) { setFail((f) => f + 1); submitOnce(`dig:${attempt}`, { success: false, score: dugCount * 5 }) }
    } else {
      const reveal = i === board.treasure ? [i] : floodReveal(board, i, (j) => !!dugBy(j) || j === board.treasure || !!flagBy(j))
      reveal.forEach((j) => (patch[`cell:${j}`] = { by: me, a: attempt } satisfies CellVal))
      sfx.play('pop', { pitch: 0.9 + Math.random() * 0.3 })
      good(cellEl(i), { sound: null, count: 8 + reveal.length, colors: ['#fff', '#cfe0ff', accent] })
      if (i === board.treasure) {
        sfx.play('unlock'); sfx.play('cheer')
        setPopup((q) => ({ text: t('paper.dig.found', { name: treasureName }), color: '#f2b134', k: q.k + 1 }))
        celebrate(boardRef.current, undefined, { ms: 0, sound: null, colors: ['#f2b134', accent, '#ffffff', '#ffd68a'] })
        setWin((w) => w + 1)
        const payload = { success: true, score: Math.max(50, 500 - collapses * 120 - dugCount * 4) }
        later(() => submitOnce(`dig:${attempt}`, payload), 700)
      } else {
        const h = board.heat[i]
        if (h < bestHeat.current) {
          bestHeat.current = h
          if (h <= 2) setPopup((q) => ({ text: h <= 1 ? t('paper.dig.hot') : t('paper.dig.warmer'), color: '#ff9a4a', k: q.k + 1 }))
        }
      }
    }
    setPending((q) => ({ ...q, ...patch }))
    patchShared(patch)
  }

  const retry = () => {
    sfx.play('magic')
    bestHeat.current = 99
    const patch = { 'dig:attempt': attempt + 1 }
    setPending(patch)
    patchShared(patch)
  }

  // teammates' collapses shake the paper too
  const prevCollapses = useRef(collapses)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (collapses > prevCollapses.current) { nudge(boardRef.current, 1.4); if (collapses >= MAX_COLLAPSES) setFail((f) => f + 1) }
    prevCollapses.current = collapses
  }, [collapses])
  useEffect(() => { if (found && collapses < MAX_COLLAPSES) setWin((w) => w || 1) }, [found, collapses])

  const key = (e: React.KeyboardEvent) => {
    const x = cursor % n
    const y = Math.floor(cursor / n)
    let next = cursor
    if (e.key === 'ArrowRight') next = x < n - 1 ? cursor + 1 : cursor
    else if (e.key === 'ArrowLeft') next = x > 0 ? cursor - 1 : cursor
    else if (e.key === 'ArrowDown') next = y < n - 1 ? cursor + n : cursor
    else if (e.key === 'ArrowUp') next = y > 0 ? cursor - n : cursor
    else if (e.key === 'f' || e.key === 'F') { e.preventDefault(); toggleFlag(cursor); return }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); dig(cursor); return }
    else return
    e.preventDefault()
    setCursor(next)
    cellEl(next)?.focus()
  }

  const stateLabel = (i: number): string => {
    if (dugBy(i)) return board.hazard[i] ? t('paper.dig.sHole') : i === board.treasure ? t('paper.dig.sTreasure') : board.numbers[i] ? t('paper.dig.sNum', { n: board.numbers[i] }) : t('paper.dig.sClear')
    return flagBy(i) ? t('paper.dig.sFlag') : t('paper.dig.sSnow')
  }

  const cw = `calc(min(${(100 / n).toFixed(2)}cqw, ${(100 / n).toFixed(2)}cqh) - 6px)`
  const NUM_COL = ['', '#2a62c9', '#2d8a4e', '#c9372c', '#6a3fb5', '#a8571b', '#1b8f95', '#333', '#777']

  return (
    <PaperStage theme={theme} accent={accent} win={win} fail={fail}>
      <style href="frostbound-paper-dig" precedence="medium">{CSS}</style>
      <ActionFrame
        hud={<>
          <PaperChip label={t('paper.find')} value={`${assetEmoji(treasure)} ${treasureName}`} accent={accent} />
          <PaperChip label={t('paper.dig.stability')} value={<span className="tracking-widest">{Array.from({ length: MAX_COLLAPSES }, (_, k) => (k < MAX_COLLAPSES - collapses ? '❄️' : '💥')).join('')}</span>} pulse={collapses === MAX_COLLAPSES - 1 && !ended} accent={collapses === MAX_COLLAPSES - 1 ? '#ff6b6b' : undefined} />
          <PaperChip label={t('paper.dig.dug')} value={`${dugCount} / ${n * n}`} />
          <span className="contents phone-l:hidden"><PaperChip label={t('paper.dig.unstable')} value={hz} /></span>
        </>}
        bottom={<>
          <button type="button" aria-pressed={flagMode} title={t('paper.dig.flagTitle')} onClick={() => { sfx.play('click', { volume: 0.6 }); setFlagMode((f) => !f) }}
            className={`pp-tile pointer-events-auto min-h-11 px-4 py-2 text-sm ${flagMode ? 'fb-throb' : ''}`} data-on={flagMode} style={cssVars({ '--glow': accent })}>
            {flagMode ? t('paper.dig.flagging') : t('paper.dig.digging')}
          </button>
          <div className="pp-card pointer-events-none rounded-[18px]! px-3 py-1 text-center text-xs font-bold phone-l:max-w-[50%] phone-l:text-[11px]">
            {flagMode ? t('paper.dig.hintFlag') : t('paper.dig.hintDig')}
            <span className="max-sm:hidden"> · {t('paper.dig.hintNums')}</span>
          </div>
        </>}
        overlay={ended || lastResult?.ok ? (
          <ResultLayer theme={theme} accent={accent} ended={ended} localWin={won} busy={busy} lastResult={lastResult} onRetry={retry} detail={lost ? t('paper.dig.lost') : undefined} />
        ) : null}
      >
        <div className="absolute inset-x-3 top-[5.6rem] bottom-14 flex items-center justify-center [container-type:size] phone-l:top-11 phone-l:bottom-10">
          <div
            ref={boardRef}
            role="grid"
            aria-label={treasureName}
            onKeyDown={key}
            className={`pp-card grid gap-[3px] p-2 ${dark ? 'dg-dark' : ''}`}
            style={{ gridTemplateColumns: `repeat(${n}, ${cw})`, width: 'fit-content', maxWidth: '100%' }}
          >
            {cells.map((i) => {
              const by = dugBy(i)
              const fl = flagBy(i)
              const isT = i === board.treasure
              const heat = board.heat[i]
              return (
                <button
                  key={`${attempt}:${i}`}
                  type="button"
                  role="gridcell"
                  data-cell={i}
                  data-dug={!!by}
                  tabIndex={i === cursor ? 0 : -1}
                  aria-label={t('paper.dig.cell', { r: Math.floor(i / n) + 1, c: (i % n) + 1, state: stateLabel(i) })}
                  aria-disabled={!!by}
                  onFocus={() => setCursor(i)}
                  onClick={(e) => { if (e.detail === 0 || !press.current?.long) dig(i); press.current = null }}
                  onContextMenu={(e) => { e.preventDefault(); toggleFlag(i) }}
                  onPointerDown={(e) => {
                    if (e.pointerType === 'mouse') return
                    press.current = { i, id: e.pointerId, long: false }
                    window.clearTimeout(pressTimer.current)
                    pressTimer.current = window.setTimeout(() => { if (press.current?.i === i) { press.current.long = true; toggleFlag(i) } }, LONG_PRESS_MS)
                  }}
                  onPointerUp={() => window.clearTimeout(pressTimer.current)}
                  onPointerCancel={() => { window.clearTimeout(pressTimer.current); press.current = null }}
                  onPointerLeave={() => window.clearTimeout(pressTimer.current)}
                  className={`dg-cell ${by && !board.hazard[i] && heat <= 1 && !isT ? 'dg-hot' : ''}`}
                  style={{
                    fontSize: `calc(${cw} * 0.5)`,
                    ...(by ? { background: board.hazard[i] ? 'radial-gradient(circle, #ffd0cc, #e0524f)' : isT ? 'radial-gradient(circle, #fff3b0, #f2b134)' : heatBg(heat, dark), color: NUM_COL[board.numbers[i]] } : {}),
                  }}
                >
                  {by ? (
                    board.hazard[i] ? <span aria-hidden>💥</span> : isT ? <span aria-hidden>{assetEmoji(treasure)}</span> : board.numbers[i] ? <span className="drop-shadow-[0_1px_0_rgba(255,255,255,.6)]">{board.numbers[i]}</span> : null
                  ) : fl ? <span aria-hidden title={fl} style={{ filter: `drop-shadow(0 0 3px ${userColor(fl)})` }}>🚩</span> : null}
                  {by && by !== me && <span aria-hidden className="absolute right-0.5 bottom-0.5 size-1.5 rounded-full" style={{ background: userColor(by) }} />}
                </button>
              )
            })}
          </div>
        </div>
      </ActionFrame>
      <Popup text={popup.text} color={popup.color} k={popup.k} />
    </PaperStage>
  )
}
