// Compat shim: payload builder -> utils/storybook.ts, handler -> controllers/storybook.controllers/getStorybook.ts, router -> routes/storybook.routes.ts.
import type { Hono } from 'hono'
import { storybookRouter } from '@/routes/storybook.routes'
export { buildStorybook } from '@/utils/storybook'
export function registerStorybook(app: Hono<any>) {
  app.route('/api/rooms', storybookRouter)
}
