// Rate-limit + CSRF/origin middleware test (in-process minimal Hono app, LOCAL test Postgres only via TEST_DATABASE_URL).
// NOTE: the rate_limits migration does not exist yet, so this test creates the table itself with `CREATE TABLE IF NOT EXISTS`
// DDL that mirrors src/schema/rateLimits.ts. Run: cd backend && bun scripts/ratelimit-e2e.ts
import { createTestDb } from './lib/testdb'
import { SQL } from 'bun'

let failures = 0, passes = 0
const check = (cond: unknown, label: string, extra?: unknown) => {
  if (cond) { passes++; console.log(`  ✓ ${label}`) } else { failures++; console.log(`  ✗ ${label}`, extra === undefined ? '' : JSON.stringify(extra).slice(0, 300)) }
}

const tdb = await createTestDb()
process.env.DATABASE_URL = tdb.url
process.env.BETTER_AUTH_SECRET = 'x'.repeat(48)
process.env.FRONTEND_ORIGIN = 'https://play.example.com, http://localhost:3000/'
process.env.DATA_BASE_URL ||= '/tmp'
const raw = new SQL({ url: tdb.url, max: 2 })
await raw.unsafe(`CREATE TABLE IF NOT EXISTS rate_limits (
  key text NOT NULL, window_start bigint NOT NULL, count integer NOT NULL DEFAULT 0, expires_at timestamptz NOT NULL,
  CONSTRAINT rate_limits_key_window_start_pk PRIMARY KEY (key, window_start));
  CREATE INDEX IF NOT EXISTS rate_limits_expires_idx ON rate_limits (expires_at);`)

const { Hono } = await import('hono')
const rl = await import('../src/middlewares/rateLimit')
const cs = await import('../src/middlewares/csrf')
const { closeDb } = await import('../src/db')
const { rateLimit, consume, consumeAll, rateLimitKeyForPair, policies } = rl

/** wait until the start of a fresh fixed window so a short test never straddles a boundary */
const align = async (sec: number) => { const left = sec - ((Date.now() / 1000) % sec); await Bun.sleep(Math.ceil((left + 0.05) * 1000)) }

try {
  const app = new Hono<any>()
  const mk = (name: string, limit: number, windowSec: number, failClosed = false) => ({ name, windows: [{ limit, windowSec }], failClosed })
  const A = mk('tA', 3, 2), B = mk('tB', 3, 2), U = mk('tU', 2, 30), CC = mk('tC', 50, 30), FO = mk('tFO', 1, 30), FC = mk('tFC', 1, 30, true)
  const asUser = (id: number) => async (c: any, next: any) => { if (c.req.header('x-test-user')) c.set('user', { id: Number(c.req.header('x-test-user')) }); return next() }
  app.use('*', asUser(0))
  app.get('/a', rateLimit(A), (c) => c.json({ ok: 1 }))
  app.get('/b', rateLimit(B), (c) => c.json({ ok: 1 }))
  app.get('/u', rateLimit(U), (c) => c.json({ ok: 1 }))
  app.get('/c', rateLimit(CC), (c) => c.json({ ok: 1 }))
  app.get('/fo', rateLimit(FO), (c) => c.json({ ok: 1 }))
  app.get('/fc', rateLimit(FC), (c) => c.json({ ok: 1 }))
  const get = (p: string, h: Record<string, string> = {}) => app.request(p, { headers: { 'x-forwarded-for': '9.9.9.9', ...h } })

  console.log('rate limit')
  await align(2)
  const codes = []; for (let i = 0; i < 5; i++) codes.push((await get('/a')).status)
  check(codes.join() === '200,200,200,429,429', 'allows 3 then 429', codes)
  const r = await get('/a'); const body: any = await r.json()
  const ra = Number(r.headers.get('retry-after'))
  check(r.status === 429 && body.error === 'RATE_LIMITED' && typeof body.message === 'string' && body.retryAfterSeconds === ra && ra >= 1 && ra <= 2, '429 body + Retry-After', { body, ra })
  check((await get('/b')).status === 200, 'policy isolation: other policy unaffected')
  await Bun.sleep(ra * 1000 + 100)
  check((await get('/a')).status === 200, 'recovers after window')

  console.log('subjects')
  for (let i = 0; i < 2; i++) await get('/u', { 'x-test-user': '1' })
  check((await get('/u', { 'x-test-user': '1' })).status === 429, 'user 1 limited')
  check((await get('/u', { 'x-test-user': '2' })).status === 200, 'user 2 independent')
  check((await get('/u', { 'x-test-user': '1', 'x-forwarded-for': '1.2.3.4' })).status === 429, 'user subject ignores IP')
  await get('/u', { 'x-forwarded-for': '5.5.5.5' }); await get('/u', { 'x-forwarded-for': '5.5.5.5' })
  check((await get('/u', { 'x-forwarded-for': '5.5.5.5' })).status === 429, 'anonymous limited by IP')
  check((await get('/u', { 'x-forwarded-for': '6.6.6.6' })).status === 200, 'other IP independent')
  check((await get('/u', { 'cf-connecting-ip': '5.5.5.5', 'x-forwarded-for': '7.7.7.7' })).status === 429, 'cf-connecting-ip preferred (same hash as 5.5.5.5)')
  check((await get('/u', { 'x-forwarded-for': '8.8.8.8, 5.5.5.5' })).status === 200, 'xff first hop only')
  const stored = await raw.unsafe(`SELECT key FROM rate_limits`)
  check(stored.every((x: any) => !/\d+\.\d+\.\d+\.\d+/.test(x.key)), 'no raw IPs stored', stored.slice(0, 3))
  check(rateLimitKeyForPair('abc-123') === rateLimitKeyForPair(' ABC-123 ') && !rateLimitKeyForPair('abc-123').includes('ABC'), 'pair key hashed + normalised')

  console.log('1 per minute / multi-window')
  const cp = (s: string) => policies.companionPair.windows.map((w) => ({ policy: 'tcp', subject: s, limit: w.limit, windowSec: w.windowSec }))
  const v1 = await consumeAll(cp('u:77')), v2 = await consumeAll(cp('u:77'))
  check(v1.ok && !v2.ok && v2.retryAfterSeconds >= 1 && v2.retryAfterSeconds <= 60, '1/min: second pair denied', v2)
  const hourRow = await raw.unsafe(`SELECT count FROM rate_limits WHERE key = 'tcp:3600:u:77'`)
  check(Number(hourRow[0]?.count) === 1, 'denied retry did not burn the hour quota (short-circuit)', hourRow)
  const inv = (room: string, user: string) => policies.emailInvite.windows.map((w) => ({ policy: 'tinv', subject: w.by === 'room' ? `room:${room}` : user, limit: w.limit, windowSec: w.windowSec }))
  check((await consumeAll(inv('R1', 'u:1'))).ok && (await consumeAll(inv('R1', 'u:2'))).ok, 'per-room window shared across users, different users own their per-user minute')

  console.log('atomicity')
  const res = await Promise.all(Array.from({ length: 50 }, () => get('/c')))
  const okN = res.filter((x) => x.status === 200).length
  check(okN === 50, '50 parallel under limit 50 all allowed', okN)
  const res2 = await Promise.all(Array.from({ length: 80 }, () => consume('tAtomic', 'u:9', { limit: 20, windowSec: 30 })))
  check(res2.filter((x) => x.ok).length === 20, '80 parallel hits, limit 20 -> exactly 20 allowed', res2.filter((x) => x.ok).length)

  console.log('db failure policy')
  await raw.unsafe(`ALTER TABLE rate_limits RENAME TO rate_limits_x`)
  const origErr = console.error; let logged = 0; console.error = () => { logged++ }
  const fo = await get('/fo'), fc = await get('/fc')
  console.error = origErr
  check(fo.status === 200 && logged >= 1, 'fails OPEN on db error (logged)', fo.status)
  check(fc.status === 503 && ((await fc.json()) as any).error === 'RATE_LIMIT_UNAVAILABLE', 'failClosed policy -> 503', fc.status)
  await raw.unsafe(`ALTER TABLE rate_limits_x RENAME TO rate_limits`)
  check((await get('/fo')).status === 200, 'works again after table back')
  await raw.unsafe(`UPDATE rate_limits SET expires_at = now() - interval '1 hour'`)
  await (await import('../src/repo/rateLimits')).RateLimitsRepo.prune()
  check(Number((await raw.unsafe(`SELECT count(*)::int AS n FROM rate_limits`))[0].n) === 0, 'prune removes expired rows')

  console.log('csrf / origin / content-type')
  const ap = new Hono()
  ap.use('*', cs.csrfGuard)
  ap.use('*', cs.requireJson({ allowPaths: { '/api/voice/transcribe': ['audio/', 'application/octet-stream', 'multipart/form-data'] } }))
  ap.all('*', (c) => c.json({ ok: true }))
  const post = (path: string, headers: Record<string, string> = {}, body: string | null = '{"a":1}', ct: string | null = 'application/json') =>
    ap.request(path, { method: 'POST', headers: { ...(ct ? { 'content-type': ct } : {}), ...(body ? { 'content-length': String(body.length) } : {}), ...headers }, body })
  let x = await post('/api/rooms', { origin: 'https://evil.example' })
  check(x.status === 403 && ((await x.json()) as any).error === 'CSRF_BLOCKED', 'bad Origin POST -> 403 CSRF_BLOCKED')
  check((await post('/api/rooms', { origin: 'https://play.example.com' })).status === 200, 'allowlisted Origin OK')
  check((await post('/api/rooms', { origin: 'http://localhost:3000' })).status === 200, 'allowlist normalises trailing slash entries')
  check((await post('/api/rooms')).status === 200, 'no Origin OK (curl/test)')
  check((await post('/api/rooms', { 'sec-fetch-site': 'cross-site' })).status === 403, 'Sec-Fetch-Site cross-site without Origin -> 403')
  check((await post('/api/rooms', { origin: 'https://play.example.com', 'sec-fetch-site': 'cross-site' })).status === 200, 'allowlisted Origin + cross-site (frontend on other site) OK')
  check((await post('/mcp', { origin: 'https://evil.example' })).status === 200, '/mcp exempt')
  check((await post('/api/companion/act', { origin: 'https://evil.example' })).status === 403, '/api/companion/act with bad Origin blocked')
  check((await post('/api/companion/act', { origin: 'https://play.example.com' })).status === 200, '/api/companion/act allowlisted Origin OK')
  check((await post('/api/companion/stream', { 'sec-fetch-site': 'cross-site' })).status === 200, '/api/companion/stream without Origin exempt')
  check((await ap.request('/api/rooms', { headers: { origin: 'https://evil.example' } })).status === 200, 'GET not guarded')
  x = await post('/api/rooms', {}, 'a=1', 'application/x-www-form-urlencoded')
  check(x.status === 415 && ((await x.json()) as any).error === 'UNSUPPORTED_MEDIA_TYPE', 'form body -> 415')
  check((await post('/api/rooms', {}, 'hi', 'text/plain')).status === 415, 'text/plain -> 415')
  check((await post('/api/rooms', {}, null, null)).status === 200, 'empty body passes')
  check((await post('/api/voice/transcribe', {}, 'xx', 'audio/webm;codecs=opus')).status === 200, 'transcribe accepts audio/*')
  check((await post('/api/voice/transcribe', {}, 'xx', 'application/octet-stream')).status === 200, 'transcribe accepts octet-stream')
  check((await post('/api/voice/transcribe', {}, 'xx', 'text/plain')).status === 415, 'transcribe rejects text/plain')
  const rq = (o?: string) => new Request('http://x/ws', { headers: o ? { origin: o } : {} })
  check(cs.checkUpgradeOrigin(rq()) && cs.checkUpgradeOrigin(rq('https://play.example.com')) && !cs.checkUpgradeOrigin(rq('https://evil.example')), 'checkUpgradeOrigin: absent ok, allowed ok, bad refused')
  check(cs.isOriginAllowed('https://play.example.com') && !cs.isOriginAllowed('https://play.example.com.evil.io') && !cs.isOriginAllowed(null), 'isOriginAllowed exactness')
} finally {
  await raw.close(); await closeDb().catch(() => {}); await tdb.drop()
}
console.log(`\n${passes} passed, ${failures} failed`)
process.exit(failures ? 1 : 0)
