'use client'
/**
 * "Mira cracked The Frozen Cipher! 🎉" — a paper note pinned with a gold ribbon, the solver's portrait
 * in a little rosette, and a Cheer! button. Cheering is an ordinary chat shout + 🎉 emote (shouts.ts),
 * so every friend sees hearts float off Mira's gift tag and Mira hears the crowd.
 */
import { useEffect, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { Button } from '@/components/ui/Button'
import { burst } from '@/components/ui/burst'
import { prefersReducedMotion } from '@/components/ui/a11y'
import { Portrait } from '../story/Portrait'
import { playerLook } from '../story/cast'
import { useSocial } from './socialStore'
import { sendCheer } from './shouts'
import { useT } from '@/lib/i18n/client'

const SHOW_MS = 8500
const NO_MEMBERS: never[] = []

const names = (n: string[]) => (n.length <= 1 ? n.join('') : n.length === 2 ? `${n[0]} & ${n[1]}` : `${n.slice(0, -1).join(', ')} & ${n[n.length - 1]}`)

export function FriendRibbon() {
  const t = useT()
  const solve = useSocial((s) => s.solve)
  const members = useGame((s) => s.room?.members ?? NO_MEMBERS)
  const [cheered, setCheered] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const bar = useRef<HTMLDivElement>(null)
  const anim = useRef<Animation | null>(null)
  const box = useRef<HTMLDivElement>(null)

  const dismiss = () => useSocial.setState({ solve: null })
  const arm = (ms: number) => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(dismiss, ms)
  }

  useEffect(() => {
    if (!solve) return
    setCheered(false)
    arm(SHOW_MS)
    anim.current?.cancel()
    if (bar.current && !prefersReducedMotion()) anim.current = bar.current.animate([{ scale: '1 1' }, { scale: '0 1' }], { duration: SHOW_MS, easing: 'linear', fill: 'forwards' })
    // the rosette pops with a little confetti as the note lands
    const t = setTimeout(() => burst(box.current?.querySelector('[data-rosette]'), { glyphs: ['🎉', '✦', '❄', '⭐'], count: 9, spread: 44 }), 260)
    return () => { clearTimeout(t); if (timer.current) clearTimeout(timer.current) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [solve?.id])

  if (!solve) return null
  const lead = members.find((m) => m.username === solve.names[0])
  const cheer = (el: HTMLElement) => {
    if (cheered) return
    setCheered(true)
    sendCheer(solve.names)
    sfx.cheer('small', { volume: 0.7 })
    burst(el, { glyphs: ['💖', '🎉', '❤', '✦', '💛'], count: 12, spread: 56, size: 16 })
    arm(2200) // linger a moment on "Cheered!", then tuck away
    anim.current?.cancel()
  }

  return (
    <div
      ref={box}
      key={solve.id}
      className="hud-z-cheer"
      onPointerEnter={() => { if (!cheered && timer.current) { clearTimeout(timer.current); anim.current?.pause() } }}
      onPointerLeave={() => { if (cheered) return; const t = Number(anim.current?.currentTime ?? 0); arm(Math.max(2500, SHOW_MS - t)); anim.current?.play() }}
    >
      <div className="note pointer-events-auto relative flex animate-note-in items-center gap-3 overflow-visible py-2.5 pr-2.5 pl-2 phone-l:gap-2 phone-l:py-1 phone-l:pr-1.5" data-tone="good" style={{ ['--tilt' as string]: '-0.6deg' }}>
        {/* gold ribbon headline across the tape */}
        <span aria-hidden className="banner banner-gold absolute -top-3 left-14 text-[10px] font-extrabold tracking-[0.18em] uppercase phone-l:hidden">{t('social.friendMoment')}</span>
        {/* rosette with the solver's cameo (friends who helped peek out behind) */}
        <span data-rosette className="relative grid shrink-0 place-items-center">
          <span aria-hidden className="absolute -inset-1.5 rounded-full opacity-90 [background:repeating-conic-gradient(var(--ribbon)_0_14deg,var(--ribbon-2)_14deg_28deg)] [mask:radial-gradient(circle,transparent_55%,#000_56%)] phone-l:-inset-1" />
          {solve.names.slice(1, 3).map((n, i) => {
            const m = members.find((x) => x.username === n)
            return <span key={n} aria-hidden className="absolute top-1/2 -translate-y-1/2" style={{ left: `${-14 - i * 10}px`, zIndex: -1 - i }}><Portrait look={playerLook(n, m?.avatar)} size={28} ring={false} className="phone-l:size-5! phone-l:[&>svg]:size-full" /></span>
          })}
          <Portrait look={playerLook(solve.names[0]!, lead?.avatar)} size={46} className="phone-l:size-8! phone-l:[&>svg]:size-full" />
          <span aria-hidden className="absolute -right-2 -bottom-1 text-lg leading-none drop-shadow phone-l:text-sm">{solve.emoji}</span>
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-display text-[17px] leading-tight phone-l:text-[13px]">
            <b>{names(solve.names)}</b> {t('social.cracked')} <i>{solve.title}</i>! <span aria-hidden>🎉</span>
          </div>
          <div className="text-[11px] opacity-75 phone-l:hidden">{cheered ? t('social.cheerOnWay') : t('social.sendWarmth')}</div>
        </div>
        <Button
          size="sm"
          variant={cheered ? 'secondary' : 'primary'}
          sound={null}
          disabled={cheered}
          onClick={(e) => cheer(e.currentTarget)}
          aria-label={cheered ? t('social.youCheeredFor', { names: names(solve.names) }) : t('social.cheerFor', { names: names(solve.names) })}
          icon={<span aria-hidden>{cheered ? '💛' : '🎉'}</span>}
          className="shrink-0 phone-l:px-2"
        >
          {cheered ? t('social.cheered') : t('social.cheerBtn')}
        </Button>
        <button type="button" aria-label={t('social.dismiss')} onClick={() => { sfx.play('pop', { volume: 0.4 }); dismiss() }} className="grid size-6 shrink-0 place-items-center rounded-full text-sm opacity-60 hover:bg-black/10 hover:opacity-100">×</button>
        {/* how long the note stays pinned */}
        <div aria-hidden className="absolute right-3 bottom-1 left-3 h-[2px] overflow-hidden rounded-full bg-black/10">
          <div ref={bar} className="h-full origin-left rounded-full bg-[var(--note-good)]" />
        </div>
      </div>
    </div>
  )
}
