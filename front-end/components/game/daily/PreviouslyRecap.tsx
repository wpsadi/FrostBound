'use client'
/**
 * "Previously, in <tale>…" — the page that greets you when you come back: on a new tale-day since you were
 * last here, or after more than six hours away (including a tab left open overnight). Built from what the
 * room already remembers — the storybook chronicle, the stations (who cracked what, and when), the vote,
 * the log, the snowball tallies and the notes your friends pinned for today — and written to *you*:
 * "You cracked “The Frost Cipher” with Mira · Tom won the snowball fight". Skippable (Esc / Skip / click out).
 *
 * The per-device "last seen" stamp lives in localStorage (store.ts); a first visit never shows a recap —
 * the story opening (its catch-up chapter for late joiners) has that covered.
 *
 * "While you slept…": the narration pages (dawn, twist, finale — with the narrator's personalised text) are
 * kept on the room (room.scenes). Any that played while you were gone flutter onto the recap as a little
 * stack, and missing one is reason enough for the recap to open. Pages this tab received live are skipped.
 * One recap owner: the recap waits for live cutscenes / ceremonies to finish, holds the keepsake and the
 * evening card back while it is up, and tells today's DayIntro scroll to drop its own "Previously…".
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useGame, liveScenes } from '@/lib/store'
import type { SceneEntry } from '@/lib/game/protocol'
import { useCeremony } from '../ceremony/store'
import { sfx } from '@/lib/audio/sfx'
import { Button } from '@/components/ui/Button'
import { useDialog } from '@/components/ui/a11y'
import { burst } from '@/components/ui/burst'
import type { RoomState } from '../hud/story/cast'
import { DailyStyles } from './DailyStyles'
import { chapterLine, deedsForDay, fullStop, names, snowballLeader, type Deed } from './deeds'
import { useNotes } from './notes'
import { AWAY_MS, humanGap, loadSeen, saveSeen, useDaily, type Seen } from './store'
import { useT } from '@/lib/i18n/client'

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V']
const SAVE_EVERY = 30_000

type Recap = { since: Seen; reason: 'newday' | 'away' | 'missed'; key: number }

/** narration pages that played while you were gone (not the bare "Evening Vote" question), oldest first */
function missedScenes(scenes: SceneEntry[] | undefined, since: number): SceneEntry[] {
  return (scenes ?? []).filter((x) => x.kind !== 'vote' && x.at > since && !liveScenes.has(x.id))
}

export function PreviouslyRecap() {
  const code = useGame((s) => s.room?.code)
  const status = useGame((s) => s.room?.status)
  const [recap, setRecap] = useState<Recap | null>(null)

  useEffect(() => {
    if (!code || status !== 'playing') return
    const stamp = () => {
      const r = useGame.getState().room
      if (r && r.code === code) saveSeen(code, { at: Date.now(), day: r.day, phase: r.phase })
    }
    const check = () => {
      const r = useGame.getState().room
      const seen = loadSeen(code)
      if (!r || r.code !== code || r.status !== 'playing') return
      if (seen) {
        const newday = seen.day < r.day
        const away = Date.now() - seen.at > AWAY_MS
        const missed = missedScenes(r.scenes, seen.at).length > 0
        if (newday || away || missed) {
          setRecap({ since: seen, reason: newday ? 'newday' : away ? 'away' : 'missed', key: Date.now() })
          useDaily.setState({ recapOpen: true, recapDay: `${code}:${r.day}` })
        }
      }
      stamp()
    }
    check() // opening the room
    const t = setInterval(() => { if (document.visibilityState === 'visible') stamp() }, SAVE_EVERY)
    const vis = () => { if (document.visibilityState === 'visible') check(); else stamp() }
    document.addEventListener('visibilitychange', vis)
    window.addEventListener('pagehide', stamp)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis); window.removeEventListener('pagehide', stamp); stamp() }
  }, [code, status])

  // one page at a time: a live story page or an evening ceremony finishes first (the recap keeps its turn)
  const held = useGame((s) => s.cutscenes.length > 0)
  const ceremony = useCeremony((s) => s.stage !== null)
  if (!recap || status !== 'playing' || held || ceremony) return null
  const close = () => { sfx.paper('close'); setRecap(null); useDaily.setState({ recapOpen: false }) }
  return <RecapPage key={recap.key} recap={recap} onClose={close} />
}

function nowLine(room: RoomState, me: string): string {
  const day = room.way.days[room.day - 1]!
  const host = room.members.find((m) => m.isHost)
  const hostName = host?.username === me ? 'you' : host?.username ?? 'the host'
  const done = day.activities.filter((a) => room.activities[a.id]?.status === 'done').length
  switch (room.phase) {
    case 'intro': return `Day ${room.day} dawns over ${day.locationName}. Waiting on ${hostName === 'you' ? 'you' : hostName} to begin.`
    case 'activities': return done ? `${done} of ${day.activities.length} stations cracked at ${day.locationName}. Grab some glory.` : `The stations at ${day.locationName} glow, uncracked. Yours for the taking.`
    case 'vote': return (room.votes[String(room.day)] ?? {})[me] ? 'Bonfire vote: your lantern is in. Very organised.' : 'Bonfire vote: your lantern is unlit. Off you pop!'
    case 'twist':
      if (room.pace === 'daily' && room.dayUnlocksAt && Date.now() < room.dayUnlocksAt) return `Night. The candle burns down to Day ${room.day + 1}. Pin a note?`
      return room.day >= 5 ? 'The last page turns. Finale time.' : `Day ${room.day + 1} is ready. ${hostName === 'you' ? 'You hold' : `${hostName} holds`} the key.`
    case 'finale': return 'The finale. There will be cocoa.'
    default: return ''
  }
}

function RecapPage({ recap, onClose }: { recap: Recap; onClose: () => void }) {
  const tr = useT()
  const room = useGame((s) => s.room)!
  const notes = useNotes()
  const box = useRef<HTMLDivElement>(null)
  const seal = useRef<HTMLSpanElement>(null)
  useDialog(box, onClose)
  useEffect(() => () => useDaily.setState({ recapOpen: false }), [])
  const me = room.you.username
  const spooky = room.way.theme === 'dark'
  const gap = Date.now() - recap.since.at
  // frozen when the page opens: pages that arrive live afterwards are not "missed"
  const [slept] = useState(() => missedScenes(room.scenes, recap.since.at).slice(-4))
  const sleptTwist = new Set(slept.filter((x) => x.kind === 'twist').map((x) => x.day))

  useEffect(() => {
    sfx.paper('open')
    const a = setTimeout(() => sfx.play('chime', { volume: 0.5 }), 400)
    const b = setTimeout(() => { sfx.note(0, 'chimes', 0.6); setTimeout(() => sfx.note(2, 'chimes', 0.6), 180); setTimeout(() => sfx.note(4, 'chimes', 0.9), 360) }, 900)
    const c = setTimeout(() => burst(seal.current, { glyphs: spooky ? ['✦', '☾', '❄'] : ['✦', '❄', '✧'], count: 8, spread: 40 }), 700)
    return () => { clearTimeout(a); clearTimeout(b); clearTimeout(c) }
  }, [spooky])

  // which days to retell: from the day you last saw up to now (at most the last three), skipping empty ones
  const days = useMemo(() => {
    const from = Math.max(1, Math.min(recap.since.day, room.day), room.day - 2)
    const out: { day: number; deeds: Deed[]; chapter: string | null }[] = []
    for (let d = from; d <= room.day; d++) {
      const deeds = deedsForDay(room, d, me)
      // a twist page in "While you slept…" already tells that evening in full
      const chapter = !sleptTwist.has(d) && (d < room.day || room.phase === 'twist' || room.phase === 'finale') ? chapterLine(room, d) : null
      if (deeds.length || chapter) out.push({ day: d, deeds: [...deeds.filter((x) => x.mine), ...deeds.filter((x) => !x.mine)].slice(0, 5), chapter })
    }
    return out
  }, [room, me, recap.since.day, slept]) // eslint-disable-line react-hooks/exhaustive-deps

  // stations friends cracked while you were away
  const whileAway = useMemo(() => {
    const who = new Set<string>()
    let n = 0
    for (const st of Object.values(room.activities)) {
      if (st.status === 'done' && (st.at ?? 0) > recap.since.at && !st.by.includes(me)) { n++; st.by.forEach((u) => who.add(u)) }
    }
    return n ? `Meanwhile, ${names([...who], me)} cracked ${n} station${n === 1 ? '' : 's'}. ${n > 1 ? 'Show-offs.' : 'Respect.'}` : null
  }, [room.activities, recap.since.at, me])

  const leader = snowballLeader(room)
  const todayNotes = notes.filter((n) => n.day === room.day)
  const online = room.members.filter((m) => m.online && m.username !== me).map((m) => m.username)
  const greeting = recap.reason === 'newday'
    ? `Welcome back, ${me}! Last seen: Day ${recap.since.day}${gap > 60_000 ? `, ${humanGap(gap)} ago` : ''}.`
    : recap.reason === 'missed'
      ? `Welcome back, ${me}! The narrator kept the pages for you.`
      : `Welcome back, ${me}! Away ${humanGap(gap)}. ${spooky ? 'The fog kept your seat warm. Ish.' : 'The snow kept busy.'}`

  return (
    <div className="fbd-veil absolute inset-0 z-[62] flex items-center justify-center p-3 phone-l:pt-[var(--fb-st)] phone-l:pb-[var(--fb-sb)]" onClick={onClose}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="fbd-recap-title" aria-describedby="fbd-recap-greet" tabIndex={-1} onClick={(e) => e.stopPropagation()}
        className="paper paper-bordered fbd-unroll relative max-h-[92svh] w-full max-w-2xl overflow-x-hidden overflow-y-auto px-5 py-5 outline-none [scrollbar-width:thin] sm:px-8 phone-l:max-h-full phone-l:max-w-4xl phone-l:px-5 phone-l:py-3">
        <button type="button" onClick={onClose} className="absolute top-2.5 right-3 z-10 rounded-full px-2.5 py-1 text-xs font-bold tracking-wide uppercase opacity-70 hover:opacity-100 phone-l:min-h-9">Skip ›</button>

        <header className="flex items-start gap-3 pr-14">
          <span ref={seal} className="wax-seal shrink-0 phone-l:hidden" style={{ ['--seal' as string]: '52px', fontSize: 20 }} aria-hidden>{spooky ? '☾' : '❦'}</span>
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold tracking-[0.3em] uppercase opacity-70">Previously, in</p>
            <h2 id="fbd-recap-title" className="font-display text-3xl leading-tight phone-l:text-2xl">{room.way.title}…</h2>
            <p id="fbd-recap-greet" className="mt-1 text-sm opacity-85">{greeting}</p>
          </div>
        </header>

        <div className="mt-3 grid gap-4 phone-l:mt-2 phone-l:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] phone-l:gap-5">
          <div className="min-w-0 space-y-3">
            {slept.length > 0 && <SleptStack scenes={slept} spooky={spooky} />}
            {days.map((d, i) => {
              const dd = room.way.days[d.day - 1]!
              return (
                <section key={d.day} aria-label={`Day ${d.day}`} className="fbd-rise" style={{ animationDelay: `${0.35 + i * 0.25}s` }}>
                  <h3 className="flex items-baseline gap-2 font-display text-lg leading-tight">
                    <span className="text-xs font-extrabold tracking-widest uppercase opacity-60">Chapter {ROMAN[d.day] ?? d.day}</span>
                    <span>{dd.title}</span>
                  </h3>
                  {d.chapter && <blockquote className="mt-1 border-l-2 border-[color:var(--ribbon)] pl-3 font-display text-[15px] italic leading-snug opacity-90 phone-l:text-sm">“{d.chapter}”</blockquote>}
                  {d.deeds.length > 0 && (
                    <ul className="mt-1.5 space-y-0.5">
                      {d.deeds.map((x, j) => (
                        <li key={j} className="flex items-start gap-2 text-sm leading-snug">
                          <span aria-hidden className="w-5 shrink-0 text-center">{x.icon}</span>
                          <span className={x.mine ? 'font-semibold' : ''}>{fullStop(x.text)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )
            })}
            {!days.length && !slept.length && <p className="font-display text-[15px] italic opacity-85">Not much yet. The best bits are coming.</p>}
          </div>

          <aside className="min-w-0 space-y-3 fbd-rise" style={{ animationDelay: `${0.5 + days.length * 0.25}s` }}>
            {whileAway && <p className="text-sm leading-snug"><span aria-hidden>👣 </span>{whileAway}</p>}
            {leader && <p className="text-sm leading-snug"><span aria-hidden>☃️ </span>{leader.u === me ? `You lead the snowball war: ${leader.hits} hits. Nobody is safe.` : `${leader.u} leads the snowball war: ${leader.hits} hits. Revenge is best served cold.`}</p>}
            {todayNotes.length > 0 && (
              <section aria-label={tr('a11y.notesToday')}>
                <h3 className="mb-1 text-xs font-extrabold tracking-widest uppercase opacity-70">Pinned for today</h3>
                <ul className="flex flex-wrap gap-2">
                  {todayNotes.slice(-4).map((n, i) => (
                    <li key={`${n.by}${n.at}`} className="note fbd-note max-w-full px-2.5 py-1.5 text-sm leading-snug" style={{ ['--r' as string]: `${((i * 53) % 5) - 2}deg`, animationDelay: `${0.9 + i * 0.12}s` }}>
                      <span aria-hidden>📌 </span>{n.text}<span className="block text-[11px] italic opacity-70">— {n.by === me ? 'you, yesterday' : n.by}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <div className="rounded-xl border border-dashed border-[color:var(--paper-edge)] px-3 py-2">
              <h3 className="mb-0.5 text-xs font-extrabold tracking-widest uppercase opacity-70">Right now</h3>
              <p className="text-sm leading-snug">{nowLine(room, me)}</p>
              <p className="mt-1 text-xs italic opacity-80">{online.length ? `${names(online, me)} ${online.length === 1 ? 'is' : 'are'} in the village.` : 'Nobody else yet. First in gets the good sledge.'}</p>
            </div>
          </aside>
        </div>

        <div className="mt-4 flex justify-end phone-l:mt-2">
          <Button size="md" sound={null} sparkle onClick={onClose} icon={<span>{spooky ? '🕯️' : '❄️'}</span>}>Onwards</Button>
        </div>
      </div>
    </div>
  )
}

/** "While you slept…" — the narration pages you missed flutter down onto a little stack, newest on top. */
function SleptStack({ scenes, spooky }: { scenes: SceneEntry[]; spooky: boolean }) {
  const tr = useT()
  const [open, setOpen] = useState<string | null>(scenes[scenes.length - 1]?.id ?? null)
  useEffect(() => {
    const ts = scenes.map((_, i) => setTimeout(() => sfx.paper('open'), 250 + i * 220))
    return () => ts.forEach(clearTimeout)
  }, [scenes])
  return (
    <section aria-label={tr('a11y.whileSlept')}>
      <h3 className="mb-1.5 flex items-center gap-2 text-xs font-extrabold tracking-widest uppercase opacity-75">
        <span aria-hidden>{spooky ? '🕯️' : '🌙'}</span>While you slept…
      </h3>
      <ol className="space-y-2">
        {[...scenes].reverse().map((x, i) => {
          const isOpen = open === x.id
          return (
            <li key={x.id} className="fbd-page rounded-lg px-3 py-2" style={{ animationDelay: `${0.25 + (scenes.length - 1 - i) * 0.22}s`, ['--r' as string]: `${((i * 37) % 3) * 0.5 - 0.5}deg` }}>
              <button type="button" onClick={() => setOpen(isOpen ? null : x.id)} aria-expanded={isOpen} className="flex w-full items-baseline justify-between gap-2 text-left">
                <span className="font-display text-[15px] leading-tight">{x.title}</span>
                <span aria-hidden className="shrink-0 text-[11px] font-bold opacity-60">{isOpen ? '▴' : 'Read ▾'}</span>
              </button>
              <p className={`mt-1 font-display text-[14px] leading-snug whitespace-pre-line opacity-90 ${isOpen ? '' : 'line-clamp-2'}`}>{x.text}</p>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
