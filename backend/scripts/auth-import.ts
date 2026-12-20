// bun scripts/auth-import.ts — idempotent: import legacy game users into better-auth user/account rows (also runs at boot). Prints counts only.
import { sql, closeDb } from '../src/db'
import { runMigrations } from '../src/db'
import { UsersRepo } from '../src/repo'
await runMigrations()
const n = await UsersRepo.importLegacy()
const c = (await sql`select (select count(*)::int from users) g, (select count(*)::int from "user") a, (select count(*)::int from users where auth_user_id is null) unlinked`)[0]
console.log(`imported ${n}; game users=${c.g} auth users=${c.a} unlinked=${c.unlinked}`)
await closeDb()
