'use client'
import { useEffect, useRef, useState } from 'react'
import { useT } from '@/lib/i18n/client'

/**
 * Floating virtual joystick: touch anywhere in the left thumb zone and the ring appears right under the
 * thumb. Drive = the same synthetic WASD/shift key events the fixed stick used, so the world engine is
 * untouched. Dead zone 22% of the radius; 8 directions (cos/sin split at 0.38); push to the rim to run.
 * The zone is its own element: it swallows the touch (no canvas tap-to-walk / camera peek under it) and
 * blocks scroll, zoom, text selection and the long-press menu. Taps elsewhere still walk as before.
 * Idle, a faint ghost ring marks the home spot (and the one-time "Move" flag teaches it).
 */
const key = (type: 'keydown' | 'keyup', k: string) => window.dispatchEvent(new KeyboardEvent(type, { key: k }))
const buzz = (ms: number) => { try { navigator.vibrate?.(ms) } catch { /* no haptics */ } }
const MOVED_KEY = 'fb.ctl.moved'
const R = 56 // ring radius in px (112 px diameter, matches --ctl-stick 7rem)
const DEAD = 0.22

export function FloatingStick() {
  const tr = useT()
  const zone = useRef<HTMLDivElement>(null)
  const held = useRef(new Set<string>())
  const id = useRef<number | null>(null)
  const [st, setSt] = useState<{ on: boolean; cx: number; cy: number; kx: number; ky: number; dirs: string }>({ on: false, cx: 0, cy: 0, kx: 0, ky: 0, dirs: '' })
  const [used, setUsed] = useState(() => { try { return window.localStorage.getItem(MOVED_KEY) === '1' } catch { return false } })

  const apply = (want: Set<string>) => {
    for (const k of held.current) if (!want.has(k)) key('keyup', k)
    for (const k of want) if (!held.current.has(k)) key('keydown', k)
    if (want.has('shift') && !held.current.has('shift')) buzz(8)
    else if (want.size && !held.current.size) buzz(4)
    held.current = want
  }
  const stop = () => {
    apply(new Set()); id.current = null
    setSt((s) => ({ ...s, on: false, kx: 0, ky: 0, dirs: '' }))
  }
  useEffect(() => {
    const clear = () => stop()
    window.addEventListener('blur', clear)
    return () => { window.removeEventListener('blur', clear); for (const k of held.current) key('keyup', k) }
  }, [])

  const drive = (cx: number, cy: number, px: number, py: number) => {
    let dx = px - cx, dy = py - cy
    const d = Math.hypot(dx, dy)
    if (d > R * 0.78) { dx = (dx / d) * R * 0.78; dy = (dy / d) * R * 0.78 }
    const want = new Set<string>()
    if (d > R * DEAD) {
      const a = Math.atan2(py - cy, px - cx), ux = Math.cos(a), uy = Math.sin(a)
      if (ux > 0.38) want.add('d'); else if (ux < -0.38) want.add('a')
      if (uy > 0.38) want.add('s'); else if (uy < -0.38) want.add('w')
      if (d > R * 0.86) want.add('shift')
    }
    apply(want)
    setSt({ on: true, cx, cy, kx: dx, ky: dy, dirs: [...want].sort().join('') })
  }

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (id.current !== null || e.pointerType === 'mouse') return
    const z = zone.current!.getBoundingClientRect()
    // keep the whole ring inside the zone so it never slides under a button
    const cx = Math.min(Math.max(e.clientX, z.left + R + 4), z.right - R - 4)
    const cy = Math.min(Math.max(e.clientY, z.top + R + 4), z.bottom - R - 4)
    id.current = e.pointerId
    e.currentTarget.setPointerCapture(e.pointerId)
    if (!used) { setUsed(true); try { window.localStorage.setItem(MOVED_KEY, '1') } catch { /* blocked */ } }
    buzz(5)
    drive(cx, cy, e.clientX, e.clientY)
  }
  const lit = (k: string) => st.dirs.includes(k)
  const running = lit('shift')
  const z = zone.current?.getBoundingClientRect()

  return (
    <div
      ref={zone}
      role="group"
      aria-label={tr('a11y.stickTouch')}
      data-coach="stick"
      data-run={running}
      className="fb-stick-zone pointer-events-auto absolute z-[19] touch-none select-none"
      style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none', WebkitTapHighlightColor: 'transparent' }}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={down}
      onPointerMove={(e) => { if (id.current === e.pointerId) drive(st.cx, st.cy, e.clientX, e.clientY) }}
      onPointerUp={(e) => { if (id.current === e.pointerId) stop() }}
      onPointerCancel={(e) => { if (id.current === e.pointerId) stop() }}
      onLostPointerCapture={(e) => { if (id.current === e.pointerId) stop() }}
    >
      {!st.on && (
        <div aria-hidden className={`fb-stick fb-stick-pos pointer-events-none absolute rounded-full opacity-60 ${used ? '' : 'fb-stick-idle'}`}>
          {!used && <span className="fb-stick-move">✥ Move</span>}
        </div>
      )}
      {st.on && z && (
        <div
          aria-hidden
          data-run={running}
          className="fb-stick pointer-events-none fixed rounded-full"
          style={{ left: st.cx - R, top: st.cy - R, width: R * 2, height: R * 2 }}
        >
          <svg viewBox="0 0 100 100" className="absolute inset-0 size-full">
            <circle cx="50" cy="50" r="47" className="fb-stick-ring" />
            <circle cx="50" cy="50" r="41" fill="none" stroke="var(--rim)" strokeOpacity=".35" strokeWidth="1" strokeDasharray="2 5" />
            {([['w', 0], ['d', 90], ['s', 180], ['a', 270]] as const).map(([k, rot]) => (
              <g key={k} transform={`rotate(${rot} 50 50)`}><path d="M50 6 l5 8 h-10z" className="fb-stick-tick" data-on={lit(k)} /></g>
            ))}
          </svg>
          {running && <span className="absolute inset-x-0 -top-5 text-center text-[10px] font-extrabold tracking-[.2em] text-candle uppercase [text-shadow:0_1px_3px_rgba(0,0,0,.8)]">run!</span>}
          <div
            className="absolute top-1/2 left-1/2 grid size-12 place-items-center rounded-full text-xl"
            style={{
              transform: `translate(calc(-50% + ${st.kx}px), calc(-50% + ${st.ky}px)) scale(1.08)`,
              background: 'radial-gradient(circle at 35% 30%, #ff8a8a, var(--berry, #b8323f) 60%, #6e1420)',
              boxShadow: running ? '0 0 0 2px var(--glow), 0 0 18px 2px var(--glow), inset 0 -3px 0 rgba(0,0,0,.25)' : '0 4px 10px rgba(0,0,0,.4), inset 0 -3px 0 rgba(0,0,0,.25), inset 0 2px 0 rgba(255,255,255,.35)',
            }}
          >🧤</div>
        </div>
      )}
    </div>
  )
}
