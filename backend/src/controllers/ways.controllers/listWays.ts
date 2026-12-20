import { createRoute } from '@hono/zod-openapi'
import { allWayIds, getWay } from '@/ways'
import { errorResponse, toWaySummary, WayListSchema } from '@/schemas/ways.schemas'
import type { AppContext } from '@/utils/app-context'

export const listWaysRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Ways'],
  summary: 'List storylines',
  description: 'The storyline list for the lobby (random tales are the default now).',
  responses: {
    200: { content: { 'application/json': { schema: WayListSchema } }, description: 'Ways' },
    401: errorResponse('Unauthorized'),
    500: errorResponse('Internal server error'),
  },
})

export const listWaysHandler = async (c: AppContext) => {
  try {
    return c.json(allWayIds().sort((a, b) => a - b).map((id) => getWay(id)!).map(toWaySummary), 200)
  } catch (error) {
    console.error('Error listing ways:', error)
    return c.json({ error: 'LIST_ERROR', message: 'Failed to list ways' }, 500)
  }
}
