'use client'
/* eslint-disable react-hooks/set-state-in-effect -- announcements and celebrations react to shared-state changes */
/**
 * SPELL — the museum's dormant marble statue. The group reads the glowing runes on its plinth and casts them in
 * order, either by DRAWING each rune on the glass (a recorded stroke the server re-checks with the same matcher)
 * or by tapping the rune / pressing 1-6 (the keyboard and no-canvas fallback). A true rune glows and warms the
 * statue; a clumsy one fizzles (it shivers). Three fizzles collapse the incantation; a fresh one has new runes.
 * The incantation is seeded from the station id + attempt + the server's own opened-at stamp (lib/runes.ts ==
 * backend/src/game/play/runes.ts), every cast is credited to its caster, and the win is replayed by the server
 * (verify.ts) — the submit below is only a claim.
 * Shared keys: `spell:attempt`, `spell:c:<attempt>:<i>` = { n, by, g? } (append-only), `spell:fz:<attempt>:<user>` = fizzles.
 * Same engine for the 3D slot ('glow': drawing glass first) and paper mode ('paper': big rune buttons, no pointer drawing).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { sfx } from '@/lib/audio/sfx'
import { burst } from '@/components/ui/burst'
import { useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'
import type { EngineProps } from '../types'
import { useOptimisticShared } from '../lib/optimistic'
import { RUNES, RUNE_COUNT, cleanStroke, glyphMatches, pathLen, spellFor, type Pt } from '../lib/runes'
import { bounce, celebrate, nudge } from '../ui/juice'
import { cssVars } from '../ui/Materials'
import { ActionFrame, Card, FESTIVE, GlassButton, IntroCard, PaperChip, Popup, ResultLayer, readNum, useKeys, useSubmitOnce, useTimeouts, useWinFallback, userColor } from '../paper/actionDom'

const MAX_FIZZLES = 3
const CAST_GAP_MS = 520 // the server drops a cast < 450 ms after the previous one
const RUNE_NAMES = ['ring', 'bolt', 'peak', 'wave', 'check', 'spiral'] as const

type Cast = { n: number; by: string; g?: unknown }
type Statue = 'lion' | 'owl' | 'queen' | 'deer'

const CSS = `
.sp-root { --awake: 0; --hall-a: #f6ead3; --hall-b: #d9bd8c; --floor: #8b6a43; --beam: rgba(255, 236, 170, .38); --ink: #4a3220; --stone: #f4efe6; --stone-d: #b9b0a2; }
.sp-root[data-theme="dark"] { --hall-a: #1c2050; --hall-b: #0b0d28; --floor: #171a3e; --beam: rgba(150, 255, 230, .22); --ink: #dfe6ff; --stone: #d8def0; --stone-d: #7e86a8; }
.sp-hall { position: absolute; inset: 0; background: radial-gradient(120% 90% at 50% 0%, var(--hall-a), var(--hall-b)); overflow: hidden; }
.sp-floor { position: absolute; inset: auto 0 0 0; height: 24%; background: linear-gradient(180deg, transparent, rgba(0,0,0,.16)), repeating-linear-gradient(90deg, var(--floor) 0 11%, color-mix(in oklab, var(--floor) 85%, #000) 11% 12%); opacity: .55; }
.sp-beam { position: absolute; left: 6%; top: -6%; width: 40%; height: 112%; background: conic-gradient(from 180deg at 50% 0%, transparent 168deg, var(--beam) 180deg, transparent 192deg); filter: blur(6px); opacity: calc(.45 + var(--awake) * .55); transform-origin: 50% 0; animation: sp-sway 9s ease-in-out infinite; pointer-events: none; }
.sp-mote { position: absolute; width: 4px; height: 4px; border-radius: 50%; background: var(--beam); animation: sp-mote 11s linear infinite; opacity: 0; }
.sp-statue { transform-origin: 50% 100%; transition: filter .9s ease; filter: saturate(calc(.12 + var(--awake) * 1.05)) brightness(calc(.82 + var(--awake) * .3)) drop-shadow(0 0 calc(var(--awake) * 22px) var(--accent)); }
.sp-statue[data-awake="1"] { animation: sp-breathe 4.2s ease-in-out infinite; }
.sp-statue[data-shiver="true"] { animation: sp-shiver .5s linear; }
.sp-cracks { opacity: calc(1 - var(--awake) * 1.4); transition: opacity .9s ease; }
.sp-eye { fill: var(--accent); opacity: calc(var(--awake) * var(--awake)); filter: drop-shadow(0 0 5px var(--accent)); transition: opacity .7s ease; }
.sp-aura { position: absolute; left: 50%; bottom: 14%; width: 92%; aspect-ratio: 1; translate: -50% 0; border-radius: 50%; background: radial-gradient(circle, var(--accent), transparent 62%); opacity: calc(var(--awake) * .55); transition: opacity .9s ease; pointer-events: none; }
.sp-ring { position: absolute; left: 50%; bottom: 30%; width: 30%; aspect-ratio: 1; translate: -50% 50%; border-radius: 50%; border: 3px solid var(--accent); opacity: 0; pointer-events: none; animation: sp-ring 1.6s ease-out forwards; }
.sp-slot { transition: transform .25s cubic-bezier(.3, 1.6, .5, 1), box-shadow .3s ease, background .3s ease; }
.sp-slot[data-state="now"] { animation: sp-pulse 1.3s ease-in-out infinite; }
.sp-slot[data-state="done"] { box-shadow: 0 0 14px 2px var(--accent); }
.sp-pad { touch-action: none; cursor: crosshair; user-select: none; background: radial-gradient(circle at 50% 40%, rgba(255,255,255,.55), rgba(255,255,255,.18)); border: 2px solid color-mix(in oklab, var(--accent) 60%, #fff); box-shadow: inset 0 0 22px rgba(255,255,255,.35), 0 0 0 1px rgba(0,0,0,.12), 0 8px 24px -8px rgba(0,0,0,.5); backdrop-filter: blur(2px); }
.sp-root[data-theme="dark"] .sp-pad { background: radial-gradient(circle at 50% 40%, rgba(160,200,255,.22), rgba(120,140,255,.07)); }
.sp-trail { filter: drop-shadow(0 0 5px var(--accent)); stroke-linecap: round; stroke-linejoin: round; }
.sp-key { transition: transform .15s ease, box-shadow .25s ease; }
@media (hover: hover) { .sp-key:not(:disabled):hover { transform: translateY(-2px); } }
.sp-key:not(:disabled):active { transform: scale(.94); }
.sp-key:focus-visible, .sp-pad:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
.sp-key[data-hot="true"] { box-shadow: 0 0 0 2px var(--accent), 0 0 16px var(--accent); }
@keyframes sp-sway { 0%, 100% { rotate: -2deg } 50% { rotate: 2.5deg } }
@keyframes sp-mote { 0% { translate: 0 20px; opacity: 0 } 15% { opacity: .8 } 100% { translate: 18px -140px; opacity: 0 } }
@keyframes sp-breathe { 0%, 100% { scale: 1 1 } 50% { scale: 1.015 1.03 } }
@keyframes sp-shiver { 0%, 100% { translate: 0 0 } 15% { translate: -5px 0 } 35% { translate: 5px 1px } 55% { translate: -4px 0 } 75% { translate: 3px 0 } }
@keyframes sp-pulse { 0%, 100% { transform: scale(1); box-shadow: 0 0 0 0 var(--accent) } 50% { transform: scale(1.12); box-shadow: 0 0 16px 3px var(--accent) } }
@keyframes sp-ring { 0% { scale: .3; opacity: .9 } 100% { scale: 3.4; opacity: 0 } }
@media (prefers-reduced-motion: reduce) { .sp-beam, .sp-mote, .sp-statue[data-awake="1"], .sp-slot[data-state="now"], .sp-ring, .sp-statue[data-shiver="true"] { animation: none !important; } .sp-statue, .sp-cracks, .sp-eye, .sp-aura { transition: none; } }
`

/** one rune as a tiny SVG (also the plinth inscription) */
export function RuneGlyph({ n, size = 36, stroke = 'currentColor', width = 8 }: { n: number; size?: number; stroke?: string; width?: number }) {
  const pts = RUNES[n]!.pts
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${(10 + x * 80).toFixed(1)} ${(10 + y * 80).toFixed(1)}`).join(' ')
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 100 100" className="shrink-0">
      <path d={d} fill="none" stroke={stroke} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** the marble statue: a papercut-cute silhouette per tale (cracks fade and eyes light as it wakes) */
function StatueArt({ kind, uid }: { kind: Statue; uid: string }) {
  const body = `url(#${uid}-m)`
  const edge = { stroke: 'rgba(60,50,40,.35)', strokeWidth: 2 }
  let art: ReactNode
  if (kind === 'lion')
    art = (<>
      <ellipse cx="108" cy="176" rx="58" ry="34" fill={body} {...edge} />
      <rect x="62" y="176" width="16" height="30" rx="7" fill={body} {...edge} /><rect x="134" y="176" width="16" height="30" rx="7" fill={body} {...edge} />
      <path d="M160 170 C 188 164 190 130 176 124" fill="none" stroke="#c8bfae" strokeWidth="9" strokeLinecap="round" /><circle cx="176" cy="122" r="9" fill={body} {...edge} />
      <circle cx="84" cy="118" r="50" fill="#d8cdb8" {...edge} />
      {Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return <circle key={i} cx={84 + Math.cos(a) * 46} cy={118 + Math.sin(a) * 46} r="13" fill="#d8cdb8" {...edge} /> })}
      <circle cx="84" cy="120" r="36" fill={body} {...edge} />
      <circle cx="58" cy="86" r="11" fill={body} {...edge} /><circle cx="110" cy="86" r="11" fill={body} {...edge} />
      <ellipse cx="84" cy="136" rx="14" ry="10" fill="#efe7da" {...edge} /><path d="M78 132 H90 L84 140 Z" fill="#9a8a78" />
      <circle className="sp-eye" cx="70" cy="112" r="6" /><circle className="sp-eye" cx="98" cy="112" r="6" />
    </>)
  else if (kind === 'owl')
    art = (<>
      <ellipse cx="100" cy="150" rx="56" ry="64" fill={body} {...edge} />
      <path d="M48 118 C 24 150 36 196 62 200 C 60 170 58 140 58 120 Z" fill="#d8cdb8" {...edge} /><path d="M152 118 C 176 150 164 196 138 200 C 140 170 142 140 142 120 Z" fill="#d8cdb8" {...edge} />
      <path d="M62 86 L52 52 L84 74 Z" fill={body} {...edge} /><path d="M138 86 L148 52 L116 74 Z" fill={body} {...edge} />
      <circle cx="76" cy="108" r="26" fill="#efe7da" {...edge} /><circle cx="124" cy="108" r="26" fill="#efe7da" {...edge} />
      <circle className="sp-eye" cx="76" cy="108" r="13" /><circle className="sp-eye" cx="124" cy="108" r="13" />
      <path d="M92 118 H108 L100 136 Z" fill="#a8977f" {...edge} />
      <path d="M72 164 q8 10 16 0 M92 176 q8 10 16 0 M112 164 q8 10 16 0" fill="none" stroke="#b9b0a2" strokeWidth="3" strokeLinecap="round" />
    </>)
  else if (kind === 'queen')
    art = (<>
      <path d="M100 96 C 70 110 40 186 28 208 L 172 208 C 160 186 130 110 100 96 Z" fill={body} {...edge} />
      <path d="M62 170 q38 22 76 0" fill="none" stroke="#b9b0a2" strokeWidth="3" /><path d="M48 196 q52 20 104 0" fill="none" stroke="#b9b0a2" strokeWidth="3" />
      <path d="M80 112 C 60 126 56 150 60 170 M120 112 C 140 126 144 150 140 170" fill="none" stroke="#d8cdb8" strokeWidth="14" strokeLinecap="round" />
      <circle cx="100" cy="74" r="24" fill={body} {...edge} />
      <path d="M72 58 L80 30 L90 50 L100 24 L110 50 L120 30 L128 58 Z" fill="#e6c76a" stroke="rgba(90,60,10,.45)" strokeWidth="2" strokeLinejoin="round" />
      <circle className="sp-eye" cx="91" cy="76" r="4.5" /><circle className="sp-eye" cx="109" cy="76" r="4.5" />
      <path d="M94 88 q6 5 12 0" fill="none" stroke="#9a8a78" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="100" cy="120" r="6" fill="#8fd3ff" opacity=".8" />
    </>)
  else
    art = (<>
      <ellipse cx="100" cy="164" rx="52" ry="34" fill={body} {...edge} />
      {[64, 84, 118, 138].map((x) => <rect key={x} x={x - 6} y="170" width="12" height="38" rx="5" fill={body} {...edge} />)}
      <path d="M128 150 C 140 110 140 92 134 70" fill="none" stroke="#d8cdb8" strokeWidth="26" strokeLinecap="round" />
      <ellipse cx="134" cy="64" rx="24" ry="19" fill={body} {...edge} /><ellipse cx="156" cy="72" rx="12" ry="9" fill="#efe7da" {...edge} />
      <path d="M122 50 L108 22 M122 50 L132 18 M108 22 L98 14 M108 22 L114 12 M132 18 L142 10 M132 18 L124 8" fill="none" stroke="#a8977f" strokeWidth="5" strokeLinecap="round" />
      <ellipse cx="116" cy="62" rx="9" ry="6" fill="#d8cdb8" {...edge} />
      <circle className="sp-eye" cx="138" cy="58" r="5" />
      <circle cx="160" cy="70" r="3" fill="#6a5a48" />
    </>)
  return (
    <svg viewBox="0 0 210 240" className="h-full w-full overflow-visible" aria-hidden>
      <defs>
        <radialGradient id={`${uid}-m`} cx="38%" cy="30%" r="80%"><stop offset="0%" stopColor="var(--stone)" /><stop offset="100%" stopColor="var(--stone-d)" /></radialGradient>
      </defs>
      {art}
      <g className="sp-cracks" fill="none" stroke="rgba(40,30,20,.55)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M96 90 l8 14 l-8 10 l9 14 l-5 12" /><path d="M64 150 l12 6 l-2 12 l12 6" /><path d="M128 126 l-10 10 l6 10" />
      </g>
    </svg>
  )
}

export function SpellEngine(props: EngineProps<'spell'> & { variant: 'glow' | 'paper' }) {
  const t = useT()
  const { activity, me, present, shared, patchShared, submit, busy, lastResult, perks, theme, accent, variant } = props
  const { statue, statueName, length: L } = activity.data
  const festive = FESTIVE[theme]
  const dark = theme === 'dark'
  const paper = variant === 'paper'

  const [state, setPending] = useOptimisticShared(shared as Record<string, unknown>)
  const attempt = readNum(state['spell:attempt'])
  const opened = readNum((state._srv as { opened?: unknown } | undefined)?.opened)
  const spell = useMemo(() => spellFor(activity.id, Math.max(0, attempt), opened, L), [activity.id, attempt, opened, L])
  const castOf = useCallback((i: number) => state[`spell:c:${attempt}:${i}`] as Cast | undefined, [state, attempt])
  const idx = useMemo(() => { let i = 0; while (i < L && castOf(i)?.n === spell[i]) i++; return i }, [L, castOf, spell])
  const fizzTotal = useMemo(() => Object.entries(state).reduce((s, [k, v]) => (k.startsWith(`spell:fz:${attempt}:`) ? s + Math.max(0, readNum(v)) : s), 0), [state, attempt])
  const myFizz = readNum(state[`spell:fz:${attempt}:${me}`])
  const collapsed = attempt > 0 && fizzTotal >= MAX_FIZZLES
  const won = attempt > 0 && !collapsed && idx >= L
  const ended = won || collapsed
  const playing = attempt > 0 && !ended
  const awake = won ? 1 : idx / L
  const score = Math.max(50, L * 100 + 50 - fizzTotal * 40)
  const rune = spell[idx] ?? 0
  const runeName = t(`game.spell.rune.${RUNE_NAMES[rune]!}` as DictKey)

  const uid = useMemo(() => `sp${Math.random().toString(36).slice(2, 7)}`, [])
  const later = useTimeouts()
  const stageRef = useRef<HTMLDivElement>(null)
  const statueRef = useRef<HTMLDivElement>(null)
  const padRef = useRef<SVGSVGElement>(null)
  const lastCast = useRef(0)
  const myCasts = useRef<Set<string>>(new Set())
  const [shiver, setShiver] = useState(0)
  const [rings, setRings] = useState(0)
  const [trail, setTrail] = useState('')
  const [popup, setPopup] = useState({ text: '', color: accent, k: 0 })
  const [live, setLive] = useState('')
  const [fizzNote, setFizzNote] = useState(false)
  const stroke = useRef<Pt[] | null>(null)
  const coarse = useMemo(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches, [])
  const say = useCallback((text: string, color = accent) => setPopup((p) => ({ text, color, k: p.k + 1 })), [accent])

  // ---- reactions to the shared state (everyone sees every cast, fizzle and the awakening)
  const seenIdx = useRef({ attempt: -1, idx: 0 })
  useEffect(() => {
    const prev = seenIdx.current
    if (prev.attempt !== attempt) { seenIdx.current = { attempt, idx }; return }
    if (idx > prev.idx) {
      const i = idx - 1, c = castOf(i)
      sfx.note(RUNE_COUNT - 1 - (c?.n ?? 0) + (dark ? 0 : 1), dark ? 'chimes' : 'bells', 0.9)
      burst(stageRef.current?.querySelector<HTMLElement>(`[data-slot="${i}"]`), { count: 9, spread: 52, colors: [accent, '#fff', festive[(c?.n ?? 0) % festive.length]!], glyphs: ['✦', '✧', '❄'] })
      bounce(statueRef.current, 0.6)
      if (c && c.by !== me) { say(t('game.spell.friendCast', { name: c.by }), userColor(c.by)); setLive(t('game.spell.friendCast', { name: c.by })) }
      else if (!won) { say(t('game.spell.glows'), accent); setLive(t('game.spell.runes', { done: idx, total: L })) }
    }
    seenIdx.current = { attempt, idx }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, attempt])

  const seenFizz = useRef({ attempt: -1, n: 0 })
  useEffect(() => {
    const prev = seenFizz.current
    if (prev.attempt === attempt && fizzTotal > prev.n) {
      setShiver((k) => k + 1)
      sfx.play('fail', { volume: 0.5 })
      nudge(statueRef.current, 1.4)
    }
    seenFizz.current = { attempt, n: fizzTotal }
  }, [fizzTotal, attempt])

  const announced = useRef('')
  const submitOnce = useSubmitOnce(submit)
  useEffect(() => {
    if (!ended) return
    const key = `${attempt}:${won ? 'w' : 'c'}`
    if (announced.current === key) return
    announced.current = key
    if (won) {
      sfx.play('spell')
      setRings((k) => k + 1)
      setLive(t('game.spell.awake'))
      say(t('game.spell.awake'), accent)
      celebrate(stageRef.current, undefined, { ms: 0, sound: null, colors: [accent, '#fff', ...festive.slice(0, 4)] })
      for (let k = 0; k < 4; k++) later(() => burst(statueRef.current, { count: 14, spread: 90 + k * 20, colors: [accent, '#fff', '#ffe08a', ...festive.slice(0, 2)], glyphs: ['✦', '✧', '❄', '★'] }), 250 + k * 320)
      if (myCasts.current.has(`spell:c:${attempt}:${L - 1}`)) later(() => submitOnce(`spell:${attempt}`, { success: true, score }), 1600)
    } else {
      sfx.play('fail', { volume: 0.7 })
      setLive(t('game.spell.collapsed'))
      say(t('game.spell.collapsed'), '#e0524f')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended, won, attempt])

  useWinFallback({ won, attemptKey: `spell:${attempt}`, payload: () => ({ success: true, score }), me, present, busy, lastResult, submitOnce })

  // ---- casting
  const fizzle = useCallback(() => {
    if (!playing) return
    const patch = { [`spell:fz:${attempt}:${me}`]: myFizz + 1 }
    setPending((p) => ({ ...p, ...patch }))
    patchShared(patch)
    setFizzNote(true)
    say(t('game.spell.fizzle'), '#e0524f')
    setLive(t('game.spell.fizzle'))
    later(() => setFizzNote(false), 2600)
  }, [playing, attempt, me, myFizz, setPending, patchShared, say, t, later])

  const cast = useCallback((n: number, g?: Pt[]) => {
    if (!playing || idx >= L) return
    const now = performance.now()
    if (now - lastCast.current < CAST_GAP_MS) { say(t('game.spell.tooSoon'), accent); return }
    if (n !== spell[idx]) { fizzle(); return }
    lastCast.current = now
    const key = `spell:c:${attempt}:${idx}`
    const patch = { [key]: (g ? { n, by: me, g } : { n, by: me }) satisfies Cast }
    myCasts.current.add(key)
    setPending((p) => ({ ...p, ...patch }))
    patchShared(patch)
  }, [playing, idx, L, spell, attempt, me, setPending, patchShared, fizzle, say, t, accent])

  const start = useCallback(() => {
    sfx.unlock()
    sfx.play('magic')
    lastCast.current = 0
    const patch = { 'spell:attempt': attempt + 1 }
    setPending(patch)
    patchShared(patch)
  }, [attempt, setPending, patchShared])

  useKeys((k) => {
    const n = Number(k)
    if (n >= 1 && n <= RUNE_COUNT) cast(n - 1) // tap-style cast: the number key names the rune
  })

  // ---- drawing on the glass
  const at = (e: React.PointerEvent): Pt => {
    const r = padRef.current!.getBoundingClientRect()
    return [Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100)), Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height) * 100))]
  }
  const down = (e: React.PointerEvent) => {
    if (!playing) return
    sfx.unlock()
    ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
    stroke.current = [at(e)]
    setTrail(`M${stroke.current[0]![0].toFixed(1)} ${stroke.current[0]![1].toFixed(1)}`)
  }
  const move = (e: React.PointerEvent) => {
    const s = stroke.current
    if (!s) return
    const p = at(e), l = s[s.length - 1]!
    if (Math.hypot(p[0] - l[0], p[1] - l[1]) < 1.2) return
    s.push(p)
    setTrail((d) => `${d} L${p[0].toFixed(1)} ${p[1].toFixed(1)}`)
  }
  const up = () => {
    const s = stroke.current
    stroke.current = null
    later(() => setTrail(''), 260)
    if (!s || !playing) return
    if (s.length < 4 || pathLen(s) < 20) { say(t('game.spell.tooSmall'), accent); return }
    const step = Math.max(1, Math.ceil(s.length / 48))
    const g: Pt[] = []
    for (let i = 0; i < s.length; i += step) g.push([Math.round(s[i]![0]), Math.round(s[i]![1])])
    const last = s[s.length - 1]!
    if (g.length > 48) g.length = 48
    g[g.length - 1] = [Math.round(last[0]), Math.round(last[1])]
    const clean = cleanStroke(g)
    if (clean && glyphMatches(clean, rune)) cast(rune, clean)
    else fizzle()
  }

  const hint = !playing ? '' : t(paper || coarse ? 'game.spell.hintTap' : 'game.spell.hintDraw', { rune: runeName })
  const stateWord = won ? t('game.spell.stateAwake') : collapsed ? t('game.spell.stateCracked') : t('game.spell.stateDormant', { done: idx, total: L })

  return (
    <div ref={stageRef} className="sp-root absolute inset-0" data-theme={theme} style={{ ...cssVars({ '--awake': String(awake), '--accent': accent }), color: 'var(--ink)' }}>
      <style href="frostbound-spell" precedence="medium">{CSS}</style>
      <div aria-hidden className="sp-hall">
        <div className="sp-beam" />
        <div className="sp-floor" />
        {Array.from({ length: 9 }, (_, i) => <span key={i} className="sp-mote" style={{ left: `${8 + i * 5}%`, bottom: `${22 + (i % 3) * 6}%`, animationDelay: `${-i * 1.3}s` }} />)}
        <div className="absolute inset-y-0 left-[3%] w-[5%] opacity-40" style={{ background: 'linear-gradient(90deg, rgba(0,0,0,.18), rgba(255,255,255,.25), rgba(0,0,0,.18))' }} />
        <div className="absolute inset-y-0 right-[3%] w-[5%] opacity-40" style={{ background: 'linear-gradient(90deg, rgba(0,0,0,.18), rgba(255,255,255,.25), rgba(0,0,0,.18))' }} />
      </div>
      <ActionFrame
        hud={<>
          <PaperChip label={t('game.spell.chip')} value={t('game.spell.runes', { done: idx, total: L })} accent={accent} />
          <PaperChip label={t('game.spell.fizzles', { n: Math.min(fizzTotal, MAX_FIZZLES), max: MAX_FIZZLES })} value={Array.from({ length: MAX_FIZZLES }, (_, i) => (i < fizzTotal ? '✖' : '○')).join(' ')} pulse={fizzNote} />
          {perks.double && <PaperChip label={t('paper.scoreX2')} value={score * 2} accent={accent} />}
        </>}
        bottom={hint ? (
          <div key={hint} className="pp-card pointer-events-auto animate-pop rounded-full! px-4 py-1.5 text-sm font-bold phone-l:px-3 phone-l:py-1 phone-l:text-xs" style={{ boxShadow: `0 0 0 2px ${accent}66, 0 0 22px -4px ${accent}, 0 10px 20px -10px rgba(0,0,0,.6)` }}>
            {hint}{!coarse && <span className="ml-2 text-xs opacity-70">{t('game.spell.keys')}</span>}
          </div>
        ) : null}
        overlay={attempt <= 0 && !lastResult?.ok ? (
          <IntroCard theme={theme} accent={accent} title={t('game.spell.title')} cta={t('game.spell.cta')}
            lines={[t('game.spell.intro1'), t('game.spell.intro2'), t('game.spell.intro3'), t('game.spell.intro4')].slice(0, paper || coarse ? 3 : 4)} onStart={start} />
        ) : won || lastResult?.ok ? (
          <ResultLayer theme={theme} accent={accent} ended={won} localWin={won} busy={busy} lastResult={lastResult} score={score} doubled={perks.double} />
        ) : collapsed ? (
          <Card accent={accent} shake>
            <div aria-hidden className="text-3xl phone-l:text-2xl">🕯️</div>
            <div className="mt-1 font-display text-2xl leading-tight phone-l:text-xl">{t('game.spell.collapsed')}</div>
            <div className="mt-2 text-sm opacity-80 phone-l:text-xs">{t('game.spell.collapsedDetail')}</div>
            <div className="mt-4 phone-l:mt-2"><GlassButton big accent={accent} onClick={start}>{t('game.spell.fresh')}</GlassButton></div>
          </Card>
        ) : null}
      >
        <div className="absolute inset-x-2 top-[5.5rem] bottom-12 flex items-stretch justify-center gap-3 phone-l:top-11 phone-l:bottom-9 phone-l:gap-2">
          {/* the statue on its plinth, runes inscribed below */}
          <div className="relative flex min-w-0 flex-1 flex-col items-center justify-end">
            <div className="relative min-h-0 w-full max-w-[17rem] flex-1">
              <div className="sp-aura" aria-hidden />
              {rings > 0 && <span key={rings} className="sp-ring" aria-hidden />}
              <div ref={statueRef} role="img" aria-label={t('game.spell.statueLabel', { name: statueName, state: stateWord })} className="sp-statue absolute inset-x-[8%] bottom-0 top-0" data-awake={won ? 1 : 0} data-shiver={shiver > 0} key={`s${shiver}`}>
                <StatueArt kind={statue} uid={uid} />
              </div>
            </div>
            <div className="relative -mt-1 flex w-[88%] max-w-[17rem] items-center justify-center gap-1.5 rounded-t-md px-2 py-1.5 phone-l:gap-1 phone-l:py-1" style={{ background: 'linear-gradient(180deg, var(--stone), var(--stone-d))', boxShadow: '0 6px 0 rgba(0,0,0,.18), inset 0 2px 0 rgba(255,255,255,.5)' }}>
              <ol className="flex items-center justify-center gap-1.5" aria-label={t('game.spell.runes', { done: idx, total: L })}>
                {spell.map((n, i) => {
                  const st = i < idx || won ? 'done' : i === idx && playing ? 'now' : 'wait'
                  return (
                    <li key={`${attempt}:${i}`} data-slot={i} data-state={st} className="sp-slot grid size-9 place-items-center rounded-full phone-l:size-7"
                      aria-label={`${t('game.spell.runeLabel', { n: i + 1, name: t(`game.spell.rune.${RUNE_NAMES[n]!}` as DictKey) })}${st === 'done' ? ' ✓' : ''}`}
                      style={{ background: st === 'done' ? accent : 'rgba(20,16,30,.55)', color: st === 'done' ? '#fff' : accent, opacity: attempt <= 0 ? 0.35 : 1 }}>
                      {attempt > 0 ? <RuneGlyph n={n} size={22} width={9} /> : <span aria-hidden>·</span>}
                    </li>
                  )
                })}
              </ol>
            </div>
          </div>
          {/* the drawing glass + the six runes */}
          {attempt > 0 && (
            <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-2 phone-l:gap-1">
              {!paper && (
                <svg ref={padRef} viewBox="0 0 100 100" tabIndex={0} aria-label={t('game.spell.padLabel')} className="sp-pad aspect-square min-h-0 w-full max-w-[15rem] flex-1 rounded-2xl phone-l:max-h-[9rem] phone-l:max-w-[9rem]"
                  style={{ opacity: playing ? 1 : 0.5 }}
                  onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
                  {playing && <g opacity=".28" transform="translate(14 14) scale(.72)"><path d={RUNES[rune]!.pts.map(([x, y], i) => `${i ? 'L' : 'M'}${(x * 100).toFixed(1)} ${(y * 100).toFixed(1)}`).join(' ')} fill="none" stroke={accent} strokeWidth="4" strokeDasharray="1 7" strokeLinecap="round" /></g>}
                  <path className="sp-trail" d={trail} fill="none" stroke={accent} strokeWidth="3.4" />
                </svg>
              )}
              <div className="flex flex-wrap justify-center gap-1.5 phone-l:gap-1" role="group" aria-label={t('game.spell.hintTap', { rune: runeName })}>
                {Array.from({ length: RUNE_COUNT }, (_, n) => (
                  <button key={n} type="button" disabled={!playing} onClick={() => cast(n)} data-hot={playing && n === rune && paper}
                    aria-label={t('game.spell.runeLabel', { n: n + 1, name: t(`game.spell.rune.${RUNE_NAMES[n]!}` as DictKey) })}
                    className={`sp-key relative grid place-items-center rounded-xl border-2 ${paper ? 'size-14 phone-l:size-11' : 'size-11 phone-l:size-9'}`}
                    style={{ background: 'color-mix(in oklab, var(--stone) 80%, transparent)', borderColor: `color-mix(in oklab, ${accent} 55%, transparent)`, color: dark ? '#e8ecff' : '#4a3220' }}>
                    <RuneGlyph n={n} size={paper ? 34 : 26} width={9} />
                    {!coarse && <span className="fb-key absolute -top-1.5 -right-1.5">{n + 1}</span>}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </ActionFrame>
      <Popup text={popup.text} color={popup.color} k={popup.k} />
      {fizzNote && playing && (
        <div className="pointer-events-none absolute inset-x-0 bottom-14 z-10 flex justify-center phone-l:bottom-9">
          <div className="max-w-[80%] rounded-full px-4 py-1.5 text-center text-xs font-bold text-white shadow-lg" style={{ background: 'rgba(120,40,40,.82)' }}>{t('game.spell.fizzleDetail')}</div>
        </div>
      )}
      <div className="sr-only" role="status" aria-live="polite">{live}</div>
    </div>
  )
}

export const SpellGame = (props: EngineProps<'spell'>) => <SpellEngine {...props} variant="glow" />
