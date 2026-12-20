'use client'
/**
 * <VoiceSettings/> — the call's options (microphone picker, open mic vs push-to-talk, Village whisper). Shown under the ⚙ of the
 * call panel (<RoomCall/>). Joining, leaving, muting and deafening live in that panel only.
 */
import { useEffect, useId } from 'react'
import { useVoice } from '@/lib/voice/store'
import { setDevice, setMode, setWhisper, refreshDevices } from '@/lib/voice/client'
import { sfx } from '@/lib/audio/sfx'
import { Select, Kbd } from '@/components/ui/Field'
import { cn } from '@/components/ui/cn'
import { useT } from '@/lib/i18n/client'
import { richT } from '@/lib/i18n/rich'

export function VoiceSettings() {
  const t = useT()
  const id = useId()
  const phase = useVoice((s) => s.phase)
  const mode = useVoice((s) => s.mode)
  const whisper = useVoice((s) => s.whisper)
  const deviceId = useVoice((s) => s.deviceId)
  const devices = useVoice((s) => s.devices)
  const codec = useVoice((s) => s.codec)
  const live = phase !== 'idle' && phase !== 'replaced'
  useEffect(() => { void refreshDevices() }, [])

  return (
    <div className="text-xs">
      <label htmlFor={`${id}d`} className="font-bold">{t('voice.set.mic')}</label>
      <Select id={`${id}d`} value={deviceId} onChange={(e) => { setDevice(e.target.value); sfx.play('tick', { volume: 0.5 }) }}
        className="mt-0.5 w-full py-1 text-xs" onFocus={() => void refreshDevices()}>
        <option value="">{t('voice.set.default')}</option>
        {devices.filter((d) => d.deviceId && d.deviceId !== 'default').map((d, i) => (
          <option key={d.deviceId} value={d.deviceId}>{d.label || t('voice.set.micN', { n: i + 1 })}</option>
        ))}
      </Select>

      <div role="radiogroup" aria-label={t('voice.set.howTalk')} className="mt-1.5 grid grid-cols-2 gap-1">
        {([['open', t('voice.set.open'), t('voice.set.openHint')], ['ptt', t('voice.set.ptt'), t('voice.set.pttHint')]] as const).map(([m, name, hint]) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} title={hint}
            onClick={() => { setMode(m); sfx.play('tick', { volume: 0.5 }) }}
            className={cn('chip px-1.5 py-1 text-[11px] font-bold', mode !== m && 'opacity-60')}>
            {name}
          </button>
        ))}
      </div>
      {mode === 'ptt' && <p className="mt-1 text-[11px] opacity-80">{richT(t, 'voice.set.pttNote', { key: <Kbd>V</Kbd> })}</p>}

      <label className="mt-1.5 flex cursor-pointer items-start gap-2">
        <input type="checkbox" checked={whisper} onChange={(e) => { setWhisper(e.target.checked); sfx.play('tick', { volume: 0.5 }) }} className="mt-0.5 accent-[var(--berry)]" />
        <span>
          <b>{t('voice.set.whisper')}</b>
          <span className="block text-[11px] leading-snug opacity-80">{t('voice.set.whisperDesc')}</span>
        </span>
      </label>
      {codec && live && <p className="mt-1 text-[10px] opacity-60">Voice codec: {codec === 'opus' ? 'Opus 24 kbps' : 'μ-law 16 kHz (compat)'}</p>}
    </div>
  )
}
