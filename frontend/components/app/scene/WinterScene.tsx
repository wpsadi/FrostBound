'use client'
import { useEffect, useRef } from 'react'
import s from './scene.module.css'
import { Snowfall } from './Snowfall'
import { mulberry32, useReducedMotion } from './util'

/**
 * A layered papercut winter village (pure SVG + one canvas-2D snowfall).
 * No three.js: this is the login → lobby backdrop and must stay featherweight.
 * Palette follows <html data-theme>, so when the snow globe lands on a spooky tale the
 * whole village turns moonlit before you walk into the room.
 */

const W = 1600
const H = 900

// ---------- geometry (computed once, deterministic for SSR) ----------
function ridge(seed: number, base: number, amp: number, freq: number) {
  const r = mulberry32(seed)
  const p1 = r() * 6, p2 = r() * 6, p3 = r() * 6
  return (x: number) => base + Math.sin(x * freq + p1) * amp + Math.sin(x * freq * 2.3 + p2) * amp * 0.45 + Math.sin(x * freq * 5.1 + p3) * amp * 0.12
}
function areaPath(f: (x: number) => number, step = 25) {
  let d = `M0 ${H} L0 ${f(0).toFixed(1)}`
  for (let x = step; x <= W; x += step) d += ` L${x} ${f(x).toFixed(1)}`
  return d + ` L${W} ${H} Z`
}
/** Three-tier pine + a snow cap on each tier. Returns [body, snow] path fragments. */
function pine(x: number, by: number, h: number, w: number): [string, string] {
  let body = `M${x - h * 0.025} ${by} h${h * 0.05} v${-h * 0.12} h${-h * 0.05} Z`
  let snow = ''
  for (let i = 0; i < 3; i++) {
    const a = by - h + i * h * 0.27
    const b = a + h * 0.44
    const hw = w * (0.3 + 0.22 * i)
    body += ` M${x} ${a} L${x + hw} ${b} L${x + hw * 0.35} ${b - h * 0.03} L${x - hw * 0.35} ${b - h * 0.03} L${x - hw} ${b} Z`
    const c = a + h * 0.13
    snow += ` M${x} ${a} L${x + hw * 0.34} ${c} L${x + hw * 0.12} ${c - h * 0.02} L${x - hw * 0.08} ${c + h * 0.012} L${x - hw * 0.34} ${c - h * 0.008} Z`
  }
  return [body, snow]
}
function forest(seed: number, f: (x: number) => number, n: number, hMin: number, hMax: number, skip?: (x: number) => boolean): [string, string] {
  const r = mulberry32(seed)
  let body = '', snow = ''
  for (let i = 0; i < n; i++) {
    const x = r() * W
    if (skip?.(x)) continue
    const h = hMin + r() * (hMax - hMin)
    const [b, sn] = pine(x, f(x) + h * 0.06, h, h * 0.62)
    body += b; snow += sn
  }
  return [body, snow]
}
function mountains(seed: number) {
  const r = mulberry32(seed)
  let d = `M0 ${H} L0 560`
  let caps = ''
  let x = 0
  while (x < W) {
    const peakX = x + 70 + r() * 90
    const peakY = 400 + r() * 130
    const endX = peakX + 70 + r() * 90
    const endY = 540 + r() * 50
    d += ` L${peakX.toFixed(0)} ${peakY.toFixed(0)} L${endX.toFixed(0)} ${endY.toFixed(0)}`
    // snow cap: a jagged little hat on the peak
    const cw = 34 + r() * 18
    const kL = (peakY + cw * ((endY - peakY) / (endX - peakX) + 0.5) * 0.8).toFixed(0)
    caps += ` M${peakX.toFixed(0)} ${peakY.toFixed(0)} L${(peakX + cw).toFixed(0)} ${kL} L${(peakX + cw * 0.45).toFixed(0)} ${(peakY + cw * 0.55).toFixed(0)} L${peakX.toFixed(0)} ${(peakY + cw * 0.85).toFixed(0)} L${(peakX - cw * 0.5).toFixed(0)} ${(peakY + cw * 0.6).toFixed(0)} L${(peakX - cw).toFixed(0)} ${(peakY + cw * 0.95).toFixed(0)} Z`
    x = endX
  }
  return { d: d + ` L${W} ${H} Z`, caps }
}

const midF = ridge(11, 655, 26, 0.004)
const vilF = ridge(23, 735, 18, 0.0032)
const nearF = ridge(37, 838, 22, 0.0045)
const MTN = mountains(5)
const MID_PATH = areaPath(midF)
const VIL_PATH = areaPath(vilF)
const NEAR_PATH = areaPath(nearF)
const MID_FOREST = forest(101, midF, 70, 30, 62)
const COTTAGE_X = [330, 520, 742, 1010, 1210]
const VIL_FOREST = forest(202, vilF, 26, 60, 110, (x) => COTTAGE_X.some((c) => Math.abs(c - x) < 95))
const NEAR_PINES: [string, string] = (() => {
  let b = '', sn = ''
  for (const [x, h] of [[40, 470], [150, 380], [260, 250], [1340, 260], [1460, 420], [1570, 500]] as const) {
    const [pb, ps] = pine(x, nearF(x) + 26, h, h * 0.6)
    b += pb; sn += ps
  }
  return [b, sn]
})()
const STARS = (() => {
  const r = mulberry32(77)
  return Array.from({ length: 56 }, () => ({ x: r() * W, y: r() * 420, rad: 0.6 + r() * 1.6, d: r() * 5 }))
})()

// ---------- pieces ----------
// Every piece is split in two: a static body (painted once into its parallax layer) and its
// animated lights / smoke, which live in a separate overlay layer (`.fx`). An animating SVG child
// re-rasters every tile it touches, and in the static layer those tiles are full of big forest
// paths; in the overlay they only contain a few circles.
const COTTAGE_W = 110, COTTAGE_H = 70
const cottageTf = (x: number, y: number, sc: number, flip?: boolean) => `translate(${x} ${y}) scale(${flip ? -sc : sc} ${sc})`

function Cottage({ x, y, s: sc, flip }: { x: number; y: number; s: number; flip?: boolean }) {
  const w = COTTAGE_W, h = COTTAGE_H
  return (
    <g transform={cottageTf(x, y, sc, flip)}>
      {/* chimney */}
      <rect className={s.vil} x={22} y={-h - 52} width={14} height={34} />
      <rect className={s.vilSnow} x={20} y={-h - 56} width={18} height={6} rx={3} />
      {/* body + roof */}
      <rect className={s.vil} x={-w / 2} y={-h} width={w} height={h + 4} />
      <path className={s.vil} d={`M${-w / 2 - 14} ${-h + 2} L0 ${-h - 50} L${w / 2 + 14} ${-h + 2} Z`} />
      <path className={s.vilSnow} d={`M${-w / 2 - 16} ${-h + 2} L0 ${-h - 53} L${w / 2 + 16} ${-h + 2} L${w / 2 + 4} ${-h - 2} Q${w / 4} ${-h - 14} ${w / 8} ${-h - 10} Q0 ${-h - 22} ${-w / 6} ${-h - 9} Q${-w / 3} ${-h - 15} ${-w / 2 - 4} ${-h - 1} Z`} />
    </g>
  )
}

/** chimney smoke + warm flickering windows of one cottage (overlay layer) */
function CottageLights({ x, y, s: sc, flip, i }: { x: number; y: number; s: number; flip?: boolean; i: number }) {
  const h = COTTAGE_H
  const delay = `${(i * 0.83) % 4}s`
  return (
    <g transform={cottageTf(x, y, sc, flip)}>
      {[0, 1, 2].map((k) => (
        <circle key={k} className={s.smoke} cx={29} cy={-h - 66} r={7} style={{ animationDelay: `${k * 2.3 + i * 0.7}s` }} />
      ))}
      <circle className={s.winGlow} cx={-24} cy={-h / 2} r={26} style={{ animationDelay: delay, opacity: 0.5 }} />
      <circle className={s.winGlow} cx={26} cy={-h / 2} r={26} style={{ animationDelay: delay, opacity: 0.5 }} />
      <rect className={s.win} x={-36} y={-h / 2 - 12} width={24} height={22} rx={3} style={{ animationDelay: delay }} />
      <rect className={s.win} x={14} y={-h / 2 - 12} width={24} height={22} rx={3} style={{ animationDelay: `${(i * 1.7) % 4}s` }} />
      <path className={s.mullion} d="M-24 -47 v22 M-36 -36 h24 M26 -47 v22 M14 -36 h24" fill="none" strokeWidth={2.5} />
      <circle className={s.win} cx={0} cy={-h - 24} r={6} style={{ animationDelay: delay }} />
    </g>
  )
}

const churchTf = (x: number, y: number) => `translate(${x} ${y}) scale(0.62)`
function Church({ x, y }: { x: number; y: number }) {
  return (
    <g transform={churchTf(x, y)}>
      <rect className={s.mid} x={-40} y={-80} width={80} height={84} />
      <path className={s.mid} d="M-50 -78 L0 -120 L50 -78 Z" />
      <rect className={s.mid} x={-14} y={-170} width={28} height={60} />
      <path className={s.mid} d="M-20 -168 L0 -230 L20 -168 Z" />
      <path className={s.midSnow} d="M-22 -168 L0 -232 L22 -168 L10 -174 L0 -160 L-10 -172 Z" />
    </g>
  )
}
function ChurchLights({ x, y }: { x: number; y: number }) {
  return (
    <g transform={churchTf(x, y)}>
      <rect className={s.win} x={-6} y={-150} width={12} height={18} rx={6} />
      <rect className={s.win} x={-10} y={-58} width={20} height={30} rx={10} style={{ animationDelay: '1.3s' }} />
    </g>
  )
}

/** stars split into a few groups; each group twinkles as one compositor-animated layer */
const STAR_GROUPS = [0, 1, 2, 3].map((g) => STARS.filter((_, i) => i % 4 === g))

const LAYERS = [
  { depth: 0.18, key: 'far' },
  { depth: 0.38, key: 'mid' },
  { depth: 0.62, key: 'vil' },
  { depth: 1, key: 'near' },
] as const

export function WinterScene() {
  const reduced = useReducedMotion()
  const refs = useRef<(HTMLDivElement | null)[]>([])

  // gentle pointer parallax — the village leans toward you
  useEffect(() => {
    if (reduced) return
    let tx = 0, ty = 0, cx = 0, cy = 0, raf = 0
    const tick = () => {
      cx += (tx - cx) * 0.06
      cy += (ty - cy) * 0.06
      refs.current.forEach((el, i) => {
        if (!el) return
        const d = LAYERS[i]!.depth * 22
        el.style.transform = `translate3d(${(-cx * d).toFixed(2)}px, ${(-cy * d * 0.35).toFixed(2)}px, 0)`
      })
      raf = Math.abs(tx - cx) + Math.abs(ty - cy) > 0.001 ? requestAnimationFrame(tick) : 0
    }
    const onMove = (e: PointerEvent) => {
      tx = e.clientX / window.innerWidth - 0.5
      ty = e.clientY / window.innerHeight - 0.5
      if (!raf) raf = requestAnimationFrame(tick)
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => { window.removeEventListener('pointermove', onMove); cancelAnimationFrame(raf) }
  }, [reduced])

  const setRef = (i: number) => (el: HTMLDivElement | null) => { refs.current[i] = el }
  const svgProps = { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'xMidYMax slice', 'aria-hidden': true } as const

  return (
    <div className={s.root} aria-hidden>
      {STAR_GROUPS.map((group, g) => (
        <div key={g} className={s.starGroup} style={{ animationDelay: `${-g * 1.35}s`, animationDuration: `${4.4 + g * 0.6}s` }}>
          <svg className="absolute inset-0 h-full w-full" {...svgProps} preserveAspectRatio="xMidYMin slice">
            {group.map((st, i) => <circle key={i} cx={st.x} cy={st.y} r={st.rad} />)}
          </svg>
        </div>
      ))}
      <div className={s.aurora}>
        <svg viewBox="0 0 1000 300" preserveAspectRatio="none">
          <defs>
            {/* the softness is baked into the layer once (an SVG filter rasterises with the content),
                instead of a CSS blur the compositor re-applies on every frame of the drift */}
            <filter id="fb-aur-blur" x="-10%" y="-40%" width="120%" height="180%">
              <feGaussianBlur stdDeviation="8 10" />
            </filter>
            <linearGradient id="fb-aur-a" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#7cf2c9" stopOpacity="0" />
              <stop offset="0.55" stopColor="#7cf2c9" stopOpacity="0.9" />
              <stop offset="1" stopColor="#b18cff" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="fb-aur-b" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#ff9ad5" stopOpacity="0" />
              <stop offset="0.6" stopColor="#9b8cff" stopOpacity="0.8" />
              <stop offset="1" stopColor="#5ee0ff" stopOpacity="0" />
            </linearGradient>
          </defs>
          <g filter="url(#fb-aur-blur)">
            <path d="M0 120 C 160 40, 300 200, 480 110 S 800 30, 1000 140 L1000 230 C 800 140, 640 260, 470 200 S 160 150, 0 220 Z" fill="url(#fb-aur-a)" />
            <path d="M80 60 C 260 10, 380 150, 560 70 S 860 0, 980 60 L980 120 C 840 70, 700 190, 540 130 S 240 80, 80 130 Z" fill="url(#fb-aur-b)" opacity="0.7" />
          </g>
        </svg>
      </div>
      <div className={s.moon} />
      <div className={s.shooting} />

      <div className={s.layer} ref={setRef(0)}>
        <svg {...svgProps}>
          <path className={s.far} d={MTN.d} />
          <path className={s.farHi} d={MTN.caps} />
        </svg>
      </div>
      <div className={s.layer} ref={setRef(1)}>
        <svg {...svgProps}>
          <path className={s.mid} d={MID_PATH} />
          <path className={s.mid} d={MID_FOREST[0]} />
          <path className={s.midSnow} d={MID_FOREST[1]} />
          <Church x={1390} y={midF(1390) + 4} />
        </svg>
        <div className={s.fx}>
          <svg {...svgProps}><ChurchLights x={1390} y={midF(1390) + 4} /></svg>
        </div>
      </div>
      <div className={s.layer} ref={setRef(2)}>
        <svg {...svgProps}>
          <path className={s.vil} d={VIL_PATH} />
          <path className={s.vil} d={VIL_FOREST[0]} />
          <path className={s.vilSnow} d={VIL_FOREST[1]} />
          {COTTAGE_X.map((x, i) => <Cottage key={x} x={x} y={vilF(x) + 6} s={i % 2 ? 0.8 : 0.95} flip={i % 2 === 1} />)}
        </svg>
        <div className={s.fx}>
          <svg {...svgProps}>
            {COTTAGE_X.map((x, i) => <CottageLights key={x} x={x} y={vilF(x) + 6} s={i % 2 ? 0.8 : 0.95} flip={i % 2 === 1} i={i} />)}
          </svg>
        </div>
      </div>
      <div className={s.layer} ref={setRef(3)}>
        <svg {...svgProps}>
          <path className={s.bankShade} d={areaPath((x) => nearF(x) - 8)} />
          <path className={s.bank} d={NEAR_PATH} />
          <path className={s.near} d={NEAR_PINES[0]} />
          <path className={s.nearSnow} d={NEAR_PINES[1]} />
          {/* little fence */}
          <g className={s.near}>
            {[300, 340, 380, 420, 460].map((x) => <rect key={x} x={x} y={nearF(x) - 34} width={9} height={40} rx={2} />)}
            <rect x={296} y={nearF(380) - 24} width={176} height={6} rx={2} />
          </g>
        </svg>
        <div className={s.fx}>
          <svg {...svgProps}>
            {/* lamppost on the path (drawn above the pines, as before; its glow flickers) */}
            <g transform={`translate(1230 ${nearF(1230) + 8})`}>
              <ellipse className={s.lamp} cx={0} cy={-150} rx={70} ry={70} />
              <rect className={s.near} x={-4} y={-150} width={8} height={152} />
              <rect className={s.near} x={-14} y={-176} width={28} height={30} rx={4} />
              <rect className={s.win} x={-9} y={-170} width={18} height={20} rx={2} />
              <path className={s.nearSnow} d="M-18 -176 Q0 -192 18 -176 Z" />
            </g>
          </svg>
        </div>
      </div>

      <Snowfall className={s.snow} reduced={reduced} />
      <div className={s.vignette} />
    </div>
  )
}
