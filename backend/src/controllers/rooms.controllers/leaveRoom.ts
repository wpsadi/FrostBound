import { createRoute } from '@hono/zod-openapi'

import * as R from '@/game/rooms'
import { errorResponse, OkSchema } from '@/schemas/rooms.schemas'
import type { AppContext } from '@/utils/app-context'

export const leaveRoomRoute = createRoute({
  method: 'post',
  path: '/leave',
  tags: ['Rooms'],
  summary: 'Leave your room',
  description: 'Leave the room you are in. 409 { error } when leaving is not possible (for example a tale in progress). Register before /{code} routes.',
  responses: {
    200: { content: { 'application/json': { schema: OkSchema } }, description: 'Left' },
    401: errorResponse('Unauthorized'),
    409: errorResponse('Cannot leave'),
    500: errorResponse('Internal server error'),
  },
})

export const leaveRoomHandler = async (c: AppContext) => {
  try {
    const e = await R.leaveRoom(c.get('user'))
    if (e) return c.json({ error: e }, 409)
    return c.json({ ok: true }, 200)
  } catch (error) {
    console.error('Error leaving room:', error)
    return c.json({ error: 'LEAVE_ERROR', message: 'Failed to leave room' }, 500)
  }
}
