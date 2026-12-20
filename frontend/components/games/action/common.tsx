'use client'
/* eslint-disable react-hooks/immutability, react-hooks/purity -- R3F idiom: per-frame mutation of refs/buffers & random particle seeds */
/**
 * Shared building blocks for the ACTION engines: themed canvas, frosted HUD chips, particle bursts,
 * falling snow, screen shake, canvas text textures, result / retry overlay and a submit-once guard.
 */
import { Canvas, useFrame } from '@react-three/fiber'
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import type { EngineResult } from '../types'
import { emojiReady, withEmoji } from '@/lib/fonts'
import { sfx } from '@/lib/audio/sfx'
import { prefersReducedMotion } from '@/components/ui/a11y'
import { cssVars, encouragement, KitStyles, Scrim, SnowBurst, WaxSeal, WindowPane } from '../ui/Materials'
import { Loader } from '@/components/ui/Loader'
import { useT } from '@/lib/i18n/client'

export type Theme = 'light' | 'dark'

// ------------------------------------------------------------------ palette
export type Palette = {
  bg: string
  fog: string
  ambient: string
  key: string
  rim: string
  glow: string
  snow: string
  ground: string
  wood: string
  ui: string
  uiText: string
  uiMuted: string
  festive: string[]
}

export function palette(theme: Theme): Palette {
  return theme === 'dark'
    ? {
        bg: '#070b1d',
        fog: '#0c1330',
        ambient: '#5865c8',
        key: '#9ad8ff',
        rim: '#b48cff',
        glow: '#7cf2d8',
        snow: '#cfe6ff',
        ground: '#1a2348',
        wood: '#3a2c4f',
        ui: 'frame frame-flat',
        uiText: 'text-[var(--frame-text)]',
        uiMuted: 'opacity-70',
        festive: ['#7cf2d8', '#b48cff', '#5fb4ff', '#ff7ab6', '#ffd36e', '#9cff8a'],
      }
    : {
        bg: '#f4e2c4',
        fog: '#f1dcb9',
        ambient: '#fff0d4',
        key: '#ffd08a',
        rim: '#ff9f6b',
        glow: '#ffc75a',
        snow: '#ffffff',
        ground: '#f7efe3',
        wood: '#8a5a3b',
        ui: 'frame frame-flat',
        uiText: 'text-[var(--frame-text)]',
        uiMuted: 'opacity-70',
        festive: ['#d7263d', '#1b9e5a', '#f2b134', '#3f7cd6', '#a855f7', '#ff7f50'],
      }
}

// ------------------------------------------------------------------ input helpers
export function isTypingTarget(e: Event): boolean {
  const t = e.target as HTMLElement | null
  if (!t) return false
  return t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t.isContentEditable || t instanceof HTMLSelectElement
}

/** Tracks pressed keys (lower-cased `e.key`) while mounted. */
export function useKeys(onDown?: (key: string, e: KeyboardEvent) => void) {
  const keys = useRef<Set<string>>(new Set())
  const cb = useRef(onDown)
  useEffect(() => {
    cb.current = onDown
  })
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (isTypingTarget(e)) return
      const k = e.key.toLowerCase()
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault()
      if (!e.repeat) cb.current?.(k, e)
      keys.current.add(k)
    }
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase())
    const blur = () => keys.current.clear()
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  }, [])
  return keys
}

/** Submit guard: only one submit per attempt key, ever. */
export function useSubmitOnce<P>(submit: (p: P) => void) {
  const sent = useRef<Set<string>>(new Set())
  return useCallback(
    (attemptKey: string, payload: P) => {
      if (sent.current.has(attemptKey)) return false
      sent.current.add(attemptKey)
      submit(payload)
      return true
    },
    [submit],
  )
}

/**
 * Safety net for simultaneous final moves: if the *shared* state shows a win but nobody's
 * submit produced a verdict, the alphabetically-first player present submits after a beat.
 */
export function useWinFallback<P>(opts: {
  won: boolean
  attemptKey: string
  payload: () => P
  me: string
  present: string[]
  busy: boolean
  lastResult: EngineResult
  submitOnce: (key: string, p: P) => boolean
}) {
  const { won, attemptKey, me, present, busy, lastResult, submitOnce } = opts
  const payloadRef = useRef(opts.payload)
  payloadRef.current = opts.payload
  const solved = !!lastResult?.ok
  const leader = [...present, me].filter(Boolean).sort()[0] === me
  useEffect(() => {
    if (!won || solved || busy || !leader) return
    const id = window.setTimeout(() => submitOnce(attemptKey, payloadRef.current()), 1500)
    return () => window.clearTimeout(id)
  }, [won, solved, busy, leader, attemptKey, submitOnce])
}

/** setTimeout that is cleared on unmount. */
export function useTimeouts() {
  const ids = useRef<number[]>([])
  useEffect(() => {
    const list = ids.current
    return () => list.forEach((id) => window.clearTimeout(id))
  }, [])
  return useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      ids.current = ids.current.filter((x) => x !== id)
      fn()
    }, ms)
    ids.current.push(id)
    return id
  }, [])
}

// ------------------------------------------------------------------ shake
export function useShake() {
  const ref = useRef<HTMLDivElement>(null)
  const shake = useCallback((power = 1) => {
    const el = ref.current
    if (!el || typeof el.animate !== 'function' || prefersReducedMotion()) return
    const p = 6 * power
    el.animate(
      [
        { transform: 'translate(0,0)' },
        { transform: `translate(${-p}px, ${p * 0.6}px) rotate(${-0.4 * power}deg)` },
        { transform: `translate(${p}px, ${-p * 0.4}px) rotate(${0.4 * power}deg)` },
        { transform: `translate(${-p * 0.5}px, ${p * 0.3}px)` },
        { transform: 'translate(0,0)' },
      ],
      { duration: 320, easing: 'ease-out' },
    )
  }, [])
  return { ref, shake }
}

// ------------------------------------------------------------------ camera nudge (3D)
/**
 * A springy "camera nudge" for 3D feedback without fighting any camera controller: wrap the scene in
 * <KickGroup kick={k}> and call `k.kick(power)` (good = small upward hop, bad = sideways wobble).
 * The whole world group moves, not the camera, so OrbitControls / lookAt code is unaffected.
 * No per-frame allocations; a no-op under reduced motion.
 */
export type Kick = { kick: (power?: number, kind?: 'good' | 'bad') => void; state: { t: number; p: number; bad: boolean } }
export function useKick(): Kick {
  const state = useRef({ t: 0, p: 0, bad: false }).current
  const kick = useCallback((power = 1, kind: 'good' | 'bad' = 'good') => {
    if (prefersReducedMotion()) return
    state.t = 1
    state.p = power
    state.bad = kind === 'bad'
  }, [state])
  return useMemo(() => ({ kick, state }), [kick, state])
}
export function KickGroup({ kick, children }: { kick: Kick; children: ReactNode }) {
  const g = useRef<THREE.Group>(null)
  useFrame((_, dtRaw) => {
    const o = g.current
    const s = kick.state
    if (!o) return
    if (s.t <= 0) {
      if (o.position.x !== 0 || o.position.y !== 0 || o.rotation.z !== 0) { o.position.x = 0; o.position.y = 0; o.rotation.z = 0 }
      return
    }
    s.t = Math.max(0, s.t - Math.min(dtRaw, 0.05) * 2.6)
    const e = s.t * s.t * s.p
    const ph = (1 - s.t) * Math.PI * (s.bad ? 7 : 3)
    if (s.bad) {
      o.position.x = Math.sin(ph) * 0.14 * e
      o.position.y = 0
      o.rotation.z = Math.sin(ph * 0.8) * 0.012 * e
    } else {
      o.position.x = 0
      o.position.y = Math.abs(Math.sin(ph)) * 0.1 * e
      o.rotation.z = 0
    }
  })
  return <group ref={g}>{children}</group>
}

// ------------------------------------------------------------------ textures
let dotTex: THREE.Texture | null = null
/** soft round sprite for particles & snow (generated, no network) */
export function getDotTexture(): THREE.Texture {
  if (dotTex) return dotTex
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.35, 'rgba(255,255,255,0.85)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  dotTex = new THREE.CanvasTexture(c)
  return dotTex
}

export type TextTexOpts = {
  w?: number
  h?: number
  bg?: string
  fg?: string
  font?: string
  border?: string
  radius?: number
  sub?: string
  pattern?: 'none' | 'snow' | 'stripes'
  accent?: string
}

const FAMILY = 'ui-rounded, "SF Pro Rounded", "Nunito", "Segoe UI", system-ui, sans-serif'

/** Draw wrapped text on a canvas → CanvasTexture. Call inside the Canvas tree (client only). */
export function makeTextTexture(text: string, o: TextTexOpts = {}): THREE.CanvasTexture {
  const w = o.w ?? 256
  const h = o.h ?? 256
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  const r = o.radius ?? 24
  g.beginPath()
  g.roundRect(4, 4, w - 8, h - 8, r)
  if (o.bg) {
    g.fillStyle = o.bg
    g.fill()
  }
  if (o.pattern === 'snow') {
    g.save()
    g.clip()
    g.fillStyle = o.accent ?? '#ffffff'
    for (let i = 0; i < 26; i++) {
      const x = (i * 97) % w
      const y = (i * 53 + (i % 3) * 31) % h
      g.globalAlpha = 0.18 + ((i * 7) % 5) * 0.05
      drawFlake(g, x, y, 6 + (i % 4) * 3)
    }
    g.restore()
    g.globalAlpha = 1
  } else if (o.pattern === 'stripes') {
    g.save()
    g.clip()
    g.strokeStyle = o.accent ?? '#ffffff'
    g.globalAlpha = 0.25
    g.lineWidth = 14
    for (let i = -h; i < w + h; i += 40) {
      g.beginPath()
      g.moveTo(i, 0)
      g.lineTo(i + h, h)
      g.stroke()
    }
    g.restore()
    g.globalAlpha = 1
  }
  if (o.border) {
    g.lineWidth = 8
    g.strokeStyle = o.border
    g.beginPath()
    g.roundRect(8, 8, w - 16, h - 16, r)
    g.stroke()
  }
  if (text) {
    g.fillStyle = o.fg ?? '#222'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    // fit text: shrink until wrapped lines fit
    let size = Math.floor(h * 0.22)
    let lines: string[] = []
    for (; size > 12; size -= 2) {
      g.font = o.font ? withEmoji(o.font.replace('{px}', String(size))) : `800 ${size}px ${withEmoji(FAMILY)}`
      lines = wrapText(g, text, w * 0.82)
      if (lines.length * size * 1.15 < h * (o.sub ? 0.62 : 0.8) && lines.every((l) => g.measureText(l).width < w * 0.86)) break
    }
    const total = lines.length * size * 1.15
    const top = h / 2 - total / 2 + size * 0.575 - (o.sub ? h * 0.08 : 0)
    lines.forEach((l, i) => g.fillText(l, w / 2, top + i * size * 1.15))
    if (o.sub) {
      g.globalAlpha = 0.7
      g.font = `700 ${Math.floor(h * 0.09)}px ${withEmoji(FAMILY)}`
      g.fillText(o.sub, w / 2, h * 0.84)
      g.globalAlpha = 1
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function drawFlake(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
  g.save()
  g.translate(x, y)
  g.lineWidth = 2
  g.strokeStyle = g.fillStyle as string
  for (let k = 0; k < 6; k++) {
    g.rotate(Math.PI / 3)
    g.beginPath()
    g.moveTo(0, 0)
    g.lineTo(0, s)
    g.moveTo(0, s * 0.6)
    g.lineTo(s * 0.25, s * 0.8)
    g.stroke()
  }
  g.restore()
}

function wrapText(g: CanvasRenderingContext2D, text: string, max: number): string[] {
  const words = text.split(/\s+/)
  const out: string[] = []
  let line = ''
  for (const w of words) {
    const test = line ? line + ' ' + w : w
    if (g.measureText(test).width > max && line) {
      out.push(line)
      line = w
    } else line = test
  }
  if (line) out.push(line)
  return out
}

/** Memoised text texture that is disposed on change/unmount. */
export function useTextTexture(text: string, o: TextTexOpts, deps: unknown[] = []) {
  // redraw once colour-emoji glyphs have downloaded (canvas can't wait for web fonts by itself)
  const [fontTick, setFontTick] = useState(0)
  useEffect(() => {
    let live = true
    emojiReady(`800 32px ${withEmoji(FAMILY)}`, text + (o.sub ?? ''))?.then(() => live && setFontTick((t) => t + 1))
    return () => { live = false }
  }, [text, o.sub])
  const key = text + '|' + JSON.stringify(o) + '|' + deps.join('|') + '|' + fontTick
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const tex = useMemo(() => makeTextTexture(text, o), [key])
  useEffect(() => () => tex.dispose(), [tex])
  return tex
}

// ------------------------------------------------------------------ particles
export type BurstSpec = { id: number; pos: [number, number, number]; color: string; count: number; speed: number; size: number; gravity: number }

export function useBursts() {
  const [bursts, setBursts] = useState<BurstSpec[]>([])
  const idRef = useRef(0)
  const spawn = useCallback(
    (pos: [number, number, number], color: string, opts: { count?: number; speed?: number; size?: number; gravity?: number } = {}) => {
      const id = ++idRef.current
      setBursts((b) => [
        ...b.slice(-14),
        { id, pos, color, count: opts.count ?? 28, speed: opts.speed ?? 3.2, size: opts.size ?? 0.16, gravity: opts.gravity ?? 5 },
      ])
    },
    [],
  )
  const remove = useCallback((id: number) => setBursts((b) => b.filter((x) => x.id !== id)), [])
  return { bursts, spawn, remove }
}

export function Bursts({ bursts, remove }: { bursts: BurstSpec[]; remove: (id: number) => void }) {
  return (
    <>
      {bursts.map((b) => (
        <Burst key={b.id} spec={b} onDone={remove} />
      ))}
    </>
  )
}

const LIFE = 0.95
function Burst({ spec, onDone }: { spec: BurstSpec; onDone: (id: number) => void }) {
  const mat = useRef<THREE.PointsMaterial>(null)
  const state = useMemo(() => {
    const pos = new Float32Array(spec.count * 3)
    const vel = new Float32Array(spec.count * 3)
    for (let i = 0; i < spec.count; i++) {
      const u = Math.random() * 2 - 1
      const th = Math.random() * Math.PI * 2
      const s = Math.sqrt(1 - u * u)
      const sp = spec.speed * (0.4 + Math.random() * 0.8)
      vel[i * 3] = s * Math.cos(th) * sp
      vel[i * 3 + 1] = Math.abs(u) * sp + spec.speed * 0.4
      vel[i * 3 + 2] = s * Math.sin(th) * sp
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    return { geo, pos, vel, t: 0, done: false }
  }, [spec])
  useEffect(() => () => state.geo.dispose(), [state])
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05)
    state.t += dt
    for (let i = 0; i < spec.count; i++) {
      state.vel[i * 3 + 1] -= spec.gravity * dt
      state.pos[i * 3] += state.vel[i * 3] * dt
      state.pos[i * 3 + 1] += state.vel[i * 3 + 1] * dt
      state.pos[i * 3 + 2] += state.vel[i * 3 + 2] * dt
    }
    state.geo.attributes.position.needsUpdate = true
    if (mat.current) mat.current.opacity = Math.max(0, 1 - state.t / LIFE)
    if (state.t > LIFE && !state.done) {
      state.done = true
      onDone(spec.id)
    }
  })
  return (
    <points position={spec.pos} geometry={state.geo} frustumCulled={false}>
      <pointsMaterial
        ref={mat}
        size={spec.size}
        color={spec.color}
        map={getDotTexture()}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        toneMapped={false}
      />
    </points>
  )
}

// ------------------------------------------------------------------ snow
export function Snow({ count = 400, area = 24, height = 14, color = '#ffffff', speed = 0.8, size = 0.09, center = [0, 0, 0] }: {
  count?: number
  area?: number
  height?: number
  color?: string
  speed?: number
  size?: number
  center?: [number, number, number]
}) {
  const data = useMemo(() => {
    const pos = new Float32Array(count * 3)
    const seed = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * area
      pos[i * 3 + 1] = Math.random() * height
      pos[i * 3 + 2] = (Math.random() - 0.5) * area
      seed[i] = Math.random() * 10
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    return { geo, pos, seed }
  }, [count, area, height])
  useEffect(() => () => data.geo.dispose(), [data])
  const calm = useMemo(() => prefersReducedMotion(), [])
  useFrame((st, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05) * (calm ? 0.35 : 1)
    const t = st.clock.elapsedTime
    for (let i = 0; i < count; i++) {
      const s = data.seed[i]
      data.pos[i * 3 + 1] -= dt * speed * (0.6 + (s % 1) * 0.8)
      data.pos[i * 3] += Math.sin(t * 0.7 + s) * dt * 0.25
      if (data.pos[i * 3 + 1] < 0) data.pos[i * 3 + 1] += height
    }
    data.geo.attributes.position.needsUpdate = true
  })
  return (
    <points position={center} geometry={data.geo} frustumCulled={false}>
      <pointsMaterial size={size} color={color} map={getDotTexture()} transparent opacity={0.85} depthWrite={false} />
    </points>
  )
}

// ------------------------------------------------------------------ canvas
export function GameCanvas({
  theme,
  camera,
  children,
  bloom = true,
  fog = [12, 40],
  snow = true,
  className,
  onPointerMissed,
  frameloop = 'always',
}: {
  theme: Theme
  camera: { position: [number, number, number]; fov?: number }
  /** 'demand' for static scenes (call invalidate() after changes); snow is forced off in that mode */
  frameloop?: 'always' | 'demand'
  children: ReactNode
  bloom?: boolean
  fog?: [number, number] | false
  snow?: boolean
  className?: string
  onPointerMissed?: () => void
}) {
  const p = palette(theme)
  // phones (coarse pointer) get fewer flakes: same look, a third less vertex work per frame
  const coarse = useMemo(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches, [])
  const flakes = Math.round((theme === 'dark' ? 500 : 300) * (coarse ? 0.6 : 1))
  return (
    <Canvas
      dpr={[1, 1.5]}
      frameloop={frameloop}
      camera={{ position: camera.position, fov: camera.fov ?? 45, near: 0.1, far: 200 }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      className={className ?? 'absolute! inset-0 touch-none'}
      onPointerMissed={onPointerMissed}
    >
      <color attach="background" args={[p.bg]} />
      {fog && <fog attach="fog" args={[p.fog, fog[0], fog[1]]} />}
      <hemisphereLight args={[p.ambient, p.ground, theme === 'dark' ? 0.55 : 0.9]} />
      <ambientLight intensity={theme === 'dark' ? 0.25 : 0.45} color={p.ambient} />
      <directionalLight position={[6, 10, 6]} intensity={theme === 'dark' ? 0.9 : 1.6} color={p.key} />
      <directionalLight position={[-6, 4, -6]} intensity={theme === 'dark' ? 0.7 : 0.4} color={p.rim} />
      {snow && frameloop === 'always' && <Snow color={p.snow} count={flakes} />}
      {children}
      {bloom && (
        <EffectComposer multisampling={0}>
          <Bloom mipmapBlur luminanceThreshold={theme === 'dark' ? 0.55 : 0.85} luminanceSmoothing={0.2} intensity={theme === 'dark' ? 1.1 : 0.7} />
          <Vignette eskil={false} offset={0.25} darkness={theme === 'dark' ? 0.75 : 0.35} />
        </EffectComposer>
      )}
    </Canvas>
  )
}

// ------------------------------------------------------------------ DOM chrome
export function Shell({
  theme,
  shakeRef,
  hud,
  children,
  overlay,
  bottom,
}: {
  theme: Theme
  shakeRef?: React.RefObject<HTMLDivElement | null>
  hud?: ReactNode
  children: ReactNode
  overlay?: ReactNode
  bottom?: ReactNode
}) {
  return (
    <div
      className={`relative h-full min-h-[60vh] w-full overflow-hidden rounded-[22px_26px_21px_25px] font-sans select-none [@media(orientation:landscape)_and_(max-height:500px)]:min-h-0 ${theme === 'dark' ? 'bg-[#070b1d]' : 'bg-[#f4e2c4]'}`}
    >
      <KitStyles />
      <div ref={shakeRef} className="absolute inset-0">
        {children}
      </div>
      {hud && <div className="pointer-events-none absolute inset-x-3 top-4 z-10 flex flex-wrap items-start gap-x-2 gap-y-3 [@media(orientation:landscape)_and_(max-height:500px)]:inset-x-2 [@media(orientation:landscape)_and_(max-height:500px)]:top-2 [@media(orientation:landscape)_and_(max-height:500px)]:gap-y-2">{hud}</div>}
      {bottom && <div className="pointer-events-none absolute inset-x-3 bottom-3 z-10 flex flex-wrap items-end justify-center gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:bottom-1.5 [@media(orientation:landscape)_and_(max-height:500px)]:justify-end">{bottom}</div>}
      {overlay && <div className="absolute inset-0 z-20 flex items-center justify-center p-4 [@media(orientation:landscape)_and_(max-height:500px)]:p-2">{overlay}</div>}
      <WindowPane />
    </div>
  )
}

/** HUD signboard: a tiny snow-capped walnut (or misted iron) plaque. */
export function Chip({
  label,
  value,
  accent,
  pulse,
  wide,
}: {
  theme: Theme
  label: string
  value: ReactNode
  accent?: string
  pulse?: boolean
  wide?: boolean
}) {
  return (
    <div
      className={`fb-chip frame pointer-events-auto px-3 pt-1 pb-1.5 [@media(orientation:landscape)_and_(max-height:500px)]:px-2 [@media(orientation:landscape)_and_(max-height:500px)]:pt-0.5 [@media(orientation:landscape)_and_(max-height:500px)]:pb-1 ${pulse ? 'fb-throb' : ''} ${wide ? 'max-w-full' : 'max-w-[46vw] sm:max-w-none'}`}
      style={accent ? cssVars({ '--glow': accent }) : undefined}
    >
      <div className="flex items-center gap-1.5 font-display text-[13px] leading-tight opacity-80 [@media(orientation:landscape)_and_(max-height:500px)]:text-[11px]">
        {accent && <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: accent, boxShadow: `0 0 6px 1px ${accent}` }} />}
        <span className="truncate">{label}</span>
      </div>
      <div className="truncate text-[15px] leading-tight font-extrabold tabular-nums [@media(orientation:landscape)_and_(max-height:500px)]:text-[13px]">{value}</div>
    </div>
  )
}

/** Candy-stripe progress in a carved groove. */
export function Bar({ value, max, accent }: { value: number; max: number; accent: string; theme: Theme }) {
  const pct = Math.max(0, Math.min(1, max ? value / max : 0)) * 100
  return (
    <div className="fb-groove mt-1 h-2.5 w-28 overflow-hidden p-[1.5px]">
      <div className="fb-fill h-full transition-[width] duration-300" style={cssVars({ '--fill': accent }, { width: `${pct}%` })} />
    </div>
  )
}

/** Glossy ornament button (gold rim) — plays a click and rings on press. */
export function GlassButton({
  children,
  onClick,
  accent,
  disabled,
  big,
}: {
  children: ReactNode
  onClick: () => void
  accent: string
  disabled?: boolean
  big?: boolean
}) {
  const [ring, setRing] = useState(0)
  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={() => !disabled && sfx.play('click', { volume: 0.7 })}
      onClick={() => {
        setRing((r) => r + 1)
        onClick()
      }}
      className={`btn-primary pointer-events-auto relative min-h-11 min-w-11 touch-manipulation hover:-translate-y-0.5 ${big ? 'px-8 py-3 text-lg [@media(orientation:landscape)_and_(max-height:500px)]:py-2 [@media(orientation:landscape)_and_(max-height:500px)]:text-base' : 'px-5 py-2 text-sm'}`}
      style={cssVars({ '--glow': accent, '--ring': accent })}
    >
      {ring > 0 && <span key={ring} aria-hidden className="fb-ring" />}
      {children}
    </button>
  )
}

/** Centered parchment card over a soft scrim. */
export function Card({ children, accent, shake }: { theme: Theme; children: ReactNode; accent: string; shake?: boolean }) {
  return (
    <>
      <Scrim />
      <div
        className={`paper pointer-events-auto relative max-h-full w-full max-w-md px-6 [@media(orientation:landscape)_and_(max-height:500px)]:overflow-y-auto pt-6 pb-5 text-center [@media(orientation:landscape)_and_(max-height:500px)]:max-w-lg [@media(orientation:landscape)_and_(max-height:500px)]:px-4 [@media(orientation:landscape)_and_(max-height:500px)]:pt-3 [@media(orientation:landscape)_and_(max-height:500px)]:pb-3 [@media(orientation:landscape)_and_(max-height:500px)]:text-[13px] ${shake ? 'fb-shake' : 'animate-rise'}`}
        style={{ boxShadow: `inset 0 0 0 1px rgba(255,255,255,.35), inset 0 0 30px rgba(120,80,30,.18), 0 0 0 3px ${accent}33, 0 26px 60px -18px rgba(0,0,0,.7)` }}
      >
        {/* ribbon pin */}
        <span aria-hidden className="absolute -top-3 left-1/2 h-6 w-14 -translate-x-1/2 rounded-b-md" style={{ background: `linear-gradient(180deg, ${accent}, ${shade(accent, -0.18)})`, boxShadow: '0 3px 6px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.4)' }} />
        <span aria-hidden className="pointer-events-none absolute inset-[6px] rounded-[5px_8px_6px_9px] border border-dashed border-current/20" />
        <div className="relative">{children}</div>
      </div>
    </>
  )
}

/** Intro card with a start button. */
export function IntroCard({ theme, accent, title, lines, cta, onStart }: { theme: Theme; accent: string; title: string; lines: string[]; cta?: string; onStart: () => void }) {
  const t = useT()
  return (
    <Card theme={theme} accent={accent}>
      <div className="font-display text-2xl leading-tight sm:text-3xl [@media(orientation:landscape)_and_(max-height:500px)]:text-xl">{title}</div>
      <ul className="mx-auto mt-3 max-w-xs space-y-1.5 text-left text-sm leading-snug [@media(orientation:landscape)_and_(max-height:500px)]:mt-1.5 [@media(orientation:landscape)_and_(max-height:500px)]:grid [@media(orientation:landscape)_and_(max-height:500px)]:max-w-none [@media(orientation:landscape)_and_(max-height:500px)]:grid-cols-2 [@media(orientation:landscape)_and_(max-height:500px)]:gap-x-3 [@media(orientation:landscape)_and_(max-height:500px)]:gap-y-1 [@media(orientation:landscape)_and_(max-height:500px)]:space-y-0 [@media(orientation:landscape)_and_(max-height:500px)]:text-xs">
        {lines.map((l) => (
          <li key={l} className="flex gap-2">
            <span aria-hidden className="mt-0.5 text-xs opacity-60">
              {theme === 'dark' ? '✦' : '❄'}
            </span>
            <span className="opacity-90">{l}</span>
          </li>
        ))}
      </ul>
      <div className="mt-5 [@media(orientation:landscape)_and_(max-height:500px)]:mt-2">
        <GlassButton big accent={accent} onClick={onStart}>
          {cta}
        </GlassButton>
      </div>
    </Card>
  )
}

/** Plays a one-off sound when mounted (for verdict cards). */
function useMountSound(name: 'drum' | null) {
  useEffect(() => {
    if (!name) return
    sfx.play(name, { volume: 0.8 })
  }, [name])
}

function WinCard({ theme, accent, lastResult, score, doubled }: { theme: Theme; accent: string; lastResult: NonNullable<EngineResult>; score?: number; doubled?: boolean }) {
  const t = useT()
  useMountSound('drum')
  return (
    <Card theme={theme} accent={accent}>
      <SnowBurst colors={[accent, '#e5b454', '#ffffff', '#d7263d', '#7fd3ff']} count={36} spread={1.3} />
      <div className="-mt-2 flex justify-center [@media(orientation:landscape)_and_(max-height:500px)]:mt-0">
        <WaxSeal size={92} className="[@media(orientation:landscape)_and_(max-height:500px)]:size-14" />
      </div>
      <div className="mt-2 font-display text-2xl leading-tight sm:text-3xl [@media(orientation:landscape)_and_(max-height:500px)]:mt-1 [@media(orientation:landscape)_and_(max-height:500px)]:text-xl">{lastResult.message || t('game.youDidIt')}</div>
      {lastResult.feedback && <div className="fb-ink mt-2 px-3 py-2 text-sm leading-snug italic">“{lastResult.feedback}”</div>}
      {score != null && (
        <div className="mt-3 inline-flex items-center gap-2 rounded-full px-3 py-1 text-base font-extrabold tabular-nums fb-ink">
          <span aria-hidden>⭐</span> {doubled ? t('game.scoreDouble', { s: score, d: score * 2 }) : t('game.scoreLine', { s: score })}
        </div>
      )}
    </Card>
  )
}

function FailCard({ theme, accent, lastResult, detail, onRetry }: { theme: Theme; accent: string; lastResult: NonNullable<EngineResult>; detail?: string; onRetry?: () => void }) {
  const t = useT()
  const seed = `${lastResult.message}|${lastResult.feedback ?? ''}`
  return (
    <Card theme={theme} accent={accent} shake>
      <div aria-hidden className="text-3xl [@media(orientation:landscape)_and_(max-height:500px)]:text-2xl">{theme === 'dark' ? '🕯️' : '🌨️'}</div>
      <div className="mt-1 font-display text-2xl leading-tight [@media(orientation:landscape)_and_(max-height:500px)]:text-xl">{lastResult.message || t('game.soClose')}</div>
      {lastResult.feedback && <div className="fb-ink mt-2 px-3 py-2 text-sm leading-snug italic">{lastResult.feedback}</div>}
      {detail && <div className="mt-2 text-sm opacity-75">{detail}</div>}
      <div className="mt-2 text-xs font-bold opacity-65">{encouragement(seed, theme)}</div>
      {onRetry && (
        <div className="mt-4">
          <GlassButton big accent={accent} onClick={onRetry}>
            {t('game.tryAgain')}
          </GlassButton>
        </div>
      )}
    </Card>
  )
}

/** true once `on` has stayed true for `ms` (a verdict that never comes must not leave a spinner forever) */
function useStuck(on: boolean, ms: number) {
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    if (!on) { setStuck(false); return }
    const id = window.setTimeout(() => setStuck(true), ms)
    return () => window.clearTimeout(id)
  }, [on, ms])
  return on && stuck
}

/**
 * Result overlay. Shows: "checking…" while busy, a win card when the activity was won (by anyone),
 * or a fail card with "Try again" when *this* attempt ended locally and the verdict was a failure.
 */
export function ResultLayer({
  theme,
  accent,
  ended,
  localWin,
  busy,
  lastResult,
  onRetry,
  score,
  doubled,
  detail,
}: {
  theme: Theme
  accent: string
  ended: boolean
  localWin: boolean | null
  busy: boolean
  lastResult: EngineResult
  onRetry?: () => void
  score?: number
  doubled?: boolean
  detail?: string
}) {
  const t = useT()
  const stuck = useStuck(ended && !busy && !lastResult && !!localWin, 4000)
  if (lastResult?.ok) {
    return <WinCard theme={theme} accent={accent} lastResult={lastResult} score={score} doubled={doubled} />
  }
  if (!ended) return null
  if (busy || !lastResult) {
    return (
      <Card theme={theme} accent={accent}>
        {localWin && <SnowBurst colors={[accent, '#e5b454', '#ffffff', '#d7263d', '#7fd3ff']} count={24} spread={1.1} />}
        <div aria-hidden className={`text-3xl [@media(orientation:landscape)_and_(max-height:500px)]:text-2xl ${localWin ? 'inline-block animate-pop' : ''}`}>{localWin ? '🎉' : theme === 'dark' ? '🕯️' : '❄️'}</div>
        <div className="mt-1 font-display text-2xl leading-tight [@media(orientation:landscape)_and_(max-height:500px)]:text-xl">{localWin ? t('game.nicelyDone') : t('game.notQuite')}</div>
        {detail && <div className="mt-1 text-sm opacity-75">{detail}</div>}
        <div className="mt-3 flex justify-center text-sm font-bold opacity-90">
          <Loader size="inline" title={busy ? t('game.checkingRoom') : t('game.waitingVerdict')}
            lines={theme === 'dark' ? [t('game.wait.dark1'), t('game.wait.dark2')] : [t('game.wait.light1'), t('game.wait.light2')]} />
        </div>
        {stuck && <div className="mt-3"><GlassButton accent={accent} onClick={() => window.dispatchEvent(new Event('fb:recheck-win'))}>{t('activity.checkAgain')}</GlassButton></div>}
        {!localWin && onRetry && !busy && (
          <div className="mt-3">
            <GlassButton accent={accent} onClick={onRetry}>
              {t('game.tryAgain')}
            </GlassButton>
          </div>
        )}
      </Card>
    )
  }
  return <FailCard key={`${lastResult.message}|${lastResult.feedback ?? ''}`} theme={theme} accent={accent} lastResult={lastResult} detail={detail} onRetry={onRetry} />
}

/** Big floating combo / judgement text in DOM space — gold-leaf storybook lettering. */
export function Popup({ text, color, k }: { text: string; color: string; k: number }) {
  if (!text) return null
  return (
    <div key={k} className="pointer-events-none absolute inset-x-0 top-[22%] z-10 flex justify-center">
      <div
        className="animate-[actionpop_0.7s_ease-out_forwards] font-display text-4xl tracking-tight sm:text-5xl [@media(orientation:landscape)_and_(max-height:500px)]:text-3xl"
        style={{ color, textShadow: `0 2px 0 rgba(40,20,5,.65), 0 -1px 0 rgba(255,255,255,.35), 0 0 22px ${color}` }}
      >
        {text}
      </div>
      <style>{`@keyframes actionpop{0%{transform:scale(.4) translateY(10px) rotate(-6deg);opacity:0}25%{transform:scale(1.15) rotate(2deg);opacity:1}100%{transform:scale(1) translateY(-28px) rotate(0);opacity:0}}`}</style>
    </div>
  )
}

/** Instruction strip on a parchment tag (for bottom-of-scene "how to play" hints). */
export function HintTag({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`paper pointer-events-auto max-w-full rounded-[18px]! px-4 py-1.5 text-center text-xs font-bold [@media(orientation:landscape)_and_(max-height:500px)]:max-w-[55%] [@media(orientation:landscape)_and_(max-height:500px)]:px-3 [@media(orientation:landscape)_and_(max-height:500px)]:py-1 [@media(orientation:landscape)_and_(max-height:500px)]:text-[11px] [@media(orientation:landscape)_and_(max-height:500px)]:leading-tight ${className}`}>{children}</div>
}

// ------------------------------------------------------------------ misc
export function shade(hex: string, amt: number): string {
  const c = new THREE.Color(hex)
  const hsl = { h: 0, s: 0, l: 0 }
  c.getHSL(hsl)
  c.setHSL(hsl.h, hsl.s, Math.max(0, Math.min(1, hsl.l + amt)))
  return '#' + c.getHexString()
}

export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.ceil(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** usernames → stable colours */
export function userColor(name: string): string {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0
  return `hsl(${h % 360} 85% 62%)`
}

export function readNum(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}
