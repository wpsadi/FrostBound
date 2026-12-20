'use client'
/* eslint-disable react-hooks/set-state-in-effect, react-hooks/preserve-manual-memoization -- playback/announcements react to shared-state changes */
/**
 * SEQUENCE — Simon-style memory on glowing 3D instruments.
 * Shared, append-only press log (`seq:p:<attempt>:<round>:<idx>`) so every client derives the same
 * game state; with ≥3 players present the notes rotate between players (`turn`).
 */
import { useFrame } from '@react-three/fiber'
import { useOptimisticShared } from '../lib/optimistic'
import { Sparkles, Stars } from '@react-three/drei'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { sfx } from '@/lib/audio/sfx'
import type { EngineProps } from '../types'
import { makeRng } from '../lib/rng'
import { celebrate } from '../ui/juice'
import type { DictKey } from '@/lib/i18n/dict'
import { useT } from '@/lib/i18n/client'
import {
  Bursts, Chip, GameCanvas, IntroCard, KickGroup, Popup, ResultLayer, Shell, palette, readNum, useBursts, useKeys,
  useKick, useShake, useSubmitOnce, useTimeouts, userColor,
} from './common'

/** touch-first device (phone / tablet): no keyboard hints, bigger hit volumes */
function useCoarse() {
  return useMemo(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches, [])
}

type Instrument = 'bells' | 'chimes' | 'ornaments' | 'candles' | 'drums'
type Entry = { n: number; by: string }

export function SequenceGame(props: EngineProps<'sequence'>) {
  const t = useT()
  const { activity, playerCount, me, present, shared, patchShared, submit, busy, lastResult, perks, theme, accent } = props
  const { instrument, rounds, startLength } = activity.data
  const pal = palette(theme)
  const padCount = Math.min(6, 4 + (startLength >= 4 || playerCount >= 4 ? 1 : 0) + (playerCount >= 6 ? 1 : 0))
  const noteGap = playerCount <= 2 ? 680 : playerCount >= 5 ? 470 : 560

  const [state, setPending] = useOptimisticShared(shared as Record<string, unknown>)
  const attempt = readNum(state['seq:attempt'])
  const roster = useMemo(() => (Array.isArray(state['seq:roster']) ? (state['seq:roster'] as string[]) : []), [state])
  const collab = roster.length >= 3

  const melody = useMemo(() => {
    const rng = makeRng(`${activity.id}:seq:${attempt}`)
    const out: number[] = []
    for (let i = 0; i < startLength + rounds; i++) {
      let n = rng.int(padCount)
      if (i > 0 && n === out[i - 1] && rng.chance(0.6)) n = (n + 1 + rng.int(padCount - 1)) % padCount
      out.push(n)
    }
    return out
  }, [activity.id, attempt, startLength, rounds, padCount])

  // ---- derive game status from the shared log
  const status = useMemo(() => {
    let globalIdx = 0
    for (let r = 0; r < rounds; r++) {
      const len = startLength + r
      for (let i = 0; i < len; i++) {
        const key = `seq:p:${attempt}:${r}:${i}`
        const e = state[key] as Entry | undefined
        if (!e) return { round: r, idx: i, globalIdx, result: null as null | 'won' | 'lost', by: '', key: '' }
        if (e.n !== melody[i]) return { round: r, idx: i, globalIdx, result: 'lost' as const, by: e.by, key }
        globalIdx++
        if (r === rounds - 1 && i === len - 1) return { round: rounds, idx: 0, globalIdx, result: 'won' as const, by: e.by, key }
      }
    }
    return { round: rounds, idx: 0, globalIdx, result: 'won' as const, by: '', key: '' }
  }, [state, attempt, rounds, startLength, melody])

  const turnHolder = collab ? roster[status.globalIdx % roster.length] : null
  const myTurn = !turnHolder || turnHolder === me
  const ended = attempt > 0 && status.result !== null
  const score = Math.max(0, status.result === 'won' ? rounds * 100 + 50 : status.round * 100)

  // ---- local playback
  const [phase, setPhase] = useState<'idle' | 'listen' | 'play'>('idle')
  const [lit, setLit] = useState<{ pad: number; k: number }>({ pad: -1, k: 0 })
  const later = useTimeouts()
  const playToken = useRef(0)
  const { bursts, spawn, remove } = useBursts()
  const { ref: shakeRef, shake } = useShake()
  const cam = useKick()
  const coarse = useCoarse()
  const [popup, setPopup] = useState({ text: '', color: accent, k: 0 })
  const padPos = useMemo(() => padPositions(padCount), [padCount])

  const flash = useCallback(
    (pad: number) => {
      sfx.note(pad, instrument, 0.45)
      setLit((l) => ({ pad, k: l.k + 1 }))
      spawn([padPos[pad][0], padPos[pad][1] + 0.6, padPos[pad][2]], pal.festive[pad % pal.festive.length], { count: 18, speed: 2.2 })
    },
    [instrument, spawn, padPos, pal.festive],
  )

  useEffect(() => {
    if (attempt <= 0 || ended || status.round >= rounds) return
    const token = ++playToken.current
    const len = startLength + status.round
    const gap = Math.max(300, noteGap - status.round * 25)
    setPhase('listen')
    later(() => {
      if (token !== playToken.current) return
      setPopup((p) => ({ text: `Round ${status.round + 1}`, color: accent, k: p.k + 1 }))
    }, 150)
    for (let i = 0; i < len; i++) {
      later(() => {
        if (token === playToken.current) flash(melody[i])
      }, 1000 + i * gap)
    }
    later(() => {
      if (token !== playToken.current) return
      setLit((l) => ({ pad: -1, k: l.k + 1 }))
      setPhase('play')
    }, 1000 + len * gap + 150)
    // only restart playback when the round or attempt changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, status.round, ended])

  // ---- verdict (only the decisive player submits)
  const submitOnce = useSubmitOnce(submit)
  const myPresses = useRef<Set<string>>(new Set())
  const lastAnnounced = useRef('')
  useEffect(() => {
    if (!ended) return
    const key = `${attempt}:${status.result}`
    if (lastAnnounced.current !== key) {
      lastAnnounced.current = key
      if (status.result === 'won') {
        // a little encore: fanfare, every instrument rings in a cascade, then the verdict
        celebrate(null, undefined, { ms: 0, colors: [accent, ...pal.festive.slice(0, 4)] })
        later(() => sfx.play('cheer'), 200)
        setPopup((p) => ({ text: t('game.seq.perfect'), color: accent, k: p.k + 1 }))
        padPos.forEach((pp, i) =>
          later(() => {
            setLit((l) => ({ pad: i, k: l.k + 1 }))
            spawn([pp[0], pp[1] + 0.8, pp[2]], pal.festive[i % pal.festive.length], { count: 30 })
          }, 90 * i),
        )
        later(() => setLit((l) => ({ pad: -1, k: l.k + 1 })), 90 * padPos.length + 200)
      } else {
        sfx.play('fail', { volume: 0.6 })
        shake(0.7)
        cam.kick(1, 'bad')
        setPopup((p) => ({ text: t('game.seq.offKey'), color: '#ff6b6b', k: p.k + 1 }))
      }
    }
    // only the player whose press decided it — and only if it happened in this session
    if (status.by === me && myPresses.current.has(status.key)) {
      const payload = { success: status.result === 'won', score }
      // wins get a ~700ms celebratory beat before the verdict; losses submit right away
      if (payload.success) later(() => submitOnce(`seq:${attempt}`, payload), 700)
      else submitOnce(`seq:${attempt}`, payload)
    }
  }, [ended, status, attempt, me, submitOnce, score, accent, shake, spawn, padPos, pal.festive, later, cam])

  // ---- input
  const press = useCallback(
    (pad: number) => {
      if (attempt <= 0 || ended || phase !== 'play') return
      if (!myTurn) {
        sfx.play('tick')
        shake(0.25)
        cam.kick(0.35, 'bad')
        setPopup((p) => ({ text: `${turnHolder}'s note!`, color: userColor(turnHolder ?? ''), k: p.k + 1 }))
        return
      }
      flash(pad)
      const correct = melody[status.idx] === pad
      // every right note gets a little hop of the whole stage (wrong ones wobble via the verdict effect)
      if (correct) cam.kick(0.45, 'good')
      if (correct && status.idx === startLength + status.round - 1) {
        setPopup((p) => ({ text: status.round + 1 === rounds ? '' : t('game.seq.roundClear'), color: accent, k: p.k + 1 }))
        if (status.round + 1 < rounds) {
          sfx.play('success')
          cam.kick(1, 'good')
          padPos.forEach((pp, i) => spawn([pp[0], pp[1] + 1.2, pp[2]], pal.festive[i % pal.festive.length], { count: 10, speed: 1.6 }))
        }
      }
      const nextIdx = status.globalIdx + 1
      const key = `seq:p:${attempt}:${status.round}:${status.idx}`
      myPresses.current.add(key)
      const patch: Record<string, unknown> = { [key]: { n: pad, by: me } satisfies Entry }
      if (collab) patch.turn = roster[nextIdx % roster.length]
      setPending((p) => ({ ...p, ...patch }))
      patchShared(patch)
    },
    [attempt, ended, phase, myTurn, turnHolder, flash, melody, status, startLength, rounds, accent, me, collab, roster, patchShared, shake, padPos, spawn, pal.festive, cam],
  )

  useKeys((k) => {
    const n = Number(k)
    if (n >= 1 && n <= padCount) press(n - 1)
  })

  const start = () => {
    sfx.unlock()
    sfx.play('magic')
    const ros = [...present].sort()
    const patch = { 'seq:attempt': attempt + 1, 'seq:roster': ros, turn: ros.length >= 3 ? ros[0] : null }
    setPending(patch)
    patchShared(patch)
  }

  const hint =
    attempt <= 0
      ? ''
      : ended
        ? ''
        : phase === 'listen'
          ? t('game.seq.listen')
          : collab
            ? myTurn
              ? t('game.seq.yourNote')
              : t('game.seq.theirNote', { name: turnHolder })
            : t(coarse ? 'game.seq.yourTurnTap' : 'game.seq.yourTurnPlay')

  return (
    <Shell
      theme={theme}
      shakeRef={shakeRef}
      hud={
        <>
          <Chip theme={theme} label={t(`game.seq.inst.${instrument}` as DictKey)} value={t('game.seq.round', { n: Math.min(rounds, status.round + 1), total: rounds })} accent={accent} />
          <Chip theme={theme} label={t('game.notes')} value={attempt > 0 && !ended ? `${status.idx} / ${startLength + status.round}` : '—'} />
          <Chip theme={theme} label={perks.double ? t('paper.scoreX2') : t('paper.score')} value={perks.double ? score * 2 : score} accent={perks.double ? accent : undefined} />
          {collab && (
            <div className={`pointer-events-auto flex items-center gap-1 frame fb-chip px-2.5 py-1.5`}>
              {roster.map((u) => (
                <span
                  key={u}
                  className={`rounded-full px-2 py-0.5 text-xs font-bold transition ${u === turnHolder && !ended ? 'scale-110 text-white' : 'opacity-60'}`}
                  style={{ background: u === turnHolder && !ended ? userColor(u) : 'transparent', boxShadow: u === turnHolder ? `0 0 12px ${userColor(u)}` : undefined }}
                >
                  {u === me ? t('game.you') : u}
                </span>
              ))}
            </div>
          )}
        </>
      }
      bottom={
        hint ? (
          <div key={hint} className="paper animate-pop rounded-full! px-4 py-1.5 text-sm font-bold [@media(orientation:landscape)_and_(max-height:500px)]:px-3 [@media(orientation:landscape)_and_(max-height:500px)]:py-1 [@media(orientation:landscape)_and_(max-height:500px)]:text-xs" style={{ boxShadow: `0 0 0 2px ${accent}66, 0 0 22px -4px ${accent}, 0 10px 20px -10px rgba(0,0,0,.6)` }}>
            {hint}
            {phase === 'play' && <span className={`ml-2 text-xs ${pal.uiMuted}`}>{status.idx} / {startLength + status.round}</span>}
            {!coarse && <span className={`ml-2 text-xs ${pal.uiMuted}`}>{t('game.seq.keys', { n: padCount })}</span>}
          </div>
        ) : null
      }
      overlay={
        attempt <= 0 && !lastResult?.ok ? (
          <IntroCard
            theme={theme}
            accent={accent}
            title={t('game.seq.title', { inst: t(`game.seq.inst.${instrument}` as DictKey) })}
            lines={[
              t(coarse ? 'game.seq.introTap' : 'game.seq.introClick', { rounds, start: startLength }),
              present.length >= 3 ? t('game.seq.turns') : t('game.seq.anyone'),
            ]}
            onStart={start}
          />
        ) : ended || lastResult?.ok ? (
          <ResultLayer
            theme={theme}
            accent={accent}
            ended={ended}
            localWin={status.result === 'won'}
            busy={busy}
            lastResult={lastResult}
            score={score}
            doubled={perks.double}
            onRetry={start}
            detail={status.result === 'lost' ? t('game.seq.lost', { r: status.round + 1, n: status.idx + 1, who: status.by ? ` (${status.by === me ? t('game.you') : status.by})` : '' }) : undefined}
          />
        ) : null
      }
    >
      <GameCanvas theme={theme} camera={{ position: [0, 3.2, 8.2], fov: 42 }}>
        <KickGroup kick={cam}>
        <Popup3DLight lit={lit.pad >= 0} color={lit.pad >= 0 ? pal.festive[lit.pad % pal.festive.length] : accent} />
        {theme === 'dark' && <Stars radius={60} depth={20} count={1500} factor={3} fade speed={0.6} />}
        <Sparkles count={60} scale={[10, 5, 4]} position={[0, 2.5, -1]} size={3} speed={0.3} color={pal.glow} />
        <Stage theme={theme} accent={accent} instrument={instrument} padCount={padCount} />
        {padPos.map((pos, i) => (
          <Pad
            key={i}
            index={i}
            instrument={instrument}
            position={pos}
            color={pal.festive[i % pal.festive.length]}
            lit={lit.pad === i}
            litKey={lit.k}
            enabled={phase === 'play' && !ended && myTurn}
            onPress={() => press(i)}
          />
        ))}
        <Bursts bursts={bursts} remove={remove} />
        </KickGroup>
      </GameCanvas>
      <Popup text={popup.text} color={popup.color} k={popup.k} />
      {attempt > 0 && !ended && phase === 'play' && !myTurn && (
        <div className="pointer-events-none absolute inset-x-0 bottom-14 flex justify-center [@media(orientation:landscape)_and_(max-height:500px)]:bottom-auto [@media(orientation:landscape)_and_(max-height:500px)]:top-14">
          <div className="rounded-full px-4 py-1.5 text-sm font-black text-white shadow-lg" style={{ background: userColor(turnHolder ?? ''), boxShadow: `0 0 24px ${userColor(turnHolder ?? '')}` }}>
            🎶 {turnHolder} is playing…
          </div>
        </div>
      )}
    </Shell>
  )
}

function padPositions(n: number): [number, number, number][] {
  const out: [number, number, number][] = []
  const spread = Math.min(Math.PI * 0.75, 0.42 * (n - 1))
  for (let i = 0; i < n; i++) {
    const a = n === 1 ? 0 : -spread / 2 + (spread * i) / (n - 1)
    out.push([Math.sin(a) * 4.2, 0, -Math.cos(a) * 4.2 + 3.4])
  }
  return out
}

function Popup3DLight({ lit, color }: { lit: boolean; color: string }) {
  const ref = useRef<THREE.PointLight>(null)
  useEffect(() => {
    ref.current?.color.set(color)
  }, [color])
  useFrame((_, dt) => {
    if (!ref.current) return
    ref.current.intensity = THREE.MathUtils.damp(ref.current.intensity, lit ? 6 : 0.6, 8, dt)
  })
  return <pointLight ref={ref} position={[0, 4, 3]} distance={14} />
}

function Stage({ theme, accent, instrument, padCount }: { theme: 'light' | 'dark'; accent: string; instrument: Instrument; padCount: number }) {
  const pal = palette(theme)
  const hanging = instrument === 'bells' || instrument === 'chimes' || instrument === 'ornaments'
  const beamCurve = useMemo(() => {
    const pts = padPositions(padCount).map(([x, , z]) => new THREE.Vector3(x, 3.3, z))
    const first = pts[0].clone().add(new THREE.Vector3(-0.8, 0, 0.3))
    const last = pts[pts.length - 1].clone().add(new THREE.Vector3(0.8, 0, 0.3))
    return new THREE.CatmullRomCurve3([first, ...pts, last])
  }, [padCount])
  return (
    <group>
      {/* snowy stage */}
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.02, 0]}>
        <circleGeometry args={[9, 64]} />
        <meshStandardMaterial color={pal.ground} roughness={0.95} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, 0.6]}>
        <ringGeometry args={[4.6, 4.75, 64, 1, Math.PI * 1.15, Math.PI * 0.7]} />
        <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={1.4} toneMapped={false} />
      </mesh>
      {/* snow mounds */}
      {[-5.5, -3, 3.5, 6].map((x, i) => (
        <mesh key={i} position={[x, -0.3, -3 - (i % 2)]} scale={[1.6, 0.7, 1.2]}>
          <sphereGeometry args={[1, 20, 14]} />
          <meshStandardMaterial color={pal.snow} roughness={1} />
        </mesh>
      ))}
      {/* pines in the back */}
      {[-6.5, -4.2, 4.6, 7].map((x, i) => (
        <group key={i} position={[x, 0, -4.5 - (i % 2) * 1.5]} scale={1 + (i % 2) * 0.4}>
          <mesh position={[0, 1.4, 0]}>
            <coneGeometry args={[1, 2.4, 8]} />
            <meshStandardMaterial color={theme === 'dark' ? '#1d3b4a' : '#2f6b45'} roughness={0.8} />
          </mesh>
          <mesh position={[0, 2.6, 0]}>
            <coneGeometry args={[0.7, 1.6, 8]} />
            <meshStandardMaterial color={theme === 'dark' ? '#24495a' : '#3a7f52'} roughness={0.8} />
          </mesh>
          <mesh position={[0, 1.9, 0]} scale={[1.02, 0.15, 1.02]}>
            <coneGeometry args={[1, 1, 8]} />
            <meshStandardMaterial color={pal.snow} />
          </mesh>
        </group>
      ))}
      {hanging && (
        <>
          <mesh>
            <tubeGeometry args={[beamCurve, 64, 0.09, 8, false]} />
            <meshStandardMaterial color={instrument === 'ornaments' ? '#2f6b45' : pal.wood} roughness={0.7} />
          </mesh>
          {[beamCurve.getPoint(0), beamCurve.getPoint(1)].map((p, i) => (
            <mesh key={i} position={[p.x, p.y / 2, p.z]}>
              <cylinderGeometry args={[0.1, 0.13, p.y, 8]} />
              <meshStandardMaterial color={pal.wood} />
            </mesh>
          ))}
        </>
      )}
    </group>
  )
}

function Pad({
  index, instrument, position, color, lit, litKey, enabled, onPress,
}: {
  index: number
  instrument: Instrument
  position: [number, number, number]
  color: string
  lit: boolean
  litKey: number
  enabled: boolean
  onPress: () => void
}) {
  const group = useRef<THREE.Group>(null)
  const swing = useRef<THREE.Group>(null)
  const mat = useRef<THREE.MeshStandardMaterial>(null)
  const light = useRef<THREE.PointLight>(null)
  const flame = useRef<THREE.Mesh>(null)
  const kick = useRef(0)
  const [hover, setHover] = useState(false)
  useEffect(() => {
    if (lit) kick.current = 1
  }, [lit, litKey])
  useFrame((st, dt) => {
    const t = st.clock.elapsedTime
    kick.current = Math.max(0, kick.current - dt * 1.6)
    const k = kick.current
    if (mat.current) mat.current.emissiveIntensity = THREE.MathUtils.damp(mat.current.emissiveIntensity, lit ? 3.2 : hover && enabled ? 0.7 : 0.18, 10, dt)
    if (light.current) light.current.intensity = THREE.MathUtils.damp(light.current.intensity, lit ? 4 : 0, 10, dt)
    if (swing.current) {
      if (instrument === 'drums') {
        swing.current.scale.y = 1 - Math.sin(k * Math.PI * 4) * 0.08 * k
      } else if (instrument === 'candles') {
        swing.current.rotation.z = Math.sin(t * 1.3 + index) * 0.02
      } else {
        swing.current.rotation.z = Math.sin(t * 1.1 + index) * 0.04 + Math.sin(k * 14) * 0.35 * k
        swing.current.rotation.x = Math.sin(k * 11) * 0.12 * k
      }
    }
    if (flame.current) {
      const f = 1 + Math.sin(t * 17 + index * 3) * 0.08 + Math.sin(t * 7.3) * 0.05 + (lit ? 0.9 : 0)
      flame.current.scale.set(f * 0.9, f * (lit ? 1.6 : 1), f * 0.9)
    }
    if (group.current) {
      const s = THREE.MathUtils.damp(group.current.scale.x, hover && enabled ? 1.08 : 1, 10, dt)
      group.current.scale.setScalar(s)
    }
  })
  const handlers = {
    onClick: (e: { stopPropagation: () => void }) => {
      e.stopPropagation()
      onPress()
    },
    onPointerOver: (e: { stopPropagation: () => void; pointerType?: string }) => {
      e.stopPropagation()
      // touch has no hover: a tap would leave the pad stuck "hovered" (scaled up)
      if (e.pointerType && e.pointerType !== 'mouse') return
      setHover(true)
      document.body.style.cursor = enabled ? 'pointer' : 'default'
    },
    onPointerOut: () => {
      setHover(false)
      document.body.style.cursor = 'default'
    },
  }
  useEffect(() => () => void (document.body.style.cursor = 'default'), [])
  const material = <meshStandardMaterial ref={mat} color={color} emissive={color} emissiveIntensity={0.18} metalness={instrument === 'bells' || instrument === 'chimes' ? 0.75 : 0.25} roughness={0.3} />

  let body: React.ReactNode = null
  if (instrument === 'bells') {
    body = (
      <group ref={swing} position={[0, 3.25, 0]}>
        <mesh position={[0, -0.35, 0]}>
          <cylinderGeometry args={[0.015, 0.015, 0.7, 4]} />
          <meshStandardMaterial color="#d9c7a0" />
        </mesh>
        <mesh position={[0, -1.35, 0]}>
          <latheGeometry args={[BELL_PROFILE, 32]} />
          {material}
        </mesh>
        <mesh position={[0, -1.72, 0]}>
          <sphereGeometry args={[0.12, 12, 10]} />
          <meshStandardMaterial color="#5a4630" metalness={0.6} />
        </mesh>
        <mesh position={[0, -0.72, 0]} rotation-x={Math.PI / 2}>
          <torusGeometry args={[0.1, 0.03, 8, 16]} />
          <meshStandardMaterial color="#d1a640" metalness={0.8} roughness={0.3} />
        </mesh>
      </group>
    )
  } else if (instrument === 'chimes') {
    const len = 2.2 - index * 0.22
    body = (
      <group ref={swing} position={[0, 3.25, 0]}>
        <mesh position={[0, -0.25, 0]}>
          <cylinderGeometry args={[0.012, 0.012, 0.5, 4]} />
          <meshStandardMaterial color="#d9c7a0" />
        </mesh>
        <mesh position={[0, -0.5 - len / 2, 0]}>
          <cylinderGeometry args={[0.16, 0.16, len, 20, 1, true]} />
          {material}
        </mesh>
        <mesh position={[0, -0.5 - len - 0.15, 0]}>
          <octahedronGeometry args={[0.13]} />
          <meshStandardMaterial color="#ffffff" emissive={color} emissiveIntensity={0.6} />
        </mesh>
      </group>
    )
  } else if (instrument === 'ornaments') {
    const drop = 0.6 + (index % 3) * 0.35
    body = (
      <group ref={swing} position={[0, 3.25, 0]}>
        <mesh position={[0, -drop / 2, 0]}>
          <cylinderGeometry args={[0.012, 0.012, drop, 4]} />
          <meshStandardMaterial color="#d9c7a0" />
        </mesh>
        <mesh position={[0, -drop - 0.08, 0]}>
          <cylinderGeometry args={[0.12, 0.12, 0.16, 12]} />
          <meshStandardMaterial color="#d1a640" metalness={0.9} roughness={0.25} />
        </mesh>
        <mesh position={[0, -drop - 0.62, 0]}>
          <sphereGeometry args={[0.55, 32, 24]} />
          {material}
        </mesh>
        <mesh position={[0, -drop - 0.62, 0]} rotation-x={Math.PI / 2}>
          <torusGeometry args={[0.555, 0.035, 8, 40]} />
          <meshStandardMaterial color="#ffffff" metalness={0.5} roughness={0.3} />
        </mesh>
      </group>
    )
  } else if (instrument === 'candles') {
    const h = 1 + (index % 3) * 0.35
    body = (
      <group ref={swing}>
        <mesh position={[0, 0.06, 0]}>
          <cylinderGeometry args={[0.55, 0.6, 0.12, 24]} />
          <meshStandardMaterial color="#d1a640" metalness={0.8} roughness={0.3} />
        </mesh>
        <mesh position={[0, 0.12 + h / 2, 0]}>
          <cylinderGeometry args={[0.28, 0.3, h, 24]} />
          {material}
        </mesh>
        <mesh position={[0, 0.12 + h + 0.05, 0]}>
          <cylinderGeometry args={[0.01, 0.01, 0.12, 4]} />
          <meshStandardMaterial color="#222" />
        </mesh>
        <mesh ref={flame} position={[0, 0.12 + h + 0.22, 0]}>
          <sphereGeometry args={[0.1, 12, 10]} />
          <meshBasicMaterial color="#ffd27a" toneMapped={false} />
        </mesh>
        <pointLight position={[0, 0.12 + h + 0.3, 0]} color="#ffb347" intensity={0.8} distance={3} />
      </group>
    )
  } else {
    body = (
      <group ref={swing}>
        <mesh position={[0, 0.5, 0]}>
          <cylinderGeometry args={[0.6, 0.6, 1, 28]} />
          {material}
        </mesh>
        <mesh position={[0, 1.005, 0]} rotation-x={-Math.PI / 2}>
          <circleGeometry args={[0.58, 28]} />
          <meshStandardMaterial color="#fbf3e4" roughness={0.9} />
        </mesh>
        {[0.04, 0.98].map((y) => (
          <mesh key={y} position={[0, y, 0]} rotation-x={Math.PI / 2}>
            <torusGeometry args={[0.61, 0.05, 8, 32]} />
            <meshStandardMaterial color="#d1a640" metalness={0.8} roughness={0.3} />
          </mesh>
        ))}
        {[0, 1, 2, 3, 4, 5].map((k) => (
          <mesh key={k} position={[Math.cos((k / 6) * Math.PI * 2) * 0.61, 0.5, Math.sin((k / 6) * Math.PI * 2) * 0.61]} rotation-z={(k % 2 ? 1 : -1) * 0.5}>
            <cylinderGeometry args={[0.015, 0.015, 1, 4]} />
            <meshStandardMaterial color="#ffffff" />
          </mesh>
        ))}
      </group>
    )
  }

  const hanging = instrument === 'bells' || instrument === 'chimes' || instrument === 'ornaments'
  return (
    <group ref={group} position={position}>
      {body}
      {/* invisible, generous hit volume: thin chimes / small candles are easy to hit with a thumb */}
      <mesh position={[0, hanging ? 1.95 : 0.95, 0]} {...handlers}>
        <cylinderGeometry args={[0.8, 0.8, hanging ? 2.7 : 1.9, 12]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </mesh>
      <pointLight ref={light} position={[0, instrument === 'bells' || instrument === 'chimes' || instrument === 'ornaments' ? 1.8 : 1.2, 0.6]} color={color} intensity={0} distance={5} />
      {/* key hint disc */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.015, 0.9]}>
        <circleGeometry args={[0.2, 24]} />
        <meshBasicMaterial color={color} transparent opacity={0.55} toneMapped={false} />
      </mesh>
    </group>
  )
}

const BELL_PROFILE = [
  new THREE.Vector2(0.0, 0.62),
  new THREE.Vector2(0.18, 0.6),
  new THREE.Vector2(0.3, 0.5),
  new THREE.Vector2(0.36, 0.25),
  new THREE.Vector2(0.42, 0.0),
  new THREE.Vector2(0.55, -0.22),
  new THREE.Vector2(0.62, -0.3),
  new THREE.Vector2(0.6, -0.34),
  new THREE.Vector2(0.5, -0.3),
]
