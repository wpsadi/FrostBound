import { OpenAPIHono } from '@hono/zod-openapi'

import { getInviteHandler, getInviteRoute } from '@/controllers/rooms.controllers/getInvite'
import type { AppEnv } from '@/utils/app-context'
import { defaultHook } from '@/utils/default-hook'

// Mounted at /api/rooms in app.ts BEFORE roomsRouter. Public: no requireUser.
const publicRoomsRouter = new OpenAPIHono<AppEnv>({ defaultHook })

publicRoomsRouter.openapi(getInviteRoute, getInviteHandler)

export { publicRoomsRouter }
