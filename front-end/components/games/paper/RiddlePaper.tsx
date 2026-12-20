'use client'
/**
 * Riddle, paper edition: the snowman's riddle arrives as a folded letter with a wax seal, a papercut
 * snowman peeks from the corner and comments, and frozen guesses pile up as torn paper slips.
 * Same shared keys as the 3D RiddleGame (draft/draftBy, hint, wrong) and the same `submit({ answer })`.
 */
import { useEffect, useRef, useState } from 'react'
import type { EngineProps } from '@/components/games/types'
import { sfx } from '@/lib/audio/sfx'
import { BigButton, PlayerDot, PresenceRow, ResultBanner } from '../ui/PuzzleKit'
import { useSharedText, useTypingDock, useVerdict } from '../ui/puzzleUtils'
import { good, nudge, oops } from '../ui/juice'
import { cssVars, WaxSeal } from '../ui/Materials'
import { PaperStage } from './PaperKit'
import { useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'

const IDLE_LINES: DictKey[] = ['game.riddle.idle1', 'game.riddle.idle3', 'game.riddle.idle4']
const FAIL_LINES: DictKey[] = ['game.riddle.fail1', 'game.riddle.fail3', 'game.riddle.fail4']
const WIN_LINES: DictKey[] = ['game.riddle.winS1', 'game.riddle.winS2', 'game.riddle.win3']

const CSS = `
  .rp-letter { transform-origin: 50% 0; animation: rp-unfold 0.7s cubic-bezier(0.3, 1.2, 0.5, 1) both; }
  .rp-letter::before { content: ""; position: absolute; inset: 0; pointer-events: none; border-radius: inherit;
    background: linear-gradient(180deg, transparent 49.6%, rgba(120, 80, 30, 0.16) 50%, transparent 50.6%), linear-gradient(90deg, transparent 49.7%, rgba(120, 80, 30, 0.1) 50%, transparent 50.4%); }
  .rp-man { animation: rp-bob 3.2s ease-in-out infinite; transform-origin: 50% 100%; }
  .rp-man[data-mood="win"] { animation: rp-hop 0.5s ease-in-out 4, rp-bob 3.2s ease-in-out 2s infinite; }
  .rp-man[data-mood="fail"] { animation: rp-no 0.5s ease-in-out 2; }
  .rp-blink { animation: rp-blink 4.5s infinite; transform-box: fill-box; transform-origin: center; }
  .rp-slip { rotate: var(--r); animation: pp-pop 0.32s cubic-bezier(0.3, 1.5, 0.5, 1) both; }
  @keyframes rp-unfold { 0% { transform: perspective(700px) rotateX(-80deg); opacity: 0 } 100% { transform: none; opacity: 1 } }
  @keyframes rp-bob { 0%, 100% { rotate: -2deg } 50% { rotate: 2deg } }
  @keyframes rp-hop { 0%, 100% { translate: 0 0 } 50% { translate: 0 -14px } }
  @keyframes rp-no { 0%, 100% { rotate: 0deg } 25% { rotate: -7deg } 75% { rotate: 7deg } }
  @keyframes rp-blink { 0%, 95%, 100% { scale: 1 1 } 97% { scale: 1 0.1 } }
`

function PaperSnowman({ accent, mood, typing }: { accent: string; mood: 'idle' | 'fail' | 'win'; typing: boolean }) {
  return (
    <svg viewBox="0 0 90 120" className="rp-man h-full w-auto drop-shadow-[0_3px_2px_rgba(60,30,10,0.3)]" data-mood={mood} aria-hidden>
      <circle cx="45" cy="92" r="26" fill="#fffdf7" stroke="#d9c7a3" strokeWidth="1.5" />
      <circle cx="45" cy="56" r="19" fill="#fffdf7" stroke="#d9c7a3" strokeWidth="1.5" />
      {[80, 90, 100].map((y) => <circle key={y} cx="45" cy={y} r="2.2" fill="#3a2415" />)}
      <path d={mood === 'win' ? 'M28 56 L8 34' : 'M28 58 L8 66'} stroke="#6b4423" strokeWidth="3" strokeLinecap="round" />
      <path d={mood === 'win' ? 'M62 56 L82 34' : 'M62 58 L82 66'} stroke="#6b4423" strokeWidth="3" strokeLinecap="round" />
      <g style={{ transform: `rotate(${typing ? 10 : 0}deg)`, transformOrigin: '45px 36px', transition: 'transform 0.4s' }}>
        <circle cx="45" cy="26" r="15" fill="#fffdf7" stroke="#d9c7a3" strokeWidth="1.5" />
        <g className="rp-blink"><circle cx="39" cy="23" r="2.2" fill="#1b1b1b" /><circle cx="51" cy="23" r="2.2" fill="#1b1b1b" /></g>
        <path d="M45 27 L60 30 L45 31 Z" fill="#ff8a2a" />
        {mood === 'fail' ? <path d="M39 35 Q45 32 51 35" stroke="#3a2415" strokeWidth="1.6" fill="none" /> : <path d="M38 33 Q45 38 52 33" stroke="#3a2415" strokeWidth="1.6" fill="none" />}
        <rect x="31" y="4" width="28" height="8" rx="1.5" fill="#1e1e28" />
        <rect x="35" y="-8" width="20" height="14" rx="1.5" fill="#1e1e28" />
        <rect x="35" y="2" width="20" height="3" fill={accent} />
      </g>
      <path d="M30 42 Q45 48 60 42 L60 46 Q45 52 30 46 Z" fill={accent} />
      <path d="M53 45 L58 60 L52 60 Z" fill={accent} />
    </svg>
  )
}

export function RiddlePaper(props: EngineProps<'riddle'>) {
  const t = useT()
  const { activity, me, present, shared, patchShared, submit, busy, lastResult, theme, accent } = props
  const d = activity.data
  const { win, fail, solved } = useVerdict(lastResult, busy)
  const draft = useSharedText(shared, patchShared, 'draft', me)
  const hintShown = shared.hint === true
  const wrong = Array.isArray(shared.wrong) ? (shared.wrong as string[]) : []
  const lastTry = useRef('')

  const panelRef = useRef<HTMLDivElement>(null)
  const letterRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const { bind } = useTypingDock()
  const [line, setLine] = useState<DictKey>(IDLE_LINES[0])
  const mood: 'idle' | 'fail' | 'win' = solved ? 'win' : fail && lastResult && !lastResult.ok ? 'fail' : 'idle'
  useEffect(() => {
    if (fail) {
      nudge(panelRef.current, 0.8)
      setLine(FAIL_LINES[fail % FAIL_LINES.length])
      if (lastTry.current) {
        const g = lastTry.current
        patchShared({ wrong: [...wrong.filter((w) => w !== g), g].slice(-6) })
        lastTry.current = ''
      }
    }
  }, [fail]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!win) return
    setLine(WIN_LINES[win % WIN_LINES.length])
    good(letterRef.current, { sound: null, count: 16, spread: 120, size: 18, glyphs: ['✦', '❄', '★', '✧'], bounce: 0.3 })
  }, [win])
  useEffect(() => {
    if (solved) return
    const id = setInterval(() => setLine(IDLE_LINES[Math.floor(Math.random() * IDLE_LINES.length)]), 9000)
    return () => clearInterval(id)
  }, [solved])

  const go = () => {
    const a = draft.value.trim()
    if (busy || solved) return
    if (!a) return oops(panelRef.current, { amount: 0.6 })
    if (wrong.some((w) => w.toLowerCase() === a.toLowerCase())) {
      oops(panelRef.current)
      setLine('game.riddle.triedS')
      return
    }
    lastTry.current = a
    sfx.play('whoosh')
    if (window.matchMedia?.('(pointer: coarse)').matches) inputRef.current?.blur()
    submit({ answer: a })
  }

  return (
    <PaperStage theme={theme} accent={accent} win={win} fail={fail}>
      <style href="frostbound-paper-riddle" precedence="medium">{CSS}</style>
      <div className="pp-scroll absolute inset-0 flex flex-col items-center gap-2 overflow-y-auto px-3 pt-12 pb-[13%] sm:px-5 phone-l:grid phone-l:grid-cols-[minmax(0,48%)_1fr] phone-l:items-start phone-l:gap-2 phone-l:px-2 phone-l:pt-9 phone-l:pb-2" style={cssVars({ '--glow': accent })}>
        {/* the folded letter + the snowman who wrote it */}
        <div className="relative flex w-full max-w-2xl flex-1 items-center justify-center phone-l:h-full">
          <div className="pointer-events-none absolute -left-1 bottom-0 h-28 sm:h-36 phone-l:hidden">
            <PaperSnowman accent={accent} mood={mood} typing={!!draft.value} />
          </div>
          <div ref={letterRef} className="relative w-full max-w-xl pl-0 sm:pl-24 phone-l:pl-0">
            <p key={line} className="pp-card pp-pop absolute -top-9 left-2 z-10 max-w-[70%] px-2.5 py-1 font-display text-sm italic sm:left-24 phone-l:hidden" aria-live="polite">
              {t(line)}
            </p>
            <div className="pp-card rp-letter px-5 pt-5 pb-6 phone-l:px-3 phone-l:pt-3 phone-l:pb-3" style={{ rotate: '-0.6deg' }}>
              <WaxSeal label={solved ? 'SOLVED' : 'RIDDLE'} size={58} stamp={solved} className="absolute -top-5 -right-3 phone-l:hidden" />
              <p className="font-display text-xs tracking-[0.25em] uppercase opacity-60">A riddle for you</p>
              <p className="mt-1.5 font-display text-xl leading-snug sm:text-2xl phone-l:text-base">{d.riddle}</p>
              {hintShown && <p className="fb-ink pp-pop mt-2 px-2 py-1 text-sm font-semibold phone-l:text-xs">💡 {d.hint}</p>}
              {solved && draft.value && <p className="pp-pop mt-2 text-right font-display text-lg italic" style={{ color: theme === 'dark' ? accent : '#8a3a12' }}>“{draft.value}” ✨</p>}
            </div>
          </div>
        </div>

        {/* answer desk */}
        <div className="flex w-full max-w-2xl flex-col items-center gap-2 phone-l:gap-1">
          <div className="flex w-full items-center justify-between gap-2">
            <PresenceRow present={present} me={me} label={t('game.riddle.pondering')} />
          </div>
          <ResultBanner result={lastResult} theme={theme} accent={accent} busy={busy} className="max-w-xl" />
          <div ref={panelRef} className="pp-card w-full px-4 py-3 phone-l:px-2 phone-l:py-1.5">
            {wrong.length > 0 && !solved && (
              <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs phone-l:mb-1">
                <span className="font-display text-sm opacity-75 phone-l:hidden">{t('game.riddle.frozenS')}</span>
                {wrong.map((w, i) => (
                  <span key={w} className="rp-slip pp-tile px-2 py-0.5 text-xs font-semibold line-through decoration-2 opacity-80" style={{ ['--r' as string]: `${((i * 53) % 9) - 4}deg` }}>
                    🧊 {w}
                  </span>
                ))}
              </div>
            )}
            <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); go() }}>
              <input
                ref={inputRef}
                aria-label={t('game.riddle.aria')}
                value={draft.value}
                disabled={solved}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="send"
                {...bind}
                onChange={(e) => {
                  const v = e.target.value.slice(0, 60)
                  if (v.length > draft.value.length) sfx.play('type', { volume: 0.5 })
                  draft.set(v)
                }}
                placeholder={t('game.riddle.placeholderS')}
                className="pp-dash min-w-0 flex-1 bg-white/40 px-4 py-2.5 font-display text-lg placeholder:opacity-60 focus:outline-2 focus:outline-offset-2 disabled:opacity-70 phone-l:min-h-10 phone-l:px-3 phone-l:py-1.5 phone-l:text-base"
                style={{ outlineColor: accent }}
              />
              {!hintShown && (
                <BigButton type="button" accent={accent} variant="ghost" onClick={(e) => { good(e.currentTarget, { sound: 'magic', glyphs: ['💡', '✦', '✧'], count: 8 }); patchShared({ hint: true }) }}>
                  {t('game.riddle.hint')}
                </BigButton>
              )}
              <BigButton type="submit" accent={accent} busy={busy} disabled={solved} className={!draft.value.trim() ? 'opacity-70' : ''}>
                {solved ? t('game.riddle.done') : t('game.riddle.submit')}
              </BigButton>
            </form>
            {draft.by && (
              <p className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold opacity-75">
                <PlayerDot name={draft.by} size="sm" /> {draft.by} is writing…
              </p>
            )}
          </div>
        </div>
      </div>
    </PaperStage>
  )
}
