'use client'
/**
 * PuzzleStage — the shared <Canvas> for puzzle engines: themed lights + fog, a Lightformer-only
 * environment (no HDRI downloads), drifting snow, a confetti burst on wins and a frosty shake on
 * misses. Children are rendered inside a group that shakes, so it also works with OrbitControls.
 */
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Environment, Lightformer, OrbitControls, Sparkles } from '@react-three/drei'
import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import * as THREE from 'three'
import { prefersReducedMotion } from '@/components/ui/a11y'

/** read once per mount: OS / in-game "reduce motion" and touch-first (coarse pointer) devices */
function useEnv() {
  return useMemo(() => {
    if (typeof window === 'undefined') return { calm: false, coarse: false }
    return { calm: prefersReducedMotion(), coarse: !!window.matchMedia?.('(pointer: coarse)').matches }
  }, [])
}

export type PuzzleTheme = 'light' | 'dark'

export function puzzlePalette(theme: PuzzleTheme, accent: string) {
  return theme === 'light'
    ? {
        bg: '#f4e4c9',
        fog: '#f1dcbc',
        ambient: '#ffe9c7',
        hemiSky: '#fff4dc',
        hemiGround: '#b98a5a',
        key: '#ffd08a',
        rim: '#a9d8ff',
        ground: '#fbf4ea',
        wood: '#8a5a36',
        woodDark: '#5d3a22',
        ice: '#d7f1ff',
        iceDeep: '#8cc9ef',
        ink: '#3b2415',
        paper: '#fff6e3',
        glowText: accent,
        snow: '#ffffff',
        accent,
      }
    : {
        bg: '#0b0f24',
        fog: '#141a3a',
        ambient: '#6d7cff',
        hemiSky: '#7f9bff',
        hemiGround: '#1d1036',
        key: '#9fe8ff',
        rim: '#c58bff',
        ground: '#1a2244',
        wood: '#4a2f3d',
        woodDark: '#2a1a26',
        ice: '#7fe3ff',
        iceDeep: '#3a5bd6',
        ink: '#e9ecff',
        paper: '#1f2550',
        glowText: accent,
        snow: '#cfe6ff',
        accent,
      }
}
export type PuzzlePalette = ReturnType<typeof puzzlePalette>

function Snow({ count = 260, color, area = 14 }: { count?: number; color: string; area?: number }) {
  const ref = useRef<THREE.Points>(null)
  const { positions, speeds } = useMemo(() => {
    const positions = new Float32Array(count * 3)
    const speeds = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * area
      positions[i * 3 + 1] = Math.random() * 9 - 1
      positions[i * 3 + 2] = (Math.random() - 0.5) * area - 2
      speeds[i] = 0.25 + Math.random() * 0.6
    }
    return { positions, speeds }
  }, [count, area])
  useFrame((s, dt) => {
    const p = ref.current
    if (!p) return
    const arr = p.geometry.attributes.position.array as Float32Array
    const t = s.clock.elapsedTime
    for (let i = 0; i < count; i++) {
      arr[i * 3 + 1] -= speeds[i] * dt
      arr[i * 3] += Math.sin(t * 0.7 + i) * dt * 0.15
      if (arr[i * 3 + 1] < -1.5) arr[i * 3 + 1] = 8
    }
    p.geometry.attributes.position.needsUpdate = true
  })
  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial color={color} size={0.06} sizeAttenuation transparent opacity={0.85} depthWrite={false} />
    </points>
  )
}

const CONFETTI = 160
function Confetti({ trigger, origin, colors }: { trigger: number; origin: [number, number, number]; colors: string[] }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const state = useRef<{ p: THREE.Vector3[]; v: THREE.Vector3[]; r: THREE.Euler[]; life: number }>({
    p: [],
    v: [],
    r: [],
    life: 0,
  })
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const originRef = useRef(origin)
  originRef.current = origin
  useEffect(() => {
    const m = ref.current
    if (!m) return
    const c = new THREE.Color()
    for (let i = 0; i < CONFETTI; i++) m.setColorAt(i, c.set(colors[i % colors.length]))
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  }, [colors])
  useEffect(() => {
    if (!trigger) return
    const s = state.current
    s.life = 3.2
    s.p = Array.from({ length: CONFETTI }, () => new THREE.Vector3(...originRef.current))
    s.v = Array.from({ length: CONFETTI }, () => {
      const a = Math.random() * Math.PI * 2
      const up = 3.5 + Math.random() * 4
      const out = 1 + Math.random() * 3
      return new THREE.Vector3(Math.cos(a) * out, up, Math.sin(a) * out * 0.6)
    })
    s.r = Array.from({ length: CONFETTI }, () => new THREE.Euler(Math.random() * 6, Math.random() * 6, 0))
  }, [trigger])
  useFrame((_, dt) => {
    const m = ref.current
    const s = state.current
    if (!m) return
    if (s.life <= 0) {
      m.visible = false
      return
    }
    m.visible = true
    s.life -= dt
    const scale = Math.min(1, s.life)
    for (let i = 0; i < CONFETTI; i++) {
      s.v[i].y -= 6 * dt
      s.v[i].multiplyScalar(1 - 1.2 * dt)
      s.p[i].addScaledVector(s.v[i], dt)
      s.r[i].x += dt * 6
      s.r[i].y += dt * 4
      dummy.position.copy(s.p[i])
      dummy.rotation.copy(s.r[i])
      dummy.scale.setScalar(scale)
      dummy.updateMatrix()
      m.setMatrixAt(i, dummy.matrix)
    }
    m.instanceMatrix.needsUpdate = true
  })
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, CONFETTI]} visible={false} frustumCulled={false}>
      <planeGeometry args={[0.09, 0.14]} />
      <meshBasicMaterial side={THREE.DoubleSide} toneMapped={false} />
    </instancedMesh>
  )
}

function Shaker({ win, fail, children }: { win: number; fail: number; children: ReactNode }) {
  const g = useRef<THREE.Group>(null)
  const shake = useRef(0)
  const bounce = useRef(0)
  useEffect(() => {
    if (fail && !prefersReducedMotion()) shake.current = 0.6
  }, [fail])
  useEffect(() => {
    if (win && !prefersReducedMotion()) bounce.current = 1
  }, [win])
  useFrame((s, dt) => {
    const o = g.current
    if (!o) return
    shake.current = Math.max(0, shake.current - dt)
    bounce.current = Math.max(0, bounce.current - dt * 1.2)
    const k = shake.current * shake.current
    o.position.x = Math.sin(s.clock.elapsedTime * 55) * 0.12 * k
    o.position.y = Math.sin(bounce.current * Math.PI * 3) * 0.12 * bounce.current
    o.rotation.z = Math.sin(s.clock.elapsedTime * 40) * 0.015 * k
  })
  return <group ref={g}>{children}</group>
}

export type PuzzleStageProps = {
  theme: PuzzleTheme
  accent: string
  children: ReactNode
  camera?: { position: [number, number, number]; fov?: number }
  target?: [number, number, number]
  orbit?: boolean | { minDistance?: number; maxDistance?: number; maxPolarAngle?: number; autoRotate?: boolean }
  snow?: boolean
  win?: number
  fail?: number
  confettiAt?: [number, number, number]
  fog?: [number, number]
  className?: string
}

export function PuzzleStage({
  theme,
  accent,
  children,
  camera = { position: [0, 2.2, 7.5], fov: 45 },
  target = [0, 1, 0],
  orbit = false,
  snow = true,
  win = 0,
  fail = 0,
  confettiAt = [0, 1.5, 0],
  fog = [9, 26],
  className = 'absolute inset-0',
}: PuzzleStageProps) {
  const pal = puzzlePalette(theme, accent)
  const colors = useMemo(() => [accent, '#ff5d6c', '#7fe3ff', '#ffffff', '#9cff8a', '#ffd34d', '#c58bff'], [accent])
  const orbitOpts = typeof orbit === 'object' ? orbit : {}
  const env = useEnv()
  return (
    <div className={className}>
      <Canvas
        dpr={[1, 1.5]}
        shadows="percentage"
        camera={{ position: camera.position, fov: camera.fov ?? 45, near: 0.1, far: 120 }}
        gl={{ antialias: true, preserveDrawingBuffer: false }}
        onCreated={({ camera: c }) => c.lookAt(...target)}
      >
        <color attach="background" args={[pal.bg]} />
        <fog attach="fog" args={[pal.fog, fog[0], fog[1]]} />
        <hemisphereLight args={[pal.hemiSky, pal.hemiGround, theme === 'light' ? 0.9 : 0.55]} />
        <ambientLight color={pal.ambient} intensity={theme === 'light' ? 0.35 : 0.25} />
        <directionalLight
          position={[4, 8, 5]}
          intensity={theme === 'light' ? 1.6 : 0.9}
          color={pal.key}
          castShadow
          shadow-mapSize={[1024, 1024]}
          shadow-camera-left={-8}
          shadow-camera-right={8}
          shadow-camera-top={8}
          shadow-camera-bottom={-8}
        />
        <pointLight position={[-5, 3, -3]} intensity={theme === 'light' ? 18 : 30} color={pal.rim} distance={18} />
        <pointLight position={[0, 2.5, 4]} intensity={8} color={accent} distance={10} />
        <Environment resolution={128} frames={1}>
          <Lightformer form="rect" intensity={theme === 'light' ? 2.5 : 1.2} color={pal.key} position={[0, 5, -6]} scale={[10, 3, 1]} />
          <Lightformer form="ring" intensity={2} color={accent} position={[-5, 1, 2]} scale={3} />
          <Lightformer form="rect" intensity={1.5} color={pal.rim} position={[6, 2, 0]} rotation-y={-Math.PI / 2} scale={[6, 2, 1]} />
        </Environment>
        <Shaker win={win} fail={fail}>
          {children}
        </Shaker>
        {snow && <Snow color={pal.snow} count={env.calm ? 70 : env.coarse ? 160 : 260} />}
        <Sparkles count={env.coarse ? 24 : 40} scale={[12, 5, 6]} position={[0, 2.5, -1]} size={2.5} speed={0.3} color={accent} opacity={0.7} />
        <Confetti trigger={win} origin={confettiAt} colors={colors} />
        {orbit ? (
          <OrbitControls
            target={target}
            enablePan={false}
            minDistance={orbitOpts.minDistance ?? 3}
            maxDistance={orbitOpts.maxDistance ?? 14}
            maxPolarAngle={orbitOpts.maxPolarAngle ?? Math.PI / 2.1}
            autoRotate={orbitOpts.autoRotate && !env.calm}
            autoRotateSpeed={0.4}
            makeDefault
          />
        ) : (
          // touch has no hover: a tap would yank the camera toward the finger, so phones get a still view
          <Parallax target={target} still={env.calm || env.coarse} />
        )}
      </Canvas>
    </div>
  )
}

/** Gentle mouse parallax for fixed-camera scenes — makes the diorama feel tangible. */
function Parallax({ target, still }: { target: [number, number, number]; still?: boolean }) {
  const base = useRef<THREE.Vector3 | null>(null)
  const [tx, ty, tz] = target
  const look = useMemo(() => new THREE.Vector3(tx, ty, tz), [tx, ty, tz])
  useFrame((s, dt) => {
    if (!base.current) base.current = s.camera.position.clone()
    const b = base.current
    const k = 1 - Math.exp(-dt * 3)
    const px = still ? 0 : s.pointer.x
    const py = still ? 0 : s.pointer.y
    s.camera.position.x += (b.x + px * 0.45 - s.camera.position.x) * k
    s.camera.position.y += (b.y + py * 0.25 - s.camera.position.y) * k
    s.camera.lookAt(look)
  })
  return null
}

/** Simple snowy ground disc that receives shadows. */
export function PuzzleGround({ color, radius = 14, y = 0 }: { color: string; radius?: number; y?: number }) {
  return (
    <mesh rotation-x={-Math.PI / 2} position={[0, y, 0]} receiveShadow>
      <circleGeometry args={[radius, 48]} />
      <meshStandardMaterial color={color} roughness={0.95} />
    </mesh>
  )
}

/**
 * Scale factor that keeps a `contentW` × `contentH` (world units, at `distance` from the camera) diorama fully
 * on screen for the canvas' real aspect. Phones held sideways often give a stage only a narrow column, so a
 * layout tuned for a wide desktop canvas would be cropped. Render-prop; recomputes only on resize.
 */
export function FitToView({
  contentW,
  contentH,
  distance,
  base = 1,
  marginX = 0.92,
  marginY = 0.86,
  children,
}: {
  contentW: number
  contentH: number
  distance: number
  base?: number
  marginX?: number
  marginY?: number
  children: (scale: number) => ReactNode
}) {
  const size = useThree((s) => s.size)
  const fov = useThree((s) => (s.camera as THREE.PerspectiveCamera).fov ?? 45)
  const visH = 2 * distance * Math.tan(THREE.MathUtils.degToRad(fov / 2))
  const visW = (visH * size.width) / Math.max(1, size.height)
  const scale = Math.min(base, (visW * marginX) / Math.max(0.1, contentW), (visH * marginY) / Math.max(0.1, contentH))
  return <>{children(scale)}</>
}
