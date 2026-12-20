import { createRoute } from '@hono/zod-openapi'

import * as R from '@/game/rooms'
import { errorResponse, RoomCodeAnyParamSchema, RoomSnapshotSchema } from '@/schemas/rooms.schemas'
import { memberRoom } from '@/utils/room-access'
import type { AppContext } from '@/utils/app-context'

export const getRoomRoute = createRoute({
  method: 'get',
  path: '/{code}',
  tags: ['Rooms'],
  summary: 'Get a room',
  description: 'The full room snapshot for a member (or a past member of a finished tale).',
  request: { params: RoomCodeAnyParamSchema },
  responses: {
    200: { content: { 'application/json': { schema: RoomSnapshotSchema } }, description: 'Room snapshot' },
    401: errorResponse('Unauthorized'),
    403: errorResponse('Not a member of this room'),
    500: errorResponse('Internal server error'),
  },
})

export const getRoomHandler = async (c: AppContext) => {
  try {
    const room = await memberRoom(c)
    if (!room) return c.json({ error: 'Not a member of this room' }, 403)
    return c.json(R.snapshot(room, c.get('user'), true) as any, 200)
  } catch (error) {
    console.error('Error getting room:', error)
    return c.json({ error: 'GET_ERROR', message: 'Failed to get room' }, 500)
  }
}
