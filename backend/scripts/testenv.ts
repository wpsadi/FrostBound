// Shared harness for the backend test scripts (e2e / stress / voice-test / companion-e2e / any *-e2e.ts).
// Each script boots its OWN backend on a free random port with a throwaway DB under /tmp/frostbound-qa,
// AI off (bun --no-env-file + every OPENAI_* stripped), so tests never collide with staging (:4000/:4100)
// or with each other, and never spend tokens.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { createTestDb } from './lib/testdb'

// Static game data (ways/tr/voices) is read from the local files, not the CDN: offline and fast. Override with DATA_BASE_URL.
process.env.DATA_BASE_URL ||= join(import.meta.dir, '..')

export const TMP = process.env.E2E_DIR ?? '/tmp/frostbound-qa'
mkdirSync(TMP, { recursive: true })

/** A free TCP port on 127.0.0.1 (ask the kernel for :0, read it back, release it). */
export function freePort(): number {
  const s = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data() {} } })
  const p = s.port
  s.stop(true)
  return p
}

/** `explicit` (from an env var) wins; otherwise a free random port. */
export const pickPort = (explicit?: string) => (explicit ? Number(explicit) : freePort())

const liveDbs: string[] = []
process.on('exit', () => { for (const url of liveDbs.splice(0)) Bun.spawnSync(['bun', join(import.meta.dir, 'lib', 'dropdb.ts'), url], { stdout: 'ignore', stderr: 'ignore' }) })
/**
 * A throwaway PostgreSQL database (fb_test_*) for one backend under test; pass the URL as DATABASE_URL.
 * Dropped automatically when the test process exits (sync 'exit' hook), so every run starts from an empty database.
 */
export async function testDb(_tag = ''): Promise<string> {
  const db = await createTestDb()
  liveDbs.push(db.url)
  return db.url
}

/**
 * process.env minus OPENAI_* (AI off), plus overrides. Test backends also get:
 *  FB_TEST_JUDGE=1   sketch/pitch judges fall back to the old deterministic pass-through (production fails closed: "judges away")
 *  FB_PLAY_SCALE     scales the server's minimum play times for hands-on stations (tests play fast; prod = 1)
 */
export function aiOffEnv(extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^OPENAI_/.test(k)) env[k] = v
  return Object.assign(env, { FB_TEST_JUDGE: '1', FB_PLAY_SCALE: '0.02', AUTH_LOGIN_RATE_MAX: '100000', RATE_LIMIT_SCALE: '1000', BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET || randomBytes(24).toString('hex') }, extra)
}
