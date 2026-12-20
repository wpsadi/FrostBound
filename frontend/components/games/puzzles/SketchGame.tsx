'use client'
import { useFrame } from '@react-three/fiber'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
import * as THREE from 'three'
import type { EngineProps } from '@/components/games/types'
import { sfx } from '@/lib/audio/sfx'
import { PuzzleLabel } from '../ui/PuzzleLabel'
import { PuzzleStage, puzzlePalette, type PuzzlePalette } from '../ui/PuzzleStage'
import { BigButton, GlassPanel, PlayerDot, PresenceRow, PuzzleShell, ResultBanner } from '../ui/PuzzleKit'
import { CandleTimer, cssVars } from '../ui/Materials'
import { playerColor, useVerdict } from '../ui/puzzleUtils'
import { bounce, good, oops } from '../ui/juice'
import { prefersReducedMotion } from '@/components/ui/a11y'
import { useT } from '@/lib/i18n/client'

type Stroke = { c: string; w: number; p: number[]; t: number }
const RES = 512
const PAPER = '#fffaf0'
const COLORS = ['#1d1d1f', '#c0392b', '#e67e22', '#f1c40f', '#27ae60', '#2e86de', '#8e44ad', '#8b5a2b', '#ffffff']
const SIZES = [4, 9, 18]
const BASE_SECONDS = 60

function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke) {
  const p = s.p
  if (p.length < 2) return
  ctx.strokeStyle = s.c === 'eraser' ? PAPER : s.c
  ctx.fillStyle = ctx.strokeStyle
  ctx.lineWidth = s.w
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const k = RES / 1000
  if (p.length === 2) {
    ctx.beginPath()
    ctx.arc(p[0] * k, p[1] * k, s.w / 2, 0, Math.PI * 2)
    ctx.fill()
    return
  }
  ctx.beginPath()
  ctx.moveTo(p[0] * k, p[1] * k)
  for (let i = 2; i < p.length - 2; i += 2) {
    const mx = ((p[i] + p[i + 2]) / 2) * k
    const my = ((p[i + 1] + p[i + 3]) / 2) * k
    ctx.quadraticCurveTo(p[i] * k, p[i + 1] * k, mx, my)
  }
  ctx.lineTo(p[p.length - 2] * k, p[p.length - 1] * k)
  ctx.stroke()
}

/** Owl critic who reacts to the AI verdict. */
function Owl({ pal, mood, line, still }: { pal: PuzzlePalette; mood: 'idle' | 'happy' | 'sad'; line: string; still: boolean }) {
  const g = useRef<THREE.Group>(null)
  const lids = useRef<THREE.Group>(null)
  useFrame((s) => {
    const t = s.clock.elapsedTime
    const dance = mood === 'happy' && !still
    if (g.current) {
      g.current.rotation.z = Math.sin(t * 1.3) * 0.06 + (dance ? Math.sin(t * 9) * 0.1 : 0)
      g.current.position.y = 2.2 + (dance ? Math.abs(Math.sin(t * 6)) * 0.2 : mood === 'sad' ? -0.06 : 0)
      // the critic watches your cursor (on touch the "pointer" jumps to every tap — keep him composed)
      g.current.rotation.y = -0.4 + (still ? 0 : s.pointer.x * 0.3)
    }
    if (lids.current) lids.current.scale.y = Math.sin(t * 0.7) > 0.97 || mood === 'sad' ? 1 : 0.05
  })
  return (
    <group position={[4.2, 0, 0]}>
      <mesh position={[0, 1.05, 0]}>
        <cylinderGeometry args={[0.07, 0.09, 2.1, 8]} />
        <meshStandardMaterial color={pal.woodDark} />
      </mesh>
      <mesh position={[0, 2.1, 0]} rotation-z={Math.PI / 2}>
        <cylinderGeometry args={[0.05, 0.05, 0.9, 8]} />
        <meshStandardMaterial color={pal.wood} />
      </mesh>
      <group ref={g} position={[0, 2.2, 0]}>
        <mesh position={[0, 0.35, 0]} scale={[1, 1.2, 0.9]} castShadow>
          <sphereGeometry args={[0.32, 24, 24]} />
          <meshStandardMaterial color="#8b6a4a" roughness={0.9} />
        </mesh>
        <mesh position={[0, 0.3, 0.2]} scale={[0.8, 1, 0.5]}>
          <sphereGeometry args={[0.25, 20, 20]} />
          <meshStandardMaterial color="#e8d6b8" />
        </mesh>
        {[-0.12, 0.12].map((x) => (
          <group key={x} position={[x, 0.55, 0.24]}>
            <mesh>
              <sphereGeometry args={[0.1, 16, 16]} />
              <meshStandardMaterial color="#fff6d0" emissive="#ffcc55" emissiveIntensity={0.4} />
            </mesh>
            <mesh position={[0, 0, 0.08]}>
              <sphereGeometry args={[0.045, 10, 10]} />
              <meshStandardMaterial color="#111" />
            </mesh>
          </group>
        ))}
        <group ref={lids} position={[0, 0.6, 0.27]}>
          {[-0.12, 0.12].map((x) => (
            <mesh key={x} position={[x, 0, 0]}>
              <boxGeometry args={[0.22, 0.12, 0.05]} />
              <meshStandardMaterial color="#6e5236" />
            </mesh>
          ))}
        </group>
        <mesh position={[0, 0.44, 0.33]} rotation-x={Math.PI / 2}>
          <coneGeometry args={[0.04, 0.12, 8]} />
          <meshStandardMaterial color="#e0a030" />
        </mesh>
        {[-0.2, 0.2].map((x) => (
          <mesh key={x} position={[x, 0.82, 0]} rotation-z={-x * 2}>
            <coneGeometry args={[0.06, 0.18, 6]} />
            <meshStandardMaterial color="#8b6a4a" />
          </mesh>
        ))}
        {/* tiny beret: the owl is an art critic */}
        <mesh position={[0.05, 0.86, 0]} rotation-z={-0.25} scale={[1, 0.3, 1]}>
          <sphereGeometry args={[0.2, 16, 12]} />
          <meshStandardMaterial color={pal.accent} />
        </mesh>
      </group>
      <PuzzleLabel text={line} size={0.13} maxWidth={2.1} color={pal.ink} bg={pal.paper + 'f2'} border={pal.accent} tail position={[-0.3, 3.45, 0.2]} />
    </group>
  )
}

function Studio({ pal, dark }: { pal: PuzzlePalette; dark: boolean }) {
  const candle = useRef<THREE.PointLight>(null)
  useFrame((s) => {
    if (candle.current) candle.current.intensity = 6 + Math.sin(s.clock.elapsedTime * 12) * 1.2
  })
  return (
    <group>
      <mesh position={[0, 2.5, -2]} receiveShadow>
        <planeGeometry args={[20, 9]} />
        <meshStandardMaterial color={dark ? '#1e1838' : '#e8cfa8'} roughness={1} />
      </mesh>
      {/* window with moon & snow */}
      <group position={[-4.3, 3.1, -1.95]}>
        <mesh>
          <planeGeometry args={[1.8, 2.2]} />
          <meshBasicMaterial color={dark ? '#0d1a44' : '#bfe3ff'} />
        </mesh>
        <mesh position={[0.4, 0.5, 0.01]}>
          <circleGeometry args={[0.25, 24]} />
          <meshBasicMaterial color="#fff6d0" toneMapped={false} />
        </mesh>
        {[[0, 0, 0.02, 0.08, 2.3], [0, 0, 0.02, 1.9, 0.08]].map(([x, y, z, w, h], i) => (
          <mesh key={i} position={[x, y, z]}>
            <planeGeometry args={[w, h]} />
            <meshStandardMaterial color={pal.wood} />
          </mesh>
        ))}
      </group>
      {/* easel legs (canvas itself is the DOM overlay) */}
      {[-1, 1].map((sd) => (
        <mesh key={sd} position={[sd * 1.3, 1.6, -0.6]} rotation-z={sd * 0.12}>
          <boxGeometry args={[0.12, 3.6, 0.12]} />
          <meshStandardMaterial color={pal.wood} />
        </mesh>
      ))}
      <mesh position={[0, 0.5, -0.5]}>
        <boxGeometry args={[3, 0.12, 0.3]} />
        <meshStandardMaterial color={pal.wood} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[14, 40]} />
        <meshStandardMaterial color={dark ? '#191330' : '#b8865a'} />
      </mesh>
      {/* paint pots */}
      {['#c0392b', '#2e86de', '#f1c40f', '#27ae60'].map((c, i) => (
        <group key={c} position={[-3 + i * 0.4, 0.12, 1]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.15, 0.15, 0.24, 16]} />
            <meshStandardMaterial color="#ddd" />
          </mesh>
          <mesh position={[0, 0.121, 0]} rotation-x={-Math.PI / 2}>
            <circleGeometry args={[0.13, 16]} />
            <meshStandardMaterial color={c} emissive={c} emissiveIntensity={0.3} />
          </mesh>
        </group>
      ))}
      <pointLight ref={candle} position={[-2.5, 1, 1.2]} color="#ffb455" distance={6} />
    </group>
  )
}

export function SketchGame(props: EngineProps<'sketch'>) {
  const t = useT()
  const { activity, me, present, shared, patchShared, submit, busy, lastResult, theme, accent, perks } = props
  const d = activity.data
  const pal = puzzlePalette(theme, accent)
  const { win, fail, solved } = useVerdict(lastResult, busy)
  const still = useMemo(() => prefersReducedMotion() || (typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches), [])
  // fingers draw slower than mice: whoever starts the clock on a touch screen gets +50% time. The length is
  // stored with the start time so every friend sees the same countdown.
  const mySeconds = useMemo(() => {
    const coarse = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches
    return Math.round(BASE_SECONDS * (perks.scout ? 1.2 : 1) * (coarse ? 1.5 : 1))
  }, [perks.scout])
  const sharedSecs = shared.sketchSecs
  const seconds = typeof sharedSecs === 'number' && sharedSecs > 0 ? sharedSecs : mySeconds

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const [color, setColor] = useState(COLORS[0])
  const [size, setSize] = useState(SIZES[1])
  const drawing = useRef<{ key: string; stroke: Stroke; lastSent: number } | null>(null)
  const myCount = useRef(0)

  const strokes = useMemo(() => {
    const out: { key: string; by: string; s: Stroke }[] = []
    for (const [k, v] of Object.entries(shared)) {
      if (!k.startsWith('stroke:') || !v || typeof v !== 'object') continue
      const s = v as Stroke
      if (!Array.isArray(s.p)) continue
      out.push({ key: k, by: k.split(':')[1] ?? '', s })
    }
    return out.sort((a, b) => a.s.t - b.s.t)
  }, [shared])

  useEffect(() => {
    // keep my stroke counter ahead of anything I already drew (e.g. after a reload)
    for (const st of strokes) if (st.by === me) myCount.current = Math.max(myCount.current, Number(st.key.split(':')[2] ?? 0) + 1)
  }, [strokes, me])

  const start = typeof shared.sketchStart === 'number' ? (shared.sketchStart as number) : 0
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!start) return
    const id = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(id)
  }, [start])
  const left = start ? Math.max(0, seconds - (now - start) / 1000) : seconds
  const running = !!start && left > 0
  const timeUp = !!start && left <= 0
  const lastTick = useRef(99)
  useEffect(() => {
    const s = Math.ceil(left)
    if (running && s <= 10 && s !== lastTick.current) sfx.play('tick', { pitch: 1 + (10 - s) * 0.05 })
    if (timeUp && lastTick.current !== 0) sfx.play('bell')
    lastTick.current = timeUp ? 0 : s
  }, [left, running, timeUp])

  const redraw = useCallback(() => {
    const c = canvasRef.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    ctx.fillStyle = PAPER
    ctx.fillRect(0, 0, RES, RES)
    for (const st of strokes) if (st.key !== drawing.current?.key) drawStroke(ctx, st.s)
    if (drawing.current) drawStroke(ctx, drawing.current.stroke)
  }, [strokes])
  useEffect(() => redraw(), [redraw])

  const toPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return [Math.round(((e.clientX - r.left) / r.width) * 1000), Math.round(((e.clientY - r.top) / r.height) * 1000)] as const
  }
  const clamp1k = (v: number) => (v < 0 ? 0 : v > 1000 ? 1000 : v)
  const canDraw = running && !solved && !busy

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDraw) {
      // time's up / waiting on the owl: a soft "not now" instead of silently ignoring the touch
      if (start && !solved) oops(frameRef.current, { amount: 0.6 })
      return
    }
    // the shared canvas has a size budget (server caps shared state) — warn instead of silently losing ink
    const used = strokes.reduce((n, st) => n + st.s.p.length, 0)
    if (used > 22000 || strokes.length > 420) {
      oops(frameRef.current, { sound: 'fail', volume: 0.5 })
      useGame.getState().toast(t('toast.sketch.full'), 'bad')
      return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    const [x, y] = toPoint(e)
    const key = `stroke:${me}:${myCount.current++}`
    drawing.current = { key, stroke: { c: color, w: size, p: [x, y], t: Date.now() }, lastSent: 0 }
    sfx.play('pop', { volume: 0.25 })
    redraw()
  }
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const dr = drawing.current
    if (!dr) return
    // fast finger swipes deliver several samples per event — use them all so curves stay round on phones
    const r = e.currentTarget.getBoundingClientRect()
    const native = e.nativeEvent
    const evs = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : null
    const n = evs && evs.length ? evs.length : 1
    let added = 0
    let x = 0
    let y = 0
    for (let k = 0; k < n; k++) {
      const ev = evs && evs.length ? evs[k] : native
      x = clamp1k(Math.round(((ev.clientX - r.left) / r.width) * 1000))
      y = clamp1k(Math.round(((ev.clientY - r.top) / r.height) * 1000))
      const q = dr.stroke.p
      if ((q[q.length - 2] - x) ** 2 + (q[q.length - 1] - y) ** 2 < 36) continue
      q.push(x, y)
      added++
    }
    if (!added) return
    const p = dr.stroke.p
    if (p.length >= 240) {
      // long scribble → seal this segment and continue seamlessly in a fresh stroke (keeps patches small)
      patchShared({ [dr.key]: { ...dr.stroke, p: p.slice() } })
      dr.key = `stroke:${me}:${myCount.current++}`
      dr.stroke = { ...dr.stroke, p: [x, y], t: Date.now() }
      dr.lastSent = Date.now()
      return
    }
    const ctx = canvasRef.current?.getContext('2d')
    if (ctx) drawStroke(ctx, { ...dr.stroke, p: p.slice(-(added * 2 + 4)) })
    // stream the stroke live so friends watch it appear
    if (Date.now() - dr.lastSent > 220) {
      dr.lastSent = Date.now()
      patchShared({ [dr.key]: { ...dr.stroke, p: p.slice() } })
    }
  }
  const onUp = () => {
    const dr = drawing.current
    if (!dr) return
    drawing.current = null
    // a little brush-lift flick for every finished stroke
    sfx.play('type', { volume: 0.35, pitch: 0.8 + Math.min(0.6, dr.stroke.p.length / 400) })
    patchShared({ [dr.key]: { ...dr.stroke, p: dr.stroke.p.slice() } })
  }

  const undo = () => {
    const mine = strokes.filter((s) => s.by === me)
    const last = mine[mine.length - 1]
    if (!last) return
    sfx.play('whoosh')
    bounce(frameRef.current, 0.25)
    patchShared({ [last.key]: null })
  }
  const clearAll = () => {
    const patch: Record<string, unknown> = { sketchStart: Date.now(), sketchSecs: mySeconds }
    strokes.forEach((s) => (patch[s.key] = null))
    sfx.play('whoosh')
    patchShared(patch)
  }
  const begin = () => {
    sfx.play('bell')
    good(frameRef.current, { sound: null, count: 14, spread: 120, size: 18, glyphs: ['🎨', '✦', '❄', '🖌️'], bounce: 0.3 })
    patchShared({ sketchStart: Date.now(), sketchSecs: mySeconds })
  }

  const doSubmit = () => {
    const c = canvasRef.current
    if (!c || busy || solved || !strokes.length) return
    const out = document.createElement('canvas')
    out.width = 256
    out.height = 256
    const ctx = out.getContext('2d')
    if (!ctx) return
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(c, 0, 0, 256, 256)
    sfx.play('magic')
    submit({ answer: { image: out.toDataURL('image/png') } })
  }

  const ticked = (i: number) => shared[`feat:${i}`] === true
  const artists = [...new Set(strokes.map((s) => s.by))]
  const owlLine = busy
    ? t('game.sketch.owlBusy')
    : lastResult
      ? (lastResult.feedback || lastResult.message).slice(0, 140)
      : timeUp
        ? t('game.sketch.owlTime')
        : running
          ? t('game.sketch.owlDraw', { what: d.subject })
          : t('game.sketch.owlIdle')
  const owlMood: 'idle' | 'happy' | 'sad' = lastResult && !busy ? (lastResult.ok ? 'happy' : 'sad') : 'idle'
  const pct = left / seconds

  return (
    <PuzzleShell theme={theme}>
      <PuzzleStage theme={theme} accent={accent} win={win} fail={fail} snow={false} camera={{ position: [0, 2.2, 7.5], fov: 46 }} target={[0, 1.8, 0]} confettiAt={[0, 2.6, 0.5]}>
        <Studio pal={pal} dark={theme === 'dark'} />
        <Owl pal={pal} mood={owlMood} line={owlLine} still={still} />
      </PuzzleStage>

      <div className="absolute inset-0 flex flex-col items-center gap-2 p-3 md:flex-row md:items-start md:justify-center [@media(orientation:landscape)_and_(max-height:500px)]:flex-row [@media(orientation:landscape)_and_(max-height:500px)]:items-stretch [@media(orientation:landscape)_and_(max-height:500px)]:justify-center [@media(orientation:landscape)_and_(max-height:500px)]:p-2">
        {/* brief */}
        <GlassPanel theme={theme} material="tag" className="w-full shrink-0 px-4 py-3 md:w-60 [@media(orientation:landscape)_and_(max-height:500px)]:scroll-thin [@media(orientation:landscape)_and_(max-height:500px)]:max-h-full [@media(orientation:landscape)_and_(max-height:500px)]:w-36 [@media(orientation:landscape)_and_(max-height:500px)]:overflow-y-auto [@media(orientation:landscape)_and_(max-height:500px)]:px-3 [@media(orientation:landscape)_and_(max-height:500px)]:py-2">
          <p className="text-xs font-black tracking-widest uppercase opacity-60 [@media(orientation:landscape)_and_(max-height:500px)]:text-[10px]">{t('game.sketch.draw')}</p>
          <p className="font-display text-2xl leading-tight [@media(orientation:landscape)_and_(max-height:500px)]:text-lg">{d.subject}</p>
          <ul className="mt-2 space-y-1 text-sm [@media(orientation:landscape)_and_(max-height:500px)]:mt-1 [@media(orientation:landscape)_and_(max-height:500px)]:space-y-0 [@media(orientation:landscape)_and_(max-height:500px)]:text-xs">
            {d.features.map((f, i) => (
              <li key={i}>
                <button
                  className="flex w-full items-start gap-2 rounded-lg px-1 py-0.5 text-left hover:bg-[rgb(120_80_30/0.1)] [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:items-center touch-manipulation"
                  onClick={(e) => {
                    if (ticked(i)) sfx.play('click')
                    else good(e.currentTarget.querySelector('span'), { sound: 'coin', volume: 0.6, count: 7, glyphs: ['✓', '✦', '❄'], colors: ['#2f7a4a', '#ffd68a', '#ffffff'] })
                    patchShared({ [`feat:${i}`]: !ticked(i) })
                  }}
                >
                  <span aria-hidden className={`fb-ink mt-0.5 flex size-4 shrink-0 items-center justify-center text-[13px] leading-none font-black ${ticked(i) ? 'animate-pop text-[#2f7a4a]' : ''}`}>{ticked(i) ? '✓' : ''}</span>
                  <span className={ticked(i) ? 'line-through opacity-60' : ''}>{f}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-[11px] leading-tight font-bold opacity-65">{t('game.sketch.everyone')}</p>
          <div className="mt-2 hidden md:block">
            <PresenceRow present={present} me={me} />
          </div>
        </GlassPanel>

        {/* framed canvas */}
        <div className="flex flex-col items-center gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:relative [@media(orientation:landscape)_and_(max-height:500px)]:h-full [@media(orientation:landscape)_and_(max-height:500px)]:min-h-0 [@media(orientation:landscape)_and_(max-height:500px)]:min-w-0 [@media(orientation:landscape)_and_(max-height:500px)]:flex-1 [@media(orientation:landscape)_and_(max-height:500px)]:justify-center [@media(orientation:landscape)_and_(max-height:500px)]:[container-type:size]">
          <div ref={frameRef} className="frame relative p-2.5 [@media(orientation:landscape)_and_(max-height:500px)]:p-1.5">
            <canvas
              ref={canvasRef}
              width={RES}
              height={RES}
              aria-label={t('game.sketch.canvas')}
              className={`block aspect-square w-[min(78vw,42vh)] touch-none rounded-[6px_8px_7px_9px] [@media(orientation:landscape)_and_(max-height:500px)]:size-[calc(min(100cqw,100cqh)-16px)] shadow-[inset_0_0_0_1px_rgb(0_0_0/0.2),0_0_0_3px_rgb(0_0_0/0.25)] ${canDraw ? 'cursor-crosshair' : 'cursor-not-allowed'}`}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
            />
            {!start && (
              <div className="absolute inset-2.5 flex flex-col items-center justify-center gap-3 rounded-[6px_8px_7px_9px] bg-[rgb(30_15_5/0.42)] text-white backdrop-blur-[2px] [@media(orientation:landscape)_and_(max-height:500px)]:inset-1.5 [@media(orientation:landscape)_and_(max-height:500px)]:gap-1.5">
                <p className="px-6 text-center font-display text-xl [text-shadow:0_2px_6px_rgb(0_0_0/0.6)] [@media(orientation:landscape)_and_(max-height:500px)]:px-2 [@media(orientation:landscape)_and_(max-height:500px)]:text-sm">
                  {seconds} seconds · everyone draws on the same canvas!
                </p>
                <BigButton accent={accent} onClick={begin}>
                  {t('game.sketch.start')}
                </BigButton>
              </div>
            )}
            {/* sideways phones: the countdown rides on the frame (the candle column is folded away) */}
            {start > 0 && (
              <span className={`absolute top-0 left-0 z-10 hidden -translate-x-1/4 -translate-y-1/4 rounded-full px-2 py-0.5 text-sm font-black tabular-nums shadow-md [@media(orientation:landscape)_and_(max-height:500px)]:block ${running && left < 10 ? 'fb-throb bg-rose-600 text-white' : 'fb-pill bg-black/60 text-white'}`}>
                {timeUp ? '⏰' : `${Math.ceil(left)}s`}
              </span>
            )}
            {/* timer bar */}
            {start > 0 && (
              <div className="fb-groove absolute inset-x-2.5 -bottom-1.5 h-2 overflow-hidden p-px">
                <div className="fb-fill h-full transition-[width] duration-200" style={cssVars({ '--fill': pct < 0.2 ? '#ff5d5d' : accent }, { width: `${pct * 100}%` })} />
              </div>
            )}
          </div>
          <ResultBanner result={lastResult} theme={theme} accent={accent} busy={busy} className="w-full max-w-md [@media(orientation:landscape)_and_(max-height:500px)]:absolute [@media(orientation:landscape)_and_(max-height:500px)]:bottom-2 [@media(orientation:landscape)_and_(max-height:500px)]:left-1/2 [@media(orientation:landscape)_and_(max-height:500px)]:z-10 [@media(orientation:landscape)_and_(max-height:500px)]:w-[min(92%,22rem)] [@media(orientation:landscape)_and_(max-height:500px)]:-translate-x-1/2" />
        </div>

        {/* tools */}
        <GlassPanel theme={theme} className="flex w-full shrink-0 flex-row flex-wrap items-center gap-2 px-3 py-3 md:w-44 md:flex-col md:items-stretch [@media(orientation:landscape)_and_(max-height:500px)]:scroll-thin [@media(orientation:landscape)_and_(max-height:500px)]:max-h-full [@media(orientation:landscape)_and_(max-height:500px)]:w-[9.75rem] [@media(orientation:landscape)_and_(max-height:500px)]:flex-col [@media(orientation:landscape)_and_(max-height:500px)]:flex-nowrap [@media(orientation:landscape)_and_(max-height:500px)]:items-stretch [@media(orientation:landscape)_and_(max-height:500px)]:justify-start [@media(orientation:landscape)_and_(max-height:500px)]:gap-1.5 [@media(orientation:landscape)_and_(max-height:500px)]:overflow-y-auto [@media(orientation:landscape)_and_(max-height:500px)]:px-1.5 [@media(orientation:landscape)_and_(max-height:500px)]:py-1.5">
                    <div className={`flex items-center justify-center text-3xl font-black tabular-nums [@media(orientation:landscape)_and_(max-height:500px)]:hidden ${running && left < 10 ? 'fb-throb text-rose-300' : ''}`}>
            <CandleTimer frac={start ? pct : 1} low={running && left < 10}>
              {Math.ceil(left)}s
            </CandleTimer>
          </div>
          <div className="grid grid-cols-5 gap-1.5 md:grid-cols-3 [@media(orientation:landscape)_and_(max-height:500px)]:w-full [@media(orientation:landscape)_and_(max-height:500px)]:grid-cols-3 [@media(orientation:landscape)_and_(max-height:500px)]:gap-1">
            {COLORS.map((c) => (
              <button
                key={c}
                aria-label={`Colour ${c}`}
                onClick={(e) => (sfx.play('click', { pitch: 0.9 + COLORS.indexOf(c) * 0.05 }), bounce(e.currentTarget), setColor(c))}
                className={`fb-bauble size-8 touch-manipulation rounded-full transition [@media(orientation:landscape)_and_(max-height:500px)]:size-11 [@media(pointer:coarse)]:size-11 ${color === c ? 'scale-115' : ''}`}
                style={cssVars({ '--c': c }, color === c ? { outline: `2.5px solid ${accent}`, outlineOffset: 2 } : undefined)}
              />
            ))}
            <button
              aria-label={t('game.sketch.eraser')}
              onClick={(e) => (sfx.play('click', { pitch: 0.7 }), bounce(e.currentTarget), setColor('eraser'))}
              className={`chip size-8 touch-manipulation rounded-full! text-sm [@media(orientation:landscape)_and_(max-height:500px)]:size-11 [@media(pointer:coarse)]:size-11 ${color === 'eraser' ? 'scale-115' : ''}`}
              style={color === 'eraser' ? { outline: `2.5px solid ${accent}`, outlineOffset: 2 } : undefined}
            >
              🧽
            </button>
            <button type="button" aria-label={t('game.sketch.undoAria')} onClick={undo} disabled={!strokes.some((s) => s.by === me) || solved} className="chip hidden size-11 touch-manipulation items-center justify-center rounded-full! text-lg font-black disabled:opacity-45 [@media(orientation:landscape)_and_(max-height:500px)]:flex">
              ↶
            </button>
            <button type="button" aria-label={t('game.sketch.clearAria')} onClick={clearAll} disabled={solved || !start} className="chip hidden size-11 touch-manipulation items-center justify-center rounded-full! text-lg font-black disabled:opacity-45 [@media(orientation:landscape)_and_(max-height:500px)]:flex">
              ↺
            </button>
          </div>
          <div className="flex justify-center gap-1.5 [@media(orientation:landscape)_and_(max-height:500px)]:order-first [@media(orientation:landscape)_and_(max-height:500px)]:justify-between [@media(orientation:landscape)_and_(max-height:500px)]:gap-1">
            {SIZES.map((s) => (
              <button
                key={s}
                aria-label={`Brush ${s}`}
                onClick={(e) => (sfx.play('tick'), bounce(e.currentTarget), setSize(s))}
                className={`flex size-9 touch-manipulation items-center justify-center [@media(orientation:landscape)_and_(max-height:500px)]:size-11 [@media(pointer:coarse)]:size-11 ${size === s ? 'fb-pill rounded-[10px]!' : 'fb-well'}`}
                data-on={size === s}
              >
                <span className="rounded-full bg-current" style={{ width: s / 1.5 + 2, height: s / 1.5 + 2 }} />
              </button>
            ))}
          </div>
          <div className="flex gap-1.5 [@media(orientation:landscape)_and_(max-height:500px)]:hidden">
            <BigButton accent={accent} variant="ghost" className="flex-1 !px-2 !py-1.5 text-sm" onClick={undo} disabled={!strokes.some((s) => s.by === me) || solved}>
              {t('game.sketch.undo')}
            </BigButton>
            <BigButton accent={accent} variant="ghost" className="flex-1 !px-2 !py-1.5 text-sm" onClick={clearAll} disabled={solved || !start}>
              {t('game.sketch.restart')}
            </BigButton>
          </div>
          {artists.length > 0 && (
            <div className="flex flex-wrap justify-center gap-1 [@media(orientation:landscape)_and_(max-height:500px)]:hidden">
              {artists.map((a) => (
                <span key={a} title={a} className="fb-bauble size-3 rounded-full" style={cssVars({ '--c': playerColor(a) })} />
              ))}
            </div>
          )}
          <BigButton accent={accent} busy={busy} disabled={!strokes.length || solved} onClick={doSubmit} className="[@media(orientation:landscape)_and_(max-height:500px)]:w-full">
            {solved ? t('game.sketch.done') : t('game.sketch.submit')}
          </BigButton>
          {artists.length > 1 && (
            <p className="flex items-center justify-center gap-1 text-xs opacity-75 [@media(orientation:landscape)_and_(max-height:500px)]:hidden">
              <PlayerDot name={artists[artists.length - 1]} size="sm" /> +{artists.length - 1} artists
            </p>
          )}
        </GlassPanel>
      </div>
    </PuzzleShell>
  )
}
