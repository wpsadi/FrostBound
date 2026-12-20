'use client'
import { RoundedBox } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { EngineProps } from '@/components/games/types'
import { sfx } from '@/lib/audio/sfx'
import { PuzzleLabel } from '../ui/PuzzleLabel'
import { FitToView, PuzzleStage, puzzlePalette, type PuzzlePalette } from '../ui/PuzzleStage'
import { BigButton, GlassPanel, PlayerDot, PresenceRow, PuzzleShell, ResultBanner } from '../ui/PuzzleKit'
import { hashString, initials, playerColor, useVerdict } from '../ui/puzzleUtils'
import { bounce, celebrate, good, oops } from '../ui/juice'
import { prefersReducedMotion } from '@/components/ui/a11y'
import { useT } from '@/lib/i18n/client'

const WRAPS = ['#c0392b', '#1f7a5a', '#2e5fa8', '#8e44ad', '#d4a017', '#c2185b', '#00838f']
type Held = { item: string; by: string } | null

function Present({
  name,
  x,
  slotW,
  held,
  pal,
  win,
  rank,
  onClick,
}: {
  name: string
  x: number
  slotW: number
  held: Held
  pal: PuzzlePalette
  win: number
  rank: number
  onClick: (at: { x: number; y: number }) => void
}) {
  const h = hashString(name)
  const wrap = WRAPS[h % WRAPS.length]
  const ribbon = h % 3 === 0 ? '#ffffff' : pal.accent
  const size = Math.min(0.95, slotW - 0.2) * (0.85 + ((h >> 4) % 4) * 0.05)
  const g = useRef<THREE.Group>(null)
  const hop = useRef(0)
  const prevX = useRef(x)
  const fromX = useRef(x)
  const [hover, setHover] = useState(false)
  const calm = useMemo(() => prefersReducedMotion(), [])
  const isHeld = held?.item === name
  useEffect(() => {
    if (prevX.current !== x) {
      fromX.current = g.current?.position.x ?? prevX.current
      hop.current = 1
      prevX.current = x
    }
  }, [x])
  const dance = useRef(0)
  const baseY = useRef(size / 2)
  useEffect(() => {
    if (win && !calm) dance.current = 2 + rank * 0.1
  }, [win, rank, calm])
  useFrame((s, dt) => {
    const o = g.current
    if (!o) return
    const t = s.clock.elapsedTime
    hop.current = Math.max(0, hop.current - dt * (calm ? 6 : 2.2))
    dance.current = Math.max(0, dance.current - dt)
    const p = 1 - hop.current
    const ease = p * p * (3 - 2 * p)
    o.position.x = THREE.MathUtils.lerp(fromX.current, x, ease)
    const lift = isHeld ? 0.45 + Math.sin(t * 4) * 0.06 : hover ? 0.1 : 0
    const dy = Math.sin(hop.current * Math.PI) * (calm ? 0 : 0.9) + Math.abs(Math.sin(dance.current * 8)) * 0.3 * Math.min(1, dance.current)
    baseY.current = THREE.MathUtils.lerp(baseY.current, size / 2 + lift, 1 - Math.exp(-dt * 10))
    o.position.y = baseY.current + dy
    o.rotation.z = isHeld ? Math.sin(t * 6) * 0.08 : Math.sin(hop.current * Math.PI) * 0.4
    o.rotation.y = Math.sin(t * 0.5 + h) * 0.08
  })
  return (
    <group
      ref={g}
      position={[x, size / 2, 0]}
      onPointerOver={(e) => {
        e.stopPropagation()
        if (e.pointerType !== 'mouse') return // no sticky "hover" lift after a tap on touch
        setHover(true)
        document.body.style.cursor = 'pointer'
      }}
      onPointerOut={() => {
        setHover(false)
        document.body.style.cursor = ''
      }}
      onClick={(e) => {
        e.stopPropagation()
        onClick({ x: e.nativeEvent.clientX, y: e.nativeEvent.clientY })
      }}
    >
      {/* full-slot invisible hit box: small presents are still an easy thumb target */}
      <mesh visible={false} position={[0, 0.1, 0]}>
        <boxGeometry args={[slotW * 0.96, 1.3, 0.9]} />
      </mesh>
      <RoundedBox args={[size, size, size * 0.8]} radius={0.05} smoothness={3} castShadow>
        <meshStandardMaterial color={wrap} roughness={0.55} emissive={wrap} emissiveIntensity={isHeld || hover ? 0.35 : 0.05} />
      </RoundedBox>
      <mesh>
        <boxGeometry args={[size * 0.14, size + 0.01, size * 0.8 + 0.01]} />
        <meshStandardMaterial color={ribbon} metalness={0.4} roughness={0.35} />
      </mesh>
      <mesh>
        <boxGeometry args={[size + 0.01, size * 0.14, size * 0.8 + 0.01]} />
        <meshStandardMaterial color={ribbon} metalness={0.4} roughness={0.35} />
      </mesh>
      {[-1, 1].map((sd) => (
        <mesh key={sd} position={[sd * 0.1, size / 2 + 0.06, 0]} rotation-z={sd * 0.7}>
          <torusGeometry args={[0.08, 0.03, 8, 16]} />
          <meshStandardMaterial color={ribbon} metalness={0.4} roughness={0.35} />
        </mesh>
      ))}
      <PuzzleLabel
        text={name}
        size={0.13}
        maxWidth={slotW - 0.15}
        color={pal.ink === '#3b2415' ? '#3b2415' : '#1b1d33'}
        bg="#fff8e8f2"
        border={isHeld && held ? playerColor(held.by) : undefined}
        padding={0.3}
        position={[0, -size * 0.12, size * 0.4 + 0.03]}
      />
      {isHeld && held && (
        <PuzzleLabel text={`✋ ${initials(held.by)}`} size={0.13} color="#111" bg={playerColor(held.by)} padding={0.25} position={[0, size / 2 + 0.35, 0]} />
      )}
    </group>
  )
}

function Shelf({ pal, width, n, slotW }: { pal: PuzzlePalette; width: number; n: number; slotW: number }) {
  return (
    <group>
      <mesh position={[0, 1.3, -1]} receiveShadow>
        <planeGeometry args={[18, 7]} />
        <meshStandardMaterial color={pal.ink === '#3b2415' ? '#e9cfa6' : '#241d44'} roughness={1} />
      </mesh>
      {/* wallpaper stripes */}
      {Array.from({ length: 14 }, (_, i) => (
        <mesh key={i} position={[-8.5 + i * 1.3, 1.3, -0.99]}>
          <planeGeometry args={[0.12, 7]} />
          <meshStandardMaterial color={pal.accent} transparent opacity={0.18} />
        </mesh>
      ))}
      <mesh position={[0, -0.06, -0.1]} castShadow receiveShadow>
        <boxGeometry args={[width + 0.8, 0.12, 1.4]} />
        <meshStandardMaterial color={pal.wood} roughness={0.6} />
      </mesh>
      {[-1, 1].map((sd) => (
        <mesh key={sd} position={[sd * (width / 2 + 0.2), -0.45, -0.6]}>
          <boxGeometry args={[0.12, 0.7, 0.6]} />
          <meshStandardMaterial color={pal.woodDark} />
        </mesh>
      ))}
      {/* slot numbers */}
      {Array.from({ length: n }, (_, i) => (
        <PuzzleLabel key={i} text={String(i + 1)} size={0.2} weight={900} color="#fff4d6" glow={pal.accent} position={[(i - (n - 1) / 2) * slotW, -0.06, 0.62]} />
      ))}
      {/* candle garland above */}
      {Array.from({ length: n + 1 }, (_, i) => (
        <mesh key={i} position={[(i - n / 2) * slotW, 2.6 + Math.sin(i) * 0.05, -0.8]}>
          <sphereGeometry args={[0.06, 8, 8]} />
          <meshBasicMaterial color={i % 2 ? pal.accent : '#ff7b7b'} toneMapped={false} />
        </mesh>
      ))}
    </group>
  )
}

export function SortGame(props: EngineProps<'sort'>) {
  const t = useT()
  const { activity, me, present, shared, patchShared, submit, busy, lastResult, theme, accent } = props
  const d = activity.data
  const pal = puzzlePalette(theme, accent)
  const { win, fail, solved } = useVerdict(lastResult, busy)
  const n = d.items.length
  const slotW = Math.min(1.45, 9.6 / n)

  const so = shared.order
  const order: string[] =
    Array.isArray(so) && so.length === n && d.items.every((it) => (so as unknown[]).includes(it)) ? (so as string[]) : d.items
  const held = (shared.held ?? null) as Held
  const validHeld = held && order.includes(held.item) ? held : null

  const setOrder = (o: string[]) => patchShared({ order: o, orderBy: me })
  const pillRefs = useRef(new Map<string, HTMLLIElement>())
  const swap = (a: number, b: number, at?: Element | { x: number; y: number } | null) => {
    if (a === b || a < 0 || b < 0 || a >= n || b >= n) return
    const o = order.slice()
    ;[o[a], o[b]] = [o[b], o[a]]
    sfx.play('whoosh')
    good(at, { sound: 'pop', volume: 0.5, count: 9, glyphs: ['✦', '❄', '🎀'] })
    // both pills hop as they trade places
    ;[o[a], o[b]].forEach((nm) => bounce(pillRefs.current.get(nm), 0.8))
    patchShared({ order: o, orderBy: me, held: null })
  }
  const clickItem = (name: string, at?: Element | { x: number; y: number } | null) => {
    if (solved) return
    if (!validHeld) {
      sfx.play('pop')
      bounce(pillRefs.current.get(name))
      patchShared({ held: { item: name, by: me } })
    } else if (validHeld.item === name) {
      sfx.play('click')
      patchShared({ held: null })
    } else swap(order.indexOf(validHeld.item), order.indexOf(name), at)
  }
  const move = (i: number, dir: -1 | 1, el?: Element | null) => {
    const j = i + dir
    if (j < 0 || j >= n) return
    const o = order.slice()
    ;[o[i], o[j]] = [o[j], o[i]]
    sfx.play('tick')
    good(el, { sound: null, count: 5, spread: 28, size: 11 })
    setOrder(o)
  }
  const doSubmit = () => {
    if (busy || solved) return
    sfx.play('whoosh')
    submit({ answer: order })
  }
  const orderBy = typeof shared.orderBy === 'string' ? (shared.orderBy as string) : ''
  const listRef = useRef<HTMLOListElement>(null)
  useEffect(() => {
    if (fail) oops(listRef.current, { sound: null, amount: 1.4 }) // useVerdict already plays the knock
  }, [fail])
  useEffect(() => {
    if (win) return celebrate(listRef.current, undefined, { sound: null })
  }, [win])

  return (
    <PuzzleShell theme={theme}>
      <PuzzleStage theme={theme} accent={accent} win={win} fail={fail} camera={{ position: [0, 1.6, 7.2], fov: 44 }} target={[0, 0.9, 0]} confettiAt={[0, 1.5, 0.5]} className="absolute inset-0 [@media(orientation:landscape)_and_(max-height:500px)]:right-[50%]">
        {/* phones give the shelf only half the width: shrink the whole diorama so every present stays visible */}
        <FitToView contentW={n * slotW + 1.6} contentH={3.4} distance={7.2} marginY={1}>
          {(fit) => (
            <group scale={fit} position={[0, (1 - fit) * 0.9, 0]}>
              <Shelf pal={pal} width={n * slotW} n={n} slotW={slotW} />
              {order.map((name, i) => (
                <Present key={name} name={name} x={(i - (n - 1) / 2) * slotW} slotW={slotW} held={validHeld} pal={pal} win={win} rank={i} onClick={(at) => clickItem(name, at)} />
              ))}
              <PuzzleLabel text={t('game.sort.first')} size={0.16} color={pal.accent} weight={900} position={[-(n * slotW) / 2 - 0.15, -0.55, 0.5]} />
              <PuzzleLabel text={t('game.sort.last')} size={0.16} color={pal.accent} weight={900} position={[(n * slotW) / 2 + 0.15, -0.55, 0.5]} />
            </group>
          )}
        </FitToView>
      </PuzzleStage>

      <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap justify-between gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:top-2 [@media(orientation:landscape)_and_(max-height:500px)]:right-[51%] [@media(orientation:landscape)_and_(max-height:500px)]:left-2">
        <GlassPanel theme={theme} material="tag" className="pointer-events-auto max-w-lg px-4 py-3 [@media(orientation:landscape)_and_(max-height:500px)]:max-h-[38vh] [@media(orientation:landscape)_and_(max-height:500px)]:overflow-y-auto [@media(orientation:landscape)_and_(max-height:500px)]:px-3 [@media(orientation:landscape)_and_(max-height:500px)]:py-1.5">
          <p className="font-display text-xl leading-snug [@media(orientation:landscape)_and_(max-height:500px)]:text-base [@media(orientation:landscape)_and_(max-height:500px)]:leading-tight">{d.prompt}</p>
          <p className="mt-1 text-xs opacity-75 [@media(orientation:landscape)_and_(max-height:500px)]:hidden">{t('game.sort.hint')}</p>
        </GlassPanel>
        <GlassPanel theme={theme} className="pointer-events-auto h-fit px-3 py-2 [@media(orientation:landscape)_and_(max-height:500px)]:hidden">
          <PresenceRow present={present} me={me} />
        </GlassPanel>
      </div>

      <div className="absolute inset-x-3 bottom-3 flex flex-col items-center gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:top-2 [@media(orientation:landscape)_and_(max-height:500px)]:right-2 [@media(orientation:landscape)_and_(max-height:500px)]:bottom-2 [@media(orientation:landscape)_and_(max-height:500px)]:left-[51%] [@media(orientation:landscape)_and_(max-height:500px)]:justify-end [@media(orientation:landscape)_and_(max-height:500px)]:gap-1.5">
        <ResultBanner result={lastResult} theme={theme} accent={accent} busy={busy} className="max-w-xl" />
        <GlassPanel theme={theme} className="w-full max-w-3xl px-3 py-2.5 [@media(orientation:landscape)_and_(max-height:500px)]:flex [@media(orientation:landscape)_and_(max-height:500px)]:min-h-0 [@media(orientation:landscape)_and_(max-height:500px)]:flex-col [@media(orientation:landscape)_and_(max-height:500px)]:px-2 [@media(orientation:landscape)_and_(max-height:500px)]:py-1.5">
          <p className="mb-1 hidden text-center text-[11px] font-bold opacity-70 [@media(orientation:landscape)_and_(max-height:500px)]:block">{t('game.sort.hintTouch', { n })}</p>
          <ol ref={listRef} className="flex flex-wrap justify-center gap-1.5 [@media(orientation:landscape)_and_(max-height:500px)]:scroll-thin [@media(orientation:landscape)_and_(max-height:500px)]:min-h-0 [@media(orientation:landscape)_and_(max-height:500px)]:overflow-y-auto [@media(orientation:landscape)_and_(max-height:500px)]:gap-1">
            {order.map((name, i) => (
              <li
                key={name}
                ref={(el) => {
                  if (el) pillRefs.current.set(name, el)
                  else pillRefs.current.delete(name)
                }}
                data-on={validHeld?.item === name}
                className="fb-pill flex items-center gap-0.5 py-0.5 pr-0.5 pl-1 text-sm font-bold [@media(orientation:landscape)_and_(max-height:500px)]:text-xs"
                style={validHeld?.item === name ? { boxShadow: `0 0 0 2px ${playerColor(validHeld.by)}, 0 0 14px ${playerColor(validHeld.by)}` } : undefined}
              >
                <button
                  type="button"
                  disabled={solved}
                  onClick={(e) => clickItem(name, e.currentTarget)}
                  aria-pressed={validHeld?.item === name}
                  aria-label={validHeld && validHeld.item !== name ? t('game.sort.swap', { a: validHeld.item, b: name }) : t('game.sort.pickUp', { a: name })}
                  className="flex min-h-8 items-center rounded-full pr-0.5 pl-1 text-left [@media(pointer:coarse)]:min-h-11"
                >
                  <span className="mr-1 font-display text-[15px] font-normal opacity-70 [@media(orientation:landscape)_and_(max-height:500px)]:text-[13px]">{i + 1}.</span>
                  <span className="max-w-32 truncate [@media(orientation:landscape)_and_(max-height:500px)]:max-w-24">{name}</span>
                </button>
                <button aria-label={t('game.sort.earlier', { name })} disabled={i === 0 || solved} onClick={(e) => move(i, -1, e.currentTarget.closest('li'))} className={`ml-1 flex min-h-7 min-w-7 items-center justify-center rounded-full px-1.5 hover:bg-[rgb(255_240_215/0.22)] disabled:opacity-25 [@media(pointer:coarse)]:size-11 ${validHeld?.item === name ? '' : 'phone-l:hidden'}`}>
                  ◀
                </button>
                <button aria-label={t('game.sort.later', { name })} disabled={i === n - 1 || solved} onClick={(e) => move(i, 1, e.currentTarget.closest('li'))} className={`flex min-h-7 min-w-7 items-center justify-center rounded-full px-1.5 hover:bg-[rgb(255_240_215/0.22)] disabled:opacity-25 [@media(pointer:coarse)]:size-11 ${validHeld?.item === name ? '' : 'phone-l:hidden'}`}>
                  ▶
                </button>
              </li>
            ))}
          </ol>
          <div className="mt-2 flex items-center justify-between gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:mt-1 [@media(orientation:landscape)_and_(max-height:500px)]:shrink-0">
            <span className="flex items-center gap-1.5 text-xs font-semibold opacity-75 [@media(orientation:landscape)_and_(max-height:500px)]:text-[11px]">
              {orderBy && (
                <>
                  <PlayerDot name={orderBy} me={me} size="sm" /> {t('game.sort.shuffledBy', { who: orderBy === me ? t('game.you') : orderBy })}
                </>
              )}
            </span>
            <BigButton accent={accent} busy={busy} disabled={solved} onClick={doSubmit}>
              {solved ? t('game.sort.done') : t('game.sort.seal')}
            </BigButton>
          </div>
        </GlassPanel>
      </div>
    </PuzzleShell>
  )
}
