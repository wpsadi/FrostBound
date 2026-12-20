/**
 * Cross-session cache of baked sprite textures (IndexedDB, PNG blobs, LRU, <= ~20 MB).
 * Key = content fingerprint of the Graphics subtree + frame + bake resolution + dpr + quality + VERSION.
 * Everything here is best-effort: any failure silently degrades to a normal bake.
 * Bump VERSION whenever art code changes in a way a fingerprint would not notice.
 */
import { Container, Graphics, Texture, ImageSource, type Renderer } from 'pixi.js'

const VERSION = 1
const DB = 'frostbound-bake'
const MAX_BYTES = 20 * 1024 * 1024
const MAX_ENTRY = 1.5 * 1024 * 1024

type Meta = { key: string; size: number; t: number }
const blobs = new Map<string, Blob>()
const metas = new Map<string, Meta>()
let db: IDBDatabase | null = null
let loading: Promise<void> | null = null
let bytes = 0
const persisted = new Set<string>()

const req = <T,>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })

/** Start loading the cache (idempotent, never throws). */
export function primeBakeCache(): Promise<void> {
  if (loading) return loading
  loading = (async () => {
    try {
      if (typeof indexedDB === 'undefined') return
      const open = indexedDB.open(DB, VERSION)
      open.onupgradeneeded = () => {
        const d = open.result
        for (const s of Array.from(d.objectStoreNames)) d.deleteObjectStore(s)
        d.createObjectStore('meta', { keyPath: 'key' })
        d.createObjectStore('blobs')
      }
      db = await req(open)
      const tx = db.transaction(['meta', 'blobs'], 'readonly')
      const ms = (await req(tx.objectStore('meta').getAll())) as Meta[]
      const bs = tx.objectStore('blobs')
      const keys = (await req(bs.getAllKeys())) as string[]
      const vals = (await req(bs.getAll())) as Blob[]
      keys.forEach((k, i) => { if (vals[i]) blobs.set(k, vals[i]!) })
      for (const m of ms) if (blobs.has(m.key)) { metas.set(m.key, m); bytes += m.size }
    } catch { db = null }
  })()
  return loading
}

export const bakeCacheKey = (fp: string, w: number, h: number, res: number, crisp: boolean) =>
  `${VERSION}|${typeof devicePixelRatio === 'number' ? devicePixelRatio : 1}|${crisp ? 1 : 0}|${w}x${h}@${res}|${fp}`

/** Cheap content hash (cyrb53) */
function hash(s: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36) + s.length.toString(36)
}

const replacer = (k: string, v: unknown) => {
  if (v && typeof v === 'object') {
    if (v instanceof Texture) { if (v === Texture.WHITE) return 'W'; throw new Error('tex') }
    if (k === 'fill') throw new Error('gradient')
    const ins = (v as { instructions?: unknown }).instructions
    if (!Array.isArray(v) && Array.isArray(ins)) return { i: ins }
  }
  return v
}

function walk(o: Container, out: string[]): boolean {
  if (o.destroyed) return false
  if (o.constructor !== Container && o.constructor !== Graphics) return false
  if (o.filters && (Array.isArray(o.filters) ? o.filters.length : true)) return false
  if (o.mask || (o as unknown as { effects?: unknown[] }).effects?.length) return false
  out.push(`[${o.x},${o.y},${o.scale.x},${o.scale.y},${o.rotation},${o.skew.x},${o.skew.y},${o.pivot.x},${o.pivot.y},${o.alpha},${o.tint},${o.visible ? 1 : 0},${o.blendMode}`)
  if (o instanceof Graphics) out.push(JSON.stringify(o.context.instructions, replacer))
  for (const c of o.children) if (!walk(c as Container, out)) return false
  out.push(']')
  return true
}

/** Stable content fingerprint of a display subtree, or null when it cannot be fingerprinted safely. */
export function fingerprint(root: Container): string | null {
  try {
    const out: string[] = []
    if (!walk(root, out)) return null
    return hash(out.join(''))
  } catch { return null }
}

export const cachedBlob = (key: string): Blob | null => {
  const b = blobs.get(key)
  const m = metas.get(key)
  if (b && m) { m.t = Date.now(); touched.add(key); scheduleFlush() }
  return b ?? null
}

/** Decode a cached entry into a texture whose logical size is `w` wide. */
export async function textureFromBlob(blob: Blob, w: number): Promise<Texture> {
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none' })
  const source = new ImageSource({ resource: bmp, resolution: bmp.width / Math.max(1, w) })
  return new Texture({ source })
}

// ---- persistence: one entry per idle slot so a GPU read-back never lands inside a hot frame
type Pending = { key: string; tex: Texture }
const queue: Pending[] = []
const touched = new Set<string>()
let flushTimer = false
let draining = false
const idle = (fn: () => void) => {
  const w = globalThis as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void }
  if (w.requestIdleCallback) w.requestIdleCallback(fn, { timeout: 4000 })
  else setTimeout(fn, 300)
}

export function persistTexture(renderer: Renderer, key: string, tex: Texture) {
  if (!db || persisted.has(key) || blobs.has(key) || queue.length > 600) return
  persisted.add(key)
  queue.push({ key, tex })
  if (!draining) { draining = true; idle(() => drain(renderer)) }
}

function drain(renderer: Renderer) {
  const it = queue.shift()
  if (!it) { draining = false; return }
  const next = () => idle(() => drain(renderer))
  try {
    if (!db || it.tex.destroyed) return next()
    const canvas = renderer.extract.canvas(it.tex) as HTMLCanvasElement
    canvas.toBlob((blob) => {
      try { if (blob && blob.size <= MAX_ENTRY) void store(it.key, blob) } catch { /* ignore */ }
      next()
    }, 'image/png')
  } catch { next() }
}

async function store(key: string, blob: Blob) {
  if (!db) return
  try {
    // evict least-recently-used until the new entry fits
    const need = bytes + blob.size - MAX_BYTES
    const drop: string[] = []
    if (need > 0) {
      let freed = 0
      for (const m of [...metas.values()].sort((a, b) => a.t - b.t)) {
        if (freed >= need) break
        drop.push(m.key); freed += m.size
      }
    }
    const tx = db.transaction(['meta', 'blobs'], 'readwrite')
    for (const k of drop) {
      tx.objectStore('meta').delete(k); tx.objectStore('blobs').delete(k)
      const m = metas.get(k); if (m) bytes -= m.size
      metas.delete(k); blobs.delete(k)
    }
    const m: Meta = { key, size: blob.size, t: Date.now() }
    tx.objectStore('blobs').put(blob, key)
    tx.objectStore('meta').put(m)
    metas.set(key, m); blobs.set(key, blob); bytes += blob.size
  } catch { /* quota or closed db: give up silently */ }
}

function scheduleFlush() {
  if (flushTimer) return
  flushTimer = true
  setTimeout(() => {
    flushTimer = false
    try {
      if (!db || !touched.size) return
      const tx = db.transaction('meta', 'readwrite')
      for (const k of touched) { const m = metas.get(k); if (m) tx.objectStore('meta').put(m) }
      touched.clear()
    } catch { /* ignore */ }
  }, 5000)
}
