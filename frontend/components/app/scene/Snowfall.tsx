'use client'
import { useEffect, useRef, useState } from 'react'

type Flake = { x: number; y: number; r: number; vy: number; ph: number; sw: number; z: number }

/**
 * Canvas-2D snowfall: ≤150 flakes, three depth layers, wind gusts that follow the pointer,
 * pauses when the tab is hidden, draws a single still frame under reduced motion.
 */
export function Snowfall({ className, reduced, max = 150 }: { className?: string; reduced: boolean; max?: number }) {
  // weak CPUs (≤4 cores) and reduced motion get compositor-only CSS snow instead of a per-frame canvas
  const [lite] = useState(() => typeof navigator !== 'undefined' && (navigator.hardwareConcurrency ?? 8) <= 4)
  if (lite || reduced) return <CssSnow className={className} still={reduced} />
  return <CanvasSnow className={className} reduced={reduced} max={max} />
}

/** Two tiled dot layers sliding down on the compositor (transform only, no repaint). */
function CssSnow({ className, still }: { className?: string; still: boolean }) {
  return (
    <div className={className} aria-hidden style={{ overflow: 'hidden', pointerEvents: 'none' }}>
      <style>{`
        @keyframes fb-snow-fall { from { transform: translate3d(0,-50%,0) } to { transform: translate3d(-40px,0,0) } }
        .fb-snow-l { position:absolute; left:0; right:-40px; top:0; height:200%; will-change:transform; animation: fb-snow-fall linear infinite; }
        .fb-snow-a { background-image: radial-gradient(circle, rgba(255,255,255,.85) 0 1.6px, transparent 2.2px), radial-gradient(circle, rgba(255,255,255,.6) 0 1.1px, transparent 1.7px); background-size: 140px 160px, 90px 110px; background-position: 0 0, 40px 60px; animation-duration: 22s; }
        .fb-snow-b { background-image: radial-gradient(circle, rgba(255,255,255,.95) 0 2.4px, transparent 3px); background-size: 230px 260px; background-position: 70px 30px; animation-duration: 13s; }
      `}</style>
      <div className="fb-snow-l fb-snow-a" style={still ? { animation: 'none', transform: 'translate3d(0,-25%,0)' } : undefined} />
      <div className="fb-snow-l fb-snow-b" style={still ? { animation: 'none', transform: 'translate3d(0,-25%,0)' } : undefined} />
    </div>
  )
}

function CanvasSnow({ className, reduced, max }: { className?: string; reduced: boolean; max: number }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const cv = ref.current
    const ctx = cv?.getContext('2d')
    if (!cv || !ctx) return
    let w = 0, h = 0, raf = 0, last = performance.now()
    let flakes: Flake[] = []
    let windTarget = 0, wind = 0
    let px = -999, py = -999
    // weak-device guard: if frames keep arriving slower than ~12 fps, settle into a still snowscape
    let slowFrames = 0, frames = 0, gaveUp = false

    const spawn = (anywhere: boolean): Flake => {
      const z = Math.random()
      return {
        x: Math.random() * w,
        y: anywhere ? Math.random() * h : -10 - Math.random() * 40,
        r: 0.8 + z * 2.6,
        vy: 18 + z * 46,
        ph: Math.random() * Math.PI * 2,
        sw: 6 + Math.random() * 18,
        z,
      }
    }
    const resize = () => {
      const dpr = 0.75 // soft dots: a sub-native canvas is invisible here and quarters the fill cost
      w = cv.clientWidth; h = cv.clientHeight
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const n = Math.min(max, Math.round((w * h) / 11000))
      if (flakes.length > n) flakes.length = n
      while (flakes.length < n) flakes.push(spawn(true))
    }
    const draw = () => {
      ctx.clearRect(0, 0, w, h)
      // three alpha buckets → three fills per frame instead of 150
      for (let b = 0; b < 3; b++) {
        ctx.beginPath()
        for (const f of flakes) {
          if (Math.min(2, Math.floor(f.z * 3)) !== b) continue
          ctx.moveTo(f.x + f.r, f.y)
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2)
        }
        ctx.fillStyle = `rgba(255,255,255,${0.45 + b * 0.22})`
        ctx.fill()
      }
    }
    const step = (now: number) => {
      if (now - last < 31) { raf = requestAnimationFrame(step); return } // ~30 fps is plenty for drifting snow
      const raw = now - last
      frames++
      if (frames > 10 && raw > 85) slowFrames++
      if (slowFrames > 20 && slowFrames > frames * 0.6) { gaveUp = true; raf = 0; draw(); return }
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      windTarget += (Math.sin(now / 5200) * 14 + Math.sin(now / 1700) * 5 - windTarget) * 0.02
      wind += (windTarget - wind) * 0.05
      for (const f of flakes) {
        f.ph += dt * 1.4
        f.y += f.vy * dt
        f.x += (Math.sin(f.ph) * f.sw * 0.6 + wind * (0.4 + f.z)) * dt
        // flakes politely swirl around your cursor
        const dx = f.x - px, dy = f.y - py
        const d2 = dx * dx + dy * dy
        if (d2 < 6400 && d2 > 1) { const k = (1 - d2 / 6400) * 60 * dt; const d = Math.sqrt(d2); f.x += (dx / d) * k; f.y += (dy / d) * k * 0.5 }
        if (f.y > h + 8) Object.assign(f, spawn(false))
        if (f.x > w + 10) f.x = -10
        else if (f.x < -10) f.x = w + 10
      }
      draw()
      raf = requestAnimationFrame(step)
    }
    const start = () => { if (!raf && !reduced && !gaveUp && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(step) } }
    const stop = () => { cancelAnimationFrame(raf); raf = 0 }
    const onVis = () => (document.hidden ? stop() : start())
    const onMove = (e: PointerEvent) => {
      const rect = cv.getBoundingClientRect()
      px = e.clientX - rect.left; py = e.clientY - rect.top
      windTarget += (e.movementX || 0) * 0.15
    }
    const onResize = () => { resize(); if (reduced) draw() }

    resize()
    draw()
    start()
    window.addEventListener('resize', onResize)
    document.addEventListener('visibilitychange', onVis)
    if (!reduced) window.addEventListener('pointermove', onMove, { passive: true })
    return () => {
      stop()
      window.removeEventListener('resize', onResize)
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('pointermove', onMove)
    }
  }, [reduced, max])

  return <canvas ref={ref} className={className} aria-hidden />
}
