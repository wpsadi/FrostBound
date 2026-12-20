/**
 * Repositories: ALL SQL lives here. Game / ws / mcp / routes code only calls these typed functions and never sees
 * the database handle. `initRepos()` migrates the schema and warms the chat-id block and the translation memo tables. The database is the single source of truth (no state caches).
 */
import { runMigrations, closeDb } from '../db'
import * as WQ from './queue'
import { UsersRepo } from './users'
import { RoomMembersRepo } from './members'
import { TaleSeenRepo } from './taleSeen'
import { ChatRepo, ChatTrRepo, TrCacheRepo } from './chat'
import { CompanionRepo } from './companions'
import { RoomsRepo } from './rooms'

export { UsersRepo, RoomMembersRepo, TaleSeenRepo, ChatRepo, ChatTrRepo, TrCacheRepo, CompanionRepo, RoomsRepo }
export { CHAT_KEEP } from './chat'
export { snapshotOf, type StoredRoom, type Snapshot, type OpenRoomRow } from './rooms'
export { flush as flushWrites } from './queue'

const shutdownHooks: (() => void | Promise<void>)[] = []
/** Register work to run (and be awaited) before the process exits on SIGTERM/SIGINT, e.g. "persist every dirty room". */
export const onShutdown = (f: () => void | Promise<void>) => { shutdownHooks.push(f) }

let ready: Promise<void> | null = null
export function initRepos(): Promise<void> {
  return (ready ??= (async () => {
    await runMigrations()
    await UsersRepo.importLegacy() // idempotent: pre-better-auth accounts -> better-auth user/account rows
    // no game / account state is cached: only the chat-id block and the two translation memo tables are warmed
    await Promise.all([ChatRepo.load(), ChatTrRepo.load(), TrCacheRepo.load()])
  })())
}

let stopping = false
async function shutdown(sig: string) {
  if (stopping) return
  stopping = true
  console.log(`[db] ${sig}: flushing pending writes…`)
  try {
    for (const f of shutdownHooks) { try { await f() } catch (e) { console.error('[db] shutdown hook failed:', (e as Error).message) } }
    await WQ.flush()
    await closeDb()
  } catch (e) { console.error('[db] shutdown flush failed:', (e as Error).message) }
  process.exit(0)
}
let signalsHooked = false
/** Install SIGTERM/SIGINT handlers (servers only — not for one-off scripts). */
export function hookShutdownSignals() {
  if (signalsHooked) return
  signalsHooked = true
  process.on('SIGTERM', () => void shutdown('SIGTERM'))
  process.on('SIGINT', () => void shutdown('SIGINT'))
}
