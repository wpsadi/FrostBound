import { createRoute } from '@hono/zod-openapi'
import * as Companion from '@/game/companion'
import { CompanionInfoSchema, errorResponse, SettingsBodySchema } from '@/schemas/companion.schemas'
import type { AppContext } from '@/utils/app-context'

export const updateCompanionSettingsRoute = createRoute({
  method: 'post',
  path: '/settings',
  tags: ['Companion'],
  summary: 'Change my companion\'s settings',
  description: 'Body {paused?, canVote?, talk?, listenFriends?: boolean}. Returns the companion info.',
  responses: {
    200: { content: { 'application/json': { schema: CompanionInfoSchema } }, description: 'Companion info' },
    400: errorResponse('Invalid input'),
    401: errorResponse('Unauthorized'),
    404: errorResponse('No companion'),
    500: errorResponse('Internal server error'),
  },
})

export const updateCompanionSettingsHandler = async (c: AppContext) => {
  try {
    const b = SettingsBodySchema.safeParse(await c.req.json().catch(() => null))
    if (!b.success) return c.json({ error: 'Expected {paused?, canVote?, talk?, listenFriends?: boolean}' }, 400)
    const err = await Companion.settings(c.get('user'), b.data)
    if (err) return c.json({ error: err }, 404)
    return c.json(await Companion.info(c.get('user')), 200)
  } catch (error) {
    console.error('Error updating companion settings:', error)
    return c.json({ error: 'SETTINGS_ERROR', message: 'Failed to update companion settings' }, 500)
  }
}
