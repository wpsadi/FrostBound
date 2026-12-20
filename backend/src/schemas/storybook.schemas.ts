import { z } from '@hono/zod-openapi'

export const StorybookParamSchema = z.object({
  code: z.string().min(1).max(32).openapi({ param: { name: 'code', in: 'path' }, example: 'AB3D9' }),
})

/** The full shape mirrors `PublicStorybook` in frontend/components/game/chronicle/model.ts; kept open so it never rejects a field. */
export const StorybookSchema = z
  .object({
    code: z.string(),
    title: z.string(),
    tagline: z.string(),
    theme: z.enum(['light', 'dark']),
  })
  .passthrough()
  .openapi('Storybook')

export const StorybookErrorSchema = z.object({ error: z.string() }).openapi('StorybookError')
