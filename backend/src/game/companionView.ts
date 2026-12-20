/**
 * Stored shape of an AI companion (RoomState.companions, keyed by owner username) and its public view.
 * Kept free of runtime imports so rooms.ts can use it without a cycle (companion.ts imports rooms.ts).
 */
import type { CompanionAction, CompanionDoing, CompanionKind, CompanionMood, CompanionPublic } from './protocol'

export type CompanionStored = {
  id: string
  /** pairing row id (companion_pairs.id) — the code itself is never stored, only its SHA-256 */
  pairId: string
  owner: string
  ownerId: number
  kind: CompanionKind
  name: string
  state: CompanionMood
  paused: boolean
  canVote: boolean
  x: number
  z: number
  createdAt: number
  expiresAt: number
  /** last authenticated MCP / companion request (drives `connected`) */
  seenAt?: number
  lastAction?: { type: CompanionAction; label: string; at: number }
  doing?: CompanionDoing
  /** every owner message goes to the pet */
  talk?: boolean
  /** party friends may address the pet with @Name */
  listenFriends?: boolean
}

/** "with help from …" credits that outlive an unpairing (storybook). key = credited name */
export type CompanionCredit = { name: string; kind: CompanionKind; owner: string; solves: number; stations: string[] }

export const CONNECTED_MS = 90_000

export function companionPublic(c: CompanionStored, now = Date.now()): CompanionPublic {
  return {
    id: c.id, owner: c.owner, kind: c.kind, name: c.name, state: c.state, paused: c.paused, canVote: c.canVote,
    connected: !!c.seenAt && now - c.seenAt < CONNECTED_MS, x: c.x, z: c.z,
    ...(c.talk ? { talk: true } : {}), ...(c.listenFriends ? { listenFriends: true } : {}),
    ...(c.lastAction ? { lastAction: c.lastAction } : {}),
    ...(c.doing && now - c.doing.since < 30_000 ? { doing: c.doing } : {}),
  }
}

export function companionsView(all: Record<string, CompanionStored> | undefined): CompanionPublic[] {
  const now = Date.now()
  return Object.values(all ?? {}).filter((c) => c.expiresAt > now).map((c) => companionPublic(c, now))
}

/** How solves / logs / the chronicle name a companion. */
export const creditedName = (c: { name: string; owner: string }) => `${c.name} (${c.owner}'s companion)`
export const kindLabel = (k: CompanionKind) => (k === 'claude' ? 'Claude' : 'ChatGPT')
/** pet species per kind (front-end art follows this): Claude → dog, ChatGPT → cat */
export const petNoun = (k: CompanionKind) => (k === 'claude' ? 'dog' : 'cat')
