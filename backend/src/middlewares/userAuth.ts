import type { MiddlewareHandler } from 'hono'
import { bearerOf, userFromToken } from '@/auth'
import { consumePolicy, ipSubject, clientIp, limitedBody, policies } from '@/middlewares/rateLimit'
import type { AppEnv } from '@/utils/app-context'

/** Bearer-token auth (better-auth session, read from Postgres every call): 401 { error: "Not signed in" } or sets c.get('user'). */
export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = await userFromToken(bearerOf(c))
  if (!user) {
    // unauthenticated traffic is counted per IP (signed-in traffic is counted per user by each router's rateLimit)
    const v = await consumePolicy(policies.default, ipSubject(clientIp(c.req.raw, c)))
    if (!v.ok) return c.json(limitedBody(v), v.unavailable ? 503 : 429, { 'Retry-After': String(v.retryAfterSeconds) })
    return c.json({ error: 'Not signed in' }, 401)
  }
  c.set('user', user)
  await next()
}
