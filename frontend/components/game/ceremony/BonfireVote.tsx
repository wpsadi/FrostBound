'use client'
import { More } from '@/components/ui/More'
import { useEffect, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
import { send } from '@/lib/net'
import { sfx } from '@/lib/audio/sfx'
import { Modal } from '@/components/ui/Panel'
import { burst } from '@/components/ui/burst'
import { DelayedLoader } from '@/components/ui/Loader'
import { Bonfire, Lantern, arcPositions, friendColor } from './Bonfire'
import { CeremonyStyles } from './CeremonyStyles'
import { ceremonySfx } from './audio'
import { OPTION_HUES, OPTION_HUES_SPOOKY, OPTION_LETTERS } from './store'
import { Portrait } from '@/components/game/hud/story/Portrait'
import { npcLook } from '@/components/game/hud/story/cast'
import { useT } from '@/lib/i18n/client'
import { stripStage } from '@/lib/stage'

const EMPTY: Record<string, string> = {}

/**
 * The Evening Vote, as a ring of lanterns around the bonfire: every friend has a lantern in their own colour,
 * and it catches light — with the letter of their choice on the glass — the instant they vote.
 * When only one lantern is still dark, the circle holds its breath.
 */
export function BonfireVotePanel({ onClose }: { onClose: () => void }) {
  const room = useGame((s) => s.room)!
  const t = useT()
  const votes = useGame((s) => (s.room ? s.room.votes[String(s.room.day)] : undefined)) ?? EMPTY
  const reasons = useGame((s) => (s.room ? s.room.voteReasons?.[String(s.room.day)] : undefined)) ?? EMPTY
  const day = room.way.days[room.day - 1]!
  const spooky = room.way.theme === 'dark'
  const hues = spooky ? OPTION_HUES_SPOOKY : OPTION_HUES
  const result = room.voteResults[String(room.day)]
  const voices = room.voteVoices?.[String(room.day)] ?? []
  const tomorrow = room.consequences?.[String(room.day)]
  const open = room.phase === 'vote'
  const me = room.you.username
  const members = room.members
  // a solo player's villager friend keeps a lantern in the circle too (it only ever breaks a tie)
  const buddy = room.buddy?.with ? room.buddy : null
  const buddyNpc = buddy ? room.way.npcs.find((n) => n.id === buddy.npcId) : undefined
  const buddyVote = buddy ? votes[buddy.key] : undefined
  const letterOf = (optionId: string | undefined) => {
    const i = day.vote.options.findIndex((o) => o.id === optionId)
    return i >= 0 ? OPTION_LETTERS[i] : undefined
  }

  // lanterns catching light live: a rising pluck per new vote + a brief flare on that lantern
  const prev = useRef<Record<string, string> | null>(null)
  const plucks = useRef<ReturnType<typeof setTimeout>[]>([])
  const [fresh, setFresh] = useState<Record<string, number>>({})
  useEffect(() => {
    const before = prev.current
    prev.current = votes
    if (!before) return
    const lit = Object.keys(votes).filter((u) => before[u] !== votes[u])
    if (!lit.length) return
    const count = Object.keys(votes).length
    if (plucks.current.length > 32) plucks.current = plucks.current.slice(-16) // older ones have long since rung
    lit.forEach((u, i) => plucks.current.push(setTimeout(() => { if (u !== me) ceremonySfx.lanternLit(count - lit.length + i) }, i * 120)))
    const now = Date.now()
    setFresh((f) => ({ ...f, ...Object.fromEntries(lit.map((u) => [u, now])) }))
    const t = setTimeout(() => setFresh((f) => Object.fromEntries(Object.entries(f).filter(([, at]) => Date.now() - at < 800))), 900)
    return () => clearTimeout(t)
  }, [votes, me])
  // unmount: silence any plucks still queued
  useEffect(() => () => { plucks.current.forEach(clearTimeout); plucks.current = [] }, [])

  const cast = members.filter((m) => votes[m.username]).length
  const waitingOn = open ? members.filter((m) => !votes[m.username]) : []
  const lastOne = open && members.length > 1 && waitingOn.length === 1 ? waitingOn[0]! : null
  // the hush: one soft heartbeat when the circle comes down to the last lantern
  const lastName = lastOne?.username
  useEffect(() => { if (lastName) ceremonySfx.heartbeat() }, [lastName])

  const seats = members.length + (buddy ? 1 : 0)
  const pos = arcPositions(seats, -90, seats > 1 ? 270 - 360 / seats : -90, 50, 47, 38, 36)

  // busy state: from the tap until the server echoes my vote back (or 5s, whichever first)
  const [sent, setSent] = useState<{ id: string } | null>(null)
  useEffect(() => {
    if (!sent) return
    const t = setTimeout(() => setSent((s) => (s === sent ? null : s)), 5000)
    return () => clearTimeout(t)
  }, [sent])
  const pendingId = sent && votes[me] !== sent.id ? sent.id : null

  const vote = (el: HTMLElement, optionId: string) => {
    if (pendingId === optionId || votes[me] === optionId) return
    setSent({ id: optionId })
    sfx.play('vote'); sfx.play('drum', { volume: 0.5, pitch: 0.8 }); sfx.paper('flip', { volume: 0.5 })
    burst(el.querySelector('[data-seal]') ?? el, { glyphs: ['✦', '❄', '✧'], count: 8, spread: 34 })
    send({ t: 'vote', optionId })
  }

  return (
    <Modal onClose={onClose} icon="🔥" title={t('ceremony.vote.title')} subtitle={t('ceremony.vote.subtitle', { day: room.day })}>
      <CeremonyStyles />
      <p className="mb-2 text-center font-display text-xl leading-snug phone-l:mb-0.5 phone-l:text-base">{day.vote.question}</p>

      {/* the circle around the fire */}
      <div role="img" aria-label={t('ceremony.vote.litCount', { cast, total: members.length }) + (waitingOn.length ? t('ceremony.vote.stillDeciding', { names: waitingOn.map((m) => m.username).join(', ') }) : '')}
        className="relative mx-auto h-48 w-full max-w-md overflow-hidden rounded-[40%] bg-[radial-gradient(ellipse_at_50%_55%,rgba(255,170,80,.16),transparent_65%)] phone-l:h-[6.25rem] phone-l:max-w-sm">
        <div className="fbc-at absolute" style={{ left: '50%', top: '52%' }}>
          <Bonfire size="clamp(44px, 20vw, 92px)" dim={!!lastOne} flare={!!result} embers={8} />
        </div>
        {members.map((m, i) => {
          const choice = votes[m.username]
          const p = pos[i]!
          return (
            <div key={m.userId} className="fbc-at absolute flex flex-col items-center gap-0.5" style={{ left: `${p.x}%`, top: `${p.y}%` }}>
              {reasons[m.username] && <span title={reasons[m.username]} className="fbc-reason animate-pop absolute bottom-full mb-0.5 max-w-[7.5rem] truncate rounded-full bg-[#fff7e0] px-1.5 py-px text-[10px] leading-tight text-[#2a1606] shadow phone-l:max-w-[5rem] phone-l:text-[8px]">“{reasons[m.username]}”</span>}
              <span className="phone-l:hidden"><Lantern color={friendColor(m.avatar.body)} lit={!!choice} mark={choice ? letterOf(choice) : m.username[0]?.toUpperCase()} fresh={!!fresh[m.username]} waiting={lastOne?.username === m.username} away={!m.online && !choice} sway={i * 0.7} /></span>
              <span className="hidden phone-l:block"><Lantern size={18} color={friendColor(m.avatar.body)} lit={!!choice} mark={choice ? letterOf(choice) : ''} fresh={!!fresh[m.username]} waiting={lastOne?.username === m.username} away={!m.online && !choice} sway={i * 0.7} /></span>
              <span className="fbc-name phone-l:max-w-[4.5rem] phone-l:text-[9px]" data-me={m.username === me}>{m.username}</span>
            </div>
          )
        })}
        {buddy && pos[members.length] && (
          <div className="fbc-at absolute flex flex-col items-center gap-0.5" style={{ left: `${pos[members.length]!.x}%`, top: `${pos[members.length]!.y}%` }}>
            {buddy.key in reasons && <span title={reasons[buddy.key]} className="fbc-reason animate-pop absolute bottom-full mb-0.5 max-w-[7.5rem] truncate rounded-full bg-[#fff7e0] px-1.5 py-px text-[10px] leading-tight text-[#2a1606] shadow phone-l:max-w-[5rem] phone-l:text-[8px]">“{reasons[buddy.key]}”</span>}
            <span className="phone-l:hidden"><Lantern color="#ffb347" lit={!!buddyVote} mark={buddyVote ? letterOf(buddyVote) : '🏮'} fresh={!!fresh[buddy.key]} sway={1.3} /></span>
            <span className="hidden phone-l:block"><Lantern size={18} color="#ffb347" lit={!!buddyVote} mark={buddyVote ? letterOf(buddyVote) : ''} fresh={!!fresh[buddy.key]} sway={1.3} /></span>
            <span className="fbc-name flex items-center gap-1 phone-l:max-w-[4.5rem] phone-l:text-[9px]" title={`${buddy.name}, your village friend — only breaks a tie`}>
              {buddyNpc && <Portrait look={npcLook(buddyNpc)} size={14} ring={false} label={buddy.name} className="shrink-0" />}
              {buddy.name.split(' ')[0]}
            </span>
          </div>
        )}
      </div>

      <p role="status" aria-live="polite" className={`mt-1 mb-3 text-center font-display text-[15px] italic phone-l:mt-0 phone-l:mb-1.5 phone-l:text-xs ${lastOne ? 'fbc-beat text-candle' : 'text-frame-text/85'}`}>
        {!open ? (result ? t('ceremony.vote.decided') : t('ceremony.vote.closed'))
          : lastOne ? (lastOne.username === me ? t('ceremony.vote.waitingOnYou') : t('ceremony.vote.allEyesOn', { name: lastOne.username }))
            : cast === 0 ? t('ceremony.vote.allDark')
              : t('ceremony.vote.litCount', { cast, total: members.length })}
      </p>

      <div className="space-y-2.5 phone-l:grid phone-l:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] phone-l:gap-2 phone-l:space-y-0" role="group" aria-label={day.vote.question}>
        {day.vote.options.map((o, i) => {
          const voters = members.filter((m) => votes[m.username] === o.id)
          const mine = votes[me] === o.id
          const chosen = result?.optionId === o.id
          const hue = hues[i % hues.length]!
          return (
            <button key={o.id} disabled={!open}
              onClick={(e) => vote(e.currentTarget, o.id)}
              data-mine={mine} data-chosen={chosen} aria-pressed={mine}
              aria-busy={pendingId === o.id || undefined} data-busy={pendingId === o.id || undefined}
              className="ballot data-busy:translate-y-px data-busy:cursor-progress w-full py-2.5 pr-3 pl-4 phone-l:py-1.5 phone-l:pr-2 phone-l:pl-3"
              style={{ rotate: `${(i % 2 ? 0.35 : -0.35)}deg` }}>
              <div className="flex items-center gap-3 phone-l:gap-2">
                <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full font-display text-lg font-bold text-[#2a1606] phone-l:size-6 phone-l:text-sm" style={{ background: hue, boxShadow: `0 0 12px -2px ${hue}` }}>{OPTION_LETTERS[i]}</span>
                <span className="min-w-0 flex-1 text-left">
                  {chosen && <span className="banner banner-gold mb-1 text-[10px] font-extrabold tracking-wider uppercase">{t('ceremony.villageChose')}</span>}
                  <span className="block font-display text-lg leading-snug phone-l:text-[14px]">{o.label}</span>
                  {voices.filter((v) => v.optionId === o.id).map((v) => {
                    const npc = room.way.npcs.find((n) => n.id === v.npcId)
                    return (
                      <span key={v.npcId} className="mt-0.5 flex items-start gap-1.5 text-[13px] leading-snug italic opacity-85 phone-l:text-[11px]">
                        {npc && <Portrait look={npcLook(npc)} size={20} ring={false} label={npc.name} className="mt-px shrink-0" />}
                        <span><b className="not-italic">{v.name.split(' ')[0]}:</b> {stripStage(v.line)}</span>
                      </span>
                    )
                  })}
                </span>
                <span className="flex items-end gap-0.5" role="img" aria-label={voters.length ? t('ceremony.vote.votesBy', { names: voters.map((m) => m.username).join(', ') }) : t('ceremony.vote.noVotes')}>
                  {voters.map((m, j) => <span key={m.userId} title={m.username}><Lantern size={16} color={friendColor(m.avatar.body)} lit mark="" sway={j * 0.5} /></span>)}
                  {buddy && buddyVote === o.id && <span title={`${buddy.name} (village friend)`}><Lantern size={13} color="#ffb347" lit mark="" sway={1.1} /></span>}
                </span>
                <span data-seal aria-hidden className={`grid size-9 shrink-0 place-items-center rounded-full phone-l:size-7 ${mine ? '' : 'border-2 border-dashed border-[color:color-mix(in_srgb,var(--paper-edge)_80%,black)] opacity-60'}`}>
                  {mine ? <span className="wax-seal animate-pop" style={{ ['--seal' as string]: '36px', fontSize: 15 }}>{me[0]?.toUpperCase()}</span>
                    : <DelayedLoader busy={pendingId === o.id} size="button" delay={150} className="text-[22px] phone-l:text-[17px]" fallback={<span className="text-[9px] font-bold uppercase">{t('ceremony.vote.seal')}</span>} />}
                </span>
              </div>
            </button>
          )
        })}
      </div>
      {open && votes[me] && <ReasonRow mine={reasons[me]} voice={voices.find((v) => v.optionId === votes[me])?.name} />}
      {result && <p role="status" className="paper mt-4 rotate-[-0.4deg] p-4 font-display text-[16px] leading-relaxed phone-l:mt-2 phone-l:p-2.5 phone-l:text-sm">📜 {result.outcome}{tomorrow && <span className="mt-1 block text-sm font-bold not-italic text-[color:var(--ribbon,#b94238)]">🧭 Tomorrow: {tomorrow.effect}</span>}</p>}
      {open && <p className="mt-3 text-center text-xs text-frame-text/80 phone-l:mt-1.5 phone-l:text-[10px]">{t('ceremony.vote.changeMind')} <More inline>{t('ceremony.vote.hostCloses')}</More></p>}
    </Modal>
  )
}

/** "Why?": one line pinned to my lantern for the circle to see (quick chips or a few words of my own). */
function ReasonRow({ mine, voice }: { mine?: string; voice?: string }) {
  const tr = useT()
  const [text, setText] = useState(mine ?? '')
  const chips = [voice ? `I trust ${voice.split(' ')[0]}` : null, 'Gut feeling 🔥', 'For the story 😂'].filter(Boolean) as string[]
  const pin = (t: string) => { const v = t.trim().slice(0, 60); if (v === (mine ?? '')) return; sfx.paper('flip', { volume: 0.4 }); send({ t: 'vote:reason', text: v }) }
  return (
    <form className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5 phone-l:mt-1.5" onSubmit={(e) => { e.preventDefault(); pin(text) }}>
      <span className="text-xs font-bold opacity-80">Why?</span>
      {chips.map((c) => (
        <button key={c} type="button" data-on={mine === c} onClick={() => { setText(c); pin(c) }}
          className="rounded-full border border-[color:var(--paper-edge)] px-2 py-0.5 text-xs data-[on=true]:bg-[#fff7e0] data-[on=true]:text-[#2a1606]">{c}</button>
      ))}
      <input value={text} maxLength={60} onChange={(e) => setText(e.target.value)} onBlur={() => pin(text)} placeholder={tr('a11y.reasonPlaceholder')} aria-label={tr('a11y.reasonInput')}
        className="w-36 rounded-full border border-[color:var(--paper-edge)] bg-transparent px-2 py-0.5 text-xs phone-l:w-28" />
    </form>
  )
}
