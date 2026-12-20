import { OpenAPIHono } from '@hono/zod-openapi'
import { getCompanionHandler, getCompanionRoute } from '@/controllers/companion.controllers/getCompanion'
import { pairCompanionHandler, pairCompanionRoute } from '@/controllers/companion.controllers/pairCompanion'
import { unpairCompanionHandler, unpairCompanionRoute } from '@/controllers/companion.controllers/unpairCompanion'
import { updateCompanionSettingsHandler, updateCompanionSettingsRoute } from '@/controllers/companion.controllers/updateCompanionSettings'
import { requireUser } from '@/middlewares/userAuth'
import type { AppEnv } from '@/utils/app-context'
import { defaultHook } from '@/utils/default-hook'

// Mounted at /api/companion in app.ts (the pairing-code paths /api/companion/act and /stream live in mcp.ts).
const companionRouter = new OpenAPIHono<AppEnv>({ defaultHook })

companionRouter.use('*', requireUser)

companionRouter.openapi(pairCompanionRoute, pairCompanionHandler)
companionRouter.openapi(unpairCompanionRoute, unpairCompanionHandler)
companionRouter.openapi(getCompanionRoute, getCompanionHandler)
companionRouter.openapi(updateCompanionSettingsRoute, updateCompanionSettingsHandler)

export { companionRouter }
