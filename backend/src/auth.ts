import { sign, verify } from 'hono/jwt'
import type { Context, Next } from 'hono'
import { env } from './env'
import type { UserRow } from './schema'
import { UsersRepo } from './repo'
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

export async function login(username: string, password: string): Promise<{ user: UserRow; created: boolean } | { error: string }> {
  username = (username ?? '').trim()
  if (!USERNAME_RE.test(username)) return { error: 'Username must be 3–20 letters, numbers, _ or -' }
  if (typeof password !== 'string' || password.length < 4 || password.length > 100) return { error: 'Password must be at least 4 characters' }
  const existing = UsersRepo.byName(username)
  if (existing) {
    const ok = await Bun.password.verify(password, existing.pass_hash)
    if (!ok) return { error: 'Wrong password for this username' }
    return { user: existing, created: false }
  }
  const hash = await Bun.password.hash(password, { algorithm: 'bcrypt', cost: 8 })
  const user = await UsersRepo.create(username, hash, JSON.stringify(randomAvatar()))
  if (!user) return { error: 'Wrong password for this username' } // someone signed up with this name a moment ago
  return { user, created: true }
}

export async function issueToken(u: UserRow) {
  return sign({ sub: u.id, name: u.username, exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 14 }, env.jwtSecret, 'HS256')
}

export async function userFromToken(token: string | undefined | null): Promise<UserRow | null> {
  if (!token) return null
  try {
    const payload = await verify(token, env.jwtSecret, 'HS256')
    const u = UsersRepo.byId(Number(payload.sub))
    return u ?? null
  } catch {
    return null
  }
}

export type AuthEnv = { Variables: { user: UserRow } }

export async function requireAuth(c: Context<AuthEnv>, next: Next) {
  const h = c.req.header('authorization')
  const token = h?.startsWith('Bearer ') ? h.slice(7) : null
  const user = await userFromToken(token)
  if (!user) return c.json({ error: 'Not signed in' }, 401)
  c.set('user', user)
  await next()
}
