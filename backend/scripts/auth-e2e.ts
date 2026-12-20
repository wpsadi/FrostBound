// better-auth integration test. Boots a THROWAWAY backend (local test Postgres only, AI off) and checks the public auth contract:
// login auto-register, re-login, wrong password, legacy bcrypt hash import (boot step + lazy), logout revokes sessions in the DB
// (REST + WS + voice), expired / garbage tokens, username case-insensitivity, game user <-> auth user link, rate limit, no caching.
//   cd backend && bun scripts/auth-e2e.ts
import { join } from 'node:path'
import { SQL } from 'bun'
import { pickPort, testDb, aiOffEnv } from './testenv'

let failures = 0, passes = 0
const check = (cond: unknown, label: string, extra?: unknown) => {
  if (cond) { passes++; console.log(`  ✓ ${label}`) } else { failures++; console.log(`  ✗ ${label}`, extra === undefined ? '' : JSON.stringify(extra).slice(0, 300)) }
}
const dbUrl = await testDb('auth')
const db = new SQL({ url: dbUrl, max: 2 })
const PORT = pickPort()
const B = `http://127.0.0.1:${PORT}`
let server: ReturnType<typeof Bun.spawn> | null = null
async function boot() {
  server = Bun.spawn(['bun', '--no-env-file', 'src/index.ts'], { cwd: join(import.meta.dir, '..'), env: aiOffEnv({ PORT: String(PORT), DATABASE_URL: dbUrl, AUTH_LOGIN_RATE_MAX: '15' }), stdout: 'ignore', stderr: 'inherit' })
  for (let i = 0; i < 100; i++) { if (await fetch(`${B}/api/health`).then((r) => r.ok, () => false)) return; await Bun.sleep(200) }
  throw new Error('backend did not come up')
}
async function stop() { server?.kill(); await server?.exited; server = null }
process.on('exit', () => server?.kill())

const post = (path: string, body: unknown, headers: Record<string, string> = {}) => fetch(`${B}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
const login = async (u: string, p: string) => { const r = await post('/api/auth/login', { username: u, password: p }); return { status: r.status, body: (await r.json()) as any } }
const me = (t: string) => fetch(`${B}/api/auth/me`, { headers: { authorization: `Bearer ${t}` } })
const wsOpens = (url: string) => new Promise<boolean>((res) => {
  const w = new WebSocket(url)
  const t = setTimeout(() => { w.close(); res(false) }, 4000)
  w.onopen = () => { clearTimeout(t); w.close(); res(true) }
  w.onerror = () => { clearTimeout(t); res(false) }
  w.onclose = () => { clearTimeout(t); res(false) }
})

await boot()
const sfx = Math.random().toString(36).slice(2, 7)
const uname = 'Ann_' + sfx

console.log('signup / login')
let r = await login(uname, 'secret1')
check(r.status === 200 && r.body.created === true && typeof r.body.token === 'string', 'unknown username auto-registers (created:true)', r)
check(r.body.user?.username === uname && 'roomCode' in r.body, 'response has publicUser + roomCode')
const tok1 = r.body.token as string
let r2 = await login(uname, 'secret1')
check(r2.status === 200 && r2.body.created === false && r2.body.user.id === r.body.user.id, 're-login works (created:false, same game id)')
const tok2 = r2.body.token as string
check(tok1 !== tok2, 'each login is its own session')
check((await login(uname, 'WRONGpass')).status === 400, 'wrong password rejected (400)')
check((await login(uname.toUpperCase(), 'secret1')).body.created === false, 'username case-insensitive (UPPER logs into same account)')
check((await login('ab', 'secret1')).status === 400 && (await login('okname1', 'abc')).status === 400 && (await login('bad name!', 'secret1')).status === 400, 'username / password validity rules unchanged')
const m = await me(tok1)
check(m.status === 200 && (await m.json() as any).user.username === uname, 'GET /api/auth/me with bearer')

console.log('db link')
const rows = await db`select u.id, u.auth_user_id, a.username, a.email, a.display_username, a.email_verified from users u join "user" a on a.id = u.auth_user_id where lower(u.username) = ${uname.toLowerCase()}`
check(rows.length === 1 && rows[0].username === uname.toLowerCase() && rows[0].display_username === uname, 'game user linked to auth user (username lower, display keeps case)', rows)
check(rows[0]?.email === `${uname.toLowerCase()}@users.frostbound.invalid` && rows[0]?.email_verified === false, 'placeholder email, unverified')
const acc = await db`select password from account where user_id = ${rows[0].auth_user_id} and provider_id = 'credential'`
check(acc.length === 1 && String(acc[0].password).startsWith('$2'), 'credential account holds a bcrypt hash')
check((await db`select count(*)::int n from session where user_id = ${rows[0].auth_user_id}`)[0].n >= 2, 'sessions are rows in Postgres')
check((await db`select count(*)::int n from users where auth_user_id is null`)[0].n === 0, 'no unlinked game users')

console.log('legacy hash import')
const legacyHash = await Bun.password.hash('oldpass9', { algorithm: 'bcrypt', cost: 8 }) // exactly what the pre-better-auth login stored
const av = JSON.stringify({ body: '#e63946', accent: '#ffffff', hat: 'none', scarf: true })
await db`insert into users (username, pass_hash, avatar, created_at) values (${'Legacy_' + sfx}, ${legacyHash}, ${av}, ${Date.now()})`
await stop(); await boot() // the boot step imports it
const lu = await db`select u.id, u.auth_user_id, a.username from users u left join "user" a on a.id = u.auth_user_id where u.username = ${'Legacy_' + sfx}`
check(lu[0]?.auth_user_id && lu[0].username === ('legacy_' + sfx).toLowerCase(), 'boot step imported the legacy user', lu)
check((await login('Legacy_' + sfx, 'nope1234')).status === 400, 'legacy user: wrong password rejected')
const lr = await login('legacy_' + sfx, 'oldpass9')
check(lr.status === 200 && lr.body.created === false && lr.body.user.id === lu[0].id, 'legacy user logs in with the OLD hash (no re-hash)', lr)
const lh = await db`select password from account where user_id = ${lu[0].auth_user_id}`
check(lh[0].password === legacyHash, 'stored hash untouched')
// a legacy row appearing while the server runs is linked lazily at its first login
const h2 = await Bun.password.hash('oldpass8', { algorithm: 'bcrypt', cost: 8 })
await db`insert into users (username, pass_hash, avatar, created_at) values (${'Late_' + sfx}, ${h2}, ${av}, ${Date.now()})`
const lt = await login('Late_' + sfx, 'oldpass8')
check(lt.status === 200 && lt.body.created === false, 'late legacy row linked + logs in lazily', lt)
check((await db`select count(*)::int n from users where auth_user_id is null`)[0].n === 0, 'idempotent: every game user linked')
const cnt = await db`select (select count(*)::int from users) g, (select count(*)::int from "user") a`
check(cnt[0].g === cnt[0].a, 'auth users == game users', cnt)

console.log('tokens: garbage / expired / no cache')
for (const bad of ['', 'garbage', 'abc.def', tok1 + 'x', 'a'.repeat(600)]) check((await me(bad)).status === 401, `bad token 401 (${bad.slice(0, 12) || 'empty'})`)
check((await fetch(`${B}/api/auth/me`)).status === 401, 'no Authorization header 401')
const t3 = (await login(uname, 'secret1')).body.token as string
check((await me(t3)).status === 200, 'fresh token valid')
await db`update session set expires_at = now() - interval '1 minute' where token = ${decodeURIComponent(t3).split('.')[0]}`
check((await me(t3)).status === 401, 'expired session 401 immediately (DB read each request, no cache)')

console.log('ws / voice / logout')
const created = await (await fetch(`${B}/api/rooms`, { method: 'POST', headers: { authorization: `Bearer ${tok1}`, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'auth', wayId: 'random' }) })).json() as any
const code = created.code as string
check(!!code, 'room created with the better-auth token', created)
const wsU = (t: string) => `ws://127.0.0.1:${PORT}/ws?token=${encodeURIComponent(t)}&room=${code}`
const vU = (t: string) => `ws://127.0.0.1:${PORT}/voice?token=${encodeURIComponent(t)}&room=${code}`
check(await wsOpens(wsU(tok1)), 'WS /ws opens with a valid token')
check(!(await wsOpens(wsU('garbage'))), 'WS /ws refused with a bad token')
check(await wsOpens(vU(tok1)), 'WS /voice upgrades with a valid token')
check(!(await wsOpens(vU('garbage'))), 'WS /voice refused with a bad token')
const lo = await post('/api/auth/logout', {}, { authorization: `Bearer ${tok1}` })
check(lo.status === 200, 'logout 200')
check((await me(tok1)).status === 401, 'after logout: REST 401')
check(!(await wsOpens(wsU(tok1))), 'after logout: WS refused')
check(!(await wsOpens(vU(tok1))), 'after logout: voice refused')
check((await me(tok2)).status === 200, 'logout only revokes that session (other session alive)')
check((await post('/api/auth/logout', {})).status === 200, 'logout without token is a harmless 200')

console.log('better-auth surface')
check((await fetch(`${B}/api/auth/ok`)).status === 200, 'GET /api/auth/ok served by better-auth')
check((await post('/api/auth/sign-up/email', { email: 'x@y.zz', password: 'abcdefgh', name: 'x' })).status === 404, 'public sign-up endpoint closed (only /login registers)')
check((await post('/api/auth/sign-in/username', { username: uname, password: 'secret1' })).status === 404, 'public sign-in endpoint closed')
const gs = await fetch(`${B}/api/auth/get-session`, { headers: { authorization: `Bearer ${tok2}` } })
check(gs.status === 200 && (await gs.json() as any)?.user?.username === uname.toLowerCase(), 'get-session via bearer plugin')
const pat = await fetch(`${B}/api/me`, { method: 'PATCH', headers: { authorization: `Bearer ${tok2}`, 'content-type': 'application/json' }, body: JSON.stringify({ lang: 'hi' }) })
check(pat.status === 200 && (await pat.json() as any).user.lang === 'hi', 'PATCH /api/me')
const av2 = await post('/api/auth/avatar', { hat: 'crown' }, { authorization: `Bearer ${tok2}` })
check(av2.status === 200 && (await av2.json() as any).avatar.hat === 'crown', 'POST /api/auth/avatar')

console.log('rate limit (database storage)')
let got429 = false
for (let i = 0; i < 20 && !got429; i++) got429 = (await login('Spam_' + sfx, 'pw' + i + 'xx')).status === 429
check(got429, 'login abuse -> 429')
check((await db`select count(*)::int n from rate_limit`)[0].n > 0, 'rate-limit counters stored in Postgres')

await stop(); await db.close()
console.log(`\nauth-e2e: ${passes} passed, ${failures} failed`)
process.exit(failures ? 1 : 0)
