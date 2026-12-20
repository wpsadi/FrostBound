// bun scripts/lib/dropdb.ts <database url> — drop one throwaway test database (used synchronously from process 'exit' hooks).
import { SQL } from 'bun'
const url = process.argv[2]
if (!url) process.exit(0)
const u = new URL(url)
const name = u.pathname.slice(1)
if (!/^fb_test_[a-z0-9_]+$/.test(name)) { console.error('refusing to drop', name); process.exit(1) } // only ever drop databases made by createTestDb()
u.pathname = '/postgres'
const a = new SQL({ url: u.toString(), max: 1 })
try {
  await a.unsafe(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${name}' AND pid <> pg_backend_pid()`)
  await a.unsafe(`DROP DATABASE IF EXISTS ${name}`)
} finally { await a.close() }
