'use client'
/**
 * Sort, paper edition: the presents hang as paper gift tags on a washing line, held by little clothespins.
 * Tap a tag to unpeg it (it lifts and swings in your colour), tap another to swap them; ◀ ▶ nudge one place.
 * Same shared keys as the 3D SortGame (order/orderBy, held {item, by}) and the same `submit({ answer: order })`.
 */
import { useEffect, useRef } from 'react'
import type { EngineProps } from '@/components/games/types'
import { sfx } from '@/lib/audio/sfx'
import { BigButton, PlayerDot, PresenceRow, ResultBanner } from '../ui/PuzzleKit'
import { hashString, initials, playerColor, useVerdict } from '../ui/puzzleUtils'
import { bounce, celebrate, good, oops } from '../ui/juice'
import { cssVars } from '../ui/Materials'
import { PaperStage } from './PaperKit'
import { useT } from '@/lib/i18n/client'

const WRAPS = ['#c0392b', '#1f7a5a', '#2e5fa8', '#8e44ad', '#d4a017', '#c2185b', '#00838f']
type Held = { item: string; by: string } | null

const CSS = `
.ps-line { position: absolute; left: 0; right: 0; top: 14px; height: 2px; background: repeating-linear-gradient(90deg, #8a5a36 0 6px, #a87a4e 6px 12px); box-shadow: 0 2px 2px rgba(0,0,0,.25); border-radius: 2px; }
[data-theme="dark"] .ps-line { background: repeating-linear-gradient(90deg, #8d86c9 0 6px, #6c66a8 6px 12px); }
.ps-tag { transform-origin: 50% 0; animation: ps-swing 4.2s ease-in-out infinite; }
.ps-tag[data-held="true"] { animation: ps-lift 0.9s ease-in-out infinite; }
.ps-peg { width: 10px; height: 22px; border-radius: 3px 3px 4px 4px; background: linear-gradient(90deg, #d9b98a, #f3dfbb 45%, #c8a271); box-shadow: 0 1px 0 rgba(0,0,0,.35), inset 0 -6px 0 rgba(0,0,0,.08); position: relative; }
.ps-peg::after { content: ""; position: absolute; left: 4px; top: 5px; width: 2px; height: 9px; background: #8a6a3a; border-radius: 1px; }
.ps-dance { animation: ps-dance 0.5s ease-in-out 4; }
@keyframes ps-swing { 0%, 100% { rotate: -2.5deg } 50% { rotate: 2.5deg } }
@keyframes ps-lift { 0%, 100% { translate: 0 -10px; rotate: -5deg } 50% { translate: 0 -14px; rotate: 5deg } }
@keyframes ps-dance { 0%, 100% { translate: 0 0 } 50% { translate: 0 -12px } }
`

export function SortPaper(props: EngineProps<'sort'>) {
  const t = useT()
  const { activity, me, present, shared, patchShared, submit, busy, lastResult, theme, accent } = props
  const d = activity.data
  const { win, fail, solved } = useVerdict(lastResult, busy)
  const n = d.items.length

  const so = shared.order
  const order: string[] =
    Array.isArray(so) && so.length === n && d.items.every((it) => (so as unknown[]).includes(it)) ? (so as string[]) : d.items
  const held = (shared.held ?? null) as Held
  const validHeld = held && order.includes(held.item) ? held : null

  const setOrder = (o: string[]) => patchShared({ order: o, orderBy: me })
  const tagRefs = useRef(new Map<string, HTMLElement>())
  const swap = (a: number, b: number, at?: Element | null) => {
    if (a === b || a < 0 || b < 0 || a >= n || b >= n) return
    const o = order.slice()
    ;[o[a], o[b]] = [o[b], o[a]]
    sfx.play('whoosh')
    good(at, { sound: 'pop', volume: 0.5, count: 9, glyphs: ['✦', '❄', '🎀'] })
    ;[o[a], o[b]].forEach((nm) => bounce(tagRefs.current.get(nm), 0.8))
    patchShared({ order: o, orderBy: me, held: null })
  }
  const clickItem = (name: string, at?: Element | null) => {
    if (solved) return
    if (!validHeld) {
      sfx.play('pop')
      bounce(tagRefs.current.get(name))
      patchShared({ held: { item: name, by: me } })
    } else if (validHeld.item === name) {
      sfx.play('click')
      patchShared({ held: null })
    } else swap(order.indexOf(validHeld.item), order.indexOf(name), at)
  }
  const move = (i: number, dir: -1 | 1, el?: Element | null) => {
    const j = i + dir
    if (j < 0 || j >= n) return
    const o = order.slice()
    ;[o[i], o[j]] = [o[j], o[i]]
    sfx.play('tick')
    good(el, { sound: null, count: 5, spread: 28, size: 11 })
    setOrder(o)
  }
  const doSubmit = () => {
    if (busy || solved) return
    sfx.play('whoosh')
    submit({ answer: order })
  }
  const orderBy = typeof shared.orderBy === 'string' ? (shared.orderBy as string) : ''
  const lineRef = useRef<HTMLOListElement>(null)
  useEffect(() => { if (fail) oops(lineRef.current, { sound: null, amount: 1.4 }) }, [fail])
  useEffect(() => { if (win) return celebrate(lineRef.current, undefined, { sound: null }) }, [win])

  return (
    <PaperStage theme={theme} accent={accent} win={win} fail={fail}>
      <style href="frostbound-paper-sort" precedence="medium">{CSS}</style>
      <div className="pp-scroll absolute inset-0 flex flex-col gap-2 overflow-y-auto px-3 pt-12 pb-[12%] sm:px-5 phone-l:grid phone-l:grid-cols-[minmax(0,36%)_1fr] phone-l:gap-2 phone-l:px-2 phone-l:pt-9 phone-l:pb-2" style={cssVars({ '--glow': accent })}>
        <div className="flex flex-wrap items-start justify-center gap-2 phone-l:flex-col phone-l:flex-nowrap phone-l:justify-start">
          <div className="pp-card fb-tag max-w-lg px-3.5 py-2.5 phone-l:w-full phone-l:px-2.5 phone-l:py-1.5">
            <p className="font-display text-xl leading-snug phone-l:text-base phone-l:leading-tight">{d.prompt}</p>
            <p className="mt-1 text-xs opacity-75 phone-l:text-[11px]">{t('game.sort.hintS')}</p>
          </div>
          <div className="pp-card px-3 py-2 phone-l:w-full phone-l:px-2 phone-l:py-1.5">
            <PresenceRow present={present} me={me} label={t('game.sort.sorting')} />
          </div>
        </div>

        {/* the washing line */}
        <div className="flex flex-1 flex-col items-center justify-center gap-2 phone-l:col-start-2 phone-l:row-span-2 phone-l:row-start-1 phone-l:min-h-0 phone-l:justify-start">
          <div className="flex w-full max-w-4xl items-center justify-between px-1 text-xs font-black tracking-wider uppercase opacity-70">
            <span>{t('game.sort.first')}</span><span>{t('game.sort.last')}</span>
          </div>
          <ol ref={lineRef} data-theme={theme} className="relative flex w-full max-w-4xl flex-wrap justify-center gap-x-2 gap-y-5 pb-2 phone-l:gap-x-1.5 phone-l:gap-y-3">
            {order.map((name, i) => {
              const h = hashString(name)
              const wrap = WRAPS[h % WRAPS.length]
              const isHeld = validHeld?.item === name
              return (
                <li
                  key={name}
                  ref={(el) => { if (el) tagRefs.current.set(name, el); else tagRefs.current.delete(name) }}
                  className="relative flex w-[clamp(84px,17%,128px)] flex-col items-center pt-1 phone-l:w-[clamp(74px,22%,110px)]"
                >
                  <span aria-hidden className="ps-line" />
                  <span aria-hidden className="ps-peg z-10" />
                  <div
                    className={`ps-tag -mt-2 flex w-full flex-col items-center ${win ? 'ps-dance' : ''}`}
                    data-held={isHeld}
                    style={{ animationDelay: win ? `${i * 70}ms` : `${-((h % 40) / 10)}s` }}
                  >
                    <button
                      type="button"
                      disabled={solved}
                      onClick={(e) => clickItem(name, e.currentTarget)}
                      aria-pressed={isHeld}
                      aria-label={validHeld && !isHeld ? t('game.sort.swap', { a: validHeld.item, b: name }) : t('game.sort.pickUpN', { i: i + 1, name })}
                      className="pp-tile w-full flex-col gap-1 px-1.5 pt-2.5 pb-2 text-center text-sm leading-tight phone-l:text-xs"
                      data-on={isHeld || undefined}
                      style={isHeld && validHeld ? { boxShadow: `0 0 0 2.5px ${playerColor(validHeld.by)}, 0 0 16px ${playerColor(validHeld.by)}` } : undefined}
                    >
                      {/* a little cut-paper present */}
                      <svg aria-hidden width="34" height="30" viewBox="0 0 34 30" className="drop-shadow-[0_2px_1px_rgba(0,0,0,0.25)] phone-l:h-6">
                        <rect x="3" y="9" width="28" height="20" rx="2" fill={wrap} />
                        <rect x="1" y="6" width="32" height="6" rx="1.5" fill={wrap} style={{ filter: 'brightness(1.15)' }} />
                        <rect x="15" y="6" width="4" height="23" fill={h % 3 === 0 ? '#fff' : accent} />
                        <path d="M17 6 C 10 -1 6 4 17 6 C 28 4 24 -1 17 6" fill="none" stroke={h % 3 === 0 ? '#fff' : accent} strokeWidth="2.2" />
                      </svg>
                      <span className="line-clamp-2 font-bold break-words">{name}</span>
                      <span className="font-display text-[13px] font-normal opacity-60">{i + 1}</span>
                    </button>
                    {isHeld && validHeld && (
                      <span className="pp-pop absolute -top-5 right-0 rounded-full px-1.5 text-[10px] font-black text-black/80" style={{ background: playerColor(validHeld.by) }}>✋ {initials(validHeld.by)}</span>
                    )}
                    <div className="mt-1 flex gap-1">
                      <button aria-label={t('game.sort.earlier', { name })} disabled={i === 0 || solved} onClick={(e) => move(i, -1, e.currentTarget.closest('li'))} className="chip flex size-8 items-center justify-center text-xs disabled:opacity-30 [@media(pointer:coarse)]:size-10">◀</button>
                      <button aria-label={t('game.sort.later', { name })} disabled={i === n - 1 || solved} onClick={(e) => move(i, 1, e.currentTarget.closest('li'))} className="chip flex size-8 items-center justify-center text-xs disabled:opacity-30 [@media(pointer:coarse)]:size-10">▶</button>
                    </div>
                  </div>
                </li>
              )
            })}
          </ol>
        </div>

        <div className="flex flex-col items-center gap-2 phone-l:col-start-1 phone-l:row-start-2 phone-l:gap-1">
          <ResultBanner result={lastResult} theme={theme} accent={accent} busy={busy} className="max-w-xl" />
          <div className="pp-card flex w-full max-w-3xl items-center justify-between gap-2 px-3 py-2.5 phone-l:flex-col phone-l:items-stretch phone-l:px-2 phone-l:py-1.5">
            <span className="flex items-center gap-1.5 text-xs font-semibold opacity-75 phone-l:text-[11px]">
              {orderBy && (<><PlayerDot name={orderBy} me={me} size="sm" /> {t('game.sort.movedBy', { who: orderBy === me ? t('game.you') : orderBy })}</>)}
            </span>
            <BigButton accent={accent} busy={busy} disabled={solved} onClick={doSubmit}>
              {solved ? t('game.sort.done') : t('game.sort.sealS')}
            </BigButton>
          </div>
        </div>
      </div>
    </PaperStage>
  )
}
