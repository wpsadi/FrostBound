'use client'
/**
 * Fib, paper edition: the suspects are papercut portraits pinned to a corkboard-ish parchment, each
 * with their statement on a torn slip. A shared magnifying glass hops to whoever the group suspects.
 * Same shared keys as the 3D FibGame (accuse {i,by,t}, vote:<user>) and the same `submit({ answer })`.
 */
import { useEffect, useMemo, useRef } from 'react'
import type { EngineProps } from '@/components/games/types'
import { sfx } from '@/lib/audio/sfx'
import { BigButton, Kbd, PlayerDot, PresenceRow, ResultBanner } from '../ui/PuzzleKit'
import { cssVars } from '../ui/Materials'
import { hashString, initials, playerColor, useVerdict } from '../ui/puzzleUtils'
import { celebrate, good, oops } from '../ui/juice'
import { PaperStage } from './PaperKit'
import { rich, useT } from '@/lib/i18n/client'

type Accuse = { i: number; by: string; t: number }
const COATS = ['#c0392b', '#2e86de', '#27ae60', '#8e44ad', '#e67e22', '#16a085', '#d35400']
const HATS = ['beanie', 'top', 'antlers', 'bobble', 'none'] as const

const CSS = `
  .fp-pin { position: absolute; top: -7px; left: 50%; translate: -50% 0; width: 13px; height: 13px; border-radius: 50%; z-index: 2;
    background: radial-gradient(circle at 35% 30%, #fff 0 15%, var(--c) 45%, color-mix(in srgb, var(--c) 50%, black)); box-shadow: 0 2px 2px rgba(0, 0, 0, 0.45); }
  .fp-card { transform-origin: 50% 0; animation: fp-sway 6s ease-in-out infinite; }
  .fp-card[data-on="true"] { animation: fp-sway 6s ease-in-out infinite, fp-lift 0.4s cubic-bezier(0.3, 1.5, 0.5, 1) both; }
  .fp-glass { position: absolute; top: -18px; right: -14px; font-size: 30px; z-index: 3; filter: drop-shadow(0 3px 2px rgba(0, 0, 0, 0.35)); animation: fp-hop 0.45s cubic-bezier(0.3, 1.6, 0.5, 1) both; }
  .fp-fib { position: absolute; inset: 28% 6% auto; text-align: center; padding: 2px 4px; border: 3px solid #b0222f; color: #b0222f; border-radius: 6px;
    font: 900 22px/1 var(--font-display); letter-spacing: 0.1em; rotate: -14deg; background: rgba(255, 245, 230, 0.6); animation: fb-stamp 0.62s cubic-bezier(0.2, 1.3, 0.35, 1) both; }
  @keyframes fp-sway { 0%, 100% { rotate: var(--r) } 50% { rotate: calc(var(--r) * -1) } }
  @keyframes fp-lift { from { translate: 0 0 } to { translate: 0 -6px } }
  @keyframes fp-hop { 0% { scale: 0.3; translate: -20px 10px; opacity: 0 } 100% { scale: 1; translate: 0 0; opacity: 1 } }
`

function Portrait({ name, dark }: { name: string; dark: boolean }) {
  const h = hashString(name)
  const coat = COATS[h % COATS.length]
  const hat = HATS[(h >> 3) % HATS.length]
  const skin = ['#f3d2b3', '#e0ac85', '#b9825c', '#8d5a3b'][(h >> 6) % 4]
  return (
    <svg viewBox="0 0 80 84" className="h-full w-full" aria-hidden>
      <rect x="0" y="0" width="80" height="84" rx="4" fill={dark ? '#2c3270' : '#e8dcc2'} />
      <circle cx="40" cy="36" r="30" fill={dark ? '#3a3f86' : '#f6ecd8'} />
      <path d="M12 84 Q14 58 40 56 Q66 58 68 84 Z" fill={coat} />
      <path d="M33 58 L40 70 L47 58" fill="#fffaf0" opacity="0.85" />
      <circle cx="40" cy="38" r="15" fill={skin} />
      <circle cx="34.5" cy="37" r="1.8" fill="#1b1b1b" />
      <circle cx="45.5" cy="37" r="1.8" fill="#1b1b1b" />
      <path d="M35 44 Q40 47 45 44" stroke="#5a2a1a" strokeWidth="1.5" fill="none" />
      <circle cx="31" cy="42" r="2.5" fill="#ff8a9a" opacity="0.5" />
      <circle cx="49" cy="42" r="2.5" fill="#ff8a9a" opacity="0.5" />
      {hat === 'beanie' && <path d="M25 34 Q26 18 40 18 Q54 18 55 34 Z" fill={coat} stroke="#fff" strokeWidth="2" strokeDasharray="3 2" />}
      {hat === 'bobble' && (<><path d="M25 34 Q26 18 40 18 Q54 18 55 34 Z" fill="#fffaf0" /><circle cx="40" cy="16" r="5" fill={coat} /></>)}
      {hat === 'top' && (<><rect x="26" y="25" width="28" height="4" rx="1" fill="#1e1e28" /><rect x="31" y="9" width="18" height="17" rx="1" fill="#1e1e28" /><rect x="31" y="21" width="18" height="3" fill={coat} /></>)}
      {hat === 'antlers' && <path d="M30 26 L24 12 M27 19 L20 17 M50 26 L56 12 M53 19 L60 17" stroke="#7a4a22" strokeWidth="3" strokeLinecap="round" />}
    </svg>
  )
}

export function FibPaper(props: EngineProps<'fib'>) {
  const t = useT()
  const { activity, me, present, shared, patchShared, submit, busy, lastResult, theme, accent } = props
  const d = activity.data
  const { win, fail, solved } = useVerdict(lastResult, busy)
  const n = d.suspects.length
  const accuse = (shared.accuse ?? null) as Accuse | null
  const accused = accuse && accuse.i >= 0 && accuse.i < n ? accuse.i : -1

  const voters = useMemo(() => {
    const out: string[][] = d.suspects.map(() => [])
    for (const [k, v] of Object.entries(shared)) if (k.startsWith('vote:') && typeof v === 'number' && out[v]) out[v].push(k.slice(5))
    return out
  }, [shared, d.suspects])

  const statusRef = useRef<HTMLDivElement>(null)
  const boardRef = useRef<HTMLDivElement>(null)
  const lastAccuse = useRef(accuse?.t ?? 0)
  useEffect(() => {
    if (!accuse || accuse.t === lastAccuse.current) return
    lastAccuse.current = accuse.t
    good(statusRef.current, { sound: null, count: 7, spread: 34, glyphs: ['🔍', '✦', '✧'], colors: [playerColor(accuse.by), '#ffd68a', '#ffffff'], bounce: 0.5 })
  }, [accuse])
  useEffect(() => {
    if (!win) return
    return celebrate(boardRef.current?.querySelector(`[data-s="${accused}"]`) ?? boardRef.current, undefined, { sound: null })
  }, [win]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (fail) oops(boardRef.current?.querySelector(`[data-s="${accused}"]`), { sound: null, amount: 1.4 }) }, [fail]) // eslint-disable-line react-hooks/exhaustive-deps

  const place = (i: number) => {
    if (solved || busy) return
    sfx.play(accused === i ? 'pop' : 'whoosh')
    patchShared({ accuse: { i, by: me, t: Date.now() }, [`vote:${me}`]: i })
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      const k = Number(e.key)
      if (k >= 1 && k <= n) place(k - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const doSubmit = () => {
    if (busy || solved) return
    if (accused < 0) return oops(statusRef.current)
    sfx.play('drum')
    submit({ answer: accused })
  }

  return (
    <PaperStage theme={theme} accent={accent} win={win} fail={fail}>
      <style href="frostbound-paper-fib" precedence="medium">{CSS}</style>
      <div className="pp-scroll absolute inset-0 flex flex-col items-center gap-3 overflow-y-auto px-3 pt-12 pb-[13%] sm:px-5 phone-l:grid phone-l:grid-cols-[1fr_minmax(0,36%)] phone-l:items-start phone-l:gap-2 phone-l:px-2 phone-l:pt-9 phone-l:pb-2">
        <div className="flex w-full max-w-4xl flex-col items-center gap-3 phone-l:gap-2">
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <p className="pp-card fb-tag px-3 py-1.5 font-display text-lg leading-tight phone-l:text-sm">{t('game.fib.one')}<span className="ml-1 font-sans text-xs opacity-70 max-sm:hidden phone-l:hidden">{rich(t('game.fib.tapPoint', { kbd: '{kbd}' }), { kbd: <><Kbd>1</Kbd>–<Kbd>{n}</Kbd></> })}</span></p>
            <PresenceRow present={present} me={me} />
          </div>
          {/* the pinned portraits */}
          <div ref={boardRef} className="flex w-full flex-wrap items-start justify-center gap-x-3 gap-y-5 pt-2 phone-l:gap-x-2 phone-l:gap-y-3">
            {d.suspects.map((s, i) => {
              const on = accused === i
              const lie = solved && on
              return (
                <button
                  key={i}
                  type="button"
                  data-s={i}
                  data-on={on}
                  disabled={solved}
                  aria-pressed={on}
                  aria-label={`${i + 1}. ${s.name}: “${s.statement}”`}
                  onClick={() => place(i)}
                  className="pp-card fp-card relative flex w-[min(44%,11rem)] flex-col items-center gap-1.5 p-2 pt-3 text-left sm:w-40 phone-l:w-[7.6rem] phone-l:p-1.5"
                  style={cssVars({ '--r': `${((i * 37) % 5) - 2 || 1}deg`, '--c': on ? accent : COATS[i % COATS.length] }, { animationDelay: `${-i * 0.9}s`, boxShadow: on ? `0 0 0 3px ${accent}, 0 0 24px -4px ${accent}, 0 14px 20px -12px rgba(0,0,0,.6)` : undefined })}
                >
                  <span aria-hidden className="fp-pin" />
                  {on && <span key={accuse?.t} aria-hidden className="fp-glass">🔍</span>}
                  <span className="relative block aspect-[80/84] w-full overflow-hidden rounded-[3px] shadow-[inset_0_0_0_3px_rgba(255,255,255,0.6)] phone-l:w-3/4">
                    <Portrait name={s.name} dark={theme === 'dark'} />
                    {lie && <span aria-hidden className="fp-fib">FIB!</span>}
                  </span>
                  <span className="font-display text-base leading-none phone-l:text-sm"><span className="mr-1 text-xs opacity-50">{i + 1}</span>{s.name}</span>
                  <span className="fb-ink w-full px-2 py-1 text-xs leading-snug italic phone-l:line-clamp-4 phone-l:px-1 phone-l:text-[11px]">“{s.statement}”</span>
                  {voters[i].length > 0 && (
                    <span className="flex -space-x-1">
                      {voters[i].slice(0, 6).map((u) => (
                        <span key={u} title={u} className="fb-bauble pp-pop inline-flex size-5 items-center justify-center rounded-full text-[8px] font-black text-black/75" data-me={u === me} style={cssVars({ '--c': playerColor(u) })}>{initials(u)}</span>
                      ))}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>

        <div className="flex w-full max-w-2xl flex-col items-center gap-2 phone-l:sticky phone-l:top-0 phone-l:gap-1">
          <ResultBanner result={lastResult} theme={theme} accent={accent} busy={busy} className="max-w-xl" />
          <div className="pp-card flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 phone-l:flex-col phone-l:items-stretch phone-l:gap-1.5 phone-l:px-2 phone-l:py-1.5">
            <div ref={statusRef} className="flex min-w-0 items-center gap-2 text-sm font-semibold phone-l:text-xs">
              {accused >= 0 && accuse ? (
                <>
                  <PlayerDot name={accuse.by} me={me} size="sm" />
                  <span className="min-w-0">{rich(t('game.fib.suspects', { who: '{who}', name: '{name}' }), { who: accuse.by === me ? t('game.you.cap') : accuse.by, name: <b className="font-display text-base">{d.suspects[accused].name}</b> })}</span>
                </>
              ) : (
                <span className="font-display text-base font-normal opacity-75 phone-l:text-sm">{t('game.fib.nobody')}</span>
              )}
            </div>
            <BigButton accent={accent} busy={busy} disabled={solved} className={accused < 0 ? 'shrink-0 opacity-75' : 'shrink-0'} onClick={doSubmit}>
              {solved ? t('game.fib.found') : t('game.fib.accuse')}
            </BigButton>
          </div>
        </div>
      </div>
    </PaperStage>
  )
}
