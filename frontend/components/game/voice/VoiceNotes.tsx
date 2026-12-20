'use client'
/**
 * Voice notes in chat.
 *   <VoiceNoteButton/>  hold to record (≤ 30 s) · release sends · slide left or press Esc to cancel
 *   <VoiceNoteBubble note/> a playable bubble: play/pause, waveform that fills as it plays, duration
 */
import { useEffect, useRef } from 'react'
import { useNotes, useRec, usePlaying, startNote, endNote, setNoteCancel, playNote, NOTE_MAX_MS, type VNote } from '@/lib/voice/notes'
import { useGame } from '@/lib/store'
import { useVoice } from '@/lib/voice/store'
import { cn } from '@/components/ui/cn'
import { IconMic, IconSpeaker } from './icons'
import { VoiceLayer } from './VoiceLayer'
import { useT } from '@/lib/i18n/client'

const fmt = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }

export function VoiceNoteButton({ size = 38, className }: { size?: number; className?: string }) {
  const tr = useT()
  const state = useRec((s) => s.state)
  const ms = useRec((s) => s.ms)
  const level = useRec((s) => s.level)
  const cancel = useRec((s) => s.cancel)
  const err = useRec((s) => s.error)
  const down = useRef<{ x: number; id: number } | null>(null)
  const rec = state !== 'idle'

  useEffect(() => {
    if (!rec) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); endNote(true) } }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [rec])

  return (
    <span className={cn('relative inline-grid', className)}>
      <VoiceLayer />
      <button
        type="button"
        data-voice-note=""
        aria-label={tr('a11y.holdRecord')}
        title={tr('a11y.holdRecordTitle')}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          down.current = { x: e.clientX, id: e.pointerId }
          void startNote()
        }}
        onPointerMove={(e) => { const d = down.current; if (d && d.id === e.pointerId) setNoteCancel(e.clientX - d.x < -70) }}
        onPointerUp={(e) => { const d = down.current; down.current = null; if (d && d.id === e.pointerId) endNote(useRec.getState().cancel) }}
        onPointerCancel={() => { down.current = null; endNote(true) }}
        style={{ ['--ib' as string]: `${size}px`, touchAction: 'none', WebkitUserSelect: 'none', userSelect: 'none', WebkitTouchCallout: 'none' }}
        className={cn('icon-btn grid place-items-center', rec && !cancel && 'chip-lit')}
      >
        <IconMic size={Math.round(size * 0.46)} off={cancel} />
      </button>
      {rec && (
        <div role="status" aria-live="polite"
          className="pointer-events-none absolute right-0 bottom-[calc(100%+8px)] z-50 flex w-56 items-center gap-2 rounded-xl border border-white/20 bg-black/80 px-3 py-2 text-xs text-white shadow-xl backdrop-blur">
          <span aria-hidden className={cn('size-2.5 shrink-0 rounded-full', cancel ? 'bg-stone-400' : 'animate-pulse bg-[var(--berry)]')} style={{ boxShadow: `0 0 ${4 + level * 14}px var(--berry)` }} />
          <span className="tabular-nums font-bold">{fmt(ms)}<span className="opacity-60"> / {fmt(NOTE_MAX_MS)}</span></span>
          <span className="ml-auto truncate opacity-80">{cancel ? 'Release to cancel' : '‹ slide to cancel'}</span>
        </div>
      )}
      {err && <div role="alert" className="absolute right-0 bottom-[calc(100%+8px)] z-50 w-max max-w-[14rem] rounded-lg bg-black/80 px-2.5 py-1 text-xs text-white">{err}</div>}
    </span>
  )
}

export function VoiceNoteBubble({ note, ink }: { note: VNote; ink?: string }) {
  const t = useT()
  const hushed = useVoice((s) => !!s.hush[note.u]) // muted for me: the clip stays in the chat but makes no sound
  const playing = usePlaying((s) => s.id === note.id)
  const pos = usePlaying((s) => (s.id === note.id ? s.pos : 0))
  const bars = note.wave?.length ? note.wave : Array(32).fill(30)
  return (
    <div className="flex items-center gap-2" data-voice-bubble={note.id}>
      <button type="button" onClick={() => void playNote(note)} disabled={hushed} aria-label={hushed ? t('voice.note.muted', { name: note.u }) : playing ? 'Stop voice note' : `Play voice note from ${note.u}`}
        title={hushed ? t('voice.note.muted', { name: note.u }) : undefined} className={cn('chip grid size-8 shrink-0 place-items-center text-sm', hushed && 'opacity-60')}>{hushed ? <IconSpeaker size={15} off /> : playing ? '■' : '▶'}</button>
      <div className="min-w-0">
        <div className="text-[11px] leading-none"><b style={{ color: ink }}>{note.u}</b> <span className="opacity-70">🎙 voice note</span></div>
        <div className="mt-1 flex h-5 items-center gap-[2px]" aria-hidden>
          {bars.map((b, i) => (
            <span key={i} className="w-[3px] shrink-0 rounded-full" style={{ height: `${Math.max(12, b)}%`, background: i / bars.length <= pos && playing ? 'var(--candle)' : 'currentColor', opacity: i / bars.length <= pos && playing ? 1 : 0.45 }} />
          ))}
        </div>
      </div>
      <span className="ml-auto shrink-0 text-[11px] tabular-nums opacity-80">{fmt(note.ms)}</span>
    </div>
  )
}

/** All notes of this room (oldest first) — used by the chat to interleave them with text lines. */
export function useVoiceNotes() {
  const room = useGame((s) => s.room?.code)
  const notes = useNotes((s) => s.notes)
  return room ? notes : []
}
