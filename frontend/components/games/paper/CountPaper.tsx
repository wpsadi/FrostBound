'use client'
/**
 * Count, paper edition: a cut-paper snowfield diorama seen from above at a slant, the items stuck on as
 * little paper stickers between paper firs and snow mounds. Tap an item to tick it (a ring in your colour).
 * Same scatter (same seeded RNG, same item indices) and the same shared keys as the 3D CountGame
 * (`mark:<i>` = who ticked it, `guess` / `guessBy`), and the same `submit({ answer: guess })`.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { EngineProps } from '@/components/games/types'
import type { AssetKey } from '@/lib/game/schema'
import { sfx } from '@/lib/audio/sfx'
import { BigButton, PresenceRow, ResultBanner } from '../ui/PuzzleKit'
import { initials, playerColor, seeded, useTypingDock, useVerdict } from '../ui/puzzleUtils'
import { bounce, celebrate, good, oops } from '../ui/juice'
import { cssVars } from '../ui/Materials'
import { PaperStage } from './PaperKit'
import { assetEmoji } from './assetEmoji'
import { useT } from '@/lib/i18n/client'

type Spot = { x: number; z: number; rot: number; s: number; asset: AssetKey; tilt: number }

const CSS = `
.pc-item { position: absolute; translate: -50% -100%; display: grid; place-items: center; border-radius: 50%; touch-action: manipulation; transition: scale .15s ease; filter: drop-shadow(0 3px 1px rgba(40,20,5,.35)); }
@media (hover: hover) { .pc-item:hover { scale: 1.18; } }
.pc-item:focus-visible { outline: 2.5px solid var(--focus-ink, #7a4a12); outline-offset: 2px; }
.pc-item > .pc-em { animation: pc-bob 3.4s ease-in-out infinite; display: inline-block; }
.pc-ring { position: absolute; left: 50%; bottom: -5px; width: 120%; height: 12px; translate: -50% 0; border-radius: 50%; border: 3px solid var(--c); box-shadow: 0 0 8px var(--c); }
.pc-mark { position: absolute; top: -12px; right: -14px; border-radius: 999px; padding: 0 4px; font-size: 9px; font-weight: 900; color: rgba(0,0,0,.8); background: var(--c); }
.pc-pop > .pc-em { animation: pc-pop .35s cubic-bezier(.3,1.6,.5,1) both; }
@keyframes pc-bob { 0%, 100% { translate: 0 0 } 50% { translate: 0 -2px } }
@keyframes pc-pop { 0% { scale: 1 } 50% { scale: 1.45 } 100% { scale: 1 } }
`

export function CountPaper(props: EngineProps<'count'>) {
  const t = useT()
  const { activity, me, present, shared, patchShared, submit, busy, lastResult, theme, accent, playerCount } = props
  const d = activity.data
  const { win, fail, solved } = useVerdict(lastResult, busy)
  const { docked, bind } = useTypingDock()
  const dark = theme === 'dark'

  // identical to CountGame's scatter: `mark:<i>` must point at the same item for 3D and paper players
  const spots = useMemo(() => {
    const r = seeded(activity.id + ':count')
    const decoys = Math.round(d.answer * 0.8) + 3 + Math.min(4, Math.max(0, playerCount - 2))
    const kinds: AssetKey[] = [...Array<AssetKey>(d.answer).fill(d.asset), ...Array<AssetKey>(decoys).fill(d.decoy)]
    const out: Spot[] = []
    for (const asset of kinds) {
      let x = 0
      let z = 0
      for (let tries = 0; tries < 40; tries++) {
        const a = r() * Math.PI * 2
        const dist = 0.6 + Math.sqrt(r()) * 6.2
        x = Math.cos(a) * dist
        z = Math.sin(a) * dist
        if (out.every((o) => (o.x - x) ** 2 + (o.z - z) ** 2 > 0.75 ** 2)) break
      }
      out.push({ x, z, rot: r() * Math.PI * 2, s: 0.55 + r() * 0.25, asset, tilt: (r() - 0.5) * 0.3 })
    }
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1))
      ;[out[i], out[j]] = [out[j], out[i]]
    }
    return out
  }, [activity.id, d.answer, d.asset, d.decoy, playerCount])

  // decorative paper firs + snow mounds (own seed, purely scenery)
  const scenery = useMemo(() => {
    const r = seeded(activity.id + ':paper-scenery')
    const trees = Array.from({ length: 9 }, () => ({ x: r() * 92 + 4, y: r() * 80 + 10, h: 30 + r() * 26 }))
    const mounds = Array.from({ length: 7 }, () => ({ x: r() * 90 + 5, y: r() * 80 + 14, w: 40 + r() * 50 }))
    return { trees, mounds }
  }, [activity.id])

  const marks = useMemo(() => {
    const m = new Map<number, string>()
    for (const [k, v] of Object.entries(shared)) if (k.startsWith('mark:') && typeof v === 'string' && v) m.set(Number(k.slice(5)), v)
    return m
  }, [shared])
  const byPlayer = useMemo(() => {
    const c = new Map<string, number>()
    marks.forEach((u) => c.set(u, (c.get(u) ?? 0) + 1))
    return c
  }, [marks])

  const remoteGuess = typeof shared.guess === 'number' ? (shared.guess as number) : 0
  const [guess, setLocalGuess] = useState(remoteGuess)
  const lastEdit = useRef(0)
  const guessTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (Date.now() - lastEdit.current > 800) setLocalGuess(remoteGuess)
  }, [remoteGuess])
  useEffect(() => () => { if (guessTimer.current) clearTimeout(guessTimer.current) }, [])
  const setGuess = (v: number) => {
    const n = Math.max(0, Math.min(99, Math.round(v)))
    sfx.play('tick', { pitch: 1 + n / 60 })
    lastEdit.current = Date.now()
    setLocalGuess(n)
    if (guessTimer.current) clearTimeout(guessTimer.current)
    guessTimer.current = setTimeout(() => patchShared({ guess: n, guessBy: me }), 120)
  }
  const tallyRef = useRef<HTMLSpanElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const fieldRef = useRef<HTMLDivElement>(null)
  const prevMarks = useRef(marks)
  useEffect(() => {
    const prev = prevMarks.current
    prevMarks.current = marks
    if (marks.size > prev.size) {
      let by = ''
      marks.forEach((u, i) => { if (!prev.has(i)) by = u })
      good(tallyRef.current, { sound: null, count: 6, spread: 28, glyphs: ['✓', '✦', '❄'], colors: [playerColor(by || me), '#ffffff', '#ffd68a'] })
    } else if (marks.size < prev.size) bounce(tallyRef.current, 0.4)
  }, [marks, me])
  const [popped, setPopped] = useState<{ i: number; k: number } | null>(null)
  const toggle = (i: number) => {
    if (solved) return
    const cur = marks.get(i)
    sfx.play(cur ? 'pop' : 'coin', { pitch: 0.9 + (marks.size % 8) * 0.05 })
    setPopped({ i, k: Date.now() })
    patchShared({ [`mark:${i}`]: cur ? null : me })
  }
  const clearMine = () => {
    const patch: Record<string, unknown> = {}
    marks.forEach((u, i) => { if (u === me) patch[`mark:${i}`] = null })
    sfx.play('whoosh')
    patchShared(patch)
  }
  const doSubmit = () => {
    if (busy || solved) return
    if (guess <= 0) return oops(formRef.current)
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    sfx.play('whoosh')
    submit({ answer: guess })
  }
  useEffect(() => { if (fail) oops(fieldRef.current, { sound: null, amount: 1.2 }) }, [fail])
  useEffect(() => { if (win) return celebrate(fieldRef.current, undefined, { sound: null }) }, [win])

  // top-down-at-a-slant projection: far (−z) is up and smaller, near (+z) is down and bigger
  const place = (s: Spot) => {
    const depth = (s.z + 7) / 14 // 0 far … 1 near
    return { left: `${50 + (s.x / 7.2) * 46}%`, top: `${12 + depth * 82}%`, size: 22 + depth * 14 + s.s * 12, z: Math.round(depth * 100) }
  }

  return (
    <PaperStage theme={theme} accent={accent} win={win} fail={fail}>
      <style href="frostbound-paper-count" precedence="medium">{CSS}</style>
      <div className="absolute inset-0 flex flex-col gap-2 px-3 pt-11 pb-3 sm:px-4 phone-l:grid phone-l:grid-cols-[minmax(0,38%)_1fr] phone-l:grid-rows-[auto_1fr] phone-l:gap-1.5 phone-l:px-2 phone-l:pt-9 phone-l:pb-2" style={cssVars({ '--glow': accent })}>
        <div className={`flex flex-wrap items-start justify-between gap-2 phone-l:flex-col phone-l:flex-nowrap ${docked ? 'invisible' : ''}`}>
          <div className="pp-card fb-tag max-w-md px-3.5 py-2.5 phone-l:w-full phone-l:px-2.5 phone-l:py-1.5">
            <p className="font-display text-xl leading-snug phone-l:text-base phone-l:leading-tight">{d.question}</p>
            <p className="mt-1 text-xs opacity-75 phone-l:text-[11px]">{t('game.count.paperHint')}</p>
          </div>
          <div className="pp-card px-3 py-2 phone-l:w-full phone-l:px-2 phone-l:py-1">
            <PresenceRow present={present} me={me} />
            {byPlayer.size > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1 text-xs font-bold">
                {[...byPlayer.entries()].map(([u, c]) => (
                  <span key={u} className="rounded-full px-2 py-0.5 text-black/80" style={{ background: playerColor(u) }}>{initials(u)} ✓{c}</span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* the diorama */}
        <div ref={fieldRef} className="pp-card relative min-h-[220px] flex-1 overflow-hidden phone-l:col-start-2 phone-l:row-span-2 phone-l:row-start-1 phone-l:min-h-0" style={{ background: dark ? 'var(--grain), radial-gradient(120% 100% at 50% 100%, #4a4f9a, #2c3270 70%, #1f2350)' : 'var(--grain), radial-gradient(120% 100% at 50% 100%, #ffffff, #f4efe6 60%, #dfe9f2)' }}>
          {scenery.mounds.map((m, i) => (
            <span key={`m${i}`} aria-hidden className="absolute rounded-[50%_50%_10%_10%/100%_100%_10%_10%]" style={{ left: `${m.x}%`, top: `${m.y}%`, width: m.w, height: m.w * 0.32, translate: '-50% -100%', background: dark ? '#5a60ad' : '#ffffff', boxShadow: dark ? '0 3px 4px rgba(0,0,0,.4)' : '0 3px 4px rgba(120,140,170,.35)', zIndex: Math.round(m.y) }} />
          ))}
          {scenery.trees.map((t, i) => (
            <svg key={`t${i}`} aria-hidden width={t.h * 0.7} height={t.h} viewBox="0 0 28 40" className="pointer-events-none absolute drop-shadow-[0_3px_2px_rgba(30,20,10,0.35)]" style={{ left: `${t.x}%`, top: `${t.y}%`, translate: '-50% -100%', zIndex: Math.round(t.y) }}>
              <path d="M14 0 L24 14 H19 L27 28 H17 V36 H11 V28 H1 L9 14 H4 Z" fill={dark ? '#1c4044' : '#2f6b4a'} />
              <path d="M14 0 L19 7 H9 Z" fill="#fff" />
            </svg>
          ))}
          {spots.map((s, i) => {
            const p = place(s)
            const who = marks.get(i)
            return (
              <button
                key={i}
                type="button"
                disabled={solved}
                aria-pressed={!!who}
                aria-label={`Item ${i + 1}${who ? `, ticked by ${who}` : ''}`}
                onClick={() => toggle(i)}
                className={`pc-item ${popped?.i === i ? 'pc-pop' : ''}`}
                style={{ left: p.left, top: p.top, width: Math.max(32, p.size + 8), height: Math.max(32, p.size + 8), fontSize: p.size, zIndex: p.z + 1, rotate: `${s.tilt * 40}deg` }}
              >
                <span key={popped?.i === i ? popped.k : 0} className="pc-em leading-none" style={{ animationDelay: `${-(i % 7) * 0.4}s` }}>{assetEmoji(s.asset)}</span>
                {who && (
                  <>
                    <span aria-hidden className="pc-ring" style={cssVars({ '--c': playerColor(who) })} />
                    <span aria-hidden className="pc-mark" style={cssVars({ '--c': playerColor(who) })}>✓{initials(who)}</span>
                  </>
                )}
              </button>
            )
          })}
        </div>

        <div className={`flex flex-col items-center gap-2 phone-l:col-start-1 phone-l:row-start-2 phone-l:justify-end phone-l:gap-1 ${docked ? 'absolute inset-x-2 top-2 z-[200]' : ''}`}>
          {!docked && <ResultBanner result={lastResult} theme={theme} accent={accent} busy={busy} className="max-w-xl" />}
          <div className="pp-card flex w-full max-w-2xl flex-wrap items-center justify-between gap-2 px-3 py-2 phone-l:gap-1.5 phone-l:px-2 phone-l:py-1.5">
            <div className="flex flex-wrap items-center gap-2 text-sm font-semibold phone-l:text-xs">
              <span ref={tallyRef} className="inline-block opacity-80">{t('game.count.ticked', { n: marks.size })}</span>
              {marks.size > 0 && guess !== marks.size && !solved && (
                <button type="button" onClick={(e) => { good(e.currentTarget, { sound: 'coin', volume: 0.5, count: 6 }); setGuess(marks.size) }} className="chip min-h-11 px-2.5 py-1 text-xs font-bold">
                  {t('game.count.use', { n: marks.size })}
                </button>
              )}
              {(byPlayer.get(me) ?? 0) > 0 && (
                <button type="button" onClick={clearMine} className="chip min-h-11 px-2.5 py-1 text-xs font-bold">{t('game.count.clearMineShort')}</button>
              )}
            </div>
            <form ref={formRef} className="flex items-center gap-2 phone-l:gap-1.5" onSubmit={(e) => { e.preventDefault(); doSubmit() }}>
              <button type="button" aria-label={t('game.count.less')} onClick={(e) => { bounce(e.currentTarget, 0.5); setGuess(guess - 1) }} className="chip size-11 text-2xl font-black">−</button>
              <input
                aria-label={t('game.count.yourCount')}
                inputMode="numeric"
                pattern="[0-9]*"
                enterKeyHint="go"
                autoComplete="off"
                {...bind}
                value={guess || ''}
                placeholder="?"
                onChange={(e) => setGuess(Number(e.target.value.replace(/\D/g, '')) || 0)}
                className="field w-20 py-1.5 text-center text-3xl font-black select-text phone-l:w-14 phone-l:py-0.5 phone-l:text-2xl"
              />
              <button type="button" aria-label={t('game.count.more')} onClick={(e) => { bounce(e.currentTarget, 0.5); setGuess(guess + 1) }} className="chip size-11 text-2xl font-black">+</button>
              <BigButton type="submit" accent={accent} busy={busy} disabled={solved} className={guess <= 0 ? 'opacity-75' : ''}>
                {solved ? t('game.count.done') : t('game.count.submit')}
              </BigButton>
            </form>
          </div>
        </div>
      </div>
    </PaperStage>
  )
}
