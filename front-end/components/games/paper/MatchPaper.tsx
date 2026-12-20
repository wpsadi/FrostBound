'use client'
/**
 * Match, paper edition: memory cards cut from card stock, with a papercut snowflake on the back,
 * that flip over (CSS 3D) on a felt-and-parchment table. Mirrors action/MatchGame exactly:
 * same deck seed (`<id>:match:<attempt>`), same shared keys (`match:attempt`, `pair:<a>:<k>`,
 * `moves:<a>:<user>`, `peek:<user>`), same budget and the same `{ success, score }` submits.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { sfx } from '@/lib/audio/sfx'
import type { EngineProps } from '../types'
import { makeRng } from '../lib/rng'
import { useOptimisticShared } from '../lib/optimistic'
import { celebrate, good, nudge } from '../ui/juice'
import { cssVars } from '../ui/Materials'
import { PaperStage } from './PaperKit'
import { ActionFrame, Bar, PaperChip, Popup, ResultLayer, readNum, useSubmitOnce, useTimeouts, useWinFallback, userColor } from './actionDom'
import { useT } from '@/lib/i18n/client'

type CardDef = { pair: number; text: string; side: 'a' | 'b' }
type Peek = { a: number; i: number[] }

const CSS = `
.pm-card { perspective: 700px; touch-action: manipulation; }
.pm-inner { position: absolute; inset: 0; transform-style: preserve-3d; transition: transform 0.45s cubic-bezier(0.3, 1.35, 0.5, 1), translate 0.2s ease; }
.pm-card[data-up="true"] .pm-inner { transform: rotateY(180deg); }
@media (hover: hover) { .pm-card:not([data-up="true"]):hover .pm-inner { translate: 0 -4px; } }
.pm-face { position: absolute; inset: 0; backface-visibility: hidden; -webkit-backface-visibility: hidden; border-radius: 8px 11px 9px 12px / 11px 8px 12px 9px; overflow: hidden;
  box-shadow: 0 2px 0 rgba(60, 30, 10, 0.35), 0 8px 14px -8px rgba(0, 0, 0, 0.6); }
.pm-back { background: var(--grain), radial-gradient(circle at 50% 40%, var(--b1), var(--b2)); display: grid; place-items: center; }
.pm-back::after { content: ""; position: absolute; inset: 5px; border: 1.5px dashed rgba(255, 240, 200, 0.6); border-radius: 6px 9px 7px 10px; }
.pm-front { transform: rotateY(180deg); color: var(--paper-ink); background: var(--grain), linear-gradient(175deg, #fffaf0, #efdcb8); display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 6px; text-align: center;
  box-shadow: inset 0 0 0 3px var(--edge), 0 2px 0 rgba(60, 30, 10, 0.35), 0 8px 14px -8px rgba(0, 0, 0, 0.6); }
.pm-card[data-matched="true"] .pm-front { box-shadow: inset 0 0 0 3px var(--edge), 0 0 18px -2px var(--edge), 0 2px 0 rgba(60, 30, 10, 0.35); animation: pm-glow 2.4s ease-in-out infinite; }
.pm-card[data-hop="true"] { animation: pm-hop 0.6s cubic-bezier(0.3, 1.5, 0.5, 1); }
@keyframes pm-hop { 0% { translate: 0 0; rotate: 0deg } 40% { translate: 0 -14px; rotate: -5deg } 100% { translate: 0 0; rotate: 0deg } }
@keyframes pm-glow { 0%, 100% { filter: brightness(1) } 50% { filter: brightness(1.07) } }
`

/** six-fold papercut snowflake for the card backs */
function Flake({ color }: { color: string }) {
  return (
    <svg viewBox="-50 -50 100 100" className="size-[62%] drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)]" aria-hidden>
      {Array.from({ length: 6 }, (_, k) => (
        <g key={k} transform={`rotate(${k * 60})`} fill={color}>
          <rect x="-3" y="-42" width="6" height="42" rx="2" />
          <path d="M0 -30 L-12 -40 L-9 -43 L0 -35 L9 -43 L12 -40 Z" />
          <path d="M0 -16 L-9 -24 L-6 -27 L0 -21 L6 -27 L9 -24 Z" />
        </g>
      ))}
      <circle r="8" fill={color} />
    </svg>
  )
}

export function MatchPaper(props: EngineProps<'match'>) {
  const t = useT()
  const { activity, playerCount, me, present, shared, patchShared, submit, busy, lastResult, theme, accent } = props
  const { pairs, theme: cardTheme } = activity.data
  const budget = Math.round(pairs.length * (playerCount <= 2 ? 3 : playerCount >= 5 ? 2.3 : 2.6)) + 2

  const [state, setPending] = useOptimisticShared(shared as Record<string, unknown>)
  const attempt = readNum(state['match:attempt'])

  const deck = useMemo(() => {
    const rng = makeRng(`${activity.id}:match:${attempt}`)
    const cards: CardDef[] = pairs.flatMap((p, k) => [
      { pair: k, text: p.a, side: 'a' as const },
      { pair: k, text: p.b, side: 'b' as const },
    ])
    return rng.shuffle(cards)
  }, [activity.id, attempt, pairs])

  // local grid shape from the board's real size (the deck order is what's shared)
  const boardRef = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 800, h: 480 })
  useEffect(() => {
    const el = boardRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); setBox({ w: r.width, h: r.height }) })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const n = deck.length
  const wide = box.w / Math.max(1, box.h) > 1.35
  const cols = wide ? Math.ceil(n / (n <= 10 ? 2 : n <= 18 ? 3 : 4)) : n % 5 === 0 || n === 14 ? 5 : 4
  const rows = Math.ceil(n / cols)
  const gap = box.w < 500 ? 6 : 10
  const cw = Math.max(40, Math.min((box.w - gap * (cols - 1)) / cols, ((box.h - gap * (rows - 1)) / rows) * 0.74, 150))
  const ch = cw / 0.74
  const coarse = useMemo(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches, [])

  const matchedBy = (pair: number): string | null => {
    const v = state[`pair:${attempt}:${pair}`]
    return typeof v === 'string' ? v : null
  }
  const matchedCount = pairs.filter((_, k) => matchedBy(k)).length
  const moves = Object.entries(state)
    .filter(([k]) => k.startsWith(`moves:${attempt}:`))
    .reduce((s, [, v]) => s + readNum(v), 0)
  const won = matchedCount >= pairs.length
  const lost = !won && moves >= budget
  const ended = won || lost

  const peeks = useMemo(() => {
    const m = new Map<number, string>()
    for (const [k, v] of Object.entries(shared)) {
      if (!k.startsWith('peek:') || k === `peek:${me}`) continue
      const pk = v as Peek | null
      if (pk && pk.a === attempt && Array.isArray(pk.i)) pk.i.forEach((idx) => m.set(idx, k.slice(5)))
    }
    return m
  }, [shared, me, attempt])

  const [flipped, setFlipped] = useState<number[]>([])
  const [myMoves, setMyMoves] = useState(0)
  const [combo, setCombo] = useState(0)
  const [wrongPair, setWrongPair] = useState<number[]>([])
  const [hops, setHops] = useState<Set<number>>(new Set())
  const [popup, setPopup] = useState({ text: '', color: accent, k: 0 })
  const later = useTimeouts()
  const submitOnce = useSubmitOnce(submit)
  useWinFallback({ won, attemptKey: `match:${attempt}`, payload: () => ({ success: true, score: Math.max(10, (budget - moves) * 50 + pairs.length * 100) }), me, present, busy, lastResult, submitOnce })

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFlipped([])
    setMyMoves(readNum(shared[`moves:${attempt}:${me}`]))
    setCombo(0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt])

  const cardEl = (i: number) => boardRef.current?.querySelector<HTMLElement>(`[data-card="${i}"]`)
  const hop = (idx: number[]) => {
    setHops((h) => new Set([...h, ...idx]))
    later(() => setHops((h) => { const s = new Set(h); idx.forEach((i) => s.delete(i)); return s }), 650)
  }

  const click = (i: number) => {
    if (ended || busy || lastResult?.ok) return
    const card = deck[i]
    if (matchedBy(card.pair) || flipped.includes(i) || flipped.length >= 2) return
    sfx.play('whoosh', { volume: 0.6 })
    sfx.paper('flip', { volume: 0.4 })
    const next = [...flipped, i]
    setFlipped(next)
    patchShared({ [`peek:${me}`]: { a: attempt, i: next } satisfies Peek })
    if (next.length < 2) return
    const [a, b] = next.map((j) => deck[j])
    const nm = myMoves + 1
    setMyMoves(nm)
    const totalMoves = moves + 1
    const patch: Record<string, unknown> = { [`moves:${attempt}:${me}`]: nm }
    if (a.pair === b.pair) {
      patch[`pair:${attempt}:${a.pair}`] = me
      const c = combo + 1
      setCombo(c)
      sfx.play('success')
      sfx.note(Math.min(7, c + 1), 'chimes', 0.5)
      hop(next)
      next.forEach((j) => later(() => good(cardEl(j), { sound: null, count: 12, spread: 50, colors: [userColor(me), accent, '#fff'] }), 220))
      setPopup((p) => ({ text: c > 1 ? t('game.match.combo', { n: c }) : t('game.match.one'), color: accent, k: p.k + 1 }))
      later(() => {
        setFlipped([])
        patchShared({ [`peek:${me}`]: null })
      }, 350)
      setPending((p) => ({ ...p, ...patch }))
      patchShared(patch)
      if (matchedCount + 1 >= pairs.length) {
        const score = Math.max(10, (budget - totalMoves) * 50 + pairs.length * 100)
        celebrate(boardRef.current, undefined, { ms: 0, colors: [accent, '#ffd68a', '#ffffff', userColor(me)] })
        later(() => sfx.play('cheer'), 180)
        hop(deck.map((_, j) => j))
        setPopup((p) => ({ text: t('game.match.all'), color: accent, k: p.k + 1 }))
        later(() => submitOnce(`match:${attempt}`, { success: true, score }), 720)
      } else if (totalMoves >= budget) {
        submitOnce(`match:${attempt}`, { success: false, score: (matchedCount + 1) * 100 })
      }
    } else {
      setCombo(0)
      sfx.play('vote', { volume: 0.45, pitch: 0.85 })
      setWrongPair(next)
      later(() => next.forEach((j) => nudge(cardEl(j), 1.2)), 420)
      setPending((p) => ({ ...p, ...patch }))
      patchShared(patch)
      later(() => {
        setWrongPair([])
        setFlipped([])
        patchShared({ [`peek:${me}`]: null })
      }, 950)
      if (totalMoves >= budget) {
        nudge(boardRef.current, 2)
        sfx.play('fail', { volume: 0.6 })
        submitOnce(`match:${attempt}`, { success: false, score: matchedCount * 100 })
      }
    }
  }

  // teammates' matches: a pop and a little hop of their two cards
  const seenPairs = useRef<Set<string>>(new Set())
  useEffect(() => {
    pairs.forEach((_, k) => {
      const by = matchedBy(k)
      const key = `${attempt}:${k}`
      if (by && !seenPairs.current.has(key)) {
        seenPairs.current.add(key)
        if (by !== me) {
          sfx.play('pop')
          const idx = deck.map((c, j) => (c.pair === k ? j : -1)).filter((j) => j >= 0)
          hop(idx)
          idx.forEach((j) => good(cardEl(j), { sound: null, count: 10, colors: [userColor(by), '#fff'] }))
        }
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared, attempt])

  const retry = () => {
    sfx.play('magic')
    const patch = { 'match:attempt': attempt + 1, [`peek:${me}`]: null }
    setPending(patch)
    patchShared(patch)
  }

  const remaining = Math.max(0, budget - moves)
  const dark = theme === 'dark'
  const back = dark ? { b1: '#3b3f95', b2: '#1f2260', f: '#cfe0ff' } : { b1: '#c43c48', b2: '#8e1f2b', f: '#fff6e3' }

  return (
    <PaperStage theme={theme} accent={accent}>
      <style href="frostbound-paper-match" precedence="medium">{CSS}</style>
      <ActionFrame
        hud={<>
          <PaperChip label={cardTheme} value={t('game.pairs', { a: matchedCount, b: pairs.length })} accent={accent} />
          <PaperChip label={t('game.movesLeft', { n: remaining })} value={<Bar value={remaining} max={budget} accent={remaining <= 3 ? '#e0524f' : accent} />} pulse={remaining <= 3 && !ended} />
          <PaperChip label={t('game.yours')} value={myMoves} />
          {combo > 1 && <PaperChip label={t('game.streak')} value={`×${combo}`} accent={accent} pulse />}
        </>}
        bottom={<div className="pp-card pointer-events-auto rounded-[18px]! px-4 py-1.5 text-center text-xs font-bold phone-l:max-w-[55%] phone-l:px-3 phone-l:py-1 phone-l:text-[11px]">{t(coarse ? 'game.match.hintShortTap' : 'game.match.hintShortFlip')}</div>}
        overlay={ended || lastResult?.ok ? (
          <ResultLayer theme={theme} accent={accent} ended={ended} localWin={won} busy={busy} lastResult={lastResult} onRetry={retry} detail={t('game.matchDetail', { a: matchedCount, b: pairs.length, m: moves, budget })} />
        ) : null}
      >
        <div className="absolute inset-x-3 top-[5.6rem] bottom-12 sm:inset-x-6 phone-l:top-12 phone-l:right-2 phone-l:bottom-9 phone-l:left-2">
          <div ref={boardRef} className="relative flex h-full w-full items-center justify-center">
            <div className="grid" style={{ gridTemplateColumns: `repeat(${cols}, ${cw}px)`, gap }}>
              {deck.map((c, i) => {
                const by = matchedBy(c.pair)
                const peekBy = peeks.get(i) ?? null
                const up = !!by || flipped.includes(i) || !!peekBy
                const wrong = wrongPair.includes(i)
                const edge = by ? userColor(by) : peekBy ? userColor(peekBy) : wrong ? '#e0524f' : c.side === 'a' ? accent : '#c9a227'
                return (
                  <button
                    key={`${attempt}:${i}`}
                    type="button"
                    data-card={i}
                    data-up={up}
                    data-matched={!!by}
                    data-hop={hops.has(i) || undefined}
                    aria-label={up ? `${c.text}${by ? `, matched by ${by}` : peekBy ? `, ${peekBy} is looking` : ''}` : `Card ${i + 1}, face down`}
                    disabled={!!by}
                    onClick={() => click(i)}
                    className="pm-card relative"
                    style={{ width: cw, height: ch, rotate: `${((i * 53) % 5) - 2}deg` }}
                  >
                    <span className="pm-inner">
                      <span className="pm-face pm-back" style={cssVars({ '--b1': back.b1, '--b2': back.b2 })}><Flake color={back.f} /></span>
                      <span className="pm-face pm-front" style={cssVars({ '--edge': edge })}>
                        <span className="font-display leading-tight font-bold break-words" style={{ fontSize: Math.max(11, Math.min(20, cw / Math.max(4, Math.sqrt(c.text.length) * 2.6))) }}>{c.text}</span>
                        <span aria-hidden className="mt-1 text-xs opacity-60">{c.side === 'a' ? '✦' : '❄'}</span>
                        {(by || peekBy) && (
                          <span className="absolute top-1 right-1 rounded-full px-1.5 text-[9px] font-black text-black/80" style={{ background: userColor((by ?? peekBy)!) }}>{(by ?? peekBy)![0]?.toUpperCase()}</span>
                        )}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </ActionFrame>
      <Popup text={popup.text} color={popup.color} k={popup.k} />
    </PaperStage>
  )
}
