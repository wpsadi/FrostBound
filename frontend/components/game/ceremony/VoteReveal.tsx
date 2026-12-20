'use client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { burst } from '@/components/ui/burst'
import { prefersReducedMotion } from '@/components/ui/a11y'
import { Bonfire, Lantern, arcPositions, friendColor } from './Bonfire'
import { ceremonySfx } from './audio'
import { OPTION_HUES, OPTION_HUES_SPOOKY, OPTION_LETTERS, releaseStage, type RevealStage } from './store'
import { useT } from '@/lib/i18n/client'
import { richT } from '@/lib/i18n/rich'

type Step = 'gather' | 'count' | 'hush' | 'flare'

/**
 * "The embers decide": the moment the vote closes, the whole screen becomes the bonfire circle.
 * One by one each friend's lantern sends a spark across the fire to the ballot they chose (a rising pluck as
 * each lands and the tally ticks up), the fire draws in for a heartbeat… then the winning ballot flares,
 * embers storm upward and a warm chord rings out. Click / Enter skips ahead; the twist page follows.
 */
export function VoteReveal({ stage }: { stage: RevealStage }) {
  const room = useGame((s) => s.room)
  const t = useT()
  const reduced = useMemo(() => prefersReducedMotion(), [])
  const day = room?.way.days[stage.day - 1]
  const options = useMemo(() => day?.vote.options ?? [], [day])
  const spooky = room?.way.theme === 'dark'
  const hues = spooky ? OPTION_HUES_SPOOKY : OPTION_HUES
  const members = useMemo(() => room?.members ?? [], [room?.members])
  const winIdx = Math.max(0, options.findIndex((o) => o.id === stage.optionId))

  // voters in circle order (friends who left mid-vote still count, at the end of the circle)
  const voters = useMemo(() => {
    const known = members.filter((m) => stage.votes[m.username]).map((m) => ({ u: m.username, color: friendColor(m.avatar.body) }))
    const extra = Object.keys(stage.votes).filter((u) => !members.some((m) => m.username === u)).map((u) => ({ u, color: '#ffd68a' }))
    return [...known, ...extra]
  }, [members, stage.votes])

  const circle: { username: string; avatar: { body: string } }[] = members.length ? members : voters.map((v) => ({ username: v.u, avatar: { body: v.color } }))
  const lanternPos = arcPositions(circle.length, 192, 348, 50, 46, 40, 31)
  const n = Math.max(1, options.length)
  const cardW = Math.min(30, 94 / n)
  const cardX = (i: number) => 50 + (i - (n - 1) / 2) * cardW
  const CARD_Y = 82

  const [step, setStep] = useState<Step>('gather')
  const [landed, setLanded] = useState(reduced ? voters.length : 0)
  const [launched, setLaunched] = useState(0)
  const [bump, setBump] = useState<number | null>(null)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const flared = useRef(false)
  const winCard = useRef<HTMLDivElement>(null)
  const later = (ms: number, f: () => void) => { timers.current.push(setTimeout(f, ms)) }

  const finished = useRef(false)
  const finish = useCallback(() => {
    if (finished.current) return
    finished.current = true
    sfx.play('close')
    releaseStage()
  }, [])

  const flare = useCallback(() => {
    if (flared.current) return
    flared.current = true
    timers.current.forEach(clearTimeout)
    timers.current.length = 0 // same array: the unmount cleanup still sees later timers
    setLanded(voters.length)
    setLaunched(voters.length)
    setStep('flare')
    sfx.duck(3600)
    ceremonySfx.warmChord(spooky)
    timers.current.push(setTimeout(() => sfx.cheer('medium'), 350))
    requestAnimationFrame(() => {
      burst(winCard.current, { glyphs: spooky ? ['✦', '☾', '✧', '❅'] : ['✦', '★', '✧', '❄'], count: 16, spread: 90, size: 18, colors: [hues[winIdx % hues.length]!, '#fff7e0', '#ffd68a'] })
    })
    timers.current.push(setTimeout(finish, reduced ? 3600 : 4200))
  }, [voters.length, spooky, hues, winIdx, finish, reduced])

  // the choreography
  useEffect(() => {
    const t0 = reduced ? 300 : 900
    if (reduced || !voters.length) {
      later(t0, () => setStep('hush'))
      later(t0 + 150, () => { ceremonySfx.heartbeat(); ceremonySfx.hush() })
      later(t0 + (reduced ? 700 : 1300), flare)
    } else {
      const gap = Math.min(520, 2600 / voters.length)
      later(t0 - 300, () => setStep('count'))
      voters.forEach((_, k) => {
        later(t0 + k * gap, () => setLaunched(k + 1))
        later(t0 + k * gap + 800, () => {
          setLanded(k + 1)
          setBump(k)
          ceremonySfx.emberLand(k)
        })
      })
      const end = t0 + (voters.length - 1) * gap + 800
      later(end + 450, () => { setStep('hush'); ceremonySfx.hush() })
      later(end + 700, () => ceremonySfx.heartbeat())
      later(end + 1700, flare)
    }
    const t = timers.current
    return () => t.forEach(clearTimeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const skip = useCallback(() => { if (flared.current) finish(); else flare() }, [finish, flare])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Escape') return
      // typing in chat: leave the keys alone
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      // capture phase + stop: the chat box / world snowball never see this key
      e.preventDefault(); e.stopImmediatePropagation(); skip()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [skip])

  if (!room || !day) return null
  const tallies = options.map((o) => voters.slice(0, landed).filter((v) => stage.votes[v.u] === o.id).length)
  const finalTallies = options.map((o) => voters.filter((v) => stage.votes[v.u] === o.id).length)
  const tie = finalTallies.filter((c) => c === finalTallies[winIdx]).length > 1
  const winner = options[winIdx]
  const choosers = voters.filter((v) => stage.votes[v.u] === stage.optionId).map((v) => v.u)
  const meterName = room.way.meter.name

  return (
    <div role="dialog" aria-modal="true" aria-label={t('ceremony.voteReveal.aria', { day: stage.day })} className="fbc-veil absolute inset-0 z-[55] flex cursor-pointer items-center justify-center overflow-hidden" onClick={skip}>
      {/* a few stars over the circle */}
      {!reduced && Array.from({ length: 18 }, (_, i) => (
        <span key={i} aria-hidden className="fbc-star" style={{ left: `${(i * 53) % 100}%`, top: `${(i * 31) % 38}%`, ['--d' as string]: `${2 + (i % 5) * 0.6}s`, ['--dl' as string]: `${-(i % 7) * 0.4}s` }} />
      ))}
      <div className="fbc-stage">
        <p className="fbc-at absolute w-full text-center font-display text-[clamp(1rem,3.2vw,2rem)] leading-tight" style={{ left: '50%', top: '4%' }}>
          <span className="gilded fbc-rise inline-block">{t(step === 'flare' ? 'ceremony.voteReveal.headingDecided' : 'ceremony.voteReveal.headingDeciding', { day: stage.day })}</span>
        </p>

        <div className="fbc-at absolute" style={{ left: '50%', top: '48%' }}>
          <Bonfire size="clamp(64px, 17cqw, 170px)" dim={step === 'hush'} flare={step === 'flare'} embers={reduced ? 0 : 10} />
        </div>
        {step === 'flare' && !reduced && <div aria-hidden className="fbc-flash" />}
        {step === 'flare' && !reduced && Array.from({ length: 26 }, (_, i) => (
          <span key={i} aria-hidden className="fbc-ember" data-once="true"
            style={{ left: `${44 + ((i * 17) % 13)}%`, bottom: '46%', ['--dx' as string]: `${((i * 61) % 180) - 90}px`, ['--rise' as string]: `${160 + ((i * 37) % 220)}px`, ['--d' as string]: `${1.4 + ((i * 7) % 9) / 6}s`, ['--dl' as string]: `${(i % 6) * 0.07}s`, width: i % 3 ? 4 : 6, height: i % 3 ? 4 : 6 }} />
        ))}

        {/* the circle of friends */}
        {circle.map((m, i) => {
          const p = lanternPos[i]!
          const choice = stage.votes[m.username]
          const k = voters.findIndex((v) => v.u === m.username)
          const sent = k >= 0 && k < launched
          return (
            <div key={m.username} className="fbc-at absolute flex flex-col items-center gap-0.5" style={{ left: `${p.x}%`, top: `${p.y}%` }}>
              <Lantern size={30} color={friendColor(m.avatar.body)} lit={!!choice} mark={choice && (sent || reduced) ? OPTION_LETTERS[options.findIndex((o) => o.id === choice)] : m.username[0]?.toUpperCase()} fresh={sent && k === launched - 1} sway={i * 0.6} />
              <span className="fbc-name max-sm:text-[9px] phone-l:text-[9px]" data-me={m.username === room.you.username}>{m.username}</span>
            </div>
          )
        })}

        {/* sparks in flight: lantern → ballot */}
        {!reduced && step !== 'flare' && voters.slice(0, launched).map((v, k) => {
          if (k < landed) return null
          const ci = circle.findIndex((m) => m.username === v.u)
          const from = lanternPos[ci] ?? { x: 50, y: 20 }
          const oi = Math.max(0, options.findIndex((o) => o.id === stage.votes[v.u]))
          const to = { x: cardX(oi), y: CARD_Y - 6 }
          return (
            <span key={v.u} aria-hidden className="fbc-spark"
              style={{ ['--c' as string]: v.color, ['--x0' as string]: `${from.x}%`, ['--y0' as string]: `${from.y}%`, ['--x1' as string]: `${to.x}%`, ['--y1' as string]: `${to.y}%`, ['--ym' as string]: `${Math.min(from.y, 40) - 8}%` }} />
          )
        })}

        {/* the ballots */}
        {options.map((o, i) => {
          const hue = hues[i % hues.length]!
          const win = step === 'flare' && i === winIdx
          const lose = step === 'flare' && i !== winIdx
          return (
            <div key={o.id} ref={i === winIdx ? winCard : undefined}
              className="fbc-at absolute fbc-card paper flex flex-col items-center justify-center gap-1 px-2 py-2 text-center sm:px-3"
              data-win={win} data-lose={lose} data-bump={bump !== null && stage.votes[voters[bump]?.u ?? ''] === o.id && step === 'count'}
              style={{ left: `${cardX(i)}%`, top: `${CARD_Y}%`, width: `${cardW - 2.5}%`, ['--hue' as string]: hue, rotate: `${i % 2 ? 0.8 : -0.8}deg` }}>
              {win && <span className="banner banner-gold text-[10px] font-extrabold tracking-wider uppercase max-sm:text-[8px]">{t('ceremony.villageChose')}</span>}
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full font-display text-sm font-bold text-[#2a1606] max-sm:size-5 max-sm:text-xs" style={{ background: hue }}>{OPTION_LETTERS[i]}</span>
                <span className="fbc-tally fbc-tick text-xs" style={{ ['--hue' as string]: hue }}>{tallies[i]}</span>
              </span>
              <span className="line-clamp-2 font-display text-[clamp(.7rem,1.7vw,1.05rem)] leading-tight">{o.label}</span>
            </div>
          )
        })}

        {step === 'flare' && winner && (
          <div className="fbc-at absolute flex w-[80%] flex-col items-center gap-1 text-center" style={{ left: '50%', top: '66%' }}>
            <p style={{ animationDelay: '.5s' }} className="fbc-rise font-display text-[clamp(.8rem,1.9vw,1.15rem)] text-frame-text">
              {choosers.length ? <>{richT(t, 'ceremony.voteReveal.litBy', { names: <b className="text-candle">{choosers.join(', ')}</b> })}</> : t('ceremony.voteReveal.noLanterns')}
              {tie && choosers.length ? <span className="opacity-80">{t('ceremony.voteReveal.tieBroken')}</span> : null}
              {stage.meterDelta ? <span className="ml-2 rounded-full bg-black/40 px-2 py-0.5 text-xs font-bold text-candle tabular-nums">{stage.meterDelta > 0 ? '+' : ''}{stage.meterDelta} {meterName}</span> : null}
              {room.consequences?.[String(stage.day)] ? <span className="ml-2 rounded-full bg-black/40 px-2 py-0.5 text-xs font-bold text-candle">🧭 Tomorrow: {room.consequences[String(stage.day)]!.effect}</span> : null}
            </p>
          </div>
        )}
      </div>

      <p aria-live="polite" className="sr-only">{step === 'flare' && winner ? t('ceremony.voteReveal.srChose', { choice: winner.label }) : t('ceremony.voteReveal.srCounting')}</p>
      <button type="button" onClick={(e) => { e.stopPropagation(); skip() }}
        className="absolute right-4 bottom-4 rounded-full bg-black/45 px-4 py-1.5 font-display text-sm text-frame-text opacity-80 hover:opacity-100 phone-l:right-[var(--fb-sr)] phone-l:bottom-[var(--fb-sb)] phone-l:py-1 phone-l:text-xs">
        {step === 'flare' ? t('ceremony.voteReveal.readOn') : t('ceremony.skip')}
      </button>
    </div>
  )
}
