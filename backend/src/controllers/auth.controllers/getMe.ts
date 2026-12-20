import { createRoute } from '@hono/zod-openapi'
import { publicUser } from '@/auth'
import * as R from '@/game/rooms'
import { roomsOf } from '@/game/history'
import { errorResponse, MeResponseSchema } from '@/schemas/auth.schemas'
import type { AppContext } from '@/utils/app-context'
import { roomStatusOf } from './shared'

export const getMeRoute = createRoute({
  method: 'get',
  path: '/me',
  tags: ['Auth'],
  summary: 'Who am I',
  description: 'The signed-in player, their current room and the finished tales they can still read (pastRooms, newest first).',
  responses: {
    200: { content: { 'application/json': { schema: MeResponseSchema } }, description: 'The player' },
    401: errorResponse('Not signed in'),
    500: errorResponse('Internal server error'),
  },
})

export const getMeHandler = async (c: AppContext) => {
  try {
    const u = c.get('user')
    // pastRooms: this user's earlier tales (newest first) for chronicle links; finished ones only
    const pastRooms = (await Promise.all((await roomsOf(u.id)).filter((code) => code !== u.room_code).map((code) => R.readRoom(code))))
      .filter((r): r is R.Room => !!r && r.state.status === 'finished')
      .map((r) => ({ code: r.code, title: r.way.title, theme: r.way.theme, win: !!r.state.result?.win }))
    return c.json({ user: publicUser(u), roomCode: u.room_code, roomStatus: await roomStatusOf(u.room_code), pastRooms }, 200)
  } catch (error) {
    console.error('Error getting me:', error)
    return c.json({ error: 'GET_ERROR', message: 'Failed to load profile' }, 500)
  }
}
