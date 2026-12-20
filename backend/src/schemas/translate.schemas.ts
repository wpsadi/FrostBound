import { z } from '@hono/zod-openapi'
export { errorResponse } from '@/schemas/common.schemas'

export const TranslateResponseSchema = z.object({ text: z.string(), src: z.string(), cached: z.boolean() }).passthrough()
