import { createRoute } from '@hono/zod-openapi'
import * as Companion from '@/game/companion'
import { errorResponse, OkSchema } from '@/schemas/companion.schemas'
import type { AppContext } from '@/utils/app-context'

export const unpairCompanionRoute = createRoute({
  method: 'delete',
  path: '/pair',
  tags: ['Companion'],
  summary: 'Unpair my AI companion',
  responses: {
    200: { content: { 'application/json': { schema: OkSchema } }, description: 'Unpaired' },
    401: errorResponse('Unauthorized'),
    500: errorResponse('Internal server error'),
  },
})

export const unpairCompanionHandler = async (c: AppContext) => {
  try {
    await Companion.unpair(c.get('user'))
    return c.json({ ok: true }, 200)
  } catch (error) {
    console.error('Error unpairing companion:', error)
    return c.json({ error: 'UNPAIR_ERROR', message: 'Failed to unpair companion' }, 500)
  }
}
