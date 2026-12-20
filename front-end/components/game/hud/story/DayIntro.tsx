'use client'
/**
 * <DayIntro/> — a hanging scroll that unrolls at the start of each day:
 *   "Previously…" (day.recap; days 2–5) → today's goal (day.goal) → the three stations and why they matter.
 * <TodayGoal/> — a tiny persistent goal line for the HUD (tap to peek at today's stations).
 * Both degrade gracefully when recap/goal/why are missing.
 */
import { useEffect, useState } from 'react'
import { sfx } from '@/lib/audio/sfx'
import { useGame, type ClientDay, type ClientWay } from '@/lib/store'
import { activityWhy, firstSentence, txt, type RoomState } from './cast'
import { StoryText } from './NameCards'
import { StoryStyles } from './StoryStyles'
import { More } from '@/components/ui/More'
import { useDaily } from '../../daily/store'
import { useT, tNow } from '@/lib/i18n/client'

/** whatever follows the recap's first sentence (shown behind "more ›") */
function recapRest(recap: string): string | undefined {
  const first = firstSentence(recap)
  return first ? txt(recap.slice(recap.indexOf(first) + first.length)) : undefined
}

export const KIND_ICON: Record<string, string> = {
  cipher: '🔐', riddle: '❓', sequence: '🔔', rhythm: '🥁', hidden: '🔎', match: '🃏', sort: '📚', catch: '🧺',
  dig: '⛏️', route: '🗺️', quiz: '📜', fib: '🤥', sketch: '✏️', pitch: '🎤', count: '🔢', mix: '🥣', maze: '🌀',
}

function recapFor(room: RoomState, day: number, d: ClientDay): string | undefined {
  if (day < 2) return undefined
  const r = txt(d.recap)
  if (r) return r
  const chron = room.chronicle?.find((c) => c.day === day - 1)?.text
  if (txt(chron)) {
    const sentences = chron!.trim().match(/[^.!?…]+[.!?…]+/g)
    return sentences ? sentences.slice(0, 2).join(' ').trim() : chron!.trim()
  }
  return txt(room.voteResults?.[String(day - 1)]?.outcome)
}

export function goalFor(way: ClientWay, d: ClientDay): string {
  const place = txt(d.locationName) ?? tNow('story.todaysLocation')
  const meter = txt(way.meter?.name)
  return txt(d.goal) ?? (meter ? tNow('story.defaultDayGoal', { place, meter }) : tNow('story.defaultDayGoalGlow', { place }))
}

export type DayIntroProps = {
  /** day number 1..5 (default: room.day) */
  day?: number
  /** shows a "Let's go" button and calls this when pressed */
  onDone?: () => void
  className?: string
}

export function DayIntro({ day: dayProp, onDone, className = '' }: DayIntroProps) {
  const t = useT()
  const room = useGame((s) => s.room)
  const day = dayProp ?? room?.day ?? 1
  const d = room?.way?.days?.[day - 1]
  // the personal "Previously…" recap already told this day's story on this device → no second recap here
  const recapped = useDaily((s) => s.recapDay === `${room?.code}:${day}`)

  useEffect(() => {
    if (d) sfx.play('open', { volume: 0.6 })
  }, [d])

  if (!room || !d) return null
  const recap = recapped ? undefined : recapFor(room, day, d)
  const goal = goalFor(room.way, d)
  const total = room.way.days.length || 5

  return (
    // phones held sideways: a wide, short scroll — the day + goal on the left, the stations on the right
    <div className={`relative mx-auto w-[min(560px,100%)] font-sans phone-l:w-[min(760px,100%)] ${className}`}>
      <StoryStyles />
      {/* the rod the scroll hangs from */}
      <div aria-hidden className="relative z-10 mx-[-10px] h-4 rounded-full phone-l:h-3 bg-[linear-gradient(180deg,var(--rod-1),var(--rod-2)_60%,var(--rod-3))] shadow-[0_4px_8px_rgba(0,0,0,0.5)]">
        <span className="absolute top-1/2 -left-2 size-5 -translate-y-1/2 rounded-full bg-[radial-gradient(circle_at_35%_30%,var(--brass-hi),var(--brass)_50%,var(--brass-lo))]" />
        <span className="absolute top-1/2 -right-2 size-5 -translate-y-1/2 rounded-full bg-[radial-gradient(circle_at_35%_30%,var(--brass-hi),var(--brass)_50%,var(--brass-lo))]" />
      </div>
      <div className="paper fbs-unroll -mt-1.5 px-5 pt-5 pb-5 sm:px-7 phone-l:grid phone-l:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] phone-l:gap-x-5 phone-l:px-5 phone-l:pt-3.5 phone-l:pb-3">
        <div className="contents phone-l:block phone-l:min-w-0">
        <div className="flex items-center justify-between gap-3">
          <span className="chip px-2.5 py-0.5 text-[11px] font-extrabold tracking-[0.18em] uppercase">{t('story.dayOf', { day, total })}</span>
          <span className="flex gap-1.5" aria-hidden>
            {Array.from({ length: total }, (_, i) => (
              <span
                key={i}
                className="size-2.5 rounded-full"
                style={{
                  background: i + 1 < day ? 'var(--rim)' : i + 1 === day ? 'var(--act)' : 'color-mix(in srgb, var(--paper-ink) 18%, transparent)',
                  boxShadow: i + 1 === day ? '0 0 10px var(--glow)' : undefined,
                }}
              />
            ))}
          </span>
        </div>
        <h2 className="mt-3 font-display text-3xl leading-tight sm:text-4xl phone-l:mt-1.5 phone-l:text-[1.6rem] phone-l:leading-[1.1]">{d.title}</h2>
        {txt(d.locationName) && <div className="mt-0.5 text-sm italic opacity-80 phone-l:text-[12px]">📍 {d.locationName}</div>}

        {recap && (
          <section className="fbs-rise mt-4 border-l-2 pl-3 phone-l:mt-2" style={{ borderColor: 'var(--paper-edge)', animationDelay: '250ms' }}>
            <div className="font-display text-lg italic opacity-80 phone-l:text-[15px] phone-l:leading-tight">{t('story.previously')}</div>
            <p className="mt-0.5 font-display text-[16px] leading-snug phone-l:text-[13.5px]">
              <StoryText text={firstSentence(recap) ?? recap} />
              {recapRest(recap) && <> <More inline><StoryText text={recapRest(recap)!} /></More></>}
            </p>
          </section>
        )}

        <section className="fbs-rise mt-4 rounded-2xl p-3 phone-l:mt-2.5 phone-l:p-2.5" style={{ animationDelay: '450ms', background: 'color-mix(in srgb, var(--glow) 22%, transparent)', boxShadow: 'inset 0 0 0 1.5px color-mix(in srgb, var(--rim) 55%, transparent)' }}>
          <div className="text-[11px] font-extrabold tracking-[0.2em] uppercase opacity-70">🎯 {t('story.todaysGoal')}</div>
          <StoryText as="p" text={goal} className="mt-1 font-display text-xl leading-snug phone-l:mt-0.5 phone-l:text-[15.5px]" />
        </section>
        </div>

        <div className="contents phone-l:flex phone-l:min-w-0 phone-l:flex-col phone-l:justify-center">
        <div aria-hidden className="hidden text-[10px] font-extrabold tracking-[0.2em] uppercase opacity-75 phone-l:mb-1 phone-l:block">{t('story.todaysStations')}</div>
        <ol className="mt-4 grid gap-2.5 phone-l:mt-0 phone-l:gap-1.5">
          {d.activities.map((a, i) => {
            const st = room.activities?.[a.id]?.status
            const why = firstSentence(activityWhy(a) ?? a.story)
            return (
              <li
                key={a.id}
                className="fbs-rise flex items-start gap-3 rounded-xl p-2 phone-l:gap-2.5 phone-l:p-1.5"
                style={{ animationDelay: `${650 + i * 160}ms`, background: 'color-mix(in srgb, var(--paper-ink) 5%, transparent)' }}
              >
                <span
                  className="grid size-10 shrink-0 place-items-center rounded-full text-xl phone-l:size-9 phone-l:text-lg"
                  style={{ background: 'radial-gradient(circle at 35% 30%, rgba(255,255,255,.7), transparent 50%), var(--paper-2)', boxShadow: '0 0 0 2px var(--rim), 0 3px 6px rgba(0,0,0,.25)' }}
                >
                  {st === 'done' ? '✅' : KIND_ICON[a.kind] ?? '✨'}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="font-display text-lg leading-tight phone-l:text-[15.5px]">{a.title}</span>
                    {st === 'done' && <span className="text-[11px] font-extrabold text-[color:var(--ink-good)] uppercase">{t('story.done')}</span>}
                  </div>
                  {why && <StoryText as="p" text={why} className="text-[13px] leading-snug opacity-85 phone-l:line-clamp-2 phone-l:text-[12px]" />}
                </div>
              </li>
            )
          })}
        </ol>

        {onDone && (
          <div className="fbs-rise mt-5 flex justify-center phone-l:mt-2.5 phone-l:justify-end" style={{ animationDelay: '1150ms' }}>
            <button
              type="button"
              autoFocus
              onClick={() => { sfx.play('bell'); onDone() }}
              className="btn-primary px-7 py-2.5 text-base phone-l:min-h-11 phone-l:px-6 phone-l:py-2"
            >
              {t('story.letsGo')}
            </button>
          </div>
        )}
        </div>
      </div>
    </div>
  )
}

// ───────────── tiny persistent goal line ─────────────
export function TodayGoal({ className = '' }: { className?: string }) {
  const t = useT()
  const room = useGame((s) => s.room)
  const [open, setOpen] = useState(false)
  const d = room?.status === 'playing' ? room.way?.days?.[room.day - 1] : undefined
  const [pulse, setPulse] = useState(0)
  const doneCount = d ? d.activities.filter((a) => room?.activities?.[a.id]?.status === 'done').length : 0
  useEffect(() => { if (doneCount) setPulse((p) => p + 1) }, [doneCount])
  if (!room || !d) return null
  const goal = goalFor(room.way, d)
  return (
    <div className={`relative max-w-[min(440px,calc(100vw-2rem))] font-sans ${className}`}>
      <StoryStyles />
      <button
        type="button"
        aria-expanded={open}
        onClick={() => { setOpen((o) => !o); sfx.play(open ? 'close' : 'open', { volume: 0.5 }) }}
        className="frame frame-flat flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] leading-tight"
      >
        <span aria-hidden className="text-base">🎯</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-extrabold opacity-75">{t('story.dayN', { n: room.day })}{d.title ? ` · ${d.title}` : ''}</span>
          <span className="line-clamp-2">{goal}</span>
        </span>
        <span key={pulse} className={`flex shrink-0 gap-1 ${pulse ? 'animate-pop' : ''}`} aria-label={t('story.stationsDone', { done: doneCount, total: d.activities.length })}>
          {d.activities.map((a) => {
            const done = room.activities?.[a.id]?.status === 'done'
            return (
              <span
                key={a.id}
                className="size-2.5 rounded-full"
                style={{ background: done ? 'var(--rim)' : 'rgba(255,255,255,.18)', boxShadow: done ? '0 0 8px var(--glow)' : 'inset 0 0 0 1px rgba(255,255,255,.35)' }}
              />
            )
          })}
        </span>
      </button>
      {open && (
        <div className="paper fbs-card-in absolute top-full right-0 left-0 z-30 mt-2 p-3 text-[13px]">
          <ul className="grid gap-2">
            {d.activities.map((a) => {
              const done = room.activities?.[a.id]?.status === 'done'
              const why = firstSentence(activityWhy(a) ?? a.story)
              return (
                <li key={a.id} className={`flex gap-2 ${done ? 'opacity-75' : ''}`}>
                  <span aria-hidden>{done ? '✅' : KIND_ICON[a.kind] ?? '✨'}</span>
                  <span className="min-w-0">
                    <span className={`font-display text-[15px] ${done ? 'line-through' : ''}`}>{a.title}</span>
                    {why && <StoryText as="span" text={why} className="block leading-snug opacity-80" />}
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}
