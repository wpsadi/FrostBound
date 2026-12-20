'use client'
/**
 * <StoryOpening/> — the full-screen, skippable "once upon a time" shown the first time a player
 * enters a room in the lobby or on day 1's intro (remembered per room + user in localStorage).
 *   1. The setting + the story so far      (ink-bloom title)
 *   2. What's at stake + the five-day path (lanterns light one by one, each with a bell note)
 *   3. Meet the cast                        (portrait cards dealt onto the table)
 *   4. Your role                            (card flips in with a sparkle burst)
 * Late joiners (and anyone first opening the room mid-tale) get the catch-up chapter instead:
 *   the setting → "The story so far" (each day already played, from the storybook / kept narration,
 *   then where the friends are right now and today's goal) → their role.
 * If the player saw the opening in the lobby (roles not dealt yet), a short role-only reveal
 * plays once their role is dealt. → / Enter / click on the backdrop = next, ← = back,
 * Esc = skip, swipe on touch. Mount it once, unconditionally, inside the room HUD.
 * `replayStoryOpening()` re-opens the whole sequence (e.g. from the storybook).
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { sfx, type SfxName } from '@/lib/audio/sfx'
import { useGame, type ClientWay } from '@/lib/store'
import { firstSentence, txt, useCast, type MinorEntry, type NpcEntry } from './cast'
import { closeNameCard, NameCards, NameLink, StoryText } from './NameCards'
import { Portrait } from './Portrait'
import { RoleCard } from './RoleCard'
import { StoryStyles } from './StoryStyles'
import { useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'

// ───────────── replay trigger (module store) ─────────────
let replayFlag = 0
const replayListeners = new Set<() => void>()
/** Re-open the full story opening for the current player (e.g. a "Replay intro" button). */
export function replayStoryOpening() {
  replayFlag++
  replayListeners.forEach((l) => l())
}
const subReplay = (l: () => void) => {
  replayListeners.add(l)
  return () => replayListeners.delete(l)
}

// ───────────── "cinema" signal ─────────────
/**
 * While the full-screen book is up, heavy work behind it (the village renderer: WebGL context,
 * texture baking) must wait so the book animates smoothly and is readable at once.
 * Published as `<html data-cinema="opening|reading">` + a `fb:cinema` window event, so the world
 * can listen without importing this module (no coupling between the HUD and the Pixi chunks).
 *   opening → the book is unfolding: keep the main thread free
 *   reading → the book is readable: background work may start in idle time
 *   (absent) → no story overlay
 */
export type CinemaState = 'opening' | 'reading' | null
export const CINEMA_EVENT = 'fb:cinema'
function setCinema(state: CinemaState) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if ((root.dataset.cinema ?? null) === state) return
  if (state) root.dataset.cinema = state
  else delete root.dataset.cinema
  window.dispatchEvent(new Event(CINEMA_EVENT))
}

// ───────────── persistence ─────────────
const keyOf = (kind: 'opening' | 'role', code: string, userId: number) => `fb.story.${kind}.${code}.${userId}`
function seen(k: string): boolean {
  try {
    return window.localStorage.getItem(k) === '1'
  } catch {
    return false
  }
}
function markSeen(k: string) {
  try {
    window.localStorage.setItem(k, '1')
  } catch {
    /* private mode — it will simply show again */
  }
}

type PageId = 'setting' | 'stakes' | 'cast' | 'sofar' | 'role'
const PAGE_SFX: Record<PageId, SfxName> = { setting: 'chime', stakes: 'bell', cast: 'whoosh', sofar: 'bell', role: 'magic' }
const PAGE_LABEL: Record<PageId, DictKey> = { setting: 'story.storySoFar', stakes: 'story.whatsAtStake', cast: 'story.meetCast', sofar: 'story.catchingUp', role: 'story.yourRole' }

export type StoryOpeningProps = {
  /** show regardless of status / localStorage (still dismissible) */
  force?: boolean
  /** called after the player finishes or skips */
  onDone?: () => void
}

type Mode = null | 'full' | 'catchup' | 'role'
type Facts = { code?: string; userId?: number; status?: string; day?: number; phase?: string; roleId: string | null; hasWay: boolean }
/** should the opening (or the role-only reveal) play for these room facts? (reads localStorage) */
function decide(f: Facts): Mode {
  if (typeof window === 'undefined' || !f.code || f.userId == null || !f.hasWay) return null
  const fresh = f.status === 'lobby' || (f.status === 'playing' && f.day === 1 && f.phase === 'intro')
  if (!seen(keyOf('opening', f.code, f.userId)) && fresh) return 'full'
  // joined mid-tale (or first time here on this device): the catch-up chapter, role included
  if (!seen(keyOf('opening', f.code, f.userId)) && f.status === 'playing') return 'catchup'
  if (f.roleId && f.status === 'playing' && !seen(keyOf('role', f.code, f.userId))) return 'role'
  return null
}

export function StoryOpening({ force = false, onDone }: StoryOpeningProps) {
  const code = useGame((s) => s.room?.code)
  const userId = useGame((s) => s.room?.you.userId)
  const status = useGame((s) => s.room?.status)
  const day = useGame((s) => s.room?.day)
  const phase = useGame((s) => s.room?.phase)
  const roleId = useGame((s) => s.room?.you.roleId ?? null)
  const way = useGame((s) => s.room?.way)
  const replay = useSyncExternalStore(subReplay, () => replayFlag, () => 0)
  const facts: Facts = { code, userId, status, day, phase, roleId, hasWay: !!way }

  // decided during the very first render (the room is already in the store when the HUD mounts),
  // so the book is on screen in the first frame instead of one effect + one re-render later
  const [mode, setMode] = useState<Mode>(() => (force ? (way ? 'full' : null) : decide(facts)))
  const [handledReplay, setHandledReplay] = useState(replay)

  // later room changes (roles dealt, day 1 starts, replay requested); never interrupts a running sequence
  useEffect(() => {
    if (mode || !way) return
    if (force || replay !== handledReplay) {
      setHandledReplay(replay)
      if (force || replay) setMode('full')
      return
    }
    const next = decide({ code, userId, status, day, phase, roleId, hasWay: true })
    if (next) setMode(next)
  }, [mode, code, userId, way, status, day, phase, roleId, force, replay, handledReplay])

  const finish = useCallback(() => {
    if (code && userId != null) {
      if (mode === 'full' || mode === 'catchup') markSeen(keyOf('opening', code, userId))
      if (roleId) markSeen(keyOf('role', code, userId))
    }
    setMode(null)
    onDone?.()
  }, [code, userId, mode, roleId, onDone])

  if (!mode || !way) return null
  return <Sequence key={mode + replay} way={way} mode={mode} hasRole={!!roleId} onFinish={finish} />
}

function Sequence({ way, mode, hasRole, onFinish }: { way: ClientWay; mode: 'full' | 'catchup' | 'role'; hasRole: boolean; onFinish: () => void }) {
  const t = useT()
  const cast = useCast()
  const pages = useMemo<PageId[]>(
    () => (mode === 'role' ? ['role'] : mode === 'catchup' ? (['setting', 'sofar', 'role'] as PageId[]) : (['setting', 'stakes', ...(cast.npcs.length ? ['cast' as const] : []), 'role'] as PageId[])),
    [mode, cast.npcs.length],
  )
  const [idx, setIdx] = useState(0)
  const [dir, setDir] = useState<'next' | 'prev'>('next')
  // the first page arrives with the book's own unfold; the slide-in is only for page turns
  const [turned, setTurned] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const nextBtn = useRef<HTMLButtonElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const swipe = useRef<{ x: number; y: number; id: number } | null>(null)
  const page = pages[Math.min(idx, pages.length - 1)]!
  const last = idx >= pages.length - 1

  const leave = useCallback(
    (skipped: boolean) => {
      if (leaving) return
      closeNameCard()
      setLeaving(true)
      sfx.play(skipped ? 'close' : 'bell', { volume: skipped ? 0.6 : 0.9 })
      setTimeout(onFinish, 420)
    },
    [leaving, onFinish],
  )
  const go = useCallback(
    (delta: 1 | -1) => {
      if (leaving) return
      if (delta === 1 && last) return leave(false)
      const n = Math.max(0, Math.min(pages.length - 1, idx + delta))
      if (n === idx) return
      closeNameCard()
      setTurned(true)
      setDir(delta === 1 ? 'next' : 'prev')
      setIdx(n)
    },
    [idx, last, leave, leaving, pages.length],
  )
  const jump = (n: number) => {
    if (n === idx || leaving) return
    closeNameCard()
    setTurned(true)
    setDir(n > idx ? 'next' : 'prev')
    setIdx(n)
  }

  // cinema signal: 'opening' from the first commit (layout effect → before any passive effect of the
  // world behind), 'reading' once the book has unfolded, cleared when the sequence closes
  useLayoutEffect(() => {
    setCinema('opening')
    const t = window.setTimeout(() => setCinema('reading'), 780) // fbs-open: .14 s delay + .6 s unfold
    return () => { clearTimeout(t); setCinema(null) }
  }, [])

  // page sound + reset scroll + focus. On the very first page both DOM calls wait one frame: scrollTo()
  // and focus() force a synchronous style + layout of the whole freshly mounted room, which would
  // land inside the commit and hold back the book's first paint (it's at the top already anyway).
  const firstPage = useRef(true)
  useEffect(() => {
    sfx.play(PAGE_SFX[page], { volume: 0.7 })
    if (firstPage.current) {
      firstPage.current = false
      let raf2 = 0
      const raf = requestAnimationFrame(() => { raf2 = requestAnimationFrame(() => nextBtn.current?.focus({ preventScroll: true })) })
      return () => { cancelAnimationFrame(raf); cancelAnimationFrame(raf2) }
    }
    scroller.current?.scrollTo({ top: 0 })
    nextBtn.current?.focus({ preventScroll: true })
  }, [page])

  // "there's more below": a soft fade + nudge while the page overflows and isn't scrolled to the end
  const [moreBelow, setMoreBelow] = useState(false)
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const check = () => setMoreBelow(el.scrollHeight - el.scrollTop - el.clientHeight > 24)
    check()
    el.addEventListener('scroll', check, { passive: true })
    const ro = new ResizeObserver(check)
    ro.observe(el)
    if (el.firstElementChild) ro.observe(el.firstElementChild)
    const t = window.setTimeout(check, 900) // after the page-turn animation settles
    return () => { el.removeEventListener('scroll', check); ro.disconnect(); clearTimeout(t) }
  }, [page])

  // free the mouse if the 3D view had it locked
  useEffect(() => {
    try {
      if (document.pointerLockElement) document.exitPointerLock()
    } catch {
      /* ignore */
    }
  }, [])

  // keyboard (capture: the world behind must not react while the book is open)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab' || e.altKey || e.ctrlKey || e.metaKey) return
      if (e.key === 'Escape' && document.querySelector('[data-fbs-card]')) return // let the name card close first
      e.stopImmediatePropagation()
      const onButton = e.target instanceof HTMLElement && !!e.target.closest('button, a, input, textarea, select')
      if (e.key === 'ArrowRight' || (e.key === 'Enter' && !onButton)) { e.preventDefault(); go(1) }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1) }
      else if (e.key === 'Escape') { e.preventDefault(); leave(true) }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [go, leave])

  const dots = pages.length > 1 && (
    <div className="flex items-center gap-3 pt-1 phone-l:gap-0 phone-l:pt-0" role="tablist" aria-label={t('story.pages')}>
      {pages.map((p, i) => (
        <button
          key={p}
          type="button"
          role="tab"
          aria-selected={i === idx}
          aria-label={t(PAGE_LABEL[p])}
          title={t(PAGE_LABEL[p])}
          onClick={() => jump(i)}
          className="fbs-dot"
          data-on={i === idx}
          data-done={i < idx}
        />
      ))}
    </div>
  )

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-cinema-stage="" /* World2D: a data-cinema with no stage on screen is stale */
      aria-label={`${way.title}: ${t(PAGE_LABEL[page])}`}
      className={`fbs-stage fixed inset-0 z-[70] flex touch-pan-y flex-col overflow-hidden font-sans text-[var(--frame-text)] transition-[opacity,filter] duration-400 select-none ${leaving ? 'pointer-events-none opacity-0 blur-[2px]' : 'opacity-100'}`}
      onPointerDown={(e) => { swipe.current = { x: e.clientX, y: e.clientY, id: e.pointerId } }}
      onPointerUp={(e) => {
        const s = swipe.current
        swipe.current = null
        if (!s || s.id !== e.pointerId || e.pointerType === 'mouse') return
        const dx = e.clientX - s.x
        const dy = e.clientY - s.y
        if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) go(dx < 0 ? 1 : -1)
      }}
    >
      <StoryStyles />
      <div aria-hidden className="fbs-hearth" />
      <div aria-hidden className="fbs-snow" />
      <div aria-hidden className="fbs-fog" />
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_90%_at_50%_45%,transparent_55%,rgba(0,0,0,0.55))]" />

      {/* top bar */}
      {/* phones held sideways: label · page baubles · skip share one slim top line; back/next hang at the sides */}
      <header className="relative z-10 flex items-center justify-between gap-3 px-4 pt-[max(env(safe-area-inset-top),14px)] sm:px-6 phone-l:pt-[var(--fb-st)] phone-l:pr-[var(--fb-sr)] phone-l:pl-[calc(var(--fb-sl)+0.25rem)]">
        <div className="min-w-0 truncate text-[12px] font-extrabold tracking-[0.22em] uppercase opacity-70 phone-l:flex-1 phone-l:basis-0 phone-l:text-[10px]">
          ❄ {mode === 'role' ? t('story.rolesDealt') : t(PAGE_LABEL[page])}
        </div>
        {dots && <div className="hidden phone-l:flex">{dots}</div>}
        <div className="contents phone-l:flex phone-l:flex-1 phone-l:basis-0 phone-l:justify-end">
        <button type="button" onClick={() => leave(true)} className="chip shrink-0 px-3 py-1 text-[13px] font-bold phone-l:min-h-10 phone-l:px-4">
          {t('story.skip')} <span className="ml-1 hidden text-[11px] opacity-75 sm:inline phone-l:hidden">Esc</span>
        </button>
        </div>
      </header>

      {/* page */}
      <div
        ref={scroller}
        className="scroll-thin relative z-10 min-h-0 flex-1 overflow-y-auto overscroll-contain phone-l:pr-[calc(var(--fb-sr)+4.75rem)] phone-l:pl-[calc(var(--fb-sl)+4.75rem)]"
        onClick={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.fbsBackdrop) go(1) }}
      >
        <div data-fbs-backdrop="1" className="mx-auto flex min-h-full w-[min(980px,100%)] flex-col items-center justify-center px-4 py-6 sm:px-6 phone-l:px-1 phone-l:pt-1 phone-l:pb-[var(--fb-sb)]">
          <div key={`${page}-${idx}`} className={`w-full ${!turned ? '' : dir === 'next' ? 'fbs-page-next' : 'fbs-page-prev'}`}>
            {page === 'setting' && <SettingPage way={way} />}
            {page === 'stakes' && <StakesPage way={way} />}
            {page === 'cast' && <CastPage npcs={cast.npcs} minor={cast.minor} />}
            {page === 'sofar' && <SoFarPage way={way} />}
            {page === 'role' && <RolePage way={way} hasRole={hasRole} roleOnly={mode === 'role'} />}
          </div>
        </div>
        <div aria-hidden className="pointer-events-none sticky bottom-0 h-0">
          <div className={`absolute inset-x-0 bottom-0 flex h-16 items-end justify-center bg-gradient-to-t from-black/55 to-transparent pb-1.5 transition-opacity duration-300 ${moreBelow ? 'opacity-100' : 'opacity-0'}`}>
            <span className="animate-bob rounded-full bg-black/40 px-3 py-0.5 text-[11px] font-extrabold tracking-[0.2em] text-white/90 uppercase">Scroll ↓</span>
          </div>
        </div>
      </div>

      {/* controls */}
      <footer className="relative z-10 flex items-center justify-between gap-3 px-4 pt-2 pb-[max(env(safe-area-inset-bottom),16px)] sm:px-6 phone-l:pointer-events-none phone-l:absolute phone-l:inset-0 phone-l:z-20 phone-l:pt-[calc(var(--fb-st)+2.5rem)] phone-l:pr-[var(--fb-sr)] phone-l:pb-[var(--fb-sb)] phone-l:pl-[var(--fb-sl)]">
        <div className="w-24 phone-l:pointer-events-auto phone-l:w-[4.25rem]">
          {idx > 0 && (
            <button type="button" onClick={() => { sfx.play('click'); go(-1) }} className="chip px-3.5 py-1.5 text-sm font-bold phone-l:flex phone-l:h-16 phone-l:w-full phone-l:flex-col phone-l:items-center phone-l:justify-center phone-l:gap-0 phone-l:px-1 phone-l:text-xs phone-l:leading-tight">
              <span aria-hidden className="phone-l:text-2xl phone-l:leading-none">‹</span> {t('story.back')}
            </button>
          )}
        </div>
        {dots && <div className="phone-l:hidden">{dots}</div>}
        <div className="flex w-24 justify-end phone-l:pointer-events-auto phone-l:w-[4.25rem]">
          <button
            ref={nextBtn}
            type="button"
            onClick={() => { sfx.play('click'); go(1) }}
            className="btn-primary px-5 py-2 text-[15px] whitespace-nowrap phone-l:flex phone-l:min-h-16 phone-l:w-full phone-l:flex-col phone-l:items-center phone-l:justify-center phone-l:px-1 phone-l:py-2 phone-l:text-[13px] phone-l:leading-tight phone-l:whitespace-normal"
          >
            {last ? (mode === 'role' ? t('story.toWork') : mode === 'catchup' ? t('story.joinThem') : t('story.beginTale')) : t('story.next')}
          </button>
        </div>
      </footer>
    </div>
  )
}

// ───────────── pages ─────────────

function Eyebrow({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`mb-2 text-center text-[11px] font-extrabold tracking-[0.3em] uppercase opacity-70 phone-l:mb-1 phone-l:text-[10px] ${className}`}>{children}</div>
}

/** title that blooms in letter by letter like ink on wet paper (words never break) */
function InkTitle({ text, className = '' }: { text: string; className?: string }) {
  let n = 0
  // whole title inks in within ~0.45 s however long it is
  const step = Math.min(38, 420 / Math.max(1, text.replace(/\s+/g, '').length))
  return (
    <h1 className={`fbs-inktitle font-display ${className}`} aria-label={text}>
      {text.split(/(\s+)/).map((w, wi) =>
        /^\s+$/.test(w) ? (
          <span key={wi}> </span>
        ) : (
          <span key={wi} aria-hidden className="inline-block whitespace-nowrap">
            {Array.from(w).map((ch, ci) => (
              <span key={ci} className="fbs-ink gilded" style={{ animationDelay: `${60 + n++ * step}ms` }}>{ch}</span>
            ))}
          </span>
        ),
      )}
    </h1>
  )
}

function SettingPage({ way }: { way: ClientWay }) {
  const t = useT()
  const who = txt(way.premise?.who)
  const desc = txt(way.setting?.description)
  const hook = txt(way.hook)
  // the book unfolds while the title is still inking: readable ~0.35 s after the stage appears
  return (
    <div className="mx-auto max-w-2xl text-center">
      {txt(way.setting?.name) && <Eyebrow>{way.setting.name}</Eyebrow>}
      <InkTitle text={way.title} className="text-5xl leading-[1.05] sm:text-6xl phone-l:text-[2rem] phone-l:leading-[1.05]" />
      {txt(way.tagline) && (
        <p className="fbs-rise mt-3 font-display text-xl italic opacity-90 phone-l:mt-0.5 phone-l:truncate phone-l:text-base" style={{ animationDelay: '200ms' }}>{way.tagline}</p>
      )}
      {/* phones held sideways: the book lies open — its text flows across two facing pages */}
      <div className="frame fbs-open mt-7 p-2.5 text-left phone-l:mt-2.5 phone-l:p-1.5" style={{ animationDelay: '140ms' }}>
        <div className="paper px-5 py-5 sm:px-7 phone-l:columns-2 phone-l:gap-8 phone-l:px-5 phone-l:py-3 phone-l:[column-rule:1px_solid_color-mix(in_srgb,var(--paper-edge)_80%,transparent)]">
          {desc && <StoryText as="p" text={desc} className="font-display text-[17px] leading-relaxed opacity-90 phone-l:text-[14px] phone-l:leading-snug" />}
          {hook && (
            <>
              <div className="mt-4 mb-1 flex items-center gap-2 text-[11px] font-extrabold tracking-[0.22em] uppercase opacity-75 phone-l:mt-2 phone-l:break-after-avoid phone-l:text-[10px]">
                <span className="h-px flex-1 bg-current opacity-30" />{t('story.storySoFar')}<span className="h-px flex-1 bg-current opacity-30" />
              </div>
              <StoryText
                as="p"
                text={hook}
                className="font-display text-lg leading-relaxed first-letter:float-left first-letter:mt-1 first-letter:mr-2 first-letter:font-display first-letter:text-5xl first-letter:leading-[0.8] first-letter:text-[var(--act)] phone-l:text-[14.5px] phone-l:leading-snug phone-l:first-letter:text-[2.6rem]"
              />
            </>
          )}
          {who && (
            <p className="mt-4 rounded-xl p-3 font-sans text-[15px] leading-snug phone-l:mt-2 phone-l:break-inside-avoid phone-l:p-2 phone-l:text-[12.5px]" style={{ background: 'color-mix(in srgb, var(--glow) 20%, transparent)' }}>
              <span className="mr-1" aria-hidden>🧣</span>
              <StoryText text={who} />
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

function StakesPage({ way }: { way: ClientWay }) {
  const t = useT()
  const stakes = txt(way.premise?.stakes)
  const goal = txt(way.premise?.goal)
  const meter = txt(way.meter?.name) ?? t('story.groupMeterName')
  const days = way.days ?? []
  const [lit, setLit] = useState(0)

  // lanterns light one by one, each with a rising bell note
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = []
    days.forEach((_, i) => {
      timers.push(setTimeout(() => { setLit(i + 1); sfx.note(i * 2, 'bells', 0.35) }, 650 + i * 420))
    })
    return () => timers.forEach(clearTimeout)
  }, [days])

  return (
    // phones held sideways: the page on the left, the lantern path hangs down the right
    <div className="mx-auto max-w-3xl text-center phone-l:grid phone-l:max-w-none phone-l:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] phone-l:items-center phone-l:gap-x-5">
      <Eyebrow className="phone-l:col-span-2">{t('story.whatsAtStake')}</Eyebrow>
      <div className="frame mx-auto max-w-2xl p-2.5 text-left phone-l:w-full phone-l:p-1.5">
        <div className="paper px-5 py-5 sm:px-7 phone-l:px-4 phone-l:py-3">
          {stakes ? (
            <StoryText as="p" text={stakes} className="font-display text-xl leading-relaxed phone-l:text-[15px] phone-l:leading-snug" />
          ) : (
            <StoryText as="p" text={firstSentence(way.hook) ?? way.tagline} className="font-display text-xl leading-relaxed phone-l:text-[15px] phone-l:leading-snug" />
          )}
          <div className="mt-4 rounded-2xl p-3.5 phone-l:mt-2.5 phone-l:p-2.5" style={{ background: 'color-mix(in srgb, var(--glow) 24%, transparent)', boxShadow: 'inset 0 0 0 1.5px color-mix(in srgb, var(--rim) 60%, transparent)' }}>
            <div className="text-[11px] font-extrabold tracking-[0.22em] uppercase opacity-70">🎯 {t('story.fiveDayGoal')}</div>
            <StoryText
              as="p"
              text={goal ?? `Fill the ${meter} together. Find out what really happened.`}
              className="mt-1 font-display text-lg leading-snug phone-l:text-[15px]"
            />
            <div className="mt-2.5 flex flex-wrap gap-2 font-sans text-[12px] font-bold phone-l:mt-1.5 phone-l:gap-1.5 phone-l:text-[11px]">
              <span className="chip px-2.5 py-0.5">✨ {t('story.meterReach', { meter, n: way.meter?.winAt ?? 100 })}</span>
              <span className="chip px-2.5 py-0.5">🗝️ {t('story.findTokens', { n: way.cluesNeeded, token: way.tokenName })}</span>
            </div>
          </div>
        </div>
      </div>

      {/* the lantern path */}
      <div className="relative mx-auto mt-8 max-w-3xl phone-l:mt-0 phone-l:w-full">
        {/* sideways: a dashed cord the lanterns hang along */}
        <span aria-hidden className="absolute top-3 bottom-3 left-[15px] hidden border-l-2 border-dashed border-[color-mix(in_srgb,var(--rim)_55%,transparent)] phone-l:block" />
        <svg aria-hidden className="absolute inset-x-[8%] top-[26px] h-6 w-[84%] overflow-visible phone-l:hidden" viewBox="0 0 100 10" preserveAspectRatio="none">
          <path d="M0 2 Q25 9 50 4 T100 3" fill="none" stroke="var(--rim)" strokeOpacity="0.55" strokeDasharray="6 7" vectorEffect="non-scaling-stroke" style={{ strokeWidth: 2 }} />
        </svg>
        <ol className="relative grid grid-cols-5 gap-1 sm:gap-3 phone-l:grid-cols-1 phone-l:gap-1.5">
          {days.map((d, i) => (
            <li key={d.day} className="flex flex-col items-center text-center phone-l:grid phone-l:grid-cols-[32px_minmax(0,1fr)] phone-l:items-center phone-l:gap-x-2.5 phone-l:text-left">
              <span className="flex phone-l:row-span-3 phone-l:grid phone-l:place-items-center"><Lantern lit={lit > i} /></span>
              <div className={`mt-1 text-[10px] font-extrabold tracking-[0.18em] uppercase transition-opacity duration-500 phone-l:mt-0 phone-l:text-[9px] phone-l:leading-none ${lit > i ? 'opacity-80' : 'opacity-30'}`}>{t('story.dayN', { n: d.day })}</div>
              <div className={`font-display text-[13px] leading-tight transition-opacity duration-500 sm:text-[15px] phone-l:truncate phone-l:text-[14px] ${lit > i ? 'opacity-100' : 'opacity-30'}`}>{d.title}</div>
              {txt(d.locationName) && <div className={`mt-0.5 hidden text-[11px] italic sm:block phone-l:mt-0 phone-l:truncate phone-l:text-[10.5px] phone-l:leading-tight ${lit > i ? 'opacity-70' : 'opacity-20'}`}>{d.locationName}</div>}
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}

function Lantern({ lit }: { lit: boolean }) {
  return (
    <svg viewBox="0 0 40 58" width="40" height="58" aria-hidden className={`overflow-visible transition-[filter] duration-700 phone-l:h-[46px] phone-l:w-8 ${lit ? 'drop-shadow-[0_0_12px_var(--glow)]' : 'fbs-lantern'}`} style={{ animation: 'swing 3.5s ease-in-out infinite', transformOrigin: '50% 0%' }}>
      <path d="M20 0 V7" stroke="var(--frame-edge)" strokeWidth="1.5" />
      <path d="M13 7 H27 L25 11 H15 Z" fill="var(--rod-3)" />
      <rect x="11" y="11" width="18" height="30" rx="4" fill={lit ? 'var(--glow)' : '#3b3440'} fillOpacity={lit ? 0.35 : 0.6} stroke="var(--rod-3)" strokeWidth="2" />
      <path d="M20 11 V41 M11 26 H29" stroke="var(--rod-3)" strokeWidth="1" opacity="0.5" />
      {lit && (
        <g className="fbs-flame">
          <ellipse cx="20" cy="30" rx="4.5" ry="7" fill="var(--glow)" opacity="0.9" />
          <ellipse cx="20" cy="31.5" rx="2.2" ry="4" fill="#fff8e1" />
        </g>
      )}
      <path d="M12 41 H28 L25 46 H15 Z" fill="var(--rod-3)" />
    </svg>
  )
}

function CastPage({ npcs, minor }: { npcs: NpcEntry[]; minor: MinorEntry[] }) {
  const t = useT()
  const n = npcs.length
  return (
    <div className="mx-auto max-w-5xl phone-l:w-full phone-l:max-w-none">
      <Eyebrow>{t('story.meetCast')}</Eyebrow>
      <p className="mx-auto mb-6 max-w-xl text-center font-display text-lg italic opacity-85 phone-l:mb-1 phone-l:max-w-none phone-l:truncate phone-l:text-[14px]">
        {t('story.castIntro')}
      </p>
      {/* phones held sideways: the cards are dealt into one row you flick through (its own swipe, not a page turn) */}
      <div
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 phone-l:-mx-1 phone-l:flex phone-l:snap-x phone-l:snap-mandatory phone-l:scroll-px-1 phone-l:gap-3 phone-l:overflow-x-auto phone-l:overscroll-x-contain phone-l:px-1 phone-l:pt-3 phone-l:pb-2 phone-l:[scrollbar-width:thin]"
        onPointerDown={(e) => { if (e.currentTarget.scrollWidth > e.currentTarget.clientWidth + 1) e.stopPropagation() }}
      >
        {npcs.map((c, i) => {
          const off = i - (n - 1) / 2
          return (
            <article
              key={c.key}
              className="paper fbs-deal group relative flex flex-col items-center p-4 text-center transition-transform duration-200 hover:-translate-y-1.5 phone-l:w-[15.5rem] phone-l:shrink-0 phone-l:snap-start phone-l:px-3 phone-l:pt-3 phone-l:pb-2.5"
              style={{
                animationDelay: `${120 + i * 130}ms`,
                ['--r0' as string]: `${off * 9}deg`,
                ['--dx' as string]: `${-off * 40}px`,
                ['--r1' as string]: `${((i * 37) % 5) * 0.35 - 0.7}deg`,
              }}
              onPointerEnter={(e) => { if (e.pointerType === 'mouse') sfx.play('hover', { volume: 0.25 }) }}
            >
              <span aria-hidden className="absolute -top-2 left-1/2 h-4 w-12 -translate-x-1/2 rotate-[-3deg] rounded-sm bg-[color-mix(in_srgb,var(--paper-2)_70%,white)] opacity-80 shadow-sm" />
              <Portrait look={c.look} size={92} label={t('story.portraitOf', { name: c.name })} className="transition-transform duration-300 group-hover:scale-105 group-hover:-rotate-2 phone-l:size-16! phone-l:[&>svg]:size-full" />
              <h3 className="mt-2 font-display text-2xl leading-none phone-l:mt-1.5 phone-l:text-xl">{c.name}</h3>
              {c.title && <div className="mt-1 text-[13px] italic opacity-70 phone-l:mt-0.5 phone-l:text-[12px] phone-l:leading-tight">{c.title}</div>}
              {(c.bio ?? c.personality) && <StoryText as="p" text={c.bio ?? c.personality} exclude={[c.key]} className="mt-2 text-[14px] leading-snug phone-l:mt-1 phone-l:line-clamp-4 phone-l:text-[12.5px]" />}
              {c.wants && (
                <p className="mt-2 text-[13px] leading-snug opacity-90 phone-l:mt-1 phone-l:line-clamp-2 phone-l:text-[12px]">
                  <span aria-hidden>💭 </span><span className="font-extrabold">{t('story.wishes')} </span>
                  <StoryText text={c.wants} exclude={[c.key]} />
                </p>
              )}
              <div className="mt-auto pt-2.5 text-[12px] font-bold opacity-75 phone-l:pt-1.5 phone-l:text-[11px]">📍 {c.place}</div>
            </article>
          )
        })}
      </div>
      {minor.length > 0 && (
        <div className="fbs-rise mt-6 text-center phone-l:mt-1 phone-l:flex phone-l:items-center phone-l:justify-center phone-l:gap-2" style={{ animationDelay: `${300 + n * 130}ms` }}>
          <div className="mb-2 text-[11px] font-extrabold tracking-[0.22em] uppercase opacity-70 phone-l:mb-0 phone-l:shrink-0 phone-l:text-[10px]">{t('story.alsoInTale')}</div>
          <div className="flex flex-wrap justify-center gap-2 phone-l:min-w-0 phone-l:flex-nowrap phone-l:justify-start phone-l:gap-1.5 phone-l:overflow-x-auto phone-l:[scrollbar-width:none]">
            {minor.map((m) => (
              <NameLink key={m.key} entry={m} className="chip px-3 py-1 text-[13px] font-bold phone-l:min-h-10 phone-l:shrink-0 phone-l:px-3 phone-l:py-1 phone-l:text-[12px]">{m.name}</NameLink>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/** two sentences, at most (story pages stay short) */
function twoSentences(t: string | undefined | null): string | undefined {
  const s = txt(t ?? undefined)
  if (!s) return undefined
  const m = s.match(/[^.!?…]+[.!?…]+["”’]?/gu)
  return (m ? m.slice(0, 2).join(' ') : s).trim()
}

/** The catch-up chapter: every day already played in a few lines, then where the friends are right now. */
function SoFarPage({ way }: { way: ClientWay }) {
  const t = useT()
  const room = useGame((s) => s.room)
  if (!room) return null
  const days = way.days ?? []
  const evening = room.phase === 'twist' || room.phase === 'finale'
  const played = days.filter((d) => d.day < room.day || (d.day === room.day && evening))
  const chapter = (day: number) =>
    twoSentences(room.chronicle?.find((c) => c.day === day)?.text) ??
    twoSentences(room.scenes?.filter((x) => x.day === day && x.kind === 'twist').at(-1)?.text) ??
    twoSentences(room.voteResults?.[String(day)]?.outcome) ??
    twoSentences(room.scenes?.find((x) => x.day === day && x.kind === 'dawn')?.text)
  const today = days[room.day - 1]
  const here = room.members.filter((m) => m.online && m.username !== room.you.username).map((m) => m.username)
  const friends = here.length ? (here.length === 1 ? here[0]! : t('story.listAnd', { list: here.slice(0, -1).join(', '), last: here[here.length - 1]! })) : t('story.yourFriends')
  return (
    <div className="mx-auto max-w-2xl">
      <Eyebrow>{t('story.storySoFar')}</Eyebrow>
      <div className="frame fbs-open p-2.5 phone-l:p-1.5">
        <div className="paper px-5 py-5 sm:px-7 phone-l:px-4 phone-l:py-3">
          {firstSentence(way.hook) && <StoryText as="p" text={twoSentences(way.hook)!} className="font-display text-[17px] italic leading-relaxed opacity-90 phone-l:text-[14px] phone-l:leading-snug" />}
          {played.length > 0 ? (
            <ol className="mt-4 space-y-3 phone-l:mt-2 phone-l:space-y-1.5">
              {played.map((d, i) => (
                <li key={d.day} className="fbs-rise flex gap-3" style={{ animationDelay: `${250 + i * 220}ms` }}>
                  <span className="grid size-8 shrink-0 place-items-center rounded-full font-display text-sm" style={{ background: 'color-mix(in srgb, var(--glow) 30%, transparent)', boxShadow: '0 0 0 1.5px var(--rim)' }}>{d.day}</span>
                  <div className="min-w-0">
                    <div className="font-display text-lg leading-tight phone-l:text-[15px]">{d.title}</div>
                    {chapter(d.day) && <StoryText as="p" text={chapter(d.day)!} className="text-[14.5px] leading-snug opacity-90 phone-l:line-clamp-2 phone-l:text-[12.5px]" />}
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-3 font-display text-base italic opacity-80">{t('story.justInTime')}</p>
          )}
          {today && (
            <div className="fbs-rise mt-4 rounded-2xl p-3 phone-l:mt-2 phone-l:p-2" style={{ animationDelay: `${350 + played.length * 220}ms`, background: 'color-mix(in srgb, var(--glow) 22%, transparent)', boxShadow: 'inset 0 0 0 1.5px color-mix(in srgb, var(--rim) 55%, transparent)' }}>
              <div className="text-[11px] font-extrabold tracking-[0.2em] uppercase opacity-70">📍 {t('story.rightNow', { n: room.day })}</div>
              <p className="mt-1 font-display text-lg leading-snug phone-l:text-[15px]">
                {t(`story.here.${here.length === 1 ? 'one' : 'other'}.${evening ? 'evening' : 'day'}` as DictKey, { friends, place: txt(today.locationName) ?? t('story.theVillage') })}
              </p>
              {!evening && txt(today.goal) && <StoryText as="p" text={today.goal!} className="mt-0.5 text-[14px] leading-snug opacity-85 phone-l:text-[12.5px]" />}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function RolePage({ way, hasRole, roleOnly }: { way: ClientWay; hasRole: boolean; roleOnly: boolean }) {
  const t = useT()
  const isTrickster = useGame((s) => s.room?.you.isTrickster ?? false)
  const username = useGame((s) => s.room?.you.username)
  const membersCount = useGame((s) => s.room?.members.length ?? 0)
  return (
    // phones held sideways: the card in your hand on the left, the greeting + companions beside it
    <div className="mx-auto max-w-xl text-center phone-l:grid phone-l:max-w-3xl phone-l:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] phone-l:grid-rows-[1fr_auto_auto_auto_auto_1fr] phone-l:gap-x-6 phone-l:[grid-template-areas:'card_.'_'card_eye'_'card_hi'_'card_trick'_'card_comp'_'card_.']">
      <Eyebrow className="phone-l:[grid-area:eye]">{roleOnly ? t('story.roleDealt') : t('story.andYou')}</Eyebrow>
      {username && <p className="mb-5 font-display text-2xl phone-l:mb-0 phone-l:text-xl phone-l:leading-tight phone-l:[grid-area:hi]">{hasRole ? t('story.hereIsWho', { name: username }) : t('story.welcome', { name: username })}</p>}
      <RoleCard reveal={hasRole} className="mx-auto max-w-md phone-l:w-full phone-l:self-center phone-l:[grid-area:card]" />
      {isTrickster && txt(way.trickster?.name) && (
        <div className="fbs-rise mx-auto mt-5 max-w-md rounded-2xl border border-dashed border-[var(--rim)] bg-black/30 px-4 py-3 text-left text-[14px] leading-snug phone-l:mt-3 phone-l:px-3 phone-l:py-2 phone-l:text-[12.5px] phone-l:[grid-area:trick]" style={{ animationDelay: '1.6s' }}>
          <span className="mr-1" aria-hidden>🤫</span>
          <span className="font-extrabold">{t('story.psst')} </span>
          {t('story.secretlyBefore')} <span className="font-display text-base">{way.trickster.name}</span>. {t('story.secretlyAfter')}
        </div>
      )}
      {membersCount > 1 && (
        <div className="fbs-rise mt-6 phone-l:mt-3 phone-l:[grid-area:comp]" style={{ animationDelay: '1.3s' }}>
          <div className="mb-2 text-[11px] font-extrabold tracking-[0.22em] uppercase opacity-70 phone-l:mb-1 phone-l:text-[10px]">{t('story.companions')}</div>
          <NameCards include={['player']} size={46} className="justify-center phone-l:gap-1" />
        </div>
      )}
    </div>
  )
}
