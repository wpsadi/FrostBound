'use client'
/**
 * VillageGuide — Wick the lantern-sprite, a first-minute companion for brand-new players.
 *
 * Floats at the left edge once the storybook, cutscenes and Day intro are gone, and teaches ONE thing
 * at a time, only when it matters (see ./steps.ts): move → today's nearest station → villagers (when
 * you're standing by one) → snowballs → the bonfire vote (when it opens). Each lesson finishes by
 * actually doing it (watched through the store, `me.p` and key presses), earns a proud little hop,
 * a sparkle and a chime, then Wick dozes a moment before the next one.
 *
 * Tips are ONE short line + at most one action (see ./lines.tsx). Pointing: the 2D engine lights a
 * pulsing beacon on the target (`fb:beacon` {x,z} | null), a firefly orbits the lantern towards it, and
 * when it's off-screen a glowing chevron sits on the screen edge (positions via `fb:project`).
 * "Take me there" (and the chevron) use `fb:walkto` `{ x, z, kind?, id? }` — the engine A*-paths there
 * (components/world2d/pathfind.ts) and opens the station on arrival.
 *
 * Wick lives in a reserved zone at the left edge, mid-height, sized by `--fb-guide-w` / `--fb-guide-h`
 * on :root (the HUD keeps that zone clear), and hides whenever any panel, dialog, cutscene, ceremony,
 * daily card or photo mode is up — it never sits on top of anything.
 *
 * Remembered per user in localStorage (`fb.guide.v1.<userId>`), so it never repeats; "Skip the guide"
 * retires Wick for good. Honours reduced motion (components/ui/a11y.ts). No backdrop-filter.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useGame, me, players } from '@/lib/store'
import { PLAZA } from '@/components/three/world/layout'
import { stationEmoji, stationStatus, stationsOf } from '@/components/world2d/interact'
import { sfx } from '@/lib/audio/sfx'
import { burst } from '@/components/ui/burst'
import { prefersReducedMotion } from '@/components/ui/a11y'
import { useTouch } from '../mobile/media'
import { useCeremony } from '../ceremony/store'
import { useDaily } from '../daily/store'
import { STEPS, chooseStep, dayIntroSeen, loadSave, pick, writeSave, type GuideSave, type StepId } from './steps'
import { FAREWELL, PRAISE, SKIPPED, card } from './lines'
import { Wick, WICK_CSS, type WickMood } from './Wick'
import { useT } from '@/lib/i18n/client'

type Station = { id: string; title: string; emoji: string; x: number; z: number }
type Env = {
  ready: boolean
  moved: boolean
  station: Station | null
  stationsDone: number
  friend: string | null
  npc: string | null
  calm: boolean
  /** something else owns the screen (dialog, cutscene, ceremony, daily card, photo mode) */
  covered: boolean
}
const ENV0: Env = { ready: false, moved: false, station: null, stationsDone: 0, friend: null, npc: null, calm: false, covered: false }
const sameEnv = (a: Env, b: Env) =>
  a.ready === b.ready && a.moved === b.moved && a.station?.id === b.station?.id && a.stationsDone === b.stationsDone &&
  a.friend === b.friend && a.npc === b.npc && a.calm === b.calm && a.covered === b.covered

/** Wick's reserved zone (left edge, mid-height). The HUD reads these to keep it clear. */
const ZONE_CSS = `
:root { --fb-guide-w: 21rem; --fb-guide-h: 6rem; }
@media (orientation: landscape) and (max-height: 500px) { :root { --fb-guide-w: 17rem; --fb-guide-h: 4.5rem; } }
@media (max-width: 640px) and (orientation: portrait) { :root { --fb-guide-w: min(19rem, calc(100vw - 1.5rem)); --fb-guide-h: 5.5rem; } }
.fb-guide-zone { position: absolute; left: max(env(safe-area-inset-left), 0.75rem); top: calc(50% - var(--fb-guide-h) / 2);
  width: var(--fb-guide-w); height: var(--fb-guide-h); display: flex; align-items: center; gap: .5rem; pointer-events: none; }
`

/** Anything else on screen that Wick must never cover. */
function screenCovered(): boolean {
  const g = useGame.getState()
  if (g.panel || g.cutscenes.length) return true
  if (useCeremony.getState().stage) return true
  const d = useDaily.getState()
  if (d.recapOpen || d.cardOpen) return true
  const root = document.documentElement.dataset
  if (root.cinema || root.photo) return true
  return !!document.querySelector('[role="dialog"]:not([data-wick]), [aria-modal="true"]')
}

type Target = { x: number; z: number; kind?: string; id?: string } | null

const SETTLE_MS = 1400 // breathe a moment after the last overlay closes
const PRAISE_MS = 2800
const REST_MS = 2600
const NPC_STEADY_MS = 700 // don't nag about every villager you merely jog past
const NPC_GRACE_MS = 1500

const isTyping = () => {
  const el = document.activeElement as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
}

export function VillageGuide() {
  const uid = useGame((s) => s.user?.id ?? 0)
  const status = useGame((s) => s.room?.status)
  return (
    <>
      <style>{ZONE_CSS}</style>
      {uid && status === 'playing' ? <Guide key={uid} uid={uid} /> : null}
    </>
  )
}

function Guide({ uid }: { uid: number }) {
  const tr = useT()
  const [save, setSave] = useState<GuideSave>(() => loadSave(uid))
  const [env, setEnv] = useState<Env>(ENV0)
  const [praise, setPraise] = useState<{ id: StepId; line: string } | null>(null)
  const [resting, setResting] = useState(false)
  const [hushed, setHushed] = useState<StepId | null>(null)
  const [leaving, setLeaving] = useState(false)
  const touch = useTouch()

  const panelKind = useGame((s) => s.panel?.kind ?? null)
  const phase = useGame((s) => s.room?.phase)
  const spooky = useGame((s) => s.room?.way.theme === 'dark')
  const voted = useGame((s) => {
    const r = s.room
    return !!r && !!r.votes?.[String(r.day)]?.[r.you.username]
  })

  const done = useMemo(() => new Set(save.done), [save.done])
  const retired = save.skipped || save.bye

  useEffect(() => { writeSave(uid, save) }, [uid, save])

  // ── the senses: a cheap 300 ms poll of things that don't live in React state ─────────────
  const readySince = useRef<number | null>(null)
  const start = useRef<[number, number] | null>(null)
  const npcSince = useRef<number | null>(null)
  const npcSeen = useRef<{ name: string; at: number } | null>(null)
  useEffect(() => {
    if (retired) return
    const tick = () => {
      const g = useGame.getState()
      const r = g.room
      const now = performance.now()
      const ok = !!r && r.status === 'playing' && !g.cutscenes.length && !document.documentElement.dataset.cinema && dayIntroSeen(r.code, r.day, r.phase)
      if (!ok) readySince.current = null
      else readySince.current ??= now
      const ready = ok && now - (readySince.current ?? now) > SETTLE_MS
      if (ready && !start.current) start.current = [me.p[0], me.p[2]]
      const moved = !!start.current && Math.hypot(me.p[0] - start.current[0], me.p[2] - start.current[1]) > 2.5

      let station: Station | null = null
      let stationsDone = 0
      let friend: string | null = null
      if (r) {
        let best = Infinity
        for (const s of stationsOf(r)) {
          const st = stationStatus(r, s.a.id)
          if (st === 'done') stationsDone++
          if (st !== 'open' && st !== 'failed') continue
          const d = Math.hypot(s.pos[0] - me.p[0], s.pos[2] - me.p[2])
          if (d < best) { best = d; station = { id: s.a.id, title: s.a.title, emoji: stationEmoji(s.a), x: s.pos[0], z: s.pos[2] } }
        }
        let fBest = Infinity
        for (const p of players.map.values()) {
          if (p.u === r.you.username) continue
          if (!r.members.some((m) => m.username === p.u && m.online)) continue
          const d = Math.hypot(p.p[0] - me.p[0], p.p[2] - me.p[2])
          if (d < fBest) { fBest = d; friend = p.u }
        }
      }

      // a villager counts once you've lingered by them; stays "near" briefly after you step off
      const nb = g.nearby
      if (nb?.kind === 'npc') {
        npcSince.current ??= now
        if (now - npcSince.current > NPC_STEADY_MS) npcSeen.current = { name: nb.label.replace(/^Talk to\s+/i, ''), at: now }
      } else npcSince.current = null
      if (nb?.kind === 'npc' && npcSeen.current) npcSeen.current.at = now
      const npc = npcSeen.current && now - npcSeen.current.at < NPC_GRACE_MS ? npcSeen.current.name : null

      const next: Env = { ready, moved, station, stationsDone, friend, npc, calm: prefersReducedMotion(), covered: screenCovered() }
      setEnv((prev) => (sameEnv(prev, next) ? prev : next))
    }
    tick()
    const t = setInterval(tick, 300)
    return () => clearInterval(t)
  }, [retired])

  // ── what's being taught right now ────────────────────────────────────────────────────────
  const rel: Record<StepId, boolean> = {
    move: true,
    station: phase === 'activities' && !!env.station,
    villager: !!env.npc,
    snowball: done.has('move') && (done.has('station') || !(phase === 'activities' && env.station)),
    bonfire: phase === 'vote' && !voted,
  }
  const step = chooseStep(done, rel)
  const allDone = STEPS.every((s) => done.has(s))
  const ceremony = useCeremony((s) => !!s.stage)
  const daily = useDaily((s) => s.recapOpen || s.cardOpen)
  const covered = ceremony || daily || env.covered
  const visible = env.ready && !panelKind && !covered && !retired
  const teaching = visible && !praise && !resting && !leaving && !allDone && step && hushed !== step ? step : null
  const shownRef = useRef<StepId | null>(null)
  useEffect(() => { if (teaching) shownRef.current = teaching }, [teaching]) // declared before the finishers: runs first

  // ── finishing a lesson = doing the thing ─────────────────────────────────────────────────
  const finish = useCallback((id: StepId) => {
    setSave((s) => (s.done.includes(id) || s.skipped ? s : { ...s, done: [...s.done, id] }))
    // only celebrate what Wick was actually teaching; things you worked out yourself are just ticked off
    if (shownRef.current === id) { setPraise({ id, line: pick(PRAISE[id]) }); shownRef.current = null }
  }, [])
  useEffect(() => { if (env.moved) finish('move') }, [env.moved, finish])
  useEffect(() => {
    if (panelKind === 'activity') finish('station')
    else if (panelKind === 'npc') finish('villager')
    else if (panelKind === 'vote') finish('bonfire')
  }, [panelKind, finish])
  useEffect(() => { if (voted) finish('bonfire') }, [voted, finish])
  useEffect(() => {
    if (retired || done.has('snowball')) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' || isTyping() || useGame.getState().panel) return
      if (start.current) finish('snowball')
    }
    // right-clicks and anything else: our own snowball echoing back from the server
    const unsub = useGame.subscribe((s, prev) => {
      if (s.snowballs === prev.snowballs || !start.current) return
      const mine = s.room?.you.username
      const fresh = s.snowballs.filter((b) => !prev.snowballs.includes(b))
      if (fresh.some((b) => b.u === mine)) finish('snowball')
    })
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey); unsub() }
  }, [retired, done, finish])

  // ── praise → doze → next lesson ──────────────────────────────────────────────────────────
  const wickEl = useRef<HTMLButtonElement>(null)
  const praiseShown = visible && !!praise
  useEffect(() => {
    if (!praiseShown) return
    sfx.play('success', { volume: 0.4 })
    burst(wickEl.current, { glyphs: ['✦', '✧', '❄', '★'], count: 12, spread: 60, colors: ['#fff7e0', '#ffd68a', '#ffe9a8', '#bfe9ff'] })
    const t = setTimeout(() => { setPraise(null); setResting(true) }, PRAISE_MS)
    return () => clearTimeout(t)
  }, [praiseShown])
  useEffect(() => {
    if (!resting) return
    const t = setTimeout(() => setResting(false), REST_MS)
    return () => clearTimeout(t)
  }, [resting])
  useEffect(() => { if (hushed && hushed !== step) setHushed(null) }, [hushed, step])

  // a new card: a soft chime and a few words in Wick's little voice
  const cardInfo = teaching
    ? card(teaching, { touch, spooky, first: teaching === 'move' && done.size === 0, station: env.station, npc: env.npc, friend: env.friend })
    : null
  const say = cardInfo?.say
  useEffect(() => {
    if (!teaching || !say) return
    sfx.play('chime', { volume: 0.3 })
    const t = setTimeout(() => sfx.voice('Wick the lantern', 'bird', { text: say, mood: 'happy', volume: 0.45 }), 180)
    return () => clearTimeout(t)
  }, [teaching, say])

  // farewell once everything's learned
  const farewell = visible && allDone && !praise && !resting
  useEffect(() => {
    if (!farewell) return
    sfx.play('magic', { volume: 0.35 })
    const t = setTimeout(() => setSave((s) => ({ ...s, bye: true })), 9000)
    return () => clearTimeout(t)
  }, [farewell])
  useEffect(() => {
    if (!leaving) return
    const t = setTimeout(() => { setLeaving(false); setSave((s) => ({ ...s, skipped: true })) }, 2400)
    return () => clearTimeout(t)
  }, [leaving])

  // ── pointing: world beacon + firefly needle + edge chevron, driven by rAF (no re-renders) ──
  const target = useRef<() => Target>(() => null)
  const station = env.station, friend = env.friend
  useEffect(() => { target.current = () => targetFor(teaching, station, friend) }, [teaching, station, friend])
  const needle = useRef<HTMLSpanElement>(null)
  const arrow = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!teaching) return
    let raf = 0
    let lit: { x: number; z: number } | null = null
    const beacon = (t: Target) => {
      if (!t) { if (lit) { lit = null; window.dispatchEvent(new CustomEvent('fb:beacon', { detail: null })) } return }
      if (lit && Math.abs(lit.x - t.x) < 0.05 && Math.abs(lit.z - t.z) < 0.05) return
      lit = { x: t.x, z: t.z }
      window.dispatchEvent(new CustomEvent('fb:beacon', { detail: lit }))
    }
    const hide = () => { const a = arrow.current; if (a) { a.style.opacity = '0'; a.style.pointerEvents = 'none' } }
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const t = target.current()
      beacon(t)
      if (!t) { hide(); return }
      const W = window.innerWidth, H = window.innerHeight
      // where is it on screen? (the engine knows its camera; fall back to "player at centre")
      let px = W / 2 + (t.x - me.p[0]) * 60, py = H / 2 + (t.z - me.p[2]) * 60
      let ox = W / 2, oy = H / 2
      window.dispatchEvent(new CustomEvent('fb:project', {
        detail: { pts: [[t.x, t.z], [me.p[0], me.p[2]]], resolve: (out: [number, number][] | null) => { if (out) { [px, py] = out[0]!; [ox, oy] = out[1]! } } },
      }))
      const ang = Math.atan2(py - oy, px - ox)
      if (needle.current) needle.current.style.transform = `rotate(${ang}rad)`
      const a = arrow.current
      if (!a) return
      // inset box the chevron lives on: clear of the top bars and the bottom dock
      const small = Math.min(W, H) < 500
      const mx = small ? 44 : 64, top = small ? 56 : 96, bottom = small ? 56 : 104
      const inside = px > mx && px < W - mx && py > top && py < H - bottom
      if (inside) { hide(); return }
      // walk from the screen centre towards the target until we hit the inset box
      const cx = W / 2, cy = (top + H - bottom) / 2
      const ux = px - cx, uy = py - cy
      const k = Math.min(
        ux > 0 ? (W - mx - cx) / ux : ux < 0 ? (mx - cx) / ux : Infinity,
        uy > 0 ? (H - bottom - cy) / uy : uy < 0 ? (top - cy) / uy : Infinity,
      )
      const ex = cx + ux * k, ey = cy + uy * k
      a.style.transform = `translate(${ex}px, ${ey}px) translate(-50%, -50%)`
      const chev = a.firstElementChild as HTMLElement | null
      if (chev) chev.style.rotate = `${Math.atan2(uy, ux)}rad`
      a.style.opacity = '1'
      a.style.pointerEvents = 'auto'
    }
    loop()
    return () => { cancelAnimationFrame(raf); beacon(null); hide() }
  }, [teaching])

  const walk = () => {
    const t = target.current()
    if (!t) return
    sfx.play('whoosh', { volume: 0.3 })
    window.dispatchEvent(new CustomEvent('fb:walkto', { detail: t }))
  }
  const skip = () => { sfx.play('close', { volume: 0.4 }); setLeaving(true) }
  const hush = () => { if (teaching) { sfx.play('pop', { volume: 0.3 }); setHushed(teaching) } }
  const wake = () => {
    if (hushed) { sfx.play('pop', { volume: 0.3 }); setHushed(null); return }
    sfx.note(4 + Math.floor(Math.random() * 3), 'chimes', 0.5)
    burst(wickEl.current, { glyphs: ['✦', '✧'], count: 5, spread: 30 })
  }

  // ── render ───────────────────────────────────────────────────────────────────────────────
  if (retired && !leaving) return null
  const showWick = visible && (!!teaching || !!praise || resting || farewell || leaving || hushed === step)
  if (!showWick) return null
  const mood: WickMood = praise || farewell ? 'proud' : resting || hushed ? 'sleepy' : 'chat'
  const hasTarget = !!targetFor(teaching, env.station, env.friend)
  const bubble = leaving ? SKIPPED : praise ? praise.line : farewell ? FAREWELL : null

  return (
    <>
      <style>{WICK_CSS}</style>
      <div className={`fb-guide-zone z-20 ${env.calm ? 'fb-guide-calm' : ''}`} data-wick>
        <button
          ref={wickEl}
          type="button"
          onClick={wake}
          aria-label={hushed ? 'Wake Wick the lantern guide' : 'Wick, your lantern guide'}
          className="pointer-events-auto relative shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--glow)]"
        >
          <Wick mood={mood} calm={env.calm} needleRef={needle} needleOn={hasTarget} />
          {hushed && (
            <span aria-hidden className="absolute -top-1 -right-1 grid size-5 place-items-center motion-safe:animate-pulse rounded-full bg-[var(--wax)] text-[11px] font-black text-[var(--wax-text)] shadow-[0_0_10px_var(--glow)]">!</span>
          )}
        </button>

        {hushed && !teaching && !bubble ? (
          <button type="button" onClick={skip} className="pointer-events-auto rounded-full bg-black/35 px-2 py-0.5 text-[11px] text-white/85 underline decoration-dotted underline-offset-2 hover:text-white">
            tips off
          </button>
        ) : (teaching && cardInfo) || bubble ? (
          <div
            key={leaving ? 'bye' : praise ? `p-${praise.id}` : farewell ? 'fare' : teaching ?? ''}
            role="status"
            aria-live="polite"
            className="fb-guide-card paper pointer-events-auto relative flex max-h-full min-w-0 items-center gap-2 py-2 pr-1.5 pl-3 text-[13.5px] leading-snug phone-l:py-1 phone-l:pl-2 phone-l:text-[11.5px]"
          >
            {/* the speech-bubble tail, pointing back at the lantern */}
            <span aria-hidden className="absolute top-1/2 -left-[7px] size-3.5 -translate-y-1/2 rotate-45 bg-[var(--paper)] shadow-[-2px_2px_2px_-1px_rgba(0,0,0,.25)]" />
            {bubble ? (
              <p className="relative pr-1.5 font-display font-bold italic">{bubble}</p>
            ) : cardInfo ? (
              <>
                <p className="relative min-w-0 flex-1">{cardInfo.line}</p>
                {cardInfo.cta && hasTarget && (
                  <button type="button" onClick={walk} className="btn-ember relative shrink-0 rounded-lg px-2.5 py-1 text-xs font-bold whitespace-nowrap phone-l:px-2 phone-l:py-0.5 phone-l:text-[11px]">
                    {cardInfo.cta} <span aria-hidden>→</span>
                  </button>
                )}
                <button type="button" onClick={hush} aria-label={tr('a11y.hideTip')} title={tr('a11y.hideTipTitle')} className="relative grid size-6 shrink-0 place-items-center self-start rounded-full text-xs font-black opacity-50 hover:bg-black/10 hover:opacity-100">✕</button>
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* off-screen target: a big glowing chevron pinned to the screen edge (tap = take me there) */}
      {teaching && hasTarget && (
        <button
          ref={arrow}
          type="button"
          onClick={walk}
          aria-label={tr('a11y.walkToward')}
          tabIndex={-1}
          className={`fb-guide-arrow absolute top-0 left-0 z-20 grid size-16 place-items-center rounded-full transition-opacity duration-200 phone-l:size-12 ${env.calm ? 'fb-guide-calm' : ''}`}
          style={{ opacity: 0, pointerEvents: 'none' }}
        >
          <span className="grid size-full place-items-center">
            <span className="fb-guide-arrow-core grid size-full place-items-center rounded-full">
              <svg viewBox="0 0 24 24" className="size-9 phone-l:size-7" aria-hidden>
                <path d="M7 3.5 L17.5 12 L7 20.5" fill="none" stroke="var(--glow)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" opacity=".55" />
                <path d="M7 3.5 L17.5 12 L7 20.5" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          </span>
          {env.station && teaching === 'station' && (
            <span aria-hidden className="pointer-events-none absolute -bottom-1 left-1/2 -translate-x-1/2 text-base drop-shadow-[0_1px_2px_rgba(0,0,0,.6)] phone-l:text-sm">{env.station.emoji}</span>
          )}
        </button>
      )}
    </>
  )
}

/** Where Wick is pointing (world units). Friends are read live from `players`. */
function targetFor(step: StepId | null, station: Station | null, friend: string | null): Target {
  if (step === 'station' && station) return { x: station.x, z: station.z, kind: 'activity', id: station.id }
  if (step === 'bonfire') return { x: PLAZA.voteCircle[0], z: PLAZA.voteCircle[2], kind: 'vote', id: 'vote' }
  if (step === 'snowball' && friend) {
    const p = players.map.get(friend)
    return p ? { x: p.p[0], z: p.p[2] } : null
  }
  return null
}
