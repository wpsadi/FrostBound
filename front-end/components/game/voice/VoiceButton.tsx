'use client'
/**
 * <VoiceButton/> — the Talk button of the touch HUD (thumb cluster): the mic, plus a ▾ that opens THE call panel
 * (<RoomCall/>: who is here, mute-for-me, the companion pet, captions, deafen, leave, mic options) in a popover.
 * On desktop the same panel is docked in the Party zone instead, so the call lives in exactly one place per screen.
 *
 *   not in the call  → tap: join (friendly pre-prompt the first time)
 *   in the call      → tap: mute / unmute · hold (≥ 0.28 s, also on phones): push-to-talk while held
 */
import { useState } from 'react'
import { useVoice } from '@/lib/voice/store'
import { usePetCall } from '@/lib/voice/pet'
import { sfx } from '@/lib/audio/sfx'
import { Popover } from '@/components/ui/Popover'
import { IconChevron } from '@/components/ui/icons'
import { cn } from '@/components/ui/cn'
import { usePhoneLandscape } from '../mobile/media'
import { IconPaw } from './icons'
import { MicButton } from './MicButton'
import { RoomCall } from './RoomCall'
import { VoiceLayer } from './VoiceLayer'
import { useT } from '@/lib/i18n/client'

export function VoiceButton({ className, size }: { className?: string; size?: number }) {
  const t = useT()
  const phone = usePhoneLandscape()
  const [open, setOpen] = useState(false)
  // a pet line on its way while the panel is shut: a little paw pulses on the ▾ so captions are never missed
  const petHere = useVoice((s) => s.roster.some((r) => r.kind === 'pet'))
  const petSpeaks = usePetCall((s) => Object.keys(s.speaking).length > 0)
  const petTalks = petHere && petSpeaks

  return (
    <div className={cn('relative flex items-center gap-1', className)}>
      <VoiceLayer />
      <MicButton d={size ?? (phone ? 58 : 42)} />
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        label={t('voice.call.aria')}
        side="top"
        align="center"
        cardClassName="w-72 phone-l:w-80 phone-l:max-h-[70vh] phone-l:overflow-auto"
        trigger={
          <button type="button" aria-expanded={open} aria-label={t('voice.options')} onClick={() => { setOpen((o) => !o); sfx.paper(open ? 'close' : 'open', { volume: 0.4 }) }}
            className="relative grid h-7 w-5 place-items-center rounded-md opacity-80 hover:opacity-100 phone-l:h-9 phone-l:w-6">
            <IconChevron size={14} dir="up" />
            {petTalks && !open && <IconPaw size={11} className="absolute -top-1 -left-1 animate-pulse text-[var(--candle)]" />}
          </button>
        }
      >
        <RoomCall className="p-1" onLeft={() => setOpen(false)} />
      </Popover>
    </div>
  )
}
