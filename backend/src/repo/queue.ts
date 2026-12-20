/**
 * The serialized write queue. Every database write goes through here, one at a time, in order:
 *  - `fire(label, fn)`  fire-and-forget (errors are logged, never thrown into game code)
 *  - `run(label, fn)`   same ordering, but returns the result so the caller can await durability
 *  - `flush()`          resolves once everything queued so far has been written (used on SIGTERM and by awaited routes)
 * Reads never wait on the queue: the repositories keep in-memory caches (write-through) so hot paths stay synchronous.
 */
import { db, type Db } from '../db'

let tail: Promise<unknown> = Promise.resolve()
let pending = 0

export function run<T>(label: string, fn: (db: Db) => Promise<T>): Promise<T> {
  pending++
  const p = tail.then(() => fn(db))
  const settled = p.then(() => undefined, (e) => { console.error(`[db] ${label} failed:`, (e as Error).message) })
  tail = settled.finally(() => { pending-- })
  return p
}

/** Fire-and-forget: never rejects. */
export function fire(label: string, fn: (db: Db) => Promise<unknown>): Promise<void> {
  return run(label, fn).then(() => undefined, () => { /* already logged by run() */ })
}

export async function flush(): Promise<void> {
  // new writes may be queued while we wait; loop until the tail is quiet
  for (let i = 0; i < 20; i++) { const t = tail; await t; if (t === tail) return }
}
export const queued = () => pending
