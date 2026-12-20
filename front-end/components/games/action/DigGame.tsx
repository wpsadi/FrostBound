'use client'
/* eslint-disable react-hooks/purity -- R3F idiom: per-frame mutation of refs/buffers & random particle seeds */
/**
 * DIG — a field of packed snow blocks. Numbers tell how many unstable blocks touch a cell; the
 * ground glows warmer near the buried treasure. Dig 3 unstable blocks and the drift collapses.
 * Board is generated from the activity id (same for all), dug cells shared as `cell:<i>`.
 */
import { useFrame } from '@react-three/fiber'
import { useOptimisticShared } from '../lib/optimistic'
import { RoundedBox, Sparkles, Stars } from '@react-three/drei'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { ItemModel } from '@/components/three/assets/items'
import type { AssetKey } from '@/lib/game/schema'
import { sfx } from '@/lib/audio/sfx'
import type { EngineProps } from '../types'
import { floodReveal, generateDig, type DigBoard } from '../lib/boards'
import {
  Bursts, Chip, GameCanvas, KickGroup, Popup, ResultLayer, Shell, makeTextTexture, palette, readNum, useBursts, useKick, useShake,
  useSubmitOnce, useTimeouts, userColor,
  HintTag,
} from './common'
import { celebrate } from '../ui/juice'

const MAX_COLLAPSES = 3
type CellVal = { by: string; a: number }

const LONG_PRESS_MS = 420
const isCoarse = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches

/**
 * Camera that frames the field. Desktop keeps the classic 3/4 view; touch phones (short, wide game area)
 * get a steeper, closer view so each block is a fat thumb target instead of a 23px sliver.
 */
function cameraFor(n: number, coarse: boolean): [number, number, number] {
  if (!coarse) return [0, n * 1.25 + 1.5, n * 1.05 + 2]
  const depth = n * 1.08
  const ang = (64 * Math.PI) / 180
  const d = (depth * Math.sin(ang)) / (2 * Math.tan((45 * Math.PI) / 360) * 0.72)
  return [0, Math.sin(ang) * d, Math.cos(ang) * d]
}

const heatColor = (d: number) => {
  const t = Math.min(1, d / 5)
  return new THREE.Color().setHSL(0.07 + t * 0.5, 0.85, 0.55 - t * 0.08)
}

export function DigGame(props: EngineProps<'dig'>) {
  const { activity, playerCount, me, shared, patchShared, submit, busy, lastResult, theme, accent } = props
  const { gridSize, treasure, treasureName, hazards } = activity.data
  const pal = palette(theme)

  const [state, setPending] = useOptimisticShared(shared as Record<string, unknown>)
  const attempt = readNum(state['dig:attempt'])
  const hz = Math.max(2, hazards + (playerCount >= 5 ? 1 : playerCount <= 2 ? -1 : 0))
  const board = useMemo(() => generateDig(gridSize, hz, attempt ? `${activity.id}:${attempt}` : activity.id), [gridSize, hz, activity.id, attempt])
  const n = board.n

  const dugBy = (i: number): string | null => {
    const v = state[`cell:${i}`] as CellVal | undefined
    return v && v.a === attempt ? v.by : null
  }
  const flagBy = (i: number): string | null => {
    const v = state[`flag:${attempt}:${i}`]
    return typeof v === 'string' && v ? v : null
  }
  const cells = Array.from({ length: n * n }, (_, i) => i)
  const collapses = cells.filter((i) => board.hazard[i] && dugBy(i)).length
  const found = !!dugBy(board.treasure)
  const won = found && collapses < MAX_COLLAPSES
  const lost = !won && collapses >= MAX_COLLAPSES
  const ended = won || lost
  const dugCount = cells.filter((i) => dugBy(i)).length

  const { bursts, spawn, remove } = useBursts()
  const { ref: shakeRef, shake } = useShake()
  const kick = useKick()
  const coarse = useMemo(isCoarse, [])
  const cam = useMemo(() => cameraFor(n, coarse), [n, coarse])
  const [popup, setPopup] = useState({ text: '', color: accent, k: 0 })
  const submitOnce = useSubmitOnce(submit)
  const later = useTimeouts()
  const [flagMode, setFlagMode] = useState(false)
  const myDecisive = useRef<Set<string>>(new Set())
  const bestHeat = useRef(99)

  const posOf = (i: number): [number, number, number] => [(i % n) - (n - 1) / 2, 0, Math.floor(i / n) - (n - 1) / 2].map((v, k) => (k === 1 ? v : v * 1.08)) as [number, number, number]

  const dig = (i: number) => {
    if (flagMode) return toggleFlag(i)
    if (ended || busy || lastResult?.ok || dugBy(i) || flagBy(i)) return
    const p = posOf(i)
    const patch: Record<string, unknown> = {}
    if (board.hazard[i]) {
      patch[`cell:${i}`] = { by: me, a: attempt } satisfies CellVal
      const c = collapses + 1
      // a soft "whumpf" — dramatic, but never punishing
      sfx.play('splat', { volume: 0.6 })
      sfx.play('drum', { pitch: 0.6, volume: 0.7 })
      shake(0.9)
      kick.kick(1.2, 'bad')
      spawn([p[0], 0.5, p[2]], '#8fb3ff', { count: 50, speed: 4.5 })
      spawn([p[0], 0.5, p[2]], '#ffffff', { count: 30, speed: 3 })
      setPopup((q) => ({ text: c >= MAX_COLLAPSES ? 'The drift collapses!' : `Collapse! ${c}/${MAX_COLLAPSES}`, color: '#ff6b6b', k: q.k + 1 }))
      if (c >= MAX_COLLAPSES) {
        myDecisive.current.add(`${attempt}`)
        submitOnce(`dig:${attempt}`, { success: false, score: dugCount * 5 })
      }
    } else {
      const reveal = i === board.treasure ? [i] : floodReveal(board, i, (j) => !!dugBy(j) || j === board.treasure || !!flagBy(j))
      reveal.forEach((j) => (patch[`cell:${j}`] = { by: me, a: attempt } satisfies CellVal))
      sfx.play('pop', { pitch: 0.9 + Math.random() * 0.3 })
      kick.kick(i === board.treasure ? 1.6 : Math.min(1, 0.35 + reveal.length * 0.06))
      spawn([p[0], 0.6, p[2]], pal.snow, { count: 16 + reveal.length * 2, speed: 2.4 })
      if (i === board.treasure) {
        sfx.play('unlock')
        sfx.play('cheer')
        spawn([p[0], 1, p[2]], pal.glow, { count: 60, speed: 5 })
        spawn([p[0], 1, p[2]], accent, { count: 40, speed: 3.5 })
        setPopup((q) => ({ text: `${treasureName}!`, color: pal.glow, k: q.k + 1 }))
        celebrate(null, undefined, { ms: 0, sound: null, colors: [pal.glow, accent, '#ffffff', '#ffd68a'] })
        later(() => spawn([p[0], 1.4, p[2]], '#ffffff', { count: 50, speed: 4 }), 250)
        const payload = { success: true, score: Math.max(50, 500 - collapses * 120 - dugCount * 4) }
        later(() => submitOnce(`dig:${attempt}`, payload), 700)
      } else {
        const h = board.heat[i]
        if (h < bestHeat.current) {
          bestHeat.current = h
          if (h <= 2) setPopup((q) => ({ text: h <= 1 ? 'Hot! 🔥' : 'Warmer…', color: '#ff9a4a', k: q.k + 1 }))
        }
      }
    }
    setPending((q) => ({ ...q, ...patch }))
    patchShared(patch)
  }

  const toggleFlag = (i: number) => {
    if (ended || dugBy(i)) return
    sfx.play(flagBy(i) ? 'tick' : 'pop', { volume: 0.6, pitch: 1.3 })
    if (!flagBy(i)) {
      const p = posOf(i)
      spawn([p[0], 1.1, p[2]], '#ff6b6b', { count: 10, speed: 1.6, size: 0.12 })
    }
    try { navigator.vibrate?.(12) } catch { /* not supported */ }
    const patch = { [`flag:${attempt}:${i}`]: flagBy(i) ? null : me }
    setPending((q) => ({ ...q, ...patch }))
    patchShared(patch)
  }

  const retry = () => {
    sfx.play('magic')
    bestHeat.current = 99
    const patch = { 'dig:attempt': attempt + 1 }
    setPending(patch)
    patchShared(patch)
  }

  // react to teammates' collapses
  const prevCollapses = useRef(collapses)
  useEffect(() => {
    if (collapses > prevCollapses.current) { shake(0.8); kick.kick(0.8, 'bad') }
    prevCollapses.current = collapses
  }, [collapses, shake, kick])

  return (
    <Shell
      theme={theme}
      shakeRef={shakeRef}
      hud={
        <>
          <Chip theme={theme} label="Find" value={treasureName} accent={accent} />
          <Chip
            theme={theme}
            label="Stability"
            value={
              <span className="tracking-widest">
                {Array.from({ length: MAX_COLLAPSES }, (_, k) => (k < MAX_COLLAPSES - collapses ? '❄️' : '💥')).join('')}
              </span>
            }
            pulse={collapses === MAX_COLLAPSES - 1 && !ended}
            accent={collapses === MAX_COLLAPSES - 1 ? '#ff6b6b' : undefined}
          />
          <Chip theme={theme} label="Dug" value={`${dugCount} / ${n * n}`} />
          <span className="contents phone-l:hidden"><Chip theme={theme} label="Unstable blocks" value={hz} /></span>
        </>
      }
      bottom={
        <>
          <button
            type="button"
            aria-pressed={flagMode}
            onClick={() => {
              sfx.play('click', { volume: 0.6 })
              setFlagMode((f) => !f)
            }}
            className={`frame pointer-events-auto min-h-11 rounded-full! px-4 py-2 text-sm font-extrabold ${flagMode ? 'fb-throb' : ''}`}
            style={{ ['--glow' as string]: accent, boxShadow: flagMode ? `0 0 0 2px ${accent}, 0 0 18px ${accent}` : undefined }}
            title="Toggle flag mode (or long-press / right-click a block)"
          >
            {flagMode ? '🚩 Flagging' : '⛏️ Digging'}
          </button>
          <HintTag>
            {flagMode ? 'tap blocks to plant / lift a flag' : coarse ? 'tap to dig · hold to flag' : 'click to dig · right-click to flag'}
            <span className="phone-l:hidden"> · numbers = unstable neighbours · glow = 🔥 warmer / ❄ colder</span>
            <span className="hidden phone-l:inline"> · 🔢 unstable near · 🔥 warmer</span>
          </HintTag>
        </>
      }
      overlay={
        ended || lastResult?.ok ? (
          <ResultLayer
            theme={theme}
            accent={accent}
            ended={ended}
            localWin={won}
            busy={busy}
            lastResult={lastResult}
            onRetry={retry}
            detail={lost ? 'The snow gave way three times — fresh field, same treasure!' : undefined}
          />
        ) : null
      }
    >
      <GameCanvas theme={theme} camera={{ position: cam, fov: 45 }} fog={[18, 40]}>
        <KickGroup kick={kick}>
        {theme === 'dark' && <Stars radius={60} depth={20} count={1200} factor={3} fade />}
        <Field n={n} theme={theme} accent={accent} />
        <BoardNumbers board={board} posOf={posOf} dugBy={dugBy} />
        {cells.map((i) => (
          <Block
            key={`${attempt}:${i}`}
            index={i}
            position={posOf(i)}
            dug={dugBy(i)}
            flag={flagBy(i)}
            hazard={board.hazard[i]}
            theme={theme}
            onDig={() => dig(i)}
            onFlag={() => toggleFlag(i)}
          />
        ))}
        <TreasureView asset={treasure} position={posOf(board.treasure)} revealed={found} glow={pal.glow} />
        <Bursts bursts={bursts} remove={remove} />
        </KickGroup>
      </GameCanvas>
      <Popup text={popup.text} color={popup.color} k={popup.k} />
    </Shell>
  )
}

function Field({ n, theme, accent }: { n: number; theme: 'light' | 'dark'; accent: string }) {
  const pal = palette(theme)
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.02, 0]}>
        <planeGeometry args={[60, 60]} />
        <meshStandardMaterial color={pal.snow} roughness={1} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.01, 0]}>
        <planeGeometry args={[n * 1.08 + 0.4, n * 1.08 + 0.4]} />
        <meshStandardMaterial color={theme === 'dark' ? '#2b2440' : '#6b4a33'} roughness={1} />
      </mesh>
      {/* rope fence with lanterns */}
      {[0, 1, 2, 3].map((k) => {
        const h = (n * 1.08) / 2 + 0.7
        const corners: [number, number][] = [
          [-h, -h],
          [h, -h],
          [h, h],
          [-h, h],
        ]
        const [x, z] = corners[k]
        return (
          <group key={k} position={[x, 0, z]}>
            <mesh position={[0, 0.5, 0]}>
              <cylinderGeometry args={[0.07, 0.09, 1, 8]} />
              <meshStandardMaterial color={pal.wood} />
            </mesh>
            <mesh position={[0, 1.1, 0]}>
              <boxGeometry args={[0.25, 0.3, 0.25]} />
              <meshStandardMaterial color="#ffcf7a" emissive="#ffb347" emissiveIntensity={2.5} toneMapped={false} />
            </mesh>
            <pointLight position={[0, 1.3, 0]} color={k % 2 ? accent : '#ffb347'} intensity={2.5} distance={6} />
          </group>
        )
      })}
      <Sparkles count={50} scale={[n + 4, 3, n + 4]} position={[0, 1.5, 0]} size={2.5} speed={0.3} color={pal.glow} />
    </group>
  )
}

function BoardNumbers({ board, posOf, dugBy }: { board: DigBoard; posOf: (i: number) => [number, number, number]; dugBy: (i: number) => string | null }) {
  const tex = useMemo(
    () => Array.from({ length: 9 }, (_, k) => makeTextTexture(k ? String(k) : '', { w: 128, h: 128, fg: '#ffffff', font: '900 {px}px system-ui, sans-serif', radius: 20 })),
    [],
  )
  useEffect(() => () => tex.forEach((t) => t.dispose()), [tex])
  return (
    <group>
      {board.numbers.map((num, i) => {
        const by = dugBy(i)
        if (!by) return null
        const p = posOf(i)
        if (board.hazard[i]) {
          return (
            <group key={i} position={[p[0], 0, p[2]]}>
              {[0, 1, 2, 3, 4].map((k) => (
                <mesh key={k} position={[Math.cos(k * 1.3) * 0.25, 0.1 + (k % 2) * 0.08, Math.sin(k * 1.3) * 0.25]} rotation={[k, k * 2, 0]}>
                  <dodecahedronGeometry args={[0.16 + (k % 3) * 0.04]} />
                  <meshStandardMaterial color="#6f86b8" roughness={0.5} />
                </mesh>
              ))}
              <mesh rotation-x={-Math.PI / 2} position={[0, 0.01, 0]}>
                <circleGeometry args={[0.45, 20]} />
                <meshBasicMaterial color="#ff4d4d" transparent opacity={0.35} toneMapped={false} />
              </mesh>
            </group>
          )
        }
        const col = heatColor(board.heat[i])
        return (
          <group key={i} position={[p[0], 0.005, p[2]]}>
            <mesh rotation-x={-Math.PI / 2}>
              <planeGeometry args={[0.98, 0.98]} />
              <meshStandardMaterial color={col} emissive={col} emissiveIntensity={board.heat[i] <= 1 ? 0.9 : 0.35} roughness={0.9} toneMapped={false} />
            </mesh>
            {num > 0 && (
              <mesh rotation-x={-Math.PI / 2} position={[0, 0.01, 0]}>
                <planeGeometry args={[0.8, 0.8]} />
                <meshBasicMaterial map={tex[num]} transparent toneMapped={false} />
              </mesh>
            )}
            <mesh rotation-x={-Math.PI / 2} position={[0.34, 0.012, 0.34]}>
              <circleGeometry args={[0.07, 10]} />
              <meshBasicMaterial color={userColor(by)} toneMapped={false} />
            </mesh>
          </group>
        )
      })}
    </group>
  )
}

function Block({
  index, position, dug, flag, hazard, theme, onDig, onFlag,
}: {
  index: number
  position: [number, number, number]
  dug: string | null
  flag: string | null
  hazard: boolean
  theme: 'light' | 'dark'
  onDig: () => void
  onFlag: () => void
}) {
  const g = useRef<THREE.Group>(null)
  const mat = useRef<THREE.MeshStandardMaterial>(null)
  const hover = useRef(false)
  const press = useRef<{ timer: number; fired: boolean; lastFlag: number }>({ timer: 0, fired: false, lastFlag: 0 })
  const pal = palette(theme)
  // long-press (touch) and right-click both flag; dedupe so Android's long-press contextmenu doesn't toggle twice
  const flagOnce = () => {
    const now = performance.now()
    if (now - press.current.lastFlag < 650) return
    press.current.lastFlag = now
    onFlag()
  }
  const cancelPress = () => {
    if (press.current.timer) window.clearTimeout(press.current.timer)
    press.current.timer = 0
  }
  useEffect(() => cancelPress, [])
  useFrame((st, dt) => {
    const c = g.current
    if (!c) return
    const t = st.clock.elapsedTime
    const s = dug ? 0.001 : 1
    const cur = THREE.MathUtils.damp(c.scale.x, s, dug ? 7 : 10, dt)
    c.scale.setScalar(Math.max(0.001, cur))
    c.visible = cur > 0.02
    const lift = hover.current && !dug ? 0.12 : 0
    c.position.y = THREE.MathUtils.damp(c.position.y, 0.42 + lift + (dug ? (hazard ? -0.6 : 0.8) : 0), 8, dt)
    c.rotation.y = dug ? c.rotation.y + dt * 6 : Math.sin(t * 0.5 + index) * 0.01
    if (mat.current) mat.current.emissiveIntensity = THREE.MathUtils.damp(mat.current.emissiveIntensity, hover.current && !dug ? 0.45 : 0.04, 10, dt)
  })
  return (
    <group position={[position[0], 0, position[2]]}>
      <group
        ref={g}
        position={[0, 0.42, 0]}
        onPointerDown={(e) => {
          e.stopPropagation()
          press.current.fired = false
          if (e.pointerType === 'mouse' || dug) return
          hover.current = true
          cancelPress()
          press.current.timer = window.setTimeout(() => {
            press.current.timer = 0
            press.current.fired = true
            hover.current = false
            flagOnce()
          }, LONG_PRESS_MS)
        }}
        onPointerUp={() => {
          cancelPress()
          if (!press.current.fired) hover.current = false
        }}
        onPointerLeave={cancelPress}
        onClick={(e) => {
          e.stopPropagation()
          if (press.current.fired) {
            press.current.fired = false
            return
          }
          onDig()
        }}
        onContextMenu={(e) => {
          e.stopPropagation()
          e.nativeEvent.preventDefault()
          cancelPress()
          press.current.fired = true
          flagOnce()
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
        <RoundedBox args={[0.96, 0.84, 0.96]} radius={0.12} smoothness={3}>
          <meshStandardMaterial ref={mat} color={theme === 'dark' ? '#cfe0ff' : '#ffffff'} emissive={pal.glow} emissiveIntensity={0.04} roughness={0.85} />
        </RoundedBox>
        <mesh position={[0, 0.43, 0]} rotation-x={-Math.PI / 2}>
          <circleGeometry args={[0.3, 16]} />
          <meshStandardMaterial color={theme === 'dark' ? '#e6f0ff' : '#f4f8ff'} roughness={1} />
        </mesh>
        {flag && (
          <group position={[0.2, 0.42, 0.2]}>
            <mesh position={[0, 0.3, 0]}>
              <cylinderGeometry args={[0.02, 0.02, 0.6, 6]} />
              <meshStandardMaterial color="#5a3d2b" />
            </mesh>
            <mesh position={[0.13, 0.5, 0]}>
              <boxGeometry args={[0.26, 0.17, 0.02]} />
              <meshStandardMaterial color={userColor(flag)} emissive={userColor(flag)} emissiveIntensity={0.8} />
            </mesh>
          </group>
        )}
      </group>
    </group>
  )
}

function TreasureView({ asset, position, revealed, glow }: { asset: AssetKey; position: [number, number, number]; revealed: boolean; glow: string }) {
  const g = useRef<THREE.Group>(null)
  const beam = useRef<THREE.Mesh>(null)
  useFrame((st, dt) => {
    if (!g.current) return
    g.current.visible = revealed
    g.current.position.y = THREE.MathUtils.damp(g.current.position.y, revealed ? 0.6 + Math.sin(st.clock.elapsedTime * 2) * 0.1 : -1, 4, dt)
    g.current.rotation.y += dt * 1.2
    if (beam.current) beam.current.scale.y = THREE.MathUtils.damp(beam.current.scale.y, revealed ? 1 : 0.01, 3, dt)
  })
  return (
    <group position={[position[0], 0, position[2]]}>
      <group ref={g} position={[0, -1, 0]} visible={false}>
        <ItemModel kind={asset} glow scale={0.8} />
        <pointLight color={glow} intensity={6} distance={5} position={[0, 0.8, 0]} />
      </group>
      <mesh ref={beam} position={[0, 4, 0]} scale={[1, 0.01, 1]} visible={revealed}>
        <cylinderGeometry args={[0.35, 0.5, 8, 20, 1, true]} />
        <meshBasicMaterial color={glow} transparent opacity={0.18} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  )
}
