// Throwaway PostgreSQL databases for test scripts (replaces the old per-run sqlite DB_FILE).
// Uses Bun's built-in SQL client (no extra dependency). The server comes from TEST_DATABASE_URL
// (process.env, falling back to backend/.env — scripts that spawn the backend with `--no-env-file` still work).
import { SQL } from 'bun'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'

function baseUrl(): string {
  // ONLY TEST_DATABASE_URL (the local throwaway server). Never DATABASE_URL: tests must not touch the real app database.
  let u = process.env.TEST_DATABASE_URL
  if (!u) {
    const f = join(import.meta.dir, '..', '..', '.env')
    const m = existsSync(f) ? readFileSync(f, 'utf8').match(/^TEST_DATABASE_URL=(.+)$/m) : null
    u = m?.[1].trim()
  }
  if (!u) throw new Error('TEST_DATABASE_URL not set (env or backend/.env) — tests use the local Postgres only')
  if (u === process.env.DATABASE_URL) throw new Error('TEST_DATABASE_URL must not equal DATABASE_URL')
  return u
}
const withDb = (u: string, db: string) => { const x = new URL(u); x.pathname = '/' + db; return x.toString() }

export async function createTestDb(): Promise<{ url: string; drop(): Promise<void> }> {
  const base = baseUrl()
  const name = `fb_test_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`
  const admin = new SQL({ url: withDb(base, 'postgres'), max: 1 })
  try { await admin.unsafe(`CREATE DATABASE ${name}`) } finally { await admin.close() }
  let dropped = false
  return {
    url: withDb(base, name),
    async drop() {
      if (dropped) return
      dropped = true
      const a = new SQL({ url: withDb(base, 'postgres'), max: 1 })
      try {
        await a.unsafe(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${name}' AND pid <> pg_backend_pid()`)
        await a.unsafe(`DROP DATABASE IF EXISTS ${name}`)
      } finally { await a.close() }
    },
  }
}

/**
 * Create a fresh DB, expose it as process.env.DATABASE_URL (so `aiOffEnv()` — which copies process.env — and any
 * in-process import of the backend see it), run fn, then always drop it.
 * For a spawned backend, pass `env: { DATABASE_URL: url }` explicitly (fn receives the url).
 */
export async function withTestDb<T>(fn: (url: string) => Promise<T>): Promise<T> {
  const db = await createTestDb()
  const prev = process.env.DATABASE_URL
  process.env.DATABASE_URL = db.url
  try { return await fn(db.url) } finally {
    if (prev === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = prev
    await db.drop()
  }
}
