'use client'
/* eslint-disable react-hooks/immutability -- R3F idiom: per-frame mutation of refs/buffers & random particle seeds */
/**
 * RHYTHM — glowing ornaments glide down an ice lane toward a great bell. Ring it (Space / click / tap)
 * as each ornament crosses the halo. Perfect / good / miss with particles and combo.
 */
import { useFrame } from '@react-three/fiber'
import { Sparkles, Stars } from '@react-three/drei'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { sfx } from '@/lib/audio/sfx'
import type { EngineProps } from '../types'
import { makeRng } from '../lib/rng'
import { bounce, celebrate } from '../ui/juice'
import {
  Bar, Bursts, Chip, GameCanvas, HintTag, IntroCard, KickGroup, Popup, ResultLayer, Shell, palette, useBursts, useKeys, useKick, useShake,
  useSubmitOnce, useTimeouts, userColor,
} from './common'
import { nudge } from '../ui/juice'

const SPEED = 9 // world units per second along the lane
const COUNT_IN = 4

type Note = { t: number; pitch: number; judged: null | 'perfect' | 'good' | 'miss' }
type Run = { start: number; notes: Note[]; ended: boolean; hitAt: number }

export function RhythmGame(props: EngineProps<'rhythm'>) {
  const { activity, playerCount, me, shared, patchShared, submit, busy, lastResult, perks, theme, accent } = props
  const { song, beats, required, bpm } = activity.data
  const pal = palette(theme)
  const beat = 60 / bpm
  // touch screens add ~30–60 ms of input latency and thumbs are less precise than a space bar: be kind
  const coarse = useMemo(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches, [])
  const windowScale = (perks.scout ? 1.35 : 1) * (playerCount <= 2 ? 1.15 : playerCount >= 5 ? 0.9 : 1) * (coarse ? 1.3 : 1)
  const PERFECT = 0.065 * windowScale
  const GOOD = 0.14 * windowScale

  const chart = useMemo(() => {
    const rng = makeRng(`${activity.id}:rhythm`)
    const notes: { t: number; pitch: number }[] = []
    let t = COUNT_IN * beat
    let pitch = rng.int(8)
    for (let i = 0; i < beats; i++) {
      notes.push({ t, pitch })
      const opts = bpm < 105 ? [1, 1, 1, 0.5, 2, 1.5] : [1, 1, 1, 2, 1.5]
      t += rng.pick(opts) * beat
      pitch = Math.max(0, Math.min(7, pitch + rng.pick([-2, -1, 1, 1, 2, -1, 0])))
    }
    return notes
  }, [activity.id, beat, beats, bpm])
  const duration = chart[chart.length - 1].t + 1.2

  const [attempt, setAttempt] = useState(0)
  const run = useRef<Run | null>(null)
  const [stats, setStats] = useState({ perfect: 0, good: 0, miss: 0, combo: 0, best: 0, score: 0 })
  const [ended, setEnded] = useState(false)
  const [popup, setPopup] = useState({ text: '', color: accent, k: 0 })
  const ringKick = useRef(0)
  const ringBtn = useRef<HTMLButtonElement>(null)
  const { bursts, spawn, remove } = useBursts()
  const { ref: shakeRef, shake } = useShake()
  const cam = useKick()
  const later = useTimeouts()
  const submitOnce = useSubmitOnce(submit)
  const hits = stats.perfect + stats.good

  const start = () => {
    sfx.unlock()
    const a = attempt + 1
    setAttempt(a)
    setEnded(false)
    setStats({ perfect: 0, good: 0, miss: 0, combo: 0, best: 0, score: 0 })
    run.current = { start: performance.now() / 1000 + 0.3, notes: chart.map((n) => ({ ...n, judged: null })), ended: false, hitAt: -10 }
    for (let i = 0; i < COUNT_IN; i++) {
      later(() => {
        sfx.play('tick', { pitch: i === COUNT_IN - 1 ? 1.5 : 1 })
        setPopup((p) => ({ text: i === COUNT_IN - 1 ? 'Ring!' : String(COUNT_IN - 1 - i), color: accent, k: p.k + 1 }))
      }, 300 + i * beat * 1000)
    }
  }

  const judge = useCallback(
    (kind: 'perfect' | 'good' | 'miss', note: Note) => {
      note.judged = kind
      if (kind === 'miss') {
        setStats((s) => ({ ...s, miss: s.miss + 1, combo: 0 }))
        setPopup((p) => ({ text: 'miss', color: '#7aa7ff', k: p.k + 1 }))
        spawn([0, 0.6, 1.2], '#9cc8ff', { count: 14, speed: 1.6 })
        sfx.play('vote', { volume: 0.3, pitch: 0.8 })
        shake(0.3)
        cam.kick(0.5, 'bad')
        return
      }
      sfx.note(note.pitch, 'bells', 0.6)
      if (kind === 'perfect') sfx.play('coin', { volume: 0.35 })
      bounce(ringBtn.current, kind === 'perfect' ? 1 : 0.6)
      cam.kick(kind === 'perfect' ? 0.8 : 0.45, 'good')
      ringKick.current = 1
      if (run.current) run.current.hitAt = performance.now() / 1000
      setStats((s) => {
        const combo = s.combo + 1
        const base = kind === 'perfect' ? 100 : 60
        return {
          ...s,
          [kind]: s[kind] + 1,
          combo,
          best: Math.max(s.best, combo),
          score: s.score + Math.round(base * (1 + Math.min(combo, 20) * 0.05)),
        }
      })
      setPopup((p) => ({ text: kind === 'perfect' ? 'PERFECT' : 'good', color: kind === 'perfect' ? pal.glow : accent, k: p.k + 1 }))
      spawn([0, 0.6, 0], kind === 'perfect' ? pal.glow : accent, { count: kind === 'perfect' ? 40 : 22, speed: kind === 'perfect' ? 4.2 : 2.8 })
      if (kind === 'perfect') spawn([0, 3.2, -0.4], '#fff3c4', { count: 16, speed: 2, gravity: 2 })
    },
    [accent, pal.glow, shake, spawn, cam],
  )

  const ring = useCallback(() => {
    const r = run.current
    if (!r || r.ended) return
    const now = performance.now() / 1000 - r.start
    let best: Note | null = null
    let bestDt = Infinity
    for (const n of r.notes) {
      if (n.judged) continue
      const dt = Math.abs(n.t - now)
      if (dt < bestDt) {
        bestDt = dt
        best = n
      }
    }
    if (best && bestDt <= GOOD) judge(bestDt <= PERFECT ? 'perfect' : 'good', best)
    else {
      // early / stray ring: a soft tick and a tiny head-shake of the button — no penalty
      sfx.play('tick', { volume: 0.4 })
      nudge(ringBtn.current, 0.6)
      ringKick.current = 0.35
    }
  }, [GOOD, PERFECT, judge])

  useKeys((k) => {
    if (k === ' ' || k === 'enter' || k === 'j' || k === 'f') {
      if (attempt > 0 && !ended) ring()
    }
  })

  // frame driver: misses + end detection
  const tick = useCallback(() => {
    const r = run.current
    if (!r || r.ended) return
    const now = performance.now() / 1000 - r.start
    for (const n of r.notes) if (!n.judged && now - n.t > GOOD) judge('miss', n)
    if (now > duration) {
      r.ended = true
      setEnded(true)
    }
  }, [GOOD, duration, judge])

  useEffect(() => {
    if (!ended || attempt === 0) return
    const success = hits >= required
    patchShared({ [`rhythm:${me}`]: { hits, best: stats.best, score: stats.score } })
    if (success) {
      // the bell keeps ringing for a beat of applause before the verdict goes out
      celebrate(null, undefined, { ms: 0, colors: [accent, ...pal.festive.slice(0, 4)] })
      later(() => sfx.play('cheer'), 200)
      ringKick.current = 1
      if (run.current) run.current.hitAt = performance.now() / 1000
      setPopup((p) => ({ text: 'Bravo!', color: pal.glow, k: p.k + 1 }))
      for (let i = 0; i < 4; i++) later(() => spawn([(i - 1.5) * 1.2, 2.5, -0.5], pal.festive[i], { count: 36, speed: 4 }), i * 140)
      const payload = { success, score: stats.score }
      later(() => submitOnce(`rh:${attempt}`, payload), 700)
    } else {
      sfx.play('fail', { volume: 0.6 })
      submitOnce(`rh:${attempt}`, { success, score: stats.score })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended])

  const teammates = Object.entries(shared)
    .filter(([k]) => k.startsWith('rhythm:') && k !== `rhythm:${me}`)
    .map(([k, v]) => ({ name: k.slice(7), hits: (v as { hits?: number })?.hits ?? 0 }))

  return (
    <Shell
      theme={theme}
      shakeRef={shakeRef}
      hud={
        <>
          <Chip theme={theme} label="Song" value={`♪ ${song}`} accent={accent} />
          <Chip
            theme={theme}
            label={`Rings ${hits} / ${required}`}
            value={<Bar value={hits} max={required} accent={hits >= required ? pal.glow : accent} theme={theme} />}
          />
          <Chip theme={theme} label="Combo" value={stats.combo > 1 ? `×${stats.combo}` : '—'} pulse={stats.combo >= 5} accent={stats.combo >= 5 ? pal.glow : undefined} />
          <span className="contents phone-l:hidden">
            <Chip theme={theme} label={perks.double ? 'Score ×2' : 'Score'} value={perks.double ? stats.score * 2 : stats.score} />
            <Chip theme={theme} label="Tempo" value={`${bpm} bpm`} />
          </span>
          {teammates.map((t) => (
            <Chip key={t.name} theme={theme} label={t.name} value={<span style={{ color: userColor(t.name) }}>🔔 {t.hits}</span>} />
          ))}
        </>
      }
      bottom={
        attempt > 0 && !ended ? (
          <>
          {hits === 0 && stats.miss < 3 && <HintTag>Ring as each ornament reaches the halo · tap anywhere</HintTag>}
          <button
            ref={ringBtn}
            type="button"
            onPointerDown={(e) => {
              e.preventDefault()
              ring()
            }}
            className="pointer-events-auto min-h-11 touch-manipulation rounded-full px-10 py-3.5 text-lg font-black tracking-wider text-white [text-shadow:0_1px_0_rgb(0_0_0/0.35)] active:scale-95 [@media(orientation:landscape)_and_(max-height:500px)]:px-8 [@media(orientation:landscape)_and_(max-height:500px)]:py-2 [@media(orientation:landscape)_and_(max-height:500px)]:text-base"
            style={{ background: `radial-gradient(120% 70% at 50% 0%, rgba(255,255,255,.45), transparent 55%), radial-gradient(circle at 30% 30%, ${pal.glow}, ${accent})`, boxShadow: `0 0 0 2px var(--rim), inset 0 2px 0 rgba(255,255,255,.35), inset 0 -4px 0 rgba(0,0,0,.22), 0 4px 0 rgba(0,0,0,.3), 0 0 30px ${accent}` }}
          >
            🔔 RING {!coarse && <span className="text-xs opacity-70">(space)</span>}
          </button>
          </>
        ) : null
      }
      overlay={
        attempt === 0 && !lastResult?.ok ? (
          <IntroCard
            theme={theme}
            accent={accent}
            title={`“${song}”`}
            lines={[
              `Ring the bell as each ornament reaches the glowing halo.`,
              `${required} of ${beats} rings needed · ${coarse ? 'tap anywhere or the RING button' : 'Space, click or tap'}`,
              perks.scout ? 'Scout perk: wider timing window 👀' : '',
            ].filter(Boolean)}
            cta="Begin the song"
            onStart={start}
          />
        ) : ended || lastResult?.ok ? (
          <ResultLayer
            theme={theme}
            accent={accent}
            ended={ended}
            localWin={hits >= required}
            busy={busy}
            lastResult={lastResult}
            score={stats.score}
            doubled={perks.double}
            onRetry={start}
            detail={`${stats.perfect} perfect · ${stats.good} good · ${stats.miss} missed · best combo ×${stats.best}`}
          />
        ) : null
      }
    >
      <div
        className="absolute inset-0 touch-none"
        onPointerDown={(e) => {
          if (e.button !== 0 || attempt <= 0 || ended) return
          ring()
        }}
      >
      <GameCanvas theme={theme} camera={{ position: [0, 3.4, 6.5], fov: 50 }} fog={[10, 34]}>
        {theme === 'dark' && <Stars radius={70} depth={30} count={coarse ? 900 : 1800} factor={3} fade speed={0.8} />}
        <KickGroup kick={cam}>
        <group>
          <Lane theme={theme} accent={accent} beat={beat} run={run} />
          <BigBell accent={accent} glow={pal.glow} run={run} beat={beat} />
          <Halo accent={accent} glow={pal.glow} kick={ringKick} />
          {chart.map((_, i) => (
            <NoteOrb key={`${attempt}:${i}`} index={i} run={run} color={pal.festive[i % pal.festive.length]} />
          ))}
        </group>
        <Sparkles count={50} scale={[8, 4, 20]} position={[0, 2, -8]} size={3} speed={0.4} color={pal.glow} />
        <Bursts bursts={bursts} remove={remove} />
        </KickGroup>
        <FrameTick onTick={tick} />
      </GameCanvas>
      </div>
      <Popup text={popup.text} color={popup.color} k={popup.k} />
    </Shell>
  )
}

function FrameTick({ onTick }: { onTick: () => void }) {
  useFrame(() => onTick())
  return null
}

function nowOf(run: React.RefObject<Run | null>): number {
  const r = run.current
  return r ? performance.now() / 1000 - r.start : -999
}

function Lane({ theme, accent, beat, run }: { theme: 'light' | 'dark'; accent: string; beat: number; run: React.RefObject<Run | null> }) {
  const pal = palette(theme)
  const arches = useRef<THREE.Group>(null)
  useFrame(() => {
    const now = nowOf(run)
    const phase = now > 0 ? (now / beat) % 1 : 0.5
    const pulse = Math.pow(1 - phase, 3)
    const kids = arches.current?.children
    if (!kids) return
    for (let i = 0; i < kids.length; i++) {
      const c = kids[i]
      const m = (c as THREE.Mesh).material as THREE.MeshStandardMaterial
      // arches scroll toward the bell
      const z = -(((i * 3 - (now > 0 ? now * SPEED : 0)) % 30) + 30) % 30
      c.position.z = z
      m.emissiveIntensity = 0.4 + pulse * 2.2 * (1 + z / 30)
    }
  })
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, -14]}>
        <planeGeometry args={[3.2, 34]} />
        <meshStandardMaterial color={theme === 'dark' ? '#1f3a66' : '#d9ecff'} metalness={0.4} roughness={0.15} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.01, -14]}>
        <planeGeometry args={[40, 40]} />
        <meshStandardMaterial color={pal.ground} roughness={1} />
      </mesh>
      {[-1.6, 1.6].map((x) => (
        <mesh key={x} position={[x, 0.05, -14]} rotation-x={Math.PI / 2}>
          <cylinderGeometry args={[0.06, 0.06, 34, 8]} />
          <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={1.6} toneMapped={false} />
        </mesh>
      ))}
      <group ref={arches}>
        {Array.from({ length: 10 }, (_, i) => (
          <mesh key={i} position={[0, 0, -i * 3]}>
            <torusGeometry args={[2.1, 0.05, 8, 40, Math.PI]} />
            <meshStandardMaterial color={pal.glow} emissive={pal.glow} emissiveIntensity={0.6} toneMapped={false} />
          </mesh>
        ))}
      </group>
      {/* snowy banks with lantern posts */}
      {Array.from({ length: 6 }, (_, i) => (
        <group key={i} position={[i % 2 ? 3.4 : -3.4, 0, -2 - i * 4.5]}>
          <mesh position={[0, 0.9, 0]}>
            <cylinderGeometry args={[0.06, 0.08, 1.8, 6]} />
            <meshStandardMaterial color="#2b2b33" />
          </mesh>
          <mesh position={[0, 1.95, 0]}>
            <boxGeometry args={[0.3, 0.38, 0.3]} />
            <meshStandardMaterial color="#ffcf7a" emissive="#ffb347" emissiveIntensity={2} toneMapped={false} />
          </mesh>
          <mesh position={[0, -0.2, 0]} scale={[1.4, 0.6, 1.4]}>
            <sphereGeometry args={[1, 16, 12]} />
            <meshStandardMaterial color={pal.snow} roughness={1} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

function Halo({ accent, glow, kick }: { accent: string; glow: string; kick: React.RefObject<number> }) {
  const ref = useRef<THREE.Mesh>(null)
  const mat = useRef<THREE.MeshStandardMaterial>(null)
  const cols = useMemo(() => ({ a: new THREE.Color(accent), g: new THREE.Color(glow) }), [accent, glow])
  useFrame((st, dt) => {
    kick.current = Math.max(0, kick.current - dt * 3)
    if (ref.current) ref.current.scale.setScalar(1 + kick.current * 0.35 + Math.sin(st.clock.elapsedTime * 4) * 0.02)
    if (mat.current) {
      mat.current.emissiveIntensity = 1.2 + kick.current * 4
      const c = kick.current > 0.5 ? cols.g : cols.a
      mat.current.color.copy(c)
      mat.current.emissive.copy(c)
    }
  })
  return (
    <mesh ref={ref} position={[0, 0.06, 0]} rotation-x={-Math.PI / 2}>
      <ringGeometry args={[0.62, 0.82, 48]} />
      <meshStandardMaterial ref={mat} color={accent} emissive={accent} emissiveIntensity={1.2} toneMapped={false} side={THREE.DoubleSide} />
    </mesh>
  )
}

const BELL = [
  new THREE.Vector2(0.0, 1.1),
  new THREE.Vector2(0.3, 1.06),
  new THREE.Vector2(0.52, 0.85),
  new THREE.Vector2(0.62, 0.4),
  new THREE.Vector2(0.75, 0.0),
  new THREE.Vector2(1.0, -0.35),
  new THREE.Vector2(1.12, -0.48),
  new THREE.Vector2(1.08, -0.52),
  new THREE.Vector2(0.9, -0.46),
]

function BigBell({ accent, glow, run, beat }: { accent: string; glow: string; run: React.RefObject<Run | null>; beat: number }) {
  const swing = useRef<THREE.Group>(null)
  const mat = useRef<THREE.MeshStandardMaterial>(null)
  const light = useRef<THREE.PointLight>(null)
  useFrame((st) => {
    const r = run.current
    const since = r ? performance.now() / 1000 - r.hitAt : 10
    const k = Math.max(0, 1 - since * 1.6)
    if (swing.current) swing.current.rotation.z = Math.sin(since * 12) * 0.28 * k + Math.sin(st.clock.elapsedTime * 0.8) * 0.02
    const now = nowOf(run)
    const beatPulse = now > 0 ? Math.pow(1 - ((now / beat) % 1), 4) * 0.5 : 0
    if (mat.current) mat.current.emissiveIntensity = 0.25 + k * 2.4 + beatPulse
    if (light.current) light.current.intensity = 1 + k * 8
  })
  return (
    <group position={[0, 4.4, -0.6]}>
      <mesh position={[0, 0.5, 0]} rotation-z={Math.PI / 2}>
        <cylinderGeometry args={[0.12, 0.12, 5, 10]} />
        <meshStandardMaterial color="#5a3d2b" roughness={0.8} />
      </mesh>
      {[-2.5, 2.5].map((x) => (
        <mesh key={x} position={[x, -1.9, 0]}>
          <cylinderGeometry args={[0.14, 0.18, 5, 8]} />
          <meshStandardMaterial color="#5a3d2b" roughness={0.8} />
        </mesh>
      ))}
      <group ref={swing} position={[0, 0.5, 0]}>
        <mesh position={[0, -1.3, 0]}>
          <latheGeometry args={[BELL, 40]} />
          <meshStandardMaterial ref={mat} color="#e7b84a" emissive={glow} emissiveIntensity={0.25} metalness={0.85} roughness={0.25} />
        </mesh>
        <mesh position={[0, -1.85, 0]}>
          <sphereGeometry args={[0.2, 12, 10]} />
          <meshStandardMaterial color="#6b4b2a" metalness={0.7} />
        </mesh>
        <mesh position={[0, -1.4, 0]} rotation-x={Math.PI / 2}>
          <torusGeometry args={[0.66, 0.06, 8, 40]} />
          <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={0.8} />
        </mesh>
      </group>
      <pointLight ref={light} position={[0, -1.4, 1.2]} color={glow} distance={9} />
    </group>
  )
}

function NoteOrb({ index, run, color }: { index: number; run: React.RefObject<Run | null>; color: string }) {
  const ref = useRef<THREE.Group>(null)
  const mat = useRef<THREE.MeshStandardMaterial>(null)
  useFrame((st) => {
    const g = ref.current
    const r = run.current
    if (!g) return
    const n = r?.notes[index]
    if (!r || !n) {
      g.visible = false
      return
    }
    const now = performance.now() / 1000 - r.start
    const dt = n.t - now
    const z = -dt * SPEED
    g.visible = z > -30 && z < 3 && n.judged !== 'perfect' && n.judged !== 'good'
    g.position.set(Math.sin(n.t * 2) * 0.05, 0.55 + Math.abs(Math.sin(now * 6 + index)) * 0.08, z)
    g.rotation.y = st.clock.elapsedTime * 2 + index
    if (mat.current) {
      const near = Math.max(0, 1 - Math.abs(dt) * 3)
      mat.current.emissiveIntensity = n.judged === 'miss' ? 0.05 : 0.6 + near * 2.5
      mat.current.opacity = n.judged === 'miss' ? 0.3 : 1
    }
  })
  return (
    <group ref={ref} visible={false}>
      <mesh>
        <sphereGeometry args={[0.38, 24, 18]} />
        <meshStandardMaterial ref={mat} color={color} emissive={color} emissiveIntensity={0.6} metalness={0.4} roughness={0.25} transparent />
      </mesh>
      <mesh position={[0, 0.42, 0]}>
        <cylinderGeometry args={[0.09, 0.09, 0.1, 10]} />
        <meshStandardMaterial color="#d1a640" metalness={0.9} roughness={0.2} />
      </mesh>
      <mesh rotation-x={Math.PI / 2}>
        <torusGeometry args={[0.39, 0.03, 6, 32]} />
        <meshStandardMaterial color="#ffffff" />
      </mesh>
    </group>
  )
}
