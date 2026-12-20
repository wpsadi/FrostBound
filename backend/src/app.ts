import { OpenAPIHono } from '@hono/zod-openapi'
import { compress } from 'hono/compress'
import { cors } from 'hono/cors'
import { logger } from 'hono/logger'
import { requestId } from 'hono/request-id'
import { secureHeaders } from 'hono/secure-headers'
import { trimTrailingSlash } from 'hono/trailing-slash'
import { env } from '@/env'
import { errorHandler, notFoundHandler } from '@/middlewares/errors'
import { csrfGuard, requireJson } from '@/middlewares/csrf'
import { globalRateLimit } from '@/middlewares/rateLimit'
import { authRouter } from '@/routes/auth.routes'
import { companionRouter } from '@/routes/companion.routes'
import { healthRouter } from '@/routes/health.routes'
import { jobsRouter } from '@/routes/jobs.routes'
import { meRouter } from '@/routes/me.routes'
import { publicRoomsRouter } from '@/routes/publicRooms.routes'
import { roomsRouter } from '@/routes/rooms.routes'
import { storybookRouter } from '@/routes/storybook.routes'
import { translateRouter } from '@/routes/translate.routes'
import { voiceRouter } from '@/routes/voice.routes'
import { waysRouter } from '@/routes/ways.routes'
import { registerCompanionAct, registerMcp } from '@/mcp'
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

// Origin allowlist for state-changing requests (MCP exempt; companion act/stream exempt only without an Origin), then JSON-only bodies
// (the voice clip is the one audio body), then the global limiter (policies.default per IP for anonymous traffic; signed-in traffic is
// counted per user inside each authed router; health/docs/MCP entry points are exempt, see middlewares/rateLimit.ts).
app.use('*', csrfGuard)
const jsonOnly = requireJson({ allowPaths: { '/api/voice/transcribe': ['audio/', 'application/octet-stream'] } })
app.use('*', (c, next) => (c.req.path === '/mcp' || c.req.path.startsWith('/mcp/') ? next() : jsonOnly(c, next)))
app.use('*', globalRateLimit)

// ---- errors ----
app.notFound(notFoundHandler)
app.onError(errorHandler)

// ---- routes ----
app.route('/', healthRouter) // GET /health and the legacy alias GET /api/health
app.route('/api/auth', authRouter) // login / logout / me / avatar, then better-auth's allow-listed handler
// public routes under /api/rooms come BEFORE the authed rooms router (whose use('*', requireUser) would shadow them)
app.route('/api/rooms', publicRoomsRouter) // GET /{code}/invite
app.route('/api/rooms', storybookRouter) // GET /{code}/storybook
// AI companions (docs/COMPANION.md): remote MCP at /mcp + /api/companion/act|stream|tools (pairing-code auth), BEFORE companionRouter
registerMcp(app)
registerCompanionAct(app)
app.route('/api/rooms', roomsRouter) // /open and /leave are registered before /{code} inside
app.route('/api/jobs', jobsRouter)
app.route('/api/ways', waysRouter)
app.route('/api/me', meRouter)
app.route('/api/translate', translateRouter)
app.route('/api/companion', companionRouter)
app.route('/api/voice', voiceRouter)

// ---- OpenAPI documentation ----
app.doc('/docs', {
  openapi: '3.0.0',
  info: { version: '1.0.0', title: 'Frostbound API', description: 'REST API of the Frostbound collaborative Christmas adventure' },
})
app.get('/reference', ScalarDocs)

export { app }
export default app
