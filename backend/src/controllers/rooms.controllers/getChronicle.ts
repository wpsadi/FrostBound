import { createRoute } from '@hono/zod-openapi'

import * as R from '@/game/rooms'
import { ChronicleSchema, errorResponse, RoomCodeAnyParamSchema } from '@/schemas/rooms.schemas'
import { memberRoom } from '@/utils/room-access'
import type { AppContext } from '@/utils/app-context'

export const getChronicleRoute = createRoute({
  method: 'get',
  path: '/{code}/chronicle',
  tags: ['Rooms'],
  summary: 'Get the chronicle',
  description: "The tale's chronicle: entries, result, meter, members and revealed clues.",
  request: { params: RoomCodeAnyParamSchema },
  responses: {
    200: { content: { 'application/json': { schema: ChronicleSchema } }, description: 'Chronicle' },
    401: errorResponse('Unauthorized'),
    403: errorResponse('Not a member of this room'),
    500: errorResponse('Internal server error'),
  },
})

export const getChronicleHandler = async (c: AppContext) => {
  try {
    const room = await memberRoom(c)
    if (!room) return c.json({ error: 'Not a member of this room' }, 403)
    const s = room.state
    return c.json({
      title: room.way.title, theme: room.way.theme, palette: room.way.palette, hook: room.way.hook, setting: room.way.setting,
      entries: s.chronicle, result: s.result, meter: s.meter, meterName: room.way.meter.name, tokens: s.tokens, tokenName: room.way.tokenName,
      members: R.members(room).map((m) => ({ username: m.username, avatar: JSON.parse(m.avatar), role: room.way.roles.find((r) => r.id === s.roles[m.username])?.name ?? null })),
      rewards: s.status === 'finished' && s.result?.win ? room.way.rewards : [],
      days: room.way.days.map((d) => ({ day: d.day, title: d.title, revealed: d.day < s.day || (d.day === s.day && (s.phase === 'twist' || s.phase === 'finale')) || s.status === 'finished' ? d.clue : null })),
    } as any, 200)
  } catch (error) {
    console.error('Error getting chronicle:', error)
    return c.json({ error: 'GET_ERROR', message: 'Failed to get chronicle' }, 500)
  }
}
