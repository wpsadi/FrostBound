import { createRoute } from '@hono/zod-openapi'
import { aiEnabled } from '@/ai'
import { allWayIds } from '@/ways'
import { HealthSchema } from '@/schemas/health.schemas'
import type { AppContext } from '@/utils/app-context'

export const getHealthRoute = createRoute({
  method: 'get',
  path: '/health',
  tags: ['Health'],
  summary: 'Health check',
  description: 'Also served at the legacy path /api/health with the same body.',
  responses: { 200: { content: { 'application/json': { schema: HealthSchema } }, description: 'Alive' } },
})

export const getHealthHandler = (c: AppContext) => c.json({ status: 'ok' as const, ok: true as const, ways: allWayIds().length, ai: aiEnabled() }, 200)
