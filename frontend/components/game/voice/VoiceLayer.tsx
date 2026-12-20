'use client'
/**
 * The call's always-on bits: prefs hydration, the V push-to-talk keys, the friendly permission card and the
 * "voice reconnecting…" chip, and the pet-in-the-call captions. Every voice entry point (VoiceButton, JoinCallPrompt,
 * RoomCall, the Menu's sound tab) renders <VoiceLayer/>; only the first mounted one is live (the rest render nothing).
 */
import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { useVoice, hydrateVoicePrefs, setVoicePrefs } from '@/lib/voice/store'
import { installVoiceKeys, joinCall, closeVoice, ensureListening, inCall } from '@/lib/voice/client'
import { useGame } from '@/lib/store'
import { primeMic } from '@/lib/voice/notes'
import { installPetCall } from '@/lib/voice/pet'
import { Button } from '@/components/ui/Button'
import { useDialog } from '@/components/ui/a11y'
import { IconMic } from './icons'
import css from './voice.module.css'
import { useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'

const useHost = create<{ ids: string[] }>(() => ({ ids: [] }))
let leaveTimer: ReturnType<typeof setTimeout> | null = null

export function VoiceLayer() {
  const id = useId()
  const host = useHost((s) => s.ids[0] === id)
  useEffect(() => {
    useHost.setState((s) => ({ ids: [...s.ids, id] }))
    if (leaveTimer) { clearTimeout(leaveTimer); leaveTimer = null }
    return () => {
      useHost.setState((s) => ({ ids: s.ids.filter((x) => x !== id) }))
      // the last voice surface went away (left the room page) → hang up, unless one remounts right away (HMR / HUD re-layout)
      if (!useHost.getState().ids.length) leaveTimer = setTimeout(() => { leaveTimer = null; if (!useHost.getState().ids.length) closeVoice() }, 1500)
    }
  }, [id])
  return host ? <LayerBody /> : null
}

function LayerBody() {
  useEffect(() => {
    hydrateVoicePrefs()
    const off = installVoiceKeys()
    // a browser that already granted the mic (Chrome/Firefox expose it) skips the pre-prompt
    try {
      void navigator.permissions?.query({ name: 'microphone' as PermissionName }).then((p) => {
        if (p.state === 'granted') setVoicePrefs({ granted: true })
        if (p.state === 'denied' && useVoice.getState().granted) setVoicePrefs({ granted: false })
      }, () => {})
    } catch { /* no Permissions API (Safari < 16) */ }
    const bye = () => closeVoice()
    window.addEventListener('pagehide', bye)
    const offPet = installPetCall()
    return () => { off(); offPet(); window.removeEventListener('pagehide', bye) }
  }, [])
  // the roster (who's in the call, who's speaking) is visible before joining: a listen-only socket
  const code = useGame((s) => s.room?.code ?? null)
  useEffect(() => { if (code) ensureListening() }, [code])
  return (
    <>
      <PermissionCard />
      <CallChip />
    </>
  )
}

function CallChip() {
  const t = useT()
  const phase = useVoice((s) => s.phase)
  const err = useVoice((s) => s.error)
  if (typeof document === 'undefined') return null
  if (phase !== 'reconnecting' && phase !== 'replaced' && !err) return null
  const text = phase === 'reconnecting' ? t('voice.mic.reconnecting') : phase === 'replaced' ? t('voice.chip.moved') : err
  return createPortal(
    <div role="status" className={`${css.chip} chip fixed top-[calc(env(safe-area-inset-top)+56px)] left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 px-3 py-1.5 text-xs font-bold phone-l:top-2`}>
      <span aria-hidden className={phase === 'reconnecting' ? css.dot : ''}>{phase === 'reconnecting' ? '📡' : '🎙'}</span>
      {text}
      {phase !== 'reconnecting' && (
        <button type="button" className="ml-1 rounded-full px-1.5 opacity-80 hover:opacity-100" aria-label={t('voice.dismiss')}
          onClick={() => useVoice.setState({ error: null, phase: useVoice.getState().phase === 'replaced' ? 'idle' : useVoice.getState().phase })}>×</button>
      )}
      {phase === 'replaced' && (
        <button type="button" className="rounded-full bg-black/15 px-2 py-0.5" onClick={() => { useVoice.setState({ phase: 'idle' }); joinCall({ confirmed: true }) }}>{t('voice.useThisTab')}</button>
      )}
    </div>,
    document.body,
  )
}

const COPY: Record<'pre' | 'denied' | 'nodevice' | 'unsupported', { title: DictKey; body: DictKey; tips: DictKey[] }> = {
  pre: { title: 'voice.card.pre.title', body: 'voice.card.pre.body', tips: ['voice.card.pre.tip1', 'voice.card.pre.tip2'] },
  denied: { title: 'voice.card.denied.title', body: 'voice.card.denied.body', tips: ['voice.card.denied.tip1', 'voice.card.denied.tip2'] },
  nodevice: { title: 'voice.card.nodevice.title', body: 'voice.card.nodevice.body', tips: [] },
  unsupported: { title: 'voice.card.unsupported.title', body: 'voice.card.unsupported.body', tips: [] },
}

function PermissionCard() {
  const prompt = useVoice((s) => s.prompt)
  if (!prompt || typeof document === 'undefined') return null
  return createPortal(<Card kind={prompt} />, document.body)
}

function Card({ kind }: { kind: keyof typeof COPY }) {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  const close = () => useVoice.setState({ prompt: null, preFor: 'call' })
  const forNote = useVoice((s) => s.preFor) === 'note'
  useDialog(box, close)
  const c = COPY[kind]
  const theme = useGame((s) => s.room?.way.theme)
  const live = inCall()
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/35 p-4" onPointerDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="voice-card-title" tabIndex={-1}
        className="paper animate-pop relative w-full max-w-sm p-5 outline-none phone-l:max-w-md phone-l:p-3">
        <div className="flex items-start gap-3">
          <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-full bg-[var(--wax)] text-[var(--wax-text)] shadow-[0_0_18px_var(--glow)] phone-l:size-10">
            <IconMic size={28} off={kind !== 'pre'} />
          </span>
          <div className="min-w-0">
            <h2 id="voice-card-title" className="font-display text-xl leading-tight phone-l:text-base">{t(c.title)}</h2>
            <p className="mt-1 text-sm leading-snug opacity-90 phone-l:text-xs">{t(c.body)}</p>
          </div>
        </div>
        {c.tips.length > 0 && (
          <ul className="mt-3 space-y-1 text-xs opacity-85 phone-l:mt-1.5">
            {c.tips.map((k) => <li key={k}>{t(k)}</li>)}
          </ul>
        )}
        <div className="garland-rule garland-rule-ink my-3 phone-l:my-1.5" aria-hidden />
        <div className="flex flex-wrap justify-end gap-2">
          {kind === 'pre' && (
            <>
              <Button variant="ghost" size="sm" onClick={close}>{t('voice.invite.notNow')}</Button>
              <Button variant={theme === 'dark' ? 'plum' : 'pine'} size="md" sparkle autoFocus
                icon={<IconMic size={16} />} onClick={() => joinCall({ confirmed: true })}>
                {t('voice.card.allow')}
              </Button>
            </>
          )}
          {(kind === 'denied' || kind === 'nodevice') && (
            <>
              <Button variant="ghost" size="sm" onClick={close}>{live ? t('voice.card.justListen') : t('common.close')}</Button>
              <Button size="sm" onClick={() => { useVoice.setState({ prompt: null }); joinCall({ confirmed: true }) }}>{t('common.retry')}</Button>
            </>
          )}
          {kind === 'unsupported' && <Button size="sm" onClick={close}>{t('voice.card.ok')}</Button>}
        </div>
      </div>
    </div>
  )
}
