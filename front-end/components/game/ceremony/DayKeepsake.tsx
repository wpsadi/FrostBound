'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
import { send } from '@/lib/net'
import { sfx } from '@/lib/audio/sfx'
import { Button } from '@/components/ui/Button'
import { useDialog } from '@/components/ui/a11y'
import type { PlayerStats, StatKey } from '@/lib/game/protocol'
import { KIND_ICON } from '../hud/story'
import { Lantern, friendColor } from './Bonfire'
import { OPTION_HUES, OPTION_HUES_SPOOKY, OPTION_LETTERS, loadBaseline, markKeepsakeSeen } from './store'
import { useT } from '@/lib/i18n/client'
import { richT } from '@/lib/i18n/rich'
import type { DictKey } from '@/lib/i18n/dict'

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V']
const AWARDS: { key: StatKey; title: DictKey; icon: string }[] = [
  { key: 'solves', title: 'ceremony.keepsake.award.solves', icon: '🔐' },
  { key: 'hits', title: 'ceremony.keepsake.award.hits', icon: '☃️' },
  { key: 'npcChats', title: 'ceremony.keepsake.award.npcChats', icon: '🗣️' },
  { key: 'chats', title: 'ceremony.keepsake.award.chats', icon: '💬' },
  { key: 'emotes', title: 'ceremony.keepsake.award.emotes', icon: '🎉' },
  { key: 'fails', title: 'ceremony.keepsake.award.fails', icon: '🧤' },
]

function Countdown({ at }: { at: number }) {
  const t = useT()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const s = Math.max(0, Math.floor((at - now) / 1000))
  return <span className="font-bold text-candle tabular-nums">{t('ceremony.keepsake.countdown', { h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 })}</span>
}

/**
 * "Day N complete" — a keepsake card the group gets after the twist: the three stations stamped with who
 * cracked them, the path the lanterns chose (and who held out for another), today's little awards from the
 * room's live stats, the warmth gained, the clue pinned, and the narrator's first line about *your* day.
 * The host turns the page from here.
 */
export function DayKeepsake({ onClose }: { onClose: () => void }) {
  const room = useGame((s) => s.room)!
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  const close = () => { sfx.paper('close'); markKeepsakeSeen(room.code, room.day); onClose() }
  useDialog(box, close)
  const dayN = room.day
  const day = room.way.days[dayN - 1]!
  const spooky = room.way.theme === 'dark'
  const hues = spooky ? OPTION_HUES_SPOOKY : OPTION_HUES
  const [base] = useState(() => loadBaseline(room.code, dayN))
  useEffect(() => { sfx.duck(2400, 0.45); sfx.paper('open'); const t = setTimeout(() => sfx.play('chime', { volume: 0.5 }), 500); return () => clearTimeout(t) }, [])

  const stats = room.stats
  const deltas = useMemo(() => {
    const out: Record<string, PlayerStats> = {}
    for (const [u, st] of Object.entries(stats ?? {})) {
      const b = base?.stats[u]
      out[u] = Object.fromEntries(Object.entries(st).map(([k, v]) => [k, Math.max(0, Number(v) - Number(b?.[k as StatKey] ?? 0))])) as PlayerStats
    }
    return out
  }, [stats, base])
  const total = (k: StatKey) => Object.values(deltas).reduce((n, d) => n + (d[k] ?? 0), 0)

  const awards = useMemo(() => {
    const given = new Set<string>()
    const out: { u: string; title: string; icon: string; n: number }[] = []
    for (const a of AWARDS) {
      if (out.length >= 3) break
      const best = Object.entries(deltas).filter(([u]) => !given.has(u)).sort((x, y) => (y[1][a.key] ?? 0) - (x[1][a.key] ?? 0))[0]
      if (best && (best[1][a.key] ?? 0) > 0) { given.add(best[0]); out.push({ u: best[0], title: t(a.title), icon: a.icon, n: best[1][a.key] ?? 0 }) }
    }
    return out
  }, [deltas, t])

  const stations = day.activities.map((a) => ({ a, st: room.activities[a.id] }))
  const solved = stations.filter((s) => s.st?.status === 'done').length
  const result = room.voteResults[String(dayN)]
  const votes = room.votes[String(dayN)] ?? {}
  const winIdx = day.vote.options.findIndex((o) => o.id === result?.optionId)
  const winner = day.vote.options[winIdx]
  const memberOf = (u: string) => room.members.find((m) => m.username === u)
  const choosers = Object.keys(votes).filter((u) => votes[u] === result?.optionId)
  const holdouts = Object.keys(votes).filter((u) => votes[u] !== result?.optionId)
  const clue = [...room.clues].reverse().find((c) => c.day === dayN)
  const chapter = room.chronicle.find((c) => c.day === dayN)?.text
  const firstLine = chapter ? (chapter.match(/^[^.!?]*[.!?]/)?.[0] ?? chapter.slice(0, 180)) : null
  const meterDelta = base ? room.meter - base.meter : null
  const tokenDelta = base ? room.tokens - base.tokens : null

  const me = room.members.find((m) => m.username === room.you.username)
  const host = room.members.find((m) => m.isHost)
  const locked = !!room.dayUnlocksAt && Date.now() < room.dayUnlocksAt
  const canTurn = room.phase === 'twist' && !!me?.isHost && !locked
  const turn = () => { sfx.play('click'); markKeepsakeSeen(room.code, dayN); send({ t: 'advance', from: 'twist', day: dayN }); onClose() }

  const deeds = [
    total('snowballs') && t(total('snowballs') === 1 ? 'ceremony.keepsake.deed.snowballs.one' : 'ceremony.keepsake.deed.snowballs.other', { n: total('snowballs') }) + (total('hits') ? t('ceremony.keepsake.deed.landed', { n: total('hits') }) : ''),
    total('chats') && t(total('chats') === 1 ? 'ceremony.keepsake.deed.chats.one' : 'ceremony.keepsake.deed.chats.other', { n: total('chats') }),
    total('npcChats') && t(total('npcChats') === 1 ? 'ceremony.keepsake.deed.npcChats.one' : 'ceremony.keepsake.deed.npcChats.other', { n: total('npcChats') }),
    total('emotes') && t(total('emotes') === 1 ? 'ceremony.keepsake.deed.emotes.one' : 'ceremony.keepsake.deed.emotes.other', { n: total('emotes') }),
    total('fails') && t(total('fails') === 1 ? 'ceremony.keepsake.deed.fails.one' : 'ceremony.keepsake.deed.fails.other', { n: total('fails') }),
  ].filter(Boolean) as string[]

  return (
    <div className="absolute inset-0 z-[45] flex items-center justify-center bg-[radial-gradient(ellipse_at_50%_50%,rgba(20,10,4,.35),rgba(5,3,2,.72))] p-3 phone-l:pt-[var(--fb-st)] phone-l:pb-[var(--fb-sb)]" onClick={close}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="fbc-keepsake-title" tabIndex={-1} onClick={(e) => e.stopPropagation()}
        className="fbc-keepsake paper paper-bordered relative max-h-[92svh] w-full max-w-2xl overflow-y-auto px-5 py-5 outline-none [scrollbar-width:thin] sm:px-7 phone-l:max-h-full phone-l:max-w-4xl phone-l:px-4 phone-l:py-3">
        {/* header */}
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-extrabold tracking-[0.3em] uppercase opacity-70">{t('ceremony.keepsake.kicker', { n: ROMAN[dayN] ?? dayN })}</p>
            <h2 id="fbc-keepsake-title" className="font-display text-3xl leading-tight phone-l:text-2xl">{t('ceremony.keepsake.title', { day: dayN })}</h2>
            <p className="font-display text-lg italic opacity-80 phone-l:text-sm">{day.title} · {day.locationName}</p>
          </div>
          <span className="fbc-stamp wax-seal shrink-0" style={{ ['--seal' as string]: '58px', fontSize: 20, animationDelay: '.5s', ['--r' as string]: '-12deg' }} aria-hidden>{solved === 3 ? '★' : '✓'}</span>
        </div>

        <div className="mt-3 grid gap-4 phone-l:mt-2 phone-l:grid-cols-2 phone-l:gap-3 sm:grid-cols-2">
          {/* stations */}
          <section aria-label={t('ceremony.keepsake.stationsAria')}>
            <h3 className="mb-1.5 text-xs font-extrabold tracking-widest uppercase opacity-70">{t('ceremony.keepsake.stations', { solved })}</h3>
            <ul className="space-y-1.5">
              {stations.map(({ a, st }, i) => {
                const ok = st?.status === 'done'
                const who = st?.submitter ? [st.submitter, ...(st.by ?? []).filter((u) => u !== st.submitter)] : st?.by ?? []
                return (
                  <li key={a.id} className="fbc-postmark flex items-center gap-2.5 px-2.5 py-1.5">
                    <span className="fbc-stamp grid size-9 shrink-0 place-items-center rounded-lg text-lg" aria-hidden
                      style={{ animationDelay: `${0.8 + i * 0.18}s`, ['--r' as string]: `${i % 2 ? 6 : -6}deg`, background: ok ? 'color-mix(in srgb, var(--leaf) 25%, transparent)' : 'color-mix(in srgb, var(--paper-ink) 10%, transparent)' }}>
                      {ok ? KIND_ICON[a.kind] ?? '✨' : '❄'}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-display text-[15px] leading-tight">{a.title}</span>
                      <span className="block truncate text-xs opacity-75">
                        {ok ? (who.length ? <>{richT(t, 'ceremony.keepsake.crackedBy', { names: <b>{who.slice(0, 3).join(', ')}</b> })}{who.length > 3 ? ` +${who.length - 3}` : ''}</> : t('ceremony.keepsake.crackedTogether')) : t('ceremony.keepsake.leftInSnow') + (st?.attempts ? t(st.attempts === 1 ? 'ceremony.keepsake.afterTries.one' : 'ceremony.keepsake.afterTries.other', { n: st.attempts }) : '')}
                      </span>
                    </span>
                  </li>
                )
              })}
            </ul>
          </section>

          {/* the vote */}
          <section aria-label={t('ceremony.keepsake.voteAria')}>
            <h3 className="mb-1.5 text-xs font-extrabold tracking-widest uppercase opacity-70">{t('ceremony.keepsake.byTheBonfire')}</h3>
            {winner ? (
              <div className="fbc-postmark px-3 py-2">
                <p className="flex items-start gap-2 font-display text-[15px] leading-snug">
                  <span aria-hidden className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold text-[#2a1606]" style={{ background: hues[winIdx % hues.length] }}>{OPTION_LETTERS[winIdx]}</span>
                  <span>“{winner.label}”</span>
                </p>
                <div className="mt-1.5 flex flex-wrap items-end gap-x-2 gap-y-1">
                  {choosers.map((u, i) => (
                    <span key={u} className="flex items-center gap-1 text-xs font-semibold"><Lantern size={14} color={friendColor(memberOf(u)?.avatar.body)} lit sway={i * 0.4} />{u}</span>
                  ))}
                  {!choosers.length && <span className="text-xs italic opacity-75">{t('ceremony.keepsake.noLanterns')}</span>}
                </div>
                {holdouts.length > 0 && (
                  <p className="mt-1 text-xs italic opacity-75">
                    {holdouts.map((u) => t('ceremony.keepsake.wanted', { name: u, choice: day.vote.options.find((o) => o.id === votes[u])?.label ?? '…' })).join(' · ')}
                  </p>
                )}
              </div>
            ) : <p className="text-sm italic opacity-75">{t('ceremony.keepsake.voteWarm')}</p>}
            {(meterDelta !== null || tokenDelta) ? (
              <p className="mt-2 flex flex-wrap gap-1.5 text-xs font-bold">
                {meterDelta !== null && <span className="rounded-full bg-[color-mix(in_srgb,var(--leaf)_20%,transparent)] px-2 py-0.5 tabular-nums">{t('ceremony.keepsake.meterToday', { delta: `${meterDelta >= 0 ? '+' : ''}${meterDelta}`, meter: room.way.meter.name, now: room.meter, winAt: room.way.meter.winAt })}</span>}
                {!!tokenDelta && <span className="rounded-full bg-[color-mix(in_srgb,var(--rim)_25%,transparent)] px-2 py-0.5 tabular-nums">{t(tokenDelta === 1 ? 'ceremony.keepsake.tokens.one' : 'ceremony.keepsake.tokens.other', { n: tokenDelta })}</span>}
              </p>
            ) : null}
            {clue && <p className="mt-2 line-clamp-3 text-xs leading-snug"><b>{t('ceremony.keepsake.newClue')}</b> {clue.text}</p>}
          </section>
        </div>

        {/* what the group did */}
        {(deeds.length > 0 || awards.length > 0) && (
          <section aria-label={t('ceremony.keepsake.groupAria')} className="mt-3 phone-l:mt-2">
            <h3 className="mb-1.5 text-xs font-extrabold tracking-widest uppercase opacity-70">{base ? t('ceremony.keepsake.groupToday') : t('ceremony.keepsake.groupSoFar')}</h3>
            {deeds.length > 0 && <p className="font-display text-[15px] leading-snug phone-l:text-sm">{deeds.join(' · ')}.</p>}
            {awards.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-2">
                {awards.map((a, i) => (
                  <li key={a.u} className="fbc-stamp flex items-center gap-1.5 rounded-full border-2 border-[color:var(--rim)] px-2.5 py-0.5 text-xs" style={{ animationDelay: `${1.4 + i * 0.2}s`, ['--r' as string]: `${i % 2 ? 2 : -2}deg` }}>
                    <span aria-hidden>{a.icon}</span><b>{a.title}</b><span className="opacity-80">— {a.u}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {firstLine && <blockquote className="mt-3 border-l-2 border-[color:var(--ribbon)] pl-3 font-display text-[15px] italic leading-snug opacity-90 phone-l:mt-2 phone-l:text-sm">“{firstLine.trim()}” <span className="not-italic opacity-60">{t('ceremony.keepsake.storybook')}</span></blockquote>}

        {/* footer */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 phone-l:mt-2">
          <button type="button" onClick={close} className="rounded-full px-3 py-1.5 text-sm font-semibold opacity-80 hover:opacity-100 phone-l:min-h-10">{t('ceremony.keepsake.tuckAway')}</button>
          {room.phase === 'twist' && (
            canTurn
              ? <Button size="lg" sound={null} sparkle onClick={turn} icon={<span>{dayN >= 5 ? '🎭' : spooky ? '🌙' : '📖'}</span>}>{dayN >= 5 ? t('ceremony.keepsake.toFinale') : t('ceremony.keepsake.turnPage', { day: dayN + 1 })}</Button>
              : <span className="flex items-center gap-2 text-sm"><span aria-hidden className="animate-flicker">🕯️</span>{locked && room.dayUnlocksAt ? <>{richT(t, 'ceremony.keepsake.opensIn', { time: <Countdown at={room.dayUnlocksAt} /> }, { day: dayN + 1 })}</> : <>{richT(t, 'ceremony.keepsake.hostWillTurn', { host: host ? <b>{host.username}</b> : t('ceremony.theHost') })}</>}</span>
          )}
        </div>
      </div>
    </div>
  )
}
