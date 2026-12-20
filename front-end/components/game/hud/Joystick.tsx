'use client'
import { useEffect, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { burst } from '@/components/ui/burst'
import { usePhoneLandscape, useTouch } from '../mobile/media'
import { IconHand, IconSmile, IconSnowball } from '../mobile/ControlIcons'
import { Tip } from '@/components/ui/Tip'
import { FloatingStick } from '../mobile/FloatingStick'
import { VoiceButton } from '../voice'
import { useT } from '@/lib/i18n/client'

/**
 * Touch controls for phones/tablets. Everything feeds the world controller with synthetic key events
 * ('w','a','s','d','shift',' ','e','1'..'6','z'), so the 2D engine needs no touch-specific code.
 *  - bottom-left (right of the sound corner on phones): a carved compass-rose joystick with a knitted-mitten
 *    knob (push to the rim to run) and a one-time "Move" flag;
 *  - bottom-right: a thumb cluster, every button a clear symbol + a short label — big wax-seal "Talk·Use"
 *    (glows when something is near), a "Throw" snowball with a frost-drain cooldown, an "Emote" bauble that
 *    fans out 6 emotes + a dance, and the voice agent's mic ("Talk", components/game/voice).
 * Placement comes from the "controls" block in app/globals.css (.fb-stick-pos, .fb-thumbs); every control
 * carries data-coach="…" so the coach marks (components/game/coach) can point at it.
 * Small isolated boxes only: the rest of the screen stays free for tap-to-walk on the canvas.
 */
const key = (type: 'keydown' | 'keyup', k: string) => window.dispatchEvent(new KeyboardEvent(type, { key: k }))
const tapKey = (k: string) => { key('keydown', k); setTimeout(() => key('keyup', k), 60) }
const buzz = (ms: number | number[]) => { try { navigator.vibrate?.(ms) } catch { /* no haptics */ } }

const MOVED_KEY = 'fb.ctl.moved'
const markMoved = () => { try { window.localStorage.setItem(MOVED_KEY, '1') } catch { /* blocked storage */ } }

const EMOTES = [
  { k: '1', e: '👋', label: 'Wave', orn: '#4f9fd6' },
  { k: '2', e: '😂', label: 'Laugh', orn: '#e5b454' },
  { k: '3', e: '❤️', label: 'Love', orn: '#d23a46' },
  { k: '4', e: '🎉', label: 'Party', orn: '#8a5cd6' },
  { k: '5', e: '😮', label: 'Wow', orn: '#3f8a52' },
  { k: '6', e: '🤔', label: 'Hmm', orn: '#c77a3a' },
  { k: 'z', e: '💃', label: 'Dance', orn: '#a2387f' },
] as const

export function TouchControls() {
  const coarse = useTouch()
  const phone = usePhoneLandscape()
  const panel = useGame((s) => s.panel)
  const cinematic = useGame((s) => s.cutscenes.length > 0)
  if (!coarse || panel || cinematic) return null
  return (
    <>
      <FloatingStick />
      <Actions phone={phone} />
    </>
  )
}

/** the original fixed-position stick, kept as a fallback (unused while FloatingStick is mounted) */
export function Stick() {
  const tr = useT()
  const base = useRef<HTMLDivElement>(null)
  const [knob, setKnob] = useState({ x: 0, y: 0, on: false })
  const [dirs, setDirs] = useState('')
  const [used, setUsed] = useState(() => { try { return window.localStorage.getItem(MOVED_KEY) === '1' } catch { return false } })
  const held = useRef(new Set<string>())
  const id = useRef<number | null>(null)

  const apply = (want: Set<string>) => {
    for (const k of held.current) if (!want.has(k)) key('keyup', k)
    for (const k of want) if (!held.current.has(k)) key('keydown', k)
    if (want.has('shift') && !held.current.has('shift')) buzz(8) // a little thump when you break into a run
    held.current = want
    setDirs([...want].sort().join(''))
  }
  const release = () => { apply(new Set()); id.current = null; setKnob({ x: 0, y: 0, on: false }) }
  useEffect(() => () => { for (const k of held.current) key('keyup', k) }, [])

  const move = (cx: number, cy: number) => {
    const r = base.current!.getBoundingClientRect()
    const R = r.width / 2
    let dx = cx - (r.left + R), dy = cy - (r.top + R)
    const d = Math.hypot(dx, dy)
    const lim = R * 0.78 // the knob stays inside the carved ring
    if (d > lim) { dx = (dx / d) * lim; dy = (dy / d) * lim }
    setKnob({ x: dx, y: dy, on: true })
    const want = new Set<string>()
    if (d > R * 0.2) {
      const a = Math.atan2(dy, dx) // 8 directions
      const ux = Math.cos(a), uy = Math.sin(a)
      if (ux > 0.38) want.add('d'); else if (ux < -0.38) want.add('a')
      if (uy > 0.38) want.add('s'); else if (uy < -0.38) want.add('w')
      if (d > R * 0.86) want.add('shift')
    }
    apply(want)
  }
  const running = dirs.includes('shift')
  const lit = (k: string) => dirs.includes(k)

  return (
    <div
      ref={base}
      role="group"
      aria-label={tr('a11y.stickRun')}
      data-run={running}
      data-coach="stick"
      className={`fb-stick fb-stick-pos pointer-events-auto absolute z-20 touch-none rounded-full ${used ? '' : 'fb-stick-idle'}`}
      onPointerDown={(e) => { id.current = e.pointerId; e.currentTarget.setPointerCapture(e.pointerId); if (!used) { setUsed(true); markMoved() } move(e.clientX, e.clientY) }}
      onPointerMove={(e) => { if (id.current === e.pointerId) move(e.clientX, e.clientY) }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      {/* compass rose: four carved pine ticks that light up in the direction you walk */}
      <svg aria-hidden viewBox="0 0 100 100" className="pointer-events-none absolute inset-0 size-full">
        <circle cx="50" cy="50" r="47" className="fb-stick-ring" />
        <circle cx="50" cy="50" r="41" fill="none" stroke="var(--rim)" strokeOpacity=".35" strokeWidth="1" strokeDasharray="2 5" />
        {([['w', 0], ['d', 90], ['s', 180], ['a', 270]] as const).map(([k, rot]) => (
          <g key={k} transform={`rotate(${rot} 50 50)`}>
            <path d="M50 6 l5 8 h-10z" className="fb-stick-tick" data-on={lit(k)} />
          </g>
        ))}
      </svg>
      {!used && !running && <span aria-hidden className="fb-stick-move">✥ Move</span>}
      {running && <span aria-hidden className="pointer-events-none absolute inset-x-0 -top-5 animate-pop text-center text-[10px] font-extrabold tracking-[.2em] text-candle uppercase [text-shadow:0_1px_3px_rgba(0,0,0,.8)]">run!</span>}
      {/* a knitted-mitten knob */}
      <div
        aria-hidden
        className="absolute top-1/2 left-1/2 grid size-12 place-items-center rounded-full text-xl"
        style={{
          transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px)) scale(${knob.on ? 1.08 : 1}) rotate(${knob.x * 0.3}deg)`,
          transition: knob.on ? 'none' : 'transform .22s cubic-bezier(.3,1.6,.5,1)',
          background: 'radial-gradient(circle at 35% 30%, #ff8a8a, var(--berry, #b8323f) 60%, #6e1420)',
          boxShadow: running
            ? '0 0 0 2px var(--glow), 0 0 18px 2px var(--glow), inset 0 -3px 0 rgba(0,0,0,.25), inset 0 2px 0 rgba(255,255,255,.35)'
            : '0 4px 10px rgba(0,0,0,.4), inset 0 -3px 0 rgba(0,0,0,.25), inset 0 2px 0 rgba(255,255,255,.35)',
        }}
      >
        🧤
      </div>
    </div>
  )
}

function Actions({ phone }: { phone: boolean }) {
  const tr = useT()
  const nearby = useGame((s) => s.nearby)
  const [cool, setCool] = useState(0)
  const [fan, setFan] = useState(false)
  const fanTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (fanTimer.current) clearTimeout(fanTimer.current) }, [])
  const armFanTimeout = () => { if (fanTimer.current) clearTimeout(fanTimer.current); fanTimer.current = setTimeout(() => setFan(false), 4500) }

  const interact = (el: HTMLElement) => {
    tapKey('e'); buzz(10)
    if (nearby) burst(el, { glyphs: ['✦', '❄', '✧'], count: 7, spread: 40 })
  }
  const snowball = () => {
    if (cool) return
    tapKey(' '); buzz(6)
    setCool((c) => c + 1)
    setTimeout(() => setCool(0), 550)
  }
  const emote = (k: string, e: string, el: HTMLElement) => {
    tapKey(k); buzz(6)
    burst(el, { glyphs: [e, '✦', e], count: 6, spread: 36, size: 16 })
    setFan(false)
  }

  // fan geometry: an arc of baubles opening up-and-left around the emote button
  const R = phone ? 76 : 84
  return (
    <div className="fb-thumbs" role="group" aria-label={tr('a11y.actions')}>
      {/* Talk·Use — the big wax seal under the right thumb */}
      <div className="fb-thumb right-0 bottom-0">
        <Tip label="Talk to villagers · use things (E)" side="left">
          <button
            type="button"
            data-coach="interact"
            aria-label={nearby ? `Talk or use: ${nearby.label}` : 'Talk or use (nothing nearby)'}
            onPointerDown={(e) => { e.preventDefault(); interact(e.currentTarget) }}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); interact(e.currentTarget) } }}
            data-near={!!nearby}
            className="fb-act-e wax-seal pointer-events-auto touch-none"
            style={{ ['--seal' as string]: phone ? '4.25rem' : '4.5rem' }}
          >
            <IconHand size={30} />
          </button>
        </Tip>
        <span aria-hidden className="fb-thumb-label">Talk·Use</span>
      </div>

      {/* Throw */}
      <div className="fb-thumb right-[4.9rem] bottom-0">
        <Tip label="Throw a snowball (Space)">
          <button
            type="button"
            data-coach="throw"
            aria-label={tr('a11y.throw')}
            onPointerDown={(e) => { e.preventDefault(); snowball() }}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); snowball() } }}
            className="ornament-btn fb-thumb-btn pointer-events-auto touch-none overflow-hidden"
            style={{ ['--orn' as string]: '#b9d3ea' }}
          >
            <IconSnowball size={30} />
            {cool > 0 && <span key={cool} aria-hidden className="fb-cool absolute inset-0 rounded-full" />}
          </button>
        </Tip>
        <span aria-hidden className="fb-thumb-label">Throw</span>
      </div>

      {/* Emote bauble + fan */}
      <div className="fb-thumb right-[0.6rem] bottom-[5.6rem]">
        <div className="relative">
          {fan && EMOTES.map((m, i) => {
            const a = ((88 + (i * 112) / (EMOTES.length - 1)) * Math.PI) / 180
            const x = Math.cos(a) * R, y = -Math.sin(a) * R
            return (
              <button
                key={m.k}
                type="button"
                aria-label={m.label}
                onPointerDown={(e) => { e.preventDefault(); emote(m.k, m.e, e.currentTarget) }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); emote(m.k, m.e, e.currentTarget) } }}
                className="ornament-btn fb-fan-orn pointer-events-auto absolute top-1/2 left-1/2 size-10! touch-none text-xl"
                style={{ ['--orn' as string]: m.orn, ['--fx' as string]: `${x}px`, ['--fy' as string]: `${y}px`, animationDelay: `${i * 28}ms` }}
              >
                <span className="drop-shadow-[0_1px_1px_rgba(0,0,0,.5)]">{m.e}</span>
              </button>
            )
          })}
          <Tip label={fan ? 'Close emotes' : 'Emotes & dance (1–6, Z)'} side="left">
            <button
              type="button"
              data-coach="emote"
              aria-label={fan ? 'Close emotes' : 'Emotes'}
              aria-expanded={fan}
              onPointerDown={(e) => { e.preventDefault(); sfx.play(fan ? 'close' : 'open', { volume: 0.4 }); setFan((f) => !f); armFanTimeout() }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setFan((f) => !f); armFanTimeout() } }}
              className="ornament-btn fb-thumb-btn pointer-events-auto relative touch-none text-2xl text-white"
              style={{ ['--orn' as string]: fan ? '#e5b454' : '#3f8a52', rotate: fan ? '-12deg' : undefined }}
            >
              {fan ? <span aria-hidden className="relative z-[1] drop-shadow-[0_1px_1px_rgba(0,0,0,.5)]">✕</span> : <IconSmile size={30} />}
            </button>
          </Tip>
        </div>
        <span aria-hidden className="fb-thumb-label">Emote</span>
      </div>

      {/* Talk (voice): the voice agent's <VoiceButton/> (tap = join / mute, hold = push-to-talk; its call-options
          chevron sits on its left). On touch it lives here; the Actions bar should mount it only for !touch. */}
      <div className="fb-thumb right-[4.85rem] bottom-[4.55rem]" data-coach="voice">
        <VoiceButton size={48} className="flex-row-reverse" />
        <span aria-hidden className="fb-thumb-label">Talk</span>
      </div>
    </div>
  )
}
