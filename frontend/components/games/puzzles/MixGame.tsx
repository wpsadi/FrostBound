'use client'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { EngineProps } from '@/components/games/types'
import { ItemModel } from '@/components/three/assets/items'
import type { AssetKey } from '@/lib/game/schema'
import { sfx } from '@/lib/audio/sfx'
import { PuzzleLabel } from '../ui/PuzzleLabel'
import { PuzzleStage, puzzlePalette, type PuzzlePalette } from '../ui/PuzzleStage'
import { BigButton, GlassPanel, PlayerDot, PresenceRow, PuzzleShell, ResultBanner } from '../ui/PuzzleKit'
import { hashString, initials, playerColor, useVerdict } from '../ui/puzzleUtils'
import { bounce, good, oops } from '../ui/juice'
import { prefersReducedMotion } from '@/components/ui/a11y'
import { useT } from '@/lib/i18n/client'

const POT: [number, number, number] = [0, 0, 1.1]

function Ingredient({
  name,
  asset,
  shelfPos,
  potIndex,
  potCount,
  addedBy,
  pal,
  onToggle,
}: {
  name: string
  asset: AssetKey
  shelfPos: [number, number, number]
  potIndex: number // -1 = on shelf
  potCount: number
  addedBy?: string
  pal: PuzzlePalette
  onToggle: (at: { x: number; y: number }) => void
}) {
  const g = useRef<THREE.Group>(null)
  const [hover, setHover] = useState(false)
  const target = useMemo(() => new THREE.Vector3(), [])
  useEffect(() => () => void (document.body.style.cursor = ''), [])
  useFrame((s, dt) => {
    const o = g.current
    if (!o) return
    const t = s.clock.elapsedTime
    if (potIndex >= 0) {
      const a = (potIndex / Math.max(1, potCount)) * Math.PI * 2 + t * 0.5
      target.set(POT[0] + Math.cos(a) * 0.75, 2.05 + Math.sin(t * 2 + potIndex) * 0.12, POT[2] + Math.sin(a) * 0.45)
    } else target.set(shelfPos[0], shelfPos[1] + (hover ? 0.12 : 0), shelfPos[2])
    o.position.lerp(target, 1 - Math.exp(-dt * 4))
    o.rotation.y += dt * (potIndex >= 0 ? 1.5 : hover ? 2 : 0.2)
    const sc = potIndex >= 0 ? 0.45 : hover ? 0.62 : 0.55
    o.scale.setScalar(THREE.MathUtils.lerp(o.scale.x, sc, 1 - Math.exp(-dt * 8)))
  })
  return (
    <>
      <group
        ref={g}
        position={shelfPos}
        scale={0.55}
        onPointerOver={(e) => {
          e.stopPropagation()
          if (e.nativeEvent.pointerType !== 'mouse') return // touch: no sticky hover
          setHover(true)
          document.body.style.cursor = 'pointer'
        }}
        onPointerOut={() => {
          setHover(false)
          document.body.style.cursor = ''
        }}
        onClick={(e) => {
          e.stopPropagation()
          if (e.delta > 12) return // swipe, not a tap
          onToggle({ x: e.nativeEvent.clientX, y: e.nativeEvent.clientY })
        }}
      >
        {/* invisible finger-sized hit area */}
        <mesh position={[0, 0.5, 0]}>
          <sphereGeometry args={[0.9, 10, 8]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
        <ItemModel kind={asset} glow={potIndex >= 0 || hover} />
        {addedBy && <PuzzleLabel text={initials(addedBy)} size={0.22} color="#111" bg={playerColor(addedBy)} padding={0.25} position={[0, 1.4, 0]} />}
      </group>
      <PuzzleLabel
        text={name}
        size={0.12}
        maxWidth={1.1}
        color={potIndex >= 0 ? pal.accent : '#fff6e0'}
        bg={potIndex >= 0 ? '#00000055' : '#5b3b22e6'}
        padding={0.3}
        opacity={potIndex >= 0 ? 0.55 : 1}
        position={[shelfPos[0], shelfPos[1] - 0.16, shelfPos[2] + 0.35]}
      />
    </>
  )
}

function Cauldron({ pal, mixColor, stir, win, calm }: { pal: PuzzlePalette; mixColor: string; stir: number; win: number; calm: boolean }) {
  const liquid = useRef<THREE.MeshStandardMaterial>(null)
  const spoon = useRef<THREE.Group>(null)
  const fire = useRef<THREE.PointLight>(null)
  const flames = useRef<THREE.Group>(null)
  const bubbles = useRef<THREE.InstancedMesh>(null)
  const steam = useRef<THREE.Group>(null)
  const spin = useRef(0)
  const surge = useRef(0)
  const col = useMemo(() => new THREE.Color(), [])
  useEffect(() => void col.set(mixColor), [col, mixColor]) // parse the hex once, not every frame
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const seeds = useMemo(() => Array.from({ length: 24 }, (_, i) => ({ a: (i * 2.39996) % (Math.PI * 2), r: 0.15 + ((i * 37) % 10) / 14, s: 0.4 + ((i * 13) % 7) / 7 })), [])
  useEffect(() => {
    if (stir) spin.current += calm ? 0.5 : Math.PI * 2
  }, [stir, calm])
  useEffect(() => {
    if (win) surge.current = 2.5
  }, [win])
  useFrame((s, dt) => {
    const t = s.clock.elapsedTime
    surge.current = Math.max(0, surge.current - dt)
    if (liquid.current) {
      liquid.current.color.lerp(col, dt * 2)
      liquid.current.emissive.lerp(col, dt * 2)
      liquid.current.emissiveIntensity = 0.6 + Math.sin(t * 3) * 0.15 + surge.current
    }
    if (spoon.current) {
      const k = Math.min(1, spin.current)
      spin.current = Math.max(0, spin.current - dt * 4)
      spoon.current.rotation.y += dt * (0.6 + k * 6)
    }
    if (fire.current) fire.current.intensity = 14 + Math.sin(t * 17) * 3 + Math.sin(t * 7.1) * 3
    // plain loops: no closures allocated per frame
    if (flames.current) {
      const fl = flames.current.children
      for (let i = 0; i < fl.length; i++) {
        fl[i].scale.y = 1 + Math.sin(t * 12 + i * 2) * 0.25
        fl[i].rotation.y = t * 2 + i
      }
    }
    const bm = bubbles.current
    if (bm) {
      for (let i = 0; i < seeds.length; i++) {
        const b = seeds[i]
        const p = (t * b.s + i * 0.37) % 1
        dummy.position.set(Math.cos(b.a) * b.r * 0.7, 1.32 + p * (0.25 + surge.current * 0.6), Math.sin(b.a) * b.r * 0.7)
        dummy.scale.setScalar((1 - p) * 0.08 + 0.01)
        dummy.updateMatrix()
        bm.setMatrixAt(i, dummy.matrix)
      }
      bm.instanceMatrix.needsUpdate = true
    }
    if (steam.current) {
      const st = steam.current.children
      for (let i = 0; i < st.length; i++) {
        const c = st[i]
        const p = (t * 0.25 + i / 6) % 1
        c.position.set(Math.sin(t + i) * 0.3, 1.5 + p * 2.2, Math.cos(t * 0.7 + i) * 0.2)
        c.scale.setScalar(0.25 + p * 0.6)
        ;((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.3
      }
    }
  })
  return (
    <group position={POT}>
      {/* pot */}
      <mesh position={[0, 0.8, 0]} castShadow>
        <sphereGeometry args={[0.95, 40, 24, 0, Math.PI * 2, Math.PI * 0.22, Math.PI * 0.78]} />
        <meshStandardMaterial color="#26222c" metalness={0.7} roughness={0.35} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 1.55, 0]} rotation-x={Math.PI / 2}>
        <torusGeometry args={[0.6, 0.07, 12, 40]} />
        <meshStandardMaterial color="#3a3440" metalness={0.8} roughness={0.3} />
      </mesh>
      <mesh position={[0, 1.36, 0]} rotation-x={-Math.PI / 2}>
        <circleGeometry args={[0.66, 40]} />
        <meshStandardMaterial ref={liquid} color="#7a4a2a" emissive="#7a4a2a" emissiveIntensity={0.6} roughness={0.2} />
      </mesh>
      <instancedMesh ref={bubbles} args={[undefined, undefined, 24]} frustumCulled={false}>
        <sphereGeometry args={[1, 10, 10]} />
        <meshStandardMaterial color="#ffffff" transparent opacity={0.6} emissive={mixColor} emissiveIntensity={0.5} />
      </instancedMesh>
      {/* legs */}
      {[0, 1, 2].map((i) => (
        <mesh key={i} position={[Math.cos((i * Math.PI * 2) / 3) * 0.6, 0.12, Math.sin((i * Math.PI * 2) / 3) * 0.6]}>
          <cylinderGeometry args={[0.06, 0.04, 0.3, 8]} />
          <meshStandardMaterial color="#26222c" metalness={0.7} />
        </mesh>
      ))}
      {/* fire */}
      <group ref={flames} position={[0, 0.12, 0]}>
        {[0, 1, 2, 3, 4].map((i) => (
          <mesh key={i} position={[Math.cos(i * 1.3) * 0.25, 0.1, Math.sin(i * 1.3) * 0.25]}>
            <coneGeometry args={[0.12, 0.4, 8]} />
            <meshBasicMaterial color={i % 2 ? '#ffb03a' : '#ff5a1f'} toneMapped={false} transparent opacity={0.9} />
          </mesh>
        ))}
      </group>
      <pointLight ref={fire} position={[0, 0.4, 0.4]} color="#ff8a3a" distance={6} />
      {/* spoon */}
      <group ref={spoon} position={[0, 1.4, 0]}>
        <mesh position={[0.3, 0.45, 0]} rotation-z={-0.35}>
          <cylinderGeometry args={[0.035, 0.035, 1.3, 8]} />
          <meshStandardMaterial color={pal.wood} />
        </mesh>
      </group>
      <group ref={steam}>
        {Array.from({ length: 6 }, (_, i) => (
          <mesh key={i}>
            <sphereGeometry args={[0.5, 12, 12]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={0.2} depthWrite={false} />
          </mesh>
        ))}
      </group>
    </group>
  )
}

function Scroll({ pal, text }: { pal: PuzzlePalette; text: string }) {
  const g = useRef<THREE.Group>(null)
  useFrame((s) => {
    if (g.current) g.current.rotation.z = Math.sin(s.clock.elapsedTime * 0.8) * 0.03
  })
  return (
    <group ref={g} position={[-3.6, 2.0, 0.2]} rotation-y={0.35}>
      <mesh position={[0, 0, 0]}>
        <planeGeometry args={[1.7, 2.3]} />
        <meshStandardMaterial color="#f3e2bb" roughness={1} side={THREE.DoubleSide} />
      </mesh>
      {[1.17, -1.17].map((y) => (
        <mesh key={y} position={[0, y, 0.02]} rotation-z={Math.PI / 2}>
          <cylinderGeometry args={[0.08, 0.08, 1.9, 12]} />
          <meshStandardMaterial color={pal.wood} />
        </mesh>
      ))}
      <PuzzleLabel text={'📜 ' + text} size={0.11} maxWidth={1.45} color="#4a2e14" weight={700} position={[0, 0, 0.02]} />
    </group>
  )
}

export function MixGame(props: EngineProps<'mix'>) {
  const t = useT()
  const { activity, me, present, shared, patchShared, submit, busy, lastResult, theme, accent } = props
  const d = activity.data
  const pal = puzzlePalette(theme, accent)
  const { win, fail, solved } = useVerdict(lastResult, busy)
  const calm = useMemo(() => prefersReducedMotion(), [])

  const added = d.ingredients.filter((ig) => typeof shared[`in:${ig.name}`] === 'string' && shared[`in:${ig.name}`])
  const addedNames = added.map((a) => a.name)
  const n = d.ingredients.length
  const perRow = n > 5 ? Math.ceil(n / 2) : n
  const shelfPos = (i: number): [number, number, number] => {
    const row = Math.floor(i / perRow)
    const inRow = row === 0 ? Math.min(perRow, n) : n - perRow
    const col = i % perRow
    return [0.9 + (col - (inRow - 1) / 2) * 1.05, 2.55 - row * 1.25 + 0.06, -1.3]
  }

  const mixColor = useMemo(() => {
    if (!addedNames.length) return theme === 'light' ? '#8a5a36' : '#3a2a6a'
    const c = new THREE.Color(0, 0, 0)
    addedNames.forEach((nm) => c.add(new THREE.Color().setHSL((hashString(nm) % 360) / 360, 0.75, 0.55)))
    c.multiplyScalar(1 / addedNames.length)
    return '#' + c.getHexString()
  }, [addedNames.join('|'), theme]) // eslint-disable-line react-hooks/exhaustive-deps

  const [stir, setStir] = useState(0)
  const potRef = useRef<HTMLDivElement>(null)
  const toggle = (name: string, at?: Element | { x: number; y: number } | null) => {
    if (solved) return
    const on = addedNames.includes(name)
    sfx.play(on ? 'pop' : 'splat')
    if (on) good(at, { sound: null, count: 5, spread: 26, glyphs: ['💧', '•'], colors: ['#bfe9ff', '#ffffff'] })
    else {
      // a bubbly splash where it went in, and the "in the pot" tray hops
      good(at, { sound: 'magic', volume: 0.35, count: 10, glyphs: ['🫧', '✦', '•', '❄'], colors: [mixColor, '#ffffff', accent, '#ffd68a'] })
      bounce(potRef.current, 0.5)
    }
    setStir((s) => s + 1)
    patchShared({ [`in:${name}`]: on ? null : me })
  }
  const doSubmit = () => {
    if (busy || solved) return
    if (!addedNames.length) return oops(potRef.current)
    sfx.play('magic')
    submit({ answer: addedNames })
  }

  return (
    <PuzzleShell theme={theme}>
      <PuzzleStage theme={theme} accent={accent} win={win} fail={fail} camera={{ position: [0, 2.8, 7.6], fov: 46 }} target={[0, 1.6, 0]} confettiAt={[0, 2.2, 1.1]} className="absolute inset-0 [@media(orientation:landscape)_and_(max-height:500px)]:right-[42%]">
        {/* back wall + shelves */}
        <mesh position={[0, 2, -1.9]} receiveShadow>
          <planeGeometry args={[18, 8]} />
          <meshStandardMaterial color={theme === 'light' ? '#d9b48a' : '#221a3a'} roughness={1} />
        </mesh>
        {[0, 1].slice(0, n > 5 ? 2 : 1).map((r) => (
          <mesh key={r} position={[0.9, 2.55 - r * 1.25, -1.35]} castShadow receiveShadow>
            <boxGeometry args={[perRow * 1.05 + 0.5, 0.1, 0.8]} />
            <meshStandardMaterial color={pal.wood} roughness={0.7} />
          </mesh>
        ))}
        <mesh rotation-x={-Math.PI / 2} receiveShadow>
          <circleGeometry args={[14, 40]} />
          <meshStandardMaterial color={theme === 'light' ? '#a8764c' : '#1a1430'} roughness={0.9} />
        </mesh>
        <Cauldron pal={pal} mixColor={mixColor} stir={stir} win={win} calm={calm} />
        <Scroll pal={pal} text={d.clue} />
        {d.ingredients.map((ig, i) => {
          const by = shared[`in:${ig.name}`]
          const pi = addedNames.indexOf(ig.name)
          return (
            <Ingredient
              key={ig.name}
              name={ig.name}
              asset={ig.asset}
              shelfPos={shelfPos(i)}
              potIndex={pi}
              potCount={addedNames.length}
              addedBy={typeof by === 'string' && by ? by : undefined}
              pal={pal}
              onToggle={(at) => toggle(ig.name, at)}
            />
          )
        })}
      </PuzzleStage>

      <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap justify-between gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:top-2 [@media(orientation:landscape)_and_(max-height:500px)]:right-2 [@media(orientation:landscape)_and_(max-height:500px)]:left-[59%] [@media(orientation:landscape)_and_(max-height:500px)]:max-h-[48%]">
        <GlassPanel theme={theme} material="tag" className="pointer-events-auto max-w-md px-4 py-3 [@media(orientation:landscape)_and_(max-height:500px)]:scroll-thin [@media(orientation:landscape)_and_(max-height:500px)]:max-h-full [@media(orientation:landscape)_and_(max-height:500px)]:w-full [@media(orientation:landscape)_and_(max-height:500px)]:max-w-none [@media(orientation:landscape)_and_(max-height:500px)]:overflow-y-auto [@media(orientation:landscape)_and_(max-height:500px)]:px-3 [@media(orientation:landscape)_and_(max-height:500px)]:py-1.5">
          <p className="font-display text-xl leading-snug [@media(orientation:landscape)_and_(max-height:500px)]:text-base [@media(orientation:landscape)_and_(max-height:500px)]:leading-tight">{d.prompt}</p>
          <p className="fb-ink mt-1.5 px-2 py-1 text-sm italic [@media(orientation:landscape)_and_(max-height:500px)]:mt-1 [@media(orientation:landscape)_and_(max-height:500px)]:py-0.5 [@media(orientation:landscape)_and_(max-height:500px)]:text-xs">📜 {d.clue}</p>
          <p className="mt-1 text-xs opacity-75 [@media(orientation:landscape)_and_(max-height:500px)]:text-[11px]">{t('game.mix.tapHint')}</p>
        </GlassPanel>
        <GlassPanel theme={theme} className="pointer-events-auto h-fit px-3 py-2 [@media(orientation:landscape)_and_(max-height:500px)]:hidden">
          <PresenceRow present={present} me={me} label={t('game.mix.brewing')} />
        </GlassPanel>
      </div>

      <div className="absolute inset-x-3 bottom-3 flex flex-col items-center gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:right-2 [@media(orientation:landscape)_and_(max-height:500px)]:bottom-2 [@media(orientation:landscape)_and_(max-height:500px)]:left-[59%] [@media(orientation:landscape)_and_(max-height:500px)]:max-h-[50%] [@media(orientation:landscape)_and_(max-height:500px)]:gap-1">
        <ResultBanner result={lastResult} theme={theme} accent={accent} busy={busy} className="max-w-xl" />
        <GlassPanel theme={theme} className="flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-3 [@media(orientation:landscape)_and_(max-height:500px)]:min-h-0 [@media(orientation:landscape)_and_(max-height:500px)]:overflow-y-auto [@media(orientation:landscape)_and_(max-height:500px)]:gap-1.5 [@media(orientation:landscape)_and_(max-height:500px)]:px-2.5 [@media(orientation:landscape)_and_(max-height:500px)]:py-1.5">
          <div ref={potRef} className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 [@media(orientation:landscape)_and_(max-height:500px)]:scroll-thin [@media(orientation:landscape)_and_(max-height:500px)]:max-h-20 [@media(orientation:landscape)_and_(max-height:500px)]:overflow-y-auto [@media(orientation:landscape)_and_(max-height:500px)]:gap-1">
            <span className="mr-1 font-display text-[15px] opacity-85 [@media(orientation:landscape)_and_(max-height:500px)]:text-[13px]">{t('game.mix.inPot')} <span className="font-sans text-xs font-bold tabular-nums opacity-70">· {added.length}</span></span>
            {added.length === 0 && <span className="fb-well px-3 py-0.5 text-sm italic opacity-70">{t('game.mix.nothing')}</span>}
            {added.map((a) => (
              <button
                key={a.name}
                onClick={(e) => toggle(a.name, e.currentTarget)}
                className="fb-pill flex min-h-8 animate-pop touch-manipulation items-center gap-1 py-0.5 pr-2 pl-0.5 text-sm font-bold hover:text-rose-200 [@media(orientation:landscape)_and_(max-height:500px)]:text-xs [@media(pointer:coarse)]:min-h-11"
                title={t('game.mix.remove')}
              >
                <PlayerDot name={String(shared[`in:${a.name}`])} size="sm" /> {a.name} ✕
              </button>
            ))}
          </div>
          {/* short landscape screens: the 3D shelf gets small, so offer a tappable shelf too */}
          {!solved && added.length < n && (
            <div className="scroll-thin hidden max-h-[5.5rem] w-full flex-wrap items-center gap-1 overflow-y-auto [@media(orientation:landscape)_and_(max-height:500px)]:flex">
              <span className="mr-0.5 font-display text-[13px] opacity-85">{t('game.mix.shelf')}</span>
              {d.ingredients
                .filter((ig) => !addedNames.includes(ig.name))
                .map((ig) => (
                  <button key={ig.name} type="button" onClick={(e) => toggle(ig.name, e.currentTarget)} className="fb-pill min-h-11 touch-manipulation px-2.5 text-xs font-bold">
                    + {ig.name}
                  </button>
                ))}
            </div>
          )}
          <BigButton accent={accent} busy={busy} disabled={solved} className={added.length ? '' : 'opacity-75'} onClick={doSubmit}>
            {solved ? t('game.mix.done') : t('game.mix.submit')}
          </BigButton>
        </GlassPanel>
      </div>
    </PuzzleShell>
  )
}
