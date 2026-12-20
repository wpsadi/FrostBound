import { OpenAPIHono } from '@hono/zod-openapi'
import { translateTextHandler, translateTextRoute } from '@/controllers/translate.controllers/translateText'
import { requireUser } from '@/middlewares/userAuth'
import type { AppEnv } from '@/utils/app-context'
import { defaultHook } from '@/utils/default-hook'

// Mounted at /api/translate in app.ts.
const translateRouter = new OpenAPIHono<AppEnv>({ defaultHook })

translateRouter.use('*', requireUser)

translateRouter.openapi(translateTextRoute, translateTextHandler)

export { translateRouter }
