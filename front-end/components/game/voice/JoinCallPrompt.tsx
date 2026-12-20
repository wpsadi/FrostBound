'use client'
/**
 * <JoinCallPrompt/> — on entering a room, a little paper tag swings down: "Join the room call 🎙".
 * Join (→ friendly pre-prompt → browser dialog) or "Not now" (remembered for this room). Shows who is
 * already chatting, so it reads like an invitation, not a settings nag. Hidden once you're in the call.
 */
import { useEffect, useState } from 'react'
import { useVoice } from '@/lib/voice/store'
import { joinCall, dismissJoin } from '@/lib/voice/client'
import { useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { burst } from '@/components/ui/burst'
import { cn } from '@/components/ui/cn'
import { IconMic } from './icons'
import { VoiceLayer } from './VoiceLayer'
import css from './voice.module.css'
import { useT } from '@/lib/i18n/client'
import { useHudUi, ActionSlot } from '../hud/hudUi'
import { useCeremony } from '../ceremony/store'

const DISMISS_KEY = 'frostbound.voice.dismissed'
const SEEN_KEY = 'frostbound.voice.invited'

export function JoinCallPrompt({ className }: { className?: string }) {
  const code = useGame((s) => s.room?.code ?? null)
  const phase = useVoice((s) => s.phase)
  const dismissed = useVoice((s) => s.dismissed)
  const user = useGame((s) => s.room?.you.username ?? null)
  const status = useGame((s) => s.room?.status)
  const phaseId = useGame((s) => s.room?.phase)
  const day = useGame((s) => s.room?.day ?? 0)
  const cutscene = useGame((s) => s.cutscenes.length > 0)
  const panelOpen = useGame((s) => !!s.panel) // any panel / modal
  const ceremony = useCeremony((s) => !!s.stage) // vote reveal, page turn, unmask
  const [ready, setReady] = useState(false)
  const [stage, setStage] = useState(false) // a full-screen story/photo overlay is up
  useEffect(() => {
    const root = document.documentElement
    const check = () => setStage(!!(root.dataset.cinema || root.dataset.photo || document.querySelector('[data-cinema-stage], .fbs-stage')))
    check()
    const mo = new MutationObserver(check)
    mo.observe(root, { attributes: true, attributeFilter: ['data-cinema', 'data-photo'] })
    return () => mo.disconnect()
  }, [])
  const seenKey = user && code ? `${SEEN_KEY}.${user}.${code}` : null
  const wasInvited = (() => { try { return !!seenKey && localStorage.getItem(seenKey) === '1' } catch { return false } })()
  // only in calm moments: not in the Day intro / evening ceremony / finale, not during cinematics
  let dayIntroPending = false
  try { dayIntroPending = status === 'playing' && !!day && localStorage.getItem(`fb.dayintro.${code}:${day}`) !== '1' } catch { /* ignore */ }
  const calm = !cutscene && !panelOpen && !ceremony && !stage && !dayIntroPending && (status === 'lobby' || (status === 'playing' && phaseId === 'activities'))
  // wait a beat after entering so it doesn't fight the loading curtain; restore "not now" for this room
  useEffect(() => {
    if (!code) return
    try { if (sessionStorage.getItem(DISMISS_KEY) === code) useVoice.setState({ dismissed: code }) } catch { /* ignore */ }
    const t = setTimeout(() => setReady(true), 2500)
    return () => clearTimeout(t)
  }, [code])
  const show = !!code && ready && calm && !wasInvited && phase === 'idle' && dismissed !== code
  // the toast is a one-time invitation per user per room: remember it the moment it's actually shown
  useEffect(() => {
    if (!show) return
    sfx.paper('open', { volume: 0.35 })
    try { if (seenKey) localStorage.setItem(seenKey, '1') } catch { /* ignore */ }
  }, [show, seenKey])
  const menuOpen = useHudUi((s) => s.menuOpen) // the menu is a modal: the invite waits behind it
  const chatOpen = useHudUi((s) => s.chatOpen)
  const [live, setLive] = useState(false)
  useEffect(() => { if (show) setLive(true) }, [show])
  return (
    <>
      <VoiceLayer />
      {/* a small chip inside the Actions bar (never floating over the play area / Today panel); no bar in the lobby */}
      {!menuOpen && !chatOpen && code && (show || (live && phase === 'idle' && calm && dismissed !== code)) && <ActionSlot><Invite code={code} className={className} /></ActionSlot>}
    </>
  )
}

function Invite({ code, className }: { code: string; className?: string }) {
  const t = useT()
  const room = useGame((s) => s.room)
  const inCallCount = useVoice((s) => s.roster.filter((r) => r.inCall !== false && r.kind !== 'pet').length)
  const dark = room?.way.theme === 'dark'
  const notNow = () => {
    try { sessionStorage.setItem(DISMISS_KEY, code) } catch { /* ignore */ }
    dismissJoin()
    sfx.paper('close', { volume: 0.35 })
  }
  const title = dark ? t('voice.invite.whisper') : t('voice.invite.talk')
  return (
    <div role="region" aria-label={t('voice.invite.region')} title={inCallCount ? t('voice.invite.inCall', { n: inCallCount }) : undefined}
      className={cn(css.invite, 'flex shrink-0 items-center gap-1 rounded-full bg-[var(--chip-bot,rgba(255,255,255,0.12))] py-0.5 pr-0.5 pl-1.5 ring-1 ring-[var(--glow)]', className)}>
      <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-[var(--wax)] text-[var(--wax-text)] shadow-[0_0_10px_var(--glow)]"><IconMic size={14} /></span>
      <span className="font-display text-sm leading-none whitespace-nowrap phone-l:hidden">{title}</span>
      <button type="button" data-voice-join="" aria-label={`${title} ${t('voice.invite.join')}`}
        onClick={(e) => { burst(e.currentTarget, { glyphs: ['🎙', '✦', '❄', '💬'], count: 9, spread: 40 }); joinCall() }}
        className={cn('btn-primary flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold phone-l:px-2', dark ? 'btn-plum' : 'btn-pine')}>
        {t('voice.invite.join')}{inCallCount > 0 && <span aria-hidden className="opacity-80">· {inCallCount}</span>}
      </button>
      <button type="button" onClick={notNow} aria-label={t('voice.invite.notNow')} title={t('voice.invite.notNow')}
        className="grid size-6 place-items-center rounded-full text-sm leading-none opacity-75 hover:opacity-100">×</button>
    </div>
  )
}
