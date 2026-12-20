'use client'
/**
 * Frostbound 2D village — drop-in replacement for <GameWorld/>.
 * Mount it client-only:  const World2D = dynamic(() => import('@/components/world2d/World2D').then(m => m.World2D), { ssr: false })
 * Reads the room / user / social state straight from the zustand store; no props needed.
 *
 * Start-up is deliberately lazy: creating the WebGL context and baking the village textures is
 * seconds of main-thread work on weak devices, so it must never compete with the story book.
 *   1. paint a light snowfield placeholder at once
 *   2. wait while a full-screen story overlay is unfolding (`<html data-cinema="opening">`,
 *      published by StoryOpening); once the book is readable (`reading`) or gone, go on
 *   3. wait for an idle slot (requestIdleCallback with a timeout, so it always starts)
 *   4. only then import + construct the Engine; neither PixiJS nor the WebGL canvas exist before
 *      this point (the lobby pre-warms the chunk in idle time, so the import is usually instant)
 */
import { useEffect, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
// type-only: the engine (and PixiJS with it) is fetched + evaluated lazily, once the coast is clear
import type { Engine } from './engine'
import { SnowChip } from './life/SnowChip'
import { FrolicHud } from './life/FrolicHud'
import { useT } from '@/lib/i18n/client'

const CINEMA_EVENT = 'fb:cinema' // mirrors CINEMA_EVENT in hud/story/StoryOpening.tsx

type IdleWin = Window & {
  requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number
  cancelIdleCallback?: (h: number) => void
}

/** Resolve-style scheduler: run `fn` once the story book is out of the way and the browser is idle. */
function whenClear(fn: () => void): () => void {
  const w = window as IdleWin
  let raf = 0
  let idle = 0
  let timer = 0
  let done = false
  // wait until the opening book is CLOSED: on weak GPUs WebGL setup starves the book's own frames.
  // A `data-cinema` with no book on screen is stale (an unmount that never cleaned up, a cached
  // HTML snapshot, another tab's script…): never let it hold the village back.
  const busy = () => {
    const root = document.documentElement
    if (!root.dataset.cinema) return false
    if (document.querySelector('[data-cinema-stage], .fbs-stage')) return true
    delete root.dataset.cinema
    return false
  }
  const fire = () => {
    if (done) return
    if (busy()) return // the cinema listener re-arms us
    done = true
    cleanup()
    fn()
  }
  const arm = () => {
    if (done || busy()) return
    if (idle || timer) return
    if (w.requestIdleCallback) idle = w.requestIdleCallback(() => { idle = 0; fire() }, { timeout: 400 })
    else timer = window.setTimeout(() => { timer = 0; fire() }, 300)
  }
  const onCinema = () => {
    if (busy()) {
      // a book started unfolding while we were waiting for idle time: stand down until it is readable
      if (idle) { w.cancelIdleCallback?.(idle); idle = 0 }
      if (timer) { clearTimeout(timer); timer = 0 }
      return
    }
    arm()
  }
  function cleanup() {
    cancelAnimationFrame(raf)
    if (idle) w.cancelIdleCallback?.(idle)
    if (timer) clearTimeout(timer)
    window.removeEventListener(CINEMA_EVENT, onCinema)
    clearInterval(poll)
  }
  window.addEventListener(CINEMA_EVENT, onCinema)
  // belt and braces: a missed `fb:cinema` event must never leave the village asleep
  const poll = window.setInterval(() => { if (!busy()) arm() }, 1000)
  // let the first frame (HUD + story book) paint before even looking for idle time
  raf = requestAnimationFrame(() => { raf = requestAnimationFrame(() => { raf = 0; arm() }) })
  return () => { done = true; cleanup() }
}

/** dev builds always; production only with `?w2d=…` / `?w2dTheme=…` in the URL or localStorage `fb.w2d.debug=1` */
function debugHook(): boolean {
  if (process.env.NODE_ENV !== 'production') return true
  try {
    const q = new URLSearchParams(window.location.search)
    return q.has('w2d') || q.has('w2dTheme') || window.localStorage.getItem('fb.w2d.debug') === '1'
  } catch { return false }
}

export function World2D({ className }: { className?: string }) {
  const tr = useT()
  const host = useRef<HTMLDivElement>(null)
  const ready = useGame((s) => !!s.room && !!s.user)
  const [failed, setFailed] = useState<string | null>(null)
  const [live, setLive] = useState(false)
  const [progress, setProgress] = useState(0)

  useEffect(() => {
    const el = host.current
    if (!el || !ready) return
    // one engine per mount; strict-mode double mount + HMR both go through this cleanup
    let engine: Engine | null = null
    let alive = true
    const fail = (e: unknown) => {
      if (!alive) return
      console.error('[world2d] init failed', e)
      setFailed('Your browser could not start the village renderer (WebGL). Try enabling hardware acceleration.')
    }
    const onHero = () => { if (alive) setLive(true) }
    const onProg = (e: Event) => { if (alive) setProgress((e as CustomEvent<{ progress: number }>).detail.progress) }
    el.addEventListener('world2d:hero', onHero)
    el.addEventListener('world2d:ready', onHero)
    el.addEventListener('world2d:progress', onProg)
    // never keep a loader over a village that is drawing, whatever happens to the events
    const failsafe = window.setTimeout(onHero, 120000)
    // fetch + evaluate the engine chunk (PixiJS) right away, in parallel with the story book / idle wait
    void import('./engine').catch(() => {})
    const cancel = whenClear(() => {
      import('./engine').then(({ Engine: E }) => {
        if (!alive) return
        const eng = new E(el)
        engine = eng
        if (process.env.NODE_ENV !== 'production') (window as unknown as { __w2d?: Engine }).__w2d = eng
        if (debugHook()) {
          (window as unknown as { __w2d?: Engine }).__w2d = eng;
          (window as unknown as { __w2dDebug?: unknown }).__w2dDebug = {
            force: (o: Parameters<Engine['debugForce']>[0]) => eng.debugForce(o),
            state: () => eng.debugState(),
          }
        }
        return eng.init().then(() => { /* the loader stays up until the first screenful is baked (world2d:hero) */ })
      }).catch(fail)
    })
    return () => {
      alive = false
      clearTimeout(failsafe)
      el.removeEventListener('world2d:hero', onHero)
      el.removeEventListener('world2d:ready', onHero)
      el.removeEventListener('world2d:progress', onProg)
      cancel()
      const w = window as unknown as { __w2dDebug?: unknown }
      if (w.__w2dDebug) delete w.__w2dDebug
      engine?.destroy()
      setLive(false)
    }
  }, [ready])

  return (
    <div ref={host} className={className ?? 'absolute inset-0 overflow-hidden'} aria-label={tr('a11y.villageMapRole')} role="application">
      {live && <SnowChip />}
      {live && <FrolicHud />}
      {!failed && <Placeholder gone={live} progress={progress} />}
      {failed && (
        <div className="flex h-full w-full items-center justify-center bg-gradient-to-b from-[#0b1530] to-[#070d1f] p-6 text-center text-white/80">
          <p className="max-w-md">{failed}</p>
        </div>
      )}
    </div>
  )
}

/**
 * Light snowfield shown until the village is drawn (same colour as the renderer's clear colour,
 * so the hand-off is seamless). CSS only: gradients + one compositor-animated shimmer.
 */
function Placeholder({ gone, progress }: { gone: boolean; progress: number }) {
  const [hidden, setHidden] = useState(false)
  useEffect(() => {
    if (!gone) { setHidden(false); return }
    const t = window.setTimeout(() => setHidden(true), 650)
    return () => clearTimeout(t)
  }, [gone])
  const [timedOut, setTimedOut] = useState(false)
  useEffect(() => { const t = window.setTimeout(() => setTimedOut(true), 12000); return () => clearTimeout(t) }, [])
  if (hidden) return null
  const fade = gone || timedOut
  return (
    <div
      aria-hidden
      className={`pointer-events-none fixed inset-0 z-[70] overflow-hidden transition-opacity duration-700 ${fade ? 'opacity-0' : 'opacity-100'}`}
      style={{
        background:
          'radial-gradient(40% 30% at 50% 55%, rgba(255,190,100,.28), transparent 70%),' +
          'linear-gradient(180deg, #0b1530 0%, #14224a 60%, #1d2f5c 100%)',
      }}
    >
      <style>{`
        @keyframes fb-w2d-sheen { from { transform: translateX(-60%) } to { transform: translateX(60%) } }
        @keyframes fb-w2d-breathe { 0%, 100% { opacity: .55 } 50% { opacity: .9 } }
        @media (prefers-reduced-motion: reduce) { .fb-w2d-anim { animation: none !important } }
      `}</style>
      {/* soft sunlight drifting across the snow */}
      <div
        className="fb-w2d-anim absolute inset-y-0 -left-1/2 w-[200%]"
        style={{
          background: 'linear-gradient(100deg, transparent 35%, rgba(255,214,150,.16) 50%, transparent 65%)',
          animation: 'fb-w2d-sheen 6s ease-in-out infinite alternate',
          willChange: 'transform',
        }}
      />
      <p
        className="fb-w2d-anim absolute inset-x-0 bottom-[18%] text-center font-display text-xl text-[#ffe2b0] italic"
        style={{ animation: 'fb-w2d-breathe 2.4s ease-in-out infinite' }}
      >
        Lighting the village…
      </p>
      <div aria-hidden className="absolute inset-x-0 bottom-[13%] mx-auto h-1.5 w-48 overflow-hidden rounded-full bg-white/15">
        <div className="h-full rounded-full transition-[width] duration-500 ease-out" style={{ width: `${Math.max(6, Math.round(progress * 100))}%`, background: 'linear-gradient(90deg,#ff9a56,#ffd48a,#fff1c9)', boxShadow: '0 0 12px 2px rgba(255,190,100,.55)' }} />
      </div>
    </div>
  )
}

export default World2D
