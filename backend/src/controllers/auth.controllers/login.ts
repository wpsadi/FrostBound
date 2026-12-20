import { createRoute } from '@hono/zod-openapi'
import { auth, login, publicUser } from '@/auth'
import { errorResponse, LoginResponseSchema } from '@/schemas/auth.schemas'
import type { AppContext } from '@/utils/app-context'
import { roomStatusOf } from './shared'

export const loginRoute = createRoute({
  method: 'post',
  path: '/login',
  tags: ['Auth'],
  summary: 'Sign in (auto-registers)',
  description:
    'Body {username, password}. An unknown username creates the account. Answers {token, user, created, roomCode, roomStatus}; send the token as Authorization: Bearer. ' +
    'Abuse limits: better-auth\'s database-backed limiter (15/min per IP) plus the `auth` policy.',
  responses: {
    200: { content: { 'application/json': { schema: LoginResponseSchema } }, description: 'Signed in' },
    400: errorResponse('Invalid username / password'),
    429: errorResponse('Too many attempts'),
    500: errorResponse('Internal server error'),
  },
})

export const loginHandler = async (c: AppContext) => {
  try {
    const srv = c.env as { requestIP?: (r: Request) => { address: string } | null } | undefined
    const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || srv?.requestIP?.(c.req.raw)?.address || '127.0.0.1'
    // abuse limit: better-auth's database-backed rateLimit (table rate_limit), keyed by IP + path
    const limited = await auth.handler(new Request(new URL('/api/auth/rl/login', auth.options.baseURL).toString(), { method: 'POST', headers: { 'x-forwarded-for': ip } }))
    if (limited.status === 429) return c.json({ error: 'Too many attempts — have some cocoa and try again in a minute.' }, 429)
    const body = (await c.req.json().catch(() => ({}))) as Record<string, any>
    const r = await login(String(body.username ?? ''), String(body.password ?? ''), ip)
    if ('error' in r) return c.json({ error: r.error }, 400)
    c.header('cache-control', 'no-store')
    return c.json({ token: r.token, user: publicUser(r.user), created: r.created, roomCode: r.user.room_code, roomStatus: await roomStatusOf(r.user.room_code) }, 200)
  } catch (error) {
    console.error('Error logging in:', error)
    return c.json({ error: 'LOGIN_ERROR', message: 'Failed to sign in' }, 500)
  }
}
