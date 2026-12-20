'use client'
/**
 * HIDDEN — a cluttered, firelit room. Items are tucked onto shelves, under tables, behind the tree.
 * Orbit around, click to find. Found items are shared live (`found:<name>` = finder).
 */
import { useFrame } from '@react-three/fiber'
import { Html, OrbitControls, Sparkles } from '@react-three/drei'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { ItemModel } from '@/components/three/assets/items'
import { ASSET_KEYS, type AssetKey } from '@/lib/game/schema'
import { sfx } from '@/lib/audio/sfx'
import type { EngineProps } from '../types'
import { makeRng } from '../lib/rng'
import { celebrate } from '../ui/juice'
import {
  Bursts, Chip, GameCanvas, KickGroup, Popup, ResultLayer, Shell, fmtTime, palette, useBursts, useKick, useShake, useSubmitOnce, useWinFallback,
  userColor, HintTag, useTimeouts,
} from './common'
import { SandGlass } from '../ui/Materials'
import { useT } from '@/lib/i18n/client'

type Spot = { pos: [number, number, number]; rot?: number; scale: number; tilt?: number }

/** Hiding places — positions in room space (floor y=0, back wall z=-4, side walls x=±6). */
const SPOTS: Spot[] = [
  { pos: [-4.9, 2.28, -3.55], scale: 0.32 }, // bookshelf upper shelf, between books
  { pos: [-4.1, 1.38, -3.6], scale: 0.32 }, // bookshelf mid shelf
  { pos: [-5.15, 0.48, -3.55], scale: 0.32, rot: 0.6 }, // bookshelf bottom shelf
  { pos: [-4.6, 3.12, -3.5], scale: 0.3, tilt: 0.25 }, // on top of the bookshelf
  { pos: [-0.95, 1.92, -3.55], scale: 0.3 }, // mantle among candles
  { pos: [0.9, 1.92, -3.6], scale: 0.28, rot: -0.4 }, // mantle right
  { pos: [-1.55, 0.02, -3.1], scale: 0.32 }, // by the log basket
  { pos: [3.6, 0.02, -2.5], scale: 0.34 }, // under the tree among presents
  { pos: [4.6, 1.55, -3.0], scale: 0.26 }, // in the tree branches
  { pos: [0.4, 0.02, 0.2], scale: 0.36, rot: 1 }, // under the table
  { pos: [-0.45, 1.06, 0.35], scale: 0.3 }, // on the table behind the teapot
  { pos: [-4.2, 0.02, 1.8], scale: 0.34, rot: 0.7 }, // behind the armchair
  { pos: [-3.45, 0.66, 1.0], scale: 0.28, tilt: 0.4 }, // armchair cushion
  { pos: [-5.62, 1.62, -0.6], scale: 0.28, rot: 1.57 }, // window sill
  { pos: [5.0, 0.95, 2.2], scale: 0.3 }, // on top of crates
  { pos: [4.25, 0.02, 3.0], scale: 0.32 }, // between crates
  { pos: [1.65, 0.02, 2.6], scale: 0.3, rot: 2.1 }, // floor under the chair
  { pos: [2.0, 2.55, -3.85], scale: 0.26 }, // on the clock shelf
  { pos: [-2.4, 0.02, -1.0], scale: 0.3, tilt: 0.5 }, // on the rug corner
  { pos: [5.55, 0.02, -0.4], scale: 0.32 }, // corner shadows
]

export function HiddenGame(props: EngineProps<'hidden'>) {
  const t = useT()
  const { activity, playerCount, me, present, shared, patchShared, submit, busy, lastResult, perks, theme, accent } = props
  const { room, items, required } = activity.data
  const pal = palette(theme)

  const layout = useMemo(() => {
    const rng = makeRng(`${activity.id}:hidden`)
    const spots = rng.shuffle(SPOTS)
    const used = new Set(items.map((i) => i.asset))
    const decoyKinds = rng.shuffle(ASSET_KEYS.filter((k) => !used.has(k)))
    const decoyCount = Math.min(spots.length - items.length, playerCount >= 5 ? 6 : playerCount <= 2 ? 2 : 4)
    return {
      items: items.map((it, i) => ({ ...it, spot: spots[i % spots.length] })),
      decoys: Array.from({ length: Math.max(0, decoyCount) }, (_, i) => ({ asset: decoyKinds[i % decoyKinds.length] as AssetKey, spot: spots[items.length + i] })).filter((d) => d.spot),
      seed: rng.int(1e9),
    }
  }, [activity.id, items, playerCount])

  const [pending, setPending] = useState<Record<string, string>>({})
  const finder = (name: string): string | null => {
    const v = shared[`found:${name}`]
    return typeof v === 'string' ? v : (pending[name] ?? null)
  }
  const foundCount = items.filter((i) => finder(i.name)).length
  const done = foundCount >= required

  const { bursts, spawn, remove } = useBursts()
  const { ref: shakeRef, shake } = useShake()
  const cam = useKick()
  const coarse = useMemo(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches, [])
  const [popup, setPopup] = useState({ text: '', color: accent, k: 0 })
  const submitOnce = useSubmitOnce(submit)
  const later = useTimeouts()
  const myFinds = useRef<Set<string>>(new Set())
  const startedAt = useRef<number>(0)
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    startedAt.current = performance.now()
    const id = window.setInterval(() => setElapsed((performance.now() - startedAt.current) / 1000), 500)
    return () => window.clearInterval(id)
  }, [])
  useWinFallback({ won: done, attemptKey: `hidden:${activity.id}`, payload: () => ({ success: true, score: Math.max(50, Math.round(1000 - elapsed * 3)) }), me, present, busy, lastResult, submitOnce })

  const scoutTarget = perks.scout && elapsed >= 20 ? (layout.items.find((i) => !finder(i.name))?.name ?? null) : null

  const find = (name: string, pos: [number, number, number]) => {
    if (finder(name) || lastResult?.ok) return
    sfx.play('coin')
    sfx.play('magic', { volume: 0.5 })
    cam.kick(0.7, 'good')
    spawn([pos[0], pos[1] + 0.3, pos[2]], pal.glow, { count: 36, speed: 3 })
    spawn([pos[0], pos[1] + 0.3, pos[2]], accent, { count: 16, speed: 1.6, gravity: 1 })
    myFinds.current.add(name)
    setPending((p) => ({ ...p, [name]: me }))
    patchShared({ [`found:${name}`]: me })
    const next = foundCount + 1
    setPopup((p) => ({ text: next >= required ? t('game.hidden.allFound') : t('paper.dig.found', { name }), color: accent, k: p.k + 1 }))
    if (next >= required) {
      // every found item glows & sparkles once more, a fanfare plays, then the verdict goes out
      const payload = { success: true, score: Math.max(50, Math.round(1000 - elapsed * 3)) }
      celebrate(null, undefined, { ms: 0, colors: [accent, pal.glow, '#ffffff', userColor(me)] })
      later(() => sfx.play('cheer'), 200)
      layout.items.forEach((it, i) => {
        const s = it.spot.pos
        later(() => spawn([s[0], s[1] + 0.4, s[2]], i % 2 ? accent : pal.glow, { count: 18, speed: 2.4 }), 60 * i)
      })
      later(() => submitOnce(`hidden:${activity.id}`, payload), 700)
    }
  }

  const decoy = (pos: [number, number, number]) => {
    // gentle "hmm, not that": soft knock + a tiny wobble
    sfx.play('vote', { volume: 0.4, pitch: 0.85 })
    shake(0.3)
    cam.kick(0.5, 'bad')
    spawn(pos, '#9aa7c7', { count: 8, speed: 1 })
    setPopup((p) => ({ text: t('game.hidden.notOnList'), color: '#9aa7c7', k: p.k + 1 }))
  }

  // notice others' finds
  const seen = useRef<Set<string>>(new Set())
  useEffect(() => {
    for (const it of layout.items) {
      const f = finder(it.name)
      if (f && !seen.current.has(it.name)) {
        seen.current.add(it.name)
        if (f !== me && !myFinds.current.has(it.name)) {
          sfx.play('pop')
          setPopup((p) => ({ text: `${f} found ${it.name}`, color: userColor(f), k: p.k + 1 }))
          const s = it.spot.pos
          spawn([s[0], s[1] + 0.3, s[2]], userColor(f), { count: 24 })
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared])

  return (
    <Shell
      theme={theme}
      shakeRef={shakeRef}
      hud={
        <>
          <Chip theme={theme} label={room} value={t('game.found', { a: foundCount, b: required })} accent={accent} />
          <Chip theme={theme} label={t('paper.time')} value={<span className="inline-flex items-center gap-1"><SandGlass className="text-xs" />{fmtTime(elapsed)}</span>} />
          <div className={`pointer-events-auto flex max-w-full flex-wrap gap-1 frame fb-chip scroll-thin px-2.5 py-1.5 phone-l:flex-nowrap phone-l:overflow-x-auto phone-l:touch-pan-x phone-l:[&>span]:shrink-0 [@media(orientation:landscape)_and_(max-height:500px)]:gap-0.5 [@media(orientation:landscape)_and_(max-height:500px)]:px-2 [@media(orientation:landscape)_and_(max-height:500px)]:py-1 [@media(orientation:landscape)_and_(max-height:500px)]:[&>span]:text-[10px]`}>
            {items.map((it) => {
              const f = finder(it.name)
              return (
                <span
                  key={it.name}
                  className={`rounded-full px-2 py-0.5 text-xs font-bold transition ${f ? 'animate-pop text-white line-through decoration-2 [text-shadow:0_1px_1px_rgb(0_0_0/0.4)]' : 'fb-pill'}`}
                  style={f ? { background: userColor(f), boxShadow: `inset 0 1px 0 rgba(255,255,255,.4), 0 0 10px ${userColor(f)}` } : undefined}
                  title={f ? t('game.foundBy', { name: f }) : undefined}
                >
                  {f ? '✓ ' : '◦ '}
                  {it.name}
                  {f && <span className="ml-1 text-[10px] no-underline opacity-80">({f === me ? t('game.you') : f})</span>}
                </span>
              )
            })}
          </div>
        </>
      }
      bottom={
        <HintTag>
          {t(coarse ? 'game.hidden.hintTouch' : 'game.hidden.hintMouse')}
          {perks.scout && elapsed < 20 && <span className="ml-2 opacity-70">{t('game.hidden.scout', { n: Math.ceil(20 - elapsed) })}</span>}
        </HintTag>
      }
      overlay={
        done || lastResult?.ok ? (
          <ResultLayer theme={theme} accent={accent} ended={done} localWin busy={busy} lastResult={lastResult} />
        ) : null
      }
    >
      <GameCanvas theme={theme} camera={{ position: [0.5, 4.2, 9], fov: 48 }} fog={[14, 30]} snow={false}>
        <KickGroup kick={cam}>
        <OrbitControls
          target={[0, 1.3, -0.5]}
          enablePan={false}
          minDistance={3.5}
          maxDistance={11}
          minPolarAngle={0.35}
          maxPolarAngle={1.5}
          minAzimuthAngle={-1.0}
          maxAzimuthAngle={1.0}
          enableDamping
        />
        <Room theme={theme} accent={accent} seed={layout.seed} />
        {layout.items.map((it) => {
          const f = finder(it.name)
          return (
            <Hideable
              key={it.name}
              asset={it.asset}
              spot={it.spot}
              found={f}
              scout={scoutTarget === it.name}
              label={it.name}
              accent={accent}
              me={me}
              onFind={() => find(it.name, it.spot.pos)}
            />
          )
        })}
        {layout.decoys.map((d, i) => (
          <Hideable key={`d${i}`} asset={d.asset} spot={d.spot} found={null} scout={false} label="" accent={accent} me={me} onFind={() => decoy(d.spot.pos)} />
        ))}
        <Bursts bursts={bursts} remove={remove} />
        </KickGroup>
      </GameCanvas>
      <Popup text={popup.text} color={popup.color} k={popup.k} />
    </Shell>
  )
}

function Hideable({
  asset, spot, found, scout, label, accent, me, onFind,
}: {
  asset: AssetKey
  spot: Spot
  found: string | null
  scout: boolean
  label: string
  accent: string
  me: string
  onFind: () => void
}) {
  const ref = useRef<THREE.Group>(null)
  const ring = useRef<THREE.Mesh>(null)
  const foundAt = useRef<number | null>(null)
  useFrame((st, dt) => {
    const g = ref.current
    if (!g) return
    if (found && foundAt.current == null) foundAt.current = st.clock.elapsedTime
    const since = foundAt.current == null ? 0 : st.clock.elapsedTime - foundAt.current
    // found items hop up, spin, then settle hovering a little above their spot
    const hop = found ? Math.min(1, since * 2) : 0
    g.position.y = spot.pos[1] + hop * (0.25 + Math.sin(st.clock.elapsedTime * 2) * 0.05)
    g.rotation.y = (spot.rot ?? 0) + (found ? st.clock.elapsedTime * 1.2 : 0)
    const target = spot.scale * (found ? 1.15 : 1)
    g.scale.setScalar(THREE.MathUtils.damp(g.scale.x, target, 6, dt))
    if (ring.current) {
      ring.current.visible = scout && !found
      if (ring.current.visible) {
        const s = 1 + ((st.clock.elapsedTime * 1.2) % 1) * 1.5
        ring.current.scale.setScalar(s)
        ;(ring.current.material as THREE.MeshBasicMaterial).opacity = 1 - ((st.clock.elapsedTime * 1.2) % 1)
      }
    }
  })
  return (
    <group>
      <group
        ref={ref}
        position={spot.pos}
        rotation={[spot.tilt ?? 0, spot.rot ?? 0, 0]}
        scale={spot.scale}
        onClick={(e) => {
          e.stopPropagation()
          // a look-around drag that happens to end on an item is not a "find" (or a decoy miss)
          if (e.delta > 12) return
          onFind()
        }}
        onPointerOver={(e) => {
          e.stopPropagation()
          if (e.pointerType === 'mouse') document.body.style.cursor = found ? 'default' : 'pointer'
        }}
        onPointerOut={() => (document.body.style.cursor = 'default')}
      >
        <ItemModel kind={asset} glow={!!found || scout} />
        {/* invisible thumb-sized hit sphere (items are only ~0.3 units across) */}
        {!found && (
          <mesh position={[0, 0.6, 0]}>
            <sphereGeometry args={[1.35, 10, 8]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
          </mesh>
        )}
        {found && (
          <Html position={[0, 2.2, 0]} center distanceFactor={7} zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
            <div
              className="rounded-full px-2 py-0.5 text-xs font-black whitespace-nowrap text-white shadow-lg"
              style={{ background: userColor(found), boxShadow: `0 0 14px ${userColor(found)}` }}
            >
              {label} · {found === me ? 'you' : found}
            </div>
          </Html>
        )}
      </group>
      <mesh ref={ring} position={[spot.pos[0], spot.pos[1] + 0.03, spot.pos[2]]} rotation-x={-Math.PI / 2} visible={false}>
        <ringGeometry args={[0.25, 0.32, 32]} />
        <meshBasicMaterial color={accent} transparent toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
      {scout && !found && <Sparkles count={14} scale={0.8} size={4} position={[spot.pos[0], spot.pos[1] + 0.3, spot.pos[2]]} color={accent} speed={0.8} />}
    </group>
  )
}

// ------------------------------------------------------------------ the room
function Box({ p, s, c, e, ei, r = 0, rough = 0.8 }: { p: [number, number, number]; s: [number, number, number]; c: string; e?: string; ei?: number; r?: number; rough?: number }) {
  return (
    <mesh position={p} rotation-y={r}>
      <boxGeometry args={s} />
      <meshStandardMaterial color={c} emissive={e ?? '#000000'} emissiveIntensity={ei ?? 0} roughness={rough} />
    </mesh>
  )
}

function Room({ theme, accent, seed }: { theme: 'light' | 'dark'; accent: string; seed: number }) {
  const pal = palette(theme)
  const dark = theme === 'dark'
  const wall = dark ? '#2a2f52' : '#e9cfa6'
  const wood = dark ? '#3b2c4a' : '#8a5a3b'
  const woodDark = dark ? '#2a1f38' : '#6b4329'
  const books = useMemo(() => {
    const rng = makeRng(seed)
    const out: { p: [number, number, number]; s: [number, number, number]; c: string; r: number }[] = []
    const shelfY = [0.42, 1.32, 2.22]
    for (const y of shelfY) {
      let x = -5.55
      while (x < -3.55) {
        const w = 0.1 + rng.next() * 0.12
        const h = 0.45 + rng.next() * 0.3
        if (rng.chance(0.82)) out.push({ p: [x + w / 2, y + h / 2 - 0.36, -3.6 + rng.next() * 0.1], s: [w, h, 0.42], c: rng.pick(pal.festive.concat(['#5b3a29', '#2f4858', '#7a1f2b'])), r: rng.chance(0.15) ? 0.2 : 0 })
        x += w + 0.015 + (rng.chance(0.12) ? 0.35 : 0)
      }
    }
    return out
  }, [seed, pal.festive])
  const clutter = useMemo(() => {
    const rng = makeRng(seed + 7)
    return Array.from({ length: 9 }, () => ({
      p: [rng.range(-5, 5.4), 0, rng.range(-1.5, 3.4)] as [number, number, number],
      s: rng.range(0.25, 0.5),
      c: rng.pick(pal.festive),
      r: rng.range(0, Math.PI),
    }))
  }, [seed, pal.festive])
  const fire = useRef<THREE.PointLight>(null)
  const flames = useRef<THREE.Group>(null)
  useFrame((st) => {
    const t = st.clock.elapsedTime
    if (fire.current) fire.current.intensity = (dark ? 5 : 4) + Math.sin(t * 9) * 0.8 + Math.sin(t * 23) * 0.4
    const kids = flames.current?.children
    if (kids) for (let i = 0; i < kids.length; i++) kids[i].scale.y = 1 + Math.sin(t * (8 + i * 3) + i) * 0.25
  })
  return (
    <group>
      {/* shell */}
      <mesh rotation-x={-Math.PI / 2}>
        <planeGeometry args={[12, 9]} />
        <meshStandardMaterial color={dark ? '#2b2238' : '#a8754c'} roughness={0.7} />
      </mesh>
      {Array.from({ length: 12 }, (_, i) => (
        <mesh key={i} rotation-x={-Math.PI / 2} position={[-5.5 + i, 0.002, 0]}>
          <planeGeometry args={[0.02, 9]} />
          <meshBasicMaterial color={dark ? '#1b1526' : '#7d5233'} />
        </mesh>
      ))}
      <Box p={[0, 2.25, -4.05]} s={[12, 4.5, 0.1]} c={wall} />
      <Box p={[-6.05, 2.25, 0.5]} s={[0.1, 4.5, 9]} c={wall} />
      <Box p={[6.05, 2.25, 0.5]} s={[0.1, 4.5, 9]} c={wall} />
      <Box p={[0, 0.08, -3.98]} s={[12, 0.16, 0.06]} c={woodDark} />
      {/* rug */}
      <mesh rotation-x={-Math.PI / 2} position={[-0.6, 0.01, 0.2]}>
        <circleGeometry args={[2.8, 48]} />
        <meshStandardMaterial color={dark ? '#4b2d5c' : '#b3313d'} roughness={1} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[-0.6, 0.012, 0.2]}>
        <ringGeometry args={[2.3, 2.45, 48]} />
        <meshStandardMaterial color={dark ? accent : '#f2c15b'} roughness={1} />
      </mesh>
      {/* bookshelf */}
      <group>
        <Box p={[-4.55, 1.5, -3.62]} s={[2.3, 3.0, 0.08]} c={woodDark} />
        <Box p={[-5.68, 1.5, -3.4]} s={[0.08, 3, 0.55]} c={wood} />
        <Box p={[-3.42, 1.5, -3.4]} s={[0.08, 3, 0.55]} c={wood} />
        {[0.05, 0.95, 1.85, 2.98].map((y) => (
          <Box key={y} p={[-4.55, y, -3.4]} s={[2.3, 0.08, 0.55]} c={wood} />
        ))}
        {books.map((b, i) => (
          <Box key={i} p={b.p} s={b.s} c={b.c} r={b.r} />
        ))}
      </group>
      {/* fireplace */}
      <group position={[0, 0, -3.7]}>
        <Box p={[0, 0.9, 0]} s={[3, 1.8, 0.6]} c={dark ? '#4a4660' : '#a08c7a'} rough={1} />
        <Box p={[0, 0.6, 0.12]} s={[1.6, 1.2, 0.45]} c="#140c0a" />
        <Box p={[0, 1.85, 0.1]} s={[3.4, 0.14, 0.8]} c={wood} />
        <group ref={flames} position={[0, 0.12, 0.2]}>
          {[-0.3, 0, 0.3].map((x, i) => (
            <mesh key={x} position={[x, 0.25, 0]}>
              <coneGeometry args={[0.18 + (i === 1 ? 0.06 : 0), 0.6 + (i === 1 ? 0.2 : 0), 8]} />
              <meshBasicMaterial color={i === 1 ? '#ffd36e' : '#ff7a2f'} toneMapped={false} />
            </mesh>
          ))}
        </group>
        <pointLight ref={fire} position={[0, 0.6, 0.9]} color="#ff9a4a" distance={8} />
        {[-1.3, -0.6, 1.4].map((x) => (
          <group key={x} position={[x, 1.92, 0.15]}>
            <mesh position={[0, 0.18, 0]}>
              <cylinderGeometry args={[0.06, 0.06, 0.36, 10]} />
              <meshStandardMaterial color="#fff4dc" />
            </mesh>
            <mesh position={[0, 0.42, 0]}>
              <sphereGeometry args={[0.05, 8, 8]} />
              <meshBasicMaterial color="#ffcf6b" toneMapped={false} />
            </mesh>
          </group>
        ))}
        {/* stockings */}
        {[-1, 0, 1].map((x, i) => (
          <group key={x} position={[x * 0.9, 1.45, 0.35]}>
            <Box p={[0, 0, 0]} s={[0.22, 0.45, 0.06]} c={pal.festive[i]} />
            <Box p={[0.06, -0.24, 0]} s={[0.3, 0.14, 0.06]} c={pal.festive[i]} />
            <Box p={[0, 0.2, 0]} s={[0.26, 0.1, 0.08]} c="#ffffff" />
          </group>
        ))}
        {/* log basket */}
        <group position={[-1.9, 0, 0.6]}>
          <Box p={[0, 0.2, 0]} s={[0.6, 0.4, 0.4]} c={woodDark} />
          {[0, 1, 2].map((k) => (
            <mesh key={k} position={[-0.15 + k * 0.15, 0.45, 0]} rotation-x={Math.PI / 2}>
              <cylinderGeometry args={[0.07, 0.07, 0.5, 8]} />
              <meshStandardMaterial color="#6b4a2f" />
            </mesh>
          ))}
        </group>
      </group>
      {/* clock shelf */}
      <Box p={[2, 2.45, -3.85]} s={[1.2, 0.08, 0.35]} c={wood} />
      <mesh position={[2.4, 2.75, -3.9]}>
        <cylinderGeometry args={[0.25, 0.25, 0.1, 24]} />
        <meshStandardMaterial color="#f7ead2" />
      </mesh>
      {/* tree */}
      <group position={[4.4, 0, -2.6]}>
        <mesh position={[0, 0.3, 0]}>
          <cylinderGeometry args={[0.12, 0.15, 0.6, 8]} />
          <meshStandardMaterial color="#5a3d2b" />
        </mesh>
        {[
          [1.3, 1.6, 1.1],
          [1.05, 1.35, 1.9],
          [0.75, 1.1, 2.6],
        ].map(([r, h, y], i) => (
          <mesh key={i} position={[0, y, 0]}>
            <coneGeometry args={[r, h, 10]} />
            <meshStandardMaterial color={dark ? '#1e4a4a' : '#2f6b45'} roughness={0.8} />
          </mesh>
        ))}
        <mesh position={[0, 3.3, 0]}>
          <octahedronGeometry args={[0.2]} />
          <meshStandardMaterial color="#ffd36e" emissive="#ffc23a" emissiveIntensity={3} toneMapped={false} />
        </mesh>
        {Array.from({ length: 16 }, (_, i) => {
          const y = 0.9 + (i / 16) * 2.1
          const r = 1.2 * (1 - (y - 0.6) / 2.9)
          const a = i * 2.4
          return (
            <mesh key={i} position={[Math.cos(a) * r, y, Math.sin(a) * r]}>
              <sphereGeometry args={[0.07, 8, 8]} />
              <meshStandardMaterial color={pal.festive[i % pal.festive.length]} emissive={pal.festive[i % pal.festive.length]} emissiveIntensity={2} toneMapped={false} />
            </mesh>
          )
        })}
        <pointLight position={[0, 1.8, 1]} color={pal.glow} intensity={2} distance={5} />
        {/* presents */}
        {[
          [-0.9, 0.5, 0.5],
          [0.6, 0.4, 0.8],
          [-0.2, 0.35, 1.1],
          [1.0, 0.55, 0.0],
        ].map(([x, s, z], i) => (
          <group key={i} position={[x, s / 2, z]} rotation-y={i}>
            <Box p={[0, 0, 0]} s={[s, s, s]} c={pal.festive[(i + 2) % pal.festive.length]} />
            <Box p={[0, 0, 0]} s={[s + 0.01, s + 0.01, 0.08]} c="#ffffff" />
            <Box p={[0, 0, 0]} s={[0.08, s + 0.01, s + 0.01]} c="#ffffff" />
          </group>
        ))}
      </group>
      {/* table + teapot */}
      <group position={[-0.2, 0, 0.3]}>
        <Box p={[0, 0.98, 0]} s={[2.2, 0.08, 1.3]} c={wood} />
        <mesh position={[0, 0.9, 0]}>
          <boxGeometry args={[2.3, 0.14, 1.4]} />
          <meshStandardMaterial color={dark ? '#5e4a7a' : '#f3ead8'} roughness={1} />
        </mesh>
        {[
          [-1, -0.55],
          [1, -0.55],
          [-1, 0.55],
          [1, 0.55],
        ].map(([x, z]) => (
          <Box key={`${x}${z}`} p={[x, 0.47, z]} s={[0.1, 0.94, 0.1]} c={woodDark} />
        ))}
        <mesh position={[0.1, 1.2, 0.1]}>
          <sphereGeometry args={[0.24, 16, 12]} />
          <meshStandardMaterial color={accent} metalness={0.3} roughness={0.3} />
        </mesh>
        <mesh position={[0.4, 1.06, -0.3]}>
          <cylinderGeometry args={[0.09, 0.07, 0.16, 12]} />
          <meshStandardMaterial color="#ffffff" />
        </mesh>
        <mesh position={[0.7, 1.02, 0.25]} rotation-x={-Math.PI / 2}>
          <circleGeometry args={[0.22, 16]} />
          <meshStandardMaterial color="#e0c9a6" />
        </mesh>
      </group>
      {/* chair */}
      <group position={[1.7, 0, 2.4]} rotation-y={-0.5}>
        <Box p={[0, 0.55, 0]} s={[0.7, 0.08, 0.7]} c={wood} />
        <Box p={[0, 1.0, 0.31]} s={[0.7, 0.9, 0.08]} c={wood} />
        {[
          [-0.3, -0.3],
          [0.3, -0.3],
          [-0.3, 0.3],
          [0.3, 0.3],
        ].map(([x, z]) => (
          <Box key={`${x}${z}`} p={[x, 0.27, z]} s={[0.07, 0.55, 0.07]} c={woodDark} />
        ))}
      </group>
      {/* armchair */}
      <group position={[-3.5, 0, 1.2]} rotation-y={0.5}>
        <Box p={[0, 0.3, 0]} s={[1.3, 0.6, 1.1]} c={dark ? '#3a3f7a' : '#7a2f3a'} />
        <Box p={[0, 0.95, 0.5]} s={[1.3, 0.9, 0.25]} c={dark ? '#3a3f7a' : '#7a2f3a'} />
        <Box p={[-0.6, 0.75, 0]} s={[0.2, 0.4, 1.1]} c={dark ? '#323670' : '#6b2733'} />
        <Box p={[0.6, 0.75, 0]} s={[0.2, 0.4, 1.1]} c={dark ? '#323670' : '#6b2733'} />
        <Box p={[0, 0.63, -0.05]} s={[1.0, 0.1, 0.9]} c={dark ? '#4a50a0' : '#93404d'} />
      </group>
      {/* window */}
      <group position={[-5.98, 2.2, -0.6]}>
        <mesh rotation-y={Math.PI / 2}>
          <planeGeometry args={[1.8, 1.4]} />
          <meshStandardMaterial color={dark ? '#1b2a66' : '#cfe8ff'} emissive={dark ? '#4a6cff' : '#bfe0ff'} emissiveIntensity={dark ? 0.9 : 0.6} />
        </mesh>
        <Box p={[0.05, 0, 0]} s={[0.06, 1.5, 0.08]} c="#ffffff" />
        <Box p={[0.05, 0, 0]} s={[0.06, 0.08, 1.9]} c="#ffffff" />
        <Box p={[0.15, -0.62, 0]} s={[0.3, 0.08, 2]} c="#ffffff" />
        <pointLight color={dark ? '#7f9cff' : '#dff0ff'} intensity={3} distance={6} position={[0.8, 0, 0]} />
      </group>
      {/* crates */}
      <group position={[4.8, 0, 2.6]}>
        <Box p={[0.3, 0.4, -0.4]} s={[0.8, 0.8, 0.8]} c={woodDark} />
        <Box p={[-0.5, 0.3, 0.45]} s={[0.6, 0.6, 0.6]} c={wood} r={0.4} />
        <Box p={[0.35, 0.9, -0.4]} s={[0.5, 0.2, 0.6]} c={pal.festive[3]} r={0.2} />
      </group>
      {/* floor clutter: presents, yarn, books */}
      {clutter.map((c, i) => (
        <group key={i} position={[c.p[0], c.s / 2, c.p[2]]} rotation-y={c.r}>
          {i % 3 === 0 ? (
            <mesh>
              <sphereGeometry args={[c.s * 0.45, 12, 10]} />
              <meshStandardMaterial color={c.c} roughness={1} />
            </mesh>
          ) : (
            <Box p={[0, i % 3 === 1 ? -c.s * 0.35 : 0, 0]} s={i % 3 === 1 ? [c.s * 1.2, c.s * 0.25, c.s * 0.9] : [c.s, c.s, c.s]} c={c.c} />
          )}
        </group>
      ))}
      {/* garland on back wall */}
      {Array.from({ length: 14 }, (_, i) => (
        <mesh key={i} position={[-3 + i * 0.6, 3.9 - Math.sin((i / 13) * Math.PI) * 0.4, -3.95]}>
          <sphereGeometry args={[0.07, 8, 8]} />
          <meshStandardMaterial color={pal.festive[i % pal.festive.length]} emissive={pal.festive[i % pal.festive.length]} emissiveIntensity={2.5} toneMapped={false} />
        </mesh>
      ))}
      <pointLight position={[0, 3.6, 1]} color={dark ? '#8f7bff' : '#ffe1a8'} intensity={dark ? 3 : 4} distance={12} />
      <Sparkles count={40} scale={[10, 3.5, 7]} position={[0, 2, 0]} size={2} speed={0.15} color={dark ? '#b9a8ff' : '#fff1c9'} opacity={0.6} />
    </group>
  )
}
