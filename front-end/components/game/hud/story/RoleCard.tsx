'use client'
/**
 * <RoleCard/> — "who you are in this story": emoji medallion, role name, storyRole,
 * the ability in plain words (+ cadence), and the planner's flavour line.
 * Tilts toward the pointer like a real card in your hand. Defaults to *your* role.
 */
import { useRef, type PointerEvent as RPointerEvent } from 'react'
import { useGame } from '@/lib/store'
import type { Role } from '@/lib/game/schema'
import { ABILITY_INFO, abilityPlain, abilityFlavour, txt } from './cast'
import { More } from '@/components/ui/More'
import { StoryStyles } from './StoryStyles'
import { StoryText } from './NameCards'
import { useT } from '@/lib/i18n/client'

export type RoleCardProps = {
  /** role to show; default = room.way.roles.find(id === room.you.roleId) */
  role?: Role | null
  /** play the flip-in reveal + sparkle burst (used by the opening) */
  reveal?: boolean
  /** smaller, no tilt — for side panels */
  compact?: boolean
  className?: string
}

const BURST = Array.from({ length: 12 }, (_, i) => {
  const a = (i / 12) * Math.PI * 2
  const d = 110 + (i % 3) * 30
  return { bx: `${Math.round(Math.cos(a) * d)}px`, by: `${Math.round(Math.sin(a) * d)}px`, ch: i % 2 ? '✦' : '❄', delay: 700 + (i % 4) * 40 }
})

export function RoleCard({ role: roleProp, reveal = false, compact = false, className = '' }: RoleCardProps) {
  const way = useGame((s) => s.room?.way)
  const roleId = useGame((s) => s.room?.you.roleId ?? null)
  const role = roleProp === undefined ? way?.roles?.find((r) => r.id === roleId) ?? null : roleProp
  const ref = useRef<HTMLDivElement>(null)
  const t = useT()

  const tilt = (e: RPointerEvent<HTMLDivElement>) => {
    const el = ref.current
    if (!el || compact || e.pointerType !== 'mouse') return
    const r = el.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width - 0.5
    const y = (e.clientY - r.top) / r.height - 0.5
    el.style.setProperty('--ry', `${(x * 10).toFixed(2)}deg`)
    el.style.setProperty('--rx', `${(-y * 8).toFixed(2)}deg`)
  }
  const untilt = () => {
    ref.current?.style.setProperty('--ry', '0deg')
    ref.current?.style.setProperty('--rx', '0deg')
  }

  if (!role) return <SealedRole compact={compact} className={className} roles={way?.roles ?? []} />

  const info = ABILITY_INFO[role.abilityKind] ?? ABILITY_INFO.reveal
  const storyRole = txt(role.storyRole)
  // phones held sideways: the full card is pressed into ~330px of height (the compact one already fits)
  const pl = (cls: string) => (compact ? '' : cls)
  return (
    <div className={`relative ${className}`} style={{ perspective: 1000 }}>
      <StoryStyles />
      {reveal && BURST.map((b, i) => (
        <span key={i} aria-hidden className="fbs-burst text-lg" style={{ ['--bx' as string]: b.bx, ['--by' as string]: b.by, animationDelay: `${b.delay}ms` }}>{b.ch}</span>
      ))}
      <div className={reveal ? 'fbs-flip' : ''}>
        <div ref={ref} onPointerMove={tilt} onPointerLeave={untilt} className={`frame ${compact ? '' : 'fbs-tilt'} relative p-2.5 ${pl('phone-l:p-1.5')}`}>
          <div className={`paper relative overflow-hidden px-5 pt-5 pb-4 text-center ${pl('phone-l:px-4 phone-l:pt-3 phone-l:pb-3')}`}>
            {reveal && <span className="fbs-sheen" aria-hidden />}
            {/* corner flourishes */}
            <span aria-hidden className="pointer-events-none absolute top-1.5 left-2 font-display text-lg opacity-40">❦</span>
            <span aria-hidden className="pointer-events-none absolute top-1.5 right-2 -scale-x-100 font-display text-lg opacity-40">❦</span>
            <div className="font-sans text-[10px] font-extrabold tracking-[0.25em] uppercase opacity-75">{t('story.yourRole')}</div>
            <div
              className={`mx-auto mt-2 grid place-items-center rounded-full ${compact ? 'size-14 text-3xl' : 'size-20 text-5xl phone-l:mt-1.5 phone-l:size-14 phone-l:text-3xl'}`}
              style={{
                background: 'radial-gradient(circle at 35% 30%, rgba(255,255,255,0.7), transparent 50%), radial-gradient(circle, color-mix(in srgb, var(--glow) 55%, var(--paper)), var(--paper-2))',
                boxShadow: '0 0 0 3px var(--rim), 0 0 0 6px color-mix(in srgb, var(--rim) 30%, transparent), 0 8px 18px -6px rgba(0,0,0,0.5), 0 0 30px -4px var(--glow)',
              }}
            >
              <span className="drop-shadow-[0_2px_2px_rgba(0,0,0,0.3)]">{role.emoji}</span>
            </div>
            <h3 className={`mt-3 font-display leading-none ${compact ? 'text-2xl' : 'text-3xl sm:text-4xl phone-l:mt-2.5 phone-l:text-[1.6rem]'}`}>{role.name}</h3>
            {storyRole ? (
              <StoryText as="p" text={storyRole} className={`mx-auto mt-2 max-w-sm font-display italic ${compact ? 'text-[15px]' : 'text-lg phone-l:mt-1 phone-l:line-clamp-3 phone-l:text-[14.5px]'} leading-snug`} />
            ) : (
              txt(role.bestFor) && <p className="mx-auto mt-2 max-w-sm font-sans text-sm opacity-80">{t('story.atYourBest', { what: role.bestFor.replace(/^./, (c) => c.toLowerCase()) })}</p>
            )}
            <div className={`mx-auto my-3 h-px w-2/3 bg-[linear-gradient(90deg,transparent,var(--paper-edge),transparent)] ${pl('phone-l:my-2')}`} />
            <div className="flex flex-wrap items-center justify-center gap-2 font-sans">
              <span className="chip inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-extrabold tracking-wide uppercase">
                {info.icon} {info.label}
              </span>
              <span className="rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-current/30">{info.cadence}</span>
            </div>
            <p className={`mx-auto mt-2.5 max-w-sm font-sans ${compact ? 'text-[13px]' : 'text-[15px] phone-l:mt-1.5 phone-l:text-[13px]'} leading-snug font-semibold`}>
              {abilityPlain(role, way)}
            </p>
            {(abilityFlavour(role, way) || (!compact && txt(role.bestFor) && storyRole)) && (
              <More className="mx-auto max-w-sm text-[13px]">
                {abilityFlavour(role, way) && <p className="font-display text-[13px] italic opacity-70 phone-l:text-[12px]">“{abilityFlavour(role, way)}”</p>}
                {!compact && txt(role.bestFor) && storyRole && <p className="mt-1 font-sans text-[11px] opacity-75">{t('story.bestFor', { what: role.bestFor })}</p>}
              </More>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function SealedRole({ compact, className, roles }: { compact: boolean; className: string; roles: Role[] }) {
  const t = useT()
  return (
    <div className={`frame relative p-2.5 ${className}`}>
      <StoryStyles />
      <div className="paper px-5 py-6 text-center phone-l:px-4 phone-l:py-4">
        <div className="font-sans text-[10px] font-extrabold tracking-[0.25em] uppercase opacity-75">{t('story.yourRole')}</div>
        <div className="fbs-seal mx-auto mt-3 grid size-16 place-items-center rounded-full font-display text-2xl text-white/90 phone-l:mt-2 phone-l:size-12">❄</div>
        <h3 className={`mt-3 font-display ${compact ? 'text-xl' : 'text-2xl'} phone-l:mt-2`}>{t('story.stillSealed')}</h3>
        <p className="mx-auto mt-1 max-w-xs font-sans text-sm opacity-80">{t('story.dealtWhenBegins')}</p>
        {roles.length > 0 && (
          <div className="mt-3 flex justify-center">
            {roles.map((r, i) => (
              <span
                key={r.id}
                title={r.name}
                className="paper -mx-1 grid h-12 w-9 place-items-center text-xl shadow-md transition-transform hover:-translate-y-2"
                style={{ rotate: `${(i - (roles.length - 1) / 2) * 7}deg`, translate: `0 ${Math.abs(i - (roles.length - 1) / 2) * 3}px` }}
              >
                {r.emoji}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
