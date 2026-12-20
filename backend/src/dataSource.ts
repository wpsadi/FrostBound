/**
 * Static game content (ways, translations, voices) lives on object storage / CDN, not on the app's disk:
 *   ${DATA_BASE_URL ?? S3_PUBLIC_URL}/data/ways/way-001.json  …
 * DATA_BASE_URL may also be a LOCAL DIRECTORY (tests / offline dev): the file is read from `<dir>/data/...`.
 * Read-only content (no game/auth state), so it is fetched once at boot and kept in memory by the callers.
 * Every fetch: ~10 s timeout, 4 tries with exponential backoff; a final failure throws an error naming the URL.
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { env } from './env'

export const FETCH_TIMEOUT_MS = Number(process.env.DATA_FETCH_TIMEOUT_MS ?? 10_000)
const TRIES = 4
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** The single base (URL or directory), or a loud error when nothing is configured. */
export function dataBase(): string {
  const b = env.dataBaseUrl
  if (!b) throw new Error('Static game data has no source: set DATA_BASE_URL (http(s) URL or local directory containing data/) or S3_PUBLIC_URL in backend/.env')
  return b
}
const isHttp = (b: string) => /^https?:\/\//i.test(b)

/** Where a relative key (e.g. `data/ways/way-001.json`) is read from (no credentials in it). */
export function dataLocation(rel: string): string {
  const b = dataBase()
  return isHttp(b) ? `${b}/${rel}` : join(b, rel)
}

/**
 * JSON for `rel`. `optional` → null when the object does not exist (404/403/ENOENT); any other failure
 * (network, 5xx, bad JSON) is retried and then thrown.
 */
export async function fetchData(rel: string, opts: { optional: true }): Promise<unknown | null>
export async function fetchData(rel: string, opts?: { optional?: false }): Promise<unknown>
export async function fetchData(rel: string, opts: { optional?: boolean } = {}): Promise<unknown | null> {
  const loc = dataLocation(rel)
  const http = isHttp(dataBase())
  let last: unknown
  for (let i = 0; i < TRIES; i++) {
    if (i) await sleep(250 * 2 ** (i - 1))
    try {
      if (http) {
        const r = await fetch(loc, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { accept: 'application/json' } })
        if (r.status === 404 || r.status === 403) { if (opts.optional) return null; throw new Error(`HTTP ${r.status} (missing)`) }
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return await r.json()
      }
      return JSON.parse(await readFile(loc, 'utf8'))
    } catch (e) {
      const err = e as NodeJS.ErrnoException & Error
      if (!http && err.code === 'ENOENT') { if (opts.optional) return null; last = err; break }
      last = e
      if (/\(missing\)/.test(err.message ?? '')) break
    }
  }
  throw new Error(`static data: failed to load ${loc}: ${(last as Error)?.message ?? last}`)
}

/** Run `fn` over `items` with at most `n` in flight; rejects on the first failure. */
export async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]!) }))
}
