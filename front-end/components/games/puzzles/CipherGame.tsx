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
import { graphemes, initials, playerColor, useKeyboardOverlap, useSharedText, useTypingDock, useVerdict } from '../ui/puzzleUtils'
import { celebrate, good, oops } from '../ui/juice'
import { prefersReducedMotion } from '@/components/ui/a11y'
import { usePhoneLandscape } from '@/components/game/mobile/media'
import { useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'

const TYPE_INFO: Record<string, { icon: string }> = {
  caesar: { icon: '🎡' },
  reverse: { icon: '🪞' },
  atbash: { icon: '🔁' },
  symbols: { icon: '🪨' },
  anagram: { icon: '🎲' },
}

const SPACING = 0.74
const ROW_H = 0.95

type Ping = { i: number; by: string; t: number }

function isLetter(c: string) {
  return /^[A-Za-z]$/.test(c)
}

function shiftLetter(c: string, s: number) {
  if (!isLetter(c)) return c
  const code = c.toUpperCase().charCodeAt(0) - 65
  return String.fromCharCode(((code - s + 26 * 4) % 26) + 65)
}

function Tile({
  glyph,
  sub,
  hidden,
  owner,
  target,
  idx,
  pal,
  ping,
  win,
  onPick,
}: {
  glyph: string
  sub?: string
  hidden: boolean
  owner?: string
  target: [number, number, number]
  idx: number
  pal: PuzzlePalette
  ping?: Ping
  win: number
  onPick: () => void
}) {
  const g = useRef<THREE.Group>(null)
  const ring = useRef<THREE.Mesh>(null)
  const [hover, setHover] = useState(false)
  const pulse = useRef(0)
  const spin = useRef(0)
  const press = useRef(0)
  const calm = useMemo(() => prefersReducedMotion(), [])
  const pingBy = ping?.by
  useEffect(() => {
    if (ping) pulse.current = 1
  }, [ping?.t]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (win) spin.current = calm ? 1 : -idx * 0.07
  }, [win, idx, calm])
  useFrame((s, dt) => {
    const o = g.current
    if (!o) return
    const t = s.clock.elapsedTime
    const k = 1 - Math.exp(-dt * 7)
    o.position.x += (target[0] - o.position.x) * k
    const lift = hover ? 0.12 : 0
    const bob = calm ? 0 : 1
    // tap "press": a quick dip then a springy pop back (works for touch, which has no hover)
    press.current = Math.max(0, press.current - dt * 4)
    const pr = press.current
    o.scale.setScalar(1 - Math.sin(pr * Math.PI) * 0.12)
    o.position.y += (target[1] + Math.sin(t * 1.4 + idx * 0.6) * 0.05 * bob + lift - o.position.y) * k
    o.position.z += (target[2] + (hover ? 0.25 : 0) + pr * 0.3 - o.position.z) * k
    o.rotation.x = Math.sin(t * 0.9 + idx) * 0.06 * bob
    if (spin.current < 1 && win) {
      spin.current += dt * 1.4
      const p = THREE.MathUtils.clamp(spin.current, 0, 1)
      o.rotation.y = p * Math.PI * 2
    } else o.rotation.y = Math.sin(t * 0.7 + idx * 1.3) * 0.08 * bob
    pulse.current = Math.max(0, pulse.current - dt * 0.7)
    if (ring.current) {
      ring.current.visible = pulse.current > 0
      ring.current.scale.setScalar(1 + (1 - pulse.current) * 0.8)
      ;(ring.current.material as THREE.MeshBasicMaterial).opacity = pulse.current
    }
  })
  return (
    <group
      ref={g}
      position={target}
      onPointerOver={(e) => {
        e.stopPropagation()
        if (e.pointerType !== 'mouse') return // touch has no hover: a tap must not leave the tile stuck "lifted"
        setHover(true)
        document.body.style.cursor = 'pointer'
      }}
      onPointerOut={() => {
        setHover(false)
        document.body.style.cursor = ''
      }}
      onPointerDown={() => {
        if (!calm) press.current = 1
      }}
      onClick={(e) => {
        e.stopPropagation()
        onPick()
      }}
    >
      {/* generous invisible hit area so a fingertip between two tiles still lands */}
      <mesh visible={false}>
        <boxGeometry args={[SPACING, ROW_H, 0.3]} />
      </mesh>
      <RoundedBox args={[0.62, 0.78, 0.22]} radius={0.08} smoothness={3} castShadow>
        <meshStandardMaterial
          color={hidden ? '#9aa7c7' : pal.ice}
          emissive={hidden ? '#30384f' : pal.iceDeep}
          emissiveIntensity={hover ? 0.9 : 0.45}
          roughness={hidden ? 0.8 : 0.12}
          metalness={0.15}
          transparent
          opacity={hidden ? 0.75 : 0.88}
        />
      </RoundedBox>
      {hidden ? (
        <>
          <PuzzleLabel text="❄" size={0.3} color="#ffffff" position={[0, 0.12, 0.125]} />
          {owner && (
            <PuzzleLabel text={initials(owner)} size={0.17} color="#1b1b1b" bg={playerColor(owner)} padding={0.25} position={[0, -0.2, 0.125]} />
          )}
        </>
      ) : (
        <>
          <PuzzleLabel text={glyph} size={0.42} color={pal.ink === '#3b2415' ? '#123047' : '#ffffff'} glow={pal.accent} weight={800} position={[0, sub ? 0.08 : 0, 0.125]} />
          {sub && <PuzzleLabel text={sub} size={0.17} color={pal.accent} weight={900} position={[0, -0.25, 0.125]} />}
        </>
      )}
      <mesh ref={ring} position={[0, 0, 0.14]} visible={false}>
        <ringGeometry args={[0.45, 0.52, 40]} />
        <meshBasicMaterial color={pingBy ? playerColor(pingBy) : pal.accent} transparent toneMapped={false} />
      </mesh>
    </group>
  )
}

function Plinth({ pal, width }: { pal: PuzzlePalette; width: number }) {
  const candle = useRef<THREE.PointLight>(null)
  useFrame((s) => {
    if (candle.current) candle.current.intensity = 4 + Math.sin(s.clock.elapsedTime * 13) * 0.6 + Math.sin(s.clock.elapsedTime * 7.3) * 0.6
  })
  return (
    <group>
      <mesh position={[0, -0.1, -0.6]} receiveShadow castShadow>
        <boxGeometry args={[width + 1.6, 0.25, 1.4]} />
        <meshStandardMaterial color={pal.woodDark} roughness={0.8} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.24, 0]} receiveShadow>
        <circleGeometry args={[16, 48]} />
        <meshStandardMaterial color={pal.ground} roughness={1} />
      </mesh>
      {[-1, 1].map((sd) => (
        <group key={sd} position={[sd * (width / 2 + 0.6), 0.05, -0.5]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.09, 0.1, 0.45, 12]} />
            <meshStandardMaterial color="#fff3dc" />
          </mesh>
          <mesh position={[0, 0.3, 0]}>
            <sphereGeometry args={[0.06, 12, 12]} />
            <meshBasicMaterial color="#ffcf6b" toneMapped={false} />
          </mesh>
          {sd === 1 && <pointLight ref={candle} position={[0, 0.45, 0]} color="#ffb455" distance={5} />}
        </group>
      ))}
    </group>
  )
}

export function CipherGame(props: EngineProps<'cipher'>) {
  const t = useT()
  const { activity, playerCount, me, present, shared, patchShared, submit, busy, lastResult, theme, accent } = props
  const d = activity.data
  const pal = puzzlePalette(theme, accent)
  const typeKey = d.cipherType in TYPE_INFO ? d.cipherType : 'symbols'
  const info = TYPE_INFO[typeKey]
  const { win, fail, solved } = useVerdict(lastResult, busy)

  const chars = useMemo(() => graphemes(d.ciphertext), [d.ciphertext])
  const totalLetters = d.wordLengths.reduce((a, b) => a + b, 0)
  const draft = useSharedText(shared, patchShared, 'draft', me)
  const letters = draft.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, totalLetters)

  const shift = typeof shared.shift === 'number' ? (shared.shift as number) : 0
  const flip = shared.flip === true
  const hintShown = shared.hint === true
  const ping = (shared.ping ?? null) as Ping | null
  const [shuffleSeed, setShuffleSeed] = useState(0)

  // who sees which tile (5–6 players: split the tablet so the group must talk)
  const split = playerCount >= 5 && present.length >= 2 && present.includes(me)
  const myIdx = present.indexOf(me)

  const layout = useMemo(() => {
    // display order
    let order = chars.map((_, i) => i)
    if (d.cipherType === 'reverse' && flip) order = order.slice().reverse()
    if (d.cipherType === 'anagram' && shuffleSeed) {
      const groups: number[][] = [[]]
      order.forEach((i) => (chars[i] === ' ' ? groups.push([]) : groups[groups.length - 1].push(i)))
      let s = shuffleSeed
      const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280)
      groups.forEach((g) => g.sort(() => rnd() - 0.5))
      order = groups.flatMap((g, gi) => (gi < groups.length - 1 ? [...g, -1] : g))
    }
    // words in display order
    const words: number[][] = [[]]
    const sym = d.cipherType === 'symbols' // symbols: 1 space between letters, 3 between words
    order.forEach((i) => {
      if (i >= 0 && chars[i] === ' ' && sym && chars[i - 1] !== ' ' && chars[i + 1] !== ' ') return
      if (i < 0 || chars[i] === ' ') words.push([])
      else words[words.length - 1].push(i)
    })
    const maxCols = 11
    const rows: number[][] = [[]]
    for (const w of words.filter((w) => w.length)) {
      const cur = rows[rows.length - 1]
      const need = cur.length ? cur.length + 1 + w.length : w.length
      if (need > maxCols && cur.length) rows.push([...w])
      else rows[rows.length - 1] = cur.length ? [...cur, -1, ...w] : [...w]
    }
    const pos = new Map<number, [number, number, number]>()
    const widest = Math.max(...rows.map((r) => r.length))
    rows.forEach((r, ri) => {
      const y = (rows.length - 1) * ROW_H * 0.5 - ri * ROW_H + 1.55
      r.forEach((ci, k) => {
        if (ci >= 0) pos.set(ci, [(k - (r.length - 1) / 2) * SPACING, y, 0])
      })
    })
    return { pos, widest, rows: rows.length }
  }, [chars, d.cipherType, flip, shuffleSeed])

  const scale = Math.min(1, 8.6 / (layout.widest * SPACING), 4.6 / (layout.rows * ROW_H))

  // tile ownership by order of non-space glyphs
  const owners = useMemo(() => {
    const m = new Map<number, string>()
    let k = 0
    chars.forEach((c, i) => {
      if (c === ' ') return
      m.set(i, present[k % Math.max(1, present.length)] ?? me)
      k++
    })
    return m
  }, [chars, present, me])

  const subFor = (c: string): string | undefined => {
    if (d.cipherType === 'symbols') return d.legend?.[c] ?? '?'
    if (d.cipherType === 'caesar' && shift) return shiftLetter(c, shift)
    return undefined
  }

  const pick = (i: number) => {
    const c = chars[i]
    if (split && owners.get(i) !== me) {
      sfx.play('tick')
      patchShared({ ping: { i, by: me, t: Date.now() } })
      return
    }
    if (d.cipherType === 'anagram' && isLetter(c) && letters.length < totalLetters) {
      sfx.play('type')
      draft.set(letters + c.toUpperCase())
    } else sfx.play('chime')
    patchShared({ ping: { i, by: me, t: Date.now() } })
  }

  const answer = (() => {
    const out: string[] = []
    let k = 0
    for (const n of d.wordLengths) {
      out.push(letters.slice(k, k + n))
      k += n
    }
    return out.join(' ')
  })()
  const full = letters.length === totalLetters
  const slotsRef = useRef<HTMLDivElement>(null)
  // juice: a sparkle on each freshly-filled slot (anyone's typing), a chime + bounce when the answer is complete
  const prevLen = useRef(letters.length)
  useEffect(() => {
    const prev = prevLen.current
    prevLen.current = letters.length
    if (letters.length <= prev || solved) return
    const el = slotsRef.current?.querySelector<HTMLElement>(`[data-slot="${letters.length - 1}"]`)
    if (letters.length === totalLetters) good(slotsRef.current, { sound: 'chime', volume: 0.55, count: 12, spread: 70, bounce: 0.25 })
    else good(el, { sound: null, count: 5, spread: 26, size: 11 })
  }, [letters.length, totalLetters, solved])
  const doSubmit = () => {
    if (!full) {
      if (!busy && !solved) oops(slotsRef.current)
      return
    }
    if (busy) return
    sfx.play('whoosh')
    // phones: drop the keyboard so the verdict (and the tablet) are visible
    if (window.matchMedia?.('(pointer: coarse)').matches) inputRef.current?.blur()
    submit({ answer })
  }

  const inputRef = useRef<HTMLInputElement>(null)
  const phoneL = usePhoneLandscape()
  const { docked, bind } = useTypingDock()
  const bottomRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const kb = useKeyboardOverlap(rootRef, docked)
  // phones: keep the 3D tablet in the free space (right column, above the answer panel) so nothing hides it
  const [panelH, setPanelH] = useState(0)
  useEffect(() => {
    const el = bottomRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setPanelH(Math.round(el.getBoundingClientRect().height)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const stageStyle = !phoneL
    ? undefined
    : docked
      ? { top: panelH + 12, left: 0, right: 0, bottom: kb }
      : { top: 0, left: '42%', right: 0, bottom: panelH + 10 }
  // verdict juice on the answer itself (the stage shakes / confetti; useVerdict plays the sound)
  useEffect(() => {
    if (fail) oops(slotsRef.current, { sound: null, amount: 1.4 })
  }, [fail])
  useEffect(() => {
    if (win) return celebrate(slotsRef.current, undefined, { sound: null })
  }, [win])

  return (
    <PuzzleShell theme={theme}>
      <div ref={rootRef} aria-hidden className="pointer-events-none absolute inset-0" />
      <div className="absolute inset-0" style={stageStyle}>
      <PuzzleStage
        theme={theme}
        accent={accent}
        win={win}
        fail={fail}
        camera={{ position: [0, 1.7, 6.6], fov: 44 }}
        target={[0, 1.45, 0]}
        confettiAt={[0, 1.6, 0.5]}
      >
        <FitToView contentW={layout.widest * SPACING} contentH={layout.rows * ROW_H} distance={6.6} base={scale}>
        {(fit) => (<>
        <group scale={fit} position={[0, (1 - fit) * 1.4, 0]}>
          {chars.map((c, i) => {
            const p = layout.pos.get(i)
            if (!p || c === ' ') return null
            const hidden = split && owners.get(i) !== me
            return (
              <Tile
                key={i}
                idx={i}
                glyph={d.cipherType === 'symbols' ? c : c.toUpperCase()}
                sub={hidden ? undefined : subFor(c)}
                hidden={hidden}
                owner={owners.get(i)}
                target={p}
                pal={pal}
                ping={ping && ping.i === i ? ping : undefined}
                win={win}
                onPick={() => pick(i)}
              />
            )
          })}
        </group>
        <Plinth pal={pal} width={Math.min(9, layout.widest * SPACING * fit)} />
        </>)}
        </FitToView>
        {solved && <PuzzleLabel text={answer} size={0.42} color={accent} glow="#fff" position={[0, 3.6, 0]} />}
      </PuzzleStage>
      </div>

      {/* top: cipher card */}
      <div className={`${docked ? 'invisible ' : ''}pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start justify-between gap-3 [@media(orientation:landscape)_and_(max-height:500px)]:top-2 [@media(orientation:landscape)_and_(max-height:500px)]:left-2 [@media(orientation:landscape)_and_(max-height:500px)]:right-auto [@media(orientation:landscape)_and_(max-height:500px)]:bottom-2 [@media(orientation:landscape)_and_(max-height:500px)]:w-[40%] [@media(orientation:landscape)_and_(max-height:500px)]:flex-col [@media(orientation:landscape)_and_(max-height:500px)]:flex-nowrap [@media(orientation:landscape)_and_(max-height:500px)]:justify-start [@media(orientation:landscape)_and_(max-height:500px)]:gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:overflow-y-auto`}>
        <GlassPanel theme={theme} material="tag" className="pointer-events-auto max-w-md px-4 py-3 [@media(orientation:landscape)_and_(max-height:500px)]:w-full [@media(orientation:landscape)_and_(max-height:500px)]:shrink-0 [@media(orientation:landscape)_and_(max-height:500px)]:px-3 [@media(orientation:landscape)_and_(max-height:500px)]:py-2">
          <div className="flex items-center gap-2">
            <span className="text-2xl [@media(orientation:landscape)_and_(max-height:500px)]:text-lg">{info.icon}</span>
            <h3 className="font-display text-xl leading-tight [@media(orientation:landscape)_and_(max-height:500px)]:text-base">{t(`game.cipher.${typeKey}.name` as DictKey)}</h3>
          </div>
          <p className="mt-1 text-sm leading-snug opacity-80 [@media(orientation:landscape)_and_(max-height:500px)]:text-xs">{t(`game.cipher.${typeKey}.blurb` as DictKey)}</p>
          {split && (
            <p className="fb-ink mt-2 px-2 py-1 text-xs font-bold [@media(orientation:landscape)_and_(max-height:500px)]:mt-1 [@media(orientation:landscape)_and_(max-height:500px)]:text-[11px] [@media(orientation:landscape)_and_(max-height:500px)]:leading-tight">
              {t('game.cipher.splitLong')}
            </p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {hintShown ? (
              <p className="fb-ink animate-pop px-2 py-1 text-sm font-semibold [@media(orientation:landscape)_and_(max-height:500px)]:text-xs">
                💡 {d.hint}
              </p>
            ) : (
              <button
                className="chip min-h-11 px-3 py-1.5 text-xs font-bold"
                onClick={(e) => {
                  good(e.currentTarget, { sound: 'magic', glyphs: ['💡', '✦', '✧'], count: 8 })
                  patchShared({ hint: true })
                }}
              >
                {t('game.cipher.revealHint')}
              </button>
            )}
          </div>
        </GlassPanel>
        <GlassPanel theme={theme} className="pointer-events-auto flex flex-col gap-2 px-3 py-2 [@media(orientation:landscape)_and_(max-height:500px)]:w-full [@media(orientation:landscape)_and_(max-height:500px)]:shrink-0 [@media(orientation:landscape)_and_(max-height:500px)]:gap-1.5 [@media(orientation:landscape)_and_(max-height:500px)]:px-2.5 [@media(orientation:landscape)_and_(max-height:500px)]:py-1.5">
          <PresenceRow present={present} me={me} label={t('game.cipher.decoding')} />
          {d.cipherType === 'caesar' && (
            <div className="flex items-center gap-2 text-sm font-bold">
              <span className="font-display text-[15px] font-normal">{t('game.cipher.wheel')}</span>
              <button aria-label={t('game.cipher.wheelBack')} className="chip size-11 text-sm" onClick={(e) => (sfx.play('tick'), good(e.currentTarget, { sound: null, count: 4, spread: 20 }), patchShared({ shift: (shift + 25) % 26 }))}>
                ◀
              </button>
              <span className="fb-well w-14 py-0.5 text-center font-mono text-base">{shift ? `−${shift}` : t('game.cipher.off')}</span>
              <button aria-label={t('game.cipher.wheelFwd')} className="chip size-11 text-sm" onClick={(e) => (sfx.play('tick'), good(e.currentTarget, { sound: null, count: 4, spread: 20 }), patchShared({ shift: (shift + 1) % 26 }))}>
                ▶
              </button>
            </div>
          )}
          {d.cipherType === 'reverse' && (
            <button className="chip min-h-11 px-3 py-1.5 text-sm font-bold" onClick={(e) => (good(e.currentTarget, { sound: 'whoosh', glyphs: ['✦', '✧', '❄'], count: 6 }), patchShared({ flip: !flip }))}>
              🪞 {flip ? t('game.cipher.unmirror') : t('game.cipher.mirrorLong')}
            </button>
          )}
          {d.cipherType === 'anagram' && (
            <button className="chip min-h-11 px-3 py-1.5 text-sm font-bold" onClick={(e) => (good(e.currentTarget, { sound: 'pop', glyphs: ['🎲', '✦'], count: 6 }), setShuffleSeed((s) => s + 7))}>
              {t('game.cipher.tumble')}
            </button>
          )}
          {d.cipherType === 'atbash' && (
            <div className="fb-well px-2 py-1 font-mono text-[11px] leading-tight opacity-90">
              <div>ABCDEFGHIJKLM</div>
              <div style={{ color: accent }}>ZYXWVUTSRQPON</div>
            </div>
          )}
          {d.cipherType === 'symbols' && d.legend && (
            <div className="flex max-w-56 flex-wrap gap-1 [@media(orientation:landscape)_and_(max-height:500px)]:max-w-none">
              {Object.entries(d.legend).map(([k, v]) => (
                <span key={k} className="fb-pill px-2 py-0.5 text-sm font-bold">
                  {k}=<span style={{ color: accent }}>{v}</span>
                </span>
              ))}
            </div>
          )}
        </GlassPanel>
      </div>

      {/* bottom: letter slots */}
      <div ref={bottomRef} className={docked ? 'absolute inset-x-2 top-2 z-30 flex flex-col items-center gap-1.5' : "absolute inset-x-3 bottom-3 flex flex-col items-center gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:bottom-2 [@media(orientation:landscape)_and_(max-height:500px)]:left-[43%] [@media(orientation:landscape)_and_(max-height:500px)]:right-2 [@media(orientation:landscape)_and_(max-height:500px)]:gap-1.5"}>
        <ResultBanner result={lastResult} theme={theme} accent={accent} busy={busy} className="max-w-xl" />
        <GlassPanel theme={theme} className="w-full max-w-3xl px-4 py-3 [@media(orientation:landscape)_and_(max-height:500px)]:px-2.5 [@media(orientation:landscape)_and_(max-height:500px)]:py-2">
          <div ref={slotsRef} className="relative flex flex-wrap items-center justify-center gap-x-5 gap-y-2 [@media(orientation:landscape)_and_(max-height:500px)]:gap-x-3 [@media(orientation:landscape)_and_(max-height:500px)]:gap-y-1" onClick={() => inputRef.current?.focus()}>
            {(() => {
              let k = 0
              return d.wordLengths.map((n, wi) => (
                <div key={wi} className="flex gap-1">
                  {Array.from({ length: n }, () => {
                    const idx = k++
                    const ch = letters[idx]
                    const caret = idx === letters.length
                    return (
                      <span
                        key={idx}
                        data-slot={idx}
                        className={`flex size-9 items-center justify-center text-xl font-black transition-all sm:size-10 [@media(orientation:landscape)_and_(max-height:500px)]:size-8 [@media(orientation:landscape)_and_(max-height:500px)]:text-lg ${
                          ch ? 'fb-tile animate-pop' : 'fb-well opacity-80'
                        }`}
                        style={{
                          outline: caret ? `2px solid ${accent}` : undefined,
                          outlineOffset: caret ? 2 : undefined,
                          boxShadow: solved && ch ? `0 0 16px ${accent}` : undefined,
                        }}
                      >
                        {ch ?? ''}
                      </span>
                    )
                  })}
                </div>
              ))
            })()}
            <input
              ref={inputRef}
              aria-label={t('game.cipher.aria')}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="characters"
              enterKeyHint="go"
              spellCheck={false}
              {...bind}
              // 16px: iOS zooms the whole page into any smaller focused field
              className="absolute inset-0 cursor-text text-base opacity-0"
              value={letters}
              disabled={solved}
              onChange={(e) => {
                const raw = e.target.value.toUpperCase()
                const v = raw.replace(/[^A-Z]/g, '').slice(0, totalLetters)
                if (v.length > letters.length) sfx.play('type')
                else if (raw.length > letters.length && v.length === letters.length) oops(slotsRef.current, { amount: 0.6 }) // digit/emoji or over-long: gentle no
                draft.set(v)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') doSubmit()
              }}
            />
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 [@media(orientation:landscape)_and_(max-height:500px)]:mt-1.5 [@media(orientation:landscape)_and_(max-height:500px)]:flex-nowrap">
            <div className="flex items-center gap-2 text-xs font-semibold opacity-80 [@media(orientation:landscape)_and_(max-height:500px)]:min-w-0 [@media(orientation:landscape)_and_(max-height:500px)]:text-[11px] [@media(orientation:landscape)_and_(max-height:500px)]:leading-tight">
              {draft.by ? (
                <>
                  <PlayerDot name={draft.by} size="sm" /> {draft.by} is writing…
                </>
              ) : (
                <span>
                  {letters.length}/{totalLetters} letters · tap the slots to type · everyone shares one answer
                </span>
              )}
            </div>
            <div className="flex gap-2">
              <BigButton accent={accent} variant="ghost" onClick={() => (sfx.play('close', { volume: 0.5 }), draft.set(''))} disabled={!letters || solved}>
                {t('game.cipher.clear')}
              </BigButton>
              <BigButton accent={accent} busy={busy} disabled={solved} aria-disabled={!full} className={!full ? 'opacity-70' : ''} onClick={doSubmit}>
                {solved ? t('game.cipher.done') : t('game.cipher.submit')}
              </BigButton>
            </div>
          </div>
        </GlassPanel>
      </div>
    </PuzzleShell>
  )
}
