/**
 * Postgres-backed fixed-window rate limiting. No in-memory counters: every hit is ONE atomic UPSERT (repo/rateLimits.ts).
 * - `rateLimit(policy)`            Hono middleware (subject = signed-in user id, else HMAC-hashed client IP).
 * - `consume` / `consumeAll`        for non-Hono entry points (WS upgrade, SSE, MCP, email invite ...).
 * Failure policy: if the database errors the limiter FAILS OPEN (console.error) unless the policy is `failClosed`.
 */
import { createHmac } from 'node:crypto'
import type { MiddlewareHandler } from 'hono'
import { env } from '../env'
import { RateLimitsRepo } from '../repo/rateLimits'
import type { AppEnv } from '@/utils/app-context'

export type Window = { limit: number; windowSec: number; /** which subject: default = the request subject; 'room' = extra.room */ by?: 'subject' | 'room' }
export type Policy = { name: string; windows: Window[]; failClosed?: boolean }
export type Check = { policy: string; subject: string; limit: number; windowSec: number; failClosed?: boolean }
export type Verdict = { ok: boolean; policy: string; limit: number; count: number; remaining: number; retryAfterSeconds: number; unavailable?: boolean; failedOpen?: boolean }

const w = (limit: number, windowSec: number, by?: 'room'): Window => ({ limit, windowSec, by })
/** Named presets. Shortest window first (consumeAll short-circuits on the first denial, so a rejected retry does not burn the longer quotas). */
export const policies = {
  default: { name: 'default', windows: [w(300, 60)] },
  auth: { name: 'auth', windows: [w(10, 60)], failClosed: true },
  roomCreate: { name: 'roomCreate', windows: [w(5, 60)] },
  roomJoin: { name: 'roomJoin', windows: [w(20, 60)] },
  activity: { name: 'activity', windows: [w(60, 60)] },
  chat: { name: 'chat', windows: [w(20, 60)] },
  /** chat send over WS (consume per user): generous burst */
  chatBurst: { name: 'chatBurst', windows: [w(10, 1)] },
  companionPair: { name: 'companionPair', windows: [w(1, 60), w(10, 3600)], failClosed: true },
  voiceTranscribe: { name: 'voiceTranscribe', windows: [w(20, 60)] },
  emailInvite: { name: 'emailInvite', windows: [w(1, 60), w(10, 3600), w(20, 86400, 'room')], failClosed: true },
  s3Upload: { name: 's3Upload', windows: [w(10, 60)] },
  wsConnect: { name: 'wsConnect', windows: [w(30, 60)] },
  mcp: { name: 'mcp', windows: [w(120, 60)] },
} satisfies Record<string, Policy>

/* ---------- subjects ---------- */
/** HMAC-SHA256 with the server secret, hex, truncated to 32 chars. Raw IPs / pairing codes are never stored. */
export const hashSubject = (raw: string) => createHmac('sha256', env.authSecret).update(raw).digest('hex').slice(0, 32)
export const rateLimitKeyForPair = (code: string) => `pair:${hashSubject('pair:' + code.trim().toUpperCase())}`
export const userSubject = (id: string | number) => `u:${id}`
export const ipSubject = (ip: string) => `ip:${hashSubject('ip:' + ip)}`

/** Client IP: cf-connecting-ip, else the first x-forwarded-for hop (trust assumes the backend sits behind our own proxy), else the socket address. */
export function clientIp(req: Request, c?: { env?: unknown }): string {
  const cf = req.headers.get('cf-connecting-ip')?.trim()
  if (cf) return cf
  const xff = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  if (xff) return xff
  const srv = c?.env as { requestIP?: (r: Request) => { address: string } | null } | undefined
  try { return srv?.requestIP?.(req)?.address ?? 'unknown' } catch { return 'unknown' }
}

/* ---------- pruning ---------- */
function maybePrune() {
  if (Math.random() >= 0.01) return
  RateLimitsRepo.prune().catch((e) => console.error('[rateLimit] prune failed:', (e as Error).message))
}

/* ---------- core ---------- */
/** RATE_LIMIT_SCALE (default 1) multiplies every limit: test backends set it high so many users on one IP never trip it. Read on each call. */
const scale = () => { const n = Number(process.env.RATE_LIMIT_SCALE); return Number.isFinite(n) && n > 0 ? n : 1 }

export async function consume(policyName: string, subject: string, o0: { limit: number; windowSec: number; failClosed?: boolean }): Promise<Verdict> {
  const o = { ...o0, limit: Math.round(o0.limit * scale()) }
  const base = { policy: policyName, limit: o.limit }
  try {
    const h = await RateLimitsRepo.hit(`${policyName}:${o.windowSec}:${subject}`, o.windowSec)
    maybePrune()
    const ok = h.count <= o.limit
    const retry = Math.max(1, Math.ceil(h.windowStart + o.windowSec - h.nowSec))
    return { ...base, ok, count: h.count, remaining: Math.max(0, o.limit - h.count), retryAfterSeconds: ok ? 0 : retry }
  } catch (e) {
    console.error(`[rateLimit] database error on "${policyName}" (${o.failClosed ? 'failing closed' : 'failing open'}):`, (e as Error).message)
    return o.failClosed
      ? { ...base, ok: false, count: 0, remaining: 0, retryAfterSeconds: 5, unavailable: true }
      : { ...base, ok: true, count: 0, remaining: o.limit, retryAfterSeconds: 0, failedOpen: true }
  }
}

/** Evaluate several windows in order; stops at the first denial and returns it (else the last, tightest-remaining ok verdict). */
export async function consumeAll(checks: Check[]): Promise<Verdict> {
  let last: Verdict | null = null
  for (const c of checks) {
    const v = await consume(c.policy, c.subject, c)
    if (!v.ok) return v
    if (!last || v.remaining < last.remaining) last = v
  }
  return last ?? { ok: true, policy: '', limit: 0, count: 0, remaining: 0, retryAfterSeconds: 0 }
}

/** Evaluate every window of a policy for `subject` (`extra.room` feeds `by: 'room'` windows). */
export function consumePolicy(p: Policy, subject: string, extra: { room?: string } = {}): Promise<Verdict> {
  return consumeAll(p.windows.map((x) => ({
    policy: p.name, limit: x.limit, windowSec: x.windowSec, failClosed: p.failClosed,
    subject: x.by === 'room' ? `room:${extra.room ?? 'none'}` : subject,
  })))
}

export const limitedBody = (v: Verdict) => v.unavailable
  ? { error: 'RATE_LIMIT_UNAVAILABLE', message: 'Please try again in a moment.', retryAfterSeconds: v.retryAfterSeconds }
  : { error: 'RATE_LIMITED', message: `Too many requests. Try again in ${v.retryAfterSeconds}s.`, retryAfterSeconds: v.retryAfterSeconds }

/** Hono middleware factory: `app.use('/api/rooms', rateLimit(policies.roomCreate))`. */
export function rateLimit(policy: Policy | keyof typeof policies = policies.default): MiddlewareHandler<AppEnv> {
  const p: Policy = typeof policy === 'string' ? policies[policy] : policy
  return async (c, next) => {
    const user = c.get('user') as { id?: number | string } | undefined
    const subject = user?.id != null ? userSubject(user.id) : ipSubject(clientIp(c.req.raw, c))
    const v = await consumePolicy(p, subject)
    if (v.ok) {
      c.header('X-RateLimit-Limit', String(v.limit))
      c.header('X-RateLimit-Remaining', String(v.remaining))
      return next()
    }
    c.header('Retry-After', String(v.retryAfterSeconds))
    return c.json(limitedBody(v), v.unavailable ? 503 : 429)
  }
}

/** Paths the global default limiter skips: health/docs, and the pairing-code entry points that consume policies.mcp themselves. */
const GLOBAL_SKIP = /^\/(health|api\/health|docs|reference|mcp(\/|$)|api\/companion\/(act|stream|tools)$)/

/**
 * Global backstop: policies.default per client IP for everything that is NOT signed-in traffic. Requests carrying a Bearer token are counted
 * per USER by the `rateLimit(policies.default)` each authed router runs after requireUser (players behind one NAT must not share a quota);
 * a bad/expired token is counted per IP in requireUser instead.
 */
export const globalRateLimit: MiddlewareHandler<AppEnv> = (c, next) => {
  if (GLOBAL_SKIP.test(c.req.path) || c.req.method === 'OPTIONS') return next()
  if (c.req.header('authorization')?.startsWith('Bearer ')) return next()
  return rateLimit(policies.default)(c, next)
}
