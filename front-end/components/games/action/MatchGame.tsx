'use client'
/**
 * MATCH — memory cards on a frosted table. Matched pairs, moves and live "peeks" (what each friend
 * currently has flipped) are shared, so the team plays one board together against a move budget.
 */
import { useFrame, useThree } from '@react-three/fiber'
import { useOptimisticShared } from '../lib/optimistic'
import { Sparkles } from '@react-three/drei'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { sfx } from '@/lib/audio/sfx'
import type { EngineProps } from '../types'
import { makeRng } from '../lib/rng'
import { celebrate } from '../ui/juice'
import {
  Bar, Bursts, Chip, GameCanvas, KickGroup, Popup, ResultLayer, Shell, palette, readNum, useBursts, useKick, useShake, useSubmitOnce, useTextTexture,
  useWinFallback, useTimeouts, userColor,
  HintTag,
} from './common'
import { useT } from '@/lib/i18n/client'

const SPACE_X = 1.55
const SPACE_Z = 2.05

type CardDef = { pair: number; text: string; side: 'a' | 'b' }
type Peek = { a: number; i: number[] }

export function MatchGame(props: EngineProps<'match'>) {
  const t = useT()
  const { activity, playerCount, me, present, shared, patchShared, submit, busy, lastResult, theme, accent } = props
  const { pairs, theme: cardTheme } = activity.data
  const pal = palette(theme)
  const budget = Math.round(pairs.length * (playerCount <= 2 ? 3 : playerCount >= 5 ? 2.3 : 2.6)) + 2

  const [state, setPending] = useOptimisticShared(shared as Record<string, unknown>)
  const attempt = readNum(state['match:attempt'])

  const deck = useMemo(() => {
    const rng = makeRng(`${activity.id}:match:${attempt}`)
    const cards: CardDef[] = pairs.flatMap((p, k) => [
      { pair: k, text: p.a, side: 'a' as const },
      { pair: k, text: p.b, side: 'b' as const },
    ])
    return rng.shuffle(cards)
  }, [activity.id, attempt, pairs])
  // the deck order is shared; the grid shape is local only — a sideways phone gets a wide, short grid
  const [wide, setWide] = useState(false)
  const n = deck.length
  const cols = wide ? Math.ceil(n / (n <= 10 ? 2 : n <= 18 ? 3 : 4)) : n % 5 === 0 || n === 14 ? 5 : 4
  const rows = Math.ceil(n / cols)
  const coarse = useMemo(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches, [])

  const matchedBy = (pair: number): string | null => {
    const v = state[`pair:${attempt}:${pair}`]
    return typeof v === 'string' ? v : null
  }
  const matchedCount = pairs.filter((_, k) => matchedBy(k)).length
  const moves = Object.entries(state)
    .filter(([k]) => k.startsWith(`moves:${attempt}:`))
    .reduce((s, [, v]) => s + readNum(v), 0)
  const won = matchedCount >= pairs.length
  const lost = !won && moves >= budget
  const ended = won || lost

  const peeks = useMemo(() => {
    const m = new Map<number, string>()
    for (const [k, v] of Object.entries(shared)) {
      if (!k.startsWith('peek:') || k === `peek:${me}`) continue
      const pk = v as Peek | null
      if (pk && pk.a === attempt && Array.isArray(pk.i)) pk.i.forEach((idx) => m.set(idx, k.slice(5)))
    }
    return m
  }, [shared, me, attempt])

  const [flipped, setFlipped] = useState<number[]>([])
  const [myMoves, setMyMoves] = useState(0)
  const [combo, setCombo] = useState(0)
  const [wrongPair, setWrongPair] = useState<number[]>([])
  const { bursts, spawn, remove } = useBursts()
  const { ref: shakeRef, shake } = useShake()
  const cam = useKick()
  const [popup, setPopup] = useState({ text: '', color: accent, k: 0 })
  const later = useTimeouts()
  const submitOnce = useSubmitOnce(submit)
  useWinFallback({ won, attemptKey: `match:${attempt}`, payload: () => ({ success: true, score: Math.max(10, (budget - moves) * 50 + pairs.length * 100) }), me, present, busy, lastResult, submitOnce })

  useEffect(() => {
    // reset local state on new attempt
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFlipped([])
    setMyMoves(readNum(shared[`moves:${attempt}:${me}`]))
    setCombo(0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt])

  const posOf = (i: number): [number, number, number] => {
    const x = (i % cols) - (cols - 1) / 2
    const z = Math.floor(i / cols) - (rows - 1) / 2
    return [x * SPACE_X, 0.06, z * SPACE_Z]
  }

  const click = (i: number) => {
    if (ended || busy || lastResult?.ok) return
    const card = deck[i]
    if (matchedBy(card.pair) || flipped.includes(i) || flipped.length >= 2) return
    sfx.play('whoosh', { volume: 0.6 })
    const next = [...flipped, i]
    setFlipped(next)
    patchShared({ [`peek:${me}`]: { a: attempt, i: next } satisfies Peek })
    if (next.length < 2) return
    const [a, b] = next.map((j) => deck[j])
    const nm = myMoves + 1
    setMyMoves(nm)
    const totalMoves = moves + 1
    const patch: Record<string, unknown> = { [`moves:${attempt}:${me}`]: nm }
    if (a.pair === b.pair) {
      patch[`pair:${attempt}:${a.pair}`] = me
      const c = combo + 1
      setCombo(c)
      sfx.play('success')
      sfx.note(Math.min(7, c + 1), 'chimes', 0.5)
      cam.kick(0.6 + Math.min(c, 4) * 0.1, 'good')
      next.forEach((j) => {
        const p = posOf(j)
        spawn([p[0], 0.5, p[2]], userColor(me), { count: 26, speed: 2.8 })
      })
      setPopup((p) => ({ text: c > 1 ? t('game.match.combo', { n: c }) : t('game.match.one'), color: accent, k: p.k + 1 }))
      later(() => {
        setFlipped([])
        patchShared({ [`peek:${me}`]: null })
      }, 350)
      setPending((p) => ({ ...p, ...patch }))
      patchShared(patch)
      if (matchedCount + 1 >= pairs.length) {
        // celebratory beat before the verdict: fanfare + a fountain of bursts over the whole table
        const score = Math.max(10, (budget - totalMoves) * 50 + pairs.length * 100)
        celebrate(null, undefined, { ms: 0, colors: [accent, '#ffd68a', '#ffffff', userColor(me)] })
        later(() => sfx.play('cheer'), 180)
        deck.forEach((_, j) => {
          const p = posOf(j)
          later(() => spawn([p[0], 0.6, p[2]], j % 2 ? accent : userColor(me), { count: 14, speed: 3.4 }), 40 * j)
        })
        setPopup((p) => ({ text: t('game.match.all'), color: accent, k: p.k + 1 }))
        later(() => submitOnce(`match:${attempt}`, { success: true, score }), 720)
      } else if (totalMoves >= budget) {
        submitOnce(`match:${attempt}`, { success: false, score: (matchedCount + 1) * 100 })
      }
    } else {
      setCombo(0)
      // gentle "not quite": soft knock + a tiny table wobble, never a sting
      sfx.play('vote', { volume: 0.45, pitch: 0.85 })
      shake(0.35)
      cam.kick(0.5, 'bad')
      setWrongPair(next)
      setPending((p) => ({ ...p, ...patch }))
      patchShared(patch)
      later(() => {
        setWrongPair([])
        setFlipped([])
        patchShared({ [`peek:${me}`]: null })
      }, 950)
      if (totalMoves >= budget) {
        shake(0.8)
        sfx.play('fail', { volume: 0.6 })
        submitOnce(`match:${attempt}`, { success: false, score: matchedCount * 100 })
      }
    }
  }

  // celebrate teammates' matches
  const seenPairs = useRef<Set<string>>(new Set())
  useEffect(() => {
    pairs.forEach((_, k) => {
      const by = matchedBy(k)
      const key = `${attempt}:${k}`
      if (by && !seenPairs.current.has(key)) {
        seenPairs.current.add(key)
        if (by !== me) {
          sfx.play('pop')
          deck.forEach((c, j) => {
            if (c.pair === k) {
              const p = posOf(j)
              spawn([p[0], 0.5, p[2]], userColor(by), { count: 18 })
            }
          })
        }
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared, attempt])

  const retry = () => {
    sfx.play('magic')
    const patch = { 'match:attempt': attempt + 1, [`peek:${me}`]: null }
    setPending(patch)
    patchShared(patch)
  }

  const remaining = Math.max(0, budget - moves)

  return (
    <Shell
      theme={theme}
      shakeRef={shakeRef}
      hud={
        <>
          <Chip theme={theme} label={cardTheme} value={t('game.pairs', { a: matchedCount, b: pairs.length })} accent={accent} />
          <Chip
            theme={theme}
            label={t('game.teamMovesLeft', { n: remaining })}
            value={<Bar value={remaining} max={budget} accent={remaining <= 3 ? '#ff6b6b' : accent} theme={theme} />}
            pulse={remaining <= 3 && !ended}
          />
          <Chip theme={theme} label={t('game.yourMoves')} value={myMoves} />
          {combo > 1 && <Chip theme={theme} label={t('game.streak')} value={`×${combo}`} accent={pal.glow} pulse />}
        </>
      }
      bottom={
        <HintTag>
          <span className="phone-l:hidden">{t('game.match.hintLong')}</span>
          <span className="hidden phone-l:inline">{t(coarse ? 'game.match.hintTap' : 'game.match.hintFlip')}</span>
        </HintTag>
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
            detail={t('game.matchDetail', { a: matchedCount, b: pairs.length, m: moves, budget })}
          />
        ) : null
      }
    >
      <GameCanvas theme={theme} camera={{ position: [0, 9.5, 5.2], fov: 45 }} fog={[14, 30]}>
        <FitCamera w={(cols - 1) * SPACE_X + 1.5} d={(rows - 1) * SPACE_Z + 2} onAspect={(a) => setWide(a > 1.35)} />
        <KickGroup kick={cam}>
        <Table theme={theme} accent={accent} />
        {deck.map((c, i) => {
          const by = matchedBy(c.pair)
          const peekBy = peeks.get(i) ?? null
          return (
            <Card3D
              key={`${attempt}:${i}`}
              def={c}
              position={posOf(i)}
              faceUp={!!by || flipped.includes(i) || !!peekBy}
              matchedBy={by}
              peekBy={peekBy}
              wrong={wrongPair.includes(i)}
              theme={theme}
              accent={accent}
              onClick={() => click(i)}
              index={i}
            />
          )
        })}
        <Sparkles count={40} scale={[9, 2, 7]} position={[0, 1, 0]} size={3} speed={0.3} color={pal.glow} />
        <Bursts bursts={bursts} remove={remove} />
        </KickGroup>
      </GameCanvas>
      <Popup text={popup.text} color={popup.color} k={popup.k} />
    </Shell>
  )
}

/**
 * Frames the whole card grid for the current canvas size: keeps the original 29° tilt, pulls in as close
 * as the grid allows (bigger cards = bigger thumb targets) and leaves room for the HUD chips on top.
 */
const VIEW_DIR = new THREE.Vector3(0, 9.5, 5.2).normalize()
const COS_TILT = 9.5 / Math.hypot(9.5, 5.2)
function FitCamera({ w, d, onAspect }: { w: number; d: number; onAspect: (aspect: number) => void }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const width = useThree((s) => s.size.width)
  const height = useThree((s) => s.size.height)
  const invalidate = useThree((s) => s.invalidate)
  const aspect = width / Math.max(1, height)
  useEffect(() => {
    onAspect(aspect)
  }, [aspect, onAspect])
  useEffect(() => {
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)
    const tanH = tanV * aspect
    const dist = Math.max(7, ((w / 2) / tanH) * 1.12, ((d * COS_TILT) / 2 / tanV) * 1.32)
    const tz = -0.35 // look a touch beyond the centre so the board sits below the HUD chips
    camera.position.set(VIEW_DIR.x * dist, VIEW_DIR.y * dist, tz + VIEW_DIR.z * dist)
    camera.lookAt(0, 0, tz)
    camera.updateProjectionMatrix()
    invalidate()
  }, [camera, aspect, w, d, invalidate])
  return null
}

function Table({ theme, accent }: { theme: 'light' | 'dark'; accent: string }) {
  const pal = palette(theme)
  return (
    <group>
      <mesh position={[0, -0.15, 0]}>
        <boxGeometry args={[9.5, 0.3, 7.6]} />
        <meshStandardMaterial color={theme === 'dark' ? '#1d2a55' : '#8a5a3b'} roughness={theme === 'dark' ? 0.2 : 0.6} metalness={theme === 'dark' ? 0.4 : 0} />
      </mesh>
      <mesh position={[0, 0.005, 0]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[8.9, 7.0]} />
        <meshStandardMaterial color={theme === 'dark' ? '#253a74' : '#2f6b45'} roughness={0.95} />
      </mesh>
      {[
        [0, 3.65, 9.5, 0.08],
        [0, -3.65, 9.5, 0.08],
        [4.6, 0, 0.08, 7.3],
        [-4.6, 0, 0.08, 7.3],
      ].map(([x, z, w, d], i) => (
        <mesh key={i} position={[x, 0.03, z]}>
          <boxGeometry args={[w, 0.06, d]} />
          <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={1.2} toneMapped={false} />
        </mesh>
      ))}
      <mesh position={[0, -0.32, 0]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[40, 40]} />
        <meshStandardMaterial color={pal.ground} />
      </mesh>
      {/* candles on corners */}
      {[
        [-4.3, -3.4],
        [4.3, -3.4],
      ].map(([x, z]) => (
        <group key={x} position={[x, 0, z]}>
          <mesh position={[0, 0.3, 0]}>
            <cylinderGeometry args={[0.12, 0.12, 0.6, 12]} />
            <meshStandardMaterial color="#fff2d6" />
          </mesh>
          <mesh position={[0, 0.7, 0]}>
            <sphereGeometry args={[0.07, 8, 8]} />
            <meshBasicMaterial color="#ffcf6b" toneMapped={false} />
          </mesh>
          <pointLight position={[0, 0.9, 0]} color="#ffb347" intensity={2} distance={5} />
        </group>
      ))}
    </group>
  )
}

function Card3D({
  def, position, faceUp, matchedBy, peekBy, wrong, theme, accent, onClick, index,
}: {
  def: CardDef
  position: [number, number, number]
  faceUp: boolean
  matchedBy: string | null
  peekBy: string | null
  wrong: boolean
  theme: 'light' | 'dark'
  accent: string
  onClick: () => void
  index: number
}) {
  const g = useRef<THREE.Group>(null)
  const edge = useRef<THREE.MeshStandardMaterial>(null)
  const hover = useRef(false)
  // little celebratory hop + spin when this card's pair gets matched
  const hop = useRef(0)
  const wasMatched = useRef(!!matchedBy)
  useEffect(() => {
    if (matchedBy && !wasMatched.current) hop.current = 1
    wasMatched.current = !!matchedBy
  }, [matchedBy])
  const front = useTextTexture(def.text, {
    w: 256,
    h: 352,
    bg: theme === 'dark' ? '#eef4ff' : '#fffaf0',
    fg: theme === 'dark' ? '#1b2050' : '#5a2a14',
    border: def.side === 'a' ? accent : '#c9a227',
    sub: def.side === 'a' ? '✦' : '❄',
    radius: 28,
  }, [accent, theme])
  const back = useTextTexture('', {
    w: 256,
    h: 352,
    bg: theme === 'dark' ? '#2b2f7a' : '#b3313d',
    pattern: 'snow',
    accent: '#ffffff',
    border: '#f2c15b',
    radius: 28,
  }, [theme])
  const edgeColor = matchedBy ? userColor(matchedBy) : peekBy ? userColor(peekBy) : wrong ? '#ff6b6b' : accent
  const edgeCol = useMemo(() => new THREE.Color(edgeColor), [edgeColor])
  useFrame((st, dt) => {
    const c = g.current
    if (!c) return
    const t = st.clock.elapsedTime
    hop.current = Math.max(0, hop.current - dt * 1.8)
    const hopY = Math.sin(hop.current * Math.PI) * 0.7
    c.rotation.y = hop.current > 0 ? (1 - hop.current) * Math.PI * 2 : THREE.MathUtils.damp(c.rotation.y, 0, 8, dt)
    const targetRot = faceUp ? Math.PI : 0
    c.rotation.z = THREE.MathUtils.damp(c.rotation.z, targetRot, 9, dt)
    const lift = (faceUp && !matchedBy ? 0.35 : 0) + (hover.current && !faceUp ? 0.15 : 0) + Math.abs(Math.sin(c.rotation.z)) * 0.5
    c.position.y = THREE.MathUtils.damp(c.position.y, position[1] + lift + hopY + (matchedBy ? Math.sin(t * 2 + index) * 0.04 : 0), 10, dt)
    c.position.x = position[0] + (wrong ? Math.sin(t * 40) * 0.05 : 0)
    if (edge.current) {
      edge.current.color.copy(edgeCol)
      edge.current.emissive.copy(edgeCol)
      edge.current.emissiveIntensity = matchedBy ? 2 + Math.sin(t * 3) * 0.5 : peekBy ? 1.8 : hover.current ? 1.2 : 0.3
    }
  })
  return (
    <group
      ref={g}
      position={position}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      onPointerOver={(e) => {
        e.stopPropagation()
        // touch has no hover — without this a tapped card would stay "lifted"
        if (e.pointerType !== 'mouse') return
        hover.current = true
        document.body.style.cursor = 'pointer'
      }}
      onPointerOut={() => {
        hover.current = false
        document.body.style.cursor = 'default'
      }}
    >
      {/* rotation about z flips the card over its long edge; face is on -y side */}
      <mesh>
        <boxGeometry args={[1.32, 0.05, 1.82]} />
        <meshStandardMaterial ref={edge} color={accent} emissive={accent} emissiveIntensity={0.3} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.027, 0]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[1.26, 1.76]} />
        <meshStandardMaterial map={back} roughness={0.6} />
      </mesh>
      <mesh position={[0, -0.027, 0]} rotation-x={Math.PI / 2} rotation-z={Math.PI}>
        <planeGeometry args={[1.26, 1.76]} />
        <meshStandardMaterial map={front} roughness={0.5} emissive="#ffffff" emissiveIntensity={matchedBy ? 0.15 : 0} emissiveMap={front} />
      </mesh>
    </group>
  )
}
