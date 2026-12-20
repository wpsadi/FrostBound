'use client'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { EngineProps } from '@/components/games/types'
import { sfx } from '@/lib/audio/sfx'
import { PuzzleLabel } from '../ui/PuzzleLabel'
import { PuzzleStage, puzzlePalette, type PuzzlePalette } from '../ui/PuzzleStage'
import { BigButton, GlassPanel, Kbd, PlayerDot, PresenceRow, PuzzleShell, ResultBanner } from '../ui/PuzzleKit'
import { hashString, initials, playerColor, useVerdict } from '../ui/puzzleUtils'
import { good, oops } from '../ui/juice'
import { prefersReducedMotion } from '@/components/ui/a11y'
import { rich, useT } from '@/lib/i18n/client'

type Accuse = { i: number; by: string; t: number }
const COATS = ['#c0392b', '#2e86de', '#27ae60', '#8e44ad', '#e67e22', '#16a085', '#d35400']
const HATS = ['beanie', 'top', 'antlers', 'bobble', 'none'] as const

function Suspect({
  idx,
  x,
  name,
  statement,
  accused,
  voters,
  pal,
  revealLie,
  calm,
  onAccuse,
}: {
  idx: number
  x: number
  name: string
  statement: string
  accused: boolean
  voters: string[]
  pal: PuzzlePalette
  revealLie: boolean
  calm: boolean
  onAccuse: () => void
}) {
  const h = hashString(name)
  const coat = COATS[h % COATS.length]
  const hat = HATS[(h >> 3) % HATS.length]
  const body = useRef<THREE.Group>(null)
  const head = useRef<THREE.Group>(null)
  const [hover, setHover] = useState(false)
  const spin = useRef(0)
  useEffect(() => {
    if (revealLie && !calm) spin.current = 1
  }, [revealLie, calm])
  // accused → a quick startled hop (the 3D "nudge" for a pick)
  const hop = useRef(0)
  useEffect(() => {
    if (accused && !calm) hop.current = 1
  }, [accused, calm])
  useEffect(() => () => void (document.body.style.cursor = ''), [])
  useFrame((s, dt) => {
    const t = (calm ? 0 : s.clock.elapsedTime) + idx * 1.3
    hop.current = Math.max(0, hop.current - dt * 3)
    spin.current = Math.max(0, spin.current - dt * 0.8)
    if (body.current) {
      body.current.position.y = Math.abs(Math.sin(t * 2.2)) * 0.04 + (hover ? 0.08 : 0) + Math.sin(hop.current * Math.PI) * 0.3
      body.current.rotation.z = accused && !calm ? Math.sin(t * 28) * 0.025 : Math.sin(t) * 0.03
      body.current.rotation.y = (1 - spin.current) * 0 + spin.current * Math.PI * 4
    }
    if (head.current) {
      head.current.rotation.y = accused ? Math.sin(t * 3) * 0.5 : Math.sin(t * 0.6) * 0.25
      head.current.rotation.x = accused ? 0.15 : 0
    }
  })
  return (
    <group position={[x, 0.35, 0]}>
      <group
        ref={body}
        onPointerOver={(e) => {
          e.stopPropagation()
          if (e.nativeEvent.pointerType !== 'mouse') return // no sticky hover on touch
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
          onAccuse()
        }}
      >
        {/* finger-sized invisible hit box over the whole snow-critter */}
        <mesh position={[0, 0.85, 0]}>
          <boxGeometry args={[0.95, 1.9, 0.7]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
        <mesh position={[0, 0.6, 0]} castShadow>
          <capsuleGeometry args={[0.32, 0.6, 8, 16]} />
          <meshStandardMaterial color={coat} roughness={0.7} emissive={coat} emissiveIntensity={hover ? 0.35 : 0.05} />
        </mesh>
        {/* buttons */}
        {[0.75, 0.55, 0.35].map((y) => (
          <mesh key={y} position={[0, y, 0.31]}>
            <sphereGeometry args={[0.035, 8, 8]} />
            <meshStandardMaterial color="#f4e3b5" metalness={0.6} />
          </mesh>
        ))}
        <group ref={head} position={[0, 1.38, 0]}>
          <mesh castShadow>
            <sphereGeometry args={[0.3, 24, 24]} />
            <meshStandardMaterial color="#f2c9a5" roughness={0.8} />
          </mesh>
          {[-0.1, 0.1].map((ex) => (
            <mesh key={ex} position={[ex, 0.05, 0.27]}>
              <sphereGeometry args={[0.04, 10, 10]} />
              <meshStandardMaterial color="#1a1a1a" />
            </mesh>
          ))}
          <mesh position={[0, -0.03, 0.3]}>
            <sphereGeometry args={[0.05, 10, 10]} />
            <meshStandardMaterial color="#e78b7b" />
          </mesh>
          {/* sweat drop when accused */}
          {accused && (
            <mesh position={[0.26, 0.18, 0.15]}>
              <sphereGeometry args={[0.04, 8, 8]} />
              <meshStandardMaterial color="#8fd3ff" transparent opacity={0.85} />
            </mesh>
          )}
          {hat === 'beanie' && (
            <mesh position={[0, 0.18, 0]}>
              <sphereGeometry args={[0.31, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
              <meshStandardMaterial color={COATS[(h >> 5) % COATS.length]} />
            </mesh>
          )}
          {hat === 'bobble' && (
            <group position={[0, 0.18, 0]}>
              <mesh>
                <sphereGeometry args={[0.31, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
                <meshStandardMaterial color="#ffffff" />
              </mesh>
              <mesh position={[0, 0.33, 0]}>
                <sphereGeometry args={[0.09, 12, 12]} />
                <meshStandardMaterial color={pal.accent} />
              </mesh>
            </group>
          )}
          {hat === 'top' && (
            <group position={[0, 0.3, 0]}>
              <mesh>
                <cylinderGeometry args={[0.34, 0.34, 0.03, 20]} />
                <meshStandardMaterial color="#222" />
              </mesh>
              <mesh position={[0, 0.17, 0]}>
                <cylinderGeometry args={[0.2, 0.2, 0.32, 20]} />
                <meshStandardMaterial color="#222" />
              </mesh>
            </group>
          )}
          {hat === 'antlers' &&
            [-1, 1].map((sd) => (
              <mesh key={sd} position={[sd * 0.18, 0.35, 0]} rotation-z={-sd * 0.5}>
                <coneGeometry args={[0.04, 0.35, 6]} />
                <meshStandardMaterial color="#7a5230" />
              </mesh>
            ))}
        </group>
        {/* speech bubble statement */}
        <PuzzleLabel
          text={statement}
          size={0.13}
          maxWidth={1.7}
          color={pal.ink}
          bg={revealLie ? '#ffd5d5' : pal.paper + 'f0'}
          border={accused ? pal.accent : hover ? '#ffffff' : undefined}
          tail
          padding={0.4}
          position={[0, 1.85, 0.1]}
        />
      </group>
      {/* name plate */}
      <PuzzleLabel text={name} size={0.15} weight={900} color="#fff8e6" bg="#5b3b22" padding={0.3} position={[0, -0.05, 0.75]} />
      {voters.map((v, k) => (
        <PuzzleLabel key={v} text={initials(v)} size={0.11} color="#111" bg={playerColor(v)} padding={0.25} position={[(k - (voters.length - 1) / 2) * 0.26, -0.3, 0.8]} />
      ))}
    </group>
  )
}

/** Glowing magnifying-glass token that flies to the accused suspect. */
function Token({ x, visible, color }: { x: number; visible: boolean; color: string }) {
  const g = useRef<THREE.Group>(null)
  const spot = useRef<THREE.SpotLight>(null)
  const tgt = useMemo(() => new THREE.Object3D(), [])
  useFrame((s, dt) => {
    const o = g.current
    if (!o) return
    const k = 1 - Math.exp(-dt * 5)
    o.position.x += (x - o.position.x) * k
    o.position.y = 3.6 + Math.sin(s.clock.elapsedTime * 2) * 0.1
    o.rotation.z = Math.sin(s.clock.elapsedTime * 1.5) * 0.3
    o.scale.setScalar(THREE.MathUtils.lerp(o.scale.x, visible ? 1 : 0.001, k))
    tgt.position.set(o.position.x, 0, 0)
    tgt.updateMatrixWorld()
    if (spot.current) {
      spot.current.target = tgt
      spot.current.position.set(o.position.x, 6, 2.5)
      spot.current.intensity = THREE.MathUtils.lerp(spot.current.intensity, visible ? 60 : 0, k)
    }
  })
  return (
    <>
      <group ref={g} position={[x, 3.6, 0.3]}>
        <mesh>
          <torusGeometry args={[0.22, 0.05, 12, 32]} />
          <meshStandardMaterial color="#d8b46a" metalness={0.9} roughness={0.2} />
        </mesh>
        <mesh>
          <circleGeometry args={[0.2, 32]} />
          <meshBasicMaterial color={color} transparent opacity={0.45} toneMapped={false} />
        </mesh>
        <mesh position={[0.18, -0.3, 0]} rotation-z={0.6}>
          <cylinderGeometry args={[0.04, 0.05, 0.35, 8]} />
          <meshStandardMaterial color="#5b3b22" />
        </mesh>
      </group>
      <spotLight ref={spot} angle={0.35} penumbra={0.6} color={color} intensity={0} distance={14} castShadow />
    </>
  )
}

function Theatre({ pal, width }: { pal: PuzzlePalette; width: number }) {
  return (
    <group>
      <mesh position={[0, 0.15, 0]} receiveShadow castShadow>
        <boxGeometry args={[width + 1.5, 0.3, 2.2]} />
        <meshStandardMaterial color={pal.wood} roughness={0.7} />
      </mesh>
      {/* footlights */}
      {Array.from({ length: 9 }, (_, i) => (
        <mesh key={i} position={[(i - 4) * ((width + 1) / 8), 0.32, 1.05]}>
          <sphereGeometry args={[0.06, 10, 10]} />
          <meshBasicMaterial color="#ffd27a" toneMapped={false} />
        </mesh>
      ))}
      {/* backdrop & curtains */}
      <mesh position={[0, 2.4, -1.2]} receiveShadow>
        <planeGeometry args={[width + 3, 5]} />
        <meshStandardMaterial color={pal.ink === '#3b2415' ? '#2a3d5c' : '#151a36'} />
      </mesh>
      {[-1, 1].map((sd) => (
        <group key={sd} position={[sd * (width / 2 + 1.1), 2.4, -0.6]}>
          {Array.from({ length: 4 }, (_, i) => (
            <mesh key={i} position={[sd * i * 0.18, 0, i * 0.02]} castShadow>
              <cylinderGeometry args={[0.16, 0.2, 4.9, 10]} />
              <meshStandardMaterial color="#8e1b2a" roughness={0.6} />
            </mesh>
          ))}
        </group>
      ))}
      <mesh position={[0, 4.75, -0.6]}>
        <boxGeometry args={[width + 3, 0.5, 0.3]} />
        <meshStandardMaterial color="#8e1b2a" />
      </mesh>
      {/* painted moon & stars on backdrop */}
      <mesh position={[width / 2 - 0.5, 3.9, -1.15]}>
        <circleGeometry args={[0.35, 32]} />
        <meshBasicMaterial color="#fff4c9" toneMapped={false} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, 0]} receiveShadow>
        <circleGeometry args={[16, 40]} />
        <meshStandardMaterial color={pal.ground} />
      </mesh>
    </group>
  )
}

export function FibGame(props: EngineProps<'fib'>) {
  const t = useT()
  const { activity, me, present, shared, patchShared, submit, busy, lastResult, theme, accent } = props
  const d = activity.data
  const pal = puzzlePalette(theme, accent)
  const { win, fail, solved } = useVerdict(lastResult, busy)
  const calm = useMemo(() => prefersReducedMotion(), [])
  const n = d.suspects.length
  const spacing = Math.min(2.2, 9 / n)
  const xs = d.suspects.map((_, i) => (i - (n - 1) / 2) * spacing)
  const accuse = (shared.accuse ?? null) as Accuse | null
  const accused = accuse && accuse.i >= 0 && accuse.i < n ? accuse.i : -1

  const voters = useMemo(() => {
    const out: string[][] = d.suspects.map(() => [])
    for (const [k, v] of Object.entries(shared)) if (k.startsWith('vote:') && typeof v === 'number' && out[v]) out[v].push(k.slice(5))
    return out
  }, [shared, d.suspects])

  const statusRef = useRef<HTMLDivElement>(null)
  // anyone moves the magnifier → the accusation line pops with a puff of glitter in the accuser's colour
  const lastAccuse = useRef(accuse?.t ?? 0)
  useEffect(() => {
    if (!accuse || accuse.t === lastAccuse.current) return
    lastAccuse.current = accuse.t
    good(statusRef.current, { sound: null, count: 7, spread: 34, glyphs: ['🔍', '✦', '✧'], colors: [playerColor(accuse.by), '#ffd68a', '#ffffff'], bounce: 0.5 })
  }, [accuse])
  const place = (i: number) => {
    if (solved || busy) return
    sfx.play(accused === i ? 'pop' : 'whoosh')
    patchShared({ accuse: { i, by: me, t: Date.now() }, [`vote:${me}`]: i })
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      const k = Number(e.key)
      if (k >= 1 && k <= n) place(k - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const doSubmit = () => {
    if (busy || solved) return
    if (accused < 0) return oops(statusRef.current)
    sfx.play('drum')
    submit({ answer: accused })
  }

  return (
    <PuzzleShell theme={theme}>
      <PuzzleStage theme={theme} accent={accent} win={win} fail={fail} camera={{ position: [0, 2.6, 7.6], fov: 46 }} target={[0, 1.7, 0]} confettiAt={[accused >= 0 ? xs[accused] : 0, 2.5, 0.5]}>
        <Theatre pal={pal} width={n * spacing} />
        {d.suspects.map((s, i) => (
          <Suspect
            key={i}
            idx={i}
            x={xs[i]}
            name={s.name}
            statement={s.statement}
            accused={accused === i}
            voters={voters[i]}
            pal={pal}
            revealLie={solved && accused === i}
            calm={calm}
            onAccuse={() => place(i)}
          />
        ))}
        <Token x={accused >= 0 ? xs[accused] : 0} visible={accused >= 0} color={accent} />
      </PuzzleStage>

      <div className="absolute top-3 right-3 left-3 flex justify-between gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:top-2 [@media(orientation:landscape)_and_(max-height:500px)]:right-2 [@media(orientation:landscape)_and_(max-height:500px)]:left-2">
        <GlassPanel theme={theme} material="tag" className="max-w-sm px-4 py-2.5 text-sm [@media(orientation:landscape)_and_(max-height:500px)]:px-3 [@media(orientation:landscape)_and_(max-height:500px)]:py-1">
          <p className="font-display text-lg leading-tight [@media(orientation:landscape)_and_(max-height:500px)]:text-sm">
            {t('game.fib.one')}
            <span className="hidden font-sans text-[11px] font-bold opacity-75 [@media(orientation:landscape)_and_(max-height:500px)]:inline">{t('game.fib.tapRead')}</span>
          </p>
          {/* sideways phones: 3D name plates are tiny — big suspect tabs (same action as tapping them in 3D) */}
          <div className="mt-1 hidden flex-wrap gap-1 [@media(orientation:landscape)_and_(max-height:500px)]:flex">
            {d.suspects.map((sp, i) => (
              <button
                key={i}
                type="button"
                disabled={solved}
                onClick={() => place(i)}
                data-on={accused === i}
                className="fb-pill flex min-h-11 min-w-11 touch-manipulation items-center gap-1 px-2.5 text-xs font-bold"
                style={{ ['--glow' as string]: accent }}
              >
                <span className="opacity-60">{i + 1}</span> {sp.name}
                {voters[i].length > 0 && <span className="tabular-nums opacity-70">·{voters[i].length}</span>}
              </button>
            ))}
          </div>
          <p className="opacity-80 [@media(orientation:landscape)_and_(max-height:500px)]:hidden">
            {rich(t('game.fib.clickHint', { kbd: '{kbd}' }), { kbd: <><Kbd>1</Kbd>–<Kbd>{n}</Kbd></> })}
          </p>
        </GlassPanel>
        <GlassPanel theme={theme} className="h-fit px-3 py-2 [@media(orientation:landscape)_and_(max-height:500px)]:px-2 [@media(orientation:landscape)_and_(max-height:500px)]:py-1">
          <PresenceRow present={present} me={me} />
        </GlassPanel>
      </div>

      <div className="absolute inset-x-3 bottom-3 flex flex-col items-center gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:bottom-2 [@media(orientation:landscape)_and_(max-height:500px)]:left-auto [@media(orientation:landscape)_and_(max-height:500px)]:right-2 [@media(orientation:landscape)_and_(max-height:500px)]:w-[min(58%,30rem)] [@media(orientation:landscape)_and_(max-height:500px)]:items-end [@media(orientation:landscape)_and_(max-height:500px)]:gap-1">
        <ResultBanner result={lastResult} theme={theme} accent={accent} busy={busy} className="max-w-xl" />
        <GlassPanel theme={theme} className="flex w-full max-w-2xl flex-wrap items-center justify-between gap-3 px-4 py-3 [@media(orientation:landscape)_and_(max-height:500px)]:flex-nowrap [@media(orientation:landscape)_and_(max-height:500px)]:gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:px-2.5 [@media(orientation:landscape)_and_(max-height:500px)]:py-1.5">
          <div ref={statusRef} className="flex items-center gap-2 text-sm font-semibold [@media(orientation:landscape)_and_(max-height:500px)]:min-w-0 [@media(orientation:landscape)_and_(max-height:500px)]:text-xs">
            {accused >= 0 && accuse ? (
              <>
                <PlayerDot name={accuse.by} me={me} size="sm" />
                <span className="min-w-0">
                  {rich(t('game.fib.suspects', { who: '{who}', name: '{name}' }), { who: accuse.by === me ? t('game.you.cap') : accuse.by, name: <b className="gilded font-display text-base font-normal">{d.suspects[accused].name}</b> })}
                  {/* readable copy of the speech bubble for small screens */}
                  <span className="hidden text-[11px] leading-snug font-normal italic opacity-85 [@media(orientation:landscape)_and_(max-height:500px)]:line-clamp-3 [@media(orientation:landscape)_and_(max-height:500px)]:block">
                    “{d.suspects[accused].statement}”
                  </span>
                </span>
              </>
            ) : (
              <span className="font-display text-base font-normal opacity-75 [@media(orientation:landscape)_and_(max-height:500px)]:text-sm">{t('game.fib.nobodyTap')}</span>
            )}
          </div>
          <BigButton accent={accent} busy={busy} disabled={solved} className={accused < 0 ? 'shrink-0 opacity-75' : 'shrink-0'} onClick={doSubmit}>
            {solved ? t('game.fib.found') : t('game.fib.accuse')}
          </BigButton>
        </GlassPanel>
      </div>
    </PuzzleShell>
  )
}
