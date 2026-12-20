/**
 * Upload backend/data/**\/*.json (ways, tr, voices) to the S3 bucket under the SAME relative key
 * (data/ways/way-001.json), Content-Type application/json, long-ish public cache; then verify each object
 * by sha256 through S3_PUBLIC_URL. Only keys under `data/` are ever written. Run from backend/:
 *   bun scripts/upload-data.ts [--dry-run]        (package.json: bun run s3:upload-data)
 * Reads S3_* from the environment (backend/.env is auto-loaded by Bun); nothing secret is printed.
 */
import { S3Client } from 'bun'
import { readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { createHash } from 'node:crypto'
import { Way } from '../src/game/schema'

const DRY = process.argv.includes('--dry-run')
const ROOT = join(import.meta.dir, '..')
const DATA = join(ROOT, 'data')
const CACHE = 'public, max-age=3600, stale-while-revalidate=86400'
const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex')

function* walk(dir: string): Generator<string> {
  for (const n of readdirSync(dir).sort()) {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) yield* walk(p)
    else if (n.endsWith('.json')) yield p
  }
}

const files = [...walk(DATA)].map((p) => ({ path: p, key: relative(ROOT, p).split(sep).join('/') }))
const problems: string[] = []
const items: { key: string; bytes: Uint8Array; hash: string }[] = []
for (const f of files) {
  if (!f.key.startsWith('data/') || f.key.includes('..')) { problems.push(`${f.key}: outside data/`); continue }
  const bytes = new Uint8Array(await Bun.file(f.path).arrayBuffer())
  let json: unknown
  try { json = JSON.parse(new TextDecoder().decode(bytes)) } catch (e) { problems.push(`${f.key}: invalid JSON (${(e as Error).message})`); continue }
  if (/^data\/ways\/way-\d+\.json$/.test(f.key)) {
    const p = Way.safeParse(json)
    if (!p.success) { problems.push(`${f.key}: fails Way schema ${JSON.stringify(p.error.issues.slice(0, 1))}`); continue }
  }
  items.push({ key: f.key, bytes, hash: sha(bytes) })
}
if (problems.length) { console.error(`validation failed:\n  ${problems.join('\n  ')}`); process.exit(1) }

const e = process.env
const pub = (e.S3_PUBLIC_URL ?? '').trim().replace(/\/+$/, '')
console.log(`${items.length} JSON files under data/ (${(items.reduce((a, i) => a + i.bytes.length, 0) / 1024).toFixed(0)} KiB)${DRY ? '  [dry-run: nothing uploaded]' : ''}`)
if (DRY) {
  for (const i of items.slice(0, 5)) console.log(`  would put ${i.key}  ${i.bytes.length} B  sha256 ${i.hash.slice(0, 12)}`)
  console.log(`  … ${Math.max(0, items.length - 5)} more; verify base: ${pub || '(S3_PUBLIC_URL unset)'}`)
  process.exit(0)
}
const need = ['S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'S3_BUCKET_NAME', 'S3_ENDPOINT', 'S3_PUBLIC_URL'].filter((k) => !(e[k] ?? '').trim())
if (need.length) { console.error(`missing env: ${need.join(', ')}`); process.exit(1) }
const s3 = new S3Client({
  accessKeyId: e.S3_ACCESS_KEY_ID!.trim(), secretAccessKey: e.S3_SECRET_ACCESS_KEY!.trim(), bucket: e.S3_BUCKET_NAME!.trim(),
  endpoint: e.S3_ENDPOINT!.trim().replace(/\/+$/, ''), region: (e.S3_REGION ?? '').trim() || 'auto',
  virtualHostedStyle: (e.S3_VIRTUAL_HOSTING ?? '').trim().toLowerCase() === 'true',
})

let put = 0, ok = 0
const bad: string[] = []
let i = 0
await Promise.all(Array.from({ length: 8 }, async () => {
  while (i < items.length) {
    const it = items[i++]!
    try {
      // Bun's S3Client has no Cache-Control option: PUT through a presigned URL and send the header ourselves
      // (it is not part of the signature, S3/R2 still store it); fall back to a plain write if that is refused.
      const r0 = await fetch(s3.presign(it.key, { method: 'PUT', expiresIn: 300, type: 'application/json' }), {
        method: 'PUT', body: it.bytes, headers: { 'Content-Type': 'application/json', 'Cache-Control': CACHE }, signal: AbortSignal.timeout(20_000),
      })
      if (!r0.ok) { console.warn(`  ${it.key}: presigned PUT HTTP ${r0.status}, falling back to write (no Cache-Control)`); await s3.write(it.key, it.bytes, { type: 'application/json' }) }
      put++
      // read back through the public URL (cache-busted: the CDN may still hold an older copy)
      const r = await fetch(`${pub}/${it.key}?v=${it.hash.slice(0, 8)}`, { signal: AbortSignal.timeout(15_000) })
      const got = r.ok ? sha(new Uint8Array(await r.arrayBuffer())) : `HTTP ${r.status}`
      if (got === it.hash) ok++; else bad.push(`${it.key}: ${got === it.hash ? '' : got.slice(0, 14)}`)
    } catch (err) { bad.push(`${it.key}: ${(err as Error).message}`) }
  }
}))
console.log(`uploaded ${put}/${items.length}, verified by sha256 via S3_PUBLIC_URL ${ok}/${items.length}`)
if (bad.length) { console.error(`FAILED:\n  ${bad.join('\n  ')}`); process.exit(1) }
