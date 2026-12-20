'use client'
/**
 * Mix, paper edition: a cut-paper cauldron bubbling over a paper fire, a shelf of ingredient cards above it.
 * Tap a card to drop it in (it tumbles into the pot and the brew changes colour); tap again to fish it out.
 * Same shared keys as the 3D MixGame (`in:<name>` = who added it, null = out) and the same
 * `submit({ answer: <added names, in recipe-card order> })`.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { EngineProps } from '@/components/games/types'
import { sfx } from '@/lib/audio/sfx'
import { BigButton, PlayerDot, PresenceRow, ResultBanner } from '../ui/PuzzleKit'
import { hashString, initials, playerColor, useVerdict } from '../ui/puzzleUtils'
import { bounce, celebrate, good, oops } from '../ui/juice'
import { cssVars } from '../ui/Materials'
import { PaperStage } from './PaperKit'
import { assetEmoji } from './assetEmoji'
import { useT } from '@/lib/i18n/client'

const CSS = `
.pm-bubble { position: absolute; bottom: 0; border-radius: 50%; background: radial-gradient(circle at 35% 30%, #fff 0 25%, rgba(255,255,255,.35) 60%, transparent 70%); animation: pm-rise 2.4s ease-in infinite; }
.pm-steam { position: absolute; border-radius: 50%; background: rgba(255,255,255,.55); filter: blur(6px); animation: pm-steam 4s ease-out infinite; }
.pm-flame { transform-origin: 50% 100%; animation: pm-flick 0.6s ease-in-out infinite alternate; }
.pm-spoon { transform-origin: 50% 90%; animation: pm-stir 3s ease-in-out infinite; }
.pm-spoon[data-fast] { animation: pm-stir 0.5s ease-in-out 3, pm-stir 3s ease-in-out 1.5s infinite; }
.pm-drop { animation: pm-drop 0.55s cubic-bezier(.5,0,.8,.4) both; }
.pm-surge { animation: pm-surge 0.7s ease-out 3; }
@keyframes pm-rise { 0% { translate: 0 0; opacity: 0; scale: .4 } 20% { opacity: 1 } 100% { translate: var(--dx, 0) -46px; opacity: 0; scale: 1.1 } }
@keyframes pm-steam { 0% { translate: 0 0; opacity: 0; scale: .5 } 30% { opacity: .7 } 100% { translate: var(--dx, 0) -90px; opacity: 0; scale: 1.8 } }
@keyframes pm-flick { from { scale: 1 1; rotate: -4deg } to { scale: .9 1.18; rotate: 4deg } }
@keyframes pm-stir { 0%, 100% { rotate: -16deg } 50% { rotate: 16deg } }
@keyframes pm-drop { 0% { translate: 0 -70px; rotate: -40deg; scale: 1.1; opacity: 1 } 100% { translate: 0 6px; rotate: 30deg; scale: .5; opacity: 0 } }
@keyframes pm-surge { 0%, 100% { scale: 1 } 50% { scale: 1.06 1.12 } }
`

function hsl2rgb(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h * 12) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return [f(0), f(8), f(4)]
}
const hex = (c: number[]) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('')

export function MixPaper(props: EngineProps<'mix'>) {
  const t = useT()
  const { activity, me, present, shared, patchShared, submit, busy, lastResult, theme, accent } = props
  const d = activity.data
  const { win, fail, solved } = useVerdict(lastResult, busy)

  const added = d.ingredients.filter((ig) => typeof shared[`in:${ig.name}`] === 'string' && shared[`in:${ig.name}`])
  const addedNames = added.map((a) => a.name)

  // same brew colour as the 3D cauldron: the average of each ingredient's hue
  const mixColor = useMemo(() => {
    if (!addedNames.length) return theme === 'light' ? '#8a5a36' : '#3a2a6a'
    const sum = [0, 0, 0]
    addedNames.forEach((nm) => hsl2rgb((hashString(nm) % 360) / 360, 0.75, 0.55).forEach((v, i) => (sum[i] += v)))
    return hex(sum.map((v) => v / addedNames.length))
  }, [addedNames.join('|'), theme]) // eslint-disable-line react-hooks/exhaustive-deps

  const [stir, setStir] = useState(0)
  const [drop, setDrop] = useState<{ emoji: string; k: number } | null>(null)
  const potRef = useRef<HTMLDivElement>(null)
  const trayRef = useRef<HTMLDivElement>(null)
  const toggle = (name: string, emoji: string, at?: Element | null) => {
    if (solved) return
    const on = addedNames.includes(name)
    sfx.play(on ? 'pop' : 'splat')
    if (on) good(at, { sound: null, count: 5, spread: 26, glyphs: ['💧', '•'], colors: ['#bfe9ff', '#ffffff'] })
    else {
      good(at, { sound: 'magic', volume: 0.35, count: 10, glyphs: ['🫧', '✦', '•', '❄'], colors: [mixColor, '#ffffff', accent, '#ffd68a'] })
      setDrop({ emoji, k: Date.now() })
      bounce(potRef.current, 0.5)
    }
    setStir((s) => s + 1)
    patchShared({ [`in:${name}`]: on ? null : me })
  }
  const doSubmit = () => {
    if (busy || solved) return
    if (!addedNames.length) return oops(trayRef.current)
    sfx.play('magic')
    submit({ answer: addedNames })
  }
  useEffect(() => { if (fail) oops(potRef.current, { sound: null, amount: 1.4 }) }, [fail])
  useEffect(() => { if (win) return celebrate(potRef.current, undefined, { sound: null, colors: [mixColor, '#ffffff', accent, '#ffd68a'] }) }, [win, mixColor, accent])

  const bubbles = useMemo(() => Array.from({ length: 9 }, (_, i) => ({ left: 14 + ((i * 37) % 72), size: 6 + ((i * 13) % 9), delay: -(i * 0.31), dx: `${((i * 7) % 11) - 5}px` })), [])

  return (
    <PaperStage theme={theme} accent={accent} win={win} fail={fail}>
      <style href="frostbound-paper-mix" precedence="medium">{CSS}</style>
      <div className="pp-scroll absolute inset-0 flex flex-col gap-2 overflow-y-auto px-3 pt-12 pb-[10%] sm:px-5 phone-l:grid phone-l:grid-cols-[minmax(0,42%)_1fr] phone-l:gap-2 phone-l:px-2 phone-l:pt-9 phone-l:pb-2" style={cssVars({ '--glow': accent })}>
        <div className="flex flex-wrap items-start justify-center gap-2 phone-l:flex-col phone-l:flex-nowrap phone-l:justify-start">
          <div className="pp-card fb-tag max-w-md px-3.5 py-2.5 phone-l:w-full phone-l:px-2.5 phone-l:py-1.5">
            <p className="font-display text-xl leading-snug phone-l:text-base phone-l:leading-tight">{d.prompt}</p>
            <p className="fb-ink mt-1.5 px-2 py-1 text-sm italic phone-l:mt-1 phone-l:text-xs">📜 {d.clue}</p>
          </div>
          <div className="pp-card px-3 py-2 phone-l:hidden">
            <PresenceRow present={present} me={me} label={t('game.mix.brewing')} />
          </div>
        </div>

        {/* shelf of ingredient cards */}
        <div className="flex flex-col items-center gap-3 phone-l:col-start-2 phone-l:row-span-2 phone-l:row-start-1 phone-l:min-h-0 phone-l:gap-1.5">
          <div className="relative w-full max-w-3xl">
            <div className="flex flex-wrap justify-center gap-2 pb-2.5 phone-l:gap-1.5">
              {d.ingredients.map((ig, i) => {
                const by = shared[`in:${ig.name}`]
                const inPot = typeof by === 'string' && !!by
                const emoji = assetEmoji(ig.asset)
                return (
                  <button
                    key={ig.name}
                    type="button"
                    disabled={solved}
                    aria-pressed={inPot}
                    aria-label={inPot ? `Fish ${ig.name} out` : `Drop ${ig.name} in`}
                    onClick={(e) => toggle(ig.name, emoji, e.currentTarget)}
                    className="pp-tile w-[88px] flex-col gap-0.5 px-1 py-1.5 text-center text-xs leading-tight phone-l:w-[74px] phone-l:text-[11px]"
                    data-on={inPot || undefined}
                    style={{ rotate: `${((i * 41) % 7) - 3}deg`, opacity: inPot ? 0.55 : 1 }}
                  >
                    <span className="text-3xl leading-none phone-l:text-2xl" style={{ filter: inPot ? 'grayscale(0.6)' : undefined }}>{emoji}</span>
                    <span className="line-clamp-2 font-bold break-words">{ig.name}</span>
                    {inPot && <span className="absolute -top-2 -right-2 rounded-full px-1 text-[9px] font-black text-black/80" style={{ background: playerColor(String(by)) }}>{initials(String(by))}</span>}
                  </button>
                )
              })}
            </div>
            {/* the wooden shelf plank */}
            <div aria-hidden className="absolute inset-x-[4%] bottom-0 h-2.5 rounded-sm bg-[linear-gradient(180deg,#a87a4e,#6e4626)] shadow-[0_3px_4px_rgba(0,0,0,0.3)]" />
          </div>

          {/* the cut-paper cauldron */}
          <div ref={potRef} className={`relative h-[170px] w-[210px] shrink-0 phone-l:h-[120px] phone-l:w-[150px] ${win ? 'pm-surge' : ''}`}>
            {drop && <span key={drop.k} aria-hidden className="pm-drop absolute top-4 left-1/2 z-10 -ml-4 text-3xl">{drop.emoji}</span>}
            <svg viewBox="0 0 210 170" className="absolute inset-0 size-full drop-shadow-[0_6px_6px_rgba(40,20,5,0.4)]">
              {/* fire */}
              {[70, 92, 112, 134].map((x, i) => (
                <path key={i} className="pm-flame" style={{ animationDelay: `${-i * 0.17}s` }} d={`M${x} 168 C ${x - 14} 150 ${x - 4} 140 ${x + 2} 128 C ${x + 8} 142 ${x + 18} 152 ${x + 4} 168 Z`} fill={i % 2 ? '#ffb03a' : '#ff6a1f'} />
              ))}
              <path d="M40 166 H170" stroke="#5a3a22" strokeWidth="6" strokeLinecap="round" />
              {/* pot body + rim */}
              <path d="M28 62 C 22 120 52 156 105 156 C 158 156 188 120 182 62 Z" fill="#2b2631" />
              <path d="M44 74 C 42 112 64 138 96 144" fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="6" strokeLinecap="round" />
              <ellipse cx="105" cy="62" rx="82" ry="16" fill="#3d3645" />
              <ellipse cx="105" cy="63" rx="70" ry="11" fill={mixColor} style={{ transition: 'fill 0.8s ease' }} />
              <ellipse cx="92" cy="60" rx="26" ry="4" fill="rgba(255,255,255,.3)" />
              {/* spoon */}
              <g key={stir} className="pm-spoon" data-fast={stir ? '' : undefined} style={{ transformBox: 'fill-box' }}>
                <rect x="128" y="0" width="7" height="68" rx="3" fill="#b07a4a" transform="rotate(18 131 64)" />
              </g>
            </svg>
            {/* bubbles + steam above the brew */}
            <div aria-hidden className="absolute inset-x-[22%] top-[22%] h-6">
              {bubbles.map((b, i) => (
                <span key={i} className="pm-bubble" style={{ left: `${b.left}%`, width: b.size, height: b.size, animationDelay: `${b.delay}s`, ['--dx' as string]: b.dx }} />
              ))}
              {[0, 1, 2].map((i) => <span key={`s${i}`} className="pm-steam" style={{ left: `${20 + i * 28}%`, width: 26, height: 26, animationDelay: `${-i * 1.3}s`, ['--dx' as string]: `${(i - 1) * 12}px` }} />)}
            </div>
          </div>
        </div>

        <div className="flex flex-col items-center gap-2 phone-l:col-start-1 phone-l:row-start-2 phone-l:gap-1">
          <ResultBanner result={lastResult} theme={theme} accent={accent} busy={busy} className="max-w-xl" />
          <div className="pp-card flex w-full max-w-3xl flex-wrap items-center justify-between gap-2 px-3 py-2.5 phone-l:px-2 phone-l:py-1.5">
            <div ref={trayRef} className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              <span className="mr-1 font-display text-[15px] phone-l:text-[13px]">{t('game.mix.inPot')} <span className="font-sans text-xs font-bold tabular-nums opacity-70">· {added.length}</span></span>
              {added.length === 0 && <span className="pp-dash px-3 py-0.5 text-sm italic opacity-70">{t('game.mix.nothing')}</span>}
              {added.map((a) => (
                <button
                  key={a.name}
                  type="button"
                  disabled={solved}
                  onClick={(e) => toggle(a.name, assetEmoji(a.asset), e.currentTarget)}
                  className="pp-tile pp-pop min-h-8 gap-1 py-0.5 pr-2 pl-0.5 text-sm font-bold phone-l:text-xs [@media(pointer:coarse)]:min-h-11"
                  title={t('game.mix.remove')}
                >
                  <PlayerDot name={String(shared[`in:${a.name}`])} size="sm" /> {a.name} ✕
                </button>
              ))}
            </div>
            <BigButton accent={accent} busy={busy} disabled={solved} className={added.length ? '' : 'opacity-75'} onClick={doSubmit}>
              {solved ? t('game.mix.done') : t('game.mix.submit')}
            </BigButton>
          </div>
        </div>
      </div>
    </PaperStage>
  )
}
