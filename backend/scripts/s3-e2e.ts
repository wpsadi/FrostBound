// bun scripts/s3-e2e.ts — no credentials/DB needed (in-process S3 stub).
process.env.DATABASE_URL ??= 'postgres://x:x@127.0.0.1:1/x' // env.ts requires it; never connected here
const { Storage, StorageNotConfiguredError, StorageValidationError, storageUnavailable, storageErrorResponse, IMAGE_UPLOAD } = await import('../src/utils/storage')
const { startS3Stub } = await import('./lib/s3stub')

let fails = 0
const ok = (c: boolean, m: string) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++ }
const rejects = async (p: Promise<unknown>, cls: Function, code?: string) => { try { await p; return false } catch (e: any) { return e instanceof cls && (!code || e.code === code) } }

const stub = startS3Stub()
const base = { accessKeyId: 'AK', secretAccessKey: 'SK', bucket: 'bkt', endpoint: stub.endpoint, region: 'auto', virtualHosting: false, publicUrl: '' }
const s = new Storage(base)
ok(s.configured, 'configured')

const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3])
const key = s.newKey('avatars', 'png')
const put = await s.put(key, png, 'image/png')
ok(put.size === 7 && put.url === `${stub.endpoint}/bkt/${key}`, 'put returns path-style url')
ok(stub.objects.get(`/bkt/${key}`)?.type === 'image/png', 'stub stored content-type')
const viaUrl = new Uint8Array(await (await fetch(put.url)).arrayBuffer())
ok(Buffer.compare(viaUrl, png) === 0, 'GET via publicUrl')
ok(Buffer.compare(await s.get(key), png) === 0, 'get via client')
ok(await s.exists(key), 'exists true')
await s.delete(key)
ok(!(await s.exists(key)), 'exists false after delete')

// stream + Blob inputs
const k2 = s.newKey('t', 'webp')
await s.put(k2, new Blob([png]), 'image/webp; charset=x')
ok(await s.exists(k2), 'Blob put, MIME params ignored')
const k3 = s.newKey('t', 'gif')
await s.put(k3, new Blob([png]).stream(), 'image/gif')
ok(Buffer.compare(await s.get(k3), png) === 0, 'stream put')

// validation
ok(await rejects(s.put(s.newKey('t', 'png'), new Uint8Array(100), 'image/png', { types: ['image/png'], maxBytes: 50 }), StorageValidationError, 'TOO_LARGE'), 'size rejected')
ok(await rejects(s.put(s.newKey('t', 'png'), new Blob([new Uint8Array(100)]).stream(), 'image/png', { types: ['image/png'], maxBytes: 50 }), StorageValidationError, 'TOO_LARGE'), 'stream size rejected')
ok(await rejects(s.put(s.newKey('t', 'exe'), png, 'application/x-msdownload'), StorageValidationError, 'BAD_TYPE'), 'MIME rejected')
ok(await rejects(s.put('../etc/passwd', png, 'image/png'), StorageValidationError, 'BAD_KEY'), 'bad key rejected')
ok(![...stub.objects.keys()].some((k) => k.includes('exe') || k.includes('passwd')), 'rejected uploads never reached S3')
ok(IMAGE_UPLOAD.maxBytes > 0, 'preset exists')

// unconfigured
const u = new Storage({ ...base, accessKeyId: '', secretAccessKey: '', bucket: '', endpoint: '' })
ok(!u.configured, 'unconfigured flag')
ok(await rejects(u.put('a/b.png', png, 'image/png'), StorageNotConfiguredError), 'put throws NotConfigured')
ok(await rejects(u.exists('a/b.png'), StorageNotConfiguredError), 'exists throws NotConfigured')
ok(await rejects(u.delete('a/b.png'), StorageNotConfiguredError), 'delete throws NotConfigured')
const r = storageUnavailable()
ok(r.status === 503 && (await r.json()).error === 'STORAGE_NOT_CONFIGURED', '503 STORAGE_NOT_CONFIGURED response')
ok(storageErrorResponse(new StorageNotConfiguredError())?.status === 503 && storageErrorResponse(new Error('x')) === null, 'storageErrorResponse mapping')

// URL formats
ok(new Storage({ ...base, endpoint: 'https://s3.example.com' }).publicUrl('a/b.png') === 'https://s3.example.com/bkt/a/b.png', 'path-style')
ok(new Storage({ ...base, endpoint: 'https://s3.example.com', virtualHosting: true }).publicUrl('a/b.png') === 'https://bkt.s3.example.com/a/b.png', 'virtual-hosted')
ok(new Storage({ ...base, publicUrl: 'https://cdn.example.com' }).publicUrl('a/b.png') === 'https://cdn.example.com/a/b.png', 'S3_PUBLIC_URL override')
ok(u.configured === false && new Storage({ ...base, accessKeyId: '', publicUrl: 'https://cdn.x' }).publicUrl('a.png') === 'https://cdn.x/a.png', 'publicUrl works unconfigured with override')

// keys
const keys = new Set(Array.from({ length: 2000 }, () => s.newKey('p', 'png')))
ok(keys.size === 2000, 'keys unique (2000)')
ok([...keys].every((k) => /^p\/[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.png$/.test(k)), 'keys are uuidv7 + ext')

stub.stop()
console.log(fails ? `FAIL (${fails})` : 'OK')
process.exit(fails ? 1 : 0)
