'use client'
/**
 * Deeds tally. The server now keeps authoritative per-player stats (room.stats) — awards.ts prefers those
 * and this local tally is only the fallback for rooms/servers without them.
 * Legacy behaviour: snowballs thrown, chat lines, emotes.
 * Every client sees the same broadcasts, so each tallies them locally per room (localStorage),
 * deduped across reconnects (chat history is replayed on connect). Used for "Snowball Champion"
 * and "Heart of the Group". Purely best-effort: if storage is blocked the tallies are just empty.
 */
import { useEffect } from 'react'
import { useGame } from '@/lib/store'
import type { PlayerStats } from '@/lib/game/protocol'

export type Deeds = { v: 1; snow: Record<string, number>; chat: Record<string, number>; emote: Record<string, number>; seen: string[] }

const key = (code: string) => `fb:deeds:${code.toUpperCase()}`
const empty = (): Deeds => ({ v: 1, snow: {}, chat: {}, emote: {}, seen: [] })

export function loadDeeds(code: string): Deeds {
  try {
    const raw = localStorage.getItem(key(code))
    if (!raw) return empty()
    const d = JSON.parse(raw) as Partial<Deeds>
    return { v: 1, snow: d.snow ?? {}, chat: d.chat ?? {}, emote: d.emote ?? {}, seen: Array.isArray(d.seen) ? d.seen : [] }
  } catch {
    return empty()
  }
}

/** Server stats → the Deeds shape (so callers that only know Deeds keep working). */
export function deedsFromStats(stats: Record<string, PlayerStats>): Deeds {
  const d = empty()
  for (const [u, s] of Object.entries(stats)) { d.snow[u] = s?.snowballs ?? 0; d.chat[u] = s?.chats ?? 0; d.emote[u] = s?.emotes ?? 0 }
  return d
}

function saveDeeds(code: string, d: Deeds) {
  try { localStorage.setItem(key(code), JSON.stringify({ ...d, seen: d.seen.slice(-400) })) } catch { /* private mode */ }
}

/** Mount once inside the game (FinaleOverlay does): tallies deeds while the room is open. */
export function useDeedTracker() {
  useEffect(() => {
    let code: string | null = null
    let deeds: Deeds | null = null
    let seen = new Set<string>()
    let timer: ReturnType<typeof setTimeout> | null = null
    const flush = () => { timer = null; if (code && deeds) saveDeeds(code, { ...deeds, seen: [...seen] }) }
    const dirty = () => { if (!timer) timer = setTimeout(flush, 1200) }
    const bump = (m: Record<string, number>, u: string) => { m[u] = (m[u] ?? 0) + 1; dirty() }
    const ensure = (c: string | undefined) => {
      if (!c) return false
      if (c !== code) { if (timer) { clearTimeout(timer); flush() } code = c; deeds = loadDeeds(c); seen = new Set(deeds.seen) }
      return true
    }

    const unsub = useGame.subscribe((s, prev) => {
      if (s.room?.stats) return // the server counts for us
      if (!ensure(s.room?.code) || !deeds) return
      if (s.snowballs !== prev.snowballs) {
        const old = new Set(prev.snowballs.map((b) => b.id))
        for (const b of s.snowballs) if (!old.has(b.id)) bump(deeds.snow, b.u)
      }
      if (s.chat !== prev.chat) {
        for (const c of s.chat) {
          const k = `${c.u}|${c.at}`
          if (seen.has(k)) continue
          seen.add(k)
          bump(deeds.chat, c.u)
        }
      }
      if (s.emotes !== prev.emotes) {
        for (const [u, e] of Object.entries(s.emotes)) if (e && e.at !== prev.emotes[u]?.at) bump(deeds.emote, u)
      }
    })
    // count whatever chat is already on screen at mount
    const s0 = useGame.getState()
    const d0 = ensure(s0.room?.code) ? (deeds as Deeds | null) : null // `deeds` is assigned inside ensure(); TS can't see that
    if (d0) for (const c of s0.chat) { const k = `${c.u}|${c.at}`; if (!seen.has(k)) { seen.add(k); bump(d0.chat, c.u) } }
    return () => { unsub(); if (timer) { clearTimeout(timer); flush() } }
  }, [])
}
