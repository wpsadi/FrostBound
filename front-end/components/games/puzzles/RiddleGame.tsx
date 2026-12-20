'use client'
import { Float, RoundedBox } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { EngineProps } from '@/components/games/types'
import { sfx } from '@/lib/audio/sfx'
import { PuzzleLabel } from '../ui/PuzzleLabel'
import { PuzzleGround, PuzzleStage, puzzlePalette, type PuzzlePalette } from '../ui/PuzzleStage'
import { BigButton, GlassPanel, PlayerDot, PresenceRow, PuzzleShell, ResultBanner } from '../ui/PuzzleKit'
import { useSharedText, useTypingDock, useVerdict } from '../ui/puzzleUtils'
import { good, nudge, oops } from '../ui/juice'
import { prefersReducedMotion } from '@/components/ui/a11y'
import { useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'

const IDLE_LINES: DictKey[] = ['game.riddle.idle1', 'game.riddle.idle2', 'game.riddle.idle3', 'game.riddle.idle4']
const FAIL_LINES: DictKey[] = ['game.riddle.fail1', 'game.riddle.fail2', 'game.riddle.fail3', 'game.riddle.fail4']
const WIN_LINES: DictKey[] = ['game.riddle.win1', 'game.riddle.win2', 'game.riddle.win3']

function Snowman({ pal, mood, typing }: { pal: PuzzlePalette; mood: 'idle' | 'fail' | 'win'; typing: boolean }) {
  const body = useRef<THREE.Group>(null)
  const head = useRef<THREE.Group>(null)
  const eyes = useRef<THREE.Group>(null)
  const hop = useRef(0)
  const calm = useMemo(() => prefersReducedMotion(), [])
  useEffect(() => {
    if (mood === 'win' && !calm) hop.current = 1.6
  }, [mood, calm])
  useFrame((s, dt) => {
    const t = s.clock.elapsedTime
    hop.current = Math.max(0, hop.current - dt)
    if (body.current) {
      body.current.position.y = Math.abs(Math.sin(hop.current * Math.PI * 3)) * 0.4 * Math.min(1, hop.current)
      body.current.rotation.z = calm ? 0 : Math.sin(t * 1.2) * 0.03 + (mood === 'fail' ? Math.sin(t * 30) * 0.03 : 0)
    }
    if (head.current) {
      const tilt = typing ? 0.22 : Math.sin(t * 0.8) * 0.08
      head.current.rotation.z += (tilt - head.current.rotation.z) * dt * 3
      head.current.rotation.y += (s.pointer.x * 0.5 - head.current.rotation.y) * dt * 4
      head.current.rotation.x += (-s.pointer.y * 0.25 - head.current.rotation.x) * dt * 4
    }
    if (eyes.current) eyes.current.scale.y = Math.sin(t * 0.9) > 0.985 ? 0.1 : 1 // blink
  })
  return (
    <group position={[-2.4, 0, 0.4]}>
      <group ref={body}>
        <mesh position={[0, 0.7, 0]} castShadow>
          <sphereGeometry args={[0.75, 32, 32]} />
          <meshStandardMaterial color="#fbfdff" roughness={0.9} />
        </mesh>
        <mesh position={[0, 1.65, 0]} castShadow>
          <sphereGeometry args={[0.55, 32, 32]} />
          <meshStandardMaterial color="#fbfdff" roughness={0.9} />
        </mesh>
        {[1.85, 1.6, 1.35].map((y) => (
          <mesh key={y} position={[0, y - 0.15, 0.53]}>
            <sphereGeometry args={[0.05, 10, 10]} />
            <meshStandardMaterial color="#222" />
          </mesh>
        ))}
        {/* scarf */}
        <mesh position={[0, 2.08, 0]} rotation-x={Math.PI / 2}>
          <torusGeometry args={[0.36, 0.09, 12, 32]} />
          <meshStandardMaterial color={pal.accent} roughness={0.7} />
        </mesh>
        <mesh position={[0.22, 1.85, 0.3]} rotation-z={-0.3}>
          <boxGeometry args={[0.16, 0.45, 0.06]} />
          <meshStandardMaterial color={pal.accent} roughness={0.7} />
        </mesh>
        {/* stick arms */}
        {[-1, 1].map((sd) => (
          <mesh key={sd} position={[sd * 0.95, 1.75, 0]} rotation-z={sd * (mood === 'win' ? -0.9 : -0.4)}>
            <cylinderGeometry args={[0.03, 0.04, 0.9, 6]} />
            <meshStandardMaterial color="#5a3a22" />
          </mesh>
        ))}
        <group ref={head} position={[0, 2.5, 0]}>
          <mesh castShadow>
            <sphereGeometry args={[0.42, 32, 32]} />
            <meshStandardMaterial color="#fbfdff" roughness={0.9} />
          </mesh>
          <group ref={eyes}>
            {[-0.14, 0.14].map((x) => (
              <mesh key={x} position={[x, 0.08, 0.38]}>
                <sphereGeometry args={[0.05, 12, 12]} />
                <meshStandardMaterial color="#111" />
              </mesh>
            ))}
          </group>
          <mesh position={[0, -0.02, 0.5]} rotation-x={Math.PI / 2}>
            <coneGeometry args={[0.07, 0.4, 12]} />
            <meshStandardMaterial color="#ff8a2a" emissive="#a33a00" emissiveIntensity={0.3} />
          </mesh>
          <mesh position={[0, 0.42, 0]}>
            <cylinderGeometry args={[0.45, 0.45, 0.05, 24]} />
            <meshStandardMaterial color="#1e1e28" />
          </mesh>
          <mesh position={[0, 0.66, 0]}>
            <cylinderGeometry args={[0.3, 0.3, 0.45, 24]} />
            <meshStandardMaterial color="#1e1e28" />
          </mesh>
          <mesh position={[0, 0.5, 0]}>
            <cylinderGeometry args={[0.305, 0.305, 0.08, 24]} />
            <meshStandardMaterial color={pal.accent} emissive={pal.accent} emissiveIntensity={0.4} />
          </mesh>
        </group>
      </group>
    </group>
  )
}

function Tablet({ pal, text, hint, glow }: { pal: PuzzlePalette; text: string; hint?: string; glow: boolean }) {
  const runeMat = useRef<THREE.MeshStandardMaterial>(null)
  useFrame((s) => {
    if (runeMat.current) runeMat.current.emissiveIntensity = (glow ? 2.2 : 0.5) + Math.sin(s.clock.elapsedTime * 2) * 0.25
  })
  return (
    <group position={[1.1, 0, 0]} rotation-y={-0.12}>
      <RoundedBox args={[4.4, 3.4, 0.35]} radius={0.18} position={[0, 1.95, 0]} castShadow receiveShadow>
        <meshStandardMaterial color={pal.ink === '#3b2415' ? '#cfd6dc' : '#3c4266'} roughness={0.85} />
      </RoundedBox>
      <mesh position={[0, 1.95, 0.18]}>
        <planeGeometry args={[4.0, 3.0]} />
        <meshStandardMaterial ref={runeMat} color={pal.ice} emissive={pal.accent} emissiveIntensity={0.5} transparent opacity={0.22} />
      </mesh>
      <PuzzleLabel text={text} size={0.2} maxWidth={3.7} color={pal.ink === '#3b2415' ? '#2c2520' : '#f1f4ff'} glow={pal.accent} position={[0, 2.1, 0.2]} />
      {hint && <PuzzleLabel text={`💡 ${hint}`} size={0.14} maxWidth={3.6} color={pal.accent} weight={800} position={[0, 0.55, 0.2]} />}
      {/* snow cap */}
      <mesh position={[0, 3.68, 0]} scale={[2.3, 0.18, 0.28]}>
        <sphereGeometry args={[1, 24, 12]} />
        <meshStandardMaterial color="#ffffff" roughness={1} />
      </mesh>
      {/* icicles */}
      {Array.from({ length: 9 }, (_, i) => (
        <mesh key={i} position={[-1.9 + i * 0.47, 0.17 + 0.04 * (i % 3), 0.15]} rotation-x={Math.PI}>
          <coneGeometry args={[0.05, 0.18 + (i % 3) * 0.08, 8]} />
          <meshStandardMaterial color={pal.ice} transparent opacity={0.85} roughness={0.1} />
        </mesh>
      ))}
    </group>
  )
}

function Lantern({ position, color }: { position: [number, number, number]; color: string }) {
  const l = useRef<THREE.PointLight>(null)
  const calm = useMemo(() => prefersReducedMotion(), [])
  useFrame((s) => {
    if (l.current) l.current.intensity = 5 + Math.sin(s.clock.elapsedTime * 11 + position[0]) * 0.8
  })
  return (
    <Float speed={calm ? 0 : 1.5} rotationIntensity={0.2} floatIntensity={0.4}>
      <group position={position}>
        <mesh>
          <boxGeometry args={[0.28, 0.4, 0.28]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={1.4} transparent opacity={0.85} toneMapped={false} />
        </mesh>
        <pointLight ref={l} color={color} distance={5} />
      </group>
    </Float>
  )
}

export function RiddleGame(props: EngineProps<'riddle'>) {
  const t = useT()
  const { activity, me, present, shared, patchShared, submit, busy, lastResult, theme, accent } = props
  const d = activity.data
  const pal = puzzlePalette(theme, accent)
  const { win, fail, solved } = useVerdict(lastResult, busy)
  const draft = useSharedText(shared, patchShared, 'draft', me)
  const hintShown = shared.hint === true
  const wrong = Array.isArray(shared.wrong) ? (shared.wrong as string[]) : []
  const lastTry = useRef('')

  const panelRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const { docked, bind } = useTypingDock()
  const [line, setLine] = useState<DictKey>(IDLE_LINES[0])
  const mood: 'idle' | 'fail' | 'win' = solved ? 'win' : fail && lastResult && !lastResult.ok ? 'fail' : 'idle'
  useEffect(() => {
    if (fail) {
      nudge(panelRef.current, 0.8) // verdict sound comes from useVerdict
      setLine(FAIL_LINES[fail % FAIL_LINES.length])
      if (lastTry.current) {
        const g = lastTry.current
        patchShared({ wrong: [...wrong.filter((w) => w !== g), g].slice(-6) })
        lastTry.current = ''
      }
    }
  }, [fail]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!win) return
    setLine(WIN_LINES[win % WIN_LINES.length])
    good(panelRef.current, { sound: null, count: 16, spread: 120, size: 18, glyphs: ['✦', '❄', '★', '✧'], bounce: 0.3 })
  }, [win])
  useEffect(() => {
    if (solved) return
    const id = setInterval(() => setLine(IDLE_LINES[Math.floor(Math.random() * IDLE_LINES.length)]), 9000)
    return () => clearInterval(id)
  }, [solved])

  const go = () => {
    const a = draft.value.trim()
    if (busy || solved) return
    if (!a) return oops(panelRef.current, { amount: 0.6 })
    if (wrong.some((w) => w.toLowerCase() === a.toLowerCase())) {
      // already frozen — gently point at it instead of spending a try
      oops(panelRef.current)
      setLine('game.riddle.tried')
      return
    }
    lastTry.current = a
    sfx.play('whoosh')
    // phones: drop the keyboard so the snowman's verdict is visible
    if (window.matchMedia?.('(pointer: coarse)').matches) inputRef.current?.blur()
    submit({ answer: a })
  }

  return (
    <PuzzleShell theme={theme}>
      <PuzzleStage theme={theme} accent={accent} win={win} fail={fail} camera={{ position: [0, 2.3, 7.4], fov: 46 }} target={[0, 1.7, 0]} confettiAt={[-2.4, 3, 0.5]}>
        <PuzzleGround color={pal.ground} />
        <Snowman pal={pal} mood={mood} typing={!!draft.value} />
        <PuzzleLabel text={t(line)} size={0.17} maxWidth={2.2} bg={pal.paper} color={pal.ink} border={accent} tail position={[-2.1, 3.35, 0.6]} />
        <Tablet pal={pal} text={d.riddle} hint={hintShown ? d.hint : undefined} glow={solved} />
        <Lantern position={[-4.2, 2.6, -1]} color={accent} />
        <Lantern position={[4.1, 3.1, -1.2]} color={pal.rim} />
        {[-3.5, 3.9, 4.6, -4.8].map((x, i) => (
          <mesh key={x} position={[x, 0.7, -2.5 - i * 0.4]} castShadow>
            <coneGeometry args={[0.7, 1.9, 8]} />
            <meshStandardMaterial color={theme === 'light' ? '#2f6b4a' : '#173a3e'} roughness={0.9} />
          </mesh>
        ))}
        {solved && <PuzzleLabel text={`“${draft.value || t('game.riddle.solved')}”`} size={0.35} color={accent} glow="#fff" position={[1.1, 4.3, 0]} />}
      </PuzzleStage>

      <div className="absolute top-3 right-3 [@media(orientation:landscape)_and_(max-height:500px)]:top-2 [@media(orientation:landscape)_and_(max-height:500px)]:right-2 phone-l:hidden">
        <GlassPanel theme={theme} className="px-3 py-2 [@media(orientation:landscape)_and_(max-height:500px)]:px-2 [@media(orientation:landscape)_and_(max-height:500px)]:py-1">
          <PresenceRow present={present} me={me} label={t('game.riddle.pondering')} />
        </GlassPanel>
      </div>

      {/* phones: the right column holds a readable copy of the riddle above the answer (the 3D tablet text is ~12px there).
          While the keyboard is up, the whole column docks to the top so the field and the riddle stay visible. */}
      <div
        className={
          docked
            ? 'absolute inset-x-2 top-2 z-30 flex flex-col items-center gap-1.5'
            : 'absolute inset-x-3 bottom-3 flex flex-col items-center justify-end gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:bottom-2 [@media(orientation:landscape)_and_(max-height:500px)]:left-[46%] [@media(orientation:landscape)_and_(max-height:500px)]:right-2 [@media(orientation:landscape)_and_(max-height:500px)]:gap-1.5 phone-l:top-2'
        }
      >
        <GlassPanel theme={theme} material="tag" className={`w-full max-w-2xl min-h-0 shrink overflow-y-auto px-3 py-2 ${docked ? 'block max-h-[5.5rem]' : 'hidden phone-l:block'}`}>
          <p className="font-display text-[15px] leading-snug">{d.riddle}</p>
          {hintShown && <p className="fb-ink mt-1 px-2 py-0.5 text-xs font-semibold">💡 {d.hint}</p>}
          {!docked && (
            <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] font-bold opacity-75">
              <span>{t('game.riddle.talk')}</span>
              <PresenceRow present={present} me={me} />
            </div>
          )}
        </GlassPanel>
        <ResultBanner result={lastResult} theme={theme} accent={accent} busy={busy} className="max-w-xl" />
        <div ref={panelRef} className="w-full max-w-2xl">
        <GlassPanel theme={theme} className="w-full px-4 py-3 [@media(orientation:landscape)_and_(max-height:500px)]:px-2.5 [@media(orientation:landscape)_and_(max-height:500px)]:py-2">
          {wrong.length > 0 && !solved && (
            <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs [@media(orientation:landscape)_and_(max-height:500px)]:mb-1 [@media(orientation:landscape)_and_(max-height:500px)]:max-h-12 [@media(orientation:landscape)_and_(max-height:500px)]:overflow-y-auto">
              <span className="font-display text-sm opacity-80 [@media(orientation:landscape)_and_(max-height:500px)]:hidden">{t('game.riddle.frozen')}</span>
              {wrong.map((w) => (
                <span key={w} className="fb-pill animate-pop px-2 py-0.5 font-semibold line-through decoration-2 opacity-85 [@media(orientation:landscape)_and_(max-height:500px)]:px-1.5 [@media(orientation:landscape)_and_(max-height:500px)]:text-[11px]">
                  🧊 {w}
                </span>
              ))}
            </div>
          )}
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              go()
            }}
          >
            <input
              ref={inputRef}
              aria-label={t('game.riddle.aria')}
              value={draft.value}
              disabled={solved}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="send"
              {...bind}
              onChange={(e) => {
                const v = e.target.value.slice(0, 60)
                if (v.length > draft.value.length) sfx.play('type', { volume: 0.5 })
                draft.set(v)
              }}
              placeholder={t('game.riddle.placeholder')}
              className="field min-w-0 flex-1 px-4 py-2.5 text-lg font-bold placeholder:font-medium disabled:opacity-70 [@media(orientation:landscape)_and_(max-height:500px)]:min-h-10 [@media(orientation:landscape)_and_(max-height:500px)]:px-3 [@media(orientation:landscape)_and_(max-height:500px)]:py-1.5 [@media(orientation:landscape)_and_(max-height:500px)]:text-base"
            />
            {!hintShown && (
              <BigButton type="button" accent={accent} variant="ghost" onClick={(e) => (good(e.currentTarget, { sound: 'magic', glyphs: ['💡', '✦', '✧'], count: 8 }), patchShared({ hint: true }))}>
                {t('game.riddle.hint')}
              </BigButton>
            )}
            <BigButton type="submit" accent={accent} busy={busy} disabled={solved} className={!draft.value.trim() ? 'opacity-70' : ''}>
              {solved ? t('game.riddle.done') : t('game.riddle.submit')}
            </BigButton>
          </form>
          {draft.by && (
            <p className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold opacity-75">
              <PlayerDot name={draft.by} size="sm" /> {draft.by} is writing…
            </p>
          )}
        </GlassPanel>
        </div>
      </div>
    </PuzzleShell>
  )
}
