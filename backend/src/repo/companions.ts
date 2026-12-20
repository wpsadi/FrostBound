import { and, eq, isNull, lt, sql } from 'drizzle-orm'
import { db } from '../db'
import { companionPairs, type PairRow } from '../schema'

/** Companion pairing codes (SHA-256 hash only). Every lookup reads Postgres; creating a pairing is ONE transaction. */
export const CompanionRepo = {
  async byHash(hash: string): Promise<PairRow | undefined> { return (await db.select().from(companionPairs).where(eq(companionPairs.code_hash, hash)).limit(1))[0] },
  async byId(id: string): Promise<PairRow | undefined> { return (await db.select().from(companionPairs).where(eq(companionPairs.id, id)).limit(1))[0] },
  /** New pairing replaces (and revokes) the owner's previous ones — atomically. */
  async create(row: Omit<PairRow, 'revoked_at'>): Promise<void> {
    const t = Date.now()
    await db.transaction(async (tx) => {
      await tx.update(companionPairs).set({ revoked_at: t }).where(and(eq(companionPairs.user_id, row.user_id), isNull(companionPairs.revoked_at)))
      await tx.insert(companionPairs).values({ ...row, revoked_at: null })
    })
  },
  async revokeUser(userId: number, at: number): Promise<void> {
    await db.update(companionPairs).set({ revoked_at: at }).where(and(eq(companionPairs.user_id, userId), isNull(companionPairs.revoked_at)))
  },
  async revokeId(id: string, at: number): Promise<void> {
    await db.update(companionPairs).set({ revoked_at: at }).where(and(eq(companionPairs.id, id), isNull(companionPairs.revoked_at)))
  },
  async prune(before: number): Promise<void> { await db.delete(companionPairs).where(lt(companionPairs.expires_at, before)) },
  async countDb() { return Number((await db.execute(sql`select count(*) as n from companion_pairs`))[0]!.n) },
}
