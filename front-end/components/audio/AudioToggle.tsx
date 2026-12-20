'use client'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { music } from '@/lib/audio/music'
import { sfx } from '@/lib/audio/sfx'
import { useMusicState } from '@/lib/audio/useMusic'
import { loadPrefs, setVoiceVolume } from '@/lib/audio/context'
import { Popover } from '@/components/ui/Popover'
import { IconWindKey } from '@/components/ui/icons'
import { burst } from '@/components/ui/burst'
import { Tip } from '@/components/ui/Tip'
import { usePathname } from 'next/navigation'
import { useMedia } from '@/components/game/mobile/media'
import { useT } from '@/lib/i18n/client'

/**
 * The village's sound control, always in the bottom-left corner (see the "controls" block in globals.css):
 * a carved walnut plaque holding a little golden jingle bell on a holly bow, labelled "Music & sound"
 * (a compact medallion + tooltip in the game and on phones, where chat and the joystick sit beside it).
 * Sound on → it sways and music notes drift up; click → it rings. Muted → a cap of snow settles on it.
 * The music-box key beside it opens a parchment card with separate Music, Ambience, Effects and Voices volumes plus a Quiet music switch (SoundMixer).
 * Its Comfort section toggles <html data-motion="reduce"> and <html data-text="lg"> (saved in localStorage).
 * Also unlocks audio on the first interaction anywhere, and re-applies the saved comfort settings on boot.
 */
export function AudioToggle({ className = '' }: { className?: string }) {
  const tr = useT()
  const { muted } = useMusicState()
  // in the game (and on small / sideways phones) it is a compact medallion; elsewhere a labelled plaque
  const path = usePathname() ?? ''
  const small = useMedia('(max-width: 640px), (max-height: 500px)')
  const compact = path.startsWith('/room') || small
  const [open, setOpen] = useState(false)
  const [ringing, setRinging] = useState(false)
  const bellRef = useRef<HTMLButtonElement>(null)
  const ringTimer = useRef<number | undefined>(undefined)

  useEffect(() => { applyComfort(readPref(COMFORT.motion), readPref(COMFORT.text)) }, [])

  useEffect(() => {
    // Browsers block autoplay until a gesture: unlock on the very first pointer/key press anywhere.
    const once = () => {
      sfx.unlock()
      music.resume()
      window.removeEventListener('pointerdown', once, true)
      window.removeEventListener('keydown', once, true)
    }
    window.addEventListener('pointerdown', once, true)
    window.addEventListener('keydown', once, true)
    return () => {
      window.removeEventListener('pointerdown', once, true)
      window.removeEventListener('keydown', once, true)
      window.clearTimeout(ringTimer.current)
    }
  }, [])

  const ring = () => {
    setRinging(true)
    window.clearTimeout(ringTimer.current)
    ringTimer.current = window.setTimeout(() => setRinging(false), 900)
  }

  const toggle = () => {
    sfx.unlock()
    music.resume()
    const next = !muted
    music.mute(next)
    if (!next) {
      sfx.play('bell', { volume: 0.6 })
      ring()
      burst(bellRef.current, { glyphs: ['♪', '♫', '✦', '♩'], count: 7, spread: 40, colors: ['#ffd68a', '#fff3cf', '#ffb3b8'] })
    } else {
      burst(bellRef.current, { glyphs: ['❄', '❅', '•'], count: 8, spread: 30, colors: ['#ffffff', '#dff3ff'] })
    }
  }

  const openCard = () => {
    sfx.unlock()
    if (!open) sfx.play('open', { volume: 0.5 })
    setOpen((o) => !o)
  }
  const close = useCallback(() => setOpen(false), [])

  const on = !muted

  return (
    <div className={`fb-sound ${className}`} data-compact={compact} role="group" aria-label={tr('a11y.musicSound')}>
      <div className="fb-sound-plaque">
        <Tip label={on ? 'Music & sound: on (tap to hush)' : 'Music & sound: off (tap to ring)'} side={compact ? 'right' : 'top'}>
          <button
            ref={bellRef}
            type="button"
            onClick={toggle}
            aria-label={on ? 'Music & sound: on. Mute' : 'Music & sound: off. Unmute'}
            aria-pressed={on}
            data-on={on}
            data-ringing={ringing}
            className="bell-btn drop-shadow-[0_4px_6px_rgba(0,0,0,0.5)]"
          >
            <JingleBell />
            {on && (
              <>
                <span aria-hidden className="bell-note left-1">♪</span>
                <span aria-hidden className="bell-note right-1">♫</span>
              </>
            )}
          </button>
        </Tip>
        {!compact && (
          <span className="fb-sound-label" aria-hidden>
            <small>{on ? 'Bells ringing' : 'Hushed'}</small>
            <b>Music &amp; sound</b>
          </span>
        )}
        <Popover
          open={open}
          onClose={close}
          label="Music & sound settings"
          side="top"
          align="start"
          className="fb-sound-keywrap"
          cardClassName="w-[min(15.5rem,calc(100vw-1.5rem))] p-4"
          trigger={
            <Tip label="Volume & comfort" side={compact ? 'right' : 'top'} disabled={open}>
              <button
                type="button"
                onClick={openCard}
                aria-expanded={open}
                aria-haspopup="dialog"
                aria-label={tr('a11y.musicSettings')}
                className="icon-btn fb-sound-key mr-1"
              >
                <IconWindKey size={compact ? 14 : 16} style={{ rotate: open ? '90deg' : '0deg', transition: 'rotate .4s cubic-bezier(.3,1.6,.5,1)' }} />
              </button>
            </Tip>
          }
        >
          <div className="font-display text-xl leading-none">Music &amp; sound</div>
          <div className="garland-rule mt-2 mb-3" aria-hidden />
          <SoundMixer onToggleAll={toggle} />
          <ComfortSection />
        </Popover>
      </div>
    </div>
  )
}

/* ─────────── Comfort: reduce motion + larger text (persisted per browser) ─────────── */
const COMFORT = { motion: 'fb.comfort.motion', text: 'fb.comfort.text' } as const
const readPref = (k: string) => { try { return window.localStorage.getItem(k) === '1' } catch { return false } }
const writePref = (k: string, on: boolean) => { try { window.localStorage.setItem(k, on ? '1' : '0') } catch { /* private mode / blocked storage */ } }
function applyComfort(motion: boolean, text: boolean) {
  const html = document.documentElement
  if (motion) html.dataset.motion = 'reduce'; else delete html.dataset.motion
  if (text) html.dataset.text = 'lg'; else delete html.dataset.text
}

export function ComfortSection() {
  const [motion, setMotion] = useState(false)
  const [text, setText] = useState(false)
  // the card mounts on open: pick up what the <html> already carries (applied at boot by AudioToggle)
  useEffect(() => {
    const html = document.documentElement
    setMotion(html.dataset.motion === 'reduce')
    setText(html.dataset.text === 'lg')
  }, [])
  const flip = (which: 'motion' | 'text') => {
    const nextMotion = which === 'motion' ? !motion : motion
    const nextText = which === 'text' ? !text : text
    setMotion(nextMotion); setText(nextText)
    writePref(COMFORT[which], which === 'motion' ? nextMotion : nextText)
    applyComfort(nextMotion, nextText)
    sfx.play('tick', { volume: 0.7 })
  }
  return (
    <div role="group" aria-labelledby="fb-comfort-h" className="mt-3">
      <div className="garland-rule mb-2" aria-hidden />
      <div id="fb-comfort-h" className="mb-1 font-display text-base leading-none">Comfort</div>
      <ComfortSwitch label="Reduce motion" glyph="🕯️" on={motion} onFlip={() => flip('motion')} />
      <ComfortSwitch label="Larger text" glyph="🔍" on={text} onFlip={() => flip('text')} />
    </div>
  )
}

/** a little satin-ribbon switch with a bauble knob */
function ComfortSwitch({ label, glyph, on, onFlip }: { label: string; glyph: string; on: boolean; onFlip: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={onFlip}
      className="flex w-full items-center justify-between gap-2 rounded-lg py-1 text-left text-xs font-bold">
      <span><span aria-hidden className="mr-1">{glyph}</span>{label}</span>
      <span aria-hidden className="relative inline-block h-4 w-8 shrink-0 rounded-full shadow-[inset_0_1px_2px_rgba(0,0,0,.35)]"
        style={{ background: on ? 'var(--ribbon)' : 'color-mix(in srgb, var(--paper-edge) 45%, transparent)' }}>
        <span className="absolute top-1/2 size-3.5 -translate-y-1/2 rounded-full shadow-[0_0_0_1.5px_var(--rim),0_1px_2px_rgba(0,0,0,.45)] transition-[left] duration-200"
          style={{ left: on ? 'calc(100% - 15px)' : '1px', background: 'radial-gradient(circle at 35% 30%, #fff 0 14%, var(--berry) 45%, color-mix(in srgb, var(--berry) 50%, black))' }} />
      </span>
    </button>
  )
}

/**
 * The sound mixer: four labelled sliders (Music, Ambience, Effects, Voices), a one-tap "Quiet music" switch and a
 * mute-all button. Shared by the bottom-left plaque and the HUD menu so the two can never drift apart.
 * Music and ambience default low (18 % / 25 %) so they sit under voices and chat; voices default to 100 %.
 */
export function SoundMixer({ onToggleAll, className = '' }: { onToggleAll?: () => void; className?: string }) {
  const { muted, volume, ambience, quiet } = useMusicState()
  const [fx, setFx] = useState(() => Math.round(sfx.getVolume() * 100))
  const [vo, setVo] = useState(() => Math.round(loadPrefs().voice * 100))
  const unmute = (v: number) => { if (muted && v > 0) music.mute(false) }
  const hush = () => {
    if (onToggleAll) return onToggleAll()
    sfx.unlock(); music.resume(); music.mute(!muted)
    if (muted) sfx.play('bell', { volume: 0.6 })
  }
  return (
    <div className={className}>
      <VolumeRow label="Music" glyph="🎻" value={Math.round(volume * 100)} onChange={(p) => { music.setVolume(p / 100); unmute(p) }} />
      <VolumeRow label="Ambience" glyph="🌬️" value={Math.round(ambience * 100)} onChange={(p) => { music.setAmbience(p / 100); unmute(p) }} />
      <VolumeRow label="Effects" glyph="🔔" value={fx} onChange={(p) => { sfx.setVolume(p / 100); setFx(p); unmute(p); sfx.play('tick', { volume: 0.8 }) }} />
      <VolumeRow label="Voices" glyph="🗣️" value={vo} onChange={(p) => { setVoiceVolume(p / 100); setVo(p) }} />
      <ComfortSwitch label="Quiet music" glyph="🤫" on={quiet} onFlip={() => { music.setQuiet(!quiet); sfx.play('tick', { volume: 0.7 }) }} />
      <button type="button" onClick={hush} aria-pressed={muted}
        className="chip mt-2 flex w-full items-center justify-center gap-2 px-3 py-1.5 text-xs font-bold">
        <span aria-hidden>{muted ? '🔔' : '❄'}</span>
        {muted ? 'Let the bells ring' : 'Hush the village'}
      </button>
    </div>
  )
}

function VolumeRow({ label, glyph, value, onChange }: { label: string; glyph: string; value: number; onChange: (pct: number) => void }) {
  const id = useId()
  return (
    <div className="mb-2">
      <label htmlFor={id} className="flex items-center justify-between text-xs font-bold">
        <span><span aria-hidden className="mr-1">{glyph}</span>{label}</span>
        <span className="tabular-nums opacity-80">{value}%</span>
      </label>
      <input
        id={id}
        type="range"
        min={0}
        max={100}
        step={1}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-valuetext={`${value} percent`}
        className="range-ribbon"
        style={{ ['--pct' as string]: `${value}%` }}
      />
    </div>
  )
}

/** Inline SVG: holly bow + golden bell + clapper + (when muted) a snow cap. Colours follow the theme tokens. */
function JingleBell() {
  const raw = useId()
  const id = raw.replace(/[^a-zA-Z0-9_-]/g, '')
  return (
    <svg width="46" height="52" viewBox="0 0 48 54" aria-hidden focusable="false" className="overflow-visible">
      <defs>
        <radialGradient id={`${id}-g`} cx="0.35" cy="0.3" r="0.85">
          <stop offset="0" style={{ stopColor: 'var(--bell-1)' }} />
          <stop offset="0.55" style={{ stopColor: 'var(--bell-2)' }} />
          <stop offset="1" style={{ stopColor: 'var(--bell-3)' }} />
        </radialGradient>
        <linearGradient id={`${id}-r`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--ribbon)' }} />
          <stop offset="1" style={{ stopColor: 'var(--ribbon-2)' }} />
        </linearGradient>
      </defs>
      <g className="bell-body">
        {/* clapper */}
        <circle className="bell-clapper" cx="24" cy="43" r="4" fill={`url(#${id}-g)`} stroke="rgba(0,0,0,.35)" strokeWidth="1" />
        {/* bell */}
        <path d="M24 10c-8.5 0-11 7.5-11 15 0 6-2.5 9-5.5 12.5h33C37.5 34 35 31 35 25c0-7.5-2.5-15-11-15z" fill={`url(#${id}-g)`} stroke="rgba(60,30,0,.55)" strokeWidth="1.2" />
        <path d="M7.5 37.5h33c1.2 0 1.6 2.6 0 2.6h-33c-1.6 0-1.2-2.6 0-2.6z" fill={`url(#${id}-g)`} stroke="rgba(60,30,0,.55)" strokeWidth="1" />
        {/* shine + engraved band */}
        <path d="M17 18c1-3.5 3-5 5-5.5" stroke="rgba(255,255,255,.8)" strokeWidth="2" strokeLinecap="round" fill="none" />
        <path d="M11.6 31.5c8 1.6 16.8 1.6 24.8 0" stroke="rgba(60,30,0,.35)" strokeWidth="1.2" fill="none" />
        {/* snow cap (shown when muted) */}
        <g className="bell-snow">
          <path d="M13.2 22c.6-7 4.4-11.6 10.8-11.6S34.2 15 34.8 22c-1.2-.6-2 1.4-3.3 1.2-1.4-.2-1.8 2.6-3.4 2.4-1.5-.2-1.6-1.8-3-1.6-1.6.2-1.8 2.8-3.4 2.6-1.5-.2-1.4-2-2.8-2.1-1.6-.1-2 1.6-3.3 1.2-1.2-.4-1-2.4-2.4-3.7z" fill="#fbfdff" stroke="rgba(120,150,180,.55)" strokeWidth="0.8" />
          <circle cx="19" cy="15.5" r="1.1" fill="#fff" />
        </g>
      </g>
      {/* ribbon loop + tails + holly sprig it hangs from */}
      <path d="M24 9c-3.2-6.5 3.2-6.5 0 0z" fill="none" stroke={`url(#${id}-r)`} strokeWidth="2.2" />
      <path d="M22.6 9.6l-2.6 6.2M25.4 9.6l2.6 6.2" stroke={`url(#${id}-r)`} strokeWidth="2.4" strokeLinecap="round" />
      <ellipse cx="17.6" cy="8.2" rx="5.4" ry="2.3" transform="rotate(-18 17.6 8.2)" fill="var(--leaf)" stroke="rgba(0,0,0,.3)" strokeWidth=".6" />
      <ellipse cx="30.4" cy="8.2" rx="5.4" ry="2.3" transform="rotate(18 30.4 8.2)" fill="var(--leaf)" stroke="rgba(0,0,0,.3)" strokeWidth=".6" />
      <path d="M13 9.4l9-1.6M35 9.4l-9-1.6" stroke="rgba(0,0,0,.25)" strokeWidth=".6" />
      <circle cx="22.2" cy="8" r="2" fill="var(--berry)" stroke="rgba(0,0,0,.3)" strokeWidth=".6" />
      <circle cx="25.8" cy="8" r="2" fill="var(--berry)" stroke="rgba(0,0,0,.3)" strokeWidth=".6" />
      <circle cx="24" cy="6.4" r="2" fill="var(--berry)" stroke="rgba(0,0,0,.3)" strokeWidth=".6" />
    </svg>
  )
}

export default AudioToggle
