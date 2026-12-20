import { z } from '@hono/zod-openapi'

export const HealthSchema = z
  .object({
    status: z.literal('ok'),
    ok: z.literal(true).openapi({ description: 'legacy field (old /api/health)' }),
    ways: z.number().int().openapi({ description: 'number of loaded storylines' }),
    ai: z.boolean().openapi({ description: 'whether the AI upstream is configured' }),
  })
  .openapi('Health')
