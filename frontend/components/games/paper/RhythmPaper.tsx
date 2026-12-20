'use client'
/* eslint-disable react-hooks/set-state-in-effect, react-hooks/exhaustive-deps -- run bookkeeping reacts to the end of a song */
/**
 * Rhythm, paper edition: a long paper ribbon with cut-out ornaments gliding down toward a gilded halo
 * and a big paper bell. Ring it (Space / Enter / click / tap) as each one crosses the halo.
 * Same chart (`<id>:rhythm`), same timing windows, same shared key (`rhythm:<user>`) and the same
 * `{ success, score }` submit as action/RhythmGame.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { sfx } from '@/lib/audio/sfx'
import { useT } from '@/lib/i18n/client'
import { burst } from '@/components/ui/burst'
import type { EngineProps } from '../types'
import { makeRng } from '../lib/rng'
import { bounce, celebrate, nudge } from '../ui/juice'
import { cssVars } from '../ui/Materials'
import { PaperStage } from './PaperKit'
import { ActionFrame, Bar, FESTIVE, IntroCard, PaperChip, Popup, ResultLayer, useKeys, useSubmitOnce, useTimeouts, userColor } from './actionDom'

const COUNT_IN = 4
/** seconds an ornament is visible before it reaches the halo */
const LEAD = 2.4

type Note = { t: number; pitch: number; judged: null | 'perfect' | 'good' | 'miss' }
type Run = { start: number; notes: Note[]; ended: boolean; hitAt: number }

const CSS = `
.rh-lane { position: absolute; inset: 0; margin-inline: auto; width: min(100%, 22rem); }
.rh-orb { position: absolute; left: 50%; top: 0; width: 3.1rem; height: 3.1rem; margin-left: -1.55rem; border-radius: 50%; will-change: transform; display: none;
  box-shadow: inset -4px -6px 0 rgba(0,0,0,.18), inset 4px 5px 0 rgba(255,255,255,.4), 0 5px 8px -3px rgba(40,20,5,.55); }
.rh-orb::before { content: ""; position: absolute; left: 50%; top: -0.4rem; width: .9rem; height: .55rem; margin-left: -.45rem; border-radius: 3px; background: #d9a93c; }
.rh-halo { position: absolute; left: 50%; width: 5.4rem; height: 5.4rem; margin-left: -2.7rem; border-radius: 50%; border: 5px solid var(--halo); box-shadow: 0 0 18px var(--halo), inset 0 0 14px var(--halo); transition: scale .12s ease; }
.rh-halo[data-kick="true"] { scale: 1.25; background: radial-gradient(circle, color-mix(in srgb, var(--halo) 45%, transparent), transparent 70%); }
.rh-bell { transform-origin: 50% 0; }
.rh-bell[data-ring="true"] { animation: rh-ring .7s cubic-bezier(.3,1.4,.5,1); }
@keyframes rh-ring { 0% { rotate: 0deg } 20% { rotate: 18deg } 45% { rotate: -13deg } 70% { rotate: 6deg } 100% { rotate: 0deg } }
`

export function RhythmPaper(props: EngineProps<'rhythm'>) {
  const { activity, playerCount, me, shared, patchShared, submit, busy, lastResult, perks, theme, accent } = props
  const t = useT()
  const { song, beats, required, bpm } = activity.data
  const festive = FESTIVE[theme]
  const glow = theme === 'dark' ? '#9df5e2' : '#f2b134'
  const beat = 60 / bpm
  const coarse = useMemo(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches, [])
  const windowScale = (perks.scout ? 1.35 : 1) * (playerCount <= 2 ? 1.15 : playerCount >= 5 ? 0.9 : 1) * (coarse ? 1.3 : 1)
  const PERFECT = 0.065 * windowScale
  const GOOD = 0.14 * windowScale

  const chart = useMemo(() => {
    const rng = makeRng(`${activity.id}:rhythm`)
    const notes: { t: number; pitch: number }[] = []
    let tt = COUNT_IN * beat
    let pitch = rng.int(8)
    for (let i = 0; i < beats; i++) {
      notes.push({ t: tt, pitch })
      const opts = bpm < 105 ? [1, 1, 1, 0.5, 2, 1.5] : [1, 1, 1, 2, 1.5]
      tt += rng.pick(opts) * beat
      pitch = Math.max(0, Math.min(7, pitch + rng.pick([-2, -1, 1, 1, 2, -1, 0])))
    }
    return notes
  }, [activity.id, beat, beats, bpm])
  const duration = chart[chart.length - 1].t + 1.2

  const [attempt, setAttempt] = useState(0)
  const run = useRef<Run | null>(null)
  const [stats, setStats] = useState({ perfect: 0, good: 0, miss: 0, combo: 0, best: 0, score: 0 })
  const [ended, setEnded] = useState(false)
  const [popup, setPopup] = useState({ text: '', color: accent, k: 0 })
  const [ringing, setRinging] = useState(0)
  const [haloKick, setHaloKick] = useState(false)
  const orbs = useRef<(HTMLDivElement | null)[]>([])
  const laneRef = useRef<HTMLDivElement>(null)
  const ringBtn = useRef<HTMLButtonElement>(null)
  const later = useTimeouts()
  const submitOnce = useSubmitOnce(submit)
  const hits = stats.perfect + stats.good

  const start = () => {
    sfx.unlock()
    const a = attempt + 1
    setAttempt(a)
    setEnded(false)
    setStats({ perfect: 0, good: 0, miss: 0, combo: 0, best: 0, score: 0 })
    run.current = { start: performance.now() / 1000 + 0.3, notes: chart.map((n) => ({ ...n, judged: null })), ended: false, hitAt: -10 }
    for (let i = 0; i < COUNT_IN; i++) {
      later(() => {
        sfx.play('tick', { pitch: i === COUNT_IN - 1 ? 1.5 : 1 })
        setPopup((p) => ({ text: i === COUNT_IN - 1 ? t('paper.rhythm.go') : String(COUNT_IN - 1 - i), color: accent, k: p.k + 1 }))
      }, 300 + i * beat * 1000)
    }
  }

  const judge = useCallback((kind: 'perfect' | 'good' | 'miss', note: Note) => {
    note.judged = kind
    if (kind === 'miss') {
      setStats((s) => ({ ...s, miss: s.miss + 1, combo: 0 }))
      setPopup((p) => ({ text: t('paper.rhythm.miss'), color: '#7aa7ff', k: p.k + 1 }))
      sfx.play('vote', { volume: 0.3, pitch: 0.8 })
      nudge(laneRef.current, 0.5)
      return
    }
    sfx.note(note.pitch, 'bells', 0.6)
    if (kind === 'perfect') sfx.play('coin', { volume: 0.35 })
    bounce(ringBtn.current, kind === 'perfect' ? 1 : 0.6)
    setRinging((k) => k + 1)
    setHaloKick(true)
    later(() => setHaloKick(false), 160)
    if (run.current) run.current.hitAt = performance.now() / 1000
    burst(ringBtn.current, { count: kind === 'perfect' ? 18 : 9, colors: [glow, accent, '#fff'] })
    setStats((s) => {
      const combo = s.combo + 1
      const base = kind === 'perfect' ? 100 : 60
      return { ...s, [kind]: s[kind] + 1, combo, best: Math.max(s.best, combo), score: s.score + Math.round(base * (1 + Math.min(combo, 20) * 0.05)) }
    })
    setPopup((p) => ({ text: kind === 'perfect' ? t('paper.rhythm.perfect') : t('paper.rhythm.good'), color: kind === 'perfect' ? glow : accent, k: p.k + 1 }))
  }, [accent, glow, later, t])

  const ring = useCallback(() => {
    const r = run.current
    if (!r || r.ended) return
    const now = performance.now() / 1000 - r.start
    let best: Note | null = null
    let bestDt = Infinity
    for (const n of r.notes) {
      if (n.judged) continue
      const dt = Math.abs(n.t - now)
      if (dt < bestDt) { bestDt = dt; best = n }
    }
    if (best && bestDt <= GOOD) judge(bestDt <= PERFECT ? 'perfect' : 'good', best)
    else { sfx.play('tick', { volume: 0.4 }); nudge(ringBtn.current, 0.6) }
  }, [GOOD, PERFECT, judge])

  useKeys((k, e) => {
    if (k === ' ' || k === 'enter' || k === 'j' || k === 'f') {
      if (attempt > 0 && !ended) { e.preventDefault(); ring() }
    }
  })

  // frame driver: glide the ornaments, call misses, detect the end
  useEffect(() => {
    if (attempt === 0 || ended) return
    let raf = 0
    const frame = () => {
      const r = run.current
      if (!r || r.ended) return
      const now = performance.now() / 1000 - r.start
      const lane = laneRef.current
      const h = lane?.clientHeight ?? 400
      const haloY = h * 0.78
      r.notes.forEach((n, i) => {
        const el = orbs.current[i]
        if (!el) return
        const p = 1 - (n.t - now) / LEAD // 0 at the top, 1 at the halo
        const show = p > -0.05 && p < 1.25 && n.judged !== 'perfect' && n.judged !== 'good'
        el.style.display = show ? 'block' : 'none'
        if (show) {
          el.style.transform = `translateY(${(p * haloY - 24).toFixed(1)}px)`
          el.style.opacity = n.judged === 'miss' ? '0.3' : '1'
        }
        if (!n.judged && now - n.t > GOOD) judge('miss', n)
      })
      if (now > duration) { r.ended = true; setEnded(true); return }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [attempt, ended, GOOD, duration, judge])

  useEffect(() => {
    if (!ended || attempt === 0) return
    const success = hits >= required
    patchShared({ [`rhythm:${me}`]: { hits, best: stats.best, score: stats.score } })
    if (success) {
      celebrate(null, undefined, { ms: 0, colors: [accent, ...festive.slice(0, 4)] })
      later(() => sfx.play('cheer'), 200)
      setRinging((k) => k + 1)
      setPopup((p) => ({ text: t('paper.rhythm.bravo'), color: glow, k: p.k + 1 }))
      later(() => submitOnce(`rh:${attempt}`, { success, score: stats.score }), 700)
    } else {
      sfx.play('fail', { volume: 0.6 })
      submitOnce(`rh:${attempt}`, { success, score: stats.score })
    }
  }, [ended])

  const teammates = Object.entries(shared)
    .filter(([k]) => k.startsWith('rhythm:') && k !== `rhythm:${me}`)
    .map(([k, v]) => ({ name: k.slice(7), hits: (v as { hits?: number })?.hits ?? 0 }))

  return (
    <PaperStage theme={theme} accent={accent} win={lastResult?.ok ? 1 : 0}>
      <style href="frostbound-paper-rhythm" precedence="medium">{CSS}</style>
      <ActionFrame
        hud={<>
          <PaperChip label={t('paper.rhythm.song')} value={`♪ ${song}`} accent={accent} />
          <PaperChip label={t('paper.rhythm.rings', { n: hits, need: required })} value={<Bar value={hits} max={required} accent={hits >= required ? glow : accent} />} />
          <PaperChip label={t('paper.combo')} value={stats.combo > 1 ? `×${stats.combo}` : '—'} pulse={stats.combo >= 5} accent={stats.combo >= 5 ? glow : undefined} />
          <span className="contents phone-l:hidden">
            <PaperChip label={perks.double ? t('paper.scoreX2') : t('paper.score')} value={perks.double ? stats.score * 2 : stats.score} />
            <PaperChip label={t('paper.rhythm.tempo')} value={`${bpm} bpm`} />
          </span>
          {teammates.map((m) => <PaperChip key={m.name} label={m.name} value={<span style={{ color: userColor(m.name) }}>🔔 {m.hits}</span>} />)}
        </>}
        bottom={attempt > 0 && !ended ? (
          <>
            {hits === 0 && stats.miss < 3 && <div className="pp-card pointer-events-none rounded-[18px]! px-3 py-1 text-xs font-bold phone-l:hidden">{t('paper.rhythm.hint')}</div>}
            <button
              ref={ringBtn}
              type="button"
              aria-label={t('paper.rhythm.ringAria')}
              onPointerDown={(e) => { e.preventDefault(); ring() }}
              className="pointer-events-auto min-h-12 touch-manipulation rounded-full px-10 py-3 text-lg font-black tracking-wider text-white [text-shadow:0_1px_0_rgb(0_0_0/0.35)] focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-95 phone-l:px-8 phone-l:py-2 phone-l:text-base"
              style={{ background: `radial-gradient(120% 70% at 50% 0%, rgba(255,255,255,.45), transparent 55%), radial-gradient(circle at 30% 30%, ${glow}, ${accent})`, boxShadow: `inset 0 2px 0 rgba(255,255,255,.35), inset 0 -4px 0 rgba(0,0,0,.22), 0 4px 0 rgba(0,0,0,.3), 0 0 24px ${accent}` }}
            >
              {t('paper.rhythm.ring')} {!coarse && <span className="text-xs opacity-70">{t('paper.rhythm.keyHint')}</span>}
            </button>
          </>
        ) : null}
        overlay={attempt === 0 && !lastResult?.ok ? (
          <IntroCard theme={theme} accent={accent} title={`“${song}”`}
            lines={[t('paper.rhythm.intro1'), t('paper.rhythm.intro2', { need: required, beats }), perks.scout ? t('paper.rhythm.scout') : ''].filter(Boolean)}
            cta={t('paper.rhythm.cta')} onStart={start} />
        ) : ended || lastResult?.ok ? (
          <ResultLayer theme={theme} accent={accent} ended={ended} localWin={hits >= required} busy={busy} lastResult={lastResult} score={stats.score} doubled={perks.double} onRetry={start}
            detail={t('paper.rhythm.detail', { p: stats.perfect, g: stats.good, m: stats.miss, b: stats.best })} />
        ) : null}
      >
        <div className="absolute inset-x-0 top-[5.4rem] bottom-16 touch-none phone-l:top-11 phone-l:bottom-12" onPointerDown={(e) => { if (e.button === 0 && attempt > 0 && !ended) ring() }}>
          <div ref={laneRef} className="rh-lane" aria-hidden>
            {/* the paper ribbon */}
            <div className="absolute inset-y-0 left-1/2 w-[11rem] -translate-x-1/2 rounded-[10px]" style={{ background: 'var(--grain), linear-gradient(180deg, color-mix(in srgb, var(--paper) 70%, transparent), var(--paper))', boxShadow: `inset 0 0 0 2px ${accent}55, 0 8px 20px -10px rgba(40,20,5,.6)` }} />
            <div className="rh-halo" style={{ top: '78%', ...cssVars({ '--halo': haloKick ? glow : accent }) }} data-kick={haloKick} />
            {chart.map((n, i) => (
              <div key={`${attempt}:${i}`} ref={(el) => { orbs.current[i] = el }} className="rh-orb" style={{ background: `radial-gradient(circle at 35% 30%, #fff8, transparent 40%), ${festive[i % festive.length]}` }} />
            ))}
            <div key={ringing} className="rh-bell absolute top-0 left-[8%] text-5xl drop-shadow-md" data-ring={ringing > 0} aria-hidden>🔔</div>
          </div>
        </div>
      </ActionFrame>
      <Popup text={popup.text} color={popup.color} k={popup.k} />
    </PaperStage>
  )
}
