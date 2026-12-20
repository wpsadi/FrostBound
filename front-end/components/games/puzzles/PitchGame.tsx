'use client'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { EngineProps } from '@/components/games/types'
import { sfx } from '@/lib/audio/sfx'
import { PuzzleLabel } from '../ui/PuzzleLabel'
import { PuzzleStage, puzzlePalette, type PuzzlePalette } from '../ui/PuzzleStage'
import { BigButton, GlassPanel, PlayerDot, PresenceRow, PuzzleShell, ResultBanner } from '../ui/PuzzleKit'
import { cssVars } from '../ui/Materials'
import { countWords, initials, playerColor, useKeyboardOverlap, useSharedText, useTypingDock, useVerdict } from '../ui/puzzleUtils'
import { bounce, good, oops } from '../ui/juice'
import { prefersReducedMotion } from '@/components/ui/a11y'
import { useT } from '@/lib/i18n/client'

function Fireplace({ pal, roar }: { pal: PuzzlePalette; roar: number }) {
  const flames = useRef<THREE.Group>(null)
  const light = useRef<THREE.PointLight>(null)
  const embers = useRef<THREE.InstancedMesh>(null)
  const dummy = useMemo(() => new THREE.Object3D(), [])
  useFrame((s) => {
    const t = s.clock.elapsedTime
    const r = 0.8 + roar * 0.6
    if (light.current) light.current.intensity = (18 + Math.sin(t * 13) * 4 + Math.sin(t * 5.3) * 3) * r
    const fl = flames.current?.children
    if (fl)
      for (let i = 0; i < fl.length; i++) {
        fl[i].scale.set(1, (1 + Math.sin(t * 9 + i * 1.7) * 0.25) * r, 1)
        fl[i].position.y = 0.55 + Math.sin(t * 7 + i) * 0.03
      }
    if (embers.current) {
      for (let i = 0; i < 20; i++) {
        const p = (t * (0.3 + (i % 5) * 0.08) + i * 0.13) % 1
        dummy.position.set(Math.sin(i * 3.1 + t) * 0.5 * (1 - p), 0.6 + p * 2.6, 0.2 + Math.cos(i) * 0.2)
        dummy.scale.setScalar((1 - p) * 0.035)
        dummy.updateMatrix()
        embers.current.setMatrixAt(i, dummy.matrix)
      }
      embers.current.instanceMatrix.needsUpdate = true
    }
  })
  return (
    <group position={[0, 0, -1.6]}>
      {/* stone surround */}
      <mesh position={[0, 1.4, -0.2]} castShadow receiveShadow>
        <boxGeometry args={[3.4, 2.8, 0.6]} />
        <meshStandardMaterial color={pal.ink === '#3b2415' ? '#b9a48c' : '#4a4466'} roughness={0.95} />
      </mesh>
      <mesh position={[0, 0.85, 0.12]}>
        <boxGeometry args={[2, 1.5, 0.1]} />
        <meshStandardMaterial color="#120a08" />
      </mesh>
      <mesh position={[0, 2.9, 0.1]} castShadow>
        <boxGeometry args={[3.9, 0.2, 0.9]} />
        <meshStandardMaterial color={pal.wood} />
      </mesh>
      {/* stockings on the mantel */}
      {[-1.2, -0.4, 0.4, 1.2].map((x, i) => (
        <group key={x} position={[x, 2.45, 0.5]} rotation-z={Math.sin(i) * 0.08}>
          <mesh>
            <boxGeometry args={[0.28, 0.6, 0.08]} />
            <meshStandardMaterial color={i % 2 ? '#c0392b' : '#1f7a5a'} />
          </mesh>
          <mesh position={[0.08, -0.32, 0]}>
            <boxGeometry args={[0.42, 0.2, 0.08]} />
            <meshStandardMaterial color={i % 2 ? '#c0392b' : '#1f7a5a'} />
          </mesh>
          <mesh position={[0, 0.28, 0]}>
            <boxGeometry args={[0.32, 0.14, 0.1]} />
            <meshStandardMaterial color="#ffffff" />
          </mesh>
        </group>
      ))}
      {/* logs */}
      {[-0.3, 0.3].map((x) => (
        <mesh key={x} position={[x, 0.25, 0.35]} rotation={[0, x, Math.PI / 2]}>
          <cylinderGeometry args={[0.1, 0.1, 0.9, 10]} />
          <meshStandardMaterial color="#5a3a22" />
        </mesh>
      ))}
      <group ref={flames} position={[0, 0, 0.35]}>
        {[-0.4, -0.2, 0, 0.2, 0.4].map((x, i) => (
          <mesh key={x} position={[x, 0.55, 0]}>
            <coneGeometry args={[0.16 + (i % 2) * 0.05, 0.7 - Math.abs(x) * 0.6, 10]} />
            <meshBasicMaterial color={i % 2 ? '#ffb03a' : '#ff5a1f'} transparent opacity={0.92} toneMapped={false} />
          </mesh>
        ))}
      </group>
      <instancedMesh ref={embers} args={[undefined, undefined, 20]} frustumCulled={false}>
        <sphereGeometry args={[1, 6, 6]} />
        <meshBasicMaterial color="#ffb347" toneMapped={false} />
      </instancedMesh>
      <pointLight ref={light} position={[0, 0.9, 1.2]} color="#ff9a4a" distance={12} castShadow />
    </group>
  )
}

/** A little listener (snow-critter) who leans in as the speech gets better. */
function Listener({ x, z, idx, lean, cheer, name, pal, calm }: { x: number; z: number; idx: number; lean: number; cheer: number; name?: string; pal: PuzzlePalette; calm: boolean }) {
  const g = useRef<THREE.Group>(null)
  const hop = useRef(0)
  const steam = useRef<THREE.Mesh>(null)
  useEffect(() => {
    if (cheer) hop.current = calm ? 0.3 : 1.5 + idx * 0.1
  }, [cheer, idx, calm])
  const col = name ? playerColor(name) : ['#e9eef5', '#f5e6d3', '#dfe8ff'][idx % 3]
  useFrame((s, dt) => {
    const t = s.clock.elapsedTime
    hop.current = Math.max(0, hop.current - dt)
    if (g.current) {
      g.current.rotation.x = THREE.MathUtils.lerp(g.current.rotation.x, -lean * 0.35 + Math.sin(t * 1.4 + idx) * 0.03, dt * 3)
      g.current.position.y = Math.abs(Math.sin(hop.current * 9)) * 0.25 * Math.min(1, hop.current)
    }
    if (steam.current) {
      const p = (t * 0.4 + idx * 0.3) % 1
      steam.current.position.y = 0.9 + p * 0.6
      steam.current.scale.setScalar(0.06 + p * 0.12)
      ;(steam.current.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.35
    }
  })
  return (
    <group position={[x, 0, z]} rotation-y={Math.atan2(-x, -1.6 - z) + Math.PI}>
      <group ref={g}>
        <mesh position={[0, 0.35, 0]} castShadow>
          <sphereGeometry args={[0.35, 20, 20]} />
          <meshStandardMaterial color={col} roughness={0.85} />
        </mesh>
        <mesh position={[0, 0.85, 0]} castShadow>
          <sphereGeometry args={[0.25, 20, 20]} />
          <meshStandardMaterial color={col} roughness={0.85} />
        </mesh>
        {[-0.08, 0.08].map((ex) => (
          <mesh key={ex} position={[ex, 0.9, -0.22]}>
            <sphereGeometry args={[0.03, 8, 8]} />
            <meshStandardMaterial color="#222" />
          </mesh>
        ))}
        <mesh position={[0, 0.85, 0]} rotation-x={Math.PI / 2}>
          <torusGeometry args={[0.2, 0.05, 8, 20]} />
          <meshStandardMaterial color={pal.accent} />
        </mesh>
        {/* mug */}
        <mesh position={[0.25, 0.55, -0.25]}>
          <cylinderGeometry args={[0.07, 0.06, 0.14, 12]} />
          <meshStandardMaterial color="#c0392b" />
        </mesh>
        <mesh ref={steam} position={[0.25, 0.9, -0.25]}>
          <sphereGeometry args={[1, 8, 8]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.3} depthWrite={false} />
        </mesh>
      </group>
      {name && <PuzzleLabel text={initials(name)} size={0.12} color="#111" bg={col} padding={0.25} position={[0, 1.3, 0]} />}
    </group>
  )
}

function Room({ pal, dark }: { pal: PuzzlePalette; dark: boolean }) {
  return (
    <group>
      <mesh position={[0, 2.5, -2.3]} receiveShadow>
        <planeGeometry args={[20, 8]} />
        <meshStandardMaterial color={dark ? '#251c3d' : '#7a3b2e'} roughness={1} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[14, 40]} />
        <meshStandardMaterial color={dark ? '#1b1530' : '#6b4a32'} roughness={0.9} />
      </mesh>
      {/* rug */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.01, 0.6]} receiveShadow>
        <circleGeometry args={[2.2, 40]} />
        <meshStandardMaterial color={pal.accent} roughness={1} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.015, 0.6]}>
        <ringGeometry args={[1.6, 1.8, 40]} />
        <meshStandardMaterial color="#fff3d6" roughness={1} />
      </mesh>
      {/* tree in the corner */}
      <group position={[-4, 0, -1.4]}>
        {[0, 1, 2].map((i) => (
          <mesh key={i} position={[0, 1 + i * 0.75, 0]} castShadow>
            <coneGeometry args={[1.1 - i * 0.3, 1.3, 10]} />
            <meshStandardMaterial color={dark ? '#1c4044' : '#2f6b4a'} />
          </mesh>
        ))}
        {Array.from({ length: 10 }, (_, i) => (
          <mesh key={i} position={[Math.cos(i * 2.3) * (0.9 - (i % 3) * 0.25), 0.9 + (i % 3) * 0.75, Math.sin(i * 2.3) * 0.5 + 0.4]}>
            <sphereGeometry args={[0.07, 8, 8]} />
            <meshBasicMaterial color={i % 2 ? pal.accent : '#ff5d6c'} toneMapped={false} />
          </mesh>
        ))}
        <mesh position={[0, 3.35, 0]}>
          <octahedronGeometry args={[0.18]} />
          <meshBasicMaterial color="#ffe27a" toneMapped={false} />
        </mesh>
      </group>
    </group>
  )
}

export function PitchGame(props: EngineProps<'pitch'>) {
  const t = useT()
  const { activity, me, present, shared, patchShared, submit, busy, lastResult, theme, accent, playerCount } = props
  const d = activity.data
  const pal = puzzlePalette(theme, accent)
  const { win, fail, solved } = useVerdict(lastResult, busy)
  const calm = useMemo(() => prefersReducedMotion(), [])
  // phones: while the textarea has focus, the prompt column folds away and the writing pad shrinks to
  // sit above the on-screen keyboard
  const { docked, bind } = useTypingDock()
  const rootRef = useRef<HTMLDivElement>(null)
  const kb = useKeyboardOverlap(rootRef, docked)
  const draft = useSharedText(shared, patchShared, 'draft', me)
  const words = countWords(draft.value)
  const ready = words >= d.minWords
  const lean = Math.min(1, words / Math.max(1, d.minWords))

  const cheeredAt = useRef(false)
  const counterRef = useRef<HTMLSpanElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [cheer, setCheer] = useState(0)
  // the fireside crowd reacts to misses too: a sympathetic hop
  useEffect(() => {
    if (fail) setCheer((v) => v + 1)
  }, [fail])
  // every 5 words the counter hops — the fire "hears" you
  const lastFive = useRef(Math.floor(words / 5))
  useEffect(() => {
    const f = Math.floor(words / 5)
    if (f > lastFive.current && !ready) {
      sfx.play('pop', { volume: 0.3, pitch: 0.9 + Math.min(0.5, words / Math.max(1, d.minWords) / 2) })
      bounce(counterRef.current, 0.6)
    }
    lastFive.current = f
  }, [words, ready, d.minWords])
  useEffect(() => {
    if (win) setCheer((v) => v + 1)
  }, [win])
  useEffect(() => {
    if (ready && !cheeredAt.current) {
      cheeredAt.current = true
      sfx.play('chime')
      good(counterRef.current, { sound: null, count: 12, spread: 60, glyphs: ['🔥', '✦', '❄'], colors: ['#ffb347', '#ffd68a', '#ffffff'] })
      setCheer((v) => v + 1)
    }
    if (!ready) cheeredAt.current = false
  }, [ready])

  const listeners = useMemo(() => {
    const names = present.slice(0, 6)
    const n = Math.max(3, Math.min(6, Math.max(playerCount, names.length)))
    return Array.from({ length: n }, (_, i) => {
      const a = Math.PI * (0.15 + (0.7 * i) / Math.max(1, n - 1))
      return { x: Math.cos(a) * 2.6, z: 1.6 - Math.sin(a) * 0.4 + 0.6, name: names[i] }
    })
  }, [present, playerCount])

  const doSubmit = () => {
    if (!ready && !busy && !solved) {
      // Ctrl+Enter too early: gentle nudge toward the word goal
      oops(panelRef.current)
      bounce(counterRef.current, 0.8)
      return
    }
    if (!ready || busy || solved) return
    sfx.play('whoosh')
    good(counterRef.current, { sound: null, count: 10, spread: 50, glyphs: ['🔥', '✦', '📜'], colors: ['#ffb347', '#ffd68a', accent] })
    ;(document.activeElement as HTMLElement | null)?.blur?.() // let the phone keyboard drop so the verdict shows
    submit({ answer: draft.value.trim() })
  }

  return (
    <PuzzleShell theme={theme}>
      <PuzzleStage theme={theme} accent={accent} win={win} fail={fail} snow={false} camera={{ position: [0, 3.2, 7.2], fov: 46 }} target={[0, 1.3, -0.5]} confettiAt={[0, 2, 0.5]}>
        <Room pal={pal} dark={theme === 'dark'} />
        <Fireplace pal={pal} roar={lean + (solved ? 1 : 0)} />
        {listeners.map((l, i) => (
          <Listener key={i} idx={i} x={l.x} z={l.z} lean={lean} cheer={cheer} name={l.name} pal={pal} calm={calm} />
        ))}
        <PuzzleLabel
          text={busy ? t('game.pitch.bBusy') : ready ? t('game.pitch.bReady') : words ? t('game.pitch.bWords') : t('game.pitch.bStart')}
          size={0.14}
          maxWidth={2.6}
          bg={pal.paper + 'e6'}
          color={pal.ink}
          tail
          position={[2.2, 2.1, 1.4]}
        />
      </PuzzleStage>

      <div ref={rootRef} style={docked && kb ? { paddingBottom: kb + 8 } : undefined} className="absolute inset-0 flex flex-col justify-between gap-2 p-3 [@media(orientation:landscape)_and_(max-height:500px)]:flex-row [@media(orientation:landscape)_and_(max-height:500px)]:items-stretch [@media(orientation:landscape)_and_(max-height:500px)]:p-2">
        <div className={`${docked ? 'hidden' : 'flex'} flex-wrap items-start justify-between gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:min-h-0 [@media(orientation:landscape)_and_(max-height:500px)]:w-[36%] [@media(orientation:landscape)_and_(max-height:500px)]:shrink-0 [@media(orientation:landscape)_and_(max-height:500px)]:flex-col [@media(orientation:landscape)_and_(max-height:500px)]:flex-nowrap`}>
          <GlassPanel theme={theme} material="tag" className="max-w-xl px-4 py-3 [@media(orientation:landscape)_and_(max-height:500px)]:scroll-thin [@media(orientation:landscape)_and_(max-height:500px)]:max-h-full [@media(orientation:landscape)_and_(max-height:500px)]:overflow-y-auto [@media(orientation:landscape)_and_(max-height:500px)]:px-3 [@media(orientation:landscape)_and_(max-height:500px)]:py-2">
            <p className="text-xs font-black tracking-widest uppercase opacity-60 [@media(orientation:landscape)_and_(max-height:500px)]:text-[10px]">{t('game.pitch.debate')}</p>
            <p className="font-display text-xl leading-snug [@media(orientation:landscape)_and_(max-height:500px)]:text-base [@media(orientation:landscape)_and_(max-height:500px)]:leading-tight">{d.prompt}</p>
            <p className="mt-1 text-sm opacity-80 [@media(orientation:landscape)_and_(max-height:500px)]:text-xs">
              <b>{t('game.pitch.judges')}</b> {d.criteria}
            </p>
            <p className="mt-1 text-xs font-bold opacity-70 [@media(orientation:landscape)_and_(max-height:500px)]:text-[11px]">{t('game.pitch.writeTogether', { n: d.minWords })}</p>
          </GlassPanel>
          <GlassPanel theme={theme} className="px-3 py-2 [@media(orientation:landscape)_and_(max-height:500px)]:hidden">
            <PresenceRow present={present} me={me} label={t('game.pitch.byFire')} />
          </GlassPanel>
        </div>

        <div className="flex flex-col items-center gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:min-h-0 [@media(orientation:landscape)_and_(max-height:500px)]:min-w-0 [@media(orientation:landscape)_and_(max-height:500px)]:flex-1 [@media(orientation:landscape)_and_(max-height:500px)]:justify-end [@media(orientation:landscape)_and_(max-height:500px)]:gap-1">
          {!docked && <ResultBanner result={lastResult} theme={theme} accent={accent} busy={busy} className="w-full max-w-2xl" />}
          <div ref={panelRef} className="w-full max-w-2xl [@media(orientation:landscape)_and_(max-height:500px)]:flex [@media(orientation:landscape)_and_(max-height:500px)]:min-h-0 [@media(orientation:landscape)_and_(max-height:500px)]:flex-1 [@media(orientation:landscape)_and_(max-height:500px)]:flex-col">
          <GlassPanel theme={theme} className="w-full max-w-2xl px-4 py-3 [@media(orientation:landscape)_and_(max-height:500px)]:flex [@media(orientation:landscape)_and_(max-height:500px)]:min-h-0 [@media(orientation:landscape)_and_(max-height:500px)]:flex-1 [@media(orientation:landscape)_and_(max-height:500px)]:flex-col [@media(orientation:landscape)_and_(max-height:500px)]:px-2.5 [@media(orientation:landscape)_and_(max-height:500px)]:py-2">
            <textarea
              aria-label={t('game.pitch.aria')}
              value={draft.value}
              disabled={solved}
              onChange={(e) => {
                if (e.target.value.endsWith(' ') && !draft.value.endsWith(' ')) sfx.play('type', { volume: 0.3 })
                draft.set(e.target.value.slice(0, 1200))
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) doSubmit()
              }}
              {...bind}
              enterKeyHint="enter"
              autoCapitalize="sentences"
              rows={4}
              placeholder={t('game.pitch.placeholder')}
              className="field scroll-thin w-full resize-none bg-[repeating-linear-gradient(180deg,transparent_0_25px,rgb(185_143_85/0.22)_25px_26px)] bg-local px-3 py-2 text-base leading-[26px] select-text [@media(orientation:landscape)_and_(max-height:500px)]:min-h-[52px] [@media(orientation:landscape)_and_(max-height:500px)]:flex-1 [@media(orientation:landscape)_and_(max-height:500px)]:py-1"
              style={ready ? { borderColor: accent, boxShadow: `inset 0 2px 5px rgba(80,50,20,.2), 0 0 0 3px ${accent}55` } : undefined}
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:mt-1.5 [@media(orientation:landscape)_and_(max-height:500px)]:shrink-0 [@media(orientation:landscape)_and_(max-height:500px)]:flex-nowrap">
              <div className="flex min-w-48 flex-1 items-center gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:min-w-0">
                <div className="fb-groove h-3 flex-1 overflow-hidden p-[1.5px]">
                  <div className="fb-fill h-full transition-all duration-300" style={cssVars({ '--fill': ready ? accent : `${accent}99` }, { width: `${lean * 100}%` })} />
                </div>
                <span ref={counterRef} className="inline-block text-sm font-black tabular-nums [@media(orientation:landscape)_and_(max-height:500px)]:text-xs">
                  {t('game.pitch.words', { n: words, min: d.minWords })}
                </span>
                {draft.by && (
                  <span className="flex items-center gap-1 text-xs opacity-75">
                    <PlayerDot name={draft.by} size="sm" /> {t('game.pitch.writing')}
                  </span>
                )}
              </div>
              <BigButton accent={accent} busy={busy} disabled={!ready || solved} onClick={doSubmit}>
                {solved ? t('game.pitch.done') : t('game.pitch.submit')}
              </BigButton>
            </div>
          </GlassPanel>
          </div>
        </div>
      </div>
    </PuzzleShell>
  )
}
