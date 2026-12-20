import { createRoute } from '@hono/zod-openapi'
import * as Companion from '@/game/companion'
import { CompanionInfoSchema, errorResponse } from '@/schemas/companion.schemas'
import type { AppContext } from '@/utils/app-context'

export const getCompanionRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Companion'],
  summary: 'My AI companion',
  description: '`{ paired: false }` or the companion state (Cache-Control: no-store).',
  responses: {
    200: { content: { 'application/json': { schema: CompanionInfoSchema } }, description: 'Companion info' },
    401: errorResponse('Unauthorized'),
    500: errorResponse('Internal server error'),
  },
})

export const getCompanionHandler = async (c: AppContext) => {
  try {
    return c.json(await Companion.info(c.get('user')), 200, { 'Cache-Control': 'no-store' })
  } catch (error) {
    console.error('Error getting companion:', error)
    return c.json({ error: 'GET_ERROR', message: 'Failed to get companion' }, 500)
  }
}
