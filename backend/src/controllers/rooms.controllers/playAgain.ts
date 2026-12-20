import { createRoute } from '@hono/zod-openapi'

import * as R from '@/game/rooms'
import { AgainSchema, errorResponse, RoomCodeAnyParamSchema } from '@/schemas/rooms.schemas'
import { inRoom } from '@/utils/room-access'
import type { AppContext } from '@/utils/app-context'

export const playAgainRoute = createRoute({
  method: 'post',
  path: '/{code}/again',
  tags: ['Rooms'],
  summary: 'Another tale, same friends',
  description: "From a finished room: start the group's next tale, or join the one a friend already started.",
  request: { params: RoomCodeAnyParamSchema },
  responses: {
    200: { content: { 'application/json': { schema: AgainSchema } }, description: 'Next room' },
    401: errorResponse('Unauthorized'),
    403: errorResponse('Not a member of this room'),
    409: errorResponse('Cannot start again'),
    500: errorResponse('Internal server error'),
  },
})

export const playAgainHandler = async (c: AppContext) => {
  try {
    const r = await inRoom(c, (room) => R.startAgain(room, c.get('user')))
    if (!r) return c.json({ error: 'Not a member of this room' }, 403)
    if ('error' in r) return c.json({ error: r.error }, r.status as 409)
    const w = r.room.way
    return c.json({ code: r.room.code, created: r.created, wayId: w.id, title: w.title, tagline: w.tagline, theme: w.theme, setting: w.setting.name }, 200)
  } catch (error) {
    console.error('Error starting again:', error)
    return c.json({ error: 'AGAIN_ERROR', message: 'Failed to start the next tale' }, 500)
  }
}
