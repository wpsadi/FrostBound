/**
 * Origin / CSRF / content-type guards.
 * Auth is a Bearer JWT held by the frontend (no cookies from the backend), so classic CSRF is largely moot; the allowlist is applied anyway
 * (defence in depth, and it blocks stray cross-origin browser writes). Requests with NO Origin and no browser markers (curl, server tests,
 * MCP clients) pass.
 */
import type { MiddlewareHandler, Context } from 'hono'
import { csrf } from 'hono/csrf'
import { env } from '../env'

const STATE_CHANGING = /^(POST|PUT|PATCH|DELETE)$/
const norm = (o: string) => o.trim().replace(/\/+$/, '').toLowerCase()
/** Allowlist = env.frontendOrigins, read lazily on every call. */
export const isOriginAllowed = (origin: string | null | undefined): boolean =>
  !!origin && env.frontendOrigins.some((a) => norm(a) === norm(origin))

/** /ws and /voice upgrades: an Origin header that is not allowlisted is refused; no Origin (native / test clients) is allowed. */
export function checkUpgradeOrigin(req: Request): boolean {
  const o = req.headers.get('origin')
  return o == null || o === '' ? true : isOriginAllowed(o)
}

/** Paths that skip the guard entirely: MCP clients are non-browser (pairing-code auth). */
const exemptAlways = (path: string) => path === '/mcp' || path.startsWith('/mcp/')
/** Paths that skip the guard ONLY when the request has no Origin (non-browser callers); an Origin, if sent, must be allowlisted as usual. */
const exemptWithoutOrigin = (path: string) => path === '/api/companion/act' || path === '/api/companion/stream'

const honoCsrf = csrf({ origin: (origin) => isOriginAllowed(origin), secFetchSite: (s) => s === 'same-origin' })

export const csrfGuard: MiddlewareHandler = async (c, next) => {
  if (!STATE_CHANGING.test(c.req.method)) return next()
  const path = c.req.path
  if (exemptAlways(path)) return next()
  const origin = c.req.header('origin')
  const site = c.req.header('sec-fetch-site')
  if (!origin) {
    // Non-browser (no markers) passes. A browser marker without Origin (cross-site) is refused unless exempt-without-origin... which is the same case, so exempt wins.
    if (site === 'cross-site' && !exemptWithoutOrigin(path)) return c.json({ error: 'CSRF_BLOCKED' }, 403)
    return next()
  }
  if (!isOriginAllowed(origin)) return c.json({ error: 'CSRF_BLOCKED' }, 403)
  return honoCsrf(c, next) // allowlisted: hono's check on form-type bodies passes via the same allowlist
}

/** Reject non-JSON bodies on POST/PUT/PATCH with 415. `allow` = extra content-type prefixes (e.g. 'audio/', 'multipart/form-data', 'application/octet-stream') or a function by path. */
export function requireJson(opts: { allow?: string[]; allowPaths?: Record<string, string[]> } = {}): MiddlewareHandler {
  return async (c: Context, next) => {
    const m = c.req.method
    if (m !== 'POST' && m !== 'PUT' && m !== 'PATCH') return next()
    const hasBody = (Number(c.req.header('content-length') ?? 0) > 0) || !!c.req.header('transfer-encoding')
    if (!hasBody) return next()
    const ct = (c.req.header('content-type') ?? '').toLowerCase().trim()
    const allow = [...(opts.allow ?? []), ...(opts.allowPaths?.[c.req.path] ?? [])]
    const ok = /^application\/([\w.+-]+\+)?json\b/.test(ct) || allow.some((a) => ct.startsWith(a.toLowerCase()))
    if (!ok) return c.json({ error: 'UNSUPPORTED_MEDIA_TYPE', message: 'Send application/json.' }, 415)
    return next()
  }
}
