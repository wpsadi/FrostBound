import type { Hook } from '@hono/zod-openapi'
import type { AppEnv } from '@/utils/app-context'

/** Shared `defaultHook` for every OpenAPIHono router: invalid input → 400 { error: "INVALID_INPUT", message }. */
export const defaultHook: Hook<unknown, AppEnv, string, unknown> = (result, c) => {
  if (!result.success) return c.json({ error: 'INVALID_INPUT', message: result.error.issues[0]?.message ?? 'Invalid input' }, 400)
}
