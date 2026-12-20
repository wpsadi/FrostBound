import { OpenAPIHono } from '@hono/zod-openapi'
import { getStorybookHandler, getStorybookRoute } from '@/controllers/storybook.controllers/getStorybook'
import { defaultHook } from '@/utils/default-hook'
import type { AppEnv } from '@/utils/app-context'

// Mounted at /api/rooms in app.ts, BEFORE the (authed) rooms router. Public: no auth, like the old registerStorybook.
const storybookRouter = new OpenAPIHono<AppEnv>({ defaultHook })

storybookRouter.openapi(getStorybookRoute, getStorybookHandler as never)

export { storybookRouter }
