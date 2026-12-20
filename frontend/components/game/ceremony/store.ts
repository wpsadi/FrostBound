'use client'
/**
 * The evening ceremony's own little clock: which full-screen moment is playing (vote reveal → page turn),
 * whether the story cutscene underneath must wait for it, and the per-day baseline used by the keepsake
 * ("what did WE do today?"). Selectors on this store return primitives / existing objects only.
 */
import { create } from 'zustand'
import { useGame } from '@/lib/store'
import type { PlayerStats } from '@/lib/game/protocol'

export type RevealStage = {
  kind: 'reveal'
  key: string
  day: number
  optionId: string
  /** username → optionId, frozen at the moment the vote closed */
  votes: Record<string, string>
  meterDelta: number
}
export type PageTurnStage = { kind: 'pageturn'; key: string; from: number; to: number }
/** a story page arrived before its phase patch — keep it back for a moment so it never flashes under the ceremony */
export type PendingStage = { kind: 'pending'; key: string }
/** the finale's Trickster unmask (the ending page waits behind it) */
export type UnmaskStage = { kind: 'unmask'; key: string; u: string; caught: boolean; line: string; tells: string[] }
export type Stage = RevealStage | PageTurnStage | PendingStage | UnmaskStage

type CeremonyState = {
  stage: Stage | null
  mounted: boolean
  /** world hook: the village spins this avatar and pops its mask off (world2d/unmask.ts reads it) */
  unmask: { u: string; at: number } | null
}

export const useCeremony = create<CeremonyState>(() => ({ stage: null, mounted: false, unmask: null }))

let pendingTimer: ReturnType<typeof setTimeout> | null = null

export function setStage(stage: Stage | null) {
  if (pendingTimer) { clearTimeout(pendingTimer); pendingTimer = null }
  useCeremony.setState({ stage })
  if (stage?.kind === 'pending') {
    // safety net: if the phase patch never comes (dropped socket), let the story through after 2.5 s
    pendingTimer = setTimeout(() => { if (useCeremony.getState().stage === stage) useCeremony.setState({ stage: null }) }, 2500)
  }
}

/** End a stage and hand the floor back to the story page, re-arming its typewriter (and the AI rewrite window). */
export function releaseStage() {
  setStage(null)
  const cs = useGame.getState().cutscenes
  if (cs[0]) useGame.setState({ cutscenes: [{ ...cs[0], headAt: Date.now() }, ...cs.slice(1)] })
}

/** True while a ceremony owns the screen: Cutscene.tsx waits (renders nothing, doesn't type). */
export function useCutsceneHeld() {
  return useCeremony((s) => s.stage !== null)
}

// ───────────── per-day baseline (stats / meter / tokens at the start of the day) ─────────────

export type DayBaseline = { stats: Record<string, PlayerStats>; meter: number; tokens: number; at: number }
const bkey = (code: string, day: number) => `fb.ceremony.base.${code}.${day}`

export function saveBaseline(code: string, day: number, b: DayBaseline) {
  try { if (!localStorage.getItem(bkey(code, day))) localStorage.setItem(bkey(code, day), JSON.stringify(b)) } catch { /* private mode */ }
}
export function loadBaseline(code: string, day: number): DayBaseline | null {
  try {
    const raw = localStorage.getItem(bkey(code, day))
    return raw ? (JSON.parse(raw) as DayBaseline) : null
  } catch { return null }
}

const kkey = (code: string, day: number) => `fb.ceremony.keepsake.${code}.${day}`
export function keepsakeSeen(code: string, day: number) {
  try { return localStorage.getItem(kkey(code, day)) === '1' } catch { return false }
}
export function markKeepsakeSeen(code: string, day: number) {
  try { localStorage.setItem(kkey(code, day), '1') } catch { /* private mode */ }
}

const akey = (code: string, day: number) => `fb.ceremony.vote.${code}.${day}`
/** in-memory fallback so the claim still holds when localStorage throws (private mode / blocked storage) */
const claimedVoteAutoOpen = new Set<string>()
/** auto-open the bonfire once per day per device */
export function claimVoteAutoOpen(code: string, day: number) {
  const k = akey(code, day)
  try {
    if (localStorage.getItem(k)) return false
    localStorage.setItem(k, '1')
    claimedVoteAutoOpen.add(k)
    return true
  } catch {
    if (claimedVoteAutoOpen.has(k)) return false
    claimedVoteAutoOpen.add(k)
    return true
  }
}

/** ballot letters + each option's own flame colour (shared by the panel, the reveal and the keepsake) */
export const OPTION_LETTERS = ['A', 'B', 'C', 'D']
export const OPTION_HUES = ['#ffb347', '#ff6f7d', '#6fd3a8', '#8fb6ff']
export const OPTION_HUES_SPOOKY = ['#7ff0dc', '#c59bff', '#ffcf7a', '#ff8fb8']
