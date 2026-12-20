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
import { BigButton, GlassPanel, PresenceRow, PuzzleShell, ResultBanner } from '../ui/PuzzleKit'
import { initials, playerColor, seeded, useTypingDock, useVerdict } from '../ui/puzzleUtils'
import { bounce, good, oops } from '../ui/juice'
import { useT } from '@/lib/i18n/client'

type Spot = { x: number; z: number; rot: number; s: number; asset: AssetKey; tilt: number }

function Scattered({
  i,
  spot,
  marker,
  pal,
  coarse,
  onToggle,
}: {
  i: number
  spot: Spot
  marker?: string
  pal: PuzzlePalette
  coarse: boolean
  onToggle: () => void
}) {
  const g = useRef<THREE.Group>(null)
  const [hover, setHover] = useState(false)
  const pop = useRef(0)
  useEffect(() => () => void (document.body.style.cursor = ''), [])
  useFrame((s, dt) => {
    const o = g.current
    if (!o) return
    pop.current = Math.max(0, pop.current - dt * 3)
    const k = spot.s * (1 + (hover ? 0.15 : 0) + Math.sin(pop.current * Math.PI) * 0.35)
    o.scale.setScalar(THREE.MathUtils.lerp(o.scale.x, k, 1 - Math.exp(-dt * 12)))
    o.rotation.y = spot.rot + Math.sin(s.clock.elapsedTime * 0.6 + i) * 0.1
  })
  return (
    <group position={[spot.x, 0, spot.z]}>
      <group
        ref={g}
        rotation={[spot.tilt, spot.rot, 0]}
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
          // dragging to orbit often starts on an item — only a real tap ticks it
          if (e.delta > (coarse ? 14 : 6)) return
          pop.current = 1
          onToggle()
        }}
      >
        <ItemModel kind={spot.asset} glow={hover} />
        {/* fingers are bigger than baubles: an invisible, generous hit sphere on touch screens */}
        {coarse && (
          <mesh position={[0, 0.45, 0]}>
            <sphereGeometry args={[0.85, 10, 8]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
          </mesh>
        )}
      </group>
      {marker && (
        <>
          <mesh rotation-x={-Math.PI / 2} position={[0, 0.03, 0]}>
            <ringGeometry args={[0.42, 0.52, 32]} />
            <meshBasicMaterial color={playerColor(marker)} toneMapped={false} />
          </mesh>
          <PuzzleLabel text={`✓ ${initials(marker)}`} size={0.14} color="#111" bg={playerColor(marker)} padding={0.25} position={[0, 1.35 * spot.s + 0.2, 0]} />
        </>
      )}
      {hover && !marker && (
        <mesh rotation-x={-Math.PI / 2} position={[0, 0.03, 0]}>
          <ringGeometry args={[0.42, 0.5, 32]} />
          <meshBasicMaterial color={pal.accent} transparent opacity={0.6} toneMapped={false} />
        </mesh>
      )}
    </group>
  )
}

function Scenery({ pal, seed, dark }: { pal: PuzzlePalette; seed: string; dark: boolean }) {
  const props = useMemo(() => {
    const r = seeded(seed + ':scenery')
    const trees = Array.from({ length: 9 }, () => {
      const a = r() * Math.PI * 2
      const d = 2.2 + r() * 4.4
      return { x: Math.cos(a) * d, z: Math.sin(a) * d, h: 1.4 + r() * 1.6 }
    })
    const mounds = Array.from({ length: 7 }, () => {
      const a = r() * Math.PI * 2
      const d = 1 + r() * 5
      return { x: Math.cos(a) * d, z: Math.sin(a) * d, s: 0.5 + r() * 0.6 }
    })
    return { trees, mounds }
  }, [seed])
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[9, 64]} />
        <meshStandardMaterial color={pal.ground} roughness={1} />
      </mesh>
      {props.trees.map((t, i) => (
        <group key={i} position={[t.x, 0, t.z]}>
          <mesh position={[0, 0.2, 0]} castShadow>
            <cylinderGeometry args={[0.08, 0.1, 0.4, 6]} />
            <meshStandardMaterial color="#5a3a22" />
          </mesh>
          <mesh position={[0, 0.4 + t.h / 2, 0]} castShadow>
            <coneGeometry args={[t.h * 0.38, t.h, 8]} />
            <meshStandardMaterial color={dark ? '#1c4044' : '#2f6b4a'} roughness={0.9} />
          </mesh>
          <mesh position={[0, 0.4 + t.h * 0.85, 0]}>
            <coneGeometry args={[t.h * 0.16, t.h * 0.3, 8]} />
            <meshStandardMaterial color="#ffffff" />
          </mesh>
        </group>
      ))}
      {props.mounds.map((m, i) => (
        <mesh key={i} position={[m.x, 0, m.z]} scale={[m.s * 1.4, m.s * 0.6, m.s]} castShadow receiveShadow>
          <sphereGeometry args={[0.8, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <meshStandardMaterial color="#ffffff" roughness={1} />
        </mesh>
      ))}
    </group>
  )
}

export function CountGame(props: EngineProps<'count'>) {
  const t = useT()
  const { activity, me, present, shared, patchShared, submit, busy, lastResult, theme, accent, playerCount } = props
  const d = activity.data
  const pal = puzzlePalette(theme, accent)
  const { win, fail, solved } = useVerdict(lastResult, busy)
  const coarse = useMemo(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches, [])
  const { docked, bind } = useTypingDock()

  const spots = useMemo(() => {
    const r = seeded(activity.id + ':count')
    const decoys = Math.round(d.answer * 0.8) + 3 + Math.min(4, Math.max(0, playerCount - 2))
    const kinds: AssetKey[] = [...Array<AssetKey>(d.answer).fill(d.asset), ...Array<AssetKey>(decoys).fill(d.decoy)]
    const out: Spot[] = []
    for (const asset of kinds) {
      let x = 0
      let z = 0
      for (let tries = 0; tries < 40; tries++) {
        const a = r() * Math.PI * 2
        const dist = 0.6 + Math.sqrt(r()) * 6.2
        x = Math.cos(a) * dist
        z = Math.sin(a) * dist
        if (out.every((o) => (o.x - x) ** 2 + (o.z - z) ** 2 > 0.75 ** 2)) break
      }
      out.push({ x, z, rot: r() * Math.PI * 2, s: 0.55 + r() * 0.25, asset, tilt: (r() - 0.5) * 0.3 })
    }
    // shuffle so marks don't reveal type by index
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1))
      ;[out[i], out[j]] = [out[j], out[i]]
    }
    return out
  }, [activity.id, d.answer, d.asset, d.decoy, playerCount])

  const marks = useMemo(() => {
    const m = new Map<number, string>()
    for (const [k, v] of Object.entries(shared)) if (k.startsWith('mark:') && typeof v === 'string' && v) m.set(Number(k.slice(5)), v)
    return m
  }, [shared])
  const byPlayer = useMemo(() => {
    const c = new Map<string, number>()
    marks.forEach((u) => c.set(u, (c.get(u) ?? 0) + 1))
    return c
  }, [marks])

  // local-first number box: typing/clicking never waits on the network; teammates see it ~120ms later
  const remoteGuess = typeof shared.guess === 'number' ? (shared.guess as number) : 0
  const [guess, setLocalGuess] = useState(remoteGuess)
  const lastEdit = useRef(0)
  const guessTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (Date.now() - lastEdit.current > 800) setLocalGuess(remoteGuess)
  }, [remoteGuess])
  useEffect(() => () => { if (guessTimer.current) clearTimeout(guessTimer.current) }, [])
  const setGuess = (v: number) => {
    const n = Math.max(0, Math.min(99, Math.round(v)))
    sfx.play('tick', { pitch: 1 + n / 60 })
    lastEdit.current = Date.now()
    setLocalGuess(n)
    if (guessTimer.current) clearTimeout(guessTimer.current)
    guessTimer.current = setTimeout(() => patchShared({ guess: n, guessBy: me }), 120)
  }
  const tallyRef = useRef<HTMLSpanElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  // every tick (anyone's) makes the tally hop with a sparkle in the ticker's colour
  const prevMarks = useRef(marks)
  useEffect(() => {
    const prev = prevMarks.current
    prevMarks.current = marks
    if (marks.size > prev.size) {
      let by = ''
      marks.forEach((u, i) => {
        if (!prev.has(i)) by = u
      })
      good(tallyRef.current, { sound: null, count: 6, spread: 28, glyphs: ['✓', '✦', '❄'], colors: [playerColor(by || me), '#ffffff', '#ffd68a'] })
    } else if (marks.size < prev.size) bounce(tallyRef.current, 0.4)
  }, [marks, me])
  const toggle = (i: number) => {
    if (solved) return
    const cur = marks.get(i)
    sfx.play(cur ? 'pop' : 'coin', { pitch: 0.9 + (marks.size % 8) * 0.05 })
    patchShared({ [`mark:${i}`]: cur ? null : me })
  }
  const clearMine = () => {
    const patch: Record<string, unknown> = {}
    marks.forEach((u, i) => {
      if (u === me) patch[`mark:${i}`] = null
    })
    sfx.play('whoosh')
    patchShared(patch)
  }
  const doSubmit = () => {
    if (busy || solved) return
    if (guess <= 0) return oops(formRef.current)
    ;(document.activeElement as HTMLElement | null)?.blur?.() // drop the phone keyboard so the verdict is visible
    sfx.play('whoosh')
    submit({ answer: guess })
  }

  return (
    <PuzzleShell theme={theme}>
      <PuzzleStage
        theme={theme}
        accent={accent}
        win={win}
        fail={fail}
        camera={{ position: [0, 6.5, 9], fov: 45 }}
        target={[0, 0, 0]}
        orbit={{ minDistance: 4, maxDistance: 15, maxPolarAngle: Math.PI / 2.3 }}
        confettiAt={[0, 1, 0]}
        fog={[12, 30]}
      >
        <Scenery pal={pal} seed={activity.id} dark={theme === 'dark'} />
        {spots.map((s, i) => (
          <Scattered key={i} i={i} spot={s} marker={marks.get(i)} pal={pal} coarse={coarse} onToggle={() => toggle(i)} />
        ))}
      </PuzzleStage>

      <div className={`pointer-events-none absolute inset-x-3 top-3 flex flex-wrap justify-between gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:inset-x-2 [@media(orientation:landscape)_and_(max-height:500px)]:top-2 [@media(orientation:landscape)_and_(max-height:500px)]:flex-nowrap ${docked ? 'invisible' : ''}`}>
        <GlassPanel theme={theme} material="tag" className="pointer-events-auto max-w-md px-4 py-3 [@media(orientation:landscape)_and_(max-height:500px)]:min-w-0 [@media(orientation:landscape)_and_(max-height:500px)]:px-3 [@media(orientation:landscape)_and_(max-height:500px)]:py-1.5">
          <p className="font-display text-xl leading-snug [@media(orientation:landscape)_and_(max-height:500px)]:text-base [@media(orientation:landscape)_and_(max-height:500px)]:leading-tight">{d.question}</p>
          <p className="mt-1 text-xs opacity-75 [@media(orientation:landscape)_and_(max-height:500px)]:hidden">
            {t('game.count.tapHint')}
          </p>
          <p className="mt-0.5 hidden text-[11px] leading-tight font-bold opacity-75 [@media(orientation:landscape)_and_(max-height:500px)]:block">
            {t('game.count.touchHint')}
          </p>
        </GlassPanel>
        <GlassPanel theme={theme} className="pointer-events-auto h-fit px-3 py-2 [@media(orientation:landscape)_and_(max-height:500px)]:shrink-0 [@media(orientation:landscape)_and_(max-height:500px)]:px-2 [@media(orientation:landscape)_and_(max-height:500px)]:py-1">
          <PresenceRow present={present} me={me} />
          {byPlayer.size > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1 text-xs font-bold [@media(orientation:landscape)_and_(max-height:500px)]:mt-1 [@media(orientation:landscape)_and_(max-height:500px)]:max-w-48">
              {[...byPlayer.entries()].map(([u, c]) => (
                <span key={u} className="fb-pill px-2 py-0.5 text-black/80" style={{ background: playerColor(u) }}>
                  {initials(u)} ✓{c}
                </span>
              ))}
            </div>
          )}
        </GlassPanel>
      </div>

      {/* while typing on a phone the answer bar docks at the top, above the on-screen keyboard */}
      <div className={`absolute inset-x-3 flex flex-col items-center gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:inset-x-2 [@media(orientation:landscape)_and_(max-height:500px)]:gap-1 ${docked ? 'top-2 z-20' : 'bottom-3 [@media(orientation:landscape)_and_(max-height:500px)]:bottom-2'}`}>
        {!docked && <ResultBanner result={lastResult} theme={theme} accent={accent} busy={busy} className="max-w-xl" />}
        <GlassPanel theme={theme} className="flex w-full max-w-2xl flex-wrap items-center justify-between gap-3 px-4 py-3 [@media(orientation:landscape)_and_(max-height:500px)]:flex-nowrap [@media(orientation:landscape)_and_(max-height:500px)]:gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:px-2.5 [@media(orientation:landscape)_and_(max-height:500px)]:py-1.5">
          <div className="flex items-center gap-2 text-sm font-semibold [@media(orientation:landscape)_and_(max-height:500px)]:min-w-0 [@media(orientation:landscape)_and_(max-height:500px)]:text-xs">
            <span ref={tallyRef} className="inline-block opacity-80">{t('game.count.ticked', { n: marks.size })}</span>
            {marks.size > 0 && guess !== marks.size && !solved && (
              <button
                type="button"
                onClick={(e) => {
                  good(e.currentTarget, { sound: 'coin', volume: 0.5, count: 6 })
                  setGuess(marks.size)
                }}
                className="fb-pill min-h-11 touch-manipulation px-2.5 py-1 text-xs font-bold"
              >
                {t('game.count.use', { n: marks.size })}
              </button>
            )}
            {(byPlayer.get(me) ?? 0) > 0 && (
              <button onClick={clearMine} className="fb-pill min-h-11 touch-manipulation px-2.5 py-1 text-xs font-bold">
                {t('game.count.clearMine')}
              </button>
            )}
          </div>
          <form
            ref={formRef}
            className="flex items-center gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:shrink-0 [@media(orientation:landscape)_and_(max-height:500px)]:gap-1.5"
            onSubmit={(e) => {
              e.preventDefault()
              doSubmit()
            }}
          >
            <button type="button" aria-label={t('game.count.less')} onClick={(e) => (bounce(e.currentTarget, 0.5), setGuess(guess - 1))} className="chip size-11 touch-manipulation text-2xl font-black [@media(orientation:landscape)_and_(max-height:500px)]:text-xl">
              −
            </button>
            <input
              aria-label={t('game.count.yourCount')}
              inputMode="numeric"
              pattern="[0-9]*"
              enterKeyHint="go"
              autoComplete="off"
              {...bind}
              value={guess || ''}
              placeholder="?"
              onChange={(e) => setGuess(Number(e.target.value.replace(/\D/g, '')) || 0)}
              className="field w-20 py-1.5 text-center text-3xl select-text font-black [@media(orientation:landscape)_and_(max-height:500px)]:w-16 [@media(orientation:landscape)_and_(max-height:500px)]:py-0.5 [@media(orientation:landscape)_and_(max-height:500px)]:text-2xl"
            />
            <button type="button" aria-label={t('game.count.more')} onClick={(e) => (bounce(e.currentTarget, 0.5), setGuess(guess + 1))} className="chip size-11 touch-manipulation text-2xl font-black [@media(orientation:landscape)_and_(max-height:500px)]:text-xl">
              +
            </button>
            <BigButton type="submit" accent={accent} busy={busy} disabled={solved} className={guess <= 0 ? 'opacity-75' : ''}>
              {solved ? t('game.count.done') : t('game.count.submit')}
            </BigButton>
          </form>
        </GlassPanel>
      </div>
    </PuzzleShell>
  )
}
