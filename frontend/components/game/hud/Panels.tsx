'use client'
import { useEffect, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
import { send } from '@/lib/net'
import { sfx } from '@/lib/audio/sfx'
import { Modal } from '@/components/ui/Panel'
import { Button, WaxSealButton } from '@/components/ui/Button'
import { Field, Select } from '@/components/ui/Field'
import { IconBook, IconPin } from '@/components/ui/icons'
import { burst } from '@/components/ui/burst'
import { More } from '@/components/ui/More'
import { ActivityOverlay } from './ActivityOverlay'
import { BonfireVotePanel } from '../ceremony/BonfireVote'
import { StoryText, WhosWho, RoleCard, replayStoryOpening, ABILITY_INFO } from './story'
import { NpcChat } from './NpcChat'
import { KeepsakePanel } from '../keepsakes/KeepsakePanel'
import { HowToBoard } from '../howto/HowToBoard'
import { useT } from '@/lib/i18n/client'

export function Panels() {
  const panel = useGame((s) => s.panel)
  const close = () => { sfx.play('close'); useGame.getState().setPanel(null) }
  if (!panel) return null
  switch (panel.kind) {
    case 'activity': return <ActivityOverlay id={panel.id} onClose={close} />
    case 'npc': return <NpcChat id={panel.id} onClose={close} />
    case 'vote': return <VotePanel onClose={close} />
    case 'clues': return <ClueBoard onClose={close} />
    case 'book': return <StoryBook onClose={close} />
    case 'roles': return <RolesPanel onClose={close} />
    case 'help': return <HelpPanel onClose={close} />
    case 'keepsakes': return <KeepsakePanel onClose={close} />
  }
}

function VotePanel({ onClose }: { onClose: () => void }) {
  const t = useT()
  const room = useGame((s) => s.room)!
  if (room.phase === 'finale') {
    const guesses = room.tricksterGuesses
    return (
      <Modal onClose={onClose} icon="🎭" title={t('panels.trickster.title')} subtitle={t('panels.trickster.subtitle')}>
        <p className="mb-4 text-sm text-frame-text/85">{t('panels.trickster.prankingBefore')} <b className="text-candle">{room.way.trickster.name}</b>{t('panels.trickster.prankingAfter')} <b>+10</b>.</p>
        {room.tricksterTallyHidden && <p role="status" className="-mt-2 mb-3 text-xs italic text-frame-text/80">{t('panels.trickster.pointed', { n: room.tricksterGuessCount ?? 0, total: room.members.length })}</p>}
        <div className="grid gap-3 sm:grid-cols-2 phone-l:grid-cols-3 phone-l:gap-2" role="group" aria-label={t('panels.trickster.title')}>
          {room.members.map((m, i) => {
            const n = Object.values(guesses).filter((g) => g === m.username).length
            const mine = guesses[room.you.username] === m.username
            return (
              <button key={m.userId}
                onClick={(e) => { sfx.play('vote'); burst(e.currentTarget, { glyphs: ['🎭', '✦', '?'], count: 7 }); send({ t: 'trickster-guess', username: m.username }) }}
                data-mine={mine}
                aria-pressed={mine}
                className="ballot flex items-center gap-3 px-3 py-2.5"
                style={{ rotate: `${(i % 2 ? 0.5 : -0.5)}deg` }}>
                <span className="portrait size-10 text-base" aria-hidden style={{ background: m.avatar.body }}>{m.username[0]?.toUpperCase()}</span>
                <span className="min-w-0 flex-1 truncate font-semibold">{m.username}</span>
                {!room.tricksterTallyHidden && <span className="text-sm" role="img" aria-label={t(n === 1 ? 'panels.trickster.guesses.one' : 'panels.trickster.guesses.other', { n })}>{'🎭'.repeat(n)}</span>}
                {mine && <span className="wax-seal" style={{ ['--seal' as string]: '30px', fontSize: 12 }} aria-hidden>?</span>}
              </button>
            )
          })}
        </div>
      </Modal>
    )
  }
  // the evening vote: a ring of lanterns around the bonfire (components/game/ceremony)
  return <BonfireVotePanel onClose={onClose} />
}

const SLIPS = ['var(--slip-1)', 'var(--slip-2)', 'var(--slip-3)']
function ClueBoard({ onClose }: { onClose: () => void }) {
  const t = useT()
  const room = useGame((s) => s.room)!
  const [note, setNote] = useState('')
  const role = room.way.roles.find((r) => r.id === room.you.roleId)
  const me = room.members.find((m) => m.username === room.you.username)
  const canSnap = role?.abilityKind === 'snapshot' && (me?.abilityUsedDay ?? 0) < room.day && room.status === 'playing'
  const rot = (i: number) => ((i * 37) % 7) - 3
  // a new slip pinned while the board is open (yours or a friend's) rustles onto the cork
  const clueCount = room.clues.length
  const prevClues = useRef(clueCount)
  useEffect(() => { if (clueCount > prevClues.current) sfx.paper('flip'); prevClues.current = clueCount }, [clueCount])
  return (
    <Modal wide onClose={onClose} icon={<IconPin size={24} />} title={t('panels.clues.title')} subtitle={`${room.way.tokenName}: ${room.tokens}/${room.way.cluesNeeded}`}>
      <div className="corkboard p-6 phone-l:p-3">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 phone-l:grid-cols-3 phone-l:gap-3" role="list" aria-label={t('panels.clues.listAria')}>
          {room.clues.map((c, i) => (
            <div key={i} role="listitem" style={{ rotate: `${rot(i)}deg`, ['--slip' as string]: c.fake ? 'var(--slip-fake)' : c.by ? 'var(--slip-friend)' : SLIPS[i % SLIPS.length] }} className="pin-note animate-pop p-3 pt-4 text-sm leading-relaxed">
              <span className="pin" style={{ ['--pin' as string]: c.fake ? 'var(--plum-ink)' : c.by ? 'var(--pin-friend)' : 'var(--berry)' }} aria-hidden />
              <div className="mb-1 text-[10px] font-bold tracking-widest text-[color:var(--slip-date)] uppercase">{t('panels.clues.day', { day: c.day })}{c.by ? ` · ${c.by}` : ''}</div>
              {c.fake && <div className="mb-1 inline-block -rotate-3 rounded border-2 border-[color:var(--plum-ink)] px-1.5 text-[10px] font-extrabold tracking-wider text-[color:var(--plum-ink)] uppercase">{t('panels.clues.fake')}</div>}
              <div className="font-display text-[15px]">{c.text}</div>
            </div>
          ))}
          {!room.clues.length && <p role="listitem" className="paper col-span-full mx-auto max-w-sm rotate-[-1deg] p-4 text-center font-display text-[15px] italic">{t('panels.clues.empty')}</p>}
        </div>
      </div>
      <div className="mt-5">
        <h3 className="mb-2 font-display text-lg">{t('panels.clues.castHeading')}</h3>
        <div className="flex flex-wrap gap-2" role="list" aria-label={t('panels.clues.castAria')}>
          {room.way.npcs.map((n) => (
            <span key={n.id} role="listitem" title={n.personality} className={`tag py-1 pr-3 pl-5 text-xs font-semibold ${n.isSuspect ? 'shadow-[inset_0_0_0_1.5px_var(--berry)]' : ''}`}>
              {n.isSuspect ? <><span aria-hidden>🔎 </span><span className="sr-only">{t('panels.clues.suspectSr')} </span></> : ''}{n.name} <span className="font-normal opacity-75">· {n.title}</span>
            </span>
          ))}
        </div>
      </div>
      {canSnap && (
        <form onSubmit={(e) => { e.preventDefault(); sfx.paper('flip'); prevClues.current += 1; send({ t: 'ability', note }); setNote('') }} className="mt-5 flex items-center gap-2">
          <Field value={note} onChange={(e) => setNote(e.target.value)} maxLength={160} placeholder={t('panels.clues.notePlaceholder')} aria-label={t('panels.clues.noteAria')} className="flex-1" lead={<span>📸</span>} />
          <WaxSealButton type="submit" label={t('panels.clues.pinNote')} size={44}><IconPin size={18} /></WaxSealButton>
        </form>
      )}
    </Modal>
  )
}

function StoryBook({ onClose }: { onClose: () => void }) {
  const t = useT()
  const room = useGame((s) => s.room)!
  return (
    <Modal wide onClose={onClose} icon={<IconBook size={24} />} title={room.way.title} subtitle={t('panels.book.subtitle')}>
      <div className="paper paper-bordered px-6 py-7 font-display text-[17px] sm:px-10">
        <p className="text-center text-lg italic opacity-85"><StoryText text={room.way.hook} /></p>
        <div className="mt-3 text-center">
          <button type="button" className="chip px-3 py-1 font-sans text-xs font-bold" onClick={() => { onClose(); replayStoryOpening() }}>{t('panels.book.replay')}</button>
        </div>
        {room.chronicle.map((c) => (
          <section key={c.day} className="mt-7">
            <div className="flourish mb-2 text-sm" aria-hidden>❦</div>
            <h3 className="text-center text-2xl">{c.day === 6 ? t('panels.book.epilogue') : t('panels.book.chapter', { day: c.day, title: room.way.days[c.day - 1]?.title ?? '' })}</h3>
            <StoryText as="p" className="illuminated mt-3 block leading-relaxed whitespace-pre-line" text={c.text} />
          </section>
        ))}
        {!room.chronicle.length && <p className="mt-7 text-center italic opacity-80">{t('panels.book.empty')}</p>}
      </div>
      <div className="paper paper-bordered mt-5 px-5 py-6 sm:px-8">
        <h3 className="mb-3 text-center font-display text-2xl">{t('panels.book.whosWho')}</h3>
        <WhosWho />
      </div>
      <a href={`/room/${room.code}/chronicle`} target="_blank" className="chip mt-4 inline-flex items-center gap-2 px-3 py-1.5 text-sm font-bold">
        <IconBook size={15} /> {t('panels.book.full')} <span aria-hidden>↗</span><span className="sr-only"> {t('panels.book.newTab')}</span>
      </a>
    </Modal>
  )
}

function RolesPanel({ onClose }: { onClose: () => void }) {
  const t = useT()
  const room = useGame((s) => s.room)!
  const myRole = room.way.roles.find((r) => r.id === room.you.roleId)
  const me = room.members.find((m) => m.username === room.you.username)
  const ready = (me?.abilityUsedDay ?? 0) < room.day && room.status === 'playing'
  const day = room.way.days[room.day - 1]!
  const [target, setTarget] = useState(day.activities[0]?.id ?? '')
  return (
    <Modal onClose={onClose} icon="🎭" title={t('panels.roles.title')}>
      {myRole && (
        <div className="paper paper-bordered mb-5 p-5 pt-6 phone-l:mb-3 phone-l:p-3 phone-l:pt-5">
          <span className="banner absolute -top-3 left-4 text-[10px] font-extrabold tracking-widest uppercase">{t('panels.roles.yourRole')}</span>
          <RoleCard role={myRole} compact />
          {myRole.abilityKind === 'restore' && <Button className="mt-4" sparkle={{ glyphs: ['☕', '✦', '❤'], count: 9 }} disabled={!ready} onClick={() => { send({ t: 'ability' }); onClose() }} icon={<span>☕</span>}>{t('panels.roles.serveCocoa')}</Button>}
          {myRole.abilityKind === 'reveal' && (
            <div className="mt-4 flex gap-2">
              <Select value={target} onChange={(e) => setTarget(e.target.value)} aria-label={t('panels.roles.revealAria')} className="flex-1">
                {day.activities.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
              </Select>
              <Button size="sm" sparkle disabled={!ready} onClick={() => { send({ t: 'ability', activityId: target }); onClose() }} icon={<span>🔍</span>}>{t('panels.roles.reveal')}</Button>
            </div>
          )}
          {myRole.abilityKind === 'snapshot' && <p className="mt-3 text-xs opacity-80">{t('panels.roles.snapshotHintBefore')} <IconPin size={12} className="inline" /> {t('panels.roles.snapshotHintAfter')}</p>}
          {['double', 'scout', 'chatter'].includes(myRole.abilityKind) && <p className="mt-3 text-xs font-bold text-[color:var(--ink-good)]">✦ {ABILITY_INFO[myRole.abilityKind].cadence}.</p>}
          {!ready && ['restore', 'reveal', 'snapshot'].includes(myRole.abilityKind) && <p className="mt-3 text-xs italic opacity-75">{t('panels.roles.used')}</p>}
        </div>
      )}
      {room.you.isTrickster && (
        <div className="mb-5 rounded-[18px_14px_20px_16px] p-4 shadow-[inset_0_0_0_1.5px_rgba(220,140,230,.45),inset_0_0_30px_rgba(162,56,127,.35)]">
          <div className="font-display text-xl">{t('panels.roles.youAre', { name: room.way.trickster.name })}</div>
          <p className="text-sm text-frame-text/75">{t('panels.roles.prankIntro')} <More inline>{t('panels.roles.prankMore')}</More></p>
          <div className="mt-3 grid gap-2">
            {room.way.trickster.pranks.map((p) => (
              <Button key={p} variant="secondary" sparkle={{ glyphs: ['🎭', '✦', '❄'], count: 8 }} disabled={!room.you.pranksLeftToday} onClick={() => { send({ t: 'prank', prank: p }); onClose() }} className="justify-start! whitespace-normal! text-left">{p}</Button>
            ))}
          </div>
        </div>
      )}
      <div className="grid gap-2.5 sm:grid-cols-2 phone-l:grid-cols-3 phone-l:gap-2" role="list" aria-label={t('panels.roles.allAria')}>
        {room.way.roles.map((r) => {
          const holders = room.members.filter((m) => m.roleId === r.id).map((m) => m.username)
          return (
            <div key={r.id} role="listitem" className="well p-3">
              <div className="font-semibold"><span aria-hidden>{r.emoji}</span> {r.name}</div>
              <p className="text-xs text-frame-text/75">{r.ability}</p>
              <p className="mt-1 text-[11px] text-candle/90">{holders.length ? `✦ ${holders.join(', ')}` : t('panels.roles.unassigned')}</p>
            </div>
          )
        })}
      </div>
    </Modal>
  )
}

function HelpPanel({ onClose }: { onClose: () => void }) {
  const t = useT()
  // the illustrated notice board (components/game/howto); openHowTo(section) spotlights one slip
  return (
    <HowToBoard onClose={onClose} extra={
      <button type="button" className="chip mb-3 px-3 py-1.5 text-sm font-bold phone-l:mb-2 phone-l:py-1 phone-l:text-xs" onClick={() => { onClose(); replayStoryOpening() }}>{t('panels.help.replay')}</button>
    } />
  )
}
