'use client'
import { create } from 'zustand'
import type { PublicUser, RoomSnapshot, PlayerPos, Vec3, LogEntry, PlacedDecor } from './game/protocol'
import type { Day, DecorKind, Npc, Role, Way } from './game/schema'
import type { PublicActivity } from './game/public'
import type { Lang } from './i18n/lang'
import type { CompanionAct, CompanionPublic } from '@/components/world2d/companion/types'

/** Client view of the Way (answers / secrets stripped by the server). */
export type ClientNpc = Omit<Npc, 'knowledge' | 'secret'>
export type ClientDay = Omit<Day, 'activities' | 'clue' | 'twist' | 'vote'> & {
  activities: PublicActivity[]
  vote: { question: string; options: { id: string; label: string }[] }
}
export type ClientWay = Omit<Way, 'npcs' | 'days' | 'finale'> & { npcs: ClientNpc[]; days: ClientDay[]; roles: Role[] }

export type Toast = { id: number; text: string; tone: 'info' | 'good' | 'bad' | 'magic' }
/** sid = server id (personalised text may arrive later via cutscene:update); headAt = when it became the visible page */
export type Cutscene = { id: number; title: string; text: string; ambience?: string; sid?: string; headAt?: number }
/** text = the ORIGINAL; id/src/tr come from the server (tr filled by replays and live chat:tr, see lib/chatTranslate.ts) */
export type ChatMsg = { u: string; text: string; at: number; id?: string; src?: Lang; tr?: Partial<Record<Lang, string>>; /** routed to this companion's inbox (owner → pet) */ toPet?: { id: string; name: string }; /** a companion's own line (live; replays are recognised by the "'s companion)" name) */ pet?: boolean }
export type ActResult = { ok: boolean; message: string; feedback?: string; by: string; meterDelta: number; at: number }
export type Snowball = { id: number; u: string; from: Vec3; dir: Vec3; t0: number }

type Panel = null | { kind: 'activity'; id: string } | { kind: 'npc'; id: string } | { kind: 'vote' } | { kind: 'clues' } | { kind: 'book' } | { kind: 'roles' } | { kind: 'help' } | { kind: 'keepsakes' }

type State = {
  user: PublicUser | null
  room: (Omit<RoomSnapshot, 'way'> & { way: ClientWay }) | null
  connected: boolean
  /** socket lifecycle for the loading / reconnect UI */
  net: { state: 'idle' | 'connecting' | 'open' | 'reconnecting' | 'kicked' | 'replaced'; attempt: number; reason?: string }
  chat: ChatMsg[]
  toasts: Toast[]
  cutscenes: Cutscene[]
  panel: Panel
  shared: Record<string, Record<string, unknown>>
  presence: Record<string, string[]>
  results: Record<string, ActResult>
  errorSeq: number
  /** text = what the bubble shows (translated for me when available); id = the chat line it came from */
  bubbles: Record<string, { text: string; at: number; id?: string }>
  emotes: Record<string, { emoji: string; at: number }>
  snowballs: Snowball[]
  prankFx: { prank: string; at: number } | null
  nearby: { kind: 'activity' | 'npc' | 'vote' | 'clues' | 'book'; id: string; label: string } | null
  hitFx: number
  /** decoration placement mode (HUD picks a kind, the world engine shows the ghost + spots) */
  decorMode: DecorKind | null
  /** the decoration that was just hung (live puff + name in the world) */
  decorFx: { d: PlacedDecor; at: number } | null
  /** the group just earned decorations (HUD chip bounce) */
  decorGift: { kinds: DecorKind[]; by: string; at: number } | null
  /** AI companions ("play along with your AI agent"), keyed by id */
  companions: Record<string, CompanionPublic>
  /** someone just rang the bonfire bell (n of need) — the bell button swings */
  bellFx: { u: string; n: number; need: number; at: number } | null
  /** a friend joined mid-tale and just stepped into the village (the welcome garland) */
  welcome: { u: string; day: number; at: number } | null
  setDecorMode(k: DecorKind | null): void
  setUser(u: PublicUser | null): void
  setPanel(p: Panel): void
  toast(text: string, tone?: Toast['tone']): void
  dismissToast(id: number): void
  popCutscene(): void
}

let nid = 1
export const useGame = create<State>((set, get) => ({
  user: null, room: null, connected: false, net: { state: 'idle', attempt: 0 }, chat: [], toasts: [], cutscenes: [], panel: null,
  shared: {}, presence: {}, results: {}, errorSeq: 0, bubbles: {}, emotes: {}, snowballs: [], prankFx: null, nearby: null, hitFx: 0,
  decorMode: null, decorFx: null, decorGift: null,
  companions: {},
  bellFx: null, welcome: null,
  setDecorMode: (k) => set({ decorMode: k }),
  setUser: (u) => set({ user: u }),
  setPanel: (p) => set({ panel: p }),
  toast: (text, tone = 'info') => {
    const id = nid++
    set({ toasts: [...get().toasts.slice(-4), { id, text, tone }] })
    setTimeout(() => get().dismissToast(id), tone === 'magic' ? 9000 : 5500)
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
  popCutscene: () => {
    const [next, ...rest] = get().cutscenes.slice(1)
    set({ cutscenes: next ? [{ ...next, headAt: Date.now() }, ...rest] : [] })
  },
}))

export const nextId = () => nid++

/**
 * Narration pages this tab received live (server scene ids). The "While you slept…" recap replays only the
 * kept scenes (room.scenes) that are NOT in here, so nothing you already watched is shown twice.
 */
export const liveScenes = new Set<string>()

/**
 * Companion actions (`companion:act`) are one-shot events, not state: the world engine subscribes here
 * and plays them out (walk, sit-and-think, hop, droop, speech…). Listeners get every act in order.
 */
type CompanionListener = (a: CompanionAct) => void
const companionListeners = new Set<CompanionListener>()
export const companionBus = {
  on(fn: CompanionListener): () => void {
    companionListeners.add(fn)
    return () => { companionListeners.delete(fn) }
  },
  emit(a: CompanionAct) {
    for (const fn of companionListeners) {
      try { fn(a) } catch (e) { console.error('[companion] listener failed', e) }
    }
  },
}

/**
 * High-frequency player transforms live outside React state (mutated in place, read in useFrame).
 */
export const players = {
  map: new Map<string, PlayerPos & { target: Vec3; lastAt: number }>(),
  version: 0,
}
export const me = { p: [0, 0, 8] as Vec3, r: 0, anim: 'idle' as string }

export type LogLine = LogEntry
