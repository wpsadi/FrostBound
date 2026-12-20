'use client'
/**
 * Sketch, paper edition: a sheet of drawing paper pinned to the board with brass pins and washi tape,
 * a cut-paper owl critic on a twig (he blinks, droops on a miss and dances on a win), and charcoal on a plain 2D canvas.
 * Same shared keys as the 3D SketchGame — `stroke:<user>:<n>` ({c,w,p,t}, 0–1000 coords), `sketchStart`,
 * `sketchSecs`, `feat:<i>` — and the same 256×256 PNG `submit({ answer: { image } })`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
import type { EngineProps } from '@/components/games/types'
import { sfx } from '@/lib/audio/sfx'
import { prefersReducedMotion } from '@/components/ui/a11y'
import { BigButton, PlayerDot, PresenceRow, ResultBanner } from '../ui/PuzzleKit'
import { CandleTimer, cssVars } from '../ui/Materials'
import { playerColor, useVerdict } from '../ui/puzzleUtils'
import { bounce, good, oops } from '../ui/juice'
import { PaperStage } from './PaperKit'
import { useT } from '@/lib/i18n/client'

type Stroke = { c: string; w: number; p: number[]; t: number }
// must match SketchGame: strokes from 3D players render identically here (and vice versa)
const RES = 512
const PAPER = '#fffaf0'
const COLORS = ['#1d1d1f', '#c0392b', '#e67e22', '#f1c40f', '#27ae60', '#2e86de', '#8e44ad', '#8b5a2b', '#ffffff']
const SIZES = [4, 9, 18]
const BASE_SECONDS = 60

const CSS = `
.pp-owl { transform-origin: 50% 100%; animation: pp-owl-sway 4s ease-in-out infinite; }
.pp-owl[data-mood="happy"] { animation: pp-owl-dance 0.5s ease-in-out infinite alternate; }
.pp-owl[data-mood="sad"] { animation: none; translate: 0 4px; rotate: -4deg; }
.pp-lids { transform-box: fill-box; transform-origin: 50% 0; animation: pp-blink 5s steps(1) infinite; }
.pp-owl[data-mood="sad"] .pp-lids { animation: none; scale: 1 0.55; }
@keyframes pp-owl-sway { 0%, 100% { rotate: -3deg } 50% { rotate: 3deg } }
@keyframes pp-owl-dance { from { rotate: -8deg; translate: 0 0 } to { rotate: 8deg; translate: 0 -8px } }
@keyframes pp-blink { 0%, 95% { scale: 1 0 } 96%, 100% { scale: 1 1 } }
.pp-pin { position: absolute; width: 14px; height: 14px; border-radius: 50%; z-index: 2;
  background: radial-gradient(circle at 35% 30%, #fff6d8 0 18%, #e5b454 40%, #8a5b16 100%); box-shadow: 0 2px 2px rgba(40, 20, 5, 0.55); }
.pp-tape { position: absolute; width: 58px; height: 16px; z-index: 2; opacity: 0.85;
  background: repeating-linear-gradient(45deg, rgba(255, 214, 138, 0.8) 0 5px, rgba(255, 236, 200, 0.8) 5px 10px); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2); }
`

function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke) {
  const p = s.p
  if (p.length < 2) return
  ctx.strokeStyle = s.c === 'eraser' ? PAPER : s.c
  ctx.fillStyle = ctx.strokeStyle
  ctx.lineWidth = s.w
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const k = RES / 1000
  if (p.length === 2) {
    ctx.beginPath()
    ctx.arc(p[0] * k, p[1] * k, s.w / 2, 0, Math.PI * 2)
    ctx.fill()
    return
  }
  ctx.beginPath()
  ctx.moveTo(p[0] * k, p[1] * k)
  for (let i = 2; i < p.length - 2; i += 2) {
    const mx = ((p[i] + p[i + 2]) / 2) * k
    const my = ((p[i + 1] + p[i + 3]) / 2) * k
    ctx.quadraticCurveTo(p[i] * k, p[i + 1] * k, mx, my)
  }
  ctx.lineTo(p[p.length - 2] * k, p[p.length - 1] * k)
  ctx.stroke()
}

/** cut-paper owl critic with a beret, on a twig */
function PaperOwl({ mood, line, accent }: { mood: 'idle' | 'happy' | 'sad'; line: string; accent: string }) {
  return (
    <div className="flex flex-col items-center" aria-live="polite">
      <div className="pp-card pp-pop mb-1 max-w-48 px-2.5 py-1 text-center font-display text-sm leading-snug italic phone-l:max-w-36 phone-l:text-xs" key={line}>{line}</div>
      <svg width="74" height="92" viewBox="0 0 74 92" className="pp-owl drop-shadow-[0_3px_2px_rgba(40,20,5,0.4)]" data-mood={mood} aria-hidden>
        <ellipse cx="37" cy="52" rx="22" ry="27" fill="#8b6a4a" />
        <ellipse cx="37" cy="58" rx="14" ry="17" fill="#e8d6b8" />
        <path d="M17 30 L22 16 L28 28 Z M57 30 L52 16 L46 28 Z" fill="#8b6a4a" />
        <ellipse cx="44" cy="20" rx="14" ry="5" fill={accent} transform="rotate(-14 44 20)" />
        <circle cx="28" cy="38" r="8" fill="#fff6d0" />
        <circle cx="46" cy="38" r="8" fill="#fff6d0" />
        <circle cx="28" cy="39" r="3.4" fill="#111" />
        <circle cx="46" cy="39" r="3.4" fill="#111" />
        <g className="pp-lids"><rect x="19" y="30" width="18" height="9" rx="3" fill="#6e5236" /><rect x="37" y="30" width="18" height="9" rx="3" fill="#6e5236" /></g>
        <path d="M34 45 L40 45 L37 51 Z" fill="#e0a030" />
        <rect x="4" y="79" width="66" height="5" rx="2.5" fill="#5d3a22" />
        <path d="M28 78 l-3 4 M31 78 v5 M43 78 v5 M46 78 l3 4" stroke="#e0a030" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </div>
  )
}

export function SketchPaper(props: EngineProps<'sketch'>) {
  const t = useT()
  const { activity, me, present, shared, patchShared, submit, busy, lastResult, theme, accent, perks } = props
  const d = activity.data
  const { win, fail, solved } = useVerdict(lastResult, busy)
  const mySeconds = useMemo(() => {
    const coarse = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches
    return Math.round(BASE_SECONDS * (perks.scout ? 1.2 : 1) * (coarse ? 1.5 : 1))
  }, [perks.scout])
  const sharedSecs = shared.sketchSecs
  const seconds = typeof sharedSecs === 'number' && sharedSecs > 0 ? sharedSecs : mySeconds

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const [color, setColor] = useState(COLORS[0])
  const [size, setSize] = useState(SIZES[1])
  const drawing = useRef<{ key: string; stroke: Stroke; lastSent: number } | null>(null)
  const myCount = useRef(0)

  const strokes = useMemo(() => {
    const out: { key: string; by: string; s: Stroke }[] = []
    for (const [k, v] of Object.entries(shared)) {
      if (!k.startsWith('stroke:') || !v || typeof v !== 'object') continue
      const s = v as Stroke
      if (!Array.isArray(s.p)) continue
      out.push({ key: k, by: k.split(':')[1] ?? '', s })
    }
    return out.sort((a, b) => a.s.t - b.s.t)
  }, [shared])

  useEffect(() => {
    for (const st of strokes) if (st.by === me) myCount.current = Math.max(myCount.current, Number(st.key.split(':')[2] ?? 0) + 1)
  }, [strokes, me])

  const start = typeof shared.sketchStart === 'number' ? (shared.sketchStart as number) : 0
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!start) return
    const id = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(id)
  }, [start])
  const left = start ? Math.max(0, seconds - (now - start) / 1000) : seconds
  const running = !!start && left > 0
  const timeUp = !!start && left <= 0
  const lastTick = useRef(99)
  useEffect(() => {
    const s = Math.ceil(left)
    if (running && s <= 10 && s !== lastTick.current) sfx.play('tick', { pitch: 1 + (10 - s) * 0.05 })
    if (timeUp && lastTick.current !== 0) sfx.play('bell')
    lastTick.current = timeUp ? 0 : s
  }, [left, running, timeUp])

  const redraw = useCallback(() => {
    const c = canvasRef.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    ctx.fillStyle = PAPER
    ctx.fillRect(0, 0, RES, RES)
    for (const st of strokes) if (st.key !== drawing.current?.key) drawStroke(ctx, st.s)
    if (drawing.current) drawStroke(ctx, drawing.current.stroke)
  }, [strokes])
  useEffect(() => redraw(), [redraw])

  const toPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return [Math.round(((e.clientX - r.left) / r.width) * 1000), Math.round(((e.clientY - r.top) / r.height) * 1000)] as const
  }
  const clamp1k = (v: number) => (v < 0 ? 0 : v > 1000 ? 1000 : v)
  const canDraw = running && !solved && !busy

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDraw) {
      if (start && !solved) oops(frameRef.current, { amount: 0.6 })
      return
    }
    const used = strokes.reduce((n, st) => n + st.s.p.length, 0)
    if (used > 22000 || strokes.length > 420) {
      oops(frameRef.current, { sound: 'fail', volume: 0.5 })
      useGame.getState().toast(t('game.sketch.full'), 'bad')
      return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    const [x, y] = toPoint(e)
    const key = `stroke:${me}:${myCount.current++}`
    drawing.current = { key, stroke: { c: color, w: size, p: [x, y], t: Date.now() }, lastSent: 0 }
    sfx.play('pop', { volume: 0.25 })
    redraw()
  }
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const dr = drawing.current
    if (!dr) return
    const r = e.currentTarget.getBoundingClientRect()
    const native = e.nativeEvent
    const evs = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : null
    const n = evs && evs.length ? evs.length : 1
    let added = 0
    let x = 0
    let y = 0
    for (let k = 0; k < n; k++) {
      const ev = evs && evs.length ? evs[k] : native
      x = clamp1k(Math.round(((ev.clientX - r.left) / r.width) * 1000))
      y = clamp1k(Math.round(((ev.clientY - r.top) / r.height) * 1000))
      const q = dr.stroke.p
      if ((q[q.length - 2] - x) ** 2 + (q[q.length - 1] - y) ** 2 < 36) continue
      q.push(x, y)
      added++
    }
    if (!added) return
    const p = dr.stroke.p
    if (p.length >= 240) {
      patchShared({ [dr.key]: { ...dr.stroke, p: p.slice() } })
      dr.key = `stroke:${me}:${myCount.current++}`
      dr.stroke = { ...dr.stroke, p: [x, y], t: Date.now() }
      dr.lastSent = Date.now()
      return
    }
    const ctx = canvasRef.current?.getContext('2d')
    if (ctx) drawStroke(ctx, { ...dr.stroke, p: p.slice(-(added * 2 + 4)) })
    if (Date.now() - dr.lastSent > 220) {
      dr.lastSent = Date.now()
      patchShared({ [dr.key]: { ...dr.stroke, p: p.slice() } })
    }
  }
  const onUp = () => {
    const dr = drawing.current
    if (!dr) return
    drawing.current = null
    sfx.play('type', { volume: 0.35, pitch: 0.8 + Math.min(0.6, dr.stroke.p.length / 400) })
    patchShared({ [dr.key]: { ...dr.stroke, p: dr.stroke.p.slice() } })
  }

  const undo = () => {
    const mine = strokes.filter((s) => s.by === me)
    const last = mine[mine.length - 1]
    if (!last) return
    sfx.play('whoosh')
    bounce(frameRef.current, 0.25)
    patchShared({ [last.key]: null })
  }
  const clearAll = () => {
    const patch: Record<string, unknown> = { sketchStart: Date.now(), sketchSecs: mySeconds }
    strokes.forEach((s) => (patch[s.key] = null))
    sfx.play('whoosh')
    patchShared(patch)
  }
  const begin = () => {
    sfx.play('bell')
    good(frameRef.current, { sound: null, count: 14, spread: 120, size: 18, glyphs: ['🎨', '✦', '❄', '🖌️'], bounce: 0.3 })
    patchShared({ sketchStart: Date.now(), sketchSecs: mySeconds })
  }

  const doSubmit = () => {
    const c = canvasRef.current
    if (!c || busy || solved || !strokes.length) return
    const out = document.createElement('canvas')
    out.width = 256
    out.height = 256
    const ctx = out.getContext('2d')
    if (!ctx) return
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(c, 0, 0, 256, 256)
    sfx.play('magic')
    submit({ answer: { image: out.toDataURL('image/png') } })
  }

  const ticked = (i: number) => shared[`feat:${i}`] === true
  const artists = [...new Set(strokes.map((s) => s.by))]
  const owlLine = busy
    ? t('game.sketch.owlBusyS')
    : lastResult
      ? (lastResult.feedback || lastResult.message).slice(0, 140)
      : timeUp
        ? t('game.sketch.owlTimeS')
        : running
          ? t('game.sketch.owlDrawS', { what: d.subject })
          : t('game.sketch.owlIdleS')
  const owlMood: 'idle' | 'happy' | 'sad' = lastResult && !busy ? (lastResult.ok ? 'happy' : 'sad') : 'idle'
  const calm = useMemo(() => prefersReducedMotion(), [])
  const pct = left / seconds

  return (
    <PaperStage theme={theme} accent={accent} win={win} fail={fail}>
      <style href="frostbound-paper-sketch" precedence="medium">{CSS}</style>
      <div className="pp-scroll absolute inset-0 flex flex-col items-center gap-2 overflow-y-auto px-3 pt-12 pb-3 md:flex-row md:items-start md:justify-center phone-l:flex-row phone-l:items-stretch phone-l:justify-center phone-l:overflow-hidden phone-l:p-2 phone-l:pt-7">
        {/* brief + owl */}
        <div className="flex w-full shrink-0 flex-col items-center gap-2 md:w-60 phone-l:w-36 phone-l:min-h-0">
          <div className="pp-card pp-scroll fb-tag w-full px-4 py-3 phone-l:max-h-full phone-l:overflow-y-auto phone-l:px-3 phone-l:py-2">
            <p className="text-xs font-black tracking-widest uppercase opacity-60 phone-l:text-[10px]">{t('game.sketch.draw')}</p>
            <p className="font-display text-2xl leading-tight phone-l:text-lg">{d.subject}</p>
            <ul className="mt-2 space-y-1 text-sm phone-l:mt-1 phone-l:space-y-0 phone-l:text-xs">
              {d.features.map((f, i) => (
                <li key={i}>
                  <button
                    className="flex w-full touch-manipulation items-start gap-2 rounded-lg px-1 py-0.5 text-left hover:bg-[rgb(120_80_30/0.1)] [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:items-center"
                    onClick={(e) => {
                      if (ticked(i)) sfx.play('click')
                      else good(e.currentTarget.querySelector('span'), { sound: 'coin', volume: 0.6, count: 7, glyphs: ['✓', '✦', '❄'], colors: ['#2f7a4a', '#ffd68a', '#ffffff'] })
                      patchShared({ [`feat:${i}`]: !ticked(i) })
                    }}
                  >
                    <span aria-hidden className={`pp-dash mt-0.5 flex size-4 shrink-0 items-center justify-center text-[13px] leading-none font-black ${ticked(i) ? 'animate-pop text-[#2f7a4a]' : ''}`}>{ticked(i) ? '✓' : ''}</span>
                    <span className={ticked(i) ? 'line-through opacity-60' : ''}>{f}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-1.5 text-[11px] leading-tight font-bold opacity-65">✏️ One shared page. Tick each feature.</p>
            <div className="mt-2 hidden md:block"><PresenceRow present={present} me={me} /></div>
          </div>
          <div className="hidden md:block">
            <PaperOwl mood={calm && owlMood === 'happy' ? 'idle' : owlMood} line={owlLine} accent={accent} />
          </div>
        </div>

        {/* the pinned sheet */}
        <div className="flex flex-col items-center gap-2 phone-l:relative phone-l:h-full phone-l:min-h-0 phone-l:min-w-0 phone-l:flex-1 phone-l:justify-center phone-l:[container-type:size]">
          <div ref={frameRef} className="pp-card relative p-3 phone-l:p-1.5" style={{ rotate: '-0.6deg' }}>
            <span aria-hidden className="pp-pin left-2 top-2" />
            <span aria-hidden className="pp-pin right-2 top-2" />
            <span aria-hidden className="pp-tape -bottom-1 left-6 -rotate-6" />
            <span aria-hidden className="pp-tape -right-3 -bottom-1 rotate-12" />
            <canvas
              ref={canvasRef}
              width={RES}
              height={RES}
              aria-label={t('game.sketch.paper')}
              className={`block aspect-square w-[min(78vw,42vh)] touch-none rounded-[3px_5px_4px_6px] shadow-[inset_0_0_0_1px_rgb(120_80_30/0.25),0_1px_3px_rgb(40_20_5/0.3)] phone-l:size-[calc(min(100cqw,100cqh)-16px)] ${canDraw ? 'cursor-crosshair' : 'cursor-not-allowed'}`}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
            />
            {!start && (
              <div className="absolute inset-3 flex flex-col items-center justify-center gap-3 rounded-[3px_5px_4px_6px] bg-[rgb(60_35_15/0.38)] text-white phone-l:inset-1.5 phone-l:gap-1.5">
                <p className="px-6 text-center font-display text-xl [text-shadow:0_2px_6px_rgb(0_0_0/0.6)] phone-l:px-2 phone-l:text-sm">{seconds}s · one shared page</p>
                <BigButton accent={accent} onClick={begin}>{t('game.sketch.start')}</BigButton>
              </div>
            )}
            {start > 0 && (
              <span className={`absolute top-0 left-0 z-10 hidden -translate-x-1/4 -translate-y-1/4 rounded-full px-2 py-0.5 text-sm font-black tabular-nums shadow-md phone-l:block ${running && left < 10 ? 'fb-throb bg-rose-600 text-white' : 'fb-pill bg-black/60 text-white'}`}>
                {timeUp ? '⏰' : `${Math.ceil(left)}s`}
              </span>
            )}
            {start > 0 && (
              <div className="fb-groove absolute inset-x-3 -bottom-2 h-2 overflow-hidden p-px">
                <div className="fb-fill h-full transition-[width] duration-200" style={cssVars({ '--fill': pct < 0.2 ? '#ff5d5d' : accent }, { width: `${pct * 100}%` })} />
              </div>
            )}
          </div>
          <ResultBanner result={lastResult} theme={theme} accent={accent} busy={busy} className="w-full max-w-md phone-l:absolute phone-l:bottom-2 phone-l:left-1/2 phone-l:z-10 phone-l:w-[min(92%,22rem)] phone-l:-translate-x-1/2" />
        </div>

        {/* charcoal box */}
        <div className="pp-card flex w-full shrink-0 flex-row flex-wrap items-center gap-2 px-3 py-3 md:w-44 md:flex-col md:items-stretch pp-scroll phone-l:max-h-full phone-l:w-[9.75rem] phone-l:flex-col phone-l:flex-nowrap phone-l:items-stretch phone-l:justify-start phone-l:gap-1.5 phone-l:overflow-y-auto phone-l:px-1.5 phone-l:py-1.5">
          <div className={`flex items-center justify-center text-3xl font-black tabular-nums phone-l:hidden ${running && left < 10 ? 'fb-throb text-rose-700' : ''}`}>
            <CandleTimer frac={start ? pct : 1} low={running && left < 10}>{Math.ceil(left)}s</CandleTimer>
          </div>
          <div className="grid grid-cols-5 gap-1.5 md:grid-cols-3 phone-l:w-full phone-l:grid-cols-3 phone-l:gap-1">
            {COLORS.map((c) => (
              <button
                key={c}
                aria-label={`Colour ${c}`}
                onClick={(e) => { sfx.play('click', { pitch: 0.9 + COLORS.indexOf(c) * 0.05 }); bounce(e.currentTarget); setColor(c) }}
                className={`size-8 touch-manipulation rounded-[40%_55%_45%_50%] shadow-[inset_0_-2px_0_rgb(0_0_0/0.25),0_2px_2px_rgb(40_20_5/0.35)] transition phone-l:size-11 [@media(pointer:coarse)]:size-11 ${color === c ? 'scale-115' : ''}`}
                style={{ background: c, ...(color === c ? { outline: `2.5px solid ${accent}`, outlineOffset: 2 } : {}) }}
              />
            ))}
            <button
              aria-label={t('game.sketch.eraser')}
              onClick={(e) => { sfx.play('click', { pitch: 0.7 }); bounce(e.currentTarget); setColor('eraser') }}
              className={`chip size-8 touch-manipulation rounded-full! text-sm phone-l:size-11 [@media(pointer:coarse)]:size-11 ${color === 'eraser' ? 'scale-115' : ''}`}
              style={color === 'eraser' ? { outline: `2.5px solid ${accent}`, outlineOffset: 2 } : undefined}
            >🧽</button>
            <button type="button" aria-label={t('game.sketch.undoAria')} onClick={undo} disabled={!strokes.some((s) => s.by === me) || solved} className="chip hidden size-11 touch-manipulation items-center justify-center rounded-full! text-lg font-black disabled:opacity-45 phone-l:flex">↶</button>
            <button type="button" aria-label={t('game.sketch.clearAria')} onClick={clearAll} disabled={solved || !start} className="chip hidden size-11 touch-manipulation items-center justify-center rounded-full! text-lg font-black disabled:opacity-45 phone-l:flex">↺</button>
          </div>
          <div className="flex justify-center gap-1.5 phone-l:order-first phone-l:justify-between phone-l:gap-1">
            {SIZES.map((s) => (
              <button
                key={s}
                aria-label={`Brush ${s}`}
                onClick={(e) => { sfx.play('tick'); bounce(e.currentTarget); setSize(s) }}
                className={`flex size-9 touch-manipulation items-center justify-center phone-l:size-11 [@media(pointer:coarse)]:size-11 ${size === s ? 'pp-tile' : 'pp-dash'}`}
                data-on={size === s}
              >
                <span className="rounded-full bg-current" style={{ width: s / 1.5 + 2, height: s / 1.5 + 2 }} />
              </button>
            ))}
          </div>
          <div className="flex gap-1.5 phone-l:hidden">
            <BigButton accent={accent} variant="ghost" className="flex-1 !px-2 !py-1.5 text-sm" onClick={undo} disabled={!strokes.some((s) => s.by === me) || solved}>{t('game.sketch.undo')}</BigButton>
            <BigButton accent={accent} variant="ghost" className="flex-1 !px-2 !py-1.5 text-sm" onClick={clearAll} disabled={solved || !start}>{t('game.sketch.restart')}</BigButton>
          </div>
          {artists.length > 0 && (
            <div className="flex flex-wrap justify-center gap-1 phone-l:hidden">
              {artists.map((a) => <span key={a} title={a} className="fb-bauble size-3 rounded-full" style={cssVars({ '--c': playerColor(a) })} />)}
            </div>
          )}
          <BigButton accent={accent} busy={busy} disabled={!strokes.length || solved} onClick={doSubmit} className="phone-l:w-full">
            {solved ? t('game.sketch.done') : t('game.sketch.submit')}
          </BigButton>
          {artists.length > 1 && (
            <p className="flex items-center justify-center gap-1 text-xs opacity-75 phone-l:hidden">
              <PlayerDot name={artists[artists.length - 1]} size="sm" /> +{artists.length - 1} artists
            </p>
          )}
          <div className="md:hidden phone-l:hidden">
            <PaperOwl mood={calm && owlMood === 'happy' ? 'idle' : owlMood} line={owlLine} accent={accent} />
          </div>
        </div>
      </div>
    </PaperStage>
  )
}
