'use client'
import { openInviteEmail } from '../invite/store'
import { RoomCall } from '@/components/game/voice'
import { PetStatusDock } from '../companion'
import { useEffect, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
import { ZONE_INFO } from '@/components/three/world/layout'
import { sfx } from '@/lib/audio/sfx'
import { Tooltip } from '@/components/ui/Tooltip'
import { burst } from '@/components/ui/burst'
import { IconCheck, IconChevron, IconCrown, IconEnvelope, IconLantern, IconScroll, IconSnowflake, IconStar } from '@/components/ui/icons'
import { usePhoneLandscape, useTouch } from '../mobile/media'
import { FullscreenChip } from '../mobile/FullscreenChip'
import { SocialLayer } from './social/SocialLayer'
import { useHudUi } from './hudUi'
import { Minimap } from './Minimap'
import { goalFor } from './story'
import { openCard } from './social/socialStore'
import { useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'
import { EmoteWheel } from './EmoteWheel'
import { SitWarm } from '@/components/world2d/life/SitWarm'

const KIND_EMOJI: Record<string, string> = { cipher: '🔐', riddle: '❓', sequence: '🔔', rhythm: '🥁', hidden: '🔍', match: '🧤', sort: '📚', catch: '🧺', dig: '⛏️', route: '🧊', quiz: '📜', fib: '🤥', sketch: '🎨', pitch: '🗣️', count: '🔢', mix: '🧪', maze: '🌲' }
export const kindEmoji = (k: string) => KIND_EMOJI[k] ?? '✨'

const PHASE_LABEL: Record<string, DictKey> = { intro: 'hud.phase.intro', activities: 'hud.phase.activities', vote: 'hud.phase.vote', twist: 'hud.phase.twist', finale: 'hud.phase.finale', done: 'hud.phase.done' }
const PHASE_GLYPH: Record<string, string> = { intro: '☀️', activities: '🧭', vote: '🔥', twist: '🌙', finale: '🎭', done: '📖' }

/** Top-centre STORY zone while playing; the original sign (untouched) in the room lobby. */
export function TopBar() {
  const lobby = useGame((s) => s.room?.status === 'lobby')
  return lobby ? <LobbyTopBar /> : <StoryStrip />
}

function LobbyTopBar() {
  const t = useT()
  const room = useGame((s) => s.room)!
  const connected = useGame((s) => s.connected)
  const [copied, setCopied] = useState(false)
  const phone = usePhoneLandscape()
  const way = room.way
  const day = way.days[room.day - 1]!
  const phaseLabel = room.status === 'lobby' ? t('hud.phase.lobby') : t(PHASE_LABEL[room.phase]!)
  const phaseGlyph = room.status === 'lobby' ? '🏡' : PHASE_GLYPH[room.phase]
  return (
    <div className={`pointer-events-none absolute top-3 left-1/2 ${room.status === 'lobby' ? 'z-[31]' : 'z-20'} flex w-[min(820px,calc(100%-1.5rem))] -translate-x-1/2 flex-col items-center gap-2.5 phone-l:top-[var(--fb-st)] phone-l:right-[calc(var(--fb-sr)+11rem)] phone-l:left-[calc(var(--fb-sl)+9.25rem)] phone-l:w-auto phone-l:translate-x-0`}>
      <div className="frame pointer-events-auto flex w-full items-center gap-2 px-2.5 py-2 sm:gap-3 sm:px-4 phone-l:gap-1.5 phone-l:px-2 phone-l:py-1">
        <Tooltip label={copied ? t('hud.top.copied') : t('hud.top.copyInvite')} side="bottom">
          <button
            aria-label={t('hud.top.roomCodeAria', { code: room.code })}
            onClick={(e) => {
              navigator.clipboard?.writeText(`${location.origin}/room/${room.code}`)
              openInviteEmail(room.code)
              setCopied(true); sfx.play('coin')
              burst(e.currentTarget, { glyphs: ['✉', '✦', '❄'], count: 7, spread: 34 })
              setTimeout(() => setCopied(false), 1500)
            }}
            className="chip flex items-center gap-1.5 px-2.5 py-1 font-mono text-sm font-bold tracking-widest phone-l:px-1.5 phone-l:py-1"
          >
            {copied ? <IconCheck size={15} /> : <IconEnvelope size={15} />}
            <span className="max-[380px]:hidden phone-l:hidden">{copied ? t('hud.top.copiedShort') : room.code}</span>
          </button>
        </Tooltip>
        <div className="min-w-0 flex-1">
          <div className="gilded hud-title truncate font-display text-lg leading-tight sm:text-xl phone-l:text-[15px]">{way.title}</div>
          <div className="truncate text-xs text-frame-text/80 phone-l:text-[10px] phone-l:leading-tight">
            {room.status === 'lobby' ? t('hud.top.beginsAt', { emoji: ZONE_INFO[day.zone]?.emoji ?? '', place: day.locationName }) : t('hud.top.dayLine', { day: room.day, title: day.title, emoji: ZONE_INFO[day.zone]?.emoji ?? '', place: day.locationName })}
          </div>
        </div>
        <ol aria-label={t('hud.top.dayOf', { day: room.day })} className="hidden items-end gap-1 sm:flex phone-l:hidden">
          {[1, 2, 3, 4, 5].map((d) => {
            const state = d < room.day || room.status === 'finished' ? 'open' : d === room.day && room.status === 'playing' ? 'today' : 'shut'
            return (
              <li key={d} className="advent-door" data-state={state} aria-label={state === 'open' ? t('hud.top.dayDone', { day: d }) : state === 'today' ? t('hud.top.dayToday', { day: d }) : t('hud.top.dayAria', { day: d })}>
                {state === 'open' ? <IconStar size={10} /> : d}
              </li>
            )
          })}
        </ol>
        {phone && room.status !== 'lobby' && <MeterRow compact />}
        <span className="banner banner-gold shrink-0 text-[11px] font-extrabold whitespace-nowrap max-sm:px-3 phone-l:px-2" title={phaseLabel} role="img" aria-label={t('hud.top.phaseAria', { phase: phaseLabel })}>
          <span aria-hidden>{phaseGlyph}</span><span className="max-[420px]:hidden phone-l:hidden">{phaseLabel}</span>
        </span>
        <Tooltip label={connected ? t('hud.top.connectedTip') : t('hud.top.reconnectTip')} side="bottom">
          <span role="status" className={`grid place-items-center ${connected ? 'text-candle animate-flicker' : 'animate-pulse text-sky-300'}`}>
            <IconLantern size={20} lit={connected} />
            <span className="sr-only">{connected ? t('hud.top.connected') : t('hud.top.reconnecting')}</span>
          </span>
        </Tooltip>
      </div>
      {room.status !== 'lobby' && !phone && <MeterRow />}
      {/* screen readers hear the day turn: "Day 2: Evening vote" */}
      <span className="sr-only" aria-live="polite">{room.status === 'lobby' ? '' : t('hud.top.dayPhase', { day: room.day, phase: phaseLabel })}</span>
    </div>
  )
}

/** The tale's meter as a glass bauble filling with the palette's colours, on a garland with a goal star; clue tokens as ornaments. */
function MeterRow({ compact = false }: { compact?: boolean }) {
  const t = useT()
  const room = useGame((s) => s.room)!
  const way = room.way
  const winAt = way.meter.winAt
  const pct = Math.max(0, Math.min(100, room.meter))
  const won = room.meter >= winAt
  const prev = useRef(room.meter)
  const bauble = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (room.meter > prev.current) {
      burst(bauble.current, { glyphs: ['✦', '❄', '✧'], count: 6, spread: 30, colors: [way.palette.glow, '#fff'] })
      // the crowd swells with the size of the rise (+3 a polite clap … +20 a roar)
      sfx.cheer(room.meter >= winAt && prev.current < winAt ? 'big' : Math.max(0.1, Math.min(0.85, (room.meter - prev.current) / 20)))
    }
    prev.current = room.meter
  }, [room.meter, way.palette.glow, winAt])
  const showOrnaments = way.cluesNeeded <= 7
  if (compact) {
    // phones held sideways: the bauble + garland live inside the top sign (one row, ~40px tall)
    return (
      <div className="flex min-w-0 shrink items-center gap-1.5 text-[10px]">
        <div ref={bauble} className="relative mt-1 shrink-0" role="meter" aria-label={way.meter.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-valuetext={t('hud.meter.valueText', { value: room.meter, state: won ? t('hud.meter.enough') : t('hud.meter.toGo', { n: winAt - room.meter }) })}>
          <span className="bauble-cap" aria-hidden />
          <div className="bauble" style={{ ['--bsize' as string]: '26px', ['--b1' as string]: way.palette.accent, ['--b2' as string]: way.palette.glow }}>
            <div className="bauble-fill" style={{ height: `${pct}%` }} />
            <span className="absolute inset-0 grid place-items-center text-[10px] font-extrabold text-white tabular-nums [text-shadow:0_1px_2px_rgba(0,0,0,.8)]">{room.meter}</span>
          </div>
        </div>
        <div className="garland w-[clamp(2.5rem,12vw,6rem)] shrink" title={won ? t('hud.meter.enoughBang') : t('hud.meter.toGo', { n: winAt - room.meter })}>
          <div className="garland-fill" style={{ width: `${pct}%`, background: `linear-gradient(90deg, ${way.palette.accent}, ${way.palette.glow})`, boxShadow: `0 0 10px ${way.palette.glow}` }} />
          <span className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 ${won ? 'text-candle drop-shadow-[0_0_6px_var(--glow)]' : 'text-gold/80'}`} style={{ left: `${winAt}%` }}>
            <IconStar size={12} />
          </span>
        </div>
        <span className="flex shrink-0 items-center gap-1 font-bold whitespace-nowrap tabular-nums" role="img" aria-label={t('hud.meter.tokens', { name: way.tokenName, n: room.tokens, total: way.cluesNeeded })}>
          <span className="mini-orn" data-lit={room.tokens > 0} style={{ ['--orn' as string]: way.palette.glow }} />{room.tokens}/{way.cluesNeeded}
        </span>
      </div>
    )
  }
  return (
    <div className="frame frame-flat pointer-events-auto flex w-full max-w-xl items-center gap-3 py-1.5 pr-4 pl-2 text-xs">
      <div ref={bauble} className="relative mt-1" role="meter" aria-label={way.meter.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-valuetext={t('hud.meter.valueText', { value: room.meter, state: won ? t('hud.meter.enough') : t('hud.meter.toGo', { n: winAt - room.meter }) })}>
        <span className="bauble-cap" aria-hidden />
        <div className="bauble" style={{ ['--bsize' as string]: '38px', ['--b1' as string]: way.palette.accent, ['--b2' as string]: way.palette.glow }}>
          <div className="bauble-fill" style={{ height: `${pct}%` }} />
          <span className="absolute inset-0 grid place-items-center text-[13px] font-extrabold text-white tabular-nums [text-shadow:0_1px_2px_rgba(0,0,0,.8)]">{room.meter}</span>
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-baseline justify-between gap-2">
          <span className="truncate font-display text-sm">{way.meter.name}</span>
          <span className="shrink-0 text-[10px] text-frame-text/80">{won ? t('hud.meter.enoughSpark') : t('hud.meter.toGo', { n: winAt - room.meter })}</span>
        </div>
        <div className="garland">
          <div className="garland-fill" style={{ width: `${pct}%`, background: `linear-gradient(90deg, ${way.palette.accent}, ${way.palette.glow})`, boxShadow: `0 0 12px ${way.palette.glow}` }} />
          <span className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 ${won ? 'text-candle drop-shadow-[0_0_6px_var(--glow)]' : 'text-gold/80'}`} style={{ left: `${winAt}%` }} title={t('hud.meter.need', { n: winAt })}>
            <IconStar size={16} />
          </span>
        </div>
      </div>
      <Tooltip label={t('hud.meter.tokens', { name: way.tokenName, n: room.tokens, total: way.cluesNeeded })} side="bottom">
        <span className="flex items-center gap-1.5 whitespace-nowrap" role="img" aria-label={t('hud.meter.tokens', { name: way.tokenName, n: room.tokens, total: way.cluesNeeded })}>
          {showOrnaments ? (
            Array.from({ length: way.cluesNeeded }, (_, i) => (
              <span key={i} className="mini-orn" data-lit={i < room.tokens} style={{ ['--orn' as string]: i % 2 ? way.palette.glow : way.palette.accent }} />
            ))
          ) : (
            <><span className="mini-orn" data-lit="true" /> <b className="tabular-nums">{room.tokens}/{way.cluesNeeded}</b></>
          )}
        </span>
      </Tooltip>
    </div>
  )
}

/** Top-left PARTY zone while playing; the original friend tags in the room lobby. */
export function Members() {
  const lobby = useGame((s) => s.room?.status === 'lobby')
  return lobby ? <LobbyMembers /> : <><Party /><SocialLayer /></>
}

function LobbyMembers() {
  const t = useT()
  const room = useGame((s) => s.room)!
  const roles = room.way.roles
  const phone = usePhoneLandscape()
  if (phone) {
    // phones held sideways: friends collapse to a little row of portraits (tap one → their card; the count → roles)
    return (
      <>
      <div className="absolute top-[var(--fb-st)] left-[var(--fb-sl)] z-20 flex flex-col items-start gap-1.5">
        <div role="group" aria-label={t('hud.party.friends')} className="frame frame-flat flex items-center py-1 pr-1 pl-1">
          <span className="flex -space-x-1.5">
            {room.members.map((m) => {
              const me = m.username === room.you.username
              const role = roles.find((r) => r.id === m.roleId)
              return (
                <button key={m.userId} type="button" data-fb-tag={m.username}
                  onClick={(e) => { sfx.play('tick', { volume: 0.5 }); openCard(m.username, e.currentTarget) }}
                  aria-label={`${m.username}${me ? t('hud.party.ariaYou') : ''}${role ? `, ${role.name}` : ''}${m.online ? '' : t('hud.party.ariaAway')}${t('hud.party.openCard')}`}
                  className="portrait size-7 rounded-full text-[11px]"
                  style={{ background: m.avatar.body, boxShadow: me ? '0 0 0 2px var(--glow), 0 0 10px -2px var(--glow)' : undefined, opacity: m.online ? 1 : 0.55 }}>
                  {m.username[0]?.toUpperCase()}
                  {m.isHost && <IconCrown size={11} className="absolute -top-2 left-1/2 -translate-x-1/2" />}
                  <span className={`absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-[var(--paper)] ${m.online ? 'bg-candle shadow-[0_0_6px_2px_var(--glow)]' : 'bg-stone-400'}`} />
                </button>
              )
            })}
          </span>
          <button type="button" onClick={() => { sfx.play('open'); useGame.getState().setPanel({ kind: 'roles' }) }}
            aria-label={t('hud.party.openRoles')} className="ml-1 rounded-full px-1 text-[10px] font-bold text-frame-text/80 tabular-nums">{room.members.length}/6</button>
        </div>
        <FullscreenChip />
      </div>
      <SocialLayer />
      </>
    )
  }
  return (
    <>
    <div className="frame absolute top-3 left-3 z-20 hidden w-56 p-2.5 md:block">
      <div className="mb-1.5 flex items-center justify-between gap-1 px-1">
        <span className="min-w-0 font-display text-base leading-tight">{t('hud.party.friends')} <span className="text-xs text-frame-text/80">{room.members.length}/6</span></span>
        <button onClick={() => { sfx.play('open'); useGame.getState().setPanel({ kind: 'roles' }) }} className="btn-ghost flex shrink-0 items-center gap-0.5 px-2 py-0.5 text-[11px] whitespace-nowrap">
          {t('hud.party.roles')} <IconChevron size={12} dir="right" />
        </button>
      </div>
      <ul className="space-y-1.5">
        {room.members.map((m, i) => {
          const role = roles.find((r) => r.id === m.roleId)
          const me = m.username === room.you.username
          return (
            <li key={m.userId} data-fb-tag={m.username} className="tag flex items-center gap-2 py-1 pr-1.5 pl-4 text-sm" data-me={me} style={{ rotate: `${(((i * 37) % 5) - 2) * 0.4}deg` }}>
              <button type="button" onClick={(e) => { sfx.play('tick', { volume: 0.5 }); openCard(m.username, e.currentTarget.closest('li') ?? e.currentTarget) }}
                aria-label={`${m.username}${me ? t('hud.party.ariaYou') : ''}${m.online ? '' : t('hud.party.ariaAway')}${m.isHost ? t('hud.party.ariaHost') : ''}${t('hud.party.openCard')}`}
                className="flex min-w-0 flex-1 items-center gap-2 rounded-full text-left transition-transform hover:translate-x-0.5">
              <span className="portrait size-7 text-xs" aria-hidden style={{ background: m.avatar.body }}>
                {m.username[0]?.toUpperCase()}
                {m.isHost && <IconCrown size={13} className="absolute -top-2.5 left-1/2 -translate-x-1/2" />}
                <span
                  title={m.online ? t('hud.party.here') : t('hud.party.away')}
                  className={`absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-[var(--paper)] ${m.online ? 'bg-candle shadow-[0_0_6px_2px_var(--glow)]' : 'bg-stone-400'}`}
                />
              </span>
              <span aria-hidden className="min-w-0 flex-1 truncate font-semibold">{m.username}{me && <span className="ml-1 text-[10px] font-normal opacity-75">{t('hud.party.you')}</span>}</span>
              </button>
              {role && (
                <Tooltip label={`${role.name}: ${role.ability}`} side="right">
                  <span className="grid size-6 place-items-center rounded-full bg-black/10 text-sm" role="img" aria-label={role.name}>{role.emoji}</span>
                </Tooltip>
              )}
            </li>
          )
        })}
      </ul>
    </div>
    <SocialLayer />
    </>
  )
}

// ─────────────────────────────── STORY (top-centre) ───────────────────────────────
/** One compact sign: the tale, the day (1–5) and phase, the meter, and today's goal (tap for the full line). */
function StoryStrip() {
  const t = useT()
  const room = useGame((s) => s.room)!
  const connected = useGame((s) => s.connected)
  const phone = usePhoneLandscape()
  const [open, setOpen] = useState(false)
  const way = room.way
  const day = way.days[room.day - 1]!
  const finished = room.status === 'finished'
  const phaseLabel = finished ? t('hud.phase.done') : t(PHASE_LABEL[room.phase]!)
  const goal = goalFor(way, day)
  const doneN = day.activities.filter((a) => room.activities[a.id]?.status === 'done').length
  return (
    <div className="hud-z-story pointer-events-none">
      <div className="frame pointer-events-auto flex items-center gap-2.5 py-1.5 pr-2.5 pl-3.5 phone-l:gap-1.5 phone-l:py-0.5 phone-l:pr-1.5 phone-l:pl-2">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2 phone-l:gap-1.5">
            <span className="gilded hud-title min-w-0 truncate font-display text-[17px] leading-tight phone-l:text-[13px]">{way.title}</span>
            <span className="flex shrink-0 items-center gap-1 text-[11px] font-bold whitespace-nowrap text-frame-text/85 phone-l:text-[10px]" aria-label={t('hud.story.dayPhaseAria', { day: room.day, phase: phaseLabel })} role="img">
              <span aria-hidden className="flex gap-[3px]">
                {[1, 2, 3, 4, 5].map((d) => (
                  <span key={d} className="size-[7px] rounded-full ring-1 ring-black/30"
                    style={{ background: d < room.day || finished ? 'var(--gold, #e5b454)' : d === room.day ? 'var(--glow)' : 'color-mix(in srgb, var(--frame-text) 22%, transparent)', boxShadow: d === room.day && !finished ? '0 0 6px var(--glow)' : undefined }} />
                ))}
              </span>
              {t('hud.story.dayShort', { day: room.day })}<span className="phone-l:hidden"> · {PHASE_GLYPH[room.phase]} {phaseLabel}</span>
            </span>
          </div>
          {!finished && (
            <button type="button" aria-expanded={open} onClick={() => { setOpen((o) => !o); sfx.play(open ? 'close' : 'open', { volume: 0.4 }) }}
              title={t('hud.story.goalTitle')} className="flex w-full min-w-0 items-center gap-1.5 text-left text-xs leading-snug text-frame-text/90 hover:text-frame-text phone-l:text-[10.5px] phone-l:leading-tight">
              <span aria-hidden>🎯</span><span className="min-w-0 flex-1 truncate">{goal}</span>
            </button>
          )}
        </div>
        <MeterRow compact />
        <Tooltip label={connected ? t('hud.top.connected') : t('hud.top.reconnecting')} side="bottom">
          <span role="status" className={`grid shrink-0 place-items-center ${connected ? 'text-candle animate-flicker' : 'animate-pulse text-sky-300'} phone-l:hidden`}>
            <IconLantern size={16} lit={connected} />
            <span className="sr-only">{connected ? t('hud.top.connected') : t('hud.top.reconnecting')}</span>
          </span>
        </Tooltip>
      </div>
      {open && !finished && (
        <div className="paper pointer-events-auto mx-auto mt-1.5 w-[calc(100%-1.5rem)] animate-pop px-3.5 py-2.5 text-[13px] leading-snug phone-l:px-2.5 phone-l:py-1.5 phone-l:text-[11.5px]" role="note">
          <div className="text-[10px] font-bold tracking-[0.18em] uppercase opacity-70">{t('hud.story.dayHeader', { day: room.day, title: day.title, emoji: ZONE_INFO[day.zone]?.emoji ?? '', place: day.locationName })}</div>
          <p className="mt-0.5">{goal}</p>
          <p className="mt-1 text-[11px] opacity-75">{t('hud.story.stats', { done: doneN, total: day.activities.length, meter: way.meter.name, mval: room.meter, mmax: way.meter.winAt, token: way.tokenName, tval: room.tokens, ttotal: way.cluesNeeded })}</p>
        </div>
      )}
      <span className="sr-only" aria-live="polite">{t('hud.top.dayPhase', { day: room.day, phase: phaseLabel })}</span>
    </div>
  )
}

// ─────────────────────────────── PARTY (top-left) ───────────────────────────────
/** Friends + their roles + your own role/ability (and the Trickster's pranks) + the invite link, in one panel. */
function Party() {
  const t = useT()
  const room = useGame((s) => s.room)!
  const phone = usePhoneLandscape()
  const touch = useTouch()
  const [copied, setCopied] = useState(false)
  const roles = room.way.roles
  const role = roles.find((r) => r.id === room.you.roleId)
  const me = room.members.find((m) => m.username === room.you.username)
  const playing = room.status === 'playing'
  const abilityReady = !!role && playing && (me?.abilityUsedDay ?? 0) < room.day && ['restore', 'snapshot', 'reveal'].includes(role.abilityKind)
  const openRoles = () => { sfx.play('open'); useGame.getState().setPanel({ kind: 'roles' }) }
  const invite = (el: HTMLElement) => {
    navigator.clipboard?.writeText(`${location.origin}/room/${room.code}`)
    openInviteEmail(room.code)
    setCopied(true); sfx.play('coin')
    burst(el, { glyphs: ['✉', '✦', '❄'], count: 7, spread: 34 })
    setTimeout(() => setCopied(false), 1500)
  }
  const roleBtn = role && (
    <Tooltip label={`${role.name}: ${role.ability}`} side={phone ? 'bottom' : 'right'}>
      <button type="button" onClick={openRoles} aria-label={t(abilityReady ? 'hud.party.yourRoleReady' : 'hud.party.yourRole', { name: role.name })}
        className={`chip relative flex items-center gap-1.5 px-2 py-1 text-xs font-bold ${abilityReady ? 'chip-lit' : ''} ${phone ? 'px-1.5 py-0.5' : 'w-full'}`}>
        <span aria-hidden className="text-sm leading-none">{role.emoji}</span>
        <span className={`min-w-0 flex-1 truncate text-left ${phone ? 'hidden' : ''}`}>{role.name}</span>
        {abilityReady && <span className="rounded-full bg-[var(--glow)] px-1.5 text-[10px] text-[color:var(--on-glow)] [text-shadow:none]">{t('hud.party.ready')}</span>}
      </button>
    </Tooltip>
  )
  const trickBtn = room.you.isTrickster && playing && (
    <button type="button" onClick={openRoles} aria-label={t(room.you.pranksLeftToday ? 'hud.party.tricksterAriaReady' : 'hud.party.tricksterAria')} title={t('hud.party.tricksterTitle')}
      className={`chip flex items-center gap-1.5 px-2 py-1 text-xs font-bold ${phone ? 'px-1.5 py-0.5' : 'w-full'} ${room.you.pranksLeftToday ? 'chip-lit' : ''}`}>
      <span aria-hidden>🤫</span><span className={phone ? 'hidden' : ''}>{t(room.you.pranksLeftToday ? 'hud.party.tricksterLabelReady' : 'hud.party.tricksterLabel')}</span>
    </button>
  )

  if (phone) {
    return (
      <div className="hud-z-party flex w-auto! items-center gap-1">
        <div role="group" aria-label={t('hud.party.party')} className="frame frame-flat flex items-center gap-1 py-1 pr-1 pl-1">
          <span className="flex -space-x-1.5">
            {room.members.map((m) => {
              const mine = m.username === room.you.username
              const r = roles.find((x) => x.id === m.roleId)
              return (
                <button key={m.userId} type="button" data-fb-tag={m.username}
                  onClick={(e) => { sfx.play('tick', { volume: 0.5 }); openCard(m.username, e.currentTarget) }}
                  aria-label={`${m.username}${mine ? t('hud.party.ariaYou') : ''}${r ? `, ${r.name}` : ''}${m.online ? '' : t('hud.party.ariaAway')}${t('hud.party.openCard')}`}
                  className="portrait size-7 rounded-full text-[11px]"
                  style={{ background: m.avatar.body, boxShadow: mine ? '0 0 0 2px var(--glow), 0 0 10px -2px var(--glow)' : undefined, opacity: m.online ? 1 : 0.55 }}>
                  {m.username[0]?.toUpperCase()}
                  {m.isHost && <IconCrown size={11} className="absolute -top-2 left-1/2 -translate-x-1/2" />}
                  <span className={`absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-[var(--paper)] ${m.online ? 'bg-candle shadow-[0_0_6px_2px_var(--glow)]' : 'bg-stone-400'}`} />
                </button>
              )
            })}
          </span>
          {roleBtn}
          {trickBtn}
        </div>
      </div>
    )
  }
  return (
    <section aria-label={t('hud.party.party')} className="hud-z-party frame p-2">
      <div className="mb-1 flex items-center justify-between gap-1 px-1">
        <span className="font-display text-[15px] leading-none">{t('hud.party.party')} <span className="text-[11px] text-frame-text/75">{room.members.length}/6</span></span>
        <Tooltip label={copied ? t('hud.top.copied') : t('hud.party.copyInviteTip', { code: room.code })} side="right">
          <button type="button" onClick={(e) => invite(e.currentTarget)} aria-label={t('hud.party.inviteAria', { code: room.code })}
            className="btn-ghost flex items-center gap-1 px-1.5 py-0.5 text-[11px]">
            {copied ? <IconCheck size={12} /> : <IconEnvelope size={12} />} {copied ? t('hud.party.copiedBtn') : t('hud.party.inviteBtn')}
          </button>
        </Tooltip>
      </div>
      <ul className="space-y-1">
        {room.members.map((m, i) => {
          const r = roles.find((x) => x.id === m.roleId)
          const mine = m.username === room.you.username
          return (
            <li key={m.userId} data-fb-tag={m.username} className="tag flex items-center gap-2 py-0.5 pr-1.5 pl-3.5 text-[13px]" data-me={mine} style={{ rotate: `${(((i * 37) % 5) - 2) * 0.4}deg` }}>
              <button type="button" onClick={(e) => { sfx.play('tick', { volume: 0.5 }); openCard(m.username, e.currentTarget.closest('li') ?? e.currentTarget) }}
                aria-label={`${m.username}${mine ? t('hud.party.ariaYou') : ''}${m.online ? '' : t('hud.party.ariaAway')}${m.isHost ? t('hud.party.ariaHost') : ''}${t('hud.party.openCard')}`}
                className="flex min-w-0 flex-1 items-center gap-2 rounded-full text-left transition-transform hover:translate-x-0.5">
                <span className="portrait size-6 text-[11px]" aria-hidden style={{ background: m.avatar.body }}>
                  {m.username[0]?.toUpperCase()}
                  {m.isHost && <IconCrown size={12} className="absolute -top-2.5 left-1/2 -translate-x-1/2" />}
                  <span title={m.online ? t('hud.party.here') : t('hud.party.away')} className={`absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-[var(--paper)] ${m.online ? 'bg-candle shadow-[0_0_6px_2px_var(--glow)]' : 'bg-stone-400'}`} />
                </span>
                <span aria-hidden className="min-w-0 flex-1 truncate font-semibold">{m.username}{mine && <span className="ml-1 text-[10px] font-normal opacity-75">{t('hud.party.you')}</span>}</span>
              </button>
              {r && (
                <Tooltip label={`${r.name}: ${r.ability}`} side="right">
                  <span className="grid size-5 place-items-center rounded-full bg-black/10 text-xs" role="img" aria-label={r.name}>{r.emoji}</span>
                </Tooltip>
              )}
            </li>
          )
        })}
      </ul>
      <PetStatusDock />
      {(roleBtn || trickBtn) && <div className="mt-1.5 flex flex-col gap-1">{roleBtn}{trickBtn}</div>}
      {/* the call lives here with a mouse; on touch it is the ▾ popover of the Talk button (voice/RoomCall.tsx), never both */}
      {!touch && <RoomCall className="mt-2 border-t border-frame-text/15 pt-2" />}
    </section>
  )
}

// ─────────────────────────────── TODAY (top-right) ───────────────────────────────
/** Today's three stations as a checklist, with the village map as a second tab (M). Folds to a chip. */
export function QuestTracker() {
  const t = useT()
  const room = useGame((s) => s.room)!
  const results = useGame((s) => s.results)
  const presence = useGame((s) => s.presence)
  const tab = useHudUi((s) => s.todayTab)
  const setTab = useHudUi((s) => s.setTodayTab)
  const phone = usePhoneLandscape()
  // any station solved by anyone (scalar count, so the selector stays stable) → a village cheer
  const solvedN = useGame((s) => { let n = 0; const acts = s.room?.activities; if (acts) for (const k in acts) if (acts[k]?.status === 'done') n++; return n })
  const prevSolved = useRef(solvedN)
  useEffect(() => { if (solvedN > prevSolved.current) sfx.cheer('medium'); prevSolved.current = solvedN }, [solvedN])
  const [open, setOpen] = useState(() => typeof window === 'undefined' || window.innerWidth >= 1024)
  // M: the map (desktop: the Map tab; phones: the big sheet)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'm' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
      const el = document.activeElement as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
      if (useGame.getState().panel) return
      if (phone) { window.dispatchEvent(new CustomEvent('fb:map-sheet')); return }
      const t = useHudUi.getState().todayTab
      sfx.play('pop', { volume: 0.3 })
      if (t === 'map' && open) setTab('stations'); else { setTab('map'); setOpen(true) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [phone, open, setTab])
  // the Menu's "Village map" sets the tab → make sure the panel is unfolded to show it
  useEffect(() => { if (tab === 'map' && !phone) setOpen(true) }, [tab, phone])
  if (room.status !== 'playing') return null
  const day = room.way.days[room.day - 1]!
  const doneN = day.activities.filter((a) => room.activities[a.id]?.status === 'done').length
  const pick = (t: 'stations' | 'map') => {
    if (open && tab === t) { sfx.play('close', { volume: 0.5 }); setOpen(false); return }
    sfx.play('open', { volume: 0.5 }); setTab(t); setOpen(true)
  }
  const showList = open && (phone || tab === 'stations')
  return (
    <aside aria-label={t('hud.today.aria')} className="hud-z-today">
      <div className="flex items-center gap-1" role="group" aria-label={t('hud.today.panelAria')}>
        <button type="button" onClick={() => pick('stations')} aria-expanded={showList}
          aria-label={t(showList ? 'hud.today.stationsFold' : 'hud.today.stationsShow', { done: doneN, total: day.activities.length })}
          className={`chip flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold phone-l:px-2.5 phone-l:py-1 ${showList ? 'chip-lit' : ''}`}>
          <IconScroll size={14} /> {t('hud.today.today')} <span className="tabular-nums">{doneN}/{day.activities.length}</span>
          <IconChevron size={11} dir={showList ? 'up' : 'down'} />
        </button>
        {phone ? <Minimap /> : (
          <button type="button" onClick={() => pick('map')} aria-expanded={open && tab === 'map'} aria-label={open && tab === 'map' ? t('hud.today.mapHide') : t('hud.today.mapShow')} title={t('hud.today.mapTitle')}
            className={`chip flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold ${open && tab === 'map' ? 'chip-lit' : ''}`}>
            <span aria-hidden>🧭</span> {t('hud.today.map')}
          </button>
        )}
      </div>
      {open && !phone && tab === 'map' && <div className="mt-2 self-center"><Minimap /></div>}
      {showList && (
        <div className="mt-1.5 flex min-h-0 w-full flex-col origin-top animate-swing phone-l:animate-none">
          <div className="scroll-rod" aria-hidden />
          <div className="paper scroll-ink scroll-thin mx-1 min-h-0 overflow-y-auto rounded-none px-3 pt-2 pb-2.5 phone-l:px-2 phone-l:pt-1 phone-l:pb-1.5">
            <div className="truncate font-display text-[15px] leading-tight phone-l:text-[13px]">{ZONE_INFO[day.zone]?.emoji} {day.locationName}</div>
            <div className="garland-rule garland-rule-ink my-1" aria-hidden />
            <ul>
              {day.activities.map((a) => {
                const st = room.activities[a.id]
                const r = results[a.id]
                const here = presence[a.id] ?? []
                const status = st?.status === 'done' ? 'done' : st?.status === 'failed' ? 'failed' : 'open'
                return (
                  <li key={a.id} className="quest-item py-1 phone-l:py-0.5" data-status={status}>
                    <div className="flex items-center gap-2 text-[13px] phone-l:text-xs">
                      <span className="stamp" data-done={status === 'done'} aria-hidden>{status === 'done' ? <IconCheck size={14} /> : kindEmoji(a.kind)}</span>
                      <span className="quest-title min-w-0 flex-1 font-semibold break-words line-clamp-2 leading-snug">{a.title}{status === 'done' && <span className="sr-only">{t('hud.today.solvedSr')}</span>}{status === 'failed' && <span className="sr-only">{t('hud.today.failedSr')}</span>}</span>
                      {here.length > 0 && (
                        <span title={t('hud.today.here', { n: here.length })} role="img" aria-label={t('hud.today.here', { n: here.length })} className="flex items-center gap-0.5 rounded-full bg-[var(--ribbon)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--act-text)] shadow">
                          <IconLantern size={11} /> {here.length}
                        </span>
                      )}
                    </div>
                    {status === 'done' && st && st.by.length > 0 && <div className="line-clamp-2 pl-8 text-[11px] italic opacity-75 break-words">{t('hud.today.solvedBy', { names: st.by.join(', ') })}</div>}
                    {status !== 'done' && r && !r.ok && <div className="line-clamp-2 pl-8 text-[11px] opacity-75 break-words">{t('hud.today.tried', { name: r.by, n: st?.attempts ?? 0 })}</div>}
                  </li>
                )
              })}
            </ul>
            {room.phase === 'intro' && <p className="mt-1 text-[11px] italic opacity-80">{room.members.find((m) => m.username === room.you.username)?.isHost ? t('hud.today.unlockHost', { day: room.day }) : t('hud.today.unlockWait')}</p>}
          </div>
          <div className="scroll-rod" aria-hidden />
        </div>
      )}
    </aside>
  )
}


const TONE_GLYPH = { info: '❄️', good: '🌟', bad: '🧊', magic: '🔮' } as const

export function Toasts() {
  const tr = useT()
  const toasts = useGame((s) => s.toasts)
  // every fresh note pinned to the corner rustles in
  const lastToastId = useGame((s) => s.toasts.length ? s.toasts[s.toasts.length - 1]!.id : 0)
  const seenToast = useRef(lastToastId)
  useEffect(() => { if (lastToastId > seenToast.current) sfx.paper('flip', { volume: 0.55 }); seenToast.current = lastToastId }, [lastToastId])
  const latest = toasts.length ? toasts[toasts.length - 1]! : null
  return (
    <>
    <EmoteWheel />
    <SitWarm />
    {/* screen readers: each fresh note is read once (politely), without the dismiss buttons */}
    <div className="sr-only" role="status" aria-live="polite">{latest && <span key={latest.id}>{latest.text}</span>}</div>
    <div className="hud-z-moments flex flex-col gap-2 [&>*:nth-last-child(n+4)]:hidden phone-l:gap-1.5 phone-l:[&>*:nth-last-child(n+3)]:hidden">
      {toasts.map((t) => (
        <button
          key={t.id}
          type="button"
          data-tone={t.tone}
          aria-label={tr('hud.toast.dismiss', { text: t.text })}
          className="note pointer-events-auto flex animate-note-in items-start gap-2 py-2 pr-3 pl-3.5 text-left text-sm font-semibold phone-l:py-1 phone-l:text-xs"
          style={{ ['--tilt' as string]: `${t.id % 2 ? -0.8 : 0.7}deg` }}
          onClick={() => { sfx.play('pop', { volume: 0.5 }); useGame.getState().dismissToast(t.id) }}
        >
          <span aria-hidden className="relative mt-px text-base leading-none">
            {TONE_GLYPH[t.tone]}
            <IconSnowflake size={9} className="absolute -top-1.5 -right-2 animate-spin text-[color:var(--pin-friend)] [animation-duration:4s]" />
          </span>
          <span className="min-w-0 flex-1">{t.text}</span>
        </button>
      ))}
    </div>
    </>
  )
}

export function HitSplat() {
  const hit = useGame((s) => s.hitFx)
  const [on, setOn] = useState(false)
  useEffect(() => { if (!hit) return; setOn(true); const t = setTimeout(() => setOn(false), 1400); return () => clearTimeout(t) }, [hit])
  if (!on) return null
  return <div aria-hidden className="pointer-events-none absolute inset-0 z-30 animate-pop bg-[radial-gradient(circle_at_50%_45%,rgba(255,255,255,0.95)_0,rgba(255,255,255,0.7)_18%,transparent_45%)]" />
}
