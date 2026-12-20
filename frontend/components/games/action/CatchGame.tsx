'use client'
/* eslint-disable react-hooks/refs, react-hooks/immutability -- R3F idiom: per-frame mutation of refs/buffers & random particle seeds */
/**
 * CATCH — steer a little sleigh to catch falling treasures and dodge the hazards.
 * Everyone's catches add to one team total (`catch:<username>` = my count) — a cooperative relay.
 */
import { useFrame, useThree } from '@react-three/fiber'
import { Stars } from '@react-three/drei'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { ItemModel } from '@/components/three/assets/items'
import type { AssetKey } from '@/lib/game/schema'
import { sfx } from '@/lib/audio/sfx'
import type { EngineProps } from '../types'
import {
  Bar, Bursts, Chip, GameCanvas, HintTag, IntroCard, KickGroup, Popup, ResultLayer, Shell, fmtTime, palette, readNum, useBursts, useKeys, useKick,
  useShake, useSubmitOnce, useTimeouts, userColor,
} from './common'
import { celebrate } from '../ui/juice'
import { CandleTimer } from '../ui/Materials'

const GOOD_SLOTS = 12
const BAD_SLOTS = 6
const X_MAX = 5.2
const TOP = 8

type Faller = { active: boolean; x: number; y: number; vy: number; spin: number; wobble: number }
type World = {
  running: boolean
  t: number
  spawnAcc: number
  basketX: number
  basketV: number
  targetX: number | null
  stun: number
  /** 0..1 springy squash after a catch */
  bump: number
  good: Faller[]
  bad: Faller[]
}

/** touch-first phones: fingers are slower than a mouse, so treasures fall a bit slower and the sleigh catches a bit wider */
const isCoarse = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches

const mkFaller = (): Faller => ({ active: false, x: 0, y: -10, vy: 0, spin: 0, wobble: 0 })

export function CatchGame(props: EngineProps<'catch'>) {
  const { activity, playerCount, me, present, shared, patchShared, submit, busy, lastResult, perks, theme, accent } = props
  const { catchItem, avoidItem, target, seconds } = activity.data
  const pal = palette(theme)
  const duration = Math.round(seconds * (perks.scout ? 1.2 : 1))

  const [attempt, setAttempt] = useState(0)
  const [running, setRunning] = useState(false)
  const [ended, setEnded] = useState(false)
  const [mine, setMine] = useState(0)
  const [combo, setCombo] = useState(0)
  const [timeLeft, setTimeLeft] = useState(duration)
  const [popup, setPopup] = useState({ text: '', color: accent, k: 0 })
  const { bursts, spawn, remove } = useBursts()
  const { ref: shakeRef, shake } = useShake()
  const kick = useKick()
  const coarse = useMemo(isCoarse, [])
  const submitOnce = useSubmitOnce(submit)
  const later = useTimeouts()
  const mineRef = useRef(0)
  const comboRef = useRef(0)
  const scoreRef = useRef(0)

  const world = useRef<World>({
    running: false, t: 0, spawnAcc: 0, basketX: 0, basketV: 0, targetX: null, stun: 0, bump: 0,
    good: Array.from({ length: GOOD_SLOTS }, mkFaller),
    bad: Array.from({ length: BAD_SLOTS }, mkFaller),
  })

  const others = Object.entries(shared)
    .filter(([k]) => k.startsWith('catch:') && k !== `catch:${me}` && present.includes(k.slice(6)))
    .map(([k, v]) => ({ name: k.slice(6), n: readNum(v) }))
  const team = mine + others.reduce((s, o) => s + o.n, 0)
  const teamWon = team >= target

  const keys = useKeys()

  const start = () => {
    sfx.unlock()
    sfx.play('whoosh')
    const w = world.current
    w.running = true
    w.t = 0
    w.spawnAcc = 0
    w.basketX = 0
    w.stun = 0
    w.good.forEach((f) => (f.active = false))
    w.bad.forEach((f) => (f.active = false))
    mineRef.current = 0
    comboRef.current = 0
    scoreRef.current = 0
    setMine(0)
    setCombo(0)
    setTimeLeft(duration)
    setEnded(false)
    setRunning(true)
    setAttempt((a) => a + 1)
    patchShared({ [`catch:${me}`]: 0 })
  }

  const finish = useCallback(
    (success: boolean, a: number) => {
      const w = world.current
      if (!w.running) return
      w.running = false
      setRunning(false)
      setEnded(true)
      const payload = { success, score: scoreRef.current }
      if (success) {
        // a beat of sleigh-bell glory before the verdict goes out
        sfx.play('cheer')
        celebrate(shakeRef.current, undefined, { ms: 0, colors: [accent, '#ffd68a', '#ffffff', '#ff8a9a'] })
        spawn([w.basketX, 1.6, 0], accent, { count: 60, speed: 5 })
        later(() => submitOnce(`catch:${a}`, payload), 700)
      } else {
        sfx.play('fail', { volume: 0.6 })
        submitOnce(`catch:${a}`, payload)
      }
    },
    [submitOnce, later, accent, spawn, shakeRef],
  )

  // a teammate pushed the team over the target: we're done (they submit)
  useEffect(() => {
    if (teamWon && world.current.running) {
      world.current.running = false
      setRunning(false)
      setEnded(true)
      sfx.play('cheer')
    }
  }, [teamWon])

  const onCatch = useCallback(
    (kind: 'good' | 'bad', x: number) => {
      if (kind === 'good') {
        mineRef.current += 1
        comboRef.current += 1
        scoreRef.current += 10 + Math.min(comboRef.current, 10) * 2
        setMine(mineRef.current)
        setCombo(comboRef.current)
        world.current.bump = 1
        kick.kick(comboRef.current % 5 === 0 ? 1.4 : 0.6)
        sfx.play('coin', { pitch: 1 + Math.min(comboRef.current, 8) * 0.05 })
        spawn([x, 1.2, 0], pal.glow, { count: 22, speed: 2.6 })
        if (comboRef.current % 5 === 0) {
          setPopup((p) => ({ text: `Combo ×${comboRef.current}!`, color: pal.glow, k: p.k + 1 }))
          spawn([x, 1.4, 0], accent, { count: 40, speed: 4 })
        }
        patchShared({ [`catch:${me}`]: mineRef.current })
        const teamNow = mineRef.current + others.reduce((s, o) => s + o.n, 0)
        if (teamNow >= target) finish(true, attempt)
      } else {
        mineRef.current = Math.max(0, mineRef.current - 1)
        comboRef.current = 0
        setMine(mineRef.current)
        setCombo(0)
        // soft thump + a little wobble — a nudge, not a punishment
        sfx.play('splat', { volume: 0.55 })
        shake(0.55)
        kick.kick(1, 'bad')
        spawn([x, 1.2, 0], '#ff5b5b', { count: 30, speed: 3.5 })
        setPopup((p) => ({ text: 'Ouch! −1', color: '#ff6b6b', k: p.k + 1 }))
        patchShared({ [`catch:${me}`]: mineRef.current })
      }
    },
    [pal.glow, accent, spawn, shake, kick, patchShared, me, others, target, finish, attempt],
  )
  const onMiss = useCallback(() => {
    if (comboRef.current > 0) {
      comboRef.current = 0
      setCombo(0)
    }
  }, [])

  // timer
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => {
      const left = duration - world.current.t
      setTimeLeft(left)
      if (left <= 0) finish(false, attempt)
      else if (left <= 5.05 && left > 4.9) sfx.play('tick')
    }, 200)
    return () => window.clearInterval(id)
  }, [running, duration, finish, attempt])

  const difficulty = useMemo(() => {
    const perPlayerRate = (target / duration) * 2.1
    return {
      rate: Math.max(0.9, Math.min(2.6, perPlayerRate * (playerCount >= 4 ? 0.85 : 1.1))),
      hazard: Math.min(0.42, 0.16 + 0.035 * playerCount),
      speed: (2.4 + 0.25 * playerCount) * (coarse ? 0.85 : 1),
      reach: coarse ? 1.15 : 1.0,
    }
  }, [target, duration, playerCount, coarse])

  return (
    <Shell
      theme={theme}
      shakeRef={shakeRef}
      hud={
        <>
          <Chip
            theme={theme}
            label={`Team ${Math.min(team, target)} / ${target}`}
            value={<Bar value={team} max={target} accent={teamWon ? pal.glow : accent} theme={theme} />}
            accent={accent}
          />
          <Chip theme={theme} label="Time" value={<CandleTimer frac={running ? timeLeft / duration : 1} low={running && timeLeft < 10}>{fmtTime(running ? timeLeft : duration)}</CandleTimer>} pulse={running && timeLeft < 10} accent={running && timeLeft < 10 ? '#ff6b6b' : undefined} />
          <span className="contents phone-l:hidden"><Chip theme={theme} label="You" value={mine} /></span>
          {combo > 1 && <Chip theme={theme} label="Combo" value={`×${combo}`} accent={pal.glow} pulse={combo >= 5} />}
          <span className="contents phone-l:hidden">
            <Chip theme={theme} label={perks.double ? 'Score ×2' : 'Score'} value={perks.double ? scoreRef.current * 2 : scoreRef.current} />
            {others.map((o) => (
              <Chip key={o.name} theme={theme} label={o.name} value={<span style={{ color: userColor(o.name) }}>{o.n}</span>} />
            ))}
          </span>
        </>
      }
      bottom={
        running ? (
          <div className="pointer-events-auto flex items-end gap-3 [@media(orientation:landscape)_and_(max-height:500px)]:w-full [@media(orientation:landscape)_and_(max-height:500px)]:justify-between [@media(orientation:landscape)_and_(max-height:500px)]:px-1">
            {(['arrowleft', 'arrowright'] as const).map((k, i) => (
              <span key={k} className="contents">
              {i === 1 && <HintTag className="self-center phone-l:max-w-[45%]">Drag anywhere to steer · catch {catchItem}s, dodge {avoidItem}s</HintTag>}
              <button
                type="button"
                aria-label={k === 'arrowleft' ? 'Steer left' : 'Steer right'}
                className="chip min-h-12 min-w-16 touch-none rounded-full! px-7 py-3 text-xl font-black select-none [@media(orientation:landscape)_and_(max-height:500px)]:px-6 [@media(orientation:landscape)_and_(max-height:500px)]:py-2"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture?.(e.pointerId)
                  keys.current.add(k)
                  sfx.play('tick', { volume: 0.35 })
                }}
                onPointerUp={() => keys.current.delete(k)}
                onPointerCancel={() => keys.current.delete(k)}
                onLostPointerCapture={() => keys.current.delete(k)}
                onContextMenu={(e) => e.preventDefault()}
              >
                {k === 'arrowleft' ? '◀' : '▶'}
              </button>
              </span>
            ))}
          </div>
        ) : null
      }
      overlay={
        attempt === 0 && !teamWon && !lastResult?.ok ? (
          <IntroCard
            theme={theme}
            accent={accent}
            title="Catch the falling treasures!"
            lines={[
              `Catch ${catchItem}s, dodge the ${avoidItem}s (−1).`,
              `Team goal: ${target} in ${duration}s — every friend's catches count.`,
              'Drag anywhere (or hold ◀ ▶), or use ← → / A D.',
            ]}
            cta="Hitch the sleigh"
            onStart={start}
          />
        ) : ended || lastResult?.ok || (teamWon && !running) ? (
          <ResultLayer
            theme={theme}
            accent={accent}
            ended={ended || teamWon}
            localWin={teamWon}
            busy={busy}
            lastResult={lastResult}
            onRetry={start}
            score={scoreRef.current}
            doubled={perks.double}
            detail={`Team caught ${team} / ${target} · you caught ${mine}`}
          />
        ) : null
      }
    >
      <GameCanvas theme={theme} camera={{ position: [0, 4, 11], fov: 48 }} fog={[14, 40]}>
        {theme === 'dark' && <Stars radius={60} depth={20} count={1500} factor={3} fade />}
        <KickGroup kick={kick}>
        <Scenery theme={theme} accent={accent} />
        <Sim
          world={world}
          keys={keys}
          difficulty={difficulty}
          onCatch={onCatch}
          onMiss={onMiss}
        />
        <Sleigh world={world} accent={accent} theme={theme} me={me} />
        {world.current.good.map((_, i) => (
          <FallerView key={`g${i}`} world={world} kind="good" index={i} asset={catchItem} />
        ))}
        {world.current.bad.map((_, i) => (
          <FallerView key={`b${i}`} world={world} kind="bad" index={i} asset={avoidItem} />
        ))}
        <Bursts bursts={bursts} remove={remove} />
        </KickGroup>
      </GameCanvas>
      <Popup text={popup.text} color={popup.color} k={popup.k} />
    </Shell>
  )
}

function Sim({
  world, keys, difficulty, onCatch, onMiss,
}: {
  world: React.RefObject<World>
  keys: React.RefObject<Set<string>>
  difficulty: { rate: number; hazard: number; speed: number; reach: number }
  onCatch: (k: 'good' | 'bad', x: number) => void
  onMiss: () => void
}) {
  const { camera, gl } = useThree()
  // pointer steering: project pointer onto the y=0.6 plane
  useEffect(() => {
    const el = gl.domElement
    const ray = new THREE.Raycaster()
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0)
    const hit = new THREE.Vector3()
    const ndc = new THREE.Vector2()
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect()
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
      ray.setFromCamera(ndc, camera)
      if (ray.ray.intersectPlane(plane, hit)) world.current.targetX = THREE.MathUtils.clamp(hit.x, -X_MAX, X_MAX)
    }
    const leave = () => (world.current.targetX = null)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerdown', move)
    el.addEventListener('pointerleave', leave)
    return () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerdown', move)
      el.removeEventListener('pointerleave', leave)
    }
  }, [camera, gl, world])

  useFrame((_, dtRaw) => {
    const w = world.current
    const dt = Math.min(dtRaw, 0.05)
    if (!w.running) return
    w.t += dt
    w.stun = Math.max(0, w.stun - dt)
    const k = keys.current
    const dir = (k.has('arrowright') || k.has('d') ? 1 : 0) - (k.has('arrowleft') || k.has('a') ? 1 : 0)
    const maxV = w.stun > 0 ? 4 : 11
    if (dir) {
      w.targetX = null
      w.basketV = THREE.MathUtils.damp(w.basketV, dir * maxV, 12, dt)
    } else if (w.targetX != null) {
      w.basketV = THREE.MathUtils.clamp((w.targetX - w.basketX) * 10, -maxV * 1.4, maxV * 1.4)
    } else w.basketV = THREE.MathUtils.damp(w.basketV, 0, 10, dt)
    w.basketX = THREE.MathUtils.clamp(w.basketX + w.basketV * dt, -X_MAX, X_MAX)

    // spawn (gets a bit faster over time)
    const ramp = 1 + Math.min(1, w.t / 40) * 0.5
    w.spawnAcc += dt * difficulty.rate * ramp
    while (w.spawnAcc >= 1) {
      w.spawnAcc -= 1
      const bad = Math.random() < difficulty.hazard
      const pool = bad ? w.bad : w.good
      let f: Faller | null = null
      for (let i = 0; i < pool.length; i++) if (!pool[i].active) { f = pool[i]; break }
      if (f) {
        f.active = true
        f.x = (Math.random() * 2 - 1) * (X_MAX - 0.3)
        f.y = TOP + Math.random()
        f.vy = difficulty.speed * ramp * (0.8 + Math.random() * 0.4) * (bad ? 1.1 : 1)
        f.spin = (Math.random() - 0.5) * 4
        f.wobble = Math.random() * 6
      }
    }
    // plain loops: no closures allocated per frame
    for (let i = 0; i < w.good.length; i++) step(w, w.good[i], 'good', dt, difficulty.reach, onCatch, onMiss)
    for (let i = 0; i < w.bad.length; i++) step(w, w.bad[i], 'bad', dt, 1.0, onCatch, onMiss)
  })
  return null
}

function step(w: World, f: Faller, kind: 'good' | 'bad', dt: number, reach: number, onCatch: (k: 'good' | 'bad', x: number) => void, onMiss: () => void) {
  if (!f.active) return
  f.y -= f.vy * dt
  f.x += Math.sin(w.t * 2 + f.wobble) * dt * 0.4
  if (f.y < 1.05 && f.y > 0.2 && Math.abs(f.x - w.basketX) < reach) {
    f.active = false
    if (kind === 'bad') w.stun = 0.6
    onCatch(kind, f.x)
  } else if (f.y < -0.6) {
    f.active = false
    if (kind === 'good') onMiss()
  }
}

function FallerView({ world, kind, index, asset }: { world: React.RefObject<World>; kind: 'good' | 'bad'; index: number; asset: AssetKey }) {
  const ref = useRef<THREE.Group>(null)
  const halo = useRef<THREE.Mesh>(null)
  useFrame((st) => {
    const g = ref.current
    if (!g) return
    const f = (kind === 'good' ? world.current.good : world.current.bad)[index]
    g.visible = f.active
    if (!f.active) return
    g.position.set(f.x, f.y, 0)
    g.rotation.y = st.clock.elapsedTime * f.spin
    g.rotation.z = Math.sin(st.clock.elapsedTime * 3 + f.wobble) * 0.3
    if (halo.current) halo.current.scale.setScalar(1 + Math.sin(st.clock.elapsedTime * 8 + index) * 0.15)
  })
  return (
    <group ref={ref} visible={false}>
      <ItemModel kind={asset} glow={kind === 'good'} scale={0.7} position={[0, -0.35, 0]} />
      <mesh ref={halo}>
        <sphereGeometry args={[0.55, 16, 12]} />
        <meshBasicMaterial color={kind === 'good' ? '#fff2b0' : '#ff3b3b'} transparent opacity={kind === 'good' ? 0.12 : 0.2} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  )
}

function Sleigh({ world, accent, theme, me }: { world: React.RefObject<World>; accent: string; theme: 'light' | 'dark'; me: string }) {
  const ref = useRef<THREE.Group>(null)
  const body = useRef<THREE.MeshStandardMaterial>(null)
  useFrame((st, dt) => {
    const g = ref.current
    const w = world.current
    if (!g) return
    g.position.x = w.basketX
    w.bump = Math.max(0, w.bump - Math.min(dt, 0.05) * 3.2)
    const b = Math.sin(w.bump * Math.PI) * w.bump
    g.position.y = 0.35 + Math.sin(st.clock.elapsedTime * 4) * 0.03 + b * 0.25
    g.scale.set(1 + b * 0.12, 1 - b * 0.1, 1 + b * 0.12)
    g.rotation.z = -w.basketV * 0.02
    g.rotation.y = -w.basketV * 0.015
    if (body.current) body.current.emissiveIntensity = w.stun > 0 ? 1.5 : 0.1
  })
  const runner = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.1, 0, 0),
      new THREE.Vector3(0.9, 0, 0),
      new THREE.Vector3(1.3, 0.25, 0),
      new THREE.Vector3(1.15, 0.5, 0),
    ])
    return curve
  }, [])
  return (
    <group ref={ref}>
      <mesh position={[0, 0.45, 0]}>
        <boxGeometry args={[2.0, 0.6, 1.0]} />
        <meshStandardMaterial ref={body} color={theme === 'dark' ? '#5b3fa8' : '#b3202f'} emissive="#ff3030" emissiveIntensity={0.1} roughness={0.4} />
      </mesh>
      <mesh position={[-0.95, 0.85, 0]}>
        <boxGeometry args={[0.2, 0.6, 1.0]} />
        <meshStandardMaterial color={theme === 'dark' ? '#5b3fa8' : '#b3202f'} roughness={0.4} />
      </mesh>
      <mesh position={[0, 0.77, 0]}>
        <boxGeometry args={[2.05, 0.06, 1.05]} />
        <meshStandardMaterial color="#e7b84a" metalness={0.8} roughness={0.25} emissive={accent} emissiveIntensity={0.3} />
      </mesh>
      {[-0.42, 0.42].map((z) => (
        <mesh key={z} position={[0, 0, z]}>
          <tubeGeometry args={[runner, 24, 0.05, 6, false]} />
          <meshStandardMaterial color="#e7b84a" metalness={0.9} roughness={0.2} />
        </mesh>
      ))}
      {[-0.42, 0.42].map((z) => (
        <mesh key={z} position={[1.12, 1.0, z]}>
          <sphereGeometry args={[0.1, 10, 8]} />
          <meshBasicMaterial color="#ffd36e" toneMapped={false} />
        </mesh>
      ))}
      <pointLight position={[0, 1.4, 0.8]} color={accent} intensity={2} distance={4} />
      <mesh position={[0, 0.79, 0.52]}>
        <planeGeometry args={[1.2, 0.2]} />
        <meshBasicMaterial color={userColor(me)} toneMapped={false} />
      </mesh>
    </group>
  )
}

function Scenery({ theme, accent }: { theme: 'light' | 'dark'; accent: string }) {
  const pal = palette(theme)
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, -4]}>
        <planeGeometry args={[60, 30]} />
        <meshStandardMaterial color={pal.snow} roughness={1} />
      </mesh>
      {[-9, -4, 3, 9].map((x, i) => (
        <mesh key={x} position={[x, -2.2, -10 - (i % 2) * 3]} scale={[6, 3.5, 3]}>
          <sphereGeometry args={[1, 24, 16]} />
          <meshStandardMaterial color={theme === 'dark' ? '#25305e' : '#fdf6ec'} roughness={1} />
        </mesh>
      ))}
      {Array.from({ length: 9 }, (_, i) => {
        const x = -10 + i * 2.5 + (i % 2) * 0.7
        const z = -6 - (i % 3) * 1.5
        const s = 0.8 + (i % 3) * 0.3
        return (
          <group key={i} position={[x, 0, z]} scale={s}>
            <mesh position={[0, 1.3, 0]}>
              <coneGeometry args={[0.9, 2.4, 8]} />
              <meshStandardMaterial color={theme === 'dark' ? '#163a46' : '#2f6b45'} />
            </mesh>
            <mesh position={[0, 2.4, 0]}>
              <coneGeometry args={[0.6, 1.4, 8]} />
              <meshStandardMaterial color={theme === 'dark' ? '#1f4a57' : '#3a7f52'} />
            </mesh>
          </group>
        )
      })}
      <mesh position={[7, 9, -18]}>
        <circleGeometry args={[1.6, 32]} />
        <meshBasicMaterial color={theme === 'dark' ? '#e8f0ff' : '#fff3c4'} toneMapped={false} />
      </mesh>
      {/* catch lane glow */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.01, 0]}>
        <planeGeometry args={[X_MAX * 2 + 2, 1.6]} />
        <meshBasicMaterial color={accent} transparent opacity={0.12} toneMapped={false} />
      </mesh>
    </group>
  )
}
