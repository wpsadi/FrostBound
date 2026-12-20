import { createRoute } from '@hono/zod-openapi'
import { getWay } from '@/ways'
import { errorResponse, toWayDetail, WayDetailSchema, WayIdParamSchema } from '@/schemas/ways.schemas'
import type { AppContext } from '@/utils/app-context'

export const getWayRoute = createRoute({
  method: 'get',
  path: '/{id}',
  tags: ['Ways'],
  summary: 'Get a storyline',
  request: { params: WayIdParamSchema },
  responses: {
    200: { content: { 'application/json': { schema: WayDetailSchema } }, description: 'Way' },
    401: errorResponse('Unauthorized'),
    404: errorResponse('Not found'),
    500: errorResponse('Internal server error'),
  },
})

export const getWayHandler = async (c: AppContext) => {
  try {
    const { id } = (c.req as unknown as { valid: (t: 'param') => { id: string } }).valid('param')
    const w = getWay(Number(id))
    if (!w) return c.json({ error: 'Not found' }, 404)
    return c.json(toWayDetail(w), 200)
  } catch (error) {
    console.error('Error getting way:', error)
    return c.json({ error: 'GET_ERROR', message: 'Failed to get way' }, 500)
  }
}
