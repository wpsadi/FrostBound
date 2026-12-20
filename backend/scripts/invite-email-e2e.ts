// POST /api/rooms/:code/invite-email — in-process router (stub auth), local test Postgres, in-process SMTP sink. Never sends real email.
// Run: cd backend && bun scripts/invite-email-e2e.ts
import { SQL } from 'bun'
import { createTestDb } from './lib/testdb'
import { startSink } from './lib/smtpsink'

let fails = 0
const out = console.log.bind(console)
const ok = (c: unknown, m: string, x?: unknown) => { if (c) out('  ok  ' + m); else { fails++; out('FAIL  ' + m, x === undefined ? '' : JSON.stringify(x).slice(0, 300)) } }

const tdb = await createTestDb()
process.env.DATABASE_URL = tdb.url
process.env.BETTER_AUTH_SECRET = 'x'.repeat(48)
process.env.FRONTEND_ORIGIN = 'https://play.example.com, http://localhost:3000'
process.env.DATA_BASE_URL ||= new URL('..', import.meta.url).pathname.replace(/\/$/, '')
for (const k of Object.keys(process.env)) if (/^(OPENAI_|SMTP_|EMAIL_FROM)/.test(k)) delete process.env[k]
const sink = await startSink()

try {
  const { runMigrations, sql, db } = await import('../src/db')
  await runMigrations()
  const raw = new SQL({ url: tdb.url, max: 1 })
  await raw.unsafe(`CREATE TABLE IF NOT EXISTS rate_limits (
    key text NOT NULL, window_start bigint NOT NULL, count integer NOT NULL DEFAULT 0, expires_at timestamptz NOT NULL,
    CONSTRAINT rate_limits_key_window_start_pk PRIMARY KEY (key, window_start));
    CREATE INDEX IF NOT EXISTS rate_limits_expires_idx ON rate_limits (expires_at);`)

  const { OpenAPIHono } = await import('@hono/zod-openapi')
  const { inviteByEmailRoute, inviteByEmailHandler } = await import('../src/controllers/rooms.controllers/inviteByEmail')
  const { defaultHook } = await import('../src/utils/default-hook')
  const { UsersRepo } = await import('../src/repo/users')
  const { Email } = await import('../src/utils/email')
  const R = await import('../src/game/rooms')
  const { loadWays, ensureWay } = await import('../src/ways')

  const app = new OpenAPIHono<any>({ defaultHook })
  app.use('*', async (c, next) => {
    const id = c.req.header('x-test-user')
    if (!id) return c.json({ error: 'Not signed in' }, 401)
    c.set('user', await UsersRepo.byId(Number(id)))
    return next()
  })
  app.openapi(inviteByEmailRoute, inviteByEmailHandler)

  await loadWays()
  const way = (await ensureWay(1))!
  const mkUser = async (name: string) => (await UsersRepo.create(name, 'x', '{}'))!
  const evilName = 'Eve<script>alert(1)</script>'
  const host = await mkUser(evilName)
  const room = await R.createRoom(host, { way: { ...way, title: 'Tale <b>"bold"</b> & co' }, customWay: true, name: 'T', pace: 'normal' as any, trickster: false })
  const code = room.code
  const members: number[] = [host.id]
  for (let i = 0; i < 5; i++) { const u = await mkUser('m' + i); await R.joinRoom(u, code); members.push(u.id) }
  const stranger = await mkUser('stranger')
  const otherRoom = await R.createRoom(await mkUser('other'), { way, customWay: false, name: 'O', pace: 'normal' as any, trickster: false })
  void otherRoom
  let next = 0
  const fresh = () => String(members[next++]!)   // each scenario gets a user with an untouched per-minute quota
  const post = (uid: string | null, body: unknown, c = code) => app.request(`/${c}/invite-email`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(uid ? { 'x-test-user': uid } : {}) }, body: JSON.stringify(body),
  })
  const quota = async () => Number((await raw.unsafe(`SELECT coalesce(sum(count),0) n FROM rate_limits`))[0].n)
  const align = async () => { const left = 60 - ((Date.now() / 1000) % 60); if (left < 4) await Bun.sleep((left + 0.2) * 1000) }
  const logs: string[] = []
  const capture = <T>(f: () => Promise<T>) => async () => { const a = console.log, b = console.error, w = console.warn; console.log = console.error = console.warn = (...x: any[]) => logs.push(x.join(' ')); try { return await f() } finally { console.log = a; console.error = b; console.warn = w } }
  const qp = (x: string) => x.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))

  out('not configured')
  Email.override = { host: '', from: '' }
  const q0 = await quota()
  let r = await post(fresh(), { emails: ['a@example.org'] })
  let j: any = await r.json()
  ok(r.status === 503 && j.error === 'EMAIL_NOT_CONFIGURED' && j.message === "Email isn't set up yet", '503 EMAIL_NOT_CONFIGURED', j)
  ok((await quota()) === q0, 'no rate-limit quota consumed')
  Email.override = { host: '127.0.0.1', port: sink.port, secure: false, user: '', pass: '', from: 'Frostbound <no-reply@frostbound.test>' }

  out('auth / membership / validation')
  await align()
  ok((await post(null, { emails: ['a@example.org'] })).status === 401, 'no auth -> 401 (stub)')
  r = await post(String(stranger.id), { emails: ['a@example.org'] }); ok(r.status === 403, 'non-member 403', await r.clone().json())
  r = await post(String(members[1]), { emails: ['a@example.org'] }, 'ZZZZZ'); ok(r.status === 404, 'unknown room 404')
  const bad = fresh()
  r = await post(bad, { emails: ['not-an-email'] }); j = await r.json(); ok(r.status === 400 && j.error === 'INVALID_INPUT' && j.message, 'invalid email 400', j)
  r = await post(bad, { emails: Array.from({ length: 6 }, (_, i) => `u${i}@example.org`) }); j = await r.json(); ok(r.status === 400 && j.error === 'INVALID_INPUT', '6 emails 400', j)
  r = await post(bad, { emails: [] }); ok(r.status === 400, 'empty list 400')
  r = await post(bad, {}); ok(r.status === 400, 'missing emails 400')
  ok(sink.messages.length === 0 && (await quota()) === q0, 'invalid input sent nothing and burned no quota')

  out('happy path + dedupe + injection + client-supplied fields ignored')
  const hp = String(host.id)
  const logged = await capture(async () => post(hp, {
    emails: ['  Friend@Example.org ', 'friend@example.org', 'pal@example.net'],
    subject: 'HACKED SUBJECT', text: 'HACKED BODY', link: 'https://evil.example/phish', from: 'ceo@evil.example', html: '<b>x</b>', sender: 'x',
  }))()
  j = await logged.json()
  ok(logged.status === 200 && j.ok === true, '200 {ok:true}', j)
  ok(sink.messages.length === 2, 'deduped: exactly 2 mails', sink.messages.length)
  const rcpts = sink.messages.map((m) => m.rcpt.join()).join(' ').toLowerCase()
  ok(rcpts.includes('friend@example.org') && rcpts.includes('pal@example.net'), 'recipients normalised/lowercased')
  const d = qp(sink.messages[0]!.data)
  if (process.env.DBG) out(d.slice(0, 1500))
  const head = d.split(/\r\n\r\n/)[0]!
  ok(/content-type: text\/plain/i.test(d) && /content-type: text\/html/i.test(d), 'text + html parts')
  const rawHead = sink.messages[0]!.data.split(/\r\n\r\n/)[0]!.replace(/\r\n[ \t]+/g, ' ')
  const subj = (/^Subject: (.*)$/im.exec(rawHead)?.[1] ?? '').replace(/\?= =\?UTF-8\?Q\?/g, '').replace(/^=\?UTF-8\?Q\?|\?=$/g, '').replace(/_/g, ' ').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
  ok(/^Eve.*invited you to Tale .*Frostbound/.test(subj) && !/[\r\n]/.test(subj), 'subject has inviter + room title', subj)
  const expectLink = `https://play.example.com/room/${code}`
  ok(d.includes(expectLink), 'exact link in body'); ok(d.includes(code), 'room code in body')
  ok(!d.includes('evil') && !/HACKED/.test(d), 'client link/subject/body/from ignored')
  ok(sink.messages[0]!.from.includes('no-reply@frostbound.test'), 'sender is the server-configured one', sink.messages[0]!.from)
  const html = d.slice(d.search(/content-type: text\/html/i))
  ok(!html.includes('<script>') && !html.includes('<b>"bold"</b>') && html.includes('Eve&lt;script&gt;') && html.includes('&lt;b&gt;&quot;bold&quot;&lt;/b&gt;'), 'HTML injection (username/title) escaped')
  ok(!logs.join('\n').match(/friend@example|pal@example/i) && logs.some((l) => /f\*\*\*@example\.org/.test(l)), 'logs only masked addresses', logs.slice(0, 5))

  out('rate limits')
  await align()
  const rl = fresh()
  r = await post(rl, { emails: ['one@example.org'] }); ok(r.status === 200, 'first ok')
  r = await post(rl, { emails: ['two@example.org'] }); j = await r.json()
  ok(r.status === 429 && j.error === 'RATE_LIMITED' && j.retryAfterSeconds >= 1 && Number(r.headers.get('retry-after')) === j.retryAfterSeconds, '2nd within minute -> 429 + Retry-After', j)
  const keys = await raw.unsafe(`SELECT key FROM rate_limits`)
  ok(keys.every((k: any) => !/@/.test(k.key)), 'no addresses in rate_limits keys')

  out('disposable domains: generic 200, nothing sent')
  const n0 = sink.messages.length
  r = await post(fresh(), { emails: ['x@mailinator.com', 'y@sub.guerrillamail.com'] }); j = await r.json()
  ok(r.status === 200 && j.ok === true && sink.messages.length === n0, 'disposable -> 200, no mail', { s: r.status, n: sink.messages.length - n0 })

  out('transport failure -> 502; partial failure -> 200')
  const dead = await startSink(); const deadPort = dead.port; dead.stop()
  Email.override = { ...Email.override!, port: deadPort }
  const nf = fresh()
  const rr = await capture(() => post(nf, { emails: ['a@example.org', 'b@example.org'] }))()
  if (rr.status !== 502) out(rr.status, await rr.clone().text(), logs.slice(-5)); j = await rr.json(); ok(rr.status === 502 && j.error === 'EMAIL_SEND_FAILED', 'SMTP down -> 502 EMAIL_SEND_FAILED', j)
  ok(!logs.join('\n').match(/a@example\.org|b@example\.org/), 'failure logs masked')
  Email.override = { ...Email.override!, port: sink.port }
} catch (e) { fails++; out('FAIL  exception', (e as Error).stack) } finally {
  sink.stop()
  try { const { sql } = await import('../src/db'); await sql.end({ timeout: 2 }) } catch {}
  await tdb.drop()
}
out(fails ? `\n${fails} FAILED` : '\nALL PASSED')
process.exit(fails ? 1 : 0)
