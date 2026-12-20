'use client'
/**
 * Names that introduce themselves.
 *  - <StoryText text=…/> : renders story text; every known name becomes a dotted-underlined button
 *    that opens a little parchment card (portrait + who they are). Hover on desktop, tap on touch.
 *  - <NameLink entry=…/> : the button + card on its own (any children).
 *  - <NameCard entry=…/> : the card body (portrait, name, title, bio, wants, where to find them / role).
 *  - <NameCards/>        : a compact portrait roster ("who's around") that opens the same cards.
 * Cards render in a portal (never clipped by overflow), close on outside tap / Esc / scroll,
 * and stop click propagation so a surrounding "click to continue" cutscene does not advance.
 */
import { useEffect, useId, useMemo, useState, useSyncExternalStore, type ReactNode, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { sfx } from '@/lib/audio/sfx'
import { useGame } from '@/lib/store'
import { PHONE_LANDSCAPE } from '@/components/game/mobile/media'
import { ABILITY_INFO, splitNames, useCast, type CastEntry } from './cast'
import { Portrait } from './Portrait'
import { StoryStyles } from './StoryStyles'
import { useT } from '@/lib/i18n/client'

// ───────────── single open card (module store) ─────────────
type OpenCard = { uid: string; pinned: boolean; rect: DOMRect }
let current: OpenCard | null = null
const listeners = new Set<() => void>()
let closeTimer: ReturnType<typeof setTimeout> | null = null
let openTimer: ReturnType<typeof setTimeout> | null = null
const emit = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
function clearTimers() {
  if (closeTimer) clearTimeout(closeTimer)
  if (openTimer) clearTimeout(openTimer)
  closeTimer = openTimer = null
}
function openCard(c: OpenCard) {
  clearTimers()
  current = c
  emit()
}
export function closeNameCard() {
  clearTimers()
  if (!current) return
  current = null
  emit()
}
function scheduleClose() {
  if (current?.pinned) return
  if (closeTimer) clearTimeout(closeTimer)
  closeTimer = setTimeout(closeNameCard, 200)
}

const CARD_W = 300
/** phones held sideways: a wider, shorter card (fewer lines) that always stays inside the 360–412px tall screen */
const CARD_W_PHONE = 380
const EDGE = 8

type Placement = { style: CSSProperties; origin: string }
function placeDesktop(rect: DOMRect, vw: number, vh: number): Placement {
  const w = Math.min(CARD_W, vw - 16)
  const left = Math.max(8, Math.min(vw - w - 8, rect.left + rect.width / 2 - w / 2))
  const below = vh - rect.bottom > 230 || rect.top < 230
  const style: CSSProperties = below
    ? { left, top: rect.bottom + 8, width: w }
    : { left, bottom: vh - rect.top + 8, width: w }
  return { style, origin: `${Math.round(rect.left + rect.width / 2 - left)}px ${below ? '0%' : '100%'}` }
}
function placePhone(rect: DOMRect, vw: number, vh: number): Placement {
  const room = { below: vh - rect.bottom - 8 - EDGE, above: rect.top - 8 - EDGE }
  const side = { right: vw - rect.right - 10 - EDGE, left: rect.left - 10 - EDGE }
  // short screen: if neither above nor below has a comfortable 170px, open beside the name instead
  if (Math.max(room.below, room.above) < 170 && Math.max(side.left, side.right) >= 250) {
    const onRight = side.right >= side.left
    const w = Math.min(CARD_W_PHONE - 40, onRight ? side.right : side.left)
    const top = Math.max(EDGE, Math.min(rect.top - 48, vh - EDGE - 200))
    const left = onRight ? rect.right + 10 : rect.left - 10 - w
    return { style: { left, top, width: w, maxHeight: vh - top - EDGE }, origin: `${onRight ? '0%' : '100%'} ${Math.round(rect.top + rect.height / 2 - top)}px` }
  }
  const w = Math.min(CARD_W_PHONE, vw - 2 * EDGE)
  const left = Math.max(EDGE, Math.min(vw - w - EDGE, rect.left + rect.width / 2 - w / 2))
  const below = room.below >= room.above
  const style: CSSProperties = below
    ? { left, top: rect.bottom + 8, width: w, maxHeight: room.below }
    : { left, bottom: vh - rect.top + 8, width: w, maxHeight: room.above }
  return { style, origin: `${Math.round(rect.left + rect.width / 2 - left)}px ${below ? '0%' : '100%'}` }
}

// ───────────── the card body ─────────────
export function NameCard({ entry, className = '' }: { entry: CastEntry; className?: string }) {
  const meterName = useGame((s) => s.room?.way.meter?.name)
  const t = useT()
  return (
    <div className={`paper flex gap-3 p-3.5 text-left phone-l:gap-2.5 phone-l:p-3 ${className}`}>
      <Portrait look={entry.look} size={64} label={t('story.portraitOf', { name: entry.name })} className="phone-l:size-12! phone-l:[&>svg]:size-full" />
      <div className="min-w-0 flex-1 font-sans text-[13px] leading-snug phone-l:text-[12.5px]">
        <div className="font-display text-[19px] leading-tight">{entry.name}</div>
        {entry.kind === 'npc' && (
          <>
            {entry.title && <div className="text-[12px] italic opacity-75">{entry.title}</div>}
            {(entry.bio ?? entry.personality) && <p className="mt-1.5">{entry.bio ?? entry.personality}</p>}
            {entry.wants && (
              <p className="mt-1.5"><span className="font-extrabold">{t('story.wishes')}</span> {entry.wants}</p>
            )}
            <p className="mt-1.5 text-[12px] opacity-80">📍 {t('story.findThemAt')} <span className="font-bold">{entry.place}</span></p>
          </>
        )}
        {entry.kind === 'cast' && (
          <>
            <div className="text-[12px] italic opacity-75">{t('story.mentionedInTale')}</div>
            {entry.who && <p className="mt-1.5">{entry.who}</p>}
          </>
        )}
        {entry.kind === 'player' && (
          <>
            <div className="text-[12px] italic opacity-75">
              {entry.isYou ? t('story.thatsYou') : t('story.oneOfFriends')}{entry.isHost ? t('story.hostSuffix') : ''}{entry.online ? '' : t('story.awaySuffix')}
            </div>
            {entry.role ? (
              <>
                <p className="mt-1.5"><span className="mr-1 text-base">{entry.role.emoji}</span><span className="font-extrabold">{entry.role.name}</span></p>
                <p className="mt-1 text-[12px] opacity-85">{ABILITY_INFO[entry.role.abilityKind]?.plain(meterName ?? t('story.groupMeter'))}</p>
              </>
            ) : (
              <p className="mt-1.5 opacity-80">{t('story.roleSealedEnvelope')}</p>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function CardPopover({ entry, rect, uid }: { entry: CastEntry; rect: DOMRect; uid: string }) {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const phone = window.matchMedia(PHONE_LANDSCAPE).matches
  const { style, origin } = phone ? placePhone(rect, vw, vh) : placeDesktop(rect, vw, vh)
  const stop = (e: { stopPropagation(): void }) => e.stopPropagation()
  const t = useT()
  return createPortal(
    <div
      role="dialog"
      aria-label={t('story.aboutName', { name: entry.name })}
      data-fbs-card={uid}
      className={`fbs-card-in pointer-events-auto fixed z-[95] ${phone ? 'scroll-thin overflow-y-auto overscroll-contain' : ''}`}
      style={{ ...style, ['--origin' as string]: origin }}
      onPointerEnter={() => { if (closeTimer) clearTimeout(closeTimer) }}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') scheduleClose() }}
      onClick={stop}
      onPointerDown={stop}
      onKeyDown={stop}
    >
      <StoryStyles />
      <NameCard entry={entry} />
    </div>,
    document.body,
  )
}

// ───────────── the inline button ─────────────
export function NameLink({ entry, children, className = 'fbs-name', title }: { entry: CastEntry; children?: ReactNode; className?: string; title?: string }) {
  const uid = useId()
  const open = useSyncExternalStore(subscribe, () => current?.uid === uid, () => false)
  const rect = useSyncExternalStore(subscribe, () => (current?.uid === uid ? current.rect : null), () => null)

  useEffect(() => {
    if (!open) return
    const inside = (t: EventTarget | null) =>
      t instanceof Element && (!!t.closest(`[data-fbs-card="${CSS.escape(uid)}"]`) || !!t.closest(`[data-fbs-anchor="${CSS.escape(uid)}"]`))
    const onDown = (e: PointerEvent) => { if (!inside(e.target)) closeNameCard() }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation()
        e.preventDefault()
        closeNameCard()
      }
    }
    const onScroll = (e: Event) => { if (!inside(e.target)) closeNameCard() }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', closeNameCard)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', closeNameCard)
    }
  }, [open, uid])

  useEffect(() => () => { if (current?.uid === uid) closeNameCard() }, [uid])

  const anchorRect = (el: HTMLElement) => {
    const rs = el.getClientRects()
    return rs.length ? rs[0]! : el.getBoundingClientRect() // first line box for wrapped names
  }

  return (
    <>
      <button
        type="button"
        data-fbs-anchor={uid}
        className={className}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={title}
        onPointerEnter={(e) => {
          if (e.pointerType !== 'mouse') return
          if (current?.uid === uid) { if (closeTimer) clearTimeout(closeTimer); return }
          if (current?.pinned) return
          const el = e.currentTarget
          if (openTimer) clearTimeout(openTimer)
          openTimer = setTimeout(() => {
            openCard({ uid, pinned: false, rect: anchorRect(el) })
            sfx.play('pop', { volume: 0.25, pitch: 1.3 })
          }, 140)
        }}
        onPointerLeave={(e) => {
          if (e.pointerType !== 'mouse') return
          if (openTimer) { clearTimeout(openTimer); openTimer = null }
          if (current?.uid === uid) scheduleClose()
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          e.preventDefault()
          if (current?.uid === uid && current.pinned) {
            closeNameCard()
            sfx.play('close', { volume: 0.4 })
          } else {
            openCard({ uid, pinned: true, rect: anchorRect(e.currentTarget) })
            sfx.play('pop', { volume: 0.5 })
          }
        }}
      >
        {children ?? entry.name}
      </button>
      {open && rect && <CardPopover entry={entry} rect={rect} uid={uid} />}
    </>
  )
}

// ───────────── story text ─────────────
export type StoryTextProps = {
  text: string | null | undefined
  className?: string
  as?: 'span' | 'p' | 'div'
  /** link only the first mention of each character (default true — keeps long text calm) */
  firstOnly?: boolean
  /** also link player usernames (default true) */
  players?: boolean
  /** names or entry keys ('npc:<id>', 'player:<username>') not to link — e.g. the NPC you're talking to */
  exclude?: readonly string[]
}

export function StoryText({ text, className, as = 'span', firstOnly = true, players = true, exclude }: StoryTextProps) {
  const cast = useCast()
  const exKey = exclude?.join('\u0001') ?? ''
  const parts = useMemo(() => {
    if (!text) return []
    const ex = exKey ? exKey.split('\u0001').map((x) => (cast.byKey.has(x) ? x : cast.aliases.get(x) ?? x)) : undefined
    return splitNames(text, cast, { firstOnly, players, exclude: ex })
  }, [text, cast, firstOnly, players, exKey])
  const Tag = as
  if (!text) return null
  return (
    <Tag className={className}>
      <StoryStyles />
      {parts.map((p, i) => (typeof p === 'string' ? p : <NameLink key={i} entry={p.entry}>{p.text}</NameLink>))}
    </Tag>
  )
}

// ───────────── roster strip ─────────────
export type NameCardsProps = {
  /** which groups to show (default: npcs + minor cast) */
  include?: readonly ('npc' | 'cast' | 'player')[]
  size?: number
  className?: string
  /** show the name under each portrait (default true) */
  labels?: boolean
}

export function NameCards({ include = ['npc', 'cast'], size = 52, className = '', labels = true }: NameCardsProps) {
  const cast = useCast()
  const inc = include.join(',')
  const entries = useMemo<CastEntry[]>(() => {
    const set = new Set(inc.split(','))
    return [...(set.has('npc') ? cast.npcs : []), ...(set.has('cast') ? cast.minor : []), ...(set.has('player') ? cast.players : [])]
  }, [cast, inc])
  const [hello, setHello] = useState(false)
  useEffect(() => { const t = setTimeout(() => setHello(true), 30); return () => clearTimeout(t) }, [])
  if (!entries.length) return null
  return (
    <div className={`flex flex-wrap items-start gap-2.5 ${className}`}>
      <StoryStyles />
      {entries.map((e, i) => (
        <NameLink key={e.key} entry={e} title={e.name} className="group flex flex-col items-center gap-1 rounded-2xl p-1 outline-offset-2 hover:-translate-y-0.5">
          <span className={hello ? 'fbs-rise' : 'opacity-0'} style={{ animationDelay: `${i * 60}ms` }}>
            <Portrait look={e.look} size={size} />
          </span>
          {labels && (
            <span className="max-w-[5.5rem] truncate font-sans text-[11px] font-bold opacity-85 group-hover:opacity-100" style={{ maxWidth: size + 28 }}>
              {e.name}
            </span>
          )}
        </NameLink>
      ))}
    </div>
  )
}
