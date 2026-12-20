import { createRoute } from '@hono/zod-openapi'

import { UsersRepo } from '@/repo'
import { getWay } from '@/ways'
import { pickFreshWay, markSeen } from '@/game/talePicker'
import * as R from '@/game/rooms'
import { startCustomWay, activeJobFor } from '@/game/custom'
import type { Pace } from '@/game/protocol'
import { CreateRoomResultSchema, errorResponse } from '@/schemas/rooms.schemas'
import type { AppContext } from '@/utils/app-context'

export const createRoomRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['Rooms'],
  summary: 'Create a room',
  description:
    'JSON body (all optional, parsed leniently): { wayId: number | "random" | "ai", name?, pace?: "daily" | "marathon", trickster?: boolean, prompt? (wayId "ai", 8+ chars), theme? ("light" | "dark", wayId "ai") }. ' +
    'wayId "ai" starts a custom-tale job and answers { jobId } (poll GET /api/jobs/{id}); otherwise answers the created room { code, wayId, title, tagline, theme, setting }. ' +
    "409 { error, code } when the player already holds a room.",
  responses: {
    200: { content: { 'application/json': { schema: CreateRoomResultSchema } }, description: 'Room created, or custom-tale job started' },
    400: errorResponse('Unknown storyline / prompt too short'),
    401: errorResponse('Unauthorized'),
    409: errorResponse('Already in a room'),
    500: errorResponse('Internal server error'),
  },
})

export const createRoomHandler = async (c: AppContext) => {
  try {
    const u = c.get('user')
    // a finished tale doesn't hold you: start the next one (the old room stays as your chronicle)
    if (await R.holdsMember(u.room_code)) return c.json({ error: `You're already in room ${u.room_code}. One username, one group!`, code: u.room_code }, 409)
    const b = (await c.req.json().catch(() => ({}))) as Record<string, any>
    const pace: Pace = b.pace === 'daily' ? 'daily' : 'marathon'
    const trickster = b.trickster !== false
    let way
    if (b.wayId === 'ai') {
      const prompt = String(b.prompt ?? '').trim().slice(0, 400)
      if (prompt.length < 8) return c.json({ error: 'Tell the Story Spirits a little more (8+ characters).' }, 400)
      const theme = b.theme === 'dark' ? 'dark' : 'light'
      const existing = activeJobFor(u.id)
      if (existing) return c.json({ jobId: existing.id }, 200)
      const job = startCustomWay(u, prompt, theme, async (w, custom) => {
        const fresh = (await UsersRepo.byId(u.id))!
        if (await R.holdsMember(fresh.room_code)) return fresh.room_code!
        // custom=false: the Spirits fell back to a hand-made tale (stored by id, rerollable like any other)
        return (await R.createRoom(fresh, { way: w, customWay: custom, name: String(b.name ?? '').trim() || w.title, pace, trickster })).code
      })
      return c.json({ jobId: job.id }, 200)
    } else if (b.wayId === 'random' || b.wayId == null) {
      way = await pickFreshWay(u.id)
    } else {
      way = getWay(Number(b.wayId))
    }
    if (!way) return c.json({ error: 'Unknown storyline' }, 400)
    await markSeen(u.id, way.id)
    const room = await R.createRoom(u, { way, customWay: false, name: String(b.name ?? '').trim() || way.title, pace, trickster })
    // the lobby's "snow globe" reveal shows the chosen tale before entering the room
    return c.json({ code: room.code, wayId: way.id, title: way.title, tagline: way.tagline, theme: way.theme, setting: way.setting.name }, 200)
  } catch (error) {
    console.error('Error creating room:', error)
    return c.json({ error: 'CREATE_ERROR', message: 'Failed to create room' }, 500)
  }
}
