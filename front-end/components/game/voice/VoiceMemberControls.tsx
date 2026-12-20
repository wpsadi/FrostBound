'use client'
/**
 * The voice section of a friend's member card: their call status, a personal volume slider, "hush" (mute
 * just for me), and — for the host — "mute for the room".
 */
import { useId } from 'react'
import { useVoice } from '@/lib/voice/store'
import { hostMute, setPlayerHush, setPlayerVolume } from '@/lib/voice/client'
import { useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { cn } from '@/components/ui/cn'
import { IconMic } from './icons'
import { useT } from '@/lib/i18n/client'

export function VoiceMemberControls({ user }: { user: string }) {
  const t = useT()
  const id = useId()
  const slot = useVoice((s) => s.roster.find((r) => r.user === user) ?? null)
  const live = useVoice((s) => s.phase === 'live' || s.phase === 'reconnecting')
  const vol = useVoice((s) => s.vol[user] ?? 1)
  const hush = useVoice((s) => s.hush[user] === true)
  const amHost = useGame((s) => !!s.room && s.room.members.some((m) => m.isHost && m.username === s.room!.you.username))
  if (!live) return null
  const pct = Math.round(vol * 100)
  const inCall = !!slot && slot.inCall !== false
  return (
    <div className="mt-2 text-xs phone-l:mt-1" data-voice-member={user}>
      <div className="flex items-center gap-1.5 font-bold">
        <IconMic size={13} off={!inCall || slot?.muted || slot?.hostMuted} />
        <span>{!inCall ? t('voice.member.notIn') : slot?.hostMuted ? t('voice.member.hostMuted') : slot?.muted ? t('voice.member.muted') : slot?.deaf ? t('voice.member.deafened') : t('voice.member.in')}</span>
      </div>
      {inCall && (
        <>
          <label htmlFor={`${id}v`} className="mt-1 flex justify-between"><span>{t('voice.member.volume')}</span><span className="tabular-nums opacity-80">{hush ? t('voice.member.hushed') : `${pct}%`}</span></label>
          <input id={`${id}v`} type="range" min={0} max={150} step={5} value={hush ? 0 : pct} disabled={hush}
            className="range-ribbon" style={{ ['--pct' as string]: `${(hush ? 0 : pct) / 1.5}%` }}
            onChange={(e) => setPlayerVolume(user, Number(e.target.value) / 100)} />
          <div className="mt-1 flex gap-1.5">
            <button type="button" aria-pressed={hush} onClick={() => { setPlayerHush(user, !hush); sfx.play('tick', { volume: 0.5 }) }}
              className={cn('chip flex-1 px-2 py-0.5 text-[11px] font-bold')}>{hush ? t('voice.member.unhush') : t('voice.member.hush')}</button>
            {amHost && (
              <button type="button" aria-pressed={!!slot?.hostMuted} onClick={() => { hostMute(user, !slot?.hostMuted); sfx.play('pop', { volume: 0.5 }) }}
                className="chip flex-1 px-2 py-0.5 text-[11px] font-bold">{slot?.hostMuted ? t('voice.member.letTalk') : t('voice.member.muteRoom')}</button>
            )}
          </div>
        </>
      )}
    </div>
  )
}
