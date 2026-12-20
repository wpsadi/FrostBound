/**
 * "Play along with your AI agent" — the companion wire contract (client side).
 * The wire types live in lib/game/protocol.ts (docs/COMPANION.md); these are aliases for the world code.
 */
import type { CompanionAction, CompanionKind, CompanionPublic, ServerMsg, ClientMsg } from '@/lib/game/protocol'

export type { CompanionKind, CompanionPublic } from '@/lib/game/protocol'
export type CompanionActName = CompanionAction
/** `companion:act` data (see protocol.ts for the fields per action) */
export type CompanionActData = Record<string, unknown>
export type CompanionAct = Extract<ServerMsg, { t: 'companion:act' }>
export type CompanionServerMsg = Extract<ServerMsg, { t: 'companion:update' | 'companion:gone' | 'companion:act' }>
export type CompanionControl = Extract<ClientMsg, { t: 'companion:control' }>

export const COMPANION_SPECIES: Record<CompanionKind, { animal: 'dog' | 'cat'; brand: string }> = {
  claude: { animal: 'dog', brand: 'Claude' },
  chatgpt: { animal: 'cat', brand: 'ChatGPT' },
}
