'use client'
import type { CSSProperties } from 'react'
import type { MemberState, RoomSummary, Phase, NextRoom } from '@/lib/game/protocol'
import { sfx } from '@/lib/audio/lazy'
import { AvatarPreview } from './AvatarPreview'
import { BusyButton } from '@/components/ui/BusyButton'
import { useAnotherTale } from '@/components/game/hud/AnotherTale'
import f from './scene/front.module.css'
import { useT, rich } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'

export const MAX_SEATS = 6

/** What /ways tells us about a tale (title, tagline, mood colours). */
export type WayInfo = { id: number; title: string; tagline: string; theme: 'light' | 'dark'; palette?: { sky: string; accent: string; glow: string } }

/** A cosy candle (light tales) or a crescent moon with a bat-shaped cloud (gently spooky ones), in paper layers. */
export function ThemeGlyph({ theme, className = '' }: { theme: 'light' | 'dark'; className?: string }) {
  const t = useT()
  if (theme === 'dark') {
    return (
      <svg viewBox="0 0 44 44" className={className} role="img" aria-label={t('lobby.card.spookyLabel')}>
        <circle cx={22} cy={22} r={19} fill="#2a2440" />
        <path d="M27 9 A13 13 0 1 0 31 31 A10 10 0 1 1 27 9 Z" fill="#e8e1ff" />
        {[[11, 12], [33, 17], [14, 33]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={1.1} fill="#9df5e2" />)}
        <path d="M22 26 q2 -3 4 0 q2 -2 3 1 q-3 -1 -3.5 2 q-1 -2 -3.5 -3 Z" fill="#14111f" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 44 44" className={className} role="img" aria-label={t('lobby.card.cosyLabel')}>
      <circle cx={22} cy={22} r={19} fill="#fff1d6" />
      <circle cx={22} cy={15} r={9} fill="#ffd68a" opacity={0.55} />
      <rect x={16} y={20} width={12} height={16} rx={2} fill="#b8323f" />
      <path d="M16 23 q3 2 6 0 q3 -2 6 0 v-3 h-12 Z" fill="#f7fbff" />
      <path d="M22 8 Q26 13 24.5 16 Q23.5 18.5 22 18.5 Q20.5 18.5 19.5 16 Q18 13 22 8 Z" fill="#ffb347" />
      <path d="M22 12.5 Q23.6 15 23 16.6 Q22.6 17.6 22 17.6 Q21.4 17.6 21 16.6 Q20.4 15 22 12.5 Z" fill="#fff4c2" />
      <path d="M12 36 h20" stroke="#7a4a2c" strokeWidth={3} strokeLinecap="round" />
    </svg>
  )
}

function Seats({ taken }: { taken: number }) {
  const t = useT()
  const left = Math.max(0, MAX_SEATS - taken)
  return (
    <span className="inline-flex items-center gap-1.5" aria-label={t('lobby.seats.ofTotal', { left, total: MAX_SEATS })}>
      <span className={f.seats} aria-hidden>
        {Array.from({ length: MAX_SEATS }, (_, i) => <span key={i} className={`${f.seat} ${i < taken ? '' : f.seatFree}`} />)}
      </span>
      <span>{left === 1 ? t('lobby.seats.one') : t('lobby.seats.other', { count: left })}</span>
    </span>
  )
}

/** Room summaries may grow a `day` / `tagline` later; read them if they are there. */
type Summary = RoomSummary & { day?: number; tagline?: string }

export function TaleCard({ room, way, joining, onJoin }: { room: Summary; way?: WayInfo; joining: string | null; onJoin: (code: string) => void }) {
  const t = useT()
  const playing = room.status !== 'lobby'
  const tagline = room.tagline ?? way?.tagline
  const tint = way?.palette?.accent
  const busy = joining === room.code
  return (
    <article className={`${f.tale} ${room.theme === 'dark' ? f.taleDark : ''}`} style={tint ? ({ '--tale-tint': tint } as CSSProperties) : undefined}
      onMouseEnter={() => sfx.play('hover', { volume: 0.12 })}>
      <ThemeGlyph theme={room.theme} className={f.taleGlyph} />
      <div className="min-w-0 pl-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className={`${f.status} ${playing ? f.statusPlay : f.statusLobby}`}>
            {playing ? (room.day ? t('lobby.card.day', { day: room.day }) : t('lobby.card.underWay')) : t('lobby.card.gathering')}
          </span>
          <span className="font-mono text-[11px] font-bold tracking-[0.2em] opacity-60">{room.code}</span>
        </div>
        <h4 className="mt-0.5 truncate font-display text-lg leading-tight">{room.wayTitle}</h4>
        {tagline && <p className="truncate text-xs italic opacity-80">{tagline}</p>}
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-semibold opacity-85">
          <span className="truncate">{rich(t('lobby.card.host'), { name: room.name, host: <b>{room.host}</b> })}</span>
          <Seats taken={room.members} />
        </p>
      </div>
      <BusyButton onClick={() => onJoin(room.code)} busy={busy} disabled={!!joining} aria-label={busy ? t('lobby.card.joining', { name: room.name }) : t('lobby.card.joinNamed', { name: room.name })}
        className="btn-primary self-center px-4 py-2 text-sm">
        {t('lobby.join.button')}
      </BusyButton>
    </article>
  )
}

export type Resume = {
  code: string
  name?: string
  title?: string
  tagline?: string
  theme?: 'light' | 'dark'
  status?: 'lobby' | 'playing' | 'finished'
  day?: number
  phase?: Phase
  members?: MemberState[]
  /** finished tales: a friend already started the group's next one */
  nextRoom?: NextRoom | null
}

/** A finished tale is a keepsake, not a trap: read the storybook, or shake the globe again with the same friends. */
function FinishedActions({ resume }: { resume: Resume }) {
  const t = useT()
  const { go, busy, error } = useAnotherTale(resume.code)
  const next = resume.nextRoom
  return (
    <div className="flex flex-col items-stretch gap-2 sm:items-end">
      <div className="flex flex-wrap items-center gap-2">
        <a href={`/room/${resume.code}/chronicle`} onClick={() => sfx.play('paper')} className="chip inline-flex items-center gap-2 px-4 py-2.5 font-bold">
          {t('lobby.finished.chronicle')}
        </a>
        <BusyButton onClick={(e) => void go(e)} busy={busy} busyLabel={t('lobby.finished.busy')} className="btn-primary btn-pine flex items-center gap-2 px-5 py-2.5 text-lg">
          {next ? <>{t('lobby.finished.joinNext', { name: next.by })} <span aria-hidden>🎄</span></> : <>{t('lobby.finished.startNew')} <span aria-hidden>🎄</span></>}
        </BusyButton>
      </div>
      {error && <p role="alert" className="text-xs font-bold">{error}</p>}
    </div>
  )
}

const PHASE: Record<Phase, DictKey> = {
  intro: 'lobby.phase.intro', activities: 'lobby.phase.activities', vote: 'lobby.phase.vote',
  twist: 'lobby.phase.twist', finale: 'lobby.phase.finale', done: 'lobby.phase.done',
}

/** Shown when /auth/me says you already belong to a room: one tap back into your tale. */
export function ContinueCard({ resume, going, onGo }: { resume: Resume; going: boolean; onGo: () => void }) {
  const t = useT()
  const { status = 'lobby', day = 1 } = resume
  const where = status === 'finished'
    ? resume.nextRoom ? t('lobby.resume.nextStarted', { name: resume.nextRoom.by, title: resume.nextRoom.title }) : t('lobby.resume.ended')
    : status === 'lobby' ? t('lobby.resume.gathering')
    : t('lobby.resume.playing', { day, phase: t(PHASE[resume.phase ?? 'activities']) })
  const ms = resume.members ?? []
  return (
    <section className="frame animate-rise relative mt-6 overflow-hidden p-5 sm:p-6" aria-label={t('lobby.resume.label')}>
      <span className={f.ember} aria-hidden />
      <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center">
        <ThemeGlyph theme={resume.theme ?? 'light'} className="size-14 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold tracking-[0.3em] uppercase opacity-70">{status === 'finished' ? t('lobby.resume.last') : t('lobby.resume.label')}</p>
          <h2 className="truncate font-display text-3xl leading-tight font-normal">{resume.title ?? resume.name ?? t('lobby.resume.room', { code: resume.code })}</h2>
          {resume.tagline && <p className="truncate text-sm italic opacity-80">{resume.tagline}</p>}
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <span className="opacity-90">{where}</span>
            {status === 'playing' && (
              <span className={f.dayPips} aria-hidden>
                {[1, 2, 3, 4, 5].map((d) => <span key={d} className={`${f.pip} ${d < day ? f.pipDone : d === day ? f.pipNow : ''}`} />)}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3 sm:flex-col sm:items-end">
          {ms.length > 0 && (
            <div className="flex -space-x-2" aria-label={t('lobby.resume.friends', { count: ms.length, names: ms.map((m) => m.username).join(', ') })}>
              {ms.slice(0, 6).map((m) => (
                <span key={m.userId} title={m.username} className={`grid size-9 place-items-center overflow-hidden rounded-full bg-[#fbeedb] ring-2 ${m.online ? 'ring-[color:var(--glow)]' : 'ring-black/30 opacity-75'}`}>
                  <AvatarPreview look={m.avatar} headOnly size={28} />
                </span>
              ))}
            </div>
          )}
          {status === 'finished' ? <FinishedActions resume={resume} /> : <BusyButton onClick={onGo} busy={going} busyLabel={t('lobby.resume.busy')} className="btn-primary ml-auto flex items-center gap-2 px-6 py-3 text-lg sm:ml-0">
            {t('lobby.resume.continue')} <span aria-hidden>🏮</span>
          </BusyButton>}
        </div>
      </div>
    </section>
  )
}
