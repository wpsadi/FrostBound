import { createRoute } from '@hono/zod-openapi'

import { getJob } from '@/game/custom'
import { errorResponse, JobIdParamSchema, JobStatusSchema } from '@/schemas/rooms.schemas'
import type { AppContext } from '@/utils/app-context'

export const getJobRoute = createRoute({
  method: 'get',
  path: '/{id}',
  tags: ['Jobs'],
  summary: 'Custom tale job status',
  description: 'Progress of the "Story Spirits" custom-tale job started by POST /api/rooms with wayId "ai". Only your own jobs.',
  request: { params: JobIdParamSchema },
  responses: {
    200: { content: { 'application/json': { schema: JobStatusSchema } }, description: 'Job status' },
    401: errorResponse('Unauthorized'),
    404: errorResponse('Unknown job'),
    500: errorResponse('Internal server error'),
  },
})

export const getJobHandler = async (c: AppContext) => {
  try {
    const j = getJob(c.req.param('id') as string)
    if (!j || j.userId !== c.get('user').id) return c.json({ error: 'Unknown job' }, 404)
    return c.json({ status: j.status, progress: j.progress.slice(-6), code: j.code, error: j.error, notice: j.notice, custom: j.custom, elapsed: Date.now() - j.startedAt } as any, 200)
  } catch (error) {
    console.error('Error getting job:', error)
    return c.json({ error: 'GET_ERROR', message: 'Failed to get job' }, 500)
  }
}
