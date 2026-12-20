'use client'
/**
 * Quiz, paper edition: each question is an index card clipped to the board; the four answers are
 * paper gift tags. Friends' picks land as coloured thumbprints, and the group's favourite gets an
 * ink stamp. Same shared keys as the 3D QuizGame (q, pick:<q>:<user>) and the same
 * `submit({ answer: number[] })`.
 */
import { useEffect, useMemo, useRef } from 'react'
import type { EngineProps } from '@/components/games/types'
import { sfx } from '@/lib/audio/sfx'
import { BigButton, Kbd, PlayerDot, PresenceRow, ResultBanner } from '../ui/PuzzleKit'
import { cssVars } from '../ui/Materials'
import { initials, majority, playerColor, useVerdict } from '../ui/puzzleUtils'
import { bounce, celebrate, good, oops } from '../ui/juice'
import { PaperStage } from './PaperKit'
import { rich, useT } from '@/lib/i18n/client'

const BAUBLE = ['#e2364b', '#2bb3a6', '#8b5cf6', '#f59e0b']
const LETTERS = ['A', 'B', 'C', 'D']

const CSS = `
  .qp-card { animation: qp-in 0.45s cubic-bezier(0.3, 1.25, 0.5, 1) both; }
  .qp-clip { position: absolute; top: -12px; left: 50%; translate: -50% 0; width: 54px; height: 20px; border-radius: 4px 4px 8px 8px;
    background: linear-gradient(180deg, #d9dde4, #8d939e); box-shadow: inset 0 1px 0 #fff, 0 2px 2px rgba(0, 0, 0, 0.35); }
  .qp-tag { padding-left: 22px !important; border-top-left-radius: 18px 50%; border-bottom-left-radius: 18px 50%; }
  .qp-hole { position: absolute; left: 7px; top: 50%; width: 7px; height: 7px; translate: 0 -50%; border-radius: 50%; background: rgba(60, 30, 10, 0.45); box-shadow: inset 0 1px 1px rgba(0, 0, 0, 0.5); }
  .qp-stamp { position: absolute; right: 8px; top: 50%; width: 38px; height: 38px; translate: 0 -50%; border-radius: 50%; display: grid; place-items: center;
    border: 2.5px solid var(--c); color: var(--c); font: 900 15px/1 var(--font-display); opacity: 0.85; animation: fb-stamp 0.5s cubic-bezier(0.2, 1.3, 0.35, 1) both; }
  .qp-print { width: 18px; height: 18px; border-radius: 48% 52% 45% 55% / 55% 45% 55% 45%; display: inline-grid; place-items: center; font-size: 8px; font-weight: 900; color: rgba(0, 0, 0, 0.7);
    background: repeating-radial-gradient(circle at 50% 60%, var(--c) 0 1.5px, color-mix(in srgb, var(--c) 55%, white) 1.5px 3px); animation: pp-pop 0.3s both; }
  @keyframes qp-in { 0% { transform: translateY(-14px) rotate(-3deg); opacity: 0 } 100% { transform: none; opacity: 1 } }
`

export function QuizPaper(props: EngineProps<'quiz'>) {
  const t = useT()
  const { activity, me, present, shared, patchShared, submit, busy, lastResult, theme, accent } = props
  const d = activity.data
  const { win, fail, solved } = useVerdict(lastResult, busy)
  const nQ = d.questions.length
  const q = Math.min(nQ - 1, Math.max(0, typeof shared.q === 'number' ? (shared.q as number) : 0))
  const question = d.questions[q]

  // picks[qi] = Map(user -> option)  (same parsing as the 3D quiz)
  const picks = useMemo(() => {
    const out: Map<string, number>[] = d.questions.map(() => new Map())
    for (const [k, v] of Object.entries(shared)) {
      if (!k.startsWith('pick:') || typeof v !== 'number') continue
      const [, qs, ...rest] = k.split(':')
      const qi = Number(qs)
      const user = rest.join(':')
      if (out[qi] && v >= 0) out[qi].set(user, v)
    }
    return out
  }, [shared, d.questions])

  const chosen = picks.map((m) => majority([...m.values()], m.get(me)))
  const allAnswered = chosen.every((c) => c !== undefined)
  const color = (i: number) => (i === 1 ? accent : BAUBLE[i])

  const goto = (i: number) => {
    const n = (i + nQ) % nQ
    if (n === q) return
    sfx.play('whoosh')
    patchShared({ q: n })
  }
  const navRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const pick = (opt: number, at?: Element | null) => {
    if (solved) return
    sfx.note(opt + 2, 'ornaments')
    if (at) bounce(at, 0.5)
    good(navRef.current?.querySelector(`[data-q="${q}"]`), { sound: null, count: 7, spread: 30, colors: [color(opt), '#ffffff', '#ffd68a'] })
    patchShared({ [`pick:${q}:${me}`]: opt })
  }
  const wasAll = useRef(allAnswered)
  useEffect(() => {
    if (allAnswered && !wasAll.current && !solved) good(navRef.current?.querySelector('[data-lock]'), { sound: 'chime', volume: 0.5, count: 10, bounce: 0.6 })
    wasAll.current = allAnswered
  }, [allAnswered, solved])
  useEffect(() => { if (win) return celebrate(cardRef.current, undefined, { sound: null }) }, [win])
  useEffect(() => { if (fail) oops(cardRef.current, { sound: null, amount: 1.2 }) }, [fail])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return
      const n = Number(e.key)
      if (n >= 1 && n <= 4) pick(n - 1)
      else if (e.key === 'ArrowRight') goto(q + 1)
      else if (e.key === 'ArrowLeft') goto(q - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const doSubmit = () => {
    if (busy || solved) return
    if (!allAnswered) {
      oops(navRef.current, { amount: 0.6 })
      const first = chosen.findIndex((c) => c === undefined)
      if (first >= 0) goto(first)
      return
    }
    sfx.play('whoosh')
    submit({ answer: chosen.map((c) => c ?? 0) })
  }

  const qPick = picks[q]
  const leadingOpt = chosen[q]
  const passNeeded = Math.ceil(d.passRatio * nQ)

  return (
    <PaperStage theme={theme} accent={accent} win={win} fail={fail}>
      <style href="frostbound-paper-quiz" precedence="medium">{CSS}</style>
      <div className="pp-scroll absolute inset-0 flex flex-col items-center gap-3 overflow-y-auto px-3 pt-12 pb-[13%] sm:px-5 phone-l:grid phone-l:grid-cols-[minmax(0,44%)_1fr] phone-l:items-start phone-l:gap-2 phone-l:px-2 phone-l:pt-9 phone-l:pb-2">
        {/* index card */}
        <div ref={cardRef} key={q} className="pp-card qp-card relative w-full max-w-2xl px-5 pt-5 pb-3 phone-l:px-3 phone-l:pt-4 phone-l:pb-2" style={{ rotate: `${(q % 2 ? 0.6 : -0.5)}deg` }}>
          <span aria-hidden className="qp-clip" />
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-black tracking-[0.2em] uppercase opacity-60">{t('game.quiz.qShort', { n: q + 1, total: nQ, need: passNeeded })}</span>
            <PresenceRow present={present} me={me} />
          </div>
          <p className="mt-1 font-display text-xl leading-snug sm:text-2xl phone-l:text-base phone-l:leading-tight">{question.q}</p>
          <p className="mt-1 text-xs opacity-65 max-sm:hidden phone-l:hidden">{rich(t('game.quiz.tapHint', { kbd: '{kbd}' }), { kbd: <><Kbd>1</Kbd>–<Kbd>4</Kbd></> })}</p>
        </div>

        <div className="flex w-full max-w-2xl flex-col gap-2 phone-l:gap-1.5">
          {/* answer tags */}
          <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2 phone-l:grid-cols-2 phone-l:gap-1.5">
            {question.options.map((o, i) => {
              const mine = qPick.get(me) === i
              const who = [...qPick.entries()].filter(([, v]) => v === i).map(([u]) => u)
              const lead = leadingOpt === i
              return (
                <button
                  key={`${q}-${i}`}
                  type="button"
                  disabled={solved}
                  onClick={(e) => pick(i, e.currentTarget)}
                  data-on={mine}
                  aria-pressed={mine}
                  className="pp-tile qp-tag pp-pop relative min-h-14 justify-start gap-2 py-2 pr-12 text-left text-base font-bold phone-l:min-h-11 phone-l:py-1 phone-l:text-xs"
                  style={cssVars({ '--glow': color(i) }, { rotate: `${((i * 41 + q * 13) % 5) - 2}deg`, animationDelay: `${i * 70}ms` })}
                >
                  <span className="qp-hole" aria-hidden />
                  <span aria-hidden className="fb-bauble flex size-7 shrink-0 items-center justify-center rounded-full text-xs text-white phone-l:size-6" style={cssVars({ '--c': color(i) })}>{LETTERS[i]}</span>
                  <span className="min-w-0 flex-1 leading-snug">{o}</span>
                  {who.length > 0 && (
                    <span className="absolute right-12 bottom-1 flex -space-x-1" aria-label={t('game.quiz.pickedBy', { who: who.join(', ') })}>
                      {who.slice(0, 6).map((u) => <span key={u} className="qp-print" style={cssVars({ '--c': playerColor(u) })}>{initials(u)}</span>)}
                    </span>
                  )}
                  {lead && <span key={`s${who.length}`} aria-hidden className="qp-stamp" style={cssVars({ '--c': theme === 'dark' ? '#5b3fa0' : '#9a2a1a' })}>✓</span>}
                </button>
              )
            })}
          </div>

          <ResultBanner result={lastResult} theme={theme} accent={accent} busy={busy} className="mx-auto max-w-xl" />
          {/* question tabs + lock in */}
          <div className="pp-card flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2 phone-l:flex-nowrap phone-l:px-2 phone-l:py-1">
            <div ref={navRef} className="flex items-center gap-1.5 overflow-x-auto phone-l:min-w-0">
              <button aria-label={t('game.quiz.prev')} onClick={() => goto(q - 1)} className="chip size-11 shrink-0 font-black">←</button>
              {d.questions.map((_, i) => {
                const c = chosen[i]
                return (
                  <button
                    key={i}
                    onClick={() => goto(i)}
                    aria-label={`Question ${i + 1}`}
                    aria-current={i === q || undefined}
                    data-q={i}
                    className={`flex size-11 shrink-0 items-center justify-center rounded-full text-sm font-black transition ${c !== undefined ? 'fb-bauble text-white [text-shadow:0_1px_1px_rgb(0_0_0/0.5)]' : 'pp-dash'} ${i === q ? 'scale-110' : 'opacity-85'}`}
                    style={cssVars(c !== undefined ? { '--c': color(c) } : {}, i === q ? { outline: `2px solid ${accent}`, outlineOffset: 2 } : undefined)}
                  >
                    {c !== undefined ? LETTERS[c] : i + 1}
                  </button>
                )
              })}
              <button aria-label={t('game.quiz.next')} onClick={() => goto(q + 1)} className="chip size-11 shrink-0 font-black">→</button>
            </div>
            <div className="flex items-center gap-2 phone-l:shrink-0">
              {[...qPick.keys()].slice(0, 6).map((u) => <PlayerDot key={u} name={u} me={me} size="sm" />)}
              <BigButton data-lock accent={accent} busy={busy} disabled={solved} className={allAnswered ? '' : 'opacity-75'} onClick={doSubmit}>
                {solved ? t('game.quiz.done') : allAnswered ? t('game.quiz.lockS') : `${chosen.filter((c) => c !== undefined).length}/${nQ}`}
              </BigButton>
            </div>
          </div>
        </div>
      </div>
    </PaperStage>
  )
}
