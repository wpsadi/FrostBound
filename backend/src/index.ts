import { app } from './app'
import { env } from './env'
import { initRepos, hookShutdownSignals, onShutdown } from './repo'
import { userFromToken } from './auth'
import { loadWays } from './ways'
import * as ai from './ai'
import { websocket, attachServer, type WsData } from './ws'
import { voiceUpgradeData } from './voice'
import { startPrewarm, preloadShippedTr } from './i18n/ways'
import { checkUpgradeOrigin } from './middlewares/csrf'
import { clientIp, consumePolicy, ipSubject, policies } from './middlewares/rateLimit'
import { Email } from './utils/email'

process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e))
process.on('uncaughtException', (e) => console.error('[uncaughtException]', e))

await loadWays() // static content from DATA_BASE_URL | S3_PUBLIC_URL (boot fails loudly if unavailable)
await preloadShippedTr()
Email.warnIfPartial()
// Postgres: migrate, then warm the in-memory read caches (chat ids, translation memos) BEFORE the first request is served
await initRepos()
hookShutdownSignals() // SIGTERM/SIGINT: stop accepting, persist every dirty room, drain the write queue, close the pool

/** /ws and /voice upgrades: origin allowlist (browsers always send Origin), per-IP connect limit, token auth (?token=). Returns a Response to refuse, or null to proceed. */
async function gateUpgrade(req: Request, srv: Bun.Server<WsData>, url: URL) {
  if (!checkUpgradeOrigin(req)) return new Response('Origin not allowed', { status: 403 })
  const v = await consumePolicy(policies.wsConnect, ipSubject(clientIp(req, { env: srv })))
  if (!v.ok) return new Response('Too many connections', { status: v.unavailable ? 503 : 429, headers: { 'Retry-After': String(v.retryAfterSeconds) } })
  const user = await userFromToken(url.searchParams.get('token'))
  return user ?? new Response('Unauthorized', { status: 401 })
}

const server = Bun.serve<WsData>({
  hostname: process.env.HOST || undefined,
  port: env.port,
  idleTimeout: 120,
  async fetch(req, srv) {
    const url = new URL(req.url)
    if (url.pathname === '/ws' || url.pathname === '/voice') {
      const user = await gateUpgrade(req, srv, url)
      if (user instanceof Response) return user
      const code = (url.searchParams.get('room') ?? '').toUpperCase()
      if (url.pathname === '/ws') {
        if (!code || user.room_code !== code) return new Response('Unauthorized', { status: 401 })
        if (srv.upgrade(req, { data: { userId: user.id, username: user.username, code } })) return
      } else {
        // realtime voice relay (docs/VOICE.md): same token auth as /ws; membership is enforced in voice.ts (4003)
        if (!code) return new Response('Unauthorized', { status: 401 })
        if (srv.upgrade(req, { data: voiceUpgradeData(user, code.slice(0, 12), url.searchParams.get('listen') === '1') })) return
      }
      return new Response('Upgrade failed', { status: 400 })
    }
    return app.fetch(req, srv)
  },
  websocket,
})
attachServer(server)
onShutdown(() => { void server.stop() }) // stop accepting new connections (open sockets / SSE are closed by process exit after the flush)
// low-priority Hinglish pre-translation of the tales recent rooms play (TR_PREWARM=0 disables; skipped in tests via FB_TEST_JUDGE)
if (!process.env.FB_TEST_JUDGE) startPrewarm()
console.log(`❄️  Frostbound backend on http://localhost:${server.port} (AI ${ai.aiEnabled() ? 'on' : 'OFF'})`)
