'use client'
/**
 * <WhosWho/> — the storybook's "Who's who" page: the townsfolk (portrait, name, title, bio,
 * wishes, where to find them), minor characters mentioned in the tale, and the friends with
 * their roles. Renders its own paper surfaces; drop it inside any panel/modal.
 */
import { useState } from 'react'
import { sfx } from '@/lib/audio/sfx'
import { useGame } from '@/lib/store'
import { ABILITY_INFO, firstSentence, txt, useCast, type NpcEntry, type PlayerEntry } from './cast'
import { More } from '@/components/ui/More'
import { Portrait } from './Portrait'
import { StoryText } from './NameCards'
import { StoryStyles } from './StoryStyles'
import { useT } from '@/lib/i18n/client'

/** a bio's tail after its first sentence (tucked behind "more ›") */
function bioRest(bio: string | undefined): string | undefined {
  const first = firstSentence(bio)
  return first && bio ? txt(bio.slice(bio.indexOf(first) + first.length)) : undefined
}

export function WhosWho({ className = '' }: { className?: string }) {
  const cast = useCast()
  const t = useT()
  if (!cast.npcs.length && !cast.players.length) return null
  return (
    <div className={`font-sans ${className}`}>
      <StoryStyles />
      <SectionTitle icon="🏘️">{t('story.townsfolk')}</SectionTitle>
      <div className="grid gap-4 sm:grid-cols-2 phone-l:gap-2.5">
        {cast.npcs.map((n, i) => <NpcCard key={n.key} n={n} i={i} />)}
      </div>

      {cast.minor.length > 0 && (
        <>
          <SectionTitle icon="🕯️">{t('story.alsoInTale')}</SectionTitle>
          <ul className="paper grid gap-x-6 gap-y-3 p-4 sm:grid-cols-2 phone-l:gap-x-4 phone-l:gap-y-2 phone-l:p-3">
            {cast.minor.map((m) => (
              <li key={m.key} className="flex items-start gap-3">
                <Portrait look={m.look} size={40} />
                <div className="min-w-0 text-sm leading-snug phone-l:text-[12.5px]">
                  <div className="font-display text-base phone-l:text-[15px]">{m.name}</div>
                  {m.who && <StoryText text={m.who} exclude={[m.key]} className="opacity-85" />}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {cast.players.length > 0 && (
        <>
          <SectionTitle icon="🧣">{t('story.theFriends')}</SectionTitle>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 phone-l:grid-cols-3 phone-l:gap-2">
            {cast.players.map((p, i) => <PlayerCard key={p.key} p={p} i={i} />)}
          </div>
        </>
      )}
    </div>
  )
}

function SectionTitle({ icon, children }: { icon: string; children: string }) {
  return (
    <h3 className="mt-6 mb-3 flex items-center gap-3 font-display text-2xl first:mt-0 phone-l:mt-4 phone-l:mb-2 phone-l:gap-2 phone-l:text-xl">
      <span aria-hidden>{icon}</span>
      <span className="gilded">{children}</span>
      <span aria-hidden className="h-px flex-1 bg-[linear-gradient(90deg,var(--rim),transparent)] opacity-60" />
    </h3>
  )
}

function NpcCard({ n, i }: { n: NpcEntry; i: number }) {
  const [hop, setHop] = useState(0)
  const t = useT()
  const bio = n.bio ?? n.personality
  return (
    <article
      className="paper fbs-rise group relative flex gap-4 p-4 phone-l:gap-3 phone-l:p-3 transition-transform duration-200 hover:-translate-y-1 hover:rotate-[-0.4deg]"
      style={{ animationDelay: `${i * 70}ms` }}
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') sfx.play('hover', { volume: 0.3 }) }}
    >
      <button
        type="button"
        aria-label={t('story.waveTo', { name: n.name })}
        className="self-start rounded-full"
        onClick={() => { setHop((h) => h + 1); sfx.play('pop', { pitch: 0.9 + ((i * 7) % 5) / 10 }) }}
      >
        <span key={hop} className={hop ? 'animate-pop inline-block' : 'inline-block'}>
          <Portrait look={n.look} size={84} label={t('story.portraitOf', { name: n.name })} className="phone-l:size-[60px]! phone-l:[&>svg]:size-full" />
        </span>
      </button>
      <div className="min-w-0 flex-1">
        <h4 className="font-display text-2xl leading-none phone-l:text-xl">{n.name}</h4>
        {n.title && <div className="mt-0.5 text-[13px] italic opacity-70 phone-l:text-[12px]">{n.title}</div>}
        {bio && <StoryText as="p" text={firstSentence(bio) ?? bio} exclude={[n.key]} className="mt-2 text-sm leading-snug phone-l:mt-1 phone-l:text-[12.5px]" />}
        {(bioRest(bio) || n.wants) && (
          <More className="text-sm leading-snug phone-l:text-[12.5px]">
            {bioRest(bio) && <StoryText as="p" text={bioRest(bio)!} exclude={[n.key]} />}
            {n.wants && (
              <p className="mt-1">
                <span className="mr-1" aria-hidden>💭</span>
                <span className="font-extrabold">{t('story.wishes')} </span>
                <StoryText text={n.wants} exclude={[n.key]} />
              </p>
            )}
          </More>
        )}
        <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-bold ring-1 ring-current/25 phone-l:mt-1.5 phone-l:text-[11px]">
          <span aria-hidden>📍</span> {n.place}
        </div>
      </div>
    </article>
  )
}

function PlayerCard({ p, i }: { p: PlayerEntry; i: number }) {
  const storyRole = txt(p.role?.storyRole)
  const meter = useGame((s) => s.room?.way.meter?.name)
  const t = useT()
  return (
    <article
      className={`paper fbs-rise relative flex gap-3 p-3 phone-l:gap-2 phone-l:p-2.5 ${p.isYou ? 'ring-2 ring-[var(--rim)]' : ''} ${p.online ? '' : 'opacity-70 saturate-50'}`}
      style={{ animationDelay: `${(i + 2) * 70}ms` }}
    >
      <div className="relative self-start">
        <Portrait look={p.look} size={56} label={t('story.avatarOf', { name: p.name })} className="phone-l:size-11! phone-l:[&>svg]:size-full" />
        <span
          title={p.online ? t('story.hereNow') : t('story.away')}
          className={`absolute right-0 bottom-0 size-3.5 rounded-full ring-2 ring-[var(--paper)] ${p.online ? 'bg-candle shadow-[0_0_8px_var(--glow)]' : 'bg-stone-400'}`}
        />
      </div>
      <div className="min-w-0 flex-1 text-sm leading-snug phone-l:text-[12.5px]">
        <div className="flex items-center gap-1.5">
          <span className="truncate font-display text-lg phone-l:text-base">{p.name}</span>
          {p.isHost && <span title={t('story.host')} aria-label={t('story.host')}>👑</span>}
          {p.isYou && <span className="rounded-full bg-[var(--act)] px-1.5 text-[10px] font-extrabold text-[var(--act-text)] uppercase">{t('story.you')}</span>}
        </div>
        {p.role ? (
          <>
            <div className="font-bold">{p.role.emoji} {p.role.name}</div>
            {storyRole && p.isYou && <p className="mt-1 text-[12px] italic opacity-80">{storyRole}</p>}
            <p className="mt-1 text-[12px] opacity-75">{ABILITY_INFO[p.role.abilityKind]?.icon} {ABILITY_INFO[p.role.abilityKind]?.plain(meter ?? t('story.groupMeter'))}</p>
          </>
        ) : (
          <div className="text-[12px] italic opacity-70">{t('story.roleStillSealed')}</div>
        )}
      </div>
    </article>
  )
}
