'use client'
/**
 * <RoomCall/> — THE call UI. One panel, one place per screen:
 *   desktop / tablet  → docked in the Party panel (top-left; Hud.tsx), and in the lobby by the hearth (Hearth.tsx)
 *   touch phone       → the ▾ of the Talk button in the thumb cluster opens it as a popover (VoiceButton.tsx)
 *
 * It holds everything about the call: who is in it (a tile per friend and per companion pet, with a speaking ring and mic state),
 * "mute for me" on every tile (local only, never signalled), my own join / mute / deafen / leave (tap = mute, hold = push-to-talk),
 * the mic options, the pet's live captions + read-aloud toggle, and "hold to talk to <pet>" on my own pet.
 */
import { useState, type ReactNode } from 'react'
import { useVoice, petHushKey } from '@/lib/voice/store'
import { leaveCall, setDeaf, setPlayerHush } from '@/lib/voice/client'
import { usePetCall, setPetTts, ttsSupported, type PetCaption } from '@/lib/voice/pet'
import { usePetTalk, beginTalk, endTalk, talkSupported } from '@/lib/voice/talk'
import { isPet, type RosterSlot } from '@/lib/voice/wire'
import { useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { Kbd } from '@/components/ui/Field'
import { cn } from '@/components/ui/cn'
import { Portrait } from '../hud/story/Portrait'
import { playerLook } from '../hud/story/cast'
import { PetPortrait } from '../companion/PetPortrait'
import { petStatus, type PetStatus } from '../companion/types'
import { usePhoneLandscape } from '../mobile/media'
import { IconMic, IconMuffs, IconHangUp, IconSpeaker, IconPaw } from './icons'
import { SpeakingRing } from './SpeakingRing'
import { VoiceLayer } from './VoiceLayer'
import { VoiceSettings } from './VoiceSettings'
import { useMicVisual, useMicGesture } from './MicButton'
import css from './voice.module.css'
import { useT } from '@/lib/i18n/client'
import { richT } from '@/lib/i18n/rich'
import type { DictKey } from '@/lib/i18n/dict'

const PET_STATE: Record<PetStatus, DictKey> = {
  idle: 'companion.card.state.idle', thinking: 'companion.card.state.thinking', walking: 'companion.card.state.walking',
  solving: 'companion.card.state.solving', napping: 'companion.card.state.paused', disconnected: 'companion.card.state.offline',
}

export function RoomCall({ className, onLeft }: { className?: string; onLeft?: () => void }) {
  const t = useT()
  const room = useGame((s) => s.room)
  const roster = useVoice((s) => s.roster)
  const phase = useVoice((s) => s.phase)
  const deaf = useVoice((s) => s.deaf)
  const hush = useVoice((s) => s.hush)
  const petTts = useVoice((s) => s.petTts)
  const captions = usePetCall((s) => s.captions)
  const phone = usePhoneLandscape()
  const { state, label } = useMicVisual()
  const live = phase !== 'idle' && phase !== 'replaced'
  const gesture = useMicGesture(state !== 'off')
  const [options, setOptions] = useState(false)
  if (!room) return null
  const people = new Map<string, RosterSlot>()
  const pets = new Map<string, RosterSlot>() // keyed by owner
  for (const r of roster) { if (r.inCall === false) continue; if (isPet(r)) pets.set(r.owner ?? '', r); else people.set(r.user, r) }
  const members = [...room.members].sort((a, b) => Number(people.has(b.username)) - Number(people.has(a.username)))
  const inCount = people.size
  const me = room.you.username
  const shown = [...pets.values()].map((p) => captions[p.user]).filter((c): c is PetCaption => !!c).sort((a, b) => b.at - a.at).slice(0, 2)
  const muteWord = state === 'muted' ? t('voice.call.unmute') : state === 'denied' ? t('voice.call.micQ') : t('voice.call.mute')

  return (
    <section aria-label={t('voice.call.aria')} className={cn('min-w-0', className)} data-room-call="">
      <VoiceLayer />
      <div className="mb-1 flex items-center gap-2">
        <span className="text-[11px] opacity-75">{inCount ? t('voice.call.talking', { n: inCount }) : t('voice.call.nobody')}</span>
        {inCount > 0 && <span aria-hidden className={cn(css.bars, 'ml-auto inline-flex h-3.5 items-end text-candle')}><span /><span /><span /></span>}
      </div>

      <ul className="flex flex-wrap gap-x-2 gap-y-2.5" aria-label={t('a11y.inCall')}>
        {members.flatMap((m) => {
          const r = people.get(m.username)
          const mine = m.username === me
          const pet = pets.get(m.username)
          const tiles: ReactNode[] = [<PersonTile key={m.username} user={m.username} avatar={m.avatar} r={r} mine={mine} hushed={!!hush[m.username]} />]
          if (pet && r) tiles.push(<PetTile key={pet.user} pet={pet} mine={mine} hushed={!!hush[petHushKey(m.username)]} />)
          return tiles
        })}
      </ul>

      {shown.length > 0 && (
        <div role="log" aria-live="polite" aria-label={t('voice.pet.captions')} className="mt-2 space-y-1">
          {shown.map((c) => {
            const muted = !!hush[petHushKey(c.owner)]
            return (
              <p key={c.pet + c.id} data-pet-caption={c.pet} className={cn('rounded-lg bg-black/10 px-2 py-1 text-[12px] leading-snug [overflow-wrap:anywhere]', muted && 'opacity-55')}>
                <span className="mr-1 inline-flex items-center gap-1 font-bold"><IconPaw size={11} className="text-[var(--candle)]" />{c.name}{muted && <IconSpeaker size={11} off aria-label={t('voice.pet.mutedForYou')} />}</span>
                {c.text}
              </p>
            )
          })}
        </div>
      )}
      <MyTalk />

      <div className="mt-2 flex flex-wrap gap-1.5">
        {!live ? (
          <button type="button" data-voice-join="" onClick={gesture.onClick} className="btn-primary btn-pine flex items-center gap-1.5 px-3 py-1.5 text-xs">
            <IconMic size={14} /> {t('voice.call.join')}
          </button>
        ) : (
          <>
            <button type="button" aria-pressed={state === 'muted'} title={label} data-voice-mute=""
              onPointerDown={gesture.onPointerDown} onPointerUp={gesture.release} onPointerCancel={gesture.release} onPointerLeave={gesture.release}
              onContextMenu={(e) => e.preventDefault()} onClick={gesture.onClick}
              className={cn('chip flex touch-none items-center gap-1.5 px-2.5 py-1 text-xs font-bold select-none', gesture.ptt && 'chip-lit')}>
              <IconMic size={14} off={state === 'muted' || state === 'denied'} />{muteWord}
            </button>
            <button type="button" onClick={() => setDeaf(!deaf)} aria-pressed={deaf} className="chip flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold">
              <IconMuffs size={14} off={deaf} />{deaf ? t('voice.call.undeafen') : t('voice.call.deafen')}
            </button>
            <button type="button" onClick={() => { leaveCall(); onLeft?.() }} className="chip flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold">
              <IconHangUp size={15} /> {t('voice.call.leave')}
            </button>
          </>
        )}
        <button type="button" aria-expanded={options} aria-label={t('voice.options')} title={t('voice.options')} onClick={() => { setOptions((o) => !o); sfx.play('tick', { volume: 0.4 }) }}
          className={cn('chip grid size-7 place-items-center text-sm', options && 'chip-lit')}><span aria-hidden>⚙</span></button>
      </div>
      {live && <p className="mt-1 text-[10px] opacity-70">{phone ? t('voice.holdMic') : richT(t, 'voice.holdKey', { key: <Kbd>V</Kbd> })}</p>}
      {pets.size > 0 && ttsSupported() && (
        <label className="mt-1.5 flex cursor-pointer items-start gap-2 text-[11px]">
          <input type="checkbox" checked={petTts} onChange={(e) => { setPetTts(e.target.checked); sfx.play('tick', { volume: 0.5 }) }} className="mt-0.5 accent-[var(--berry)]" />
          <span><b>{t('voice.pet.tts')}</b><span className="block leading-snug opacity-80">{t('voice.pet.ttsDesc')}</span></span>
        </label>
      )}
      {options && <div className="mt-2 border-t border-current/15 pt-2"><VoiceSettings /></div>}
    </section>
  )
}

/** the "mute for me" toggle on a tile. Local only: nothing is sent, the others never know. aria-pressed = muted for me. */
function HushButton({ hushKey, name }: { hushKey: string; name: string }) {
  const t = useT()
  const on = useVoice((s) => !!s.hush[hushKey])
  return (
    <button type="button" aria-pressed={on} aria-label={t('voice.hush.aria', { name })} title={t(on ? 'voice.hush.titleOn' : 'voice.hush.titleOff', { name })} data-voice-hush={hushKey}
      onClick={() => { setPlayerHush(hushKey, !on); sfx.play(on ? 'pop' : 'tick', { volume: 0.5 }) }}
      className={cn(
        'absolute -top-1.5 -left-1.5 z-[3] grid size-6 place-items-center rounded-full ring-2 ring-[var(--paper,#f6ecd8)] transition-transform before:absolute before:-inset-1.5 before:content-[""] active:scale-90',
        on ? 'bg-[var(--berry)] text-white' : 'bg-[var(--chip-bot)] text-[var(--candle)] opacity-90 hover:opacity-100',
      )}>
      <IconSpeaker size={13} off={on} />
    </button>
  )
}

function PersonTile({ user, avatar, r, mine, hushed }: { user: string; avatar: Parameters<typeof playerLook>[1]; r: RosterSlot | undefined; mine: boolean; hushed: boolean }) {
  const t = useT()
  const off = !r
  const mutedish = r && (r.muted || r.hostMuted || !r.mic)
  const tip = off ? t('voice.call.tipOff', { name: user }) : t(r.hostMuted ? 'voice.call.tipHostMuted' : r.deaf ? 'voice.call.tipDeaf' : r.muted ? 'voice.call.tipMuted' : !r.mic ? 'voice.call.tipListening' : 'voice.call.tipIn', { name: user })
  return (
    <li title={tip} data-call-tile={user} className={cn('relative flex w-14 flex-col items-center gap-0.5', off && !hushed && 'opacity-45 grayscale-[0.6]', hushed && 'opacity-80')}>
      <span className="relative">
        <span className={cn('block rounded-full', hushed && 'grayscale-[0.7]')}><Portrait look={playerLook(user, avatar)} size={40} label={tip} /></span>
        {!off && <SpeakingRing user={user} />}
        {!off && (
          <span aria-hidden className={cn('absolute -right-1 -bottom-1 grid size-[18px] place-items-center rounded-full ring-2 ring-[var(--paper,#f6ecd8)]', mutedish ? 'bg-[var(--berry)] text-white' : 'bg-[var(--chip-bot)] text-[var(--candle)]')}>
            {r.deaf ? <IconMuffs size={11} off /> : <IconMic size={11} off={!!mutedish} />}
          </span>
        )}
        {!mine && (!off || hushed) && <HushButton hushKey={user} name={user} />}
      </span>
      <span className="w-full truncate text-center text-[10px] font-semibold">{user}</span>
    </li>
  )
}

/** a companion in the call: its owner's tile, then this one (paw badge, speaking glow, thinking dots, mute-for-me, owner: hold to talk) */
function PetTile({ pet, mine, hushed }: { pet: RosterSlot; mine: boolean; hushed: boolean }) {
  const t = useT()
  const c = useGame((s) => s.companions[pet.user])
  const speaking = usePetCall((s) => !!s.speaking[pet.user])
  const kind = pet.petKind ?? c?.kind ?? 'claude'
  const status: PetStatus = c ? petStatus(c) : 'idle'
  const name = pet.name ?? c?.name ?? 'Pet'
  const thinking = status === 'thinking' || status === 'solving'
  const tip = `${name} — ${t(PET_STATE[status])}`
  return (
    <li title={tip} data-call-tile={`pet:${pet.owner}`} data-pet-state={speaking ? 'speaking' : status} className={cn('relative flex w-14 flex-col items-center gap-0.5', hushed && 'opacity-80')}>
      <span className="relative">
        <span className={cn('block overflow-hidden rounded-full ring-2 ring-[var(--glow)]', hushed && 'grayscale-[0.7]')}><PetPortrait kind={kind} size={40} state={status === 'napping' ? 'paused' : thinking ? 'thinking' : undefined} /></span>
        <span aria-hidden data-speaking={speaking ? '1' : '0'} className={cn(css.ring, 'pointer-events-none absolute rounded-full')} style={{ inset: -3, ['--lvl' as string]: speaking ? 0.6 : 0 }} />
        <span aria-hidden className="absolute -right-1 -bottom-1 grid size-[18px] place-items-center rounded-full bg-[var(--chip-bot)] text-[var(--candle)] ring-2 ring-[var(--paper,#f6ecd8)]"><IconPaw size={11} /></span>
        {thinking && !speaking && <span aria-hidden className="absolute -top-2 -right-1 flex gap-[2px] rounded-full bg-[var(--paper,#f6ecd8)] px-1 py-[3px] text-[var(--ink,#3a2a1a)] shadow"><i className="size-[3px] animate-pulse rounded-full bg-current" /><i className="size-[3px] animate-pulse rounded-full bg-current [animation-delay:.2s]" /><i className="size-[3px] animate-pulse rounded-full bg-current [animation-delay:.4s]" /></span>}
        <HushButton hushKey={petHushKey(pet.owner ?? '')} name={name} />
      </span>
      <span className="w-full truncate text-center text-[10px] font-semibold">{name}</span>
      {mine && <TalkButton petId={pet.user} name={name} />}
    </li>
  )
}

/** hold to speak to my own pet: released = the clip is transcribed on the server and put in the pet's inbox */
function TalkButton({ petId, name }: { petId: string; name: string }) {
  const t = useT()
  const st = usePetTalk((s) => s.state)
  const mine = usePetTalk((s) => s.pet) === petId
  const state = mine ? st : 'idle'
  if (!talkSupported()) return null
  const label = t('voice.talk.aria', { name })
  const stop = () => endTalk()
  return (
    <button type="button" data-voice-talk={petId} aria-label={label} title={label} aria-pressed={state === 'rec'} disabled={state === 'sending'}
      onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture?.(e.pointerId); void beginTalk(petId) }}
      onPointerUp={stop} onPointerCancel={() => endTalk(true)} onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); void beginTalk(petId) } }}
      onKeyUp={(e) => { if (e.key === ' ' || e.key === 'Enter') stop() }}
      className={cn('chip mt-0.5 grid h-6 w-full touch-none place-items-center select-none', state === 'rec' && 'chip-lit', state === 'sending' && 'opacity-60')}>
      {state === 'sending' ? <span aria-hidden className="text-[10px]">…</span> : <IconMic size={13} off={false} />}
    </button>
  )
}

/** what the pet heard from me (plain text) and whether the agent has actually read it */
function MyTalk() {
  const t = useT()
  const { state, text, error, pet } = usePetTalk()
  const name = useVoice((s) => s.roster.find((r) => isPet(r) && r.user === pet)?.name) ?? ''
  if (state === 'idle') return null
  let line: string
  if (state === 'rec') line = t('voice.talk.rec', { name })
  else if (state === 'sending') line = t('voice.talk.sending')
  else if (state === 'error') line = error ? t(error) : t('voice.talk.fail')
  else line = `“${text}” — ${t(state === 'heard' ? 'voice.talk.heard' : 'voice.talk.sent', { name })}`
  return (
    <p role="status" data-pet-talk={state} className={cn('mt-1.5 rounded-lg px-2 py-1 text-[11px] leading-snug [overflow-wrap:anywhere]', state === 'error' ? 'bg-[var(--berry)]/20' : 'bg-black/10', state === 'rec' && 'animate-pulse')}>{line}</p>
  )
}
