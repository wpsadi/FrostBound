import { createRoute } from '@hono/zod-openapi'
import * as Companion from '@/game/companion'
import { errorResponse, PairBodySchema, PairResponseSchema } from '@/schemas/companion.schemas'
import type { AppContext } from '@/utils/app-context'
import { pairOrigins } from '@/utils/origins'

export const pairCompanionRoute = createRoute({
  method: 'post',
  path: '/pair',
  tags: ['Companion'],
  summary: 'Pair an AI companion',
  description: 'Body {kind: "claude"|"chatgpt", name?}. Returns a one-time pairing code and MCP / companion URLs (Cache-Control: no-store).',
  responses: {
    200: { content: { 'application/json': { schema: PairResponseSchema } }, description: 'Pairing code' },
    400: errorResponse('Invalid input'),
    401: errorResponse('Unauthorized'),
    409: errorResponse('Not in a room'),
    500: errorResponse('Internal server error'),
  },
})

export const pairCompanionHandler = async (c: AppContext) => {
  try {
    const b = PairBodySchema.safeParse(await c.req.json().catch(() => null))
    if (!b.success) return c.json({ error: 'Choose your companion: kind must be "claude" or "chatgpt".' }, 400)
    const r = await Companion.pair(c.get('user'), b.data.kind, b.data.name, pairOrigins(c))
    if ('error' in r) return c.json({ error: r.error }, r.status)
    return c.json(r, 200, { 'Cache-Control': 'no-store' })
  } catch (error) {
    console.error('Error pairing companion:', error)
    return c.json({ error: 'PAIR_ERROR', message: 'Failed to pair companion' }, 500)
  }
}
