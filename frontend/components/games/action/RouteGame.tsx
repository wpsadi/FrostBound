'use client'
/* eslint-disable react-hooks/refs, react-hooks/purity -- R3F idiom: per-frame mutation of refs/buffers & random particle seeds */
/**
 * ROUTE — rotate frozen path tiles so warm lantern-light can flow from the left gate to the right.
 * Board from a deterministic seed; rotations shared live (`rot:<i>`). Connected tiles glow in a wave.
 */
import { useFrame } from '@react-three/fiber'
import { useOptimisticShared } from '../lib/optimistic'
import { Html, Sparkles, Stars } from '@react-three/drei'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { sfx } from '@/lib/audio/sfx'
import type { EngineProps } from '../types'
import { E, N, S, W, generateRoute, routeReach } from '../lib/boards'
import {
  Bursts, Chip, GameCanvas, KickGroup, Popup, ResultLayer, Shell, palette, readNum, useBursts, useKick, useShake, useSubmitOnce, useTimeouts,
  useWinFallback, userColor,
  HintTag,
} from './common'
import { celebrate } from '../ui/juice'
import { useT } from '@/lib/i18n/client'

const TILE = 1.25
const isCoarse = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches

/** Desktop keeps the classic view; phones (short, wide area) get a closer, steeper camera so tiles are thumb-sized. */
function cameraFor(n: number, coarse: boolean): [number, number, number] {
  if (!coarse) return [0, n * 1.7 + 2.5, n * 1.0 + 2.5]
  const depth = n * TILE + 0.6
  const ang = (62 * Math.PI) / 180
  const d = (depth * Math.sin(ang)) / (2 * Math.tan((45 * Math.PI) / 360) * 0.72)
  return [0, Math.sin(ang) * d, Math.cos(ang) * d]
}

export function RouteGame(props: EngineProps<'route'>) {
  const t = useT()
  const { activity, me, present, shared, patchShared, submit, busy, lastResult, theme, accent } = props
  const { gridSize, from, to } = activity.data
  const pal = palette(theme)
  const board = useMemo(() => generateRoute(gridSize, activity.id), [gridSize, activity.id])
  const n = board.n

  const [state, setPending] = useOptimisticShared(shared as Record<string, unknown>)
  const rot = useMemo(
    () => board.base.map((_, i) => {
      const v = state[`rot:${i}`]
      return typeof v === 'number' ? ((v % 4) + 4) % 4 : board.initialRot[i]
    }),
    [state, board],
  )
  const lastTurner = (i: number) => {
    const v = state[`rotby:${i}`]
    return typeof v === 'string' ? v : null
  }
  const reach = useMemo(() => routeReach(n, board.base, rot, board.fromRow, board.toRow), [n, board, rot])
  const order = useMemo(() => {
    const m = new Map<number, number>()
    Array.from(reach.reached).forEach((c, k) => m.set(c, k))
    return m
  }, [reach])
  const connected = reach.connected
  const moves = Object.entries(state)
    .filter(([k]) => k.startsWith('rmoves:'))
    .reduce((s, [, v]) => s + readNum(v), 0)
  const myMoves = readNum(state[`rmoves:${me}`])

  const { bursts, spawn, remove } = useBursts()
  const { ref: shakeRef, shake } = useShake()
  const kick = useKick()
  const coarse = useMemo(isCoarse, [])
  const cam = useMemo(() => cameraFor(n, coarse), [n, coarse])
  const later = useTimeouts()
  const [popup, setPopup] = useState({ text: '', color: accent, k: 0 })
  const submitOnce = useSubmitOnce(submit)
  const best = useRef(reach.reached.size)
  useWinFallback({ won: connected, attemptKey: `route:${activity.id}`, payload: () => ({ success: true, score: Math.max(50, 1000 - moves * 12) }), me, present, busy, lastResult, submitOnce })

  const posOf = (i: number): [number, number, number] => [((i % n) - (n - 1) / 2) * TILE, 0, (Math.floor(i / n) - (n - 1) / 2) * TILE]

  const turn = (i: number) => {
    if (connected || busy || lastResult?.ok) return
    const nr = (rot[i] + 1) % 4
    const nm = myMoves + 1
    const patch: Record<string, unknown> = { [`rot:${i}`]: nr, [`rotby:${i}`]: me, [`rmoves:${me}`]: nm }
    setPending((p) => ({ ...p, ...patch }))
    patchShared(patch)
    sfx.play('click', { pitch: 0.9 + Math.random() * 0.2 })
    const nextRot = rot.slice()
    nextRot[i] = nr
    const r = routeReach(n, board.base, nextRot, board.fromRow, board.toRow)
    const p = posOf(i)
    if (r.connected) {
      sfx.play('unlock')
      sfx.play('cheer')
      kick.kick(1.6)
      Array.from(r.reached).forEach((c, k) => {
        const q = posOf(c)
        later(() => spawn([q[0], 0.5, q[2]], pal.glow, { count: 14, speed: 2 }), k * 60)
      })
      setPopup((q) => ({ text: t('game.route.open'), color: pal.glow, k: q.k + 1 }))
      celebrate(null, undefined, { ms: 0, sound: null, colors: [pal.glow, accent, '#ffffff', '#ffd68a'] })
      const payload = { success: true, score: Math.max(50, 1000 - (moves + 1) * 12) }
      // let the light race along the path before the verdict goes out
      later(() => submitOnce(`route:${activity.id}`, payload), 750)
    } else if (r.reached.size > best.current) {
      sfx.note(Math.min(7, r.reached.size % 8), 'chimes', 0.35)
      spawn([p[0], 0.4, p[2]], accent, { count: 12, speed: 1.6 })
      kick.kick(0.6)
    } else if (r.reached.size < reach.reached.size) {
      // that turn broke the glow — a soft "hmm" and a tiny wobble, nothing scary
      sfx.play('vote', { volume: 0.4, pitch: 0.85 })
      shake(0.25)
      kick.kick(0.5, 'bad')
    } else {
      // a neutral turn still puffs a little frost so every tap feels physical
      spawn([p[0], 0.3, p[2]], pal.snow, { count: 6, speed: 1, size: 0.1 })
    }
    best.current = Math.max(best.current, r.reached.size)
  }

  // light-up sound when a teammate extends the path
  const prevSize = useRef(reach.reached.size)
  useEffect(() => {
    if (reach.reached.size > prevSize.current && !connected) sfx.play('chime', { volume: 0.5 })
    prevSize.current = reach.reached.size
  }, [reach.reached.size, connected])

  const half = (n * TILE) / 2
  return (
    <Shell
      theme={theme}
      shakeRef={shakeRef}
      hud={
        <>
          <Chip theme={theme} label={t('game.route.route')} value={`${from} → ${to}`} accent={accent} />
          <Chip theme={theme} label={t('game.route.lit')} value={`${reach.reached.size} / ≥${board.solution.length}`} />
          <Chip theme={theme} label={t('game.route.teamTurns')} value={moves} />
          <span className="contents phone-l:hidden"><Chip theme={theme} label={t('game.yours')} value={myMoves} /></span>
        </>
      }
      bottom={
        <HintTag>
          {t(coarse ? 'game.route.hintTap' : 'game.route.hintClick')}<span className="phone-l:hidden">{t('game.route.shared')}</span>
        </HintTag>
      }
      overlay={connected || lastResult?.ok ? <ResultLayer theme={theme} accent={accent} ended={connected} localWin busy={busy} lastResult={lastResult} /> : null}
    >
      <GameCanvas theme={theme} camera={{ position: cam, fov: 45 }} fog={[18, 40]}>
        <KickGroup kick={kick}>
        {theme === 'dark' && <Stars radius={60} depth={20} count={1200} factor={3} fade />}
        <mesh rotation-x={-Math.PI / 2} position={[0, -0.25, 0]}>
          <planeGeometry args={[60, 60]} />
          <meshStandardMaterial color={pal.snow} roughness={1} />
        </mesh>
        <mesh position={[0, -0.15, 0]}>
          <boxGeometry args={[n * TILE + 0.5, 0.2, n * TILE + 0.5]} />
          <meshStandardMaterial color={theme === 'dark' ? '#1d2a55' : '#c9e4f5'} metalness={0.3} roughness={0.25} />
        </mesh>
        {board.base.map((mask, i) => (
          <Tile
            key={i}
            mask={mask}
            rot={rot[i]}
            position={posOf(i)}
            lit={order.get(i) ?? -1}
            connected={connected}
            theme={theme}
            accent={accent}
            turner={lastTurner(i)}
            onTurn={() => turn(i)}
          />
        ))}
        <Gate side="from" label={from} position={[-half - 0.9, 0, posOf(board.fromRow * n)[2]]} lit theme={theme} accent={accent} />
        <Gate side="to" label={to} position={[half + 0.9, 0, posOf(board.toRow * n)[2]]} lit={connected} theme={theme} accent={accent} />
        <Sparkles count={50} scale={[n * 1.6, 2, n * 1.6]} position={[0, 1, 0]} size={2.5} speed={0.3} color={pal.glow} />
        <Bursts bursts={bursts} remove={remove} />
        </KickGroup>
      </GameCanvas>
      <Popup text={popup.text} color={popup.color} k={popup.k} />
    </Shell>
  )
}

const ARMS: [number, [number, number]][] = [
  [N, [0, -1]],
  [E, [1, 0]],
  [S, [0, 1]],
  [W, [-1, 0]],
]

function Tile({
  mask, rot, position, lit, connected, theme, accent, turner, onTurn,
}: {
  mask: number
  rot: number
  position: [number, number, number]
  lit: number
  connected: boolean
  theme: 'light' | 'dark'
  accent: string
  turner: string | null
  onTurn: () => void
}) {
  const pal = palette(theme)
  const spin = useRef<THREE.Group>(null)
  const unwrapped = useRef(rot)
  const prev = useRef(rot)
  const mats = useRef<THREE.MeshStandardMaterial[]>([])
  const hover = useRef(false)
  const bump = useRef(0)
  if (prev.current !== rot) {
    unwrapped.current += (rot - prev.current + 4) % 4
    prev.current = rot
    bump.current = 1
  }
  const glowColor = useMemo(() => new THREE.Color(connected ? pal.glow : accent), [connected, pal.glow, accent])
  const dimColor = useMemo(() => new THREE.Color(theme === 'dark' ? '#3b4f8a' : '#8fb4cc'), [theme])
  useFrame((st, dt) => {
    const g = spin.current
    if (!g) return
    const t = st.clock.elapsedTime
    g.rotation.y = THREE.MathUtils.damp(g.rotation.y, (-unwrapped.current * Math.PI) / 2, 12, dt)
    bump.current = Math.max(0, bump.current - dt * 3)
    g.position.y = 0.12 + Math.sin(bump.current * Math.PI) * 0.25 + (hover.current ? 0.06 : 0)
    const on = lit >= 0
    const wave = on ? 0.5 + 0.5 * Math.sin(t * 4 - lit * 0.6) : 0
    const list = mats.current
    const col = on ? glowColor : dimColor
    const ei = on ? 1.2 + wave * (connected ? 2.5 : 1.2) : hover.current ? 0.35 : 0.08
    for (let k = 0; k < list.length; k++) {
      const m = list[k]
      if (!m) continue
      m.color.copy(col)
      m.emissive.copy(col)
      m.emissiveIntensity = ei
    }
  })
  const reg = (m: THREE.MeshStandardMaterial | null, k: number) => {
    if (m) mats.current[k] = m
  }
  return (
    <group position={position}>
      <mesh position={[0, 0.02, 0]}>
        <boxGeometry args={[TILE * 0.94, 0.16, TILE * 0.94]} />
        <meshStandardMaterial color={theme === 'dark' ? '#2a3a70' : '#e9f6ff'} roughness={0.3} metalness={0.1} />
      </mesh>
      {turner && (
        <mesh position={[TILE * 0.38, 0.11, TILE * 0.38]} rotation-x={-Math.PI / 2}>
          <circleGeometry args={[0.06, 10]} />
          <meshBasicMaterial color={userColor(turner)} toneMapped={false} />
        </mesh>
      )}
      <group
        ref={spin}
        position={[0, 0.12, 0]}
        onClick={(e) => {
          e.stopPropagation()
          // touch has no hover-out: drop the lift after a tap so tiles don't stay raised
          if ((e.nativeEvent as PointerEvent).pointerType && (e.nativeEvent as PointerEvent).pointerType !== 'mouse') hover.current = false
          onTurn()
        }}
        onPointerOver={(e) => {
          e.stopPropagation()
          hover.current = true
          document.body.style.cursor = 'pointer'
        }}
        onPointerOut={() => {
          hover.current = false
          document.body.style.cursor = 'default'
        }}
      >
        {/* invisible hit area */}
        <mesh visible={false}>
          <boxGeometry args={[TILE * 0.94, 0.3, TILE * 0.94]} />
          <meshBasicMaterial />
        </mesh>
        <mesh>
          <cylinderGeometry args={[0.17, 0.17, 0.12, 16]} />
          <meshStandardMaterial ref={(m) => reg(m, 0)} toneMapped={false} />
        </mesh>
        {ARMS.filter(([bit]) => mask & bit).map(([bit, [dx, dz]], k) => (
          <mesh key={bit} position={[dx * TILE * 0.25, 0, dz * TILE * 0.25]}>
            <boxGeometry args={[dx ? TILE * 0.5 : 0.26, 0.1, dz ? TILE * 0.5 : 0.26]} />
            <meshStandardMaterial ref={(m) => reg(m, k + 1)} toneMapped={false} />
          </mesh>
        ))}
      </group>
    </group>
  )
}

function Gate({ side, label, position, lit, theme, accent }: { side: 'from' | 'to'; label: string; position: [number, number, number]; lit: boolean; theme: 'light' | 'dark'; accent: string }) {
  const pal = palette(theme)
  const light = useRef<THREE.PointLight>(null)
  useFrame((st, dt) => {
    if (light.current) light.current.intensity = THREE.MathUtils.damp(light.current.intensity, lit ? 4 + Math.sin(st.clock.elapsedTime * 5) * 0.6 : 0.2, 4, dt)
  })
  const color = side === 'from' ? accent : pal.glow
  return (
    <group position={position}>
      <mesh position={[side === 'from' ? 0.45 : -0.45, 0.12, 0]}>
        <boxGeometry args={[0.6, 0.1, 0.26]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={lit ? 2 : 0.2} toneMapped={false} />
      </mesh>
      {[-0.35, 0.35].map((z) => (
        <mesh key={z} position={[0, 0.6, z]}>
          <cylinderGeometry args={[0.07, 0.09, 1.2, 8]} />
          <meshStandardMaterial color={pal.wood} />
        </mesh>
      ))}
      <mesh position={[0, 1.25, 0]} rotation-x={Math.PI / 2}>
        <torusGeometry args={[0.35, 0.06, 8, 24, Math.PI]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={lit ? 2.5 : 0.2} toneMapped={false} />
      </mesh>
      <mesh position={[0, 1.1, 0]}>
        <boxGeometry args={[0.22, 0.28, 0.22]} />
        <meshStandardMaterial color="#ffd27a" emissive="#ffb347" emissiveIntensity={lit ? 3 : 0.1} toneMapped={false} />
      </mesh>
      <pointLight ref={light} position={[0, 1.4, 0]} color={color} distance={5} />
      <Html position={[0, 1.9, 0]} center distanceFactor={9} zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
        <div className="rounded-full px-3 py-1 text-sm font-black whitespace-nowrap text-white shadow-lg" style={{ background: color, boxShadow: `0 0 16px ${color}` }}>
          {side === 'from' ? '◉ ' : '★ '}
          {label}
        </div>
      </Html>
    </group>
  )
}
