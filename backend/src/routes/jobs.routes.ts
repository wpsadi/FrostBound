import { OpenAPIHono } from '@hono/zod-openapi'

import { getJobHandler, getJobRoute } from '@/controllers/jobs.controllers/getJob'
import { policies, rateLimit } from '@/middlewares/rateLimit'
import { requireUser } from '@/middlewares/userAuth'
import type { AppEnv } from '@/utils/app-context'
import { defaultHook } from '@/utils/default-hook'

// Mounted at /api/jobs in app.ts.
const jobsRouter = new OpenAPIHono<AppEnv>({ defaultHook })

jobsRouter.use('*', requireUser, rateLimit(policies.default))

jobsRouter.openapi(getJobRoute, getJobHandler)

export { jobsRouter }
