'use client'
/**
 * The between-days clock: who's looking at what (the "Previously…" recap owns the screen before the
 * "Until tomorrow" card may open), plus the little per-device memories that make returning feel personal
 * (when you were last here, which day you last saw, notes you've already read). All localStorage access is
 * wrapped — private mode just means a slightly more forgetful village.
 */
import { create } from 'zustand'

type DailyState = {
  /** the "Previously, in <tale>…" recap is on screen (the waiting card holds back) */
  recapOpen: boolean
  /** the full "Until tomorrow" card is unfolded */
  cardOpen: boolean
  /**
   * `${code}:${day}` once the personal "Previously…" recap has told this day's story on this device: the
   * day's scroll (DayIntro) then drops its own "Previously…" block, so nobody reads two recaps back to back.
   */
  recapDay: string | null
}
export const useDaily = create<DailyState>(() => ({ recapOpen: false, cardOpen: false, recapDay: null }))

const HOUR = 3600 * 1000
/** Gone longer than this → the recap greets you even on the same day. */
export const AWAY_MS = 6 * HOUR
export const DAY_MS = 24 * HOUR

const get = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const set = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* private mode */ } }

// ───────────── last seen ─────────────
export type Seen = { at: number; day: number; phase: string }
const seenKey = (code: string) => `fb.daily.seen.${code}`
export function loadSeen(code: string): Seen | null {
  const raw = get(seenKey(code))
  if (!raw) return null
  try { const s = JSON.parse(raw) as Seen; return Number.isFinite(s.at) && Number.isFinite(s.day) ? s : null } catch { return null }
}
export function saveSeen(code: string, s: Seen) { set(seenKey(code), JSON.stringify(s)) }

// ───────────── the waiting card auto-opens once per evening ─────────────
const cardKey = (code: string, day: number) => `fb.daily.card.${code}.${day}`
export function cardAutoOpened(code: string, day: number) { return get(cardKey(code, day)) === '1' }
export function markCardAutoOpened(code: string, day: number) { set(cardKey(code, day), '1') }

// ───────────── nudge cooldown ("ring the bell for the host") ─────────────
const bellKey = (code: string) => `fb.daily.bell.${code}`
export function bellReadyIn(code: string) { return Math.max(0, Number(get(bellKey(code)) ?? 0) + 90_000 - Date.now()) }
export function markBell(code: string) { set(bellKey(code), String(Date.now())) }

/** "14 hours", "2 days", "40 minutes" — for "you've been away…" */
export function humanGap(ms: number) {
  const m = Math.round(ms / 60000)
  if (m < 90) return `${Math.max(1, m)} minute${m === 1 ? '' : 's'}`
  const h = Math.round(ms / HOUR)
  if (h < 36) return `${h} hour${h === 1 ? '' : 's'}`
  const d = Math.round(ms / DAY_MS)
  return `${d} day${d === 1 ? '' : 's'}`
}
