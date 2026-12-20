/**
 * One-off, idempotent import: the old bun:sqlite database -> PostgreSQL (DATABASE_URL).
 *
 *   bun scripts/import-sqlite.ts [path/to/frostbound.sqlite] [--overwrite]
 *
 * - The sqlite files (db + -wal + -shm) are COPIED to a temp dir first and opened read-only there: the original (which a live
 *   backend may still be writing) is never opened, modified or deleted, and the copy is a consistent snapshot.
 * - Ids are preserved (users, chat); sequences are reset afterwards.
 * - Re-runs are safe: existing rows are left alone (rooms are refreshed only when the sqlite copy has a newer updated_at);
 *   --overwrite also refreshes users' room_code / lang / avatar / pass_hash from sqlite.
 * - Room `state` JSON is split into the structured form (columns + room_activities + room_companions + jsonb remainder).
 * - Never prints password hashes or other secrets; prints row counts per table (sqlite vs postgres).
 */
import { Database } from 'bun:sqlite'
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { initRepos } from '../src/repo'
import { ImportRepo } from '../src/repo/importer'
import { closeDb } from '../src/db'

const args = process.argv.slice(2)
const overwrite = args.includes('--overwrite')
const src = resolve(args.find((a) => !a.startsWith('--')) ?? join(import.meta.dir, '..', 'data', 'frostbound.sqlite'))
if (!existsSync(src)) { console.error(`no such file: ${src}`); process.exit(1) }

const tmp = mkdtempSync(join(tmpdir(), 'fb-import-'))
for (const ext of ['', '-wal', '-shm']) if (existsSync(src + ext)) copyFileSync(src + ext, join(tmp, 'snapshot.sqlite' + ext))
const lite = new Database(join(tmp, 'snapshot.sqlite'), { readonly: true })
const all = <T,>(table: string): T[] => {
  const has = lite.query<{ n: number }, [string]>("select count(*) n from sqlite_master where type='table' and name = ?").get(table)!.n
  return has ? (lite.query(`select * from ${table}`).all() as T[]) : []
}

try {
  await initRepos() // migrations
  const lc: Record<string, number> = {}

  const u = all<any>('users'); lc.users = u.length
  await ImportRepo.users(u.map((r) => ({ id: r.id, username: r.username, pass_hash: r.pass_hash, avatar: r.avatar, room_code: r.room_code ?? null, created_at: r.created_at, lang: r.lang ?? null })), overwrite)

  const rs = all<any>('rooms'); lc.rooms = rs.length; lc.room_activities = 0; lc.room_companions = 0
  for (const r of rs) {
    const state = JSON.parse(r.state)
    lc.room_activities += Object.keys(state.activities ?? {}).length
    lc.room_companions += Object.keys(state.companions ?? {}).length
    await ImportRepo.room({ code: r.code, name: r.name, wayId: r.way_id, customWay: r.custom_way ? JSON.parse(r.custom_way) : null, hostId: r.host_id, createdAt: r.created_at, updatedAt: r.updated_at, state })
  }

  const m = all<any>('room_members'); lc.room_members = m.length
  await ImportRepo.members(m)
  const c = all<any>('chat'); lc.chat = c.length
  await ImportRepo.chat(c.map((r) => ({ id: r.id, room_code: r.room_code, username: r.username, text: r.text, at: r.at })))
  const t = all<any>('tale_seen'); lc.tale_seen = t.length
  await ImportRepo.taleSeen(t)
  const p = all<any>('companion_pairs'); lc.companion_pairs = p.length
  await ImportRepo.pairs(p.map((r) => ({ ...r, revoked_at: r.revoked_at ?? null })))
  const ct = all<any>('chat_tr'); lc.chat_tr = ct.length
  await ImportRepo.chatTr(ct)
  const tc = all<any>('tr_cache'); lc.tr_cache = tc.length
  await ImportRepo.trCache(tc)

  const pg = await ImportRepo.counts()
  console.log('table'.padEnd(18), 'sqlite'.padStart(8), 'postgres'.padStart(9))
  for (const k of Object.keys(pg)) console.log(k.padEnd(18), String(lc[k] ?? 0).padStart(8), String(pg[k]).padStart(9), (pg[k] ?? 0) >= (lc[k] ?? 0) ? '' : '  <-- fewer in postgres!')
} finally {
  lite.close()
  rmSync(tmp, { recursive: true, force: true })
  await closeDb()
}
