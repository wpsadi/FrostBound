import type { MiddlewareHandler } from 'hono'
import { requireAuth } from '@/auth'
import type { AppEnv } from '@/utils/app-context'

/** Bearer-JWT auth: 401 { error: "Not signed in" } or sets c.get('user') (shim over the current requireAuth). */
export const requireUser = requireAuth as unknown as MiddlewareHandler<AppEnv>
