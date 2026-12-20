'use client'
/**
 * Watches the room for the moments friends should *see*:
 *  - a friend solves a station          → FriendSolve ribbon (with Cheer!)
 *  - a cheer / wave shout in the chat   → hearts / a wave off the target's gift tag (+ a cheer for the target)
 *  - a friend arrives or comes back     → their gift tag swings in on its string with a jingle
 *  - the last vote of the evening lands → every voter's tag glows together
 *  - the meter crosses 25/50/75% of its win target → the garland banner
 * Uses only snapshot / patch data and ordinary chat lines (see shouts.ts) — no new protocol.
 */
import { useEffect } from 'react'
import { useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { parseShout, tagFx, floatHearts } from './shouts'
import { useSocial, socialId, announce } from './socialStore'
import { tNow } from '@/lib/i18n/client'

const KIND_EMOJI: Record<string, string> = { cipher: '🔐', riddle: '❓', sequence: '🔔', rhythm: '🥁', hidden: '🔍', match: '🧤', sort: '📚', catch: '🧺', dig: '⛏️', route: '🧊', quiz: '📜', fib: '🤥', sketch: '🎨', pitch: '🗣️', count: '🔢', mix: '🧪', maze: '🌲' }
const FRESH_SOLVE_MS = 120_000
const FRESH_CHAT_MS = 15_000
const MILESTONES = [
  { frac: 0.25 as const, text: 'A quarter of the way, together!' },
  { frac: 0.5 as const, text: 'Halfway there, together!' },
  { frac: 0.75 as const, text: 'Three quarters lit — almost there!' },
]
/** milestones already celebrated this session (room:frac), so a dip and re-rise doesn't repeat the banner */
const celebrated = new Set<string>()
/** shouts already played (`u|at|text`): a reconnect clears + replays chat as new objects, which must not cheer twice */
const shoutsSeen = new Set<string>()

function jingle() {
  sfx.note(4, 'bells', 0.18)
  setTimeout(() => sfx.note(7, 'bells', 0.3), 130)
}

export function useFriendMoments() {
  useEffect(() => useGame.subscribe((s, p) => {
    const room = s.room
    const prev = p.room
    if (!room || !prev || room.code !== prev.code) return // first snapshot = baseline, never a "moment"
    const meName = room.you.username
    const now = Date.now()

    // ── a friend cracked a station ──
    if (room.activities !== prev.activities) {
      for (const id in room.activities) {
        const st = room.activities[id]
        if (st?.status !== 'done' || prev.activities[id]?.status === 'done') continue
        if (st.at && Math.abs(now - st.at) > FRESH_SOLVE_MS) continue
        const names = st.by.length ? st.by : st.submitter ? [st.submitter] : []
        if (!names.length || names.includes(meName) || st.submitter === meName) continue // our own win has its own fanfare
        // the submitter leads the credit line
        const ordered = st.submitter && names.includes(st.submitter) ? [st.submitter, ...names.filter((n) => n !== st.submitter)] : names
        let title = 'a station', emoji = '✨'
        for (const d of room.way.days) {
          const a = d.activities.find((x) => x.id === id)
          if (a) { title = a.title; emoji = KIND_EMOJI[a.kind] ?? '✨'; break }
        }
        useSocial.setState({ solve: { id: socialId(), names: ordered, title, emoji } })
        setTimeout(() => ordered.forEach((n) => tagFx(n, 'glow')), 60)
      }
    }

    // ── a friend arrived / came back online ──
    if (room.members !== prev.members) {
      let rang = false
      for (const m of room.members) {
        if (m.username === meName || !m.online) continue
        const was = prev.members.find((x) => x.userId === m.userId)
        if (was?.online) continue
        // the tag may only exist after this commit
        setTimeout(() => tagFx(m.username, 'swing'), 90)
        if (!rang) { jingle(); rang = true }
        announce(was ? `${m.username} is back` : `${m.username} joined the group`)
      }
    }

    // ── every voice is in ──
    if (room.phase === 'vote' && room.votes !== prev.votes) {
      const dk = String(room.day)
      const v = room.votes[dk] ?? {}
      const pv = prev.votes[dk] ?? {}
      const n = Object.keys(v).length
      const pn = Object.keys(pv).length
      const online = room.members.filter((m) => m.online).length || room.members.length
      if (n > pn && n >= online && pn < online) {
        const voters = Object.keys(v)
        setTimeout(() => voters.forEach((u) => tagFx(u, 'glow')), 40) // all at once: they light together
        sfx.cheer('small', { volume: 0.6 })
        announce('Everyone has voted — the bonfire roars!')
      }
    }

    // ── the meter passes a quarter mark ──
    if (room.meter > prev.meter && room.status === 'playing') {
      const winAt = room.way.meter.winAt || 100
      let hit: (typeof MILESTONES)[number] | null = null
      for (const ms of MILESTONES) {
        const th = winAt * ms.frac
        const key = `${room.code}:${ms.frac}`
        if (prev.meter < th && room.meter >= th && !celebrated.has(key)) { celebrated.add(key); hit = ms }
      }
      if (hit) {
        useSocial.setState({ milestone: { id: socialId(), frac: hit.frac, text: hit.text } })
        announce(`${room.way.meter.name}: ${hit.text}`)
      }
    }

    // ── cheer / wave shouts ──
    if (s.chat !== p.chat && s.chat.length) {
      const seen = new Set(p.chat)
      const names = room.members.map((m) => m.username)
      for (const m of s.chat) {
        if (seen.has(m) || now - m.at > FRESH_CHAT_MS) continue
        const sh = parseShout(m.text, names)
        if (!sh) continue
        const sk = `${m.u}|${m.at}|${m.text}`
        if (shoutsSeen.has(sk)) continue
        shoutsSeen.add(sk)
        if (shoutsSeen.size > 300) { const first = shoutsSeen.values().next().value; if (first !== undefined) shoutsSeen.delete(first) }
        const forMe = sh.targets.includes(meName)
        for (const t of sh.targets) {
          const shown = tagFx(t, sh.kind === 'cheer' ? 'hearts' : 'wave')
          if (t === meName && !shown && typeof window !== 'undefined') {
            floatHearts({ x: window.innerWidth / 2, y: window.innerHeight * 0.3 }, sh.kind === 'cheer' ? ['💖', '❤️', '💛'] : ['👋', '✦'], 7)
          }
        }
        if (m.u === meName) continue // our own button already sparkled
        if (forMe) {
          const g = useGame.getState()
          if (sh.kind === 'cheer') { sfx.cheer('small', { volume: 0.85 }); g.toast(tNow('toast.friend.cheer', { name: m.u }), 'good') }
          else { sfx.play('chime', { volume: 0.55 }); g.toast(tNow('toast.friend.wave', { name: m.u }), 'info') }
        } else if (sh.kind === 'cheer') {
          sfx.cheer('small', { volume: 0.3 }) // the rest of the village claps along, softly
        }
      }
    }
  }), [])
}
