import { S3Client } from 'bun'
// NOTE: when the layout moves to vdogen-style, change this to `import { env } from '@/config/env'`.
import { env } from '../env'

export type S3Config = {
  accessKeyId: string
  secretAccessKey: string
  bucket: string
  endpoint: string
  region: string
  virtualHosting: boolean
  publicUrl: string
}

export type PutRules = { maxBytes: number; types: string[] }

/** Presets (override per call). */
export const IMAGE_UPLOAD: PutRules = { types: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'], maxBytes: 5 * 1024 * 1024 }
export const AUDIO_UPLOAD: PutRules = { types: ['audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/webm', 'audio/ogg'], maxBytes: 25 * 1024 * 1024 }

export class StorageNotConfiguredError extends Error {
  readonly code = 'STORAGE_NOT_CONFIGURED'
  constructor() {
    super('Object storage is not configured (S3_* env vars missing)')
    this.name = 'StorageNotConfiguredError'
  }
}
export class StorageValidationError extends Error {
  readonly code: 'TOO_LARGE' | 'BAD_TYPE' | 'BAD_KEY'
  constructor(code: 'TOO_LARGE' | 'BAD_TYPE' | 'BAD_KEY', message: string) {
    super(message)
    this.name = 'StorageValidationError'
    this.code = code
  }
}

export type PutInput = Uint8Array | ArrayBuffer | Blob | ReadableStream<Uint8Array>

const KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._\-/]*$/

/** uuid v7-ish: time-ordered prefix + 74 random bits (crypto), unguessable. */
function uuid7(): string {
  const b = crypto.getRandomValues(new Uint8Array(16))
  const t = BigInt(Date.now())
  for (let i = 0; i < 6; i++) b[i] = Number((t >> BigInt(8 * (5 - i))) & 0xffn)
  b[6] = (b[6]! & 0x0f) | 0x70
  b[8] = (b[8]! & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export class Storage {
  private client: S3Client | null = null
  constructor(private readonly cfg: S3Config) {}

  get configured(): boolean {
    const c = this.cfg
    return !!(c.accessKeyId && c.secretAccessKey && c.bucket && c.endpoint)
  }

  private s3(): S3Client {
    if (!this.configured) throw new StorageNotConfiguredError()
    const c = this.cfg
    return (this.client ??= new S3Client({
      accessKeyId: c.accessKeyId,
      secretAccessKey: c.secretAccessKey,
      bucket: c.bucket,
      endpoint: c.endpoint,
      region: c.region,
      virtualHostedStyle: c.virtualHosting,
    }))
  }

  private checkKey(key: string) {
    if (!KEY_RE.test(key) || key.includes('..') || key.length > 512) throw new StorageValidationError('BAD_KEY', 'invalid storage key')
  }

  /** `${prefix}/${uuidv7}.${ext}` — unguessable, unique. */
  newKey(prefix: string, ext: string): string {
    const p = prefix.replace(/^\/+|\/+$/g, '')
    const e = ext.replace(/^\./, '').toLowerCase()
    const key = `${p ? p + '/' : ''}${uuid7()}${e ? '.' + e : ''}`
    this.checkKey(key)
    return key
  }

  /** Public URL of an object: S3_PUBLIC_URL, else virtual-hosted / path-style from the endpoint. Works unconfigured only if S3_PUBLIC_URL is set. */
  publicUrl(key: string): string {
    this.checkKey(key)
    const c = this.cfg
    const path = key.split('/').map(encodeURIComponent).join('/')
    if (c.publicUrl) return `${c.publicUrl}/${path}`
    if (!this.configured) throw new StorageNotConfiguredError()
    if (c.virtualHosting) {
      const u = new URL(c.endpoint)
      return `${u.protocol}//${c.bucket}.${u.host}${u.pathname.replace(/\/+$/, '')}/${path}`
    }
    return `${c.endpoint}/${c.bucket}/${path}`
  }

  /** Validates size + MIME (parameters like `; charset` ignored), uploads, returns key + public URL. */
  async put(key: string, data: PutInput, contentType: string, rules: PutRules = IMAGE_UPLOAD): Promise<{ key: string; url: string; size: number }> {
    const client = this.s3()
    this.checkKey(key)
    const type = contentType.split(';')[0]!.trim().toLowerCase()
    if (!rules.types.includes(type)) throw new StorageValidationError('BAD_TYPE', `content type ${type || '(none)'} is not allowed`)
    let body: Uint8Array | Blob
    if (data instanceof ReadableStream) {
      // Bounded read: abort as soon as the limit is crossed.
      const parts: Uint8Array[] = []
      let n = 0
      const reader = data.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        n += value.byteLength
        if (n > rules.maxBytes) {
          await reader.cancel().catch(() => {})
          throw new StorageValidationError('TOO_LARGE', `object exceeds ${rules.maxBytes} bytes`)
        }
        parts.push(value)
      }
      body = new Blob(parts as BlobPart[])
    } else if (data instanceof ArrayBuffer) body = new Uint8Array(data)
    else body = data
    const size = body instanceof Blob ? body.size : body.byteLength
    if (size > rules.maxBytes) throw new StorageValidationError('TOO_LARGE', `object exceeds ${rules.maxBytes} bytes`)
    if (size === 0) throw new StorageValidationError('TOO_LARGE', 'empty object')
    await client.write(key, body, { type })
    return { key, url: this.publicUrl(key), size }
  }

  async exists(key: string): Promise<boolean> {
    const client = this.s3()
    this.checkKey(key)
    return client.exists(key)
  }

  async delete(key: string): Promise<void> {
    const client = this.s3()
    this.checkKey(key)
    await client.delete(key)
  }

  /** Read back through the S3 API (not the public URL). */
  async get(key: string): Promise<Uint8Array> {
    const client = this.s3()
    this.checkKey(key)
    return client.file(key).bytes()
  }

  /** Time-limited signed GET (for private objects). */
  presignGet(key: string, expiresIn = 900): string {
    const client = this.s3()
    this.checkKey(key)
    return client.presign(key, { method: 'GET', expiresIn })
  }
}

/** Default instance from the backend env. */
export const storage = new Storage(env.s3)

/**
 * Maps storage errors to a JSON Response (503 / 413 / 415 / 400); returns null for other errors.
 * Framework-free: usable as `const r = storageErrorResponse(e); if (r) return r; throw e` in a Hono handler.
 */
export function storageErrorResponse(e: unknown): Response | null {
  if (e instanceof StorageNotConfiguredError) return storageUnavailable()
  if (e instanceof StorageValidationError) {
    const status = e.code === 'TOO_LARGE' ? 413 : e.code === 'BAD_TYPE' ? 415 : 400
    return Response.json({ error: e.code, message: e.message }, { status })
  }
  return null
}

/** 503 `{error:"STORAGE_NOT_CONFIGURED"}`. Hono accepts a plain Response as `return storageUnavailable(c)`; `c` is optional and unused. */
export function storageUnavailable(_c?: unknown): Response {
  return Response.json({ error: 'STORAGE_NOT_CONFIGURED' }, { status: 503 })
}
