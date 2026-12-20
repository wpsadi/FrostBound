import { createRoute } from '@hono/zod-openapi'

import * as R from '@/game/rooms'
import { errorResponse, OpenRoomsSchema } from '@/schemas/rooms.schemas'
import type { AppContext } from '@/utils/app-context'

export const listOpenRoomsRoute = createRoute({
  method: 'get',
  path: '/open',
  tags: ['Rooms'],
  summary: 'List open rooms',
  description: 'Summaries of the rooms friends can still join.',
  responses: {
    200: { content: { 'application/json': { schema: OpenRoomsSchema } }, description: 'Room summaries' },
    401: errorResponse('Unauthorized'),
    500: errorResponse('Internal server error'),
  },
})

export const listOpenRoomsHandler = async (c: AppContext) => {
  try {
    return c.json(await R.roomSummaries(), 200)
  } catch (error) {
    console.error('Error listing open rooms:', error)
    return c.json({ error: 'LIST_ERROR', message: 'Failed to list rooms' }, 500)
  }
}
