/**
 * "Play along with your AI agent": UI-side types. The wire types (CompanionPublic, companion:act …) live with the
 * world agent in components/world2d/companion/types.ts (mirroring docs/COMPANION.md); re-exported here.
 */
import type { CompanionKind } from '@/components/world2d/companion/types'
export type { CompanionKind, CompanionPublic, CompanionAct as CompanionActMsg, CompanionActName } from '@/components/world2d/companion/types'

/** one remembered action in the pet card / happenings feed */
export type CompanionAct = { id: string; action: string; data?: Record<string, unknown>; at: number }

/** POST /api/companion/pair */
export type PairResponse = { code: string; expiresAt: number; mcpUrl: string; companionUrl: string }
/** GET /api/companion */
export type CompanionStatus = {
  paired: boolean
  id?: string
  kind?: CompanionKind
  name?: string
  expiresAt?: number
  connected?: boolean
  paused?: boolean
  canVote?: boolean
  /** every message the owner types goes to the pet */
  talk?: boolean
  /** party friends may address the pet with @Name */
  listenFriends?: boolean
}

export const PET: Record<CompanionKind, { brand: string; animal: 'dog' | 'cat'; defaultName: string; glyph: string }> = {
  claude: { brand: 'Claude', animal: 'dog', defaultName: 'Biscuit', glyph: '🐕' },
  chatgpt: { brand: 'ChatGPT', animal: 'cat', defaultName: 'Nimbus', glyph: '🐈' },
}

/** one word for the pet's state (persistent pet card / station banner) */
export type PetStatus = 'idle' | 'thinking' | 'walking' | 'solving' | 'napping' | 'disconnected'
export const DOING_FRESH_MS = 30_000
export function petStatus(c: { paused: boolean; connected: boolean; state: string; doing?: { kind: string; since: number } }, now = Date.now()): PetStatus {
  if (c.paused) return 'napping'
  if (!c.connected) return 'disconnected'
  const d = c.doing && now - c.doing.since < DOING_FRESH_MS ? c.doing.kind : null
  if (d === 'walking') return 'walking'
  if (d === 'solving' || d === 'asking' || d === 'ringing') return 'solving'
  if (d === 'reading' || d === 'talking' || d === 'voting' || c.state === 'thinking') return 'thinking'
  if (c.state === 'acting') return 'walking'
  return 'idle'
}
