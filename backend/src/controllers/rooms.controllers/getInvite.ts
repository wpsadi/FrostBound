import { createRoute } from '@hono/zod-openapi'

import * as R from '@/game/rooms'
import { errorResponse, InviteCardSchema, RoomCodeAnyParamSchema } from '@/schemas/rooms.schemas'
import type { AppContext } from '@/utils/app-context'

export const getInviteRoute = createRoute({
  method: 'get',
  path: '/{code}/invite',
  tags: ['Rooms (public)'],
  summary: 'Public invite card',
  description: "Public (no auth): shared links and link previews. Only the tale's title and tagline and the room's headcount. No way content, member list or state.",
  request: { params: RoomCodeAnyParamSchema },
  responses: {
    200: { content: { 'application/json': { schema: InviteCardSchema } }, description: 'Invite card' },
    404: errorResponse('No room with that code'),
    500: errorResponse('Internal server error'),
  },
})

export const getInviteHandler = async (c: AppContext) => {
  try {
    const room = await R.readRoom(c.req.param('code') as string)
    if (!room) return c.json({ error: 'No room with that code' }, 404, { 'Cache-Control': 'public, max-age=30' })
    const ms = R.members(room)
    const host = ms.find((m) => m.id === room.hostId) ?? ms[0]
    c.header('Cache-Control', 'public, max-age=30')
    return c.json({
      code: room.code, title: room.way.title, tagline: room.way.tagline, theme: room.way.theme, host: host?.username ?? null,
      members: ms.length, status: room.state.status, seatsLeft: Math.max(0, R.MAX_MEMBERS - ms.length),
    }, 200)
  } catch (error) {
    console.error('Error getting invite:', error)
    return c.json({ error: 'GET_ERROR', message: 'Failed to get invite' }, 500)
  }
}
