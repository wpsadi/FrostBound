import { and, eq, isNull, lt, sql } from 'drizzle-orm'
import { db } from '../db'
import { companionPairs, type PairRow } from '../schema'
import * as WQ from './queue'

/**
 * Companion pairing codes (SHA-256 hash only). Authentication of every MCP / bridge call looks these up synchronously,
 * so the live rows are mirrored in memory; creating a pairing (revoke the owner's previous codes + insert the new one) is
 * ONE transaction. Expired + revoked rows are kept a day, then pruned.
 */
const byHash = new Map<string, PairRow>()
const byId = new Map<string, PairRow>()

export const CompanionRepo = {
  async load() {
    byHash.clear(); byId.clear()
    for (const r of await db.select().from(companionPairs)) { byHash.set(r.code_hash, r); byId.set(r.id, r) }
  },
  byHash: (hash: string): PairRow | undefined => byHash.get(hash),
  byId: (id: string): PairRow | undefined => byId.get(id),

  /** New pairing replaces (and revokes) the owner's previous ones — atomically. */
  create(row: Omit<PairRow, 'revoked_at'>): Promise<void> {
    const t = Date.now()
    for (const r of byId.values()) if (r.user_id === row.user_id && !r.revoked_at) r.revoked_at = t
    const full: PairRow = { ...row, revoked_at: null }
    byHash.set(full.code_hash, full); byId.set(full.id, full)
    return WQ.fire('companion.create', (d) => d.transaction(async (tx) => {
      await tx.update(companionPairs).set({ revoked_at: t }).where(and(eq(companionPairs.user_id, row.user_id), isNull(companionPairs.revoked_at)))
      await tx.insert(companionPairs).values(full)
    }))
  },
  revokeUser(userId: number, at: number): Promise<void> {
    for (const r of byId.values()) if (r.user_id === userId && !r.revoked_at) r.revoked_at = at
    return WQ.fire('companion.revokeUser', (d) => d.update(companionPairs).set({ revoked_at: at }).where(and(eq(companionPairs.user_id, userId), isNull(companionPairs.revoked_at))))
  },
  revokeId(id: string, at: number): Promise<void> {
    const r = byId.get(id); if (r && !r.revoked_at) r.revoked_at = at
    return WQ.fire('companion.revokeId', (d) => d.update(companionPairs).set({ revoked_at: at }).where(and(eq(companionPairs.id, id), isNull(companionPairs.revoked_at))))
  },
  prune(before: number): Promise<void> {
    for (const [id, r] of byId) if (r.expires_at < before) { byId.delete(id); byHash.delete(r.code_hash) }
    return WQ.fire('companion.prune', (d) => d.delete(companionPairs).where(lt(companionPairs.expires_at, before)))
  },
  async countDb() { return Number((await db.execute(sql`select count(*) as n from companion_pairs`))[0]!.n) },
}
