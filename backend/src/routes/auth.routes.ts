import { OpenAPIHono } from '@hono/zod-openapi'
import { auth } from '@/auth'
import { getMeHandler, getMeRoute } from '@/controllers/auth.controllers/getMe'
import { loginHandler, loginRoute } from '@/controllers/auth.controllers/login'
import { logoutHandler, logoutRoute } from '@/controllers/auth.controllers/logout'
import { setAvatarHandler, setAvatarRoute } from '@/controllers/auth.controllers/setAvatar'
import { policies, rateLimit } from '@/middlewares/rateLimit'
import { requireUser } from '@/middlewares/userAuth'
import type { AppEnv } from '@/utils/app-context'
import { defaultHook } from '@/utils/default-hook'

// Mounted at /api/auth in app.ts. The custom routes are registered BEFORE better-auth's own handler so they win.
const authRouter = new OpenAPIHono<AppEnv>({ defaultHook })

authRouter.use('/login', rateLimit(policies.auth)) // on top of better-auth's own database-backed limiter inside the handler
authRouter.use('/me', requireUser, rateLimit(policies.default))
authRouter.use('/avatar', requireUser, rateLimit(policies.default))

authRouter.openapi(loginRoute, loginHandler)
authRouter.openapi(logoutRoute, logoutHandler)
authRouter.openapi(getMeRoute, getMeHandler)
authRouter.openapi(setAvatarRoute, setAvatarHandler)

// better-auth's own endpoints, allow-listed: sign-up / sign-in are ONLY via /login (username rules + game row), and
// profile mutation (update-user, change-email, delete-user) is not exposed.
const AUTH_ALLOW = new Set(['GET /ok', 'GET /get-session', 'POST /sign-out', 'POST /change-password', 'GET /list-sessions', 'POST /revoke-session', 'POST /revoke-sessions', 'POST /revoke-other-sessions'])
authRouter.on(['GET', 'POST'], '/*', (c) => {
  const p = new URL(c.req.url).pathname.slice('/api/auth'.length)
  if (!AUTH_ALLOW.has(`${c.req.method} ${p}`)) return c.json({ error: 'Not found' }, 404)
  return auth.handler(c.req.raw)
})

export { authRouter }
