import { OpenAPIHono } from '@hono/zod-openapi'
import { compress } from 'hono/compress'
import { cors } from 'hono/cors'
import { logger } from 'hono/logger'
import { requestId } from 'hono/request-id'
import { secureHeaders } from 'hono/secure-headers'
import { trimTrailingSlash } from 'hono/trailing-slash'
import { env } from '@/env'
import { errorHandler, notFoundHandler } from '@/middlewares/errors'
import { healthRouter } from '@/routes/health.routes'
import { storybookRouter } from '@/routes/storybook.routes'
import { voiceRouter } from '@/routes/voice.routes'
import { ScalarDocs } from '@/utils/scalar-docs'
import type { AppEnv } from '@/utils/app-context'

const app = new OpenAPIHono<AppEnv>()

// Browser access: ONLY the origins listed in FRONTEND_ORIGIN (env allowlist). Auth is a Bearer token (no cookies), so no
// credentialed cross-site state exists; credentials stay allowed for explicit origins only. Non-browser clients send no Origin.
export const originAllowed = (o: string | null | undefined) => !!o && env.frontendOrigins.includes(o.replace(/\/+$/, ''))

// ---- middlewares ----
app.use(
  '*',
  cors({
    origin: (o) => (originAllowed(o) ? o : ''),
    credentials: true,
    allowHeaders: ['Content-Type', 'Authorization', 'Last-Event-ID', 'Mcp-Session-Id', 'Mcp-Protocol-Version', 'Accept'],
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    exposeHeaders: ['X-Reply-Id', 'Content-Type', 'Mcp-Session-Id'],
    maxAge: 600,
  }),
)
// gzip JSON/text, but NEVER live streams (NPC chat text stream, companion SSE, MCP streamable HTTP): compression would buffer them.
const gzip = compress()
const STREAMING = /^\/(api\/rooms\/[^/]+\/npc\/|api\/companion\/stream|mcp)/
app.use('*', (c, next) => (STREAMING.test(c.req.path) ? next() : gzip(c, next)))
// the frontend is another site and loads only JSON / streams from here
app.use('*', secureHeaders({ crossOriginResourcePolicy: 'cross-origin' }))
app.use('*', trimTrailingSlash())
app.use('*', requestId())
// the pairing code (?pair=…) is a secret: never let it reach the access log
if (process.env.LOG_HTTP) app.use('*', logger((str, ...rest) => console.log(str.replace(/([?&]pair=)[^\s&]+/gi, '$1***'), ...rest)))

// ---- errors ----
app.notFound(notFoundHandler)
app.onError(errorHandler)

// ---- routes ----
app.route('', healthRouter) // GET /health and the legacy alias GET /api/health
// TODO(assemble): auth mounts (better-auth handler /api/auth/*, /login, /logout, /me ...)
app.route('/api/rooms', storybookRouter) // public, must stay BEFORE the authed rooms router
// TODO(assemble): app.route('/api/rooms', roomsRouter), ways, me, translate, companion, mcp
app.route('/api/voice', voiceRouter)

// ---- OpenAPI documentation ----
app.doc('/docs', {
  openapi: '3.0.0',
  info: { version: '1.0.0', title: 'Frostbound API', description: 'REST API of the Frostbound collaborative Christmas adventure' },
})
app.get('/reference', ScalarDocs)

export { app }
export default app
