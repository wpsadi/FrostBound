import { z } from '@hono/zod-openapi'
export { errorResponse } from '@/schemas/common.schemas'

/** Body is parsed by the handler (keeps the old `lang must be …` message); `lang` is optional. */
export const UpdateMeResponseSchema = z.object({ user: z.any() }).passthrough()
