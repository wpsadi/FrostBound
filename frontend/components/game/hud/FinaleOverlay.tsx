'use client'
/**
 * The finale: the friends' tree gets decorated live. Each friend's keepsake ornaments fly from their
 * gift tag onto a hand-drawn tree, one by one with a rising chime, then the star tops it with a burst
 * and the fairy lights come on. Then the ending on parchment and a gift tag for every friend
 * ("Thank you, Mira, for …"), with a button to keep the storybook.
 * Skip with Esc / a click; reduced motion (or a second visit this session) shows the finished tree at once.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useGame } from '@/lib/store'
import { api } from '@/lib/api'
import { sfx } from '@/lib/audio/sfx'
import { Button } from '@/components/ui/Button'
import { GarlandRule } from '@/components/ui/Panel'
import { IconBook } from '@/components/ui/icons'
import { burst } from '@/components/ui/burst'
import { Portrait } from '@/components/game/hud/story/Portrait'
import { playerLook } from '@/components/game/hud/story/cast'
import { computeKeepsakes, hangingOrder } from '@/components/game/keepsakes/awards'
import { loadDeeds, useDeedTracker } from '@/components/game/keepsakes/deeds'
import { useOrnamentToasts } from '@/components/game/keepsakes/useOrnamentToasts'
import { KeepsakeTree, SLOTS, type HangItem } from '@/components/game/keepsakes/KeepsakeTree'
import { KeepsakeStyles } from '@/components/game/keepsakes/KeepsakeStyles'
import { OrnamentBauble } from '@/components/game/keepsakes/Ornament'
import { AnotherTale } from '@/components/game/hud/AnotherTale'
import { useT } from '@/lib/i18n/client'
import type { TFn } from '@/lib/i18n/dict'

type Room = NonNullable<ReturnType<typeof useGame.getState>['room']>

export function FinaleOverlay() {
  // tally snowballs / chat / emotes all game long (feeds "Snowball Champion" & "Heart of the Group")
  useDeedTracker()
  useOrnamentToasts()
  const room = useGame((s) => s.room)
  const cutscenes = useGame((s) => s.cutscenes.length)
  const [hidden, setHidden] = useState(false)
  const visible = !!room && room.status === 'finished' && !!room.result && !hidden && !cutscenes
  // wandering the finished village: the way to the next tale stays one tap away
  if (room && room.status === 'finished' && hidden && !cutscenes) {
    return (
      <div className="pointer-events-auto absolute bottom-24 left-1/2 z-30 -translate-x-1/2 phone-l:bottom-16">
        <AnotherTale code={room.code} next={room.nextRoom} me={room.you?.username} compact />
      </div>
    )
  }
  if (!visible || !room) return null
  return <Finale room={room} onHide={() => setHidden(true)} />
}

const FLAKES = Array.from({ length: 16 }, (_, i) => ({
  left: `${(i * 61) % 100}%`, size: 8 + ((i * 7) % 11), dur: 9 + ((i * 13) % 9), delay: -((i * 1.7) % 12), drift: `${((i * 37) % 60) - 30}px`, glyph: i % 3 ? '❄' : '❅',
}))

/** Tale-specific win headline: a small mystery among friends was solved, never "Christmas is saved". */
function winTitle(room: Room, t: TFn) {
  const tale = room.way.title.replace(/^Frostbound:\s*/i, '').trim()
  return tale ? t('finale.winTitle', { tale }) : t('finale.winTitleFallback')
}
/** The warm subline: the tale's meter held, and the friends who did it. */
function winLine(room: Room, t: TFn) {
  const names = room.members.map((m) => m.username)
  const friends = names.length > 1 ? t('finale.friendsList', { list: names.slice(0, -1).join(', '), last: names.at(-1) ?? '' }) : names[0] ?? t('finale.friendsFallback')
  return t('finale.winLine', { meter: room.way.meter.name, value: room.meter, friends })
}

function Finale({ room, onHide }: { room: Room; onHide: () => void }) {
  const router = useRouter()
  const t = useT()
  const me = room.you?.username
  const win = !!room.result?.win
  // computed once when the curtain rises, so the tree never reshuffles mid-flight
  const [keepsakes] = useState(() => computeKeepsakes(room, loadDeeds(room.code), t))
  const items = useMemo<HangItem[]>(
    () => hangingOrder(keepsakes).slice(0, SLOTS.length).map((h, i) => ({ key: `${h.username}:${h.orn.id}:${i}`, orn: h.orn, username: h.username, player: h.player })),
    [keepsakes],
  )

  const seenKey = `fb:finale:${room.code}`
  const [startInstant] = useState(() => {
    if (typeof window === 'undefined') return false
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    let seen = false
    try { seen = sessionStorage.getItem(seenKey) === '1' } catch { /* ignore */ }
    return !!reduced || seen
  })
  const [instant, setInstant] = useState(startInstant)
  const [placed, setPlaced] = useState(startInstant ? items.length : 0)
  const [starLit, setStarLit] = useState(startInstant)
  const [stage, setStage] = useState<'tree' | 'story'>(startInstant ? 'story' : 'tree')
  const [bob, setBob] = useState<{ p: number; n: number } | null>(null)

  const tagRefs = useRef<(HTMLElement | null)[]>([])
  const starRef = useRef<SVGGElement>(null)
  const skipRef = useRef<HTMLButtonElement>(null)
  const bookRef = useRef<HTMLAnchorElement>(null)

  // ── the decorating sequence ──
  useEffect(() => {
    if (stage !== 'tree') return
    let t: ReturnType<typeof setTimeout>
    if (placed < items.length) t = setTimeout(() => setPlaced((p) => p + 1), placed === 0 ? 1100 : 880)
    else if (!starLit) t = setTimeout(() => setStarLit(true), 650)
    else t = setTimeout(() => setStage('story'), 2000)
    return () => clearTimeout(t)
  }, [stage, placed, starLit, items.length])

  // a player's tag hops as their ornament leaves it
  useEffect(() => {
    if (instant || placed === 0 || stage !== 'tree') return
    const it = items[placed - 1]
    if (it) { setBob({ p: it.player, n: placed }); sfx.play('whoosh', { volume: 0.35 }) }
  }, [placed, instant, stage, items])

  // the star!
  useEffect(() => {
    if (!starLit || instant) return
    sfx.duck(4500, 0.3)
    sfx.play('magic')
    const t = setTimeout(() => sfx.cheer('finale', { volume: 1 }), 260)
    burst(starRef.current as unknown as Element, { glyphs: win ? ['⭐', '✨', '✦', '❄', '🎉'] : ['✦', '❄', '❅', '⭐'], count: 18, spread: 140, size: 18 })
    return () => clearTimeout(t)
  }, [starLit, instant, win])

  useEffect(() => {
    if (stage !== 'story') return
    try { sessionStorage.setItem(seenKey, '1') } catch { /* ignore */ }
    const t = setTimeout(() => bookRef.current?.focus({ preventScroll: true }), 450)
    return () => clearTimeout(t)
  }, [stage, seenKey])
  useEffect(() => { if (stage === 'tree') skipRef.current?.focus({ preventScroll: true }) }, [stage])

  const skip = useCallback(() => {
    setInstant(true)
    setPlaced(items.length)
    setStarLit(true)
    setStage('story')
    sfx.play('paper')
  }, [items.length])

  const replay = () => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    setInstant(false); setPlaced(0); setStarLit(false); setStage('tree')
  }

  useEffect(() => {
    if (stage !== 'tree') return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); skip() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [stage, skip])

  const originFor = useCallback((p: number) => {
    const el = tagRefs.current[p]
    if (!el) return null
    const r = el.getBoundingClientRect()
    return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null
  }, [])

  const onLand = useCallback((i: number, el: HTMLElement) => {
    // a rising bell arpeggio: each ornament one step higher
    sfx.note(i % 10, 'bells', 0.55)
    if (i % 3 === 2) sfx.play('chime', { volume: 0.35, pitch: 1 + (i % 6) * 0.05 })
    const o = items[i]?.orn
    burst(el, { glyphs: ['✦', '✧', '❄', '•'], count: 8, spread: 34, size: 11, colors: o ? [o.primary, o.secondary, '#ffffff', '#fff3c0'] : undefined })
  }, [items])

  const current = stage === 'tree' && placed > 0 ? items[placed - 1] : null

  return (
    <div
      className="modal-veil finale-veil absolute inset-0 z-40 overflow-x-hidden overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="finale-title"
      onClick={stage === 'tree' ? skip : undefined}
    >
      <KeepsakeStyles />
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden>
        {FLAKES.map((f, i) => (
          <span key={i} className="ks-flake" style={{ left: f.left, fontSize: f.size, animationDuration: `${f.dur}s`, animationDelay: `${f.delay}s`, ['--drift' as string]: f.drift }}>{f.glyph}</span>
        ))}
      </div>

      <div className="relative flex min-h-full flex-col items-center justify-center gap-3 p-3 sm:p-6 landscape:flex-row landscape:gap-6">
        {/* ── the tree ── */}
        <section className="flex shrink-0 flex-col items-center" aria-label={t('finale.treeAria')}>
          {stage === 'tree' && (
            <p id="finale-title" className="gilded mb-1 text-center font-display text-2xl leading-tight sm:text-3xl phone-l:text-xl">
              {win ? t('finale.headingWin') : t('finale.headingLate')}
            </p>
          )}
          <KeepsakeTree
            items={items}
            placed={placed}
            starLit={starLit}
            instant={instant}
            originFor={originFor}
            onLand={onLand}
            starRef={starRef}
            className={stage === 'tree' ? 'ks-tree-tree' : 'ks-tree-story'}
          />
          {stage === 'tree' && (
            <>
              <div className="flex h-9 items-center justify-center" aria-live="polite">
                {current && (
                  <span key={current.key} className="ks-caption chip inline-flex max-w-[92vw] items-center gap-2 px-3 py-1 text-sm">
                    <OrnamentBauble orn={current.orn} size={16} label="" />
                    <b className="truncate">{current.username}</b>
                    <span className="truncate font-display text-[15px] italic opacity-90">{current.orn.title}</span>
                    <span className="truncate text-xs opacity-75 max-sm:hidden">· {current.orn.line}</span>
                  </span>
                )}
              </div>
              <ul className="flex max-w-[95vw] flex-wrap justify-center gap-x-4 gap-y-1.5">
                {keepsakes.map((k, p) => (
                  <li
                    key={k.username + (bob?.p === p ? bob.n : '')}
                    ref={(el) => { tagRefs.current[p] = el }}
                    className={`tag flex items-center gap-1.5 py-0.5 pr-3 pl-5 text-xs font-bold ${bob?.p === p ? 'ks-bob' : ''}`}
                    data-me={k.username === me}
                    style={{ rotate: `${(p % 3) - 1}deg` }}
                  >
                    <Portrait look={playerLook(k.username, k.avatar)} size={22} ring={false} />
                    {k.username}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        {/* ── the ending + gift tags ── */}
        {stage === 'story' && (
          <section className="frame ks-rise w-full max-w-lg shrink" onClick={(e) => e.stopPropagation()}>
            <div className="ks-panel-scroll scroll-thin px-4 pt-6 pb-5 text-center sm:px-6">
              <div className="flex items-center justify-center gap-3">
                <div className="medallion size-14 shrink-0 text-3xl phone-l:size-10 phone-l:text-2xl">{win ? '🏆' : '🌨️'}</div>
                <h2 id="finale-title" className="gilded text-left font-display text-3xl leading-tight sm:text-4xl phone-l:text-2xl">{win ? winTitle(room, t) : t('finale.lateTitle')}</h2>
              </div>
              {win && <p className="mt-1.5 font-display text-[15px] italic opacity-85">{winLine(room, t)}</p>}
              <GarlandRule className="mx-6 my-3" />
              <p className="paper scroll-thin max-h-48 overflow-y-auto px-4 py-3 text-left font-display text-[16px] leading-relaxed whitespace-pre-line rotate-[-0.3deg]">{room.result?.text}</p>
              <div className="mt-3 flex flex-wrap justify-center gap-2 text-sm">
                <span className="chip px-3 py-1">{room.way.meter.name}: <b>{room.meter}</b></span>
                <span className="chip px-3 py-1">{room.way.tokenName}: <b>{room.tokens}</b></span>
              </div>

              <h3 className="mt-5 text-xs font-bold tracking-[0.3em] text-frame-text/80 uppercase">{t('finale.tagsHeading')}</h3>
              <ul className="mt-2 flex flex-col gap-2.5 pl-4 text-left">
                {keepsakes.map((k, i) => (
                  <li
                    key={k.username}
                    className="tag ks-gifttag ks-rise flex items-start gap-2.5 py-2 pr-3"
                    data-me={k.username === me}
                    style={{ rotate: `${i % 2 ? 0.6 : -0.6}deg`, animationDelay: `${0.25 + i * 0.12}s` }}
                  >
                    <span className="flex shrink-0 -space-x-1.5 pt-0.5" aria-hidden>
                      {k.ornaments.map((o) => <OrnamentBauble key={o.id} orn={o} size={20} label="" />)}
                    </span>
                    <span className="min-w-0 text-[13.5px] leading-snug">
                      <span className="font-display text-[15px]">{t('finale.thankYouBefore')} <b>{k.username}</b>{k.username === me ? <span className="opacity-75"> {t('finale.you')}</span> : ''}{t('finale.thankYouFor')} </span>
                      {k.thankYou.replace(/^Thank you, .*?, for /, '').replace(/\.$/, '')}.
                      <span className="mt-0.5 block text-[11px] font-bold opacity-75">{k.ornaments.map((o) => o.title).join(' · ')}</span>
                    </span>
                  </li>
                ))}
              </ul>

              {win && room.way.rewards.length > 0 && (
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {room.way.rewards.map((r, i) => <span key={r} className="tag animate-pop py-1 pr-3 pl-5 text-xs font-bold" style={{ animationDelay: `${0.3 + i * 0.12}s`, rotate: `${i % 2 ? 1.5 : -1.5}deg` }}>🎁 {r}</span>)}
                </div>
              )}
              <AnotherTale code={room.code} next={room.nextRoom} me={me} />
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <a ref={bookRef} href={`/room/${room.code}/chronicle`} onClick={() => sfx.play('paper')} className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 font-bold">
                  <IconBook size={18} /> {t('finale.keepBook')}
                </a>
                <Button variant="secondary" onClick={onHide} icon={<span>❄️</span>}>{t('finale.wander')}</Button>
              </div>
              <div className="mt-2 flex flex-wrap justify-center gap-1">
                <Button variant="ghost" size="sm" onClick={replay}>{t('finale.decorateAgain')}</Button>
                <Button variant="ghost" size="sm" sound="close" onClick={async () => { await api('/rooms/leave', {}).catch(() => {}); router.push('/lobby') }}>{t('finale.leave')}</Button>
              </div>
            </div>
          </section>
        )}
      </div>

      {stage === 'tree' && (
        <button
          ref={skipRef}
          type="button"
          onClick={(e) => { e.stopPropagation(); skip() }}
          className="chip absolute top-3 right-3 z-10 inline-flex items-center gap-1.5 px-3 py-1 text-xs font-bold"
        >
          {t('finale.skip')} <kbd className="keycap px-1 text-[10px]">Esc</kbd>
        </button>
      )}
    </div>
  )
}
