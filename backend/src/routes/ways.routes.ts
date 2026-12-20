import { OpenAPIHono } from '@hono/zod-openapi'
import { getWayHandler, getWayRoute } from '@/controllers/ways.controllers/getWay'
import { listWaysHandler, listWaysRoute } from '@/controllers/ways.controllers/listWays'
import { policies, rateLimit } from '@/middlewares/rateLimit'
import { requireUser } from '@/middlewares/userAuth'
import type { AppEnv } from '@/utils/app-context'
import { defaultHook } from '@/utils/default-hook'

// Mounted at /api/ways in app.ts.
const waysRouter = new OpenAPIHono<AppEnv>({ defaultHook })

waysRouter.use('*', requireUser, rateLimit(policies.default))

waysRouter.openapi(listWaysRoute, listWaysHandler)
waysRouter.openapi(getWayRoute, getWayHandler)

export { waysRouter }
