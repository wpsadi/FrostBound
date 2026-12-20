/**
 * Picks a "random" tale that feels fresh: never one this user has already played
 * or shaken past, avoids the ~20 tales started most recently anywhere on the
 * server, and alternates cosy/spooky with the last tale started.
 */
import { TaleSeenRepo } from '../repo/taleSeen'
import { RoomsRepo } from '../repo/rooms'
import { getWay, allWayIds } from '../ways'
import type { Way } from './schema'

/** met / shaken past, plus every tale this user has hosted */
function seenSet(userId: number): number[] { return [...new Set([...TaleSeenRepo.of(userId), ...RoomsRepo.wayIdsHostedBy(userId)])] }

/** Tales this user has met, shaken past or hosted. */
export function seenWays(userId: number): number[] {
  try { return seenSet(userId) } catch { return [] }
}

/** Remember that this user has met (or rerolled past) this tale. */
export function markSeen(userId: number, wayId: number) {
  try { TaleSeenRepo.mark(userId, wayId) } catch { /* never block play on bookkeeping */ }
}

export function pickFreshWay(userId: number, exclude: number[] = []): Way | null {
  const ids = allWayIds()
  if (!ids.length) return null
  const seen = new Set(seenSet(userId))
  for (const e of exclude) seen.add(e)
  const recentRows = RoomsRepo.recentStockWayIdsByCreated(20)
  const recent = new Set(recentRows)
  const lastTheme = recentRows.length ? getWay(recentRows[0]!)?.theme : undefined
  const wantTheme = lastTheme === 'light' ? 'dark' : lastTheme === 'dark' ? 'light' : undefined

  // Narrow step by step, but never to nothing.
  let pool = ids.filter((id) => !seen.has(id))
  if (!pool.length) pool = ids.filter((id) => !exclude.includes(id))
  if (!pool.length) pool = ids
  const fresh = pool.filter((id) => !recent.has(id))
  if (fresh.length) pool = fresh
  if (wantTheme) {
    const themed = pool.filter((id) => getWay(id)?.theme === wantTheme)
    if (themed.length) pool = themed
  }
  return getWay(pool[Math.floor(Math.random() * pool.length)]!) ?? null
}
