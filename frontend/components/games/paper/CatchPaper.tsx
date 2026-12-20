'use client'
/* eslint-disable react-hooks/refs, react-hooks/immutability, react-hooks/exhaustive-deps -- a requestAnimationFrame sim that mutates refs and DOM nodes directly */
/**
 * Catch, paper edition: cut-paper treasures drift down a night-or-snow sky and a paper sleigh slides along
 * the bottom. Drag anywhere, hold the on-screen ◀ ▶, or use ← → / A D. Same rules, same difficulty
 * scaling, same shared key (`catch:<user>` = my catch count, summed into a team total) and the same
 * `{ success, score }` submit as action/CatchGame.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { sfx } from '@/lib/audio/sfx'
import { useT } from '@/lib/i18n/client'
import type { EngineProps } from '../types'
import { celebrate, nudge } from '../ui/juice'
import { CandleTimer } from '../ui/Materials'
import { PaperStage } from './PaperKit'
import { ActionFrame, Bar, IntroCard, PaperChip, Popup, ResultLayer, readNum, useSubmitOnce, useTimeouts, userColor } from './actionDom'
import { assetEmoji } from './assetEmoji'
import { burst } from '@/components/ui/burst'

const GOOD_SLOTS = 12
const BAD_SLOTS = 6
const X_MAX = 5.2
const TOP = 8
const Y_TOP = TOP + 1
const Y_BOT = -0.6

type Faller = { active: boolean; x: number; y: number; vy: number; spin: number; wobble: number }
type World = { running: boolean; t: number; spawnAcc: number; basketX: number; basketV: number; targetX: number | null; stun: number; good: Faller[]; bad: Faller[] }
const mkFaller = (): Faller => ({ active: false, x: 0, y: -10, vy: 0, spin: 0, wobble: 0 })
const clampN = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const fmtTime = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`

const CSS = `
.ct-f { position: absolute; left: 0; top: 0; display: none; font-size: clamp(1.7rem, 7cqmin, 2.8rem); line-height: 1; will-change: transform; margin: -0.5em 0 0 -0.5em; filter: drop-shadow(0 3px 2px rgba(40,20,5,.4)); }
.ct-f[data-bad="true"] { filter: drop-shadow(0 0 7px #ff3b3b) drop-shadow(0 3px 2px rgba(40,20,5,.4)); }
.ct-sleigh { position: absolute; top: 86%; left: 0; width: 17%; margin-left: -8.5%; font-size: clamp(2.4rem, 9cqmin, 4rem); text-align: center; line-height: 1; will-change: transform; filter: drop-shadow(0 4px 3px rgba(40,20,5,.45)); }
.ct-sleigh[data-stun="true"] { animation: ct-wob .15s linear 4; filter: grayscale(.6) drop-shadow(0 4px 3px rgba(40,20,5,.45)); }
@keyframes ct-wob { 0%,100% { rotate: -6deg } 50% { rotate: 6deg } }
`

export function CatchPaper(props: EngineProps<'catch'>) {
  const { activity, playerCount, me, present, shared, patchShared, submit, busy, lastResult, perks, theme, accent } = props
  const t = useT()
  const { catchItem, avoidItem, target, seconds } = activity.data
  const glow = theme === 'dark' ? '#9df5e2' : '#f2b134'
  const duration = Math.round(seconds * (perks.scout ? 1.2 : 1))
  const coarse = useMemo(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches, [])

  const [attempt, setAttempt] = useState(0)
  const [running, setRunning] = useState(false)
  const [ended, setEnded] = useState(false)
  const [mine, setMine] = useState(0)
  const [combo, setCombo] = useState(0)
  const [timeLeft, setTimeLeft] = useState(duration)
  const [popup, setPopup] = useState({ text: '', color: accent, k: 0 })
  const [win, setWin] = useState(0)
  const [stunned, setStunned] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)
  const sleighRef = useRef<HTMLDivElement>(null)
  const goodEls = useRef<(HTMLDivElement | null)[]>([])
  const badEls = useRef<(HTMLDivElement | null)[]>([])
  const keys = useRef(new Set<string>())
  const submitOnce = useSubmitOnce(submit)
  const later = useTimeouts()
  const mineRef = useRef(0)
  const comboRef = useRef(0)
  const scoreRef = useRef(0)
  const world = useRef<World>({ running: false, t: 0, spawnAcc: 0, basketX: 0, basketV: 0, targetX: null, stun: 0, good: Array.from({ length: GOOD_SLOTS }, mkFaller), bad: Array.from({ length: BAD_SLOTS }, mkFaller) })

  const others = Object.entries(shared)
    .filter(([k]) => k.startsWith('catch:') && k !== `catch:${me}` && present.includes(k.slice(6)))
    .map(([k, v]) => ({ name: k.slice(6), n: readNum(v) }))
  const othersSum = others.reduce((s, o) => s + o.n, 0)
  const team = mine + othersSum
  const teamWon = team >= target
  const othersRef = useRef(othersSum)
  othersRef.current = othersSum

  const difficulty = useMemo(() => {
    const perPlayerRate = (target / duration) * 2.1
    return {
      rate: Math.max(0.9, Math.min(2.6, perPlayerRate * (playerCount >= 4 ? 0.85 : 1.1))),
      hazard: Math.min(0.42, 0.16 + 0.035 * playerCount),
      speed: (2.4 + 0.25 * playerCount) * (coarse ? 0.85 : 1),
      reach: coarse ? 1.15 : 1.0,
    }
  }, [target, duration, playerCount, coarse])

  const finish = useCallback((success: boolean, a: number) => {
    const w = world.current
    if (!w.running) return
    w.running = false
    setRunning(false)
    setEnded(true)
    const payload = { success, score: scoreRef.current }
    if (success) {
      sfx.play('cheer')
      setWin((x) => x + 1)
      celebrate(stageRef.current, undefined, { ms: 0, colors: [accent, '#ffd68a', '#ffffff', '#ff8a9a'] })
      later(() => submitOnce(`catch:${a}`, payload), 700)
    } else {
      sfx.play('fail', { volume: 0.6 })
      submitOnce(`catch:${a}`, payload)
    }
  }, [submitOnce, later, accent])

  const start = () => {
    sfx.unlock(); sfx.play('whoosh')
    const w = world.current
    Object.assign(w, { running: true, t: 0, spawnAcc: 0, basketX: 0, stun: 0, basketV: 0, targetX: null })
    w.good.forEach((f) => (f.active = false))
    w.bad.forEach((f) => (f.active = false))
    mineRef.current = 0; comboRef.current = 0; scoreRef.current = 0
    setMine(0); setCombo(0); setTimeLeft(duration); setEnded(false); setRunning(true)
    setAttempt((a) => a + 1)
    patchShared({ [`catch:${me}`]: 0 })
  }

  // a teammate pushed the team over the target: we're done (they submit)
  useEffect(() => {
    if (teamWon && world.current.running) {
      world.current.running = false
      setRunning(false); setEnded(true); setWin((x) => x + 1)
      sfx.play('cheer')
    }
  }, [teamWon])

  const onCatch = (kind: 'good' | 'bad', x: number) => {
    const stage = stageRef.current
    const at = stage ? { x: stage.getBoundingClientRect().left + ((x + X_MAX) / (2 * X_MAX)) * stage.clientWidth, y: stage.getBoundingClientRect().top + stage.clientHeight * 0.86 } : null
    if (kind === 'good') {
      mineRef.current += 1
      comboRef.current += 1
      scoreRef.current += 10 + Math.min(comboRef.current, 10) * 2
      setMine(mineRef.current); setCombo(comboRef.current)
      sfx.play('coin', { pitch: 1 + Math.min(comboRef.current, 8) * 0.05 })
      burst(at, { count: 10, colors: [glow, accent, '#fff'] })
      if (comboRef.current % 5 === 0) setPopup((p) => ({ text: t('paper.catch.comboPop', { n: comboRef.current }), color: glow, k: p.k + 1 }))
      patchShared({ [`catch:${me}`]: mineRef.current })
      if (mineRef.current + othersRef.current >= target) finish(true, attempt)
    } else {
      mineRef.current = Math.max(0, mineRef.current - 1)
      comboRef.current = 0
      setMine(mineRef.current); setCombo(0); setStunned(true)
      later(() => setStunned(false), 600)
      sfx.play('splat', { volume: 0.55 })
      nudge(stageRef.current, 1.2)
      burst(at, { count: 12, colors: ['#ff5b5b', '#ffb3b3'] })
      setPopup((p) => ({ text: t('paper.catch.ouch'), color: '#ff6b6b', k: p.k + 1 }))
      patchShared({ [`catch:${me}`]: mineRef.current })
    }
  }
  const onMiss = () => { if (comboRef.current > 0) { comboRef.current = 0; setCombo(0) } }
  const cb = useRef({ onCatch, onMiss })
  cb.current = { onCatch, onMiss }

  // the sim: spawning, falling, catching, steering, drawing
  useEffect(() => {
    if (!running) return
    let raf = 0
    let last = performance.now()
    const draw = (f: Faller, el: HTMLDivElement | null) => {
      if (!el) return
      el.style.display = f.active ? 'block' : 'none'
      if (!f.active) return
      const w = stageRef.current
      const px = ((f.x + X_MAX) / (2 * X_MAX)) * (w?.clientWidth ?? 300)
      const py = ((Y_TOP - f.y) / (Y_TOP - Y_BOT)) * (w?.clientHeight ?? 400)
      el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) rotate(${(Math.sin(world.current.t * 3 + f.wobble) * 18).toFixed(1)}deg)`
    }
    const step = (w: World, f: Faller, kind: 'good' | 'bad', dt: number, reach: number) => {
      if (!f.active) return
      f.y -= f.vy * dt
      f.x += Math.sin(w.t * 2 + f.wobble) * dt * 0.4
      if (f.y < 1.05 && f.y > 0.2 && Math.abs(f.x - w.basketX) < reach) {
        f.active = false
        if (kind === 'bad') w.stun = 0.6
        cb.current.onCatch(kind, f.x)
      } else if (f.y < -0.6) {
        f.active = false
        if (kind === 'good') cb.current.onMiss()
      }
    }
    const frame = (now: number) => {
      const w = world.current
      const dt = Math.min((now - last) / 1000, 0.05)
      last = now
      if (!w.running) return
      w.t += dt
      w.stun = Math.max(0, w.stun - dt)
      const k = keys.current
      const dir = (k.has('arrowright') || k.has('d') ? 1 : 0) - (k.has('arrowleft') || k.has('a') ? 1 : 0)
      const maxV = w.stun > 0 ? 4 : 11
      if (dir) { w.targetX = null; w.basketV += (dir * maxV - w.basketV) * Math.min(1, 12 * dt) }
      else if (w.targetX != null) w.basketV = clampN((w.targetX - w.basketX) * 10, -maxV * 1.4, maxV * 1.4)
      else w.basketV += (0 - w.basketV) * Math.min(1, 10 * dt)
      w.basketX = clampN(w.basketX + w.basketV * dt, -X_MAX, X_MAX)

      const ramp = 1 + Math.min(1, w.t / 40) * 0.5
      w.spawnAcc += dt * difficulty.rate * ramp
      while (w.spawnAcc >= 1) {
        w.spawnAcc -= 1
        const bad = Math.random() < difficulty.hazard
        const f = (bad ? w.bad : w.good).find((q) => !q.active)
        if (f) {
          f.active = true
          f.x = (Math.random() * 2 - 1) * (X_MAX - 0.3)
          f.y = TOP + Math.random()
          f.vy = difficulty.speed * ramp * (0.8 + Math.random() * 0.4) * (bad ? 1.1 : 1)
          f.spin = (Math.random() - 0.5) * 4
          f.wobble = Math.random() * 6
        }
      }
      for (const f of w.good) step(w, f, 'good', dt, difficulty.reach)
      for (const f of w.bad) step(w, f, 'bad', dt, 1.0)
      w.good.forEach((f, i) => draw(f, goodEls.current[i]))
      w.bad.forEach((f, i) => draw(f, badEls.current[i]))
      const sl = sleighRef.current
      if (sl) sl.style.transform = `translateX(${(((w.basketX + X_MAX) / (2 * X_MAX)) * (stageRef.current?.clientWidth ?? 300)).toFixed(1)}px) rotate(${(w.basketV * 0.9).toFixed(1)}deg)`
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [running, difficulty])

  // timer
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => {
      const left = duration - world.current.t
      setTimeLeft(left)
      if (left <= 0) finish(false, attempt)
      else if (left <= 5.05 && left > 4.9) sfx.play('tick')
    }, 200)
    return () => window.clearInterval(id)
  }, [running, duration, finish, attempt])

  // keyboard steering (held keys)
  useEffect(() => {
    const typing = (e: Event) => { const el = e.target as HTMLElement | null; return !!el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el.isContentEditable) }
    const down = (e: KeyboardEvent) => { if (typing(e)) return; const k = e.key.toLowerCase(); if (['arrowleft', 'arrowright', 'a', 'd'].includes(k)) { e.preventDefault(); keys.current.add(k) } }
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase())
    const blur = () => keys.current.clear()
    window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', blur)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur) }
  }, [])

  const steer = (e: React.PointerEvent) => {
    const el = stageRef.current
    if (!el || !world.current.running) return
    const r = el.getBoundingClientRect()
    world.current.targetX = clampN(((e.clientX - r.left) / r.width) * 2 * X_MAX - X_MAX, -X_MAX, X_MAX)
  }

  return (
    <PaperStage theme={theme} accent={accent} win={win}>
      <style href="frostbound-paper-catch" precedence="medium">{CSS}</style>
      <ActionFrame
        hud={<>
          <PaperChip label={t('paper.catch.team', { n: Math.min(team, target), t: target })} value={<Bar value={team} max={target} accent={teamWon ? glow : accent} />} accent={accent} />
          <PaperChip label={t('paper.time')} value={<CandleTimer frac={running ? timeLeft / duration : 1} low={running && timeLeft < 10}>{fmtTime(running ? timeLeft : duration)}</CandleTimer>} pulse={running && timeLeft < 10} accent={running && timeLeft < 10 ? '#ff6b6b' : undefined} />
          <span className="contents phone-l:hidden"><PaperChip label={t('paper.you')} value={mine} /></span>
          {combo > 1 && <PaperChip label={t('paper.combo')} value={`×${combo}`} accent={glow} pulse={combo >= 5} />}
          <span className="contents phone-l:hidden">
            <PaperChip label={perks.double ? t('paper.scoreX2') : t('paper.score')} value={perks.double ? scoreRef.current * 2 : scoreRef.current} />
            {others.map((o) => <PaperChip key={o.name} label={o.name} value={<span style={{ color: userColor(o.name) }}>{o.n}</span>} />)}
          </span>
        </>}
        bottom={running ? (
          <div className="pointer-events-auto flex items-end gap-3 phone-l:w-full phone-l:justify-between phone-l:px-1">
            {(['arrowleft', 'arrowright'] as const).map((k, i) => (
              <span key={k} className="contents">
                {i === 1 && <div className="pp-card pointer-events-none self-center rounded-[18px]! px-3 py-1 text-xs font-bold phone-l:max-w-[45%]">{t('paper.catch.hint', { good: catchItem, bad: avoidItem })}</div>}
                <button
                  type="button"
                  aria-label={k === 'arrowleft' ? t('paper.catch.left') : t('paper.catch.right')}
                  className="pp-tile min-h-12 min-w-16 touch-none px-7 py-3 text-xl select-none"
                  onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); keys.current.add(k); sfx.play('tick', { volume: 0.35 }) }}
                  onPointerUp={() => keys.current.delete(k)}
                  onPointerCancel={() => keys.current.delete(k)}
                  onLostPointerCapture={() => keys.current.delete(k)}
                  onContextMenu={(e) => e.preventDefault()}
                >{k === 'arrowleft' ? '◀' : '▶'}</button>
              </span>
            ))}
          </div>
        ) : null}
        overlay={attempt === 0 && !teamWon && !lastResult?.ok ? (
          <IntroCard theme={theme} accent={accent} title={t('paper.catch.title')}
            lines={[t('paper.catch.l1', { good: catchItem, bad: avoidItem }), t('paper.catch.l2', { target, secs: duration }), t('paper.catch.l3')]}
            cta={t('paper.catch.cta')} onStart={start} />
        ) : ended || lastResult?.ok || (teamWon && !running) ? (
          <ResultLayer theme={theme} accent={accent} ended={ended || teamWon} localWin={teamWon} busy={busy} lastResult={lastResult} onRetry={start} score={scoreRef.current} doubled={perks.double}
            detail={t('paper.catch.detail', { team, target, mine })} />
        ) : null}
      >
        <div className="absolute inset-x-3 top-[5.6rem] bottom-20 phone-l:top-11 phone-l:bottom-2">
          <div
            ref={stageRef}
            role="img"
            aria-label={t('paper.catch.field')}
            className="relative h-full w-full touch-none overflow-hidden rounded-xl [container-type:size]"
            style={{ background: 'color-mix(in srgb, var(--paper) 30%, transparent)', boxShadow: `inset 0 0 0 2px ${accent}44` }}
            onPointerDown={steer}
            onPointerMove={steer}
            onPointerLeave={() => { world.current.targetX = null }}
          >
            {Array.from({ length: GOOD_SLOTS }, (_, i) => <div key={`g${i}`} ref={(el) => { goodEls.current[i] = el }} className="ct-f" aria-hidden>{assetEmoji(catchItem)}</div>)}
            {Array.from({ length: BAD_SLOTS }, (_, i) => <div key={`b${i}`} ref={(el) => { badEls.current[i] = el }} className="ct-f" data-bad="true" aria-hidden>{assetEmoji(avoidItem)}</div>)}
            <div className="absolute inset-x-0 bottom-0 h-[9%]" style={{ background: 'linear-gradient(180deg, transparent, rgba(255,255,255,.55))' }} aria-hidden />
            <div ref={sleighRef} className="ct-sleigh" data-stun={stunned} aria-hidden>🛷</div>
          </div>
        </div>
      </ActionFrame>
      <Popup text={popup.text} color={popup.color} k={popup.k} />
    </PaperStage>
  )
}
