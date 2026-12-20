import { z } from '@hono/zod-openapi'

/** Query of POST /api/voice/transcribe. Deliberately lenient: unknown `lang` / bad `ms` are ignored, never a 400. */
export const TranscribeQuerySchema = z.object({
  lang: z.string().optional().openapi({ param: { name: 'lang', in: 'query' }, description: 'en | hi | hinglish (a transcription hint)', example: 'en' }),
  for: z.string().optional().openapi({ param: { name: 'for', in: 'query' }, description: '"pet": deliver the text to the caller\'s own companion', example: 'pet' }),
  ms: z.string().optional().openapi({ param: { name: 'ms', in: 'query' }, description: 'declared clip length in milliseconds (wav is measured from its header)', example: '3200' }),
})

export const TranscribeResultSchema = z
  .object({
    ok: z.literal(true),
    text: z.string(),
    empty: z.boolean().optional().openapi({ description: 'true when nothing audible was recognised' }),
    pet: z.object({ id: z.string(), name: z.string(), heard: z.literal(true) }).nullable().optional(),
    petError: z.string().optional(),
  })
  .openapi('TranscribeResult')

/** Error codes the frontend relies on (lib/voice/talk.ts): bad_audio 400 · unsupported 415 · too_large 413 · too_long 422 · unreadable 422 · not_member 403 · too_fast / too_many / busy / upstream_busy 429 · ai_off / ai_unavailable 503 */
export const TranscribeErrorSchema = z
  .object({ error: z.string(), message: z.string(), retryAfter: z.number().optional() })
  .openapi('TranscribeError')
