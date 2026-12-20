'use client'
import { useEffect, useState } from 'react'
import { useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { CeremonyStyles } from './CeremonyStyles'
import { DayKeepsake } from './DayKeepsake'
import { PageTurn } from './PageTurn'
import { VoteReveal } from './VoteReveal'
import { Unmask } from './Unmask'
import { useDaily } from '../daily/store'
import { claimVoteAutoOpen, keepsakeSeen, saveBaseline, setStage, useCeremony } from './store'

type Prev = { code: string; day: number; phase: string; meter: number } | null
type GameState = ReturnType<typeof useGame.getState>

const baselined = new Set<string>()
function captureBaseline(s: GameState) {
  const r = s.room
  if (!r || r.status !== 'playing' || !r.stats || (r.phase !== 'intro' && r.phase !== 'activities')) return
  const k = `${r.code}:${r.day}`
  if (baselined.has(k)) return
  baselined.add(k)
  saveBaseline(r.code, r.day, { stats: r.stats, meter: r.meter, tokens: r.tokens, at: Date.now() })
}

/**
 * The emotional peak of each day, choreographed:
 *   vote opens   → the bonfire circle opens by itself once the "Evening Vote" page is read (once per day)
 *   vote closes  → <VoteReveal>: sparks fly lantern → ballot, a hush, the winner flares (twist page waits)
 *   twist read   → <DayKeepsake>: "Day N complete", what your group did; the host turns the page from it
 *   next day     → <PageTurn>: yesterday's page turns over onto the new chapter (dawn page waits)
 * Mount once inside the game (GameClient), next to <Cutscene />.
 */
export function EveningCeremony() {
  const stage = useCeremony((s) => s.stage)

  useEffect(() => {
    useCeremony.setState({ mounted: true })
    const init = useGame.getState()
    let prev: Prev = init.room ? { code: init.room.code, day: init.room.day, phase: init.room.phase, meter: init.room.meter } : null
    captureBaseline(init)

    const unsub = useGame.subscribe((s, p) => {
      const r = s.room
      if (!r) { prev = null; return }
      // advance `prev` first: the side effects below set store state, which re-enters this listener
      const was = prev
      prev = { code: r.code, day: r.day, phase: r.phase, meter: r.meter }
      captureBaseline(s)
      const cer = useCeremony.getState()

      // a story page that arrives a beat before its phase patch: hold it so it never flashes under the ceremony
      if (s.cutscenes.length > p.cutscenes.length && r.status === 'playing' && !cer.stage) {
        const cs = s.cutscenes[s.cutscenes.length - 1]!
        const twistEarly = r.phase === 'vote' && cs.title === `Day ${r.day} · The Twist`
        const dawnEarly = r.phase === 'twist' && r.day < 5 && cs.title.startsWith(`Day ${r.day + 1} ·`)
        const endingEarly = r.phase === 'finale' && r.tricksterEnabled && cs.title !== 'The Finale'
        if (twistEarly || dawnEarly || endingEarly) setStage({ kind: 'pending', key: `p${Date.now()}` })
      }

      if (was && was.code === r.code && r.status === 'playing') {
        if (was.phase === 'vote' && r.phase === 'twist' && was.day === r.day) {
          const result = r.voteResults[String(r.day)]
          if (result) {
            if (s.panel?.kind === 'vote') useGame.setState({ panel: null })
            // a still-unread "Evening Vote" page is moot now
            if (s.cutscenes.some((c) => c.title === 'Evening Vote')) useGame.setState({ cutscenes: s.cutscenes.filter((c) => c.title !== 'Evening Vote') })
            setStage({ kind: 'reveal', key: `r${r.code}${r.day}`, day: r.day, optionId: result.optionId, votes: { ...(r.votes[String(r.day)] ?? {}) }, meterDelta: r.meter - was.meter })
          } else if (cer.stage?.kind === 'pending') setStage(null)
        } else if (was.phase === 'twist' && r.phase === 'intro' && r.day === was.day + 1) {
          setStage({ kind: 'pageturn', key: `t${r.code}${r.day}`, from: was.day, to: r.day })
        } else if (cer.stage?.kind === 'pending' && was.phase !== r.phase) {
          setStage(null)
        }
      }

      // the curtain falls on a tale with a Trickster: the unmask plays before the ending page
      const res = r.result
      if (was && was.code === r.code && was.phase === 'finale' && r.status === 'finished' && res?.tricksterWas) {
        setStage({ kind: 'unmask', key: `u${r.code}`, u: res.tricksterWas, caught: !!res.caught, line: res.unmaskLine ?? `${res.tricksterWas} was ${r.way.trickster.name} all along!`, tells: res.tells ?? [] })
      }

      // the bonfire circle opens itself after the "Evening Vote" page (once per day on this device)
      if (r.status === 'playing' && r.phase === 'vote' && !s.cutscenes.length && !s.panel && !useCeremony.getState().stage && !useDaily.getState().recapOpen && claimVoteAutoOpen(r.code, r.day)) {
        sfx.play('open')
        useGame.getState().setPanel({ kind: 'vote' })
      }
    })
    return () => { unsub(); useCeremony.setState({ mounted: false, stage: null }) }
  }, [])

  return (
    <>
      <CeremonyStyles />
      {stage?.kind === 'reveal' && <VoteReveal key={stage.key} stage={stage} />}
      {stage?.kind === 'pageturn' && <PageTurn key={stage.key} stage={stage} />}
      {stage?.kind === 'unmask' && <Unmask key={stage.key} stage={stage} />}
      <KeepsakeGate />
    </>
  )
}

/** After the twist page is read: the day's keepsake card, once per day (re-shown on reload until tucked away). */
function KeepsakeGate() {
  const code = useGame((s) => s.room?.code)
  const day = useGame((s) => s.room?.day ?? 0)
  const show = useGame((s) => s.room?.status === 'playing' && s.room.phase === 'twist' && s.cutscenes.length === 0)
  const busy = useCeremony((s) => s.stage !== null)
  // a returning friend's "Previously…" / "While you slept…" page goes first: one page at a time
  const recap = useDaily((s) => s.recapOpen)
  const [closedFor, setClosedFor] = useState<string | null>(null)
  const key = `${code}:${day}`
  if (!show || busy || recap || !code || closedFor === key || keepsakeSeen(code, day)) return null
  return <DayKeepsake key={key} onClose={() => setClosedFor(key)} />
}
