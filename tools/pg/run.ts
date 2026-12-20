// Userspace PostgreSQL 17 for Frostbound. Usage: bun tools/pg/run.ts init|start|stop|status|run
// Data: /home/ubuntu/pgdata, 127.0.0.1:5433. Password lives only in backend/.env (DATABASE_URL).
import { existsSync, readFileSync, appendFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import postgres from 'postgres'

const ROOT = join(import.meta.dir, '..', '..')
const ENV = join(ROOT, 'backend', '.env')
const DATA = process.env.PGDATA_DIR ?? '/home/ubuntu/pgdata'
const NATIVE = join(import.meta.dir, 'node_modules/@embedded-postgres/linux-x64/native')
const BIN = (n: string) => join(NATIVE, 'bin', n)
const PORT = 5433, USER = 'frostbound', DB = 'frostbound'

function envUrl(): string | null {
  if (!existsSync(ENV)) return null
  const m = readFileSync(ENV, 'utf8').match(/^DATABASE_URL=(.+)$/m)
  return m ? m[1].trim() : null
}
const sh = (cmd: string[], opts: { quiet?: boolean } = {}) => {
  const r = Bun.spawnSync(cmd, { stdout: opts.quiet ? 'pipe' : 'inherit', stderr: 'inherit' })
  return r.exitCode === 0
}
const running = () => Bun.spawnSync([BIN('pg_ctl'), '-D', DATA, 'status'], { stdout: 'pipe', stderr: 'pipe' }).exitCode === 0

const CONF = `
# --- frostbound ---
listen_addresses = '127.0.0.1'
port = ${PORT}
unix_socket_directories = '${DATA}'
max_connections = 30
shared_buffers = 64MB
work_mem = 4MB
maintenance_work_mem = 32MB
effective_cache_size = 256MB
fsync = on
synchronous_commit = on
wal_level = minimal
max_wal_senders = 0
max_wal_size = 256MB
autovacuum_max_workers = 2
log_min_messages = warning
`

async function init() {
  if (existsSync(join(DATA, 'PG_VERSION'))) { console.log('already initialised'); return }
  let url = envUrl()
  let pw: string
  if (url) pw = decodeURIComponent(new URL(url).password)
  else {
    pw = randomBytes(24).toString('hex')
    appendFileSync(ENV, `${existsSync(ENV) && !readFileSync(ENV, 'utf8').endsWith('\n') ? '\n' : ''}DATABASE_URL=postgres://${USER}:${pw}@127.0.0.1:${PORT}/${DB}\n`)
  }
  mkdirSync(DATA, { recursive: true, mode: 0o700 })
  const pwf = '/tmp/.fbpg-' + randomBytes(6).toString('hex')
  writeFileSync(pwf, pw, { mode: 0o600 })
  const ok = sh([BIN('initdb'), '-D', DATA, '-U', USER, '--pwfile=' + pwf, '-A', 'scram-sha-256', '-E', 'UTF8', '--locale=C.UTF-8'], { quiet: true })
  Bun.spawnSync(['rm', '-f', pwf])
  if (!ok) throw new Error('initdb failed')
  appendFileSync(join(DATA, 'postgresql.conf'), CONF)
  await start()
  const admin = postgres({ host: '127.0.0.1', port: PORT, user: USER, password: pw, database: 'postgres', max: 1 })
  await admin.unsafe(`CREATE DATABASE ${DB}`)
  await admin.end()
  console.log('initialised; database', DB, 'created; DATABASE_URL stored in backend/.env')
}
async function start() {
  if (running()) { console.log('already running'); return }
  if (!sh([BIN('pg_ctl'), '-D', DATA, '-l', join(DATA, 'server.log'), '-w', '-t', '60', 'start'], { quiet: true })) throw new Error('start failed; see ' + DATA + '/server.log')
  console.log('started on 127.0.0.1:' + PORT)
}
function stop() { if (!running()) { console.log('not running'); return } sh([BIN('pg_ctl'), '-D', DATA, '-m', 'fast', '-w', 'stop'], { quiet: true }); console.log('stopped') }
// foreground mode for systemd / keepalive
function fg() {
  const p = Bun.spawn([BIN('postgres'), '-D', DATA], { stdout: 'inherit', stderr: 'inherit' })
  for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => p.kill('SIGINT'))
  return p.exited.then(c => process.exit(c))
}
async function status() {
  if (!running()) { console.log('down'); process.exit(1) }
  const url = envUrl(); if (!url) { console.log('up (no DATABASE_URL)'); return }
  const sql = postgres(url, { max: 1 })
  const [r] = await sql`select version() v`
  await sql.end()
  console.log('up:', String(r.v).split(' on ')[0])
}
const cmd = process.argv[2]
if (cmd === 'init') await init()
else if (cmd === 'start') await start()
else if (cmd === 'stop') stop()
else if (cmd === 'status') await status()
else if (cmd === 'run') await fg()
else { console.log('usage: bun tools/pg/run.ts init|start|stop|status|run'); process.exit(2) }
