import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'

export const DATA_DIR = join(import.meta.dir, '..', 'data')
mkdirSync(DATA_DIR, { recursive: true })

function jwtSecret(): string {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET
  const f = join(DATA_DIR, '.jwt-secret')
  if (existsSync(f)) return readFileSync(f, 'utf8').trim()
  const s = randomBytes(48).toString('hex')
  writeFileSync(f, s, { mode: 0o600 })
  return s
}

function requireDatabaseUrl(): string {
  const u = (process.env.DATABASE_URL ?? '').trim()
  if (!u) throw new Error('DATABASE_URL is required (PostgreSQL connection string, e.g. postgres://user:pass@127.0.0.1:5433/frostbound) — set it in backend/.env')
  return u
}

export const env = {
  databaseUrl: requireDatabaseUrl(),
  port: Number(process.env.PORT ?? 4000),
  jwtSecret: jwtSecret(),
  openaiKey: process.env.OPENAI_API_KEY ?? '',
  openaiBase: process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1',
  model: process.env.AI_MODEL ?? 'gpt-6-luna',
  /** Allowed browser origins (comma-separated, no trailing slash). The FIRST one is the canonical frontend (used for the /companion link). */
  frontendOrigins: (process.env.FRONTEND_ORIGIN ?? 'http://localhost:3000').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean),
  /** This backend's own public URL (what MCP clients and the browser reach). Empty = derive from the request (dev). */
  publicUrl: (process.env.PUBLIC_URL ?? '').trim().replace(/\/+$/, ''),
}
if (process.env.NODE_ENV === 'production' && !process.env.FRONTEND_ORIGIN) {
  throw new Error('FRONTEND_ORIGIN is required in production (comma-separated list of allowed frontend origins, e.g. https://play.example.com)')
}
