import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { bearer } from 'better-auth/plugins/bearer'
import { username as usernamePlugin } from 'better-auth/plugins/username'
import type { Context, Next } from 'hono'
import { env } from './env'
import type { UserRow } from './schema'
import { UsersRepo } from './repo'
import { db } from './db'
import * as schema from './schema'
import type { AvatarLook, PublicUser } from './game/protocol'
import { isLang } from './i18n/lang'

const BODY = ['#e63946', '#2a9d8f', '#457b9d', '#f4a261', '#8e44ad', '#16a085', '#d35400', '#c0392b', '#27ae60', '#2c3e50', '#e84393', '#0984e3']
const ACCENT = ['#ffffff', '#ffd166', '#06d6a0', '#ef476f', '#118ab2', '#f1faee', '#ffb4a2']
const HATS: AvatarLook['hat'][] = ['beanie', 'santa', 'antlers', 'top-hat', 'earmuffs', 'crown', 'none']
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]!

export function randomAvatar(): AvatarLook {
  return { body: pick(BODY), accent: pick(ACCENT), hat: pick(HATS), scarf: Math.random() > 0.3 }
}

export function publicUser(u: UserRow): PublicUser {
  return { id: u.id, username: u.username, avatar: JSON.parse(u.avatar), lang: isLang(u.lang) ? u.lang : null }
}

export const USERNAME_RE = /^[a-zA-Z0-9_\-]{3,20}$/
export const PLACEHOLDER_DOMAIN = 'users.frostbound.invalid'
export const placeholderEmail = (username: string) => `${username.toLowerCase()}@${PLACEHOLDER_DOMAIN}`

/**
 * better-auth: sessions / accounts / rate limits all live in Postgres and are read from it on EVERY call
 * (no cookieCache, no secondaryStorage). Password hashes keep the legacy algorithm (Bun.password bcrypt, cost 8) so
 * imported hashes verify unchanged. Accounts have no real email (non-routable placeholder; verification and mail are off).
 */
export const auth = betterAuth({
  appName: 'Frostbound',
  baseURL: env.publicUrl || `http://localhost:${env.port}`,
  secret: env.authSecret,
  database: drizzleAdapter(db, { provider: 'pg', schema }),
  trustedOrigins: env.frontendOrigins,
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: false,
    autoSignIn: true,
    minPasswordLength: 4,
    maxPasswordLength: 100,
    password: {
      hash: (password) => Bun.password.hash(password, { algorithm: 'bcrypt', cost: 8 }),
      verify: ({ hash, password }) => Bun.password.verify(password, hash).catch(() => false),
    },
  },
  plugins: [
    usernamePlugin({
      minUsernameLength: 3,
      maxUsernameLength: 20,
      usernameValidator: (u) => USERNAME_RE.test(u),
    }),
    bearer(),
  ],
  session: { expiresIn: 60 * 60 * 24 * 14 }, // no cookieCache: the session row is read on every request
  // /rl/login is a virtual path the /login route pings so the abuse limit lives in the same database-backed limiter
  rateLimit: { enabled: true, storage: 'database', window: 60, max: 100, customRules: { '/rl/login': { window: 60, max: Number(process.env.AUTH_LOGIN_RATE_MAX ?? 15) || 15 } } },
  advanced: {
    useSecureCookies: process.env.NODE_ENV === 'production',
    defaultCookieAttributes: { sameSite: 'lax' },
    ipAddress: { ipAddressHeaders: ['x-forwarded-for'] },
  },
})

const authHeaders = (token: string) => new Headers({ authorization: `Bearer ${token}` })

export async function login(username: string, password: string, ip?: string): Promise<{ user: UserRow; created: boolean; token: string } | { error: string }> {
  username = (username ?? '').trim()
  if (!USERNAME_RE.test(username)) return { error: 'Username must be 3–20 letters, numbers, _ or -' }
  if (typeof password !== 'string' || password.length < 4 || password.length > 100) return { error: 'Password must be at least 4 characters' }
  const wrong = { error: 'Wrong password for this username' }
  const reqHeaders = new Headers(ip ? { 'x-forwarded-for': ip } : {})
  const existing = await UsersRepo.byName(username)
  if (existing) {
    if (!existing.auth_user_id) await UsersRepo.linkLegacy(existing.id) // pre-better-auth row not imported yet
    try {
      const r = await auth.api.signInUsername({ body: { username, password }, headers: reqHeaders, returnHeaders: true })
      const token = r.headers.get('set-auth-token')
      if (!token) return wrong
      return { user: (await UsersRepo.byId(existing.id))!, created: false, token }
    } catch { return wrong }
  }
  // sign-up: the game row first (its case-insensitive unique index arbitrates races), then the better-auth identity
  const user = await UsersRepo.create(username, '', JSON.stringify(randomAvatar()))
  if (!user) return wrong // someone signed up with this name a moment ago
  try {
    const r = await auth.api.signUpEmail({
      body: { name: username, email: placeholderEmail(username), password, username: username.toLowerCase(), displayUsername: username },
      headers: reqHeaders, returnHeaders: true,
    })
    const token = r.headers.get('set-auth-token')
    if (!token) throw new Error('no session token')
    await UsersRepo.setAuthUser(user.id, r.response.user.id)
    return { user: (await UsersRepo.byId(user.id))!, created: true, token }
  } catch (e) {
    await UsersRepo.remove(user.id)
    console.error('[auth] sign-up failed:', (e as Error).message)
    return { error: 'Could not create the account, try again' }
  }
}

/** Revoke the session behind a bearer token (row deleted in Postgres). */
export async function logout(token: string | null | undefined): Promise<void> {
  if (!token) return
  try { await auth.api.signOut({ headers: authHeaders(token) }) } catch { /* already gone */ }
}

/** The single seam: resolve a bearer token (REST header or ?token= on /ws, /voice) to the game user. Always reads Postgres. */
export async function userFromToken(token: string | undefined | null): Promise<UserRow | null> {
  if (!token || token.length > 512) return null
  token = token.replace(/ /g, '+') // a base64 '+' in an un-encoded ?token= arrives as a space
  try {
    const s = await auth.api.getSession({ headers: authHeaders(token) })
    if (!s?.user) return null
    return (await UsersRepo.byAuthId(s.user.id)) ?? null
  } catch {
    return null
  }
}

export type AuthEnv = { Variables: { user: UserRow } }

export const bearerOf = (c: Context) => {
  const h = c.req.header('authorization')
  return h?.startsWith('Bearer ') ? h.slice(7) : null
}

export async function requireAuth(c: Context<AuthEnv>, next: Next) {
  const user = await userFromToken(bearerOf(c))
  if (!user) return c.json({ error: 'Not signed in' }, 401)
  c.set('user', user)
  await next()
}
