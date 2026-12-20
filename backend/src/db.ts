/**
 * PostgreSQL connection (postgres.js) + Drizzle instance + migration runner. Nothing else lives here:
 * every query is in src/repo/ (typed repositories), the table definitions in src/schema/.
 * One env var: DATABASE_URL.
 */
import postgres from 'postgres'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import { join } from 'node:path'
import { env } from './env'
import * as schema from './schema'

export const sql = postgres(env.databaseUrl, {
  max: Number(process.env.PG_POOL_MAX) || 8,
  idle_timeout: 30,
  onnotice: () => {},
})
export const db = drizzle(sql, { schema })
export type Db = typeof db
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/** Apply pending migrations from backend/drizzle (idempotent; drizzle's migrator tracks what ran). Serialised across processes with an advisory lock. */
export async function runMigrations(): Promise<void> {
  const reserved = await sql.reserve()
  try {
    await reserved`SELECT pg_advisory_lock(727274)`
    try { await migrate(db, { migrationsFolder: join(import.meta.dir, '..', 'drizzle') }) }
    finally { await reserved`SELECT pg_advisory_unlock(727274)` }
  } finally { reserved.release() }
}

export async function closeDb(): Promise<void> { await sql.end({ timeout: 5 }) }
