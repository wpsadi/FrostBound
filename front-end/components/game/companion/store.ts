'use client'
/**
 * Companion UI state + the per-pet action feed.
 *
 *  - `openCompanionDialog()`  : opens the "Bring an AI companion" popup (needs <CompanionLayer/> mounted somewhere)
 *  - acts: subscribed to `companionBus` (lib/store.ts, fed by net.ts on `companion:act`); keeps the last 5 per pet
 *  - the companion card opens on the window event `fb:companion-card` {id} (dispatched by the world on tapping your pet).
 *
 * zustand v5: selectors here only ever return stored references (never fresh arrays/objects).
 */
import { create } from 'zustand'
import { api } from '@/lib/api'
import { companionBus } from '@/lib/store'
import type { CompanionAct, CompanionKind, CompanionStatus, PairResponse } from './types'

const MAX_ACTS = 5
export const NO_ACTS: CompanionAct[] = []

type CompanionUi = {
  dialogOpen: boolean
  /** id of the pet whose card is showing */
  cardId: string | null
  /** last few actions per companion id (newest last) */
  acts: Record<string, CompanionAct[]>
  /** room-wide happenings feed of notable pet actions (newest last, ≤ 30; no think/walk/chat noise) */
  feed: CompanionAct[]
  /** last known pairing status for *my* companion (GET /api/companion) */
  status: CompanionStatus | null
  /** owner → pet chat lines by chat line id: queued in the pet's inbox, then heard (the agent read it) */
  msgState: Record<string, { s: 'queued' | 'heard'; pet: string }>
  /** a fresh pairing (code is a secret: kept in memory only, never persisted or logged) */
  pairing: (PairResponse & { kind: CompanionKind }) | null
}

export const useCompanionUi = create<CompanionUi>(() => ({ dialogOpen: false, cardId: null, acts: {}, feed: NO_ACTS, status: null, pairing: null, msgState: {} }))

export const openCompanionDialog = () => useCompanionUi.setState({ dialogOpen: true })
export const closeCompanionDialog = () => useCompanionUi.setState({ dialogOpen: false })
export const openCompanionCard = (id: string) => useCompanionUi.setState({ cardId: id })
export const closeCompanionCard = () => useCompanionUi.setState({ cardId: null })

export function pushCompanionAct(a: { id: string; action: string; data?: Record<string, unknown>; at?: number }) {
  const act: CompanionAct = { id: a.id, action: a.action, data: a.data, at: a.at ?? Date.now() }
  const acts = useCompanionUi.getState().acts
  const prev = acts[a.id] ?? NO_ACTS
  // "has a little think" blips come often: keep only the latest one in a row
  const base = (act.action === 'think' || act.action === 'read') && prev[prev.length - 1]?.action === act.action ? prev.slice(0, -1) : prev
  // walks only matter when they head for a station ("Biscuit is at Chalet Sweep…"); reads / thoughts / chat stay out of the feed
  const notable = act.action === 'walk' ? typeof act.data?.stationId === 'string' : !['think', 'read', 'chat', 'inbox', 'heard'].includes(act.action)
  useCompanionUi.setState({
    acts: { ...acts, [a.id]: [...base, act].slice(-MAX_ACTS) },
    ...(notable ? { feed: [...useCompanionUi.getState().feed, act].slice(-30) } : {}),
  })
}

/** the happenings feed (stable array reference; safe as a zustand selector result) */
export const useCompanionFeed = () => useCompanionUi((s) => s.feed)

// ---- REST (JWT-authenticated, same-origin /api rewrite) ----
export async function refreshCompanionStatus(): Promise<CompanionStatus | null> {
  try {
    const s = await api<CompanionStatus>('/companion')
    useCompanionUi.setState({ status: s, ...(s.paired ? {} : { pairing: null }) })
    return s
  } catch {
    return null
  }
}

export async function pairCompanion(kind: CompanionKind, name?: string) {
  // the backend pairs into the player's current room
  const r = await api<PairResponse>('/companion/pair', { kind, ...(name ? { name } : {}) })
  useCompanionUi.setState({ pairing: { ...r, kind } })
  void refreshCompanionStatus()
  return r
}

export async function unpairCompanion() {
  try { await api('/companion/pair', undefined, { method: 'DELETE' }) } finally {
    useCompanionUi.setState({ pairing: null, status: { paired: false } })
  }
}

export async function updateCompanionSettings(s: { paused?: boolean; canVote?: boolean; talk?: boolean; listenFriends?: boolean }) {
  const prev = useCompanionUi.getState().status
  // optimistic: the toggle answers instantly, the server confirms
  if (prev) useCompanionUi.setState({ status: { ...prev, ...s } })
  try { await api('/companion/settings', s) } catch (e) { useCompanionUi.setState({ status: prev }); throw e }
}

function trackMsg(ids: string[], s: 'queued' | 'heard', pet: string) {
  const cur = useCompanionUi.getState().msgState
  const next = { ...cur }
  for (const id of ids) next[id] = { s, pet }
  const keys = Object.keys(next)
  if (keys.length > 120) for (const k of keys.slice(0, keys.length - 120)) delete next[k]
  useCompanionUi.setState({ msgState: next })
}

// window-event bridges (registered once, client only)
if (typeof window !== 'undefined') {
  const w = window as Window & { __fbCompanionBridge?: boolean }
  if (!w.__fbCompanionBridge) {
    w.__fbCompanionBridge = true
    window.addEventListener('fb:companion-card', (e) => {
      const id = (e as CustomEvent<{ id?: string }>).detail?.id
      if (id) openCompanionCard(String(id))
    })
    // live companion:act events (net.ts → companionBus) feed the per-pet history
    companionBus.on((m) => {
      if (m?.id) pushCompanionAct({ id: m.id, action: m.action, data: m.data })
      // two-way chat receipts: 'inbox' = queued for the pet, 'heard' = the agent read it
      if (m?.action === 'inbox' && m.data?.id != null) trackMsg([String(m.data.id)], 'queued', m.id)
      else if (m?.action === 'heard' && Array.isArray(m.data?.ids)) trackMsg((m.data.ids as unknown[]).map(String), 'heard', m.id)
    })
    window.addEventListener('fb:companion-open', () => openCompanionDialog())
  }
}
