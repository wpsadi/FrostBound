'use client'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { sfx } from '@/lib/audio/lazy'
import s from './globe.module.css'
import { setTaleTheme, useReducedMotion } from './util'
import { useT } from '@/lib/i18n/client'

export type RevealedTale = { code: string; wayId?: number; title: string; tagline: string; setting: string; theme: 'light' | 'dark' }
type Phase = 'shake' | 'settle' | 'reveal' | 'error'

/**
 * "The snow globe chooses your tale…" — shakes while the server picks a random tale,
 * then the snow settles on the title, tagline, setting and a cosy candle / spooky moon.
 * ~1.2 s from the answer (the story book repeats the title right after), skippable (click / Enter / Esc). Calls onFinish(code) once.
 */
export function SnowGlobeReveal({ tale, error, onFinish, onRetry, onClose }: {
  tale: RevealedTale | null
  error: string | null
  onFinish: (code: string) => void
  onRetry: () => void
  onClose: () => void
}) {
  const t = useT()
  const reduced = useReducedMotion()
  const [phase, setPhase] = useState<Phase>('shake')
  const phaseRef = useRef<Phase>('shake')
  const started = useRef(0)
  const finished = useRef(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const HOLD = reduced ? 800 : 550

  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (phase !== 'shake') { setSlow(false); return }
    const t = window.setTimeout(() => setSlow(true), 4000)
    return () => clearTimeout(t)
  }, [phase])

  const go = (p: Phase) => { phaseRef.current = p; setPhase(p) }

  // on mount: start the clock + a whoosh
  useEffect(() => {
    started.current = performance.now()
    sfx.play('whoosh', { volume: 0.7 })
  }, [])

  // sleigh-bell jingle while it shakes
  useEffect(() => {
    if (phase !== 'shake' || reduced) return
    const jingle = window.setInterval(() => sfx.play('bell', { volume: 0.16, pitch: 1.4 + Math.random() * 0.5 }), 420)
    return () => clearInterval(jingle)
  }, [phase, reduced])

  // a fresh attempt (retry) resets the globe
  useEffect(() => {
    if (!tale && !error && phaseRef.current === 'error') { finished.current = false; started.current = performance.now(); go('shake') }
  }, [tale, error])

  useEffect(() => { if (error) { go('error'); sfx.play('fail') } }, [error])

  // the tale has arrived → land it after a minimum of shaking
  useEffect(() => {
    if (!tale) return
    const minShake = reduced ? 250 : 600
    const settleMs = reduced ? 0 : 400
    const wait = Math.max(0, minShake - (performance.now() - started.current))
    const timers: number[] = []
    timers.push(window.setTimeout(() => {
      go('settle')
      setTaleTheme(tale.theme)
      sfx.play('magic')
    }, wait))
    timers.push(window.setTimeout(() => { go('reveal'); sfx.play('chime') }, wait + settleMs))
    timers.push(window.setTimeout(() => finish(), wait + settleMs + HOLD))
    return () => timers.forEach(clearTimeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tale])

  function finish() {
    if (!tale || finished.current) return
    finished.current = true
    setTaleTheme(tale.theme)
    onFinish(tale.code)
  }
  const skip = () => { if (phaseRef.current !== 'error') finish() }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') { e.preventDefault(); if (phaseRef.current === 'error') { if (e.key === 'Escape') onClose() } else skip() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // swirling snow inside the glass. The globe itself is SVG + CSS (shakes from the very first frame);
  // the canvas (context, sizing, 90 flakes) only starts once that first frame has painted, so the
  // tap that opened the globe never pays for it.
  useEffect(() => {
    let raf = 0
    let stop = () => {}
    raf = requestAnimationFrame(() => { raf = requestAnimationFrame(() => { stop = startSnow() ?? stop }) })
    return () => { cancelAnimationFrame(raf); stop() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced])

  function startSnow(): (() => void) | undefined {
    const cv = canvasRef.current
    // willReadFrequently → a plain CPU canvas: no GPU-backed surface to allocate (that allocation is
    // what blocked the main thread for seconds when it ran inside the click). 90 dots don't need a GPU.
    const ctx = cv?.getContext('2d', { willReadFrequently: true })
    if (!cv || !ctx) return
    cv.dataset.live = '1' // the CSS flurry hands over to the canvas
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const size = cv.clientWidth
    cv.width = cv.height = Math.round(size * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const R = size / 2
    type P = { x: number; y: number; vx: number; vy: number; r: number; rest: boolean }
    const ps: P[] = Array.from({ length: 90 }, () => {
      const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * 0.85
      return { x: Math.cos(a) * d, y: Math.sin(a) * d, vx: 0, vy: 0, r: 0.8 + Math.random() * 1.8, rest: false }
    })
    let raf = 0, last = performance.now()
    const floor = (x: number) => Math.min(0.62, Math.sqrt(Math.max(0, 0.86 * 0.86 - x * x)))
    const loop = (now: number) => {
      const dt = Math.min(0.04, (now - last) / 1000)
      last = now
      const ph = phaseRef.current
      const swirl = ph === 'shake'
      for (const p of ps) {
        if (swirl) {
          p.rest = false
          // tangential swirl + jitter
          p.vx += (-p.y * 5.5 + (Math.random() - 0.5) * 6) * dt
          p.vy += (p.x * 5.5 + (Math.random() - 0.5) * 6 - 0.6) * dt
          p.vx *= 0.97; p.vy *= 0.97
        } else if (!p.rest) {
          p.vx *= 0.9; p.vy = p.vy * 0.92 + 0.5 * dt
          p.vx += Math.sin(now / 300 + p.r * 9) * 0.02 * dt
        }
        if (!p.rest) { p.x += p.vx * dt * 1.6; p.y += p.vy * dt * 1.6 }
        const d = Math.hypot(p.x, p.y)
        if (d > 0.88) { p.x *= 0.88 / d; p.y *= 0.88 / d; p.vx *= -0.4; p.vy *= -0.4 }
        if (!swirl && p.y >= floor(p.x)) { p.y = floor(p.x); p.rest = true }
      }
      ctx.clearRect(0, 0, size, size)
      ctx.beginPath()
      for (const p of ps) { const x = R + p.x * R, y = R + p.y * R; ctx.moveTo(x + p.r, y); ctx.arc(x, y, p.r, 0, Math.PI * 2) }
      ctx.fillStyle = 'rgba(255,255,255,0.92)'
      ctx.fill()
      raf = requestAnimationFrame(loop)
    }
    if (reduced) {
      for (const p of ps) p.y = Math.min(p.y, floor(p.x))
      loop(performance.now()); cancelAnimationFrame(raf)
    } else raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }

  const landed = phase === 'settle' || phase === 'reveal'
  const mood = landed && tale ? tale.theme : null
  const sky = mood === 'light' ? ['#2a2456', '#7a4a6e', '#e8a07c'] : mood === 'dark' ? ['#060714', '#1c1d45', '#3b6d78'] : ['#18204a', '#2f3a78', '#5d6aa8']
  const winColor = mood === 'dark' ? '#a6f7e6' : '#ffcf73'

  return (
    <div className={s.backdrop} onClick={skip} role="dialog" aria-modal="true" aria-label={t('lobby.globe.choosing')}>
      <div className={`${s.globeWrap} ${phase === 'shake' && !reduced ? s.shake : ''} ${landed ? s.land : ''}`}>
        <svg className={s.svg} viewBox="0 0 300 340" aria-hidden>
          <defs>
            <radialGradient id="fb-globe-sky" cx="50%" cy="30%" r="75%">
              <stop offset="0" style={{ stopColor: sky[0], transition: 'stop-color .8s' }} />
              <stop offset="0.6" style={{ stopColor: sky[1], transition: 'stop-color .8s' }} />
              <stop offset="1" style={{ stopColor: sky[2], transition: 'stop-color .8s' }} />
            </radialGradient>
            <linearGradient id="fb-globe-wood" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#8a5631" />
              <stop offset="1" stopColor="#4a2a18" />
            </linearGradient>
            <radialGradient id="fb-globe-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0" stopColor={mood === 'dark' ? '#9df5e2' : '#ffd68a'} stopOpacity="0.85" />
              <stop offset="1" stopColor={mood === 'dark' ? '#9df5e2' : '#ffd68a'} stopOpacity="0" />
            </radialGradient>
            <clipPath id="fb-globe-clip"><circle cx="150" cy="148" r="118" /></clipPath>
          </defs>
          <ellipse cx="150" cy="330" rx="110" ry="9" fill="rgba(0,0,0,0.45)" />
          {/* glass ball + tiny world */}
          <g clipPath="url(#fb-globe-clip)">
            <rect x="20" y="20" width="260" height="260" fill="url(#fb-globe-sky)" />
            {/* emblem: spooky moon */}
            <g className={`${s.emblem} ${mood === 'dark' ? s.emblemOn : ''}`}>
              <circle className={s.halo} cx="150" cy="92" r="46" fill="url(#fb-globe-glow)" />
              <path d="M163 66 A30 30 0 1 0 170 116 A24 24 0 1 1 163 66 Z" fill="#eef0ff" />
            </g>
            <path d="M30 250 Q90 206 150 222 Q210 204 270 246 L270 290 L30 290 Z" fill="#e7eefb" />
            <path d="M84 222 l16 -40 l16 40 Z M90 206 l10 -32 l10 32 Z" fill="#203a3a" />
            <path d="M93 194 l7 -20 l7 20 l-7 -4 Z" fill="#e7eefb" />
            <g transform="translate(150 218)">
              <rect x="-26" y="-34" width="52" height="36" fill="#3a2440" />
              <path d="M-34 -32 L0 -62 L34 -32 Z" fill="#3a2440" />
              <path d="M-36 -32 L0 -64 L36 -32 L24 -36 Q0 -44 -24 -36 Z" fill="#fbfdff" />
              <rect x="-17" y="-24" width="12" height="12" rx="2" fill={winColor} style={{ transition: 'fill .8s' }} />
              <rect x="5" y="-24" width="12" height="12" rx="2" fill={winColor} style={{ transition: 'fill .8s' }} />
            </g>
            {/* emblem: cosy candle */}
            <g className={`${s.emblem} ${mood === 'light' ? s.emblemOn : ''}`}>
              <circle className={s.halo} cx="208" cy="176" r="38" fill="url(#fb-globe-glow)" />
              <rect x="199" y="184" width="18" height="40" rx="3" fill="#fff4dc" />
              <path d="M199 190 h18" stroke="#c8323e" strokeWidth="4" />
              <path className={s.flame} d="M208 162 Q200 174 208 182 Q216 174 208 162 Z" fill="#ffb347" />
              <path d="M208 170 Q205 176 208 180 Q211 176 208 170 Z" fill="#fff3c4" />
            </g>
          </g>
          {/* glass rim + highlights */}
          <circle cx="150" cy="148" r="118" fill="none" stroke="rgba(220,235,255,0.55)" strokeWidth="3" />
          <path d="M70 92 A100 100 0 0 1 140 40" fill="none" stroke="rgba(255,255,255,0.7)" strokeWidth="7" strokeLinecap="round" />
          <path d="M228 210 A100 100 0 0 1 200 238" fill="none" stroke="rgba(255,255,255,0.3)" strokeWidth="4" strokeLinecap="round" />
          {/* walnut pedestal with a gold band */}
          <path d="M70 252 Q150 272 230 252 L248 316 Q150 334 52 316 Z" fill="url(#fb-globe-wood)" stroke="#2c170c" strokeWidth="2" />
          <path d="M64 276 Q150 296 236 276 L239 288 Q150 308 61 288 Z" fill="#e5b454" />
          <text x="150" y="294" textAnchor="middle" fontSize="9" letterSpacing="3" fill="#4a2a18" style={{ fontFamily: 'var(--font-sans)', fontWeight: 800 }}>FROSTBOUND</text>
        </svg>
        <canvas ref={canvasRef} className={s.canvas} aria-hidden />
        {/* CSS flurry: snow from the very first frame (compositor-only), until the canvas takes over */}
        <span className={s.flurry} aria-hidden />
        {phase === 'settle' && !reduced && <span className={s.burst} />}
      </div>

      <div className={s.text} aria-live="polite">
        {phase === 'error' ? (
          <div className={s.line}>
            <p className="font-display text-3xl text-frost">{t('lobby.globe.err')}</p>
            <p className="mt-2 text-frost/80">{error}</p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <button onClick={(e) => { e.stopPropagation(); sfx.play('click'); onRetry() }} className="btn-primary px-6 py-3 text-lg">{t('lobby.globe.retry')}</button>
              <button onClick={(e) => { e.stopPropagation(); sfx.play('close'); onClose() }} className="chip px-5 py-3 font-bold">{t('lobby.backToLobby')}</button>
            </div>
          </div>
        ) : phase === 'reveal' && tale ? (
          <div>
            <p className={`${s.line} text-xs font-bold tracking-[0.35em] text-frost/70 uppercase`}>{t('lobby.globe.yourTale')}</p>
            <h2 className={`${s.line} gilded mt-1 font-display text-4xl leading-tight sm:text-5xl`} style={{ animationDelay: '80ms' }}>{tale.title}</h2>
            <p className={`${s.line} mt-2 font-display text-lg text-frost/90 italic`} style={{ animationDelay: '200ms' }}>{tale.tagline}</p>
            <div className={`${s.line} mt-3 flex flex-wrap justify-center gap-2 text-sm`} style={{ animationDelay: '320ms' }}>
              <span className="chip px-3 py-1 font-semibold">📍 {tale.setting}</span>
              <span className="chip px-3 py-1 font-semibold">{tale.theme === 'dark' ? t('lobby.globe.spooky') : t('lobby.globe.cosy')}</span>
            </div>
            <div className={s.bar} style={{ '--hold': `${HOLD}ms` } as CSSProperties}><i /></div>
            <button onClick={(e) => { e.stopPropagation(); skip() }} className="mt-3 inline-flex min-h-11 min-w-[44px] items-center justify-center rounded-full px-6 text-base font-bold text-frost/85 underline-offset-4 hover:text-frost hover:underline">{t('lobby.globe.stepInside')}</button>
          </div>
        ) : (
          <div>
            <p className={`${s.dots} font-display text-2xl text-frost sm:text-3xl`}>{t('lobby.globe.choosing')}</p>
            <p className="mt-2 text-sm text-frost/60">{t('lobby.globe.swirling')}</p>
            {slow && <p className="mt-2 text-sm text-frost/70 italic" role="status">Still shaking… the flakes are taking their time to settle.</p>}
          </div>
        )}
      </div>
    </div>
  )
}
