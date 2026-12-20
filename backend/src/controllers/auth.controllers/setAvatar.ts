import { createRoute } from '@hono/zod-openapi'
import { UsersRepo } from '@/repo'
import { AvatarResponseSchema, errorResponse } from '@/schemas/auth.schemas'
import type { AppContext } from '@/utils/app-context'

export const setAvatarRoute = createRoute({
  method: 'post',
  path: '/avatar',
  tags: ['Auth'],
  summary: 'Change my look',
  description: 'Body {body?, accent? (#rrggbb), hat?, scarf?}. Missing / invalid fields keep their current value.',
  responses: {
    200: { content: { 'application/json': { schema: AvatarResponseSchema } }, description: 'The new look' },
    401: errorResponse('Not signed in'),
    500: errorResponse('Internal server error'),
  },
})

const HATS = ['beanie', 'santa', 'antlers', 'top-hat', 'earmuffs', 'crown', 'none']
const hex = (s: unknown, d: string) => (typeof s === 'string' && /^#[0-9a-fA-F]{6}$/.test(s) ? s : d)

export const setAvatarHandler = async (c: AppContext) => {
  try {
    const u = c.get('user')
    const b = (await c.req.json().catch(() => ({}))) as Record<string, any>
    const cur = JSON.parse(u.avatar)
    const look = { body: hex(b.body, cur.body), accent: hex(b.accent, cur.accent), hat: HATS.includes(b.hat) ? b.hat : cur.hat, scarf: typeof b.scarf === 'boolean' ? b.scarf : cur.scarf }
    await UsersRepo.setAvatar(u, JSON.stringify(look))
    return c.json({ avatar: look }, 200)
  } catch (error) {
    console.error('Error setting avatar:', error)
    return c.json({ error: 'AVATAR_ERROR', message: 'Failed to save avatar' }, 500)
  }
}
