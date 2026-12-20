import { z } from '@hono/zod-openapi'
export { errorResponse, OkSchema } from '@/schemas/common.schemas'

/** Validated by the handlers (keeps the old plain-English `error` strings the frontend shows). */
export const PairBodySchema = z.object({ kind: z.enum(['claude', 'chatgpt']), name: z.string().max(60).optional() })
export const SettingsBodySchema = z.object({ paused: z.boolean().optional(), canVote: z.boolean().optional(), talk: z.boolean().optional(), listenFriends: z.boolean().optional() })

export const PairResponseSchema = z.object({ code: z.string(), expiresAt: z.number(), mcpUrl: z.string(), companionUrl: z.string() }).passthrough()
/** Companion.info(): `{ paired: false }` or the full companion state: not re-modelled. */
export const CompanionInfoSchema = z.object({ paired: z.boolean() }).passthrough()
