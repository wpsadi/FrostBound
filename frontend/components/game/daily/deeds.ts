'use client'
/**
 * Turns the room's raw memory (activities stamped with day + submitter, the vote, the rolling log, the
 * per-day stat baselines the evening ceremony saves on this device) into short, personal, slightly cheeky
 * lines: "You cracked “The Frost Cipher” with Mira" · "Tom won the snowball fight (7 direct hits)".
 * Pure functions — no React — so both the waiting card and the return recap share one voice.
 */
import type { LogEntry, PlayerStats } from '@/lib/game/protocol'
import type { RoomState } from '../hud/story/cast'
import { loadBaseline } from '../ceremony/store'

export type Deed = { icon: string; text: string; who: string[]; mine: boolean; kind: 'station' | 'fail' | 'vote' | 'snow' | 'ability' | 'decor' | 'oracle' | 'prank' }

const VERB: Record<string, string> = {
  cipher: 'cracked', riddle: 'solved', sequence: 'rang out', rhythm: 'drummed through', hidden: 'found everything in',
  match: 'paired up', sort: 'sorted out', catch: 'caught everything at', dig: 'dug up', route: 'charted', quiz: 'aced',
  fib: 'saw through', sketch: 'sketched', pitch: 'sang through', count: 'counted', mix: 'stirred up', maze: 'found the way through',
}
const ICON: Record<string, string> = {
  cipher: '🔐', riddle: '❓', sequence: '🔔', rhythm: '🥁', hidden: '🔎', match: '🃏', sort: '📚', catch: '🧺',
  dig: '⛏️', route: '🗺️', quiz: '📜', fib: '🤥', sketch: '✏️', pitch: '🎤', count: '🔢', mix: '🥣', maze: '🌀',
}
const FAIL_QUIPS = [
  'was being difficult',
  'will be hearing from us',
  'lives to puzzle another day',
  'won this round. Ish.',
]

/** "You", "you and Mira", "Mira, Tom and Ada" */
export function names(list: string[], me: string, capital = true): string {
  const uniq = [...new Set(list)]
  const mineFirst = uniq.includes(me) ? [me, ...uniq.filter((u) => u !== me)] : uniq
  const shown = mineFirst.map((u, i) => (u === me ? (i === 0 && capital ? 'You' : 'you') : u))
  if (shown.length <= 1) return shown[0] ?? 'Someone'
  if (shown.length > 3) return `${shown.slice(0, 2).join(', ')} and ${shown.length - 2} others`
  return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`
}

/** Add a full stop unless the line already ends in one (or a ! ? …). */
export const fullStop = (t: string) => (/[.!?…]$/u.test(t) ? t : `${t}.`)

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Which tale-day each log line belongs to, using the "begins" / "☀️ Day N dawns" markers. */
export function logByDay(log: LogEntry[], currentDay: number): Map<number, LogEntry[]> {
  const out = new Map<number, LogEntry[]>()
  // walk backwards from "now" so a truncated log (server keeps the last 60) still lands on the right days
  let day = currentDay
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i]!
    const arr = out.get(day) ?? []
    arr.unshift(e)
    out.set(day, arr)
    const dawn = /^☀️ Day (\d+) dawns/u.exec(e.text)
    if (dawn) day = Math.max(1, Number(dawn[1]) - 1)
  }
  return out
}

function statDelta(code: string, day: number, currentDay: number, now: Record<string, PlayerStats> | undefined, key: keyof PlayerStats) {
  const a = loadBaseline(code, day)
  if (!a) return null
  const bStats = day >= currentDay ? now : loadBaseline(code, day + 1)?.stats
  if (!bStats) return null
  const out: Record<string, number> = {}
  for (const [u, st] of Object.entries(bStats)) out[u] = Math.max(0, (st[key] ?? 0) - (a.stats[u]?.[key] ?? 0))
  return out
}

/** Everything worth remembering about one tale-day, personalised for `me`. */
export function deedsForDay(room: RoomState, day: number, me: string): Deed[] {
  const d = room.way.days[day - 1]
  if (!d) return []
  const out: Deed[] = []

  // stations
  d.activities.forEach((a, i) => {
    const st = room.activities[a.id]
    if (!st) return
    if (st.status === 'done') {
      const who = st.submitter ? [st.submitter, ...st.by.filter((u) => u !== st.submitter)] : st.by
      const mine = who.includes(me)
      const verb = VERB[a.kind] ?? 'conquered'
      const lead = mine ? 'You' : who[0] ?? 'The group'
      const rest = who.filter((u) => u !== (mine ? me : who[0]))
      const text = who.length
        ? `${lead} ${verb} “${a.title}”${rest.length ? ` with ${names(rest, me, false)}` : ''}`
        : `The group ${verb} “${a.title}” together`
      out.push({ icon: ICON[a.kind] ?? '✨', text, who, mine, kind: 'station' })
    } else if (st.status === 'failed') {
      out.push({ icon: '❄️', text: `“${a.title}” ${FAIL_QUIPS[(day + i) % FAIL_QUIPS.length]}${st.attempts ? ` (${st.attempts} tr${st.attempts === 1 ? 'y' : 'ies'})` : ''}`, who: [], mine: false, kind: 'fail' })
    }
  })

  // the evening vote's mark on the next day
  const cq = room.consequences?.[String(day)]
  if (cq) out.push({ icon: '🧭', text: `The group chose “${cq.label}”: ${cq.effect} the next morning`, who: [], mine: false, kind: 'vote' })

  // the snowball war (only when this device saw the day begin, so the numbers are honest)
  const hits = statDelta(room.code, day, room.day, room.stats, 'hits')
  if (hits) {
    const [top, second] = Object.entries(hits).sort((x, y) => y[1] - x[1])
    if (top && top[1] > 0) {
      if (second && second[1] === top[1]) out.push({ icon: '☃️', text: `${names([top[0], second[0]], me)} drew the snowball war (${top[1]} hits each)`, who: [top[0], second[0]], mine: top[0] === me || second[0] === me, kind: 'snow' })
      else if (top[0] === me) out.push({ icon: '☃️', text: `You won the snowball fight: ${top[1]} hit${top[1] === 1 ? '' : 's'}. Menace.`, who: [me], mine: true, kind: 'snow' })
      else out.push({ icon: '☃️', text: `${top[0]} won the snowball fight (${top[1]} hit${top[1] === 1 ? '' : 's'})`, who: [top[0]], mine: false, kind: 'snow' })
    }
  }

  // abilities, the Oracle, decorations, mischief — from the log
  const log = logByDay(room.log, room.day).get(day) ?? []
  let decor = 0
  for (const e of log) {
    const by = e.by
    if (e.kind === 'ability' && by) {
      const t = e.text.replace(new RegExp(`^${esc(by)} \\([^)]*\\) `), '').replace(/ \+\d+ .*$/, '')
      out.push({ icon: '🪄', text: `${by === me ? 'You' : by} ${t}`, who: [by], mine: by === me, kind: 'ability' })
    } else if (e.kind === 'ai' && by && /Snow Oracle/.test(e.text)) {
      const about = /about "([^"]+)"/.exec(e.text)?.[1]
      out.push({ icon: '🔮', text: `${by === me ? 'You' : by} asked the Oracle${about ? ` on “${about}”` : ''}`, who: [by], mine: by === me, kind: 'oracle' })
    } else if (e.kind === 'system' && by && e.text.startsWith('🎄')) {
      decor++
      if (decor <= 2) {
        const t = e.text.replace(/^🎄\s*/u, '').replace(/\s*\(\d+ decorations? in the village\)\s*$/, '').replace(new RegExp(`^${esc(by)} `), '')
        out.push({ icon: '🎄', text: `${by === me ? 'You' : by} ${t}`, who: [by], mine: by === me, kind: 'decor' })
      }
    } else if (e.kind === 'prank') {
      out.push({ icon: '🤫', text: `Mischief: ${e.text.replace(/^Mischief afoot! /, '')}`, who: [], mine: false, kind: 'prank' })
    }
  }
  if (decor > 2) out.push({ icon: '🎀', text: `…and ${decor - 2} more decoration${decor - 2 === 1 ? '' : 's'} went up`, who: [], mine: false, kind: 'decor' })

  // the bonfire
  const result = room.voteResults[String(day)]
  const opt = d.vote.options.find((o) => o.id === result?.optionId)
  if (opt) {
    const votes = room.votes[String(day)] ?? {}
    const mine = votes[me]
    const withMe = Object.keys(votes).filter((u) => votes[u] === opt.id && u !== me)
    let text: string
    if (mine === opt.id) text = withMe.length ? `You and ${names(withMe, me, false)} carried the vote: “${opt.label}”` : `Your lantern swung it: “${opt.label}”`
    else if (mine) text = `The bonfire chose “${opt.label}” (you held out for “${d.vote.options.find((o) => o.id === mine)?.label ?? 'the other path'}”)`
    else text = `The bonfire chose “${opt.label}”`
    out.push({ icon: '🔥', text, who: mine ? [me, ...withMe] : withMe, mine: !!mine, kind: 'vote' })
  }
  return out
}

/** The storybook's first couple of sentences for a day (the AI chronicle), or the vote outcome as a fallback. */
export function chapterLine(room: RoomState, day: number, sentences = 2): string | null {
  const text = room.chronicle.find((c) => c.day === day)?.text?.trim()
  if (text) {
    const s = text.match(/[^.!?…]+[.!?…]+["”’]?/gu)
    return (s ? s.slice(0, sentences).join(' ') : text).trim()
  }
  return room.voteResults[String(day)]?.outcome?.trim() || null
}

/** Cumulative bragging rights when there are no per-day baselines. */
export function snowballLeader(room: RoomState): { u: string; hits: number } | null {
  const top = Object.entries(room.stats ?? {}).sort((a, b) => (b[1].hits ?? 0) - (a[1].hits ?? 0))[0]
  return top && top[1].hits > 0 ? { u: top[0], hits: top[1].hits } : null
}
