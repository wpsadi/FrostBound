import { createRoute } from '@hono/zod-openapi'
import { publicUser } from '@/auth'
import * as R from '@/game/rooms'
import { isLang } from '@/i18n/lang'
import { UsersRepo } from '@/repo'
import { errorResponse, UpdateMeResponseSchema } from '@/schemas/me.schemas'
import type { AppContext } from '@/utils/app-context'

export const updateMeRoute = createRoute({
  method: 'patch',
  path: '/',
  tags: ['Me'],
  summary: 'Update my profile',
  description: 'Body {lang?: "en" | "hi" | "hinglish"}: the UI language. The room re-sends this player\'s tale in the new language.',
  responses: {
    200: { content: { 'application/json': { schema: UpdateMeResponseSchema } }, description: 'Updated user' },
    400: errorResponse('Invalid input'),
    401: errorResponse('Unauthorized'),
    500: errorResponse('Internal server error'),
  },
})

export const updateMeHandler = async (c: AppContext) => {
  try {
    const u = c.get('user')
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    if (b.lang !== undefined) {
      if (!isLang(b.lang)) return c.json({ error: 'lang must be en, hi or hinglish' }, 400)
      await UsersRepo.setLang(u, b.lang)
      R.langChanged(u.room_code)
    }
    return c.json({ user: publicUser(u) }, 200)
  } catch (error) {
    console.error('Error updating me:', error)
    return c.json({ error: 'UPDATE_ERROR', message: 'Failed to update profile' }, 500)
  }
}
