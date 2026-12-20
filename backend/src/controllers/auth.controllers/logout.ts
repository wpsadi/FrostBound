import { createRoute } from '@hono/zod-openapi'
import { bearerOf, logout } from '@/auth'
import { errorResponse, OkSchema } from '@/schemas/auth.schemas'
import type { AppContext } from '@/utils/app-context'

export const logoutRoute = createRoute({
  method: 'post',
  path: '/logout',
  tags: ['Auth'],
  summary: 'Sign out',
  description: 'Revokes the session row in Postgres: the token is dead for REST, WS and voice afterwards. Always {ok: true}.',
  responses: {
    200: { content: { 'application/json': { schema: OkSchema } }, description: 'Signed out' },
    500: errorResponse('Internal server error'),
  },
})

export const logoutHandler = async (c: AppContext) => {
  try {
    await logout(bearerOf(c))
    c.header('cache-control', 'no-store')
    return c.json({ ok: true }, 200)
  } catch (error) {
    console.error('Error logging out:', error)
    return c.json({ error: 'LOGOUT_ERROR', message: 'Failed to sign out' }, 500)
  }
}
