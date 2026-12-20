import { createRoute } from '@hono/zod-openapi'

import * as R from '@/game/rooms'
import { errorResponse, JoinedSchema, RoomCodeAnyParamSchema } from '@/schemas/rooms.schemas'
import type { AppContext } from '@/utils/app-context'

export const joinRoomRoute = createRoute({
  method: 'post',
  path: '/{code}/join',
  tags: ['Rooms'],
  summary: 'Join a room',
  description: 'Join the room with this code. 404 when it does not exist, 409 when full / already in another room.',
  request: { params: RoomCodeAnyParamSchema },
  responses: {
    200: { content: { 'application/json': { schema: JoinedSchema } }, description: 'Joined' },
    401: errorResponse('Unauthorized'),
    404: errorResponse('No such room'),
    409: errorResponse('Cannot join'),
    500: errorResponse('Internal server error'),
  },
})

export const joinRoomHandler = async (c: AppContext) => {
  try {
    const r = await R.joinRoom(c.get('user'), c.req.param('code') as string)
    if ('error' in r) return c.json({ error: r.error }, r.status as 404 | 409)
    return c.json({ code: r.room.code }, 200)
  } catch (error) {
    console.error('Error joining room:', error)
    return c.json({ error: 'JOIN_ERROR', message: 'Failed to join room' }, 500)
  }
}
