'use client'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { EngineProps } from '@/components/games/types'
import { sfx } from '@/lib/audio/sfx'
import { PuzzleLabel } from '../ui/PuzzleLabel'
import { PuzzleStage, puzzlePalette, type PuzzlePalette } from '../ui/PuzzleStage'
import { BigButton, GlassPanel, Kbd, PlayerDot, PresenceRow, PuzzleShell, ResultBanner } from '../ui/PuzzleKit'
import { cssVars } from '../ui/Materials'
import { initials, majority, playerColor, useVerdict } from '../ui/puzzleUtils'
import { bounce, good, oops } from '../ui/juice'
import { prefersReducedMotion } from '@/components/ui/a11y'
import { rich, useT } from '@/lib/i18n/client'

const BAUBLE = ['#e2364b', '#2bb3a6', '#8b5cf6', '#f59e0b']
const LETTERS = ['A', 'B', 'C', 'D']

function Ornament({
  i,
  x,
  text,
  color,
  pickers,
  mine,
  leading,
  pal,
  calm,
  onPick,
}: {
  i: number
  x: number
  text: string
  color: string
  pickers: string[]
  mine: boolean
  leading: boolean
  pal: PuzzlePalette
  calm: boolean
  onPick: () => void
}) {
  const g = useRef<THREE.Group>(null)
  const mat = useRef<THREE.MeshPhysicalMaterial>(null)
  const swing = useRef(0)
  const vel = useRef(0)
  const [hover, setHover] = useState(false)
  const n = pickers.length
  useEffect(() => {
    vel.current += 2.2
  }, [n])
  useEffect(() => () => void (document.body.style.cursor = ''), [])
  useFrame((s, dt) => {
    const t = calm ? 0 : s.clock.elapsedTime
    // damped pendulum + breeze
    vel.current += (-swing.current * 18 - vel.current * 2.2) * dt
    swing.current += vel.current * dt
    if (g.current) g.current.rotation.z = swing.current * 0.35 + Math.sin(t * 0.9 + i * 1.7) * 0.05
    if (mat.current) {
      const target = (leading ? 1.1 : 0.15) + (hover ? 0.5 : 0) + (mine ? 0.3 : 0)
      mat.current.emissiveIntensity += (target + Math.sin(t * 3) * 0.08 - mat.current.emissiveIntensity) * dt * 5
    }
  })
  const len = 1.2 + (i % 2) * 0.45
  return (
    <group position={[x, 4.1, 0]}>
      <group ref={g}>
        <mesh position={[0, -len / 2, 0]}>
          <cylinderGeometry args={[0.008, 0.008, len, 4]} />
          <meshBasicMaterial color={pal.accent} />
        </mesh>
        <group
          position={[0, -len - 0.5, 0]}
          onPointerOver={(e) => {
            e.stopPropagation()
            // touch has no hover: a tap must not leave a ghost highlight behind
            if (e.nativeEvent.pointerType !== 'mouse') return
            setHover(true)
            sfx.play('hover', { volume: 0.3 })
            document.body.style.cursor = 'pointer'
          }}
          onPointerOut={() => {
            setHover(false)
            document.body.style.cursor = ''
          }}
          onClick={(e) => {
            e.stopPropagation()
            if (e.delta > 12) return // a swipe across the scene isn't a pick
            vel.current += calm ? 1 : 4
            onPick()
          }}
        >
          {/* finger-sized hit area (invisible): covers bauble + its caption */}
          <mesh position={[0, -0.35, 0.1]}>
            <boxGeometry args={[1.5, 2.1, 0.4]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
          </mesh>
          <mesh castShadow scale={hover ? 1.08 : 1}>
            <sphereGeometry args={[0.5, 40, 40]} />
            <meshPhysicalMaterial ref={mat} color={color} emissive={color} emissiveIntensity={0.15} metalness={0.55} roughness={0.18} clearcoat={1} clearcoatRoughness={0.1} />
          </mesh>
          <mesh position={[0, 0.52, 0]}>
            <cylinderGeometry args={[0.11, 0.13, 0.14, 16]} />
            <meshStandardMaterial color="#d8b46a" metalness={0.9} roughness={0.25} />
          </mesh>
          {/* glitter band */}
          <mesh rotation-x={Math.PI / 2}>
            <torusGeometry args={[0.5, 0.035, 8, 48]} />
            <meshStandardMaterial color="#fff1c7" emissive="#ffe39a" emissiveIntensity={0.6} metalness={0.8} roughness={0.3} />
          </mesh>
          <PuzzleLabel text={LETTERS[i]} size={0.36} color="#ffffff" weight={900} glow="#000" position={[0, 0, 0.52]} />
          {mine && (
            <mesh rotation-x={Math.PI / 2} position={[0, -0.6, 0]}>
              <torusGeometry args={[0.38, 0.03, 8, 40]} />
              <meshBasicMaterial color={pal.accent} toneMapped={false} />
            </mesh>
          )}
          {/* initials of everyone who picked this */}
          {pickers.map((p, k) => {
            const a = (k / Math.max(1, pickers.length)) * Math.PI * 2 - Math.PI / 2
            return (
              <PuzzleLabel
                key={p}
                text={initials(p)}
                size={0.13}
                color="#111"
                bg={playerColor(p)}
                padding={0.3}
                position={[Math.cos(a) * 0.72, 0.15 + Math.sin(a) * 0.35, 0.3]}
              />
            )
          })}
          <PuzzleLabel text={text} size={0.16} maxWidth={1.55} color={pal.ink} bg={pal.paper + 'e6'} border={hover || mine ? pal.accent : undefined} padding={0.35} position={[0, -1.05, 0.2]} />
        </group>
      </group>
    </group>
  )
}

function Garland({ pal }: { pal: PuzzlePalette }) {
  const curve = useMemo(() => new THREE.CatmullRomCurve3([new THREE.Vector3(-5.5, 4.4, -0.2), new THREE.Vector3(-2.5, 4.0, 0), new THREE.Vector3(0, 4.2, 0), new THREE.Vector3(2.5, 4.0, 0), new THREE.Vector3(5.5, 4.4, -0.2)]), [])
  const bulbs = useMemo(() => Array.from({ length: 22 }, (_, i) => curve.getPoint(i / 21)), [curve])
  const refs = useRef<(THREE.MeshBasicMaterial | null)[]>([])
  useFrame((s) => {
    const t = s.clock.elapsedTime
    const list = refs.current
    for (let i = 0; i < list.length; i++) {
      const m = list[i]
      if (m) m.opacity = 0.45 + 0.55 * Math.max(0, Math.sin(t * 2.5 - i * 0.6))
    }
  })
  return (
    <group>
      <mesh>
        <tubeGeometry args={[curve, 64, 0.09, 8, false]} />
        <meshStandardMaterial color="#1f5a3a" roughness={0.9} />
      </mesh>
      {bulbs.map((p, i) => (
        <mesh key={i} position={[p.x, p.y - 0.08, p.z + 0.05]}>
          <sphereGeometry args={[0.05, 8, 8]} />
          <meshBasicMaterial ref={(m) => void (refs.current[i] = m)} color={i % 2 ? pal.accent : '#ff6b6b'} transparent toneMapped={false} />
        </mesh>
      ))}
    </group>
  )
}

export function QuizGame(props: EngineProps<'quiz'>) {
  const t = useT()
  const { activity, me, present, shared, patchShared, submit, busy, lastResult, theme, accent } = props
  const d = activity.data
  const pal = puzzlePalette(theme, accent)
  const { win, fail, solved } = useVerdict(lastResult, busy)
  const calm = useMemo(() => prefersReducedMotion(), [])
  const nQ = d.questions.length
  const q = Math.min(nQ - 1, Math.max(0, typeof shared.q === 'number' ? (shared.q as number) : 0))
  const question = d.questions[q]

  // picks[qi] = Map(user -> option)
  const picks = useMemo(() => {
    const out: Map<string, number>[] = d.questions.map(() => new Map())
    for (const [k, v] of Object.entries(shared)) {
      if (!k.startsWith('pick:') || typeof v !== 'number') continue
      const [, qs, ...rest] = k.split(':')
      const qi = Number(qs)
      const user = rest.join(':')
      if (out[qi] && v >= 0) out[qi].set(user, v)
    }
    return out
  }, [shared, d.questions])

  const chosen = picks.map((m) => majority([...m.values()], m.get(me)))
  const allAnswered = chosen.every((c) => c !== undefined)

  const goto = (i: number) => {
    const n = (i + nQ) % nQ
    if (n === q) return
    sfx.play('whoosh')
    patchShared({ q: n })
  }
  const navRef = useRef<HTMLDivElement>(null)
  const pick = (opt: number, at?: Element | null) => {
    if (solved) return
    sfx.note(opt + 2, 'ornaments')
    if (at) bounce(at, 0.5)
    // sparkle the question's progress bauble so the pick "lands" somewhere in the HUD
    good(navRef.current?.querySelector(`[data-q="${q}"]`), { sound: null, count: 7, spread: 30, colors: [opt === 1 ? accent : BAUBLE[opt], '#ffffff', '#ffd68a'] })
    patchShared({ [`pick:${q}:${me}`]: opt })
  }
  // everyone's picks complete → a little "ready" chime on the lock-in button
  const wasAll = useRef(allAnswered)
  useEffect(() => {
    if (allAnswered && !wasAll.current && !solved) good(navRef.current?.querySelector('[data-lock]'), { sound: 'chime', volume: 0.5, count: 10, bounce: 0.6 })
    wasAll.current = allAnswered
  }, [allAnswered, solved])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return
      const n = Number(e.key)
      if (n >= 1 && n <= 4) pick(n - 1)
      else if (e.key === 'ArrowRight') goto(q + 1)
      else if (e.key === 'ArrowLeft') goto(q - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const doSubmit = () => {
    if (busy || solved) return
    if (!allAnswered) {
      // gently point at the first unanswered question instead of a dead button
      oops(navRef.current, { amount: 0.6 })
      const first = chosen.findIndex((c) => c === undefined)
      if (first >= 0) goto(first)
      return
    }
    sfx.play('whoosh')
    submit({ answer: chosen.map((c) => c ?? 0) })
  }

  const qPick = picks[q]
  const leadingOpt = chosen[q]
  const passNeeded = Math.ceil(d.passRatio * nQ)

  return (
    <PuzzleShell theme={theme}>
      <PuzzleStage theme={theme} accent={accent} win={win} fail={fail} camera={{ position: [0, 2.4, 7.6], fov: 48 }} target={[0, 2.2, 0]} confettiAt={[0, 3.5, 0.5]}>
        <Garland pal={pal} />
        {question.options.map((o, i) => (
          <Ornament
            key={`${q}-${i}`}
            i={i}
            x={(i - 1.5) * 2.2}
            text={o}
            color={i === 1 ? accent : BAUBLE[i]}
            pickers={[...qPick.entries()].filter(([, v]) => v === i).map(([u]) => u)}
            mine={qPick.get(me) === i}
            leading={leadingOpt === i}
            pal={pal}
            calm={calm}
            onPick={() => pick(i)}
          />
        ))}
        {/* distant tree silhouettes */}
        {[-6, -4.5, 4.8, 6.3].map((x, i) => (
          <mesh key={x} position={[x, 0.2, -4 - (i % 2)]}>
            <coneGeometry args={[1.1, 3.2, 8]} />
            <meshStandardMaterial color={theme === 'light' ? '#3f7a55' : '#16323a'} />
          </mesh>
        ))}
        <mesh rotation-x={-Math.PI / 2} position={[0, -0.6, 0]} receiveShadow>
          <circleGeometry args={[16, 40]} />
          <meshStandardMaterial color={pal.ground} />
        </mesh>
      </PuzzleStage>

      <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-col items-center gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:inset-x-2 [@media(orientation:landscape)_and_(max-height:500px)]:top-2">
        <GlassPanel theme={theme} material="tag" className="pointer-events-auto w-full max-w-3xl px-5 py-3 [@media(orientation:landscape)_and_(max-height:500px)]:max-h-[64%] [@media(orientation:landscape)_and_(max-height:500px)]:overflow-y-auto [@media(orientation:landscape)_and_(max-height:500px)]:px-3 [@media(orientation:landscape)_and_(max-height:500px)]:py-1.5">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-black tracking-[0.2em] uppercase opacity-60 [@media(orientation:landscape)_and_(max-height:500px)]:tracking-wider">
              {t('game.quiz.question', { n: q + 1, total: nQ })}
              <span className="hidden normal-case tracking-normal [@media(orientation:landscape)_and_(max-height:500px)]:inline">{t('game.quiz.tapNeed', { need: passNeeded, total: nQ })}</span>
            </span>
            <PresenceRow present={present} me={me} />
          </div>
          <p key={q} className="mt-1 animate-rise font-display text-xl leading-snug sm:text-2xl [@media(orientation:landscape)_and_(max-height:500px)]:mt-0 [@media(orientation:landscape)_and_(max-height:500px)]:text-base [@media(orientation:landscape)_and_(max-height:500px)]:leading-tight">{question.q}</p>
          <p className="mt-1 text-xs opacity-70 [@media(orientation:landscape)_and_(max-height:500px)]:hidden">
            {rich(t('game.quiz.clickHint', { kbd: '{kbd}', need: passNeeded, total: nQ }), { kbd: <><Kbd>1</Kbd>–<Kbd>4</Kbd></> })}
          </p>
          {/* sideways phones: the 3D captions get tiny, so the options are also big readable buttons */}
          <div className="mt-1 hidden grid-cols-2 gap-1 [@media(orientation:landscape)_and_(max-height:500px)]:grid">
            {question.options.map((o, i) => {
              const mine = qPick.get(me) === i
              const votes = [...qPick.values()].filter((v) => v === i).length
              return (
                <button
                  key={`${q}-${i}`}
                  type="button"
                  disabled={solved}
                  onClick={(e) => pick(i, e.currentTarget)}
                  className={`fb-pill flex min-h-11 touch-manipulation items-center gap-1.5 px-2 py-1 text-left text-xs leading-tight font-bold`}
                  data-on={mine}
                  style={cssVars({ '--glow': i === 1 ? accent : BAUBLE[i] }, leadingOpt === i ? { boxShadow: `0 0 0 2px ${i === 1 ? accent : BAUBLE[i]}` } : undefined)}
                >
                  <span aria-hidden className="fb-bauble flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] text-white" style={cssVars({ '--c': i === 1 ? accent : BAUBLE[i] })}>
                    {LETTERS[i]}
                  </span>
                  <span className="line-clamp-2 min-w-0 flex-1">{o}</span>
                  {votes > 0 && <span className="shrink-0 tabular-nums opacity-70">×{votes}</span>}
                </button>
              )
            })}
          </div>
        </GlassPanel>
      </div>

      <div className="absolute inset-x-3 bottom-3 flex flex-col items-center gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:inset-x-2 [@media(orientation:landscape)_and_(max-height:500px)]:bottom-2 [@media(orientation:landscape)_and_(max-height:500px)]:gap-1">
        <ResultBanner result={lastResult} theme={theme} accent={accent} busy={busy} className="max-w-xl" />
        <GlassPanel theme={theme} className="flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-3 [@media(orientation:landscape)_and_(max-height:500px)]:flex-nowrap [@media(orientation:landscape)_and_(max-height:500px)]:gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:px-2.5 [@media(orientation:landscape)_and_(max-height:500px)]:py-1.5">
          <div ref={navRef} className="flex items-center gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:min-w-0 [@media(orientation:landscape)_and_(max-height:500px)]:gap-1.5 [@media(orientation:landscape)_and_(max-height:500px)]:overflow-x-auto">
            <button aria-label={t('game.quiz.prev')} onClick={() => goto(q - 1)} className="chip size-11 shrink-0 touch-manipulation font-black">
              ←
            </button>
            {d.questions.map((_, i) => {
              const c = chosen[i]
              return (
                <button
                  key={i}
                  onClick={() => goto(i)}
                  aria-label={`Question ${i + 1}`}
                  data-q={i}
                  className={`flex size-11 shrink-0 touch-manipulation items-center justify-center rounded-full text-sm font-black transition ${c !== undefined ? 'fb-bauble text-white [text-shadow:0_1px_1px_rgb(0_0_0/0.5)]' : 'fb-well'} ${i === q ? 'scale-110' : 'opacity-85'}`}
                  style={cssVars(c !== undefined ? { '--c': c === 1 ? accent : BAUBLE[c] } : {}, i === q ? { outline: `2px solid ${accent}`, outlineOffset: 2 } : undefined)}
                >
                  {c !== undefined ? LETTERS[c] : i + 1}
                </button>
              )
            })}
            <button aria-label={t('game.quiz.next')} onClick={() => goto(q + 1)} className="chip size-11 shrink-0 touch-manipulation font-black">
              →
            </button>
          </div>
          <div className="flex items-center gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:shrink-0">
            {[...qPick.keys()].slice(0, 6).map((u) => (
              <PlayerDot key={u} name={u} me={me} size="sm" />
            ))}
            <BigButton data-lock accent={accent} busy={busy} disabled={solved} className={allAnswered ? '' : 'opacity-75'} onClick={doSubmit}>
              {solved ? t('game.quiz.done') : allAnswered ? t('game.quiz.lock') : t('game.quiz.picked', { n: chosen.filter((c) => c !== undefined).length, total: nQ })}
            </BigButton>
          </div>
        </GlassPanel>
      </div>
    </PuzzleShell>
  )
}
