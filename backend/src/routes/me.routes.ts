import { OpenAPIHono } from '@hono/zod-openapi'
import { updateMeHandler, updateMeRoute } from '@/controllers/me.controllers/updateMe'
import { requireUser } from '@/middlewares/userAuth'
import type { AppEnv } from '@/utils/app-context'
import { defaultHook } from '@/utils/default-hook'

// Mounted at /api/me in app.ts.
const meRouter = new OpenAPIHono<AppEnv>({ defaultHook })

meRouter.use('*', requireUser)

meRouter.openapi(updateMeRoute, updateMeHandler)

export { meRouter }
