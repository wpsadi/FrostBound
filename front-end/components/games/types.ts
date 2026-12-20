import type { ActivityKind } from '@/lib/game/schema'
import type { PublicActivity, AnswerOf } from '@/lib/game/public'

export type SubmitPayload<K extends ActivityKind> =
  K extends keyof AnswerOf ? { answer: AnswerOf[K] } : { success: boolean; score?: number }

export type EngineResult = { ok: boolean; message: string; feedback?: string } | null

/**
 * Props every mini-game engine receives. The ActivityOverlay (owned by the core app) renders
 * the frame (title, story, instructions, players present, close button) and mounts the engine
 * in the remaining area (full width, ~70vh). Engines render their own <Canvas> (3D!) plus any
 * DOM controls they need, styled with Tailwind.
 */
export type EngineProps<K extends ActivityKind = ActivityKind> = {
  activity: PublicActivity<K>
  playerCount: number // players in room (2-6) — use for 2p/6p scaling
  me: string // my username
  present: string[] // usernames currently inside this activity
  /** Collaborative state shared by everyone in the room for this activity (server shallow-merges top-level keys). Use unique top-level keys, e.g. `found:Bell`. */
  shared: Record<string, unknown>
  patchShared: (patch: Record<string, unknown>) => void
  submit: (payload: SubmitPayload<K>) => void
  busy: boolean // waiting for server verdict
  lastResult: EngineResult // latest verdict for this activity (from anyone)
  perks: { double: boolean; scout: boolean } // from my role ability
  theme: 'light' | 'dark'
  accent: string // hex from way palette
}
