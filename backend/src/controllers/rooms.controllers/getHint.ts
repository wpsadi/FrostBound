import { createRoute } from '@hono/zod-openapi'

import * as R from '@/game/rooms'
import { errorResponse, HintSchema, RoomHintParamSchema } from '@/schemas/rooms.schemas'
import { inRoom } from '@/utils/room-access'
import type { AppContext } from '@/utils/app-context'

export const getHintRoute = createRoute({
  method: 'post',
  path: '/{code}/hint/{activityId}',
  tags: ['Rooms'],
  summary: 'Ask for a hint',
  description: 'A hint for an activity of the current day.',
  request: { params: RoomHintParamSchema },
  responses: {
    200: { content: { 'application/json': { schema: HintSchema } }, description: 'Hint' },
    400: errorResponse('No hint available'),
    401: errorResponse('Unauthorized'),
    403: errorResponse('Not a member of this room'),
    500: errorResponse('Internal server error'),
  },
})

export const getHintHandler = async (c: AppContext) => {
  try {
    const r = await inRoom(c, (room) => R.hint(room, c.get('user'), c.req.param('activityId') as string))
    if (!r) return c.json({ error: 'Not a member of this room' }, 403)
    if (r.error) return c.json({ error: r.error }, 400)
    return c.json({ hint: r.hint } as any, 200)
  } catch (error) {
    console.error('Error getting hint:', error)
    return c.json({ error: 'HINT_ERROR', message: 'Failed to get hint' }, 500)
  }
}
