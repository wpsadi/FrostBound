'use client'
/* eslint-disable react-hooks/immutability -- R3F idiom: per-frame mutation of refs/buffers & random particle seeds */
/**
 * MAZE — a snowy hedge maze (moonlit ice maze in dark theme). Walk with WASD/arrows to the goal.
 * Friends inside the activity appear as glowing markers (shared `pos:<username>`, ~5Hz).
 * Footprints trail behind you; press M for an overhead map view.
 */
import { useFrame, useThree } from '@react-three/fiber'
import { Html, Sparkles, Stars } from '@react-three/drei'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { ItemModel } from '@/components/three/assets/items'
import { sfx } from '@/lib/audio/sfx'
import type { EngineProps } from '../types'
import { generateMaze, type Maze } from '../lib/maze'
import { clamp, makeRng } from '../lib/rng'
import {
  Bar, Bursts, Chip, GameCanvas, KickGroup, Popup, ResultLayer, Shell, fmtTime, palette, useBursts, useKeys, useKick, useShake, useSubmitOnce,
  useTimeouts, userColor,
  HintTag,
} from './common'
import { SandGlass } from '../ui/Materials'
import { celebrate } from '../ui/juice'

type Pos = { x: number; z: number; t?: number }
const RADIUS = 0.26
const SPEED = 3.3
const FOOTPRINTS = 80
const isCoarse = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches

/** BFS distance (in blocks) from the goal to every open block — drives the "warmth" progress bar. */
function distFromGoal(maze: Maze): Int32Array {
  const { dim, walls } = maze
  const dist = new Int32Array(dim * dim).fill(-1)
  const q = new Int32Array(dim * dim)
  let head = 0
  let tail = 0
  const g = maze.goal.y * dim + maze.goal.x
  dist[g] = 0
  q[tail++] = g
  while (head < tail) {
    const i = q[head++]
    const x = i % dim
    const y = (i - x) / dim
    for (let k = 0; k < 4; k++) {
      const nx = x + (k === 0 ? 1 : k === 1 ? -1 : 0)
      const ny = y + (k === 2 ? 1 : k === 3 ? -1 : 0)
      if (nx < 0 || ny < 0 || nx >= dim || ny >= dim) continue
      const j = ny * dim + nx
      if (walls[j] || dist[j] >= 0) continue
      dist[j] = dist[i] + 1
      q[tail++] = j
    }
  }
  return dist
}

// scratch objects for the per-frame code (never allocate inside useFrame)
const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _e = new THREE.Euler()
const _v = new THREE.Vector3()
const _one = new THREE.Vector3(1, 1, 1)
const _camTarget = new THREE.Vector3()
const _look = new THREE.Vector3()

export function MazeGame(props: EngineProps<'maze'>) {
  const { activity, playerCount, me, present, shared, patchShared, submit, busy, lastResult, theme, accent } = props
  const { size, goalName, goalAsset } = activity.data
  const pal = palette(theme)
  const scaled = clamp(size + (playerCount <= 2 ? -1 : playerCount >= 5 ? 1 : 0), 5, 16)
  const maze = useMemo(() => generateMaze(scaled, activity.id), [scaled, activity.id])

  const player = useRef({ x: maze.start.x + 0.5, z: maze.start.y + 0.5, heading: 0, moving: false })
  const [reached, setReached] = useState(false)
  const [mapView, setMapView] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [steps, setSteps] = useState(0)
  const [popup, setPopup] = useState({ text: '', color: accent, k: 0 })
  const { bursts, spawn, remove } = useBursts()
  const submitOnce = useSubmitOnce(submit)
  const later = useTimeouts()
  const { ref: shakeRef, shake } = useShake()
  const kick = useKick()
  const coarse = useMemo(isCoarse, [])
  const startedAt = useRef(0)
  const fromGoal = useMemo(() => distFromGoal(maze), [maze])
  const totalDist = Math.max(1, fromGoal[maze.start.y * maze.dim + maze.start.x])

  useEffect(() => {
    startedAt.current = performance.now()
    const id = window.setInterval(() => setElapsed((performance.now() - startedAt.current) / 1000), 500)
    return () => window.clearInterval(id)
  }, [])

  const keys = useKeys((k) => {
    if (k === 'm') setMapView((v) => !v)
  })

  const others = useMemo(() => {
    const out: { name: string; pos: Pos }[] = []
    for (const name of present) {
      if (name === me) continue
      const v = shared[`pos:${name}`] as Pos | undefined
      if (v && typeof v.x === 'number' && typeof v.z === 'number') out.push({ name, pos: v })
    }
    return out
  }, [present, me, shared])

  const won = reached || !!lastResult?.ok

  const onReach = useCallback(() => {
    if (reached) return
    setReached(true)
    sfx.play('unlock')
    sfx.play('cheer')
    const g = maze.goal
    spawn(toWorld(maze, g.x + 0.5, g.y + 0.5, 1.2), pal.glow, { count: 70, speed: 5 })
    spawn(toWorld(maze, g.x + 0.5, g.y + 0.5, 1.2), accent, { count: 40, speed: 3 })
    setPopup((p) => ({ text: `${goalName}!`, color: pal.glow, k: p.k + 1 }))
    const t = (performance.now() - startedAt.current) / 1000
    kick.kick(1.6)
    celebrate(null, undefined, { ms: 0, sound: null, colors: [pal.glow, accent, '#ffffff', '#ffd68a'] })
    later(() => spawn(toWorld(maze, g.x + 0.5, g.y + 0.5, 1.6), '#ffffff', { count: 50, speed: 4 }), 260)
    const payload = { success: true, score: Math.max(50, Math.round(1200 - t * 6)) }
    // a moment to bask in the glow before the verdict goes out
    later(() => submitOnce(`maze:${activity.id}`, payload), 750)
  }, [reached, maze, spawn, pal.glow, accent, goalName, submitOnce, activity.id, later, kick])

  // bumping a hedge: a soft "fwump" of snow and a tiny wobble — never punishing
  const lastBump = useRef(0)
  const onBump = useCallback(() => {
    const now = performance.now()
    if (now - lastBump.current < 650) return
    lastBump.current = now
    sfx.play('vote', { volume: 0.3, pitch: 0.8 })
    shake(0.2)
    kick.kick(0.4, 'bad')
    const p = player.current
    spawn(toWorld(maze, p.x, p.z, 0.8), '#ffffff', { count: 8, speed: 1.2 })
  }, [shake, spawn, maze, kick])

  // warmth = how much of the path to the goal is behind you (recomputed on every footstep re-render)
  const here = Math.floor(player.current.z) * maze.dim + Math.floor(player.current.x)
  const dHere = fromGoal[here] ?? -1
  const warmth = dHere >= 0 ? Math.max(0, Math.min(1, 1 - dHere / totalDist)) : 0
  const band = Math.floor(warmth * 4)
  const bestBand = useRef(0)
  useEffect(() => {
    if (band <= bestBand.current || band >= 4) return
    bestBand.current = band
    sfx.play('chime', { volume: 0.55, pitch: 1 + band * 0.12 })
    kick.kick(0.5)
    const w = toWorld(maze, player.current.x, player.current.z, 1.2)
    spawn(w, pal.glow, { count: 18, speed: 2.2 })
    setPopup((q) => ({ text: band === 3 ? 'So close! 🔥' : band === 2 ? 'Getting warmer…' : 'On the trail!', color: pal.glow, k: q.k + 1 }))
  }, [band, kick, maze, spawn, pal.glow])

  const sendPos = useCallback((x: number, z: number) => patchShared({ [`pos:${me}`]: { x, z, t: Date.now() } }), [patchShared, me])

  const dpad = (k: string) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault()
      e.currentTarget.setPointerCapture?.(e.pointerId)
      keys.current.add(k)
      sfx.play('tick', { volume: 0.3 })
    },
    onPointerUp: () => keys.current.delete(k),
    onPointerCancel: () => keys.current.delete(k),
    onLostPointerCapture: () => keys.current.delete(k),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  })

  const goalDist = maze.dist[maze.goal.y * maze.dim + maze.goal.x]

  return (
    <Shell
      theme={theme}
      shakeRef={shakeRef}
      hud={
        <>
          <Chip theme={theme} label="Find" value={goalName} accent={accent} />
          <Chip theme={theme} label="Time" value={<span className="inline-flex items-center gap-1"><SandGlass className="text-xs" />{fmtTime(elapsed)}</span>} />
          <Chip theme={theme} label={warmth > 0.75 ? 'Warmth 🔥' : 'Warmth'} value={<Bar value={warmth} max={1} accent={pal.glow} theme={theme} />} accent={pal.glow} pulse={warmth > 0.85 && !won} />
          <span className="contents phone-l:hidden">
            <Chip theme={theme} label="Steps" value={steps} />
            <Chip theme={theme} label="Maze" value={`${maze.size}×${maze.size}`} />
          </span>
          {others.length > 0 && (
            <div className={`pointer-events-auto flex items-center gap-1 frame fb-chip px-2.5 py-1.5`}>
              {others.map((o) => (
                <span key={o.name} className="rounded-full px-2 py-0.5 text-xs font-bold text-white" style={{ background: userColor(o.name) }}>
                  {o.name}
                </span>
              ))}
            </div>
          )}
        </>
      }
      bottom={
        <div className="pointer-events-auto flex items-end gap-3 [@media(orientation:landscape)_and_(max-height:500px)]:w-full [@media(orientation:landscape)_and_(max-height:500px)]:justify-between">
          <div className="grid touch-none grid-cols-3 gap-1 select-none">
            <span />
            <DBtn theme={theme} {...dpad('arrowup')}>▲</DBtn>
            <span />
            <DBtn theme={theme} {...dpad('arrowleft')}>◀</DBtn>
            <DBtn theme={theme} {...dpad('arrowdown')}>▼</DBtn>
            <DBtn theme={theme} {...dpad('arrowright')}>▶</DBtn>
          </div>
          <button
            type="button"
            onClick={() => (sfx.play('open'), setMapView((v) => !v))}
            className="chip min-h-11 min-w-11 px-3.5 py-2.5 text-xs font-bold"
          >
            🗺 {mapView ? 'Follow' : 'Map'}<span className="phone-l:hidden"> (M)</span>
          </button>
          <HintTag className="hidden sm:block">{coarse ? 'Drag on the snow or use the pad to walk to the glow' : 'WASD / arrows · or drag on the snow to walk'}</HintTag>
        </div>
      }
      overlay={won ? <ResultLayer theme={theme} accent={accent} ended={reached} localWin busy={busy} lastResult={lastResult} /> : null}
    >
      <GameCanvas theme={theme} camera={{ position: [0, 10, 8], fov: 50 }} fog={mapView ? false : [9, 26]}>
        <KickGroup kick={kick}>
        {theme === 'dark' && <Stars radius={60} depth={20} count={1500} factor={3} fade />}
        <MazeWorld maze={maze} theme={theme} accent={accent} />
        <Goal maze={maze} asset={goalAsset} glow={pal.glow} accent={accent} />
        <PlayerRig
          maze={maze}
          player={player}
          keys={keys}
          frozen={won}
          mapView={mapView}
          accent={accent}
          me={me}
          onReach={onReach}
          onBump={onBump}
          onStep={setSteps}
          sendPos={sendPos}
        />
        {others.map((o) => (
          <Friend key={o.name} maze={maze} name={o.name} pos={o.pos} />
        ))}
        <Bursts bursts={bursts} remove={remove} />
        </KickGroup>
      </GameCanvas>
      <Popup text={popup.text} color={popup.color} k={popup.k} />
      {goalDist > 0 && !won && <div className="sr-only">Goal is {goalDist} blocks away</div>}
    </Shell>
  )
}

function DBtn({ theme, children, ...rest }: { theme: 'light' | 'dark'; children: React.ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className="chip size-11 touch-none text-sm font-black active:scale-90 active:brightness-125" data-mode={theme} {...rest}>
      {children}
    </button>
  )
}

function toWorld(maze: Maze, bx: number, bz: number, y = 0): [number, number, number] {
  return [bx - maze.dim / 2, y, bz - maze.dim / 2]
}

function MazeWorld({ maze, theme, accent }: { maze: Maze; theme: 'light' | 'dark'; accent: string }) {
  const pal = palette(theme)
  const dark = theme === 'dark'
  const body = useRef<THREE.InstancedMesh>(null)
  const cap = useRef<THREE.InstancedMesh>(null)
  const walls = useMemo(() => {
    const out: [number, number][] = []
    for (let y = 0; y < maze.dim; y++) for (let x = 0; x < maze.dim; x++) if (maze.walls[y * maze.dim + x]) out.push([x, y])
    return out
  }, [maze])
  const lanterns = useMemo(() => {
    const rng = makeRng(`lanterns:${maze.dim}:${maze.walls.length}`)
    return rng
      .shuffle(walls.filter(([x, y]) => x > 0 && y > 0 && x < maze.dim - 1 && y < maze.dim - 1))
      .slice(0, Math.max(6, Math.floor(maze.size * 1.4)))
      .map(([x, y]) => ({ x, y, c: rng.pick(pal.festive) }))
  }, [walls, maze, pal.festive])
  useEffect(() => {
    const m = new THREE.Matrix4()
    const col = new THREE.Color()
    walls.forEach(([x, y], i) => {
      const h = 1.3 + (((x * 7 + y * 13) % 5) / 5) * 0.25
      m.makeScale(1, h, 1)
      m.setPosition(x - maze.dim / 2 + 0.5, h / 2, y - maze.dim / 2 + 0.5)
      body.current?.setMatrixAt(i, m)
      col.set(dark ? '#6f9cff' : '#2f6b45').offsetHSL(((x * 3 + y * 5) % 7) * 0.006 - 0.02, 0, ((x + y) % 3) * 0.03)
      body.current?.setColorAt(i, col)
      m.makeScale(1.04, 0.18, 1.04)
      m.setPosition(x - maze.dim / 2 + 0.5, h + 0.05, y - maze.dim / 2 + 0.5)
      cap.current?.setMatrixAt(i, m)
    })
    if (body.current) {
      body.current.instanceMatrix.needsUpdate = true
      if (body.current.instanceColor) body.current.instanceColor.needsUpdate = true
    }
    if (cap.current) cap.current.instanceMatrix.needsUpdate = true
  }, [walls, maze, dark])
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, 0]}>
        <planeGeometry args={[maze.dim + 30, maze.dim + 30]} />
        <meshStandardMaterial color={pal.snow} roughness={1} />
      </mesh>
      <instancedMesh ref={body} args={[undefined, undefined, walls.length]} key={`b${walls.length}`}>
        <boxGeometry args={[1, 1, 1]} />
        {dark ? (
          <meshStandardMaterial color="#ffffff" emissive="#3550b8" emissiveIntensity={0.35} roughness={0.15} metalness={0.2} transparent opacity={0.88} />
        ) : (
          <meshStandardMaterial color="#ffffff" roughness={0.9} />
        )}
      </instancedMesh>
      <instancedMesh ref={cap} args={[undefined, undefined, walls.length]} key={`c${walls.length}`}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color={dark ? '#e6f0ff' : '#ffffff'} roughness={1} />
      </instancedMesh>
      {lanterns.map((l, i) => (
        <mesh key={i} position={toWorld(maze, l.x + 0.5, l.y + 0.5, 1.75)}>
          <sphereGeometry args={[0.12, 10, 8]} />
          <meshStandardMaterial color={l.c} emissive={l.c} emissiveIntensity={3} toneMapped={false} />
        </mesh>
      ))}
      <Sparkles count={80} scale={[maze.dim, 3, maze.dim]} position={[0, 1.5, 0]} size={2.5} speed={0.3} color={dark ? '#b9d4ff' : '#fff1c9'} />
      <pointLight position={toWorld(maze, maze.start.x + 0.5, maze.start.y + 0.5, 2)} color={accent} intensity={2} distance={5} />
    </group>
  )
}

function Goal({ maze, asset, glow, accent }: { maze: Maze; asset: Parameters<typeof ItemModel>[0]['kind']; glow: string; accent: string }) {
  const g = useRef<THREE.Group>(null)
  const pos = toWorld(maze, maze.goal.x + 0.5, maze.goal.y + 0.5)
  useFrame((st) => {
    if (!g.current) return
    g.current.rotation.y = st.clock.elapsedTime
    g.current.position.y = 0.25 + Math.sin(st.clock.elapsedTime * 2) * 0.1
  })
  return (
    <group position={pos}>
      <group ref={g}>
        <ItemModel kind={asset} glow scale={0.7} />
      </group>
      <pointLight position={[0, 1.4, 0]} color={glow} intensity={5} distance={7} />
      <mesh position={[0, 6, 0]}>
        <cylinderGeometry args={[0.25, 0.45, 12, 16, 1, true]} />
        <meshBasicMaterial color={glow} transparent opacity={0.15} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.02, 0]}>
        <ringGeometry args={[0.35, 0.45, 32]} />
        <meshBasicMaterial color={accent} toneMapped={false} />
      </mesh>
      <Sparkles count={24} scale={[1.2, 2.5, 1.2]} position={[0, 1.2, 0]} size={5} speed={0.8} color={glow} />
    </group>
  )
}

function PlayerRig({
  maze, player, keys, frozen, mapView, accent, me, onReach, onBump, onStep, sendPos,
}: {
  maze: Maze
  player: React.RefObject<{ x: number; z: number; heading: number; moving: boolean }>
  keys: React.RefObject<Set<string>>
  frozen: boolean
  mapView: boolean
  accent: string
  me: string
  onReach: () => void
  onBump: () => void
  onStep: (n: number) => void
  sendPos: (x: number, z: number) => void
}) {
  const { camera, gl } = useThree()
  const body = useRef<THREE.Group>(null)
  // touch / mouse drag on the canvas acts as a virtual joystick (screen up = north)
  const drag = useRef<{ id: number; x0: number; y0: number; dx: number; dz: number } | null>(null)
  useEffect(() => {
    const el = gl.domElement
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return
      drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dz: 0 }
      el.setPointerCapture?.(e.pointerId)
    }
    const move = (e: PointerEvent) => {
      const d = drag.current
      if (!d || d.id !== e.pointerId) return
      const mx = e.clientX - d.x0
      const my = e.clientY - d.y0
      const dead = 16
      d.dx = Math.abs(mx) > dead && Math.abs(mx) > Math.abs(my) * 0.45 ? Math.sign(mx) : 0
      d.dz = Math.abs(my) > dead && Math.abs(my) > Math.abs(mx) * 0.45 ? Math.sign(my) : 0
    }
    const up = (e: PointerEvent) => {
      if (drag.current?.id === e.pointerId) drag.current = null
    }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
    }
  }, [gl])
  const prints = useRef<THREE.InstancedMesh>(null)
  const st8 = useRef({ lastSend: 0, sentX: -1, sentZ: -1, travelled: 0, printIdx: 0, steps: 0, lookAt: new THREE.Vector3() })
  const isWall = (x: number, z: number) => {
    const bx = Math.floor(x)
    const bz = Math.floor(z)
    if (bx < 0 || bz < 0 || bx >= maze.dim || bz >= maze.dim) return true
    return maze.walls[bz * maze.dim + bx]
  }
  const blocked = (x: number, z: number) =>
    isWall(x - RADIUS, z - RADIUS) || isWall(x + RADIUS, z - RADIUS) || isWall(x - RADIUS, z + RADIUS) || isWall(x + RADIUS, z + RADIUS)
  /**
   * Corner assist (big for thumbs): pushing straight into a wall while slightly off a corridor's centre
   * slides you sideways onto the centre line, so you never have to line up pixel-perfectly.
   */
  const assist = (p: { x: number; z: number }, movingX: boolean, dir: number, step: number) => {
    if (movingX) {
      const cz = Math.floor(p.z) + 0.5
      if (isWall(p.x + dir * (RADIUS + 0.06), cz)) return
      const n = Math.sign(cz - p.z) * Math.min(Math.abs(cz - p.z), step)
      if (n && !blocked(p.x, p.z + n)) p.z += n
    } else {
      const cx = Math.floor(p.x) + 0.5
      if (isWall(cx, p.z + dir * (RADIUS + 0.06))) return
      const n = Math.sign(cx - p.x) * Math.min(Math.abs(cx - p.x), step)
      if (n && !blocked(p.x + n, p.z)) p.x += n
    }
  }

  useEffect(() => {
    // hide footprints initially
    const m = new THREE.Matrix4().makeScale(0, 0, 0)
    for (let i = 0; i < FOOTPRINTS; i++) prints.current?.setMatrixAt(i, m)
    if (prints.current) prints.current.instanceMatrix.needsUpdate = true
  }, [])

  useFrame((state, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05)
    const p = player.current
    const k = keys.current
    let dx = 0
    let dz = 0
    if (!frozen) {
      if (k.has('arrowup') || k.has('w')) dz -= 1
      if (k.has('arrowdown') || k.has('s')) dz += 1
      if (k.has('arrowleft') || k.has('a')) dx -= 1
      if (k.has('arrowright') || k.has('d')) dx += 1
      if (drag.current) {
        dx += drag.current.dx
        dz += drag.current.dz
      }
      dx = Math.sign(dx)
      dz = Math.sign(dz)
    }
    const len = Math.hypot(dx, dz)
    p.moving = len > 0
    if (len) {
      const sx = (dx / len) * SPEED * dt
      const sz = (dz / len) * SPEED * dt
      const ox = p.x
      const oz = p.z
      if (!blocked(p.x + sx, p.z)) p.x += sx
      else if (!dz) assist(p, true, dx, SPEED * dt * 0.8)
      if (!blocked(p.x, p.z + sz)) p.z += sz
      else if (!dx) assist(p, false, dz, SPEED * dt * 0.8)
      const moved = Math.hypot(p.x - ox, p.z - oz)
      if (moved < 1e-4) onBump()
      const target = Math.atan2(dx, dz)
      let diff = target - p.heading
      diff = Math.atan2(Math.sin(diff), Math.cos(diff))
      p.heading += diff * Math.min(1, dt * 12)
      const s = st8.current
      s.travelled += moved
      if (s.travelled > 0.45) {
        s.travelled = 0
        s.steps++
        onStep(s.steps)
        if (s.steps % 2 === 0) sfx.play('step', { volume: 0.25 })
        const side = s.steps % 2 ? 1 : -1
        _q.setFromEuler(_e.set(-Math.PI / 2, 0, -p.heading))
        const ox2 = Math.cos(p.heading) * 0.08 * side
        const oz2 = -Math.sin(p.heading) * 0.08 * side
        _v.set(p.x - maze.dim / 2 + ox2, 0.015, p.z - maze.dim / 2 + oz2)
        _m.compose(_v, _q, _one)
        prints.current?.setMatrixAt(s.printIdx % FOOTPRINTS, _m)
        if (prints.current) prints.current.instanceMatrix.needsUpdate = true
        s.printIdx++
      }
    }
    const wx = p.x - maze.dim / 2
    const wz = p.z - maze.dim / 2
    const b = body.current
    if (b) {
      b.position.set(wx, p.moving ? Math.abs(Math.sin(state.clock.elapsedTime * 12)) * 0.06 : 0, wz)
      b.rotation.y = p.heading
      b.rotation.z = p.moving ? Math.sin(state.clock.elapsedTime * 12) * 0.06 : 0
    }
    // camera
    if (mapView) _camTarget.set(0, maze.dim * 1.15, maze.dim * 0.35)
    else _camTarget.set(wx, 7.5, wz + 5.2)
    camera.position.lerp(_camTarget, 1 - Math.exp(-dt * 4))
    if (mapView) _look.set(0, 0, 0)
    else _look.set(wx, 0, wz - 0.6)
    st8.current.lookAt.lerp(_look, 1 - Math.exp(-dt * 6))
    camera.lookAt(st8.current.lookAt)
    // goal
    const g = maze.goal
    if (!frozen && Math.hypot(p.x - (g.x + 0.5), p.z - (g.y + 0.5)) < 0.6) onReach()
    // share position ~5Hz
    const now = state.clock.elapsedTime
    const s = st8.current
    if (now - s.lastSend > 0.2 && (Math.abs(p.x - s.sentX) > 0.05 || Math.abs(p.z - s.sentZ) > 0.05)) {
      s.lastSend = now
      s.sentX = p.x
      s.sentZ = p.z
      sendPos(Math.round(p.x * 100) / 100, Math.round(p.z * 100) / 100)
    }
  })
  return (
    <>
      <group ref={body}>
        <Snowfolk color={userColor(me)} accent={accent} />
        <pointLight position={[0, 1.2, 0]} color="#ffd9a0" intensity={2.5} distance={4.5} />
      </group>
      <instancedMesh ref={prints} args={[undefined, undefined, FOOTPRINTS]}>
        <circleGeometry args={[0.07, 8]} />
        <meshBasicMaterial color={accent} transparent opacity={0.45} toneMapped={false} />
      </instancedMesh>
    </>
  )
}

function Snowfolk({ color, accent }: { color: string; accent: string }) {
  return (
    <group scale={0.62}>
      <mesh position={[0, 0.38, 0]}>
        <sphereGeometry args={[0.38, 20, 16]} />
        <meshStandardMaterial color="#ffffff" roughness={0.8} />
      </mesh>
      <mesh position={[0, 0.9, 0]}>
        <sphereGeometry args={[0.27, 20, 16]} />
        <meshStandardMaterial color="#ffffff" roughness={0.8} />
      </mesh>
      <mesh position={[0, 0.7, 0]} rotation-x={Math.PI / 2}>
        <torusGeometry args={[0.24, 0.06, 8, 20]} />
        <meshStandardMaterial color={color} />
      </mesh>
      <mesh position={[0, 0.9, 0.27]} rotation-x={Math.PI / 2}>
        <coneGeometry args={[0.05, 0.22, 8]} />
        <meshStandardMaterial color="#ff8a3d" />
      </mesh>
      <mesh position={[0, 1.22, 0]}>
        <coneGeometry args={[0.24, 0.4, 14]} />
        <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={0.3} />
      </mesh>
      <mesh position={[0, 1.45, 0]}>
        <sphereGeometry args={[0.07, 8, 8]} />
        <meshStandardMaterial color="#ffffff" emissive="#ffffff" emissiveIntensity={0.5} />
      </mesh>
      {[-0.09, 0.09].map((x) => (
        <mesh key={x} position={[x, 0.96, 0.24]}>
          <sphereGeometry args={[0.03, 6, 6]} />
          <meshBasicMaterial color="#222" />
        </mesh>
      ))}
    </group>
  )
}

function Friend({ maze, name, pos }: { maze: Maze; name: string; pos: Pos }) {
  const g = useRef<THREE.Group>(null)
  const target = toWorld(maze, pos.x, pos.z)
  const color = userColor(name)
  useFrame((st, dt) => {
    const c = g.current
    if (!c) return
    c.position.x = THREE.MathUtils.damp(c.position.x, target[0], 8, dt)
    c.position.z = THREE.MathUtils.damp(c.position.z, target[2], 8, dt)
    c.position.y = 0.15 + Math.sin(st.clock.elapsedTime * 3) * 0.05
  })
  return (
    <group ref={g} position={target}>
      <Snowfolk color={color} accent={color} />
      <mesh position={[0, 1.4, 0]}>
        <sphereGeometry args={[0.12, 10, 8]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </mesh>
      <pointLight position={[0, 1, 0]} color={color} intensity={1.5} distance={3} />
      <Html position={[0, 1.75, 0]} center distanceFactor={8} zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
        <div className="rounded-full px-2 py-0.5 text-xs font-black whitespace-nowrap text-white" style={{ background: color, boxShadow: `0 0 12px ${color}` }}>
          {name}
        </div>
      </Html>
    </group>
  )
}
