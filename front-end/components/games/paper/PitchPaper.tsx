'use client'
/**
 * Pitch, paper edition: a cut-paper fireside. A paper soapbox, a hearth of cut flames that grows with every
 * word, and a crowd of paper critters who lean in as the case gets longer (and hop when it lands).
 * Same shared keys as the 3D PitchGame (draft / draftBy via useSharedText) and the same `submit({ answer })`.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { EngineProps } from '@/components/games/types'
import { sfx } from '@/lib/audio/sfx'
import { BigButton, PlayerDot, PresenceRow, ResultBanner } from '../ui/PuzzleKit'
import { cssVars } from '../ui/Materials'
import { countWords, initials, playerColor, useKeyboardOverlap, useSharedText, useTypingDock, useVerdict } from '../ui/puzzleUtils'
import { bounce, good, oops } from '../ui/juice'
import { PaperStage } from './PaperKit'
import { useT } from '@/lib/i18n/client'

const CSS = `
.pp-flame { transform-origin: 50% 100%; animation: pp-flick 0.7s ease-in-out infinite alternate; }
@keyframes pp-flick { from { scale: 1 1; rotate: -3deg } to { scale: 0.9 1.12; rotate: 3deg } }
.pp-critter { transform-origin: 50% 100%; transition: rotate 0.6s cubic-bezier(0.3, 1.4, 0.5, 1); }
.pp-steam { animation: pp-steam 2.6s ease-out infinite; }
@keyframes pp-steam { from { translate: 0 0; opacity: 0.55; scale: 0.6 } to { translate: 3px -16px; opacity: 0; scale: 1.3 } }
`

/** one cut-paper listener: a snow critter with a scarf and a steaming mug, leaning toward the speaker */
function Critter({ idx, name, lean, side, cheer }: { idx: number; name?: string; lean: number; side: number; cheer: number }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (cheer) window.setTimeout(() => bounce(ref.current, 1.2), idx * 70) }, [cheer, idx])
  const col = name ? playerColor(name) : ['#f4f1ea', '#f5e6d3', '#e6ecf8'][idx % 3]
  const scarf = ['#b8323f', '#2f7a4f', '#e5b454', '#7a5ab8'][idx % 4]
  return (
    <div ref={ref} className="flex flex-col items-center">
      <div className="pp-critter" style={{ rotate: `${side * lean * 16}deg` }}>
        <svg width="54" height="70" viewBox="0 0 54 70" className="drop-shadow-[0_3px_2px_rgba(40,20,5,0.35)]">
          <circle cx="27" cy="50" r="18" fill={col} stroke="rgba(60,30,10,.25)" />
          <circle cx="27" cy="24" r="13" fill={col} stroke="rgba(60,30,10,.25)" />
          <circle cx="22.5" cy="22" r="1.8" fill="#2a1a10" />
          <circle cx="31.5" cy="22" r="1.8" fill="#2a1a10" />
          <path d={lean > 0.6 ? 'M22 28 Q27 33 32 28' : 'M23 29 Q27 31 31 29'} stroke="#2a1a10" strokeWidth="1.6" fill="none" strokeLinecap="round" />
          <path d="M14 35 Q27 41 40 35 L40 39 Q27 45 14 39 Z" fill={scarf} />
          <rect x={side > 0 ? 36 : 8} y="44" width="9" height="10" rx="2" fill="#b8323f" />
          <circle className="pp-steam" cx={side > 0 ? 40.5 : 12.5} cy="40" r="3" fill="#fff" style={{ animationDelay: `${idx * 0.4}s` }} />
        </svg>
      </div>
      {name && <span className="-mt-1 rounded-full px-1.5 text-[9px] font-black text-black/80 shadow" style={{ background: col }}>{initials(name)}</span>}
    </div>
  )
}

export function PitchPaper(props: EngineProps<'pitch'>) {
  const t = useT()
  const { activity, me, present, shared, patchShared, submit, busy, lastResult, theme, accent, playerCount } = props
  const d = activity.data
  const { win, fail, solved } = useVerdict(lastResult, busy)
  const { docked, bind } = useTypingDock()
  const rootRef = useRef<HTMLDivElement>(null)
  const kb = useKeyboardOverlap(rootRef, docked)
  const draft = useSharedText(shared, patchShared, 'draft', me)
  const words = countWords(draft.value)
  const ready = words >= d.minWords
  const lean = Math.min(1, words / Math.max(1, d.minWords))

  const cheeredAt = useRef(false)
  const counterRef = useRef<HTMLSpanElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [cheer, setCheer] = useState(0)
  useEffect(() => { if (fail) setCheer((v) => v + 1) }, [fail])
  const lastFive = useRef(Math.floor(words / 5))
  useEffect(() => {
    const f = Math.floor(words / 5)
    if (f > lastFive.current && !ready) {
      sfx.play('pop', { volume: 0.3, pitch: 0.9 + Math.min(0.5, words / Math.max(1, d.minWords) / 2) })
      bounce(counterRef.current, 0.6)
    }
    lastFive.current = f
  }, [words, ready, d.minWords])
  useEffect(() => { if (win) setCheer((v) => v + 1) }, [win])
  useEffect(() => {
    if (ready && !cheeredAt.current) {
      cheeredAt.current = true
      sfx.play('chime')
      good(counterRef.current, { sound: null, count: 12, spread: 60, glyphs: ['🔥', '✦', '❄'], colors: ['#ffb347', '#ffd68a', '#ffffff'] })
      setCheer((v) => v + 1)
    }
    if (!ready) cheeredAt.current = false
  }, [ready])

  const crowd = useMemo(() => {
    const names = present.slice(0, 6)
    const n = Math.max(3, Math.min(6, Math.max(playerCount, names.length)))
    return Array.from({ length: n }, (_, i) => ({ name: names[i], side: i < n / 2 ? 1 : -1 }))
  }, [present, playerCount])

  const doSubmit = () => {
    if (!ready && !busy && !solved) {
      oops(panelRef.current)
      bounce(counterRef.current, 0.8)
      return
    }
    if (!ready || busy || solved) return
    sfx.play('whoosh')
    good(counterRef.current, { sound: null, count: 10, spread: 50, glyphs: ['🔥', '✦', '📜'], colors: ['#ffb347', '#ffd68a', accent] })
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    submit({ answer: draft.value.trim() })
  }

  const bubble = busy ? t('game.pitch.bBusyS') : ready ? t('game.pitch.bReadyS') : words ? t('game.pitch.bWordsS') : t('game.pitch.bStartS')
  const roar = 0.7 + lean * 0.5 + (solved ? 0.3 : 0)
  const left = crowd.filter((c) => c.side > 0)
  const right = crowd.filter((c) => c.side < 0)

  return (
    <PaperStage theme={theme} accent={accent} win={win} fail={fail}>
      <style href="frostbound-paper-pitch" precedence="medium">{CSS}</style>
      <div ref={rootRef} style={docked && kb ? { paddingBottom: kb + 8 } : undefined} className="absolute inset-0 flex flex-col gap-2 px-3 pt-12 pb-3 phone-l:flex-row phone-l:items-stretch phone-l:p-2 phone-l:pt-8">
        {/* the prompt card */}
        <div className={`${docked ? 'hidden' : 'flex'} flex-wrap items-start justify-between gap-2 phone-l:min-h-0 phone-l:w-[36%] phone-l:shrink-0 phone-l:flex-col phone-l:flex-nowrap`}>
          <div className="pp-card pp-scroll fb-tag max-w-xl px-4 py-2.5 phone-l:max-h-full phone-l:overflow-y-auto phone-l:px-3 phone-l:py-2">
            <p className="text-xs font-black tracking-widest uppercase opacity-60 phone-l:text-[10px]">🔥 Fireside debate</p>
            <p className="font-display text-xl leading-snug phone-l:text-base phone-l:leading-tight">{d.prompt}</p>
            <p className="mt-1 text-sm opacity-80 phone-l:text-xs"><b>{t('game.pitch.judgesS')}</b> {d.criteria}</p>
            <p className="mt-1 text-xs font-bold opacity-70 phone-l:text-[11px]">✍️ Write together: {d.minWords} words.</p>
          </div>
          <div className="pp-card px-3 py-1.5 phone-l:hidden">
            <PresenceRow present={present} me={me} label={t('game.pitch.byFire')} />
          </div>
        </div>

        {/* the fireside: crowd · soapbox + hearth · crowd */}
        <div className={`${docked ? 'hidden' : 'flex'} min-h-0 flex-1 items-end justify-center gap-2 phone-l:hidden`} aria-hidden>
          <div className="flex items-end gap-1">{left.map((c, i) => <Critter key={i} idx={i} name={c.name} lean={lean} side={1} cheer={cheer} />)}</div>
          <div className="relative flex flex-col items-center">
            <div className="pp-card pp-pop mb-1 max-w-40 px-2.5 py-1 text-center font-display text-sm italic" key={bubble}>{bubble}</div>
            <svg width="96" height="70" viewBox="0 0 96 70" className="drop-shadow-[0_4px_3px_rgba(40,20,5,0.4)]">
              {/* hearth stones */}
              <path d="M6 70 V22 Q48 4 90 22 V70 H70 V40 Q48 28 26 40 V70 Z" fill={theme === 'dark' ? '#5a5480' : '#b9a48c'} />
              <path d="M26 70 V40 Q48 28 70 40 V70 Z" fill="#1a0d08" />
              <g transform={`translate(48 68) scale(${roar})`}>
                <path className="pp-flame" d="M-14 0 Q-18 -16 -6 -26 Q-6 -14 0 -12 Q2 -26 8 -32 Q10 -16 16 -12 Q18 -4 14 0 Z" fill="#ff5a1f" />
                <path className="pp-flame" style={{ animationDelay: '-0.3s' }} d="M-8 0 Q-10 -10 -2 -18 Q0 -10 4 -8 Q6 -16 10 -20 Q12 -8 8 0 Z" fill="#ffb03a" />
              </g>
              <rect x="2" y="16" width="92" height="6" rx="2" fill={theme === 'dark' ? '#4a2f3d' : '#8a5a36'} />
            </svg>
            <div className="pp-card -mt-1 px-3 py-0.5 text-[10px] font-black tracking-widest uppercase opacity-80">Soapbox</div>
          </div>
          <div className="flex items-end gap-1">{right.map((c, i) => <Critter key={i} idx={i + left.length} name={c.name} lean={lean} side={-1} cheer={cheer} />)}</div>
        </div>

        {/* the writing pad */}
        <div className="flex flex-col items-center gap-2 phone-l:min-h-0 phone-l:min-w-0 phone-l:flex-1 phone-l:justify-end phone-l:gap-1">
          {!docked && <ResultBanner result={lastResult} theme={theme} accent={accent} busy={busy} className="w-full max-w-2xl" />}
          <div ref={panelRef} className="pp-card w-full max-w-2xl px-4 py-3 phone-l:flex phone-l:min-h-0 phone-l:flex-1 phone-l:flex-col phone-l:px-2.5 phone-l:py-2">
            <textarea
              aria-label={t('game.pitch.aria')}
              value={draft.value}
              disabled={solved}
              onChange={(e) => {
                if (e.target.value.endsWith(' ') && !draft.value.endsWith(' ')) sfx.play('type', { volume: 0.3 })
                draft.set(e.target.value.slice(0, 1200))
              }}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) doSubmit() }}
              {...bind}
              enterKeyHint="enter"
              autoCapitalize="sentences"
              rows={4}
              placeholder={t('game.pitch.placeholderS')}
              className="field pp-scroll w-full resize-none bg-[repeating-linear-gradient(180deg,transparent_0_25px,rgb(185_143_85/0.22)_25px_26px)] bg-local px-3 py-2 text-base leading-[26px] select-text phone-l:min-h-[52px] phone-l:flex-1 phone-l:py-1"
              style={ready ? { borderColor: accent, boxShadow: `inset 0 2px 5px rgba(80,50,20,.2), 0 0 0 3px ${accent}55` } : undefined}
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 phone-l:mt-1.5 phone-l:shrink-0 phone-l:flex-nowrap">
              <div className="flex min-w-48 flex-1 items-center gap-2 phone-l:min-w-0">
                <div className="fb-groove h-3 flex-1 overflow-hidden p-[1.5px]">
                  <div className="fb-fill h-full transition-all duration-300" style={cssVars({ '--fill': ready ? accent : `${accent}99` }, { width: `${lean * 100}%` })} />
                </div>
                <span ref={counterRef} className="inline-block text-sm font-black tabular-nums phone-l:text-xs">{words}/{d.minWords}</span>
                {draft.by && <span className="flex items-center gap-1 text-xs opacity-75"><PlayerDot name={draft.by} size="sm" /> {t('game.pitch.writing')}</span>}
              </div>
              <BigButton accent={accent} busy={busy} disabled={!ready || solved} onClick={doSubmit}>
                {solved ? t('game.pitch.done') : t('game.pitch.submit')}
              </BigButton>
            </div>
          </div>
        </div>
      </div>
    </PaperStage>
  )
}
