'use client'
/**
 * "Leave a note for tomorrow". Notes are sent twice:
 *  - as a `{ t: 'note' }` message, which the server persists on the room (`room.notes`, max 3 per player per
 *    day / 30 per room) so they survive any amount of chatter;
 *  - as an ordinary chat line, so older clients still see them and the AI narrator's memory hears them.
 *
 * Wire format (one chat line, ≤ 280 chars server-side):   📌 Note for Day 3: bring the big torch
 *
 * Because the replay window is only 40 lines, every note this device has ever seen is also cached in
 * localStorage, so a chatty evening never buries the one note that mattered.
 */
import { useMemo } from 'react'
import { useGame } from '@/lib/store'
import { send } from '@/lib/net'

export const NOTE_MAX = 200
const NOTE_RX = /^📌 Note for Day (\d+): ([\s\S]+)$/u

export type Note = { day: number; text: string; by: string; at: number }

export function composeNote(forDay: number, text: string) {
  return `📌 Note for Day ${forDay}: ${text.replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX)}`
}
export function parseNote(m: { u: string; text: string; at: number }): Note | null {
  const r = NOTE_RX.exec(m.text)
  if (!r) return null
  return { day: Number(r[1]), text: r[2]!.trim(), by: m.u, at: m.at }
}

const cacheKey = (code: string) => `fb.daily.notes.${code}`
function loadCache(code: string): Note[] {
  try { const v = JSON.parse(localStorage.getItem(cacheKey(code)) ?? '[]'); return Array.isArray(v) ? (v as Note[]) : [] } catch { return [] }
}
function saveCache(code: string, notes: Note[]) {
  try { localStorage.setItem(cacheKey(code), JSON.stringify(notes.slice(-40))) } catch { /* private mode */ }
}
const same = (a: Note, b: Note) => a.by === b.by && a.text === b.text && a.day === b.day

/** Every note the group has pinned (server notes ∪ chat replay ∪ this device's cache), oldest first. */
export function useNotes(): Note[] {
  const code = useGame((s) => s.room?.code)
  const roomNotes = useGame((s) => s.room?.notes)
  const chat = useGame((s) => s.chat)
  return useMemo(() => {
    if (!code) return []
    const cached = loadCache(code)
    const live = chat.map(parseNote).filter((n): n is Note => !!n)
    const merged = [...cached]
    let changed = false
    for (const n of live) if (!merged.some((c) => same(c, n))) { merged.push(n); changed = true }
    merged.sort((a, b) => a.at - b.at)
    if (changed) saveCache(code, merged)
    // server-persisted notes are authoritative: drop chat/cache copies with the same author + text
    const server = (roomNotes ?? []).map((n) => ({ day: n.day, text: n.text, by: n.by, at: n.at }))
    if (!server.length) return merged
    const out = [...server, ...merged.filter((c) => !server.some((n) => n.by === c.by && n.text === c.text))]
    return out.sort((a, b) => a.at - b.at)
  }, [code, roomNotes, chat])
}

/** Pin a note for `forDay`. Returns false when there's nothing worth sending. */
export function pinNote(forDay: number, text: string) {
  const t = text.replace(/\s+/g, ' ').trim()
  if (!t) return false
  send({ t: 'note', text: t.slice(0, NOTE_MAX) }) // persisted on the room (survives the chat replay window)
  send({ t: 'chat', text: composeNote(forDay, t) }) // legacy channel: older clients + the narrator's memory
  return true
}
