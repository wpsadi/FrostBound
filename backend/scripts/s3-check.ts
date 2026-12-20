// bun scripts/s3-check.ts — live check against the real bucket configured in backend/.env (Bun loads it). Prints no secrets.
const { storage } = await import('../src/utils/storage')
if (!storage.configured) { console.log('FAIL: S3_* env vars not set (S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_BUCKET_NAME, S3_ENDPOINT)'); process.exit(1) }
const body = new TextEncoder().encode(`frostbound s3 check ${Date.now()}`)
const key = storage.newKey('_check', 'txt')
const step = async (name: string, f: () => Promise<boolean>) => {
  try { const r = await f(); console.log(`${r ? 'ok  ' : 'FAIL'} ${name}`); return r } catch (e: any) { console.log(`FAIL ${name}: ${String(e?.name ?? e).slice(0, 80)} ${String(e?.code ?? '')}`); return false }
}
let good = true
try {
  good = (await step('put', async () => !!(await storage.put(key, body, 'text/plain', { types: ['text/plain'], maxBytes: 1024 })).url)) && good
  good = (await step('get via client', async () => Buffer.compare(await storage.get(key), body) === 0)) && good
  const url = storage.publicUrl(key)
  console.log('public url:', url)
  good = (await step('get via publicUrl (public read)', async () => { const r = await fetch(url); return r.ok && Buffer.compare(new Uint8Array(await r.arrayBuffer()), body) === 0 })) && good
  good = (await step('exists', () => storage.exists(key))) && good
} finally {
  good = (await step('delete', async () => { await storage.delete(key); return !(await storage.exists(key)) })) && good
}
console.log(good ? 'OK' : 'FAIL')
process.exit(good ? 0 : 1)
