import { createRoute } from '@hono/zod-openapi'
import * as R from '@/game/rooms'
import { StorybookErrorSchema, StorybookParamSchema, StorybookSchema } from '@/schemas/storybook.schemas'
import { buildStorybook } from '@/utils/storybook'
import type { AppContext } from '@/utils/app-context'

const err = (description: string) => ({ content: { 'application/json': { schema: StorybookErrorSchema } }, description })

export const getStorybookRoute = createRoute({
  method: 'get',
  path: '/{code}/storybook',
  tags: ['Storybook'],
  summary: 'Public storybook of a finished tale',
  description: 'No auth. The shareable keepsake of a FINISHED tale: only the tale text, chapters, usernames/avatars/roles and numeric tallies. Limited to 30 requests/minute per IP.',
  request: { params: StorybookParamSchema },
  responses: {
    200: { content: { 'application/json': { schema: StorybookSchema } }, description: 'Storybook' },
    404: err('No finished storybook with that code'),
    429: err('Too many requests'),
  },
})

// small in-memory per-IP limiter: 30 requests / minute
const hits = new Map<string, number[]>()
function limited(ip: string): boolean {
  const now = Date.now()
  const h = (hits.get(ip) ?? []).filter((t) => now - t < 60_000)
  if (h.length >= 30) { hits.set(ip, h); return true }
  h.push(now); hits.set(ip, h)
  if (hits.size > 5000) hits.clear()
  return false
}

export const getStorybookHandler = async (c: AppContext) => {
  const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || c.req.header('x-real-ip') || 'local'
  if (limited(ip)) return c.json({ error: 'Too many pages turned at once — try again in a minute.' }, 429, { 'Retry-After': '60' })
  const code = (c.req.param('code') ?? '').toUpperCase()
  const room = /^[A-Z0-9]{5}$/.test(code) ? await R.readRoom(code) : null
  const book = room ? buildStorybook(room) : null
  if (!book) return c.json({ error: 'No finished storybook with that code' }, 404, { 'Cache-Control': 'public, max-age=60' })
  return c.json(book, 200, { 'Cache-Control': 'public, max-age=60' })
}
