import { OpenAPIHono } from '@hono/zod-openapi'
import { getHealthHandler, getHealthRoute } from '@/controllers/health.controllers/getHealth'
import { defaultHook } from '@/utils/default-hook'
import type { AppEnv } from '@/utils/app-context'

// Mounted at '' in app.ts: GET /health, plus the legacy alias GET /api/health (same handler, hidden from the docs).
const healthRouter = new OpenAPIHono<AppEnv>({ defaultHook })

healthRouter.openapi(getHealthRoute, getHealthHandler)
healthRouter.get('/api/health', getHealthHandler)

export { healthRouter }
