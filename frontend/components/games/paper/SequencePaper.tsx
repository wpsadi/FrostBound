'use client'
/* eslint-disable react-hooks/set-state-in-effect -- playback/announcements react to shared-state changes */
/**
 * Sequence, paper edition: cut-paper bells / chimes / baubles hang from a garland string (candles and
 * drums stand on a paper shelf), swing and glow as the melody plays, and the team taps them back.
 * Mirrors action/SequenceGame exactly: same melody seed (`<id>:seq:<attempt>`), same append-only press
 * log (`seq:p:<attempt>:<round>:<idx>` = { n, by }), `seq:attempt`, `seq:roster`, `turn`, and the
 * same decisive-player `{ success, score }` submit.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { sfx } from '@/lib/audio/sfx'
import { burst } from '@/components/ui/burst'
import type { EngineProps } from '../types'
import { makeRng } from '../lib/rng'
import { useOptimisticShared } from '../lib/optimistic'
import { celebrate, nudge } from '../ui/juice'
import { cssVars } from '../ui/Materials'
import { PaperStage } from './PaperKit'
import { ActionFrame, FESTIVE, IntroCard, PaperChip, Popup, ResultLayer, readNum, useKeys, useSubmitOnce, useTimeouts, userColor } from './actionDom'
import { useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'

type Instrument = 'bells' | 'chimes' | 'ornaments' | 'candles' | 'drums'
type Entry = { n: number; by: string }

const CSS = `
.ps-pad { position: relative; touch-action: manipulation; transform-origin: 50% 0; }
.ps-pad[data-hang="true"] { animation: ps-idle 4s ease-in-out infinite; }
.ps-pad:disabled { cursor: default; }
.ps-body { transform-origin: 50% 0; transition: filter 0.2s ease, scale 0.15s ease; filter: drop-shadow(0 3px 2px rgba(40, 20, 5, 0.35)); }
@media (hover: hover) { .ps-pad:not(:disabled):hover .ps-body { scale: 1.06; } }
.ps-pad:not(:disabled):active .ps-body { scale: 0.95; }
.ps-pad[data-lit="true"] .ps-body { filter: drop-shadow(0 0 14px var(--c)) drop-shadow(0 0 4px var(--c)) brightness(1.25); }
.ps-ring[data-hang="true"] { animation: ps-ring 0.8s cubic-bezier(0.3, 1.4, 0.5, 1); }
.ps-ring[data-hang="false"] { animation: ps-thump 0.45s cubic-bezier(0.3, 1.6, 0.5, 1); }
.ps-glow { position: absolute; left: 50%; bottom: 8%; width: 120%; aspect-ratio: 1; translate: -50% 0; border-radius: 50%; background: radial-gradient(circle, var(--c), transparent 65%); opacity: 0; transition: opacity 0.25s ease; pointer-events: none; }
.ps-pad[data-lit="true"] .ps-glow { opacity: 0.55; }
.ps-flame { transform-origin: 50% 100%; animation: fb-flame 0.9s ease-in-out infinite alternate; }
@keyframes ps-idle { 0%, 100% { rotate: -1.5deg } 50% { rotate: 1.5deg } }
@keyframes ps-ring { 0% { rotate: 0deg } 20% { rotate: 16deg } 45% { rotate: -11deg } 70% { rotate: 6deg } 100% { rotate: 0deg } }
@keyframes ps-thump { 0% { scale: 1 1 } 30% { scale: 1.1 0.86 } 65% { scale: 0.96 1.06 } 100% { scale: 1 1 } }
`

/** papercut instrument silhouettes (viewBox 0 0 100 160, string/top at y=0) */
function Shape({ kind, color, index, dark }: { kind: Instrument; color: string; index: number; dark: boolean }) {
  const ink = dark ? '#e9ecff' : '#5a3a1e'
  const gold = '#d9a93c'
  if (kind === 'bells')
    return (
      <svg viewBox="0 0 100 160" className="h-full w-full overflow-visible">
        <line x1="50" y1="0" x2="50" y2="42" stroke={ink} strokeWidth="2" />
        <circle cx="50" cy="46" r="6" fill="none" stroke={gold} strokeWidth="3" />
        <path d="M50 50 C 30 52 28 70 27 90 C 26 108 18 116 10 122 L 90 122 C 82 116 74 108 73 90 C 72 70 70 52 50 50 Z" fill={color} />
        <path d="M34 72 C 36 62 42 58 48 57" stroke="rgba(255,255,255,.55)" strokeWidth="4" fill="none" strokeLinecap="round" />
        <rect x="10" y="118" width="80" height="7" rx="3" fill={gold} />
        <circle cx="50" cy="134" r="8" fill={ink} />
      </svg>
    )
  if (kind === 'chimes') {
    const len = 120 - index * 12
    return (
      <svg viewBox="0 0 100 160" className="h-full w-full overflow-visible">
        <line x1="50" y1="0" x2="50" y2="18" stroke={ink} strokeWidth="2" />
        <rect x="38" y="18" width="24" height={len} rx="8" fill={color} />
        <rect x="42" y="24" width="5" height={len - 14} rx="2.5" fill="rgba(255,255,255,.45)" />
        <path d={`M50 ${len + 24} l9 10 l-9 10 l-9 -10 z`} fill="#fff" stroke={color} strokeWidth="2" />
      </svg>
    )
  }
  if (kind === 'ornaments') {
    const drop = 14 + (index % 3) * 16
    return (
      <svg viewBox="0 0 100 160" className="h-full w-full overflow-visible">
        <line x1="50" y1="0" x2="50" y2={drop} stroke={ink} strokeWidth="2" />
        <rect x="41" y={drop} width="18" height="10" rx="2" fill={gold} />
        <circle cx="50" cy={drop + 48} r="40" fill={color} />
        <path d={`M12 ${drop + 48} Q 50 ${drop + 30} 88 ${drop + 48}`} stroke="#fff" strokeWidth="4" fill="none" strokeDasharray="1 7" strokeLinecap="round" />
        <path d={`M14 ${drop + 58} Q 50 ${drop + 76} 86 ${drop + 58}`} stroke="rgba(255,255,255,.7)" strokeWidth="3" fill="none" />
        <circle cx="36" cy={drop + 34} r="8" fill="rgba(255,255,255,.55)" />
      </svg>
    )
  }
  if (kind === 'candles') {
    const h = 70 + (index % 3) * 18
    return (
      <svg viewBox="0 0 100 160" className="h-full w-full overflow-visible">
        <g className="ps-flame" style={{ transformBox: 'fill-box' }}>
          <path d={`M50 ${148 - h - 34} C 60 ${148 - h - 18} 60 ${148 - h - 6} 50 ${148 - h - 4} C 40 ${148 - h - 6} 40 ${148 - h - 18} 50 ${148 - h - 34} Z`} fill="#ffcf6b" />
          <path d={`M50 ${148 - h - 22} C 54 ${148 - h - 14} 54 ${148 - h - 8} 50 ${148 - h - 7} C 46 ${148 - h - 8} 46 ${148 - h - 14} 50 ${148 - h - 22} Z`} fill="#fff7dc" />
        </g>
        <line x1="50" y1={148 - h - 5} x2="50" y2={148 - h} stroke="#333" strokeWidth="2" />
        <rect x="32" y={148 - h} width="36" height={h} rx="5" fill={color} />
        <path d={`M38 ${148 - h} v14 a4 4 0 0 0 8 0 v-6`} fill={color} stroke="rgba(255,255,255,.5)" strokeWidth="2" />
        <rect x="18" y="146" width="64" height="10" rx="5" fill={gold} />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 100 160" className="h-full w-full overflow-visible">
      <ellipse cx="50" cy="66" rx="40" ry="10" fill="#fbf3e4" stroke={gold} strokeWidth="4" />
      <path d="M10 66 V 138 A 40 10 0 0 0 90 138 V 66 A 40 10 0 0 1 10 66 Z" fill={color} />
      <path d="M10 76 L30 132 L50 76 L70 132 L90 76" stroke="#fff" strokeWidth="3" fill="none" strokeLinejoin="round" />
      <path d="M10 136 A 40 10 0 0 0 90 136" stroke={gold} strokeWidth="5" fill="none" />
      <line x1="22" y1="30" x2="44" y2="60" stroke={ink} strokeWidth="4" strokeLinecap="round" />
      <circle cx="21" cy="28" r="6" fill={gold} />
    </svg>
  )
}

export function SequencePaper(props: EngineProps<'sequence'>) {
  const t = useT()
  const { activity, playerCount, me, present, shared, patchShared, submit, busy, lastResult, perks, theme, accent } = props
  const { instrument, rounds, startLength } = activity.data
  const festive = FESTIVE[theme]
  const padCount = Math.min(6, 4 + (startLength >= 4 || playerCount >= 4 ? 1 : 0) + (playerCount >= 6 ? 1 : 0))
  const noteGap = playerCount <= 2 ? 680 : playerCount >= 5 ? 470 : 560
  const hanging = instrument === 'bells' || instrument === 'chimes' || instrument === 'ornaments'

  const [state, setPending] = useOptimisticShared(shared as Record<string, unknown>)
  const attempt = readNum(state['seq:attempt'])
  const roster = useMemo(() => (Array.isArray(state['seq:roster']) ? (state['seq:roster'] as string[]) : []), [state])
  const collab = roster.length >= 3

  const melody = useMemo(() => {
    const rng = makeRng(`${activity.id}:seq:${attempt}`)
    const out: number[] = []
    for (let i = 0; i < startLength + rounds; i++) {
      let n = rng.int(padCount)
      if (i > 0 && n === out[i - 1] && rng.chance(0.6)) n = (n + 1 + rng.int(padCount - 1)) % padCount
      out.push(n)
    }
    return out
  }, [activity.id, attempt, startLength, rounds, padCount])

  const status = useMemo(() => {
    let globalIdx = 0
    for (let r = 0; r < rounds; r++) {
      const len = startLength + r
      for (let i = 0; i < len; i++) {
        const key = `seq:p:${attempt}:${r}:${i}`
        const e = state[key] as Entry | undefined
        if (!e) return { round: r, idx: i, globalIdx, result: null as null | 'won' | 'lost', by: '', key: '' }
        if (e.n !== melody[i]) return { round: r, idx: i, globalIdx, result: 'lost' as const, by: e.by, key }
        globalIdx++
        if (r === rounds - 1 && i === len - 1) return { round: rounds, idx: 0, globalIdx, result: 'won' as const, by: e.by, key }
      }
    }
    return { round: rounds, idx: 0, globalIdx, result: 'won' as const, by: '', key: '' }
  }, [state, attempt, rounds, startLength, melody])

  const turnHolder = collab ? roster[status.globalIdx % roster.length] : null
  const myTurn = !turnHolder || turnHolder === me
  const ended = attempt > 0 && status.result !== null
  const score = Math.max(0, status.result === 'won' ? rounds * 100 + 50 : status.round * 100)

  const [phase, setPhase] = useState<'idle' | 'listen' | 'play'>('idle')
  const [lit, setLit] = useState<{ pad: number; k: number }>({ pad: -1, k: 0 })
  const later = useTimeouts()
  const playToken = useRef(0)
  const stageRef = useRef<HTMLDivElement>(null)
  const coarse = useMemo(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches, [])
  const [popup, setPopup] = useState({ text: '', color: accent, k: 0 })
  const padEl = (i: number) => stageRef.current?.querySelector<HTMLElement>(`[data-pad="${i}"] .ps-body`)

  const flash = useCallback(
    (pad: number) => {
      sfx.note(pad, instrument, 0.45)
      setLit((l) => ({ pad, k: l.k + 1 }))
      burst(padEl(pad), { count: 8, spread: 44, colors: [festive[pad % festive.length], '#fff'], glyphs: ['♪', '♫', '✦', '❄'] })
    },
    [instrument, festive],
  )

  useEffect(() => {
    if (attempt <= 0 || ended || status.round >= rounds) return
    const token = ++playToken.current
    const len = startLength + status.round
    const gap = Math.max(300, noteGap - status.round * 25)
    setPhase('listen')
    later(() => {
      if (token !== playToken.current) return
      setPopup((p) => ({ text: `Round ${status.round + 1}`, color: accent, k: p.k + 1 }))
    }, 150)
    for (let i = 0; i < len; i++) {
      later(() => {
        if (token === playToken.current) flash(melody[i])
      }, 1000 + i * gap)
    }
    later(() => {
      if (token !== playToken.current) return
      setLit((l) => ({ pad: -1, k: l.k + 1 }))
      setPhase('play')
    }, 1000 + len * gap + 150)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, status.round, ended])

  const submitOnce = useSubmitOnce(submit)
  const myPresses = useRef<Set<string>>(new Set())
  const lastAnnounced = useRef('')
  useEffect(() => {
    if (!ended) return
    const key = `${attempt}:${status.result}`
    if (lastAnnounced.current !== key) {
      lastAnnounced.current = key
      if (status.result === 'won') {
        celebrate(stageRef.current, undefined, { ms: 0, colors: [accent, ...festive.slice(0, 4)] })
        later(() => sfx.play('cheer'), 200)
        setPopup((p) => ({ text: t('game.seq.perfect'), color: accent, k: p.k + 1 }))
        for (let i = 0; i < padCount; i++)
          later(() => {
            setLit((l) => ({ pad: i, k: l.k + 1 }))
            burst(padEl(i), { count: 12, spread: 60, colors: [festive[i % festive.length], '#fff'] })
          }, 90 * i)
        later(() => setLit((l) => ({ pad: -1, k: l.k + 1 })), 90 * padCount + 200)
      } else {
        sfx.play('fail', { volume: 0.6 })
        nudge(stageRef.current, 1.6)
        setPopup((p) => ({ text: t('game.seq.offKey'), color: '#e0524f', k: p.k + 1 }))
      }
    }
    if (status.by === me && myPresses.current.has(status.key)) {
      const payload = { success: status.result === 'won', score }
      if (payload.success) later(() => submitOnce(`seq:${attempt}`, payload), 700)
      else submitOnce(`seq:${attempt}`, payload)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended, status, attempt, me, submitOnce, score, accent, later, padCount])

  const press = useCallback(
    (pad: number) => {
      if (attempt <= 0 || ended || phase !== 'play') return
      if (!myTurn) {
        sfx.play('tick')
        nudge(stageRef.current, 0.5)
        setPopup((p) => ({ text: `${turnHolder}'s note!`, color: userColor(turnHolder ?? ''), k: p.k + 1 }))
        return
      }
      flash(pad)
      const correct = melody[status.idx] === pad
      if (correct && status.idx === startLength + status.round - 1) {
        setPopup((p) => ({ text: status.round + 1 === rounds ? '' : t('game.seq.roundClear'), color: accent, k: p.k + 1 }))
        if (status.round + 1 < rounds) {
          sfx.play('success')
          for (let i = 0; i < padCount; i++) burst(padEl(i), { count: 5, spread: 30, colors: [festive[i % festive.length]] })
        }
      }
      const nextIdx = status.globalIdx + 1
      const key = `seq:p:${attempt}:${status.round}:${status.idx}`
      myPresses.current.add(key)
      const patch: Record<string, unknown> = { [key]: { n: pad, by: me } satisfies Entry }
      if (collab) patch.turn = roster[nextIdx % roster.length]
      setPending((p) => ({ ...p, ...patch }))
      patchShared(patch)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [attempt, ended, phase, myTurn, turnHolder, flash, melody, status, startLength, rounds, accent, me, collab, roster, patchShared, padCount, festive],
  )

  useKeys((k) => {
    const n = Number(k)
    if (n >= 1 && n <= padCount) press(n - 1)
  })

  const start = () => {
    sfx.unlock()
    sfx.play('magic')
    const ros = [...present].sort()
    const patch = { 'seq:attempt': attempt + 1, 'seq:roster': ros, turn: ros.length >= 3 ? ros[0] : null }
    setPending(patch)
    patchShared(patch)
  }

  const hint =
    attempt <= 0 || ended ? ''
      : phase === 'listen' ? t('game.seq.listen')
        : collab ? (myTurn ? t('game.seq.yourNote') : t('game.seq.theirNote', { name: turnHolder }))
          : t(coarse ? 'game.seq.yourTurnTap' : 'game.seq.yourTurnPlay')
  const len = startLength + status.round
  const enabled = phase === 'play' && !ended && myTurn
  const dark = theme === 'dark'

  return (
    <PaperStage theme={theme} accent={accent}>
      <style href="frostbound-paper-seq" precedence="medium">{CSS}</style>
      <ActionFrame
        hud={<>
          <PaperChip label={t(`game.seq.inst.${instrument}` as DictKey)} value={t('game.seq.round', { n: Math.min(rounds, status.round + 1), total: rounds })} accent={accent} />
          <PaperChip label={perks.double ? t('paper.scoreX2') : t('paper.score')} value={perks.double ? score * 2 : score} accent={perks.double ? accent : undefined} />
          {collab && (
            <div className="pp-card pointer-events-auto flex items-center gap-1 px-2.5 py-1.5">
              {roster.map((u) => (
                <span key={u} className={`rounded-full px-2 py-0.5 text-xs font-bold transition ${u === turnHolder && !ended ? 'scale-110 text-white' : 'opacity-60'}`}
                  style={{ background: u === turnHolder && !ended ? userColor(u) : 'transparent', boxShadow: u === turnHolder ? `0 0 12px ${userColor(u)}` : undefined }}>
                  {u === me ? t('game.you') : u}
                </span>
              ))}
            </div>
          )}
        </>}
        bottom={hint ? (
          <div key={hint} className="pp-card pointer-events-auto animate-pop rounded-full! px-4 py-1.5 text-sm font-bold phone-l:px-3 phone-l:py-1 phone-l:text-xs" style={{ boxShadow: `0 0 0 2px ${accent}66, 0 0 22px -4px ${accent}, 0 10px 20px -10px rgba(0,0,0,.6)` }}>
            {hint}
            {!coarse && <span className="ml-2 text-xs opacity-70">{t('game.seq.keys', { n: padCount })}</span>}
          </div>
        ) : null}
        overlay={attempt <= 0 && !lastResult?.ok ? (
          <IntroCard theme={theme} accent={accent} title={t('game.seq.title', { inst: t(`game.seq.inst.${instrument}` as DictKey) })}
            lines={[t(coarse ? 'game.seq.introShortTap' : 'game.seq.introShortClick', { rounds, start: startLength }), present.length >= 3 ? t('game.seq.turnsShort') : t('game.seq.anyoneShort')]}
            onStart={start} />
        ) : ended || lastResult?.ok ? (
          <ResultLayer theme={theme} accent={accent} ended={ended} localWin={status.result === 'won'} busy={busy} lastResult={lastResult} score={score} doubled={perks.double} onRetry={start}
            detail={status.result === 'lost' ? t('game.seq.lost', { r: status.round + 1, n: status.idx + 1, who: status.by ? ` (${status.by === me ? t('game.you') : status.by})` : '' }) : undefined} />
        ) : null}
      >
        <div ref={stageRef} className="absolute inset-x-2 top-[5.5rem] bottom-14 flex flex-col items-center justify-center phone-l:top-11 phone-l:bottom-9">
          {/* the garland string (hanging instruments) or a paper shelf (candles, drums) */}
          <div className="relative w-full max-w-4xl flex-1 phone-l:max-h-[100%]">
            {hanging ? (
              <svg aria-hidden className="absolute inset-x-0 top-0 h-10 w-full" viewBox="0 0 1000 40" preserveAspectRatio="none">
                <path d="M0 6 Q 500 46 1000 6" fill="none" stroke={instrument === 'ornaments' ? '#2f6b45' : dark ? '#8d86c9' : '#8a5a36'} strokeWidth="5" strokeLinecap="round" />
              </svg>
            ) : (
              <div aria-hidden className="pp-card absolute inset-x-[4%] bottom-0 h-4" style={{ rotate: '-0.3deg' }} />
            )}
            <div className={`absolute inset-0 flex justify-center gap-[2%] px-[3%] ${hanging ? 'items-start' : 'items-end pb-3'}`}>
              {Array.from({ length: padCount }, (_, i) => {
                const color = festive[i % festive.length]
                const isLit = lit.pad === i
                const sag = hanging ? Math.sin(((i + 0.5) / padCount) * Math.PI) * 6 : 0
                return (
                  <button
                    key={i}
                    type="button"
                    data-pad={i}
                    data-hang={hanging}
                    data-lit={isLit}
                    aria-label={`${t(`game.seq.inst.${instrument}` as DictKey)} ${i + 1}`}
                    disabled={phase !== 'play' || ended}
                    onClick={() => press(i)}
                    className="ps-pad h-[min(100%,15rem)] max-w-[8.5rem] flex-1"
                    style={{ ...cssVars({ '--c': color }), marginTop: hanging ? `${sag}%` : undefined, animationDelay: `${-i * 0.7}s`, cursor: enabled ? 'pointer' : 'default', opacity: phase === 'play' && !myTurn ? 0.75 : undefined }}
                  >
                    <span className="ps-glow" />
                    <span key={isLit ? lit.k : 'idle'} className="ps-ring block h-full w-full" data-hang={hanging}>
                      <span className="ps-body block h-full w-full"><Shape kind={instrument} color={color} index={i} dark={dark} /></span>
                    </span>
                    {!coarse && <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 fb-key">{i + 1}</span>}
                  </button>
                )
              })}
            </div>
          </div>
          {/* paper notes: how far through this round's melody */}
          {attempt > 0 && !ended && (
            <div className="mt-2 flex flex-wrap justify-center gap-1 phone-l:mt-1" aria-label={`Note ${status.idx} of ${len}`}>
              {Array.from({ length: len }, (_, k) => (
                <span key={`${status.round}:${k}`} className={`grid size-6 place-items-center text-sm font-black phone-l:size-5 phone-l:text-xs ${k < status.idx ? 'pp-tile pp-pop' : 'pp-dash opacity-60'}`}>{k < status.idx ? '♪' : ''}</span>
              ))}
            </div>
          )}
        </div>
      </ActionFrame>
      <Popup text={popup.text} color={popup.color} k={popup.k} />
      {attempt > 0 && !ended && phase === 'play' && !myTurn && (
        <div className="pointer-events-none absolute inset-x-0 bottom-14 z-10 flex justify-center phone-l:top-12 phone-l:bottom-auto">
          <div className="rounded-full px-4 py-1.5 text-sm font-black text-white shadow-lg" style={{ background: userColor(turnHolder ?? ''), boxShadow: `0 0 24px ${userColor(turnHolder ?? '')}` }}>🎶 {turnHolder} is playing…</div>
        </div>
      )}
    </PaperStage>
  )
}
