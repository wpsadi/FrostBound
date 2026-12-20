'use client'
import { ActionSlot } from '@/components/game/hud/hudUi'
/**
 * "Until tomorrow" — what the evening feels like once the day's vote is done.
 *
 *  · a little chip above the action bar (candle + countdown + note count) for the whole twist phase
 *  · a full card that unfolds by itself once per evening (daily pace, after the keepsake is tucked away):
 *      the advent window whose candle burns down to the unlock — then the doors swing open on tomorrow;
 *      today in brief (personal lines), who's still about, notes pinned for tomorrow (+ leave your own),
 *      and a gentle "go and potter about the village" idea.
 *  · marathon pace gets the same card on demand (no countdown: tomorrow comes when the host turns the page).
 *
 * Notes travel as ordinary chat lines (see notes.ts) — no backend change needed.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
import { send } from '@/lib/net'
import { sfx, ambient } from '@/lib/audio/sfx'
import { Button } from '@/components/ui/Button'
import { useDialog } from '@/components/ui/a11y'
import { burst } from '@/components/ui/burst'
import { useCeremony, keepsakeSeen, markKeepsakeSeen } from '../ceremony/store'
import { AdventCandle } from './AdventCandle'
import { DailyStyles } from './DailyStyles'
import { deedsForDay, fullStop, names } from './deeds'
import { NOTE_MAX, pinNote, useNotes, type Note } from './notes'
import { DAY_MS, bellReadyIn, cardAutoOpened, markBell, markCardAutoOpened, useDaily } from './store'
import type { RoomState } from '../hud/story/cast'
import { ZONE_INFO } from '@/components/three/world/layout'
import { useT } from '@/lib/i18n/client'
import { richT } from '@/lib/i18n/rich'
import type { DictKey, TFn } from '@/lib/i18n/dict'


function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [active])
  return now
}

const pad = (n: number) => String(n).padStart(2, '0')
function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`
}
function quip(ms: number, spooky: boolean): DictKey {
  const h = ms / 3600000
  if (spooky) {
    if (h > 16) return 'daily.eve.quip.spooky.h16'
    if (h > 8) return 'daily.eve.quip.spooky.h8'
    if (h > 3) return 'daily.eve.quip.spooky.h3'
    if (h > 1) return 'daily.eve.quip.spooky.h1'
    if (h > 1 / 6) return 'daily.eve.quip.spooky.min10'
    return 'daily.eve.quip.spooky.now'
  }
  if (h > 16) return 'daily.eve.quip.cosy.h16'
  if (h > 8) return 'daily.eve.quip.cosy.h8'
  if (h > 3) return 'daily.eve.quip.cosy.h3'
  if (h > 1) return 'daily.eve.quip.cosy.h1'
  if (h > 1 / 6) return 'daily.eve.quip.cosy.min10'
  return 'daily.eve.quip.cosy.now'
}
function opensAt(at: number, t: TFn) {
  const d = new Date(at)
  const today = new Date()
  const tomorrow = new Date(); tomorrow.setDate(today.getDate() + 1)
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  if (d.toDateString() === today.toDateString()) return t('daily.eve.opensToday', { time })
  if (d.toDateString() === tomorrow.toDateString()) return t('daily.eve.opensTomorrow', { time })
  return t('daily.eve.opensWeekday', { weekday: d.toLocaleDateString(undefined, { weekday: 'long' }), time })
}

/** All the derived evening state, shared by chip and card. */
function useEvening() {
  const room = useGame((s) => s.room)
  const cinematic = useGame((s) => s.cutscenes.length > 0)
  const ceremony = useCeremony((s) => s.stage !== null)
  const recapOpen = useDaily((s) => s.recapOpen)
  const evening = !!room && room.status === 'playing' && room.phase === 'twist' && room.day < 5
  const now = useNow(evening)
  if (!room || !evening) return null
  const daily = room.pace === 'daily' && !!room.dayUnlocksAt
  const unlockAt = daily ? room.dayUnlocksAt! : null
  const locked = unlockAt !== null && now < unlockAt
  const progress = unlockAt === null ? 0.35 : 1 - Math.min(1, Math.max(0, (unlockAt - now) / DAY_MS))
  const keepsakeDone = keepsakeSeen(room.code, room.day)
  const blocked = cinematic || ceremony || recapOpen || !keepsakeDone
  return { room, now, daily, unlockAt, locked, progress, blocked }
}

export function UntilTomorrow() {
  const ev = useEvening()
  const open = useDaily((s) => s.cardOpen)
  const panel = useGame((s) => s.panel)
  const notes = useNotes()
  const prevLocked = useRef<boolean | null>(null)

  // the card unfolds by itself once per evening (daily pace) once the keepsake has been tucked away
  const autoKey = ev && !ev.blocked && ev.daily && ev.locked && !panel ? `${ev.room.code}:${ev.room.day}` : null
  useEffect(() => {
    if (!autoKey) return
    const [code, day] = [autoKey.slice(0, autoKey.lastIndexOf(':')), Number(autoKey.slice(autoKey.lastIndexOf(':') + 1))]
    if (cardAutoOpened(code, day)) return
    markCardAutoOpened(code, day)
    const t = setTimeout(() => useDaily.setState({ cardOpen: true }), 900)
    return () => clearTimeout(t)
  }, [autoKey])

  // leaving the evening (page turned / finale) folds the card away
  const inEvening = !!ev
  useEffect(() => { if (!inEvening) useDaily.setState({ cardOpen: false }) }, [inEvening])

  // the moment tomorrow unlocks, while you're here: a chime, the bells, and the chip glows
  const locked = ev?.locked ?? null
  useEffect(() => {
    if (locked === null) { prevLocked.current = null; return }
    if (prevLocked.current === true && locked === false) {
      sfx.play('unlock')
      setTimeout(() => sfx.play('magic', { volume: 0.7 }), 650)
      setTimeout(() => ambient.event('bells'), 1200)
    }
    prevLocked.current = locked
  }, [locked])

  if (!ev || ev.blocked) return null
  const { room } = ev
  const forDay = room.day + 1
  const tomorrowNotes = notes.filter((n) => n.day === forDay)
  return (
    <>
      <DailyStyles />
      {!open && <EveningChip ev={ev} notes={tomorrowNotes.length} />}
      {open && !panel && <EveningCard ev={ev} notes={tomorrowNotes} onClose={() => { sfx.paper('close'); useDaily.setState({ cardOpen: false }) }} />}
    </>
  )
}

type Ev = NonNullable<ReturnType<typeof useEvening>>

function EveningChip({ ev, notes }: { ev: Ev; notes: number }) {
  const t = useT()
  const ready = ev.daily && !ev.locked
  return (
    // lives in the Actions zone (bottom-centre bar), beside the phase action
    <ActionSlot>
      <button
        type="button"
        onClick={(e) => { sfx.paper('open'); burst(e.currentTarget, { glyphs: ['✦', '❄', '✧'], count: 6, spread: 30 }); useDaily.setState({ cardOpen: true }) }}
        aria-label={ready ? t('daily.eve.chip.readyAria', { day: ev.room.day + 1 }) : t('daily.eve.untilTomorrow') + (ev.unlockAt ? t('daily.eve.chip.left', { time: clock(ev.unlockAt - ev.now) }) : '') + (notes ? t(notes === 1 ? 'daily.eve.chip.notes.one' : 'daily.eve.chip.notes.other', { n: notes }) : '') + t('daily.eve.chip.open')}
        className={`chip pointer-events-auto flex items-center gap-2 px-3 py-1.5 text-xs font-bold animate-rise phone-l:px-2.5 phone-l:py-1 ${ready ? 'chip-lit animate-glow-pulse' : ''}`}
      >
        <span aria-hidden className={ready ? 'animate-bob' : 'animate-flicker'}>{ready ? '🚪' : '🕯️'}</span>
        <span>{ready ? t('daily.eve.chip.ready', { day: ev.room.day + 1 }) : t('daily.eve.untilTomorrow')}</span>
        {ev.locked && ev.unlockAt && <span className="font-mono tabular-nums opacity-85">{clock(ev.unlockAt - ev.now)}</span>}
        {notes > 0 && <span className="rounded-full bg-[var(--wax)] px-1.5 text-[10px] text-[var(--wax-text)]" aria-hidden>📌 {notes}</span>}
      </button>
    </ActionSlot>
  )
}

function EveningCard({ ev, notes, onClose }: { ev: Ev; notes: Note[]; onClose: () => void }) {
  const t = useT()
  const { room, now, daily, unlockAt, locked, progress } = ev
  const box = useRef<HTMLDivElement>(null)
  const advent = useRef<HTMLDivElement>(null)
  useDialog(box, onClose)
  const me = room.you.username
  const spooky = room.way.theme === 'dark'
  const today = room.way.days[room.day - 1]!
  const next = room.way.days[room.day]
  const host = room.members.find((m) => m.isHost)
  const iAmHost = host?.username === me
  const doorsOpen = daily ? !locked : false
  const deeds = useMemo(() => deedsForDay(room, room.day, me).slice(0, 7), [room, me])

  useEffect(() => { sfx.paper('open'); const t = setTimeout(() => sfx.play('chime', { volume: 0.45 }), 450); return () => clearTimeout(t) }, [])
  // doors swinging open while you watch
  const wasOpen = useRef(doorsOpen)
  useEffect(() => {
    if (doorsOpen && !wasOpen.current && advent.current) {
      burst(advent.current, { glyphs: ['✨', '⭐', '❄', '✦'], count: 16, spread: 90, size: 18 })
    }
    wasOpen.current = doorsOpen
  }, [doorsOpen])

  const turnPage = () => { sfx.play('click'); markKeepsakeSeen(room.code, room.day); send({ t: 'advance', from: 'twist', day: room.day }); onClose() }
  const [bellWait, setBellWait] = useState(() => bellReadyIn(room.code))
  useEffect(() => { if (bellWait <= 0) return; const t = setTimeout(() => setBellWait(bellReadyIn(room.code)), 1000); return () => clearTimeout(t) }, [bellWait, room.code])
  const ringBell = (el: HTMLElement) => {
    if (bellReadyIn(room.code) > 0) return
    markBell(room.code); setBellWait(bellReadyIn(room.code))
    sfx.play('bell')
    burst(el, { glyphs: ['🔔', '✦'], count: 6, spread: 34 })
    send({ t: 'bell' }) // the real bonfire bell: once most friends here ring it, the page turns without the host
  }

  return (
    <div className="fbd-veil absolute inset-0 z-[44] flex items-center justify-center p-3 phone-l:pt-[var(--fb-st)] phone-l:pb-[var(--fb-sb)]" onClick={onClose}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="fbd-eve-title" tabIndex={-1} onClick={(e) => e.stopPropagation()}
        className="paper paper-bordered fbd-rise relative max-h-[92svh] w-full max-w-3xl overflow-x-hidden overflow-y-auto px-5 py-5 outline-none [scrollbar-width:thin] sm:px-7 phone-l:max-h-full phone-l:max-w-4xl phone-l:px-4 phone-l:py-3">
        <button type="button" onClick={onClose} aria-label={t('daily.eve.close')} className="absolute top-2 right-3 z-10 rounded-full px-2 text-xl leading-none opacity-70 hover:opacity-100">×</button>

        <div className="grid gap-5 sm:grid-cols-[auto_minmax(0,1fr)] phone-l:grid-cols-[auto_minmax(0,1fr)] phone-l:gap-4">
          {/* ── the window, the candle, the clock ── */}
          <section aria-label={t('daily.eve.untilTomorrow')} className="flex flex-col items-center gap-2 text-center sm:w-52 phone-l:w-40">
            <p className="text-[11px] font-extrabold tracking-[0.25em] uppercase opacity-70">{t(spooky ? 'daily.eve.kickerSpooky' : 'daily.eve.kickerCosy', { day: room.day })}</p>
            <h2 id="fbd-eve-title" className="font-display text-3xl leading-tight phone-l:text-2xl">{doorsOpen ? t('daily.eve.tomorrowHere') : t('daily.eve.untilTomorrow')}</h2>
            <div ref={advent} className="my-1 phone-l:my-0">
              <span className="phone-l:hidden"><AdventCandle progress={progress} open={doorsOpen} dayNumber={room.day + 1} glyph={next ? ZONE_INFO[next.zone]?.emoji ?? '✨' : '✨'} width={150} /></span>
              <span className="hidden phone-l:block"><AdventCandle progress={progress} open={doorsOpen} dayNumber={room.day + 1} glyph={next ? ZONE_INFO[next.zone]?.emoji ?? '✨' : '✨'} width={92} /></span>
            </div>
            {daily && unlockAt ? (
              locked ? (
                <>
                  <p role="timer" aria-live="off" className="font-mono text-3xl font-bold tabular-nums phone-l:text-2xl">{clock(unlockAt - now)}</p>
                  <p className="text-xs opacity-75">{t('daily.eve.opens', { day: room.day + 1, when: opensAt(unlockAt, t) })}</p>
                  <p className="font-display text-sm italic leading-snug opacity-90">{t(quip(unlockAt - now, spooky))}</p>
                </>
              ) : (
                <>
                  <p role="status" className="font-display text-lg leading-snug">{next?.title ? t('daily.eve.behindDoorsTitled', { day: room.day + 1, title: next.title }) : t('daily.eve.behindDoors', { day: room.day + 1 })}</p>
                  {iAmHost
                    ? <Button size="md" sound={null} sparkle onClick={turnPage} icon={<span>📖</span>}>{t('daily.eve.openDay', { day: room.day + 1 })}</Button>
                    : <Button variant="secondary" size="sm" sound={null} disabled={bellWait > 0} onClick={(e) => ringBell(e.currentTarget)} icon={<span>🔔</span>}>
                        {bellWait > 0 ? t('daily.eve.rung') : t('daily.eve.ringBell')}
                      </Button>}
                </>
              )
            ) : (
              <>
                <p className="font-display text-sm italic leading-snug opacity-90">{iAmHost ? t('daily.eve.whenYouTurn') : richT(t, 'daily.eve.whenHostTurns', { host: <b>{host?.username ?? t('daily.theHostLower')}</b> })}</p>
                {iAmHost && <Button size="sm" sound={null} sparkle onClick={turnPage} icon={<span>🌙</span>}>{t('daily.eve.sleep', { day: room.day + 1 })}</Button>}
              </>
            )}
          </section>

          <div className="min-w-0 space-y-4 phone-l:space-y-3">
            {/* ── today in brief ── */}
            <section aria-label={t('daily.eve.todayAria')}>
              <h3 className="mb-1.5 text-xs font-extrabold tracking-widest uppercase opacity-70">{t('daily.eve.todayAt', { place: today.locationName })}</h3>
              {deeds.length ? (
                <ul className="space-y-1">
                  {deeds.map((d, i) => (
                    <li key={i} className="fbd-rise flex items-start gap-2 text-sm leading-snug" style={{ animationDelay: `${0.15 + i * 0.08}s` }}>
                      <span aria-hidden className="w-5 shrink-0 text-center">{d.icon}</span>
                      <span className={d.mine ? 'font-semibold' : ''}>{fullStop(d.text)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm italic opacity-75">{t('daily.eve.quietDay')}</p>}
            </section>

            <WhoIsAbout room={room} />
            <NotesBoard room={room} notes={notes} />
            <Nudge room={room} onGo={onClose} />
          </div>
        </div>
      </div>
    </div>
  )
}

function WhoIsAbout({ room }: { room: RoomState }) {
  const t = useT()
  const me = room.you.username
  const here = room.members.filter((m) => m.online && m.username !== me)
  const away = room.members.filter((m) => !m.online)
  const line = here.length === 0
    ? t('daily.eve.who.alone')
    : here.length === 1
      ? t('daily.eve.who.one', { name: here[0]!.username })
      : t('daily.eve.who.many', { names: names(here.map((m) => m.username), me) })
  return (
    <section aria-label={t('daily.eve.who.title')}>
      <h3 className="mb-1.5 text-xs font-extrabold tracking-widest uppercase opacity-70">{t('daily.eve.who.title')}</h3>
      <ul className="flex flex-wrap gap-x-3 gap-y-1">
        {room.members.map((m) => (
          <li key={m.userId} className="flex items-center gap-1.5 text-sm" style={{ opacity: m.online ? 1 : 0.6 }}>
            <span className="fbd-dot" data-on={m.online} style={{ background: m.online ? m.avatar.body : '#9a9a9a' }} aria-hidden />
            <span className={m.username === me ? 'font-bold' : ''}>{m.username}{m.username === me ? t('daily.eve.who.youSuffix') : ''}</span>
            <span className="sr-only">{m.online ? t('daily.eve.who.online') : t('daily.eve.who.away')}</span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs italic opacity-80">{line}{away.length ? t(away.length === 1 ? 'daily.eve.who.inBed.one' : 'daily.eve.who.inBed.other', { names: names(away.map((m) => m.username), me) }) : ''}</p>
    </section>
  )
}

function NotesBoard({ room, notes }: { room: RoomState; notes: Note[] }) {
  const t = useT()
  const me = room.you.username
  const [text, setText] = useState('')
  const [justPinned, setJustPinned] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const forDay = room.day + 1
  const pin = () => {
    if (!pinNote(forDay, text)) return
    sfx.play('pop'); sfx.paper('flip', { volume: 0.6 })
    burst(form.current?.querySelector('button[type=submit]'), { glyphs: ['📌', '✦', '❄'], count: 7, spread: 36 })
    setText(''); setJustPinned(true)
    setTimeout(() => setJustPinned(false), 2400)
  }
  return (
    <section aria-label={t('daily.notes.aria')}>
      <h3 className="mb-1.5 text-xs font-extrabold tracking-widest uppercase opacity-70">{t('daily.notes.title', { day: forDay })}</h3>
      {notes.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-2">
          {notes.slice(-6).map((n, i) => (
            <li key={`${n.by}${n.at}`} className="note fbd-note max-w-full px-2.5 py-1.5 text-sm leading-snug" style={{ ['--r' as string]: `${((i * 53) % 5) - 2}deg`, animationDelay: `${i * 0.08}s` }}>
              <span aria-hidden>📌 </span>{n.text}
              <span className="block text-[11px] italic opacity-70">— {n.by === me ? t('daily.names.youLower') : n.by}</span>
            </li>
          ))}
        </ul>
      )}
      <form ref={form} className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); pin() }}>
        <label className="min-w-0 flex-1">
          <span className="sr-only">{t('daily.notes.label')}</span>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, NOTE_MAX))}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); pin() } }}
            rows={2}
            maxLength={NOTE_MAX}
            placeholder={notes.length ? t('daily.notes.placeholderMore') : t('daily.notes.placeholder')}
            className="block w-full resize-none rounded-lg border border-[color:var(--paper-edge)] bg-white/40 px-2.5 py-1.5 text-sm text-[var(--paper-ink)] placeholder:text-[var(--paper-ink)]/50 outline-none focus:border-[color:var(--rim)] focus:ring-2 focus:ring-[color:var(--glow)]"
          />
        </label>
        <Button size="sm" sound={null} type="submit" disabled={!text.trim()} icon={<span>📌</span>}>{justPinned ? t('daily.notes.pinned') : t('daily.notes.pin')}</Button>
      </form>
      <p className="mt-1 text-[11px] opacity-65">{t('daily.notes.everyone')}</p>
    </section>
  )
}

type Idea = { icon: string; text: string; cta: string; act: () => void }
function Nudge({ room, onGo }: { room: RoomState; onGo: () => void }) {
  const t = useT()
  const me = room.you.username
  const ideas = useMemo<Idea[]>(() => {
    const go = () => { sfx.play('whoosh', { volume: 0.5 }); onGo() }
    const panel = (kind: 'book' | 'clues') => () => { sfx.play('open'); onGo(); useGame.getState().setPanel({ kind }) }
    const out: Idea[] = []
    const friend = room.members.find((m) => m.online && m.username !== me)
    if (friend) out.push({ icon: '☃️', text: t('daily.nudge.friend', { name: friend.username }), cta: t('daily.nudge.findThem'), act: go })
    const npcs = room.way.npcs.filter((n) => n.knowsFromDay <= room.day)
    const npc = npcs[(room.day * 7) % Math.max(1, npcs.length)]
    if (npc) out.push({ icon: '🗣️', text: t('daily.nudge.npc', { name: npc.name }), cta: t('daily.nudge.visit', { name: npc.name }), act: go })
    const inv = Object.values(room.decor?.inv ?? {}).reduce<number>((a, b) => a + (b ?? 0), 0)
    if (inv > 0) out.push({ icon: '🎀', text: t(inv === 1 ? 'daily.nudge.decor.one' : 'daily.nudge.decor.other', { n: inv }), cta: t('daily.nudge.goDecorating'), act: go })
    out.push({ icon: '📸', text: t('daily.nudge.photo'), cta: t('daily.nudge.wander'), act: go })
    if (room.clues.length) out.push({ icon: '🔎', text: t(room.clues.length === 1 ? 'daily.nudge.clues.one' : 'daily.nudge.clues.other', { n: room.clues.length }), cta: t('daily.nudge.clueBoard'), act: panel('clues') })
    if (room.chronicle.length) out.push({ icon: '📖', text: t('daily.nudge.chapter'), cta: t('daily.nudge.readIt'), act: panel('book') })
    return out
  }, [room, me, onGo, t])
  const [i, setI] = useState(() => room.day % Math.max(1, ideas.length))
  const idea = ideas[i % ideas.length]
  if (!idea) return null
  return (
    <section aria-label={t('daily.nudge.aria')} className="rounded-xl border border-dashed border-[color:var(--paper-edge)] px-3 py-2">
      <h3 className="mb-1 text-xs font-extrabold tracking-widest uppercase opacity-70">{t('daily.nudge.title')}</h3>
      <p key={i} className="fbd-rise flex items-start gap-2 text-sm leading-snug"><span aria-hidden className="text-base">{idea.icon}</span><span>{idea.text}</span></p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button variant="pine" size="sm" sound={null} onClick={idea.act}>{idea.cta}</Button>
        {ideas.length > 1 && (
          <button type="button" onClick={() => { sfx.play('tick', { volume: 0.5 }); setI((n) => n + 1) }} className="rounded-full px-2.5 py-1 text-xs font-semibold opacity-75 hover:opacity-100 phone-l:min-h-9">
            {t('daily.nudge.another')}
          </button>
        )}
      </div>
    </section>
  )
}
