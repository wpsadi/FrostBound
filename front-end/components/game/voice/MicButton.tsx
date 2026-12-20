'use client'
/**
 * The call's mic, shared by every control that talks to the call (the Talk button on touch, the Mute chip in the call panel):
 *
 *   not in the call  → tap: join (friendly pre-prompt the first time)
 *   in the call      → tap: mute / unmute · hold (≥ 0.28 s, also on phones): push-to-talk while held
 *   states: off · connecting · on (glows with your voice) · muted · no-permission · reconnecting
 */
import { useRef } from 'react'
import { useVoice } from '@/lib/voice/store'
import { joinCall, toggleMute, setPtt } from '@/lib/voice/client'
import { useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { burst } from '@/components/ui/burst'
import { cn } from '@/components/ui/cn'
import { IconMic, IconMuffs } from './icons'
import { SpeakingRing } from './SpeakingRing'
import css from './voice.module.css'
import { useT } from '@/lib/i18n/client'

const HOLD_MS = 280

export type MicVisual = 'off' | 'connecting' | 'on' | 'muted' | 'denied' | 'reconnecting'

/** One place that turns call state into the mic's look + words. */
export function useMicVisual(): { state: MicVisual; label: string } {
  const t = useT()
  const phase = useVoice((s) => s.phase)
  const mic = useVoice((s) => s.mic)
  const muted = useVoice((s) => s.muted)
  const deaf = useVoice((s) => s.deaf)
  const me = useGame((s) => s.room?.you.username ?? '')
  const hostMuted = useVoice((s) => s.roster.find((r) => r.user === me)?.hostMuted === true)
  const mode = useVoice((s) => s.mode)
  if (phase === 'idle' || phase === 'replaced') return { state: 'off', label: t('voice.mic.join') }
  if (phase === 'connecting' || mic === 'pending') return { state: 'connecting', label: t('voice.mic.connecting') }
  if (phase === 'reconnecting') return { state: 'reconnecting', label: t('voice.mic.reconnecting') }
  if (mic === 'denied' || mic === 'nodevice' || mic === 'error') return { state: 'denied', label: mic === 'nodevice' ? t('voice.mic.noDevice') : t('voice.mic.blocked') }
  if (hostMuted) return { state: 'muted', label: t('voice.mic.hostMuted') }
  if (muted || deaf) return { state: 'muted', label: deaf ? t('voice.mic.deafened') : t('voice.mic.muted') }
  return { state: 'on', label: mode === 'ptt' ? t('voice.mic.ptt') : t('voice.mic.on') }
}

/** Tap / hold handlers for a mic control (see the header). `inside` = the call is live (or connecting). */
export function useMicGesture(inside: boolean) {
  const hold = useRef<{ timer: ReturnType<typeof setTimeout> | null; held: boolean }>({ timer: null, held: false })
  const ptt = useVoice((s) => s.ptt)
  return {
    ptt,
    onPointerDown(e: React.PointerEvent<HTMLButtonElement>) {
      if (!inside || e.button !== 0) return
      const h = hold.current
      h.held = false
      if (h.timer) clearTimeout(h.timer)
      h.timer = setTimeout(() => {
        h.timer = null
        h.held = true
        setPtt(true)
        sfx.play('tick', { volume: 0.5 })
        try { navigator.vibrate?.(12) } catch { /* no haptics */ }
      }, HOLD_MS)
    },
    release() {
      const h = hold.current
      if (h.timer) { clearTimeout(h.timer); h.timer = null }
      if (h.held) setPtt(false)
    },
    onClick(e: React.MouseEvent<HTMLButtonElement>) {
      const h = hold.current
      if (h.held) { h.held = false; return } // that was a push-to-talk hold, not a tap
      if (!inside) { joinCall(); burst(e.currentTarget, { glyphs: ['🎙', '✦', '❄'], count: 7, spread: 34 }); return }
      toggleMute()
    },
  }
}

export function MicButton({ d, className }: { d: number; className?: string }) {
  const { state, label } = useMicVisual()
  const talking = useVoice((s) => s.talking)
  const deaf = useVoice((s) => s.deaf)
  const me = useGame((s) => s.room?.you.username ?? '')
  const inside = state !== 'off'
  const g = useMicGesture(inside)
  return (
    <span className={cn('relative inline-grid', className)}>
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-pressed={inside ? state === 'on' : undefined}
        data-state={state}
        data-talking={talking ? '1' : '0'}
        data-voice-button=""
        onPointerDown={g.onPointerDown}
        onPointerUp={g.release}
        onPointerCancel={g.release}
        onPointerLeave={g.release}
        onContextMenu={(e) => e.preventDefault()}
        onClick={g.onClick}
        className={cn('icon-btn', css.mic)}
        style={{ ['--ib' as string]: `${d}px` }}
      >
        {g.ptt && inside && <span aria-hidden className={css.pttFill} />}
        <IconMic size={Math.round(d * 0.5)} off={state === 'muted' || state === 'denied'} />
        {state === 'off' && <span aria-hidden className="badge">+</span>}
        {state === 'denied' && <span aria-hidden className="badge">!</span>}
        {deaf && <span aria-hidden className="absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full bg-[var(--wax)] text-[var(--wax-text)]"><IconMuffs size={11} off /></span>}
      </button>
      {(state === 'connecting' || state === 'reconnecting') && <span aria-hidden className={css.spin} />}
      {inside && me && <SpeakingRing user={me} inset={-2} />}
    </span>
  )
}
