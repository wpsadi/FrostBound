// Speech-to-text for the call: POST /api/voice/transcribe (docs/VOICE.md "Transcription").
// A short clip (webm/ogg/mp4/wav) goes to the upstream `gpt-transcribe` model (OpenAI-style multipart /audio/transcriptions).
// The key and base URL live in the backend env only: they are never sent to a client and never logged. Clips are never stored.
import type { Context } from 'hono'
import { env } from './env'
import { aiEnabled } from './ai'
import * as R from './game/rooms'
import { deliverOwnerMessageToPet } from './game/companionInbox'
import type { AuthEnv } from './auth'

export const TRANSCRIBE_MODEL = 'gpt-transcribe'
export const MAX_BYTES = 1_500_000
export const MAX_MS = 20_000
/** compressed clips (opus in webm/ogg, aac in mp4) are at most ~128 kbit/s: bytes bound the duration where the header can't tell */
const MAX_COMPRESSED_BYTES = Math.round((MAX_MS / 1000) * 16_000)
const num = (v: string | undefined, d: number) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d)
// read at call time so a test can set them before boot; defaults are the documented limits
const gapMs = () => num(process.env.TRANSCRIBE_GAP_MS, 2000)
const perMin = () => num(process.env.TRANSCRIBE_PER_MIN, 20)
const upstreamMs = () => num(process.env.TRANSCRIBE_TIMEOUT_MS, 20_000)

type Mime = { ext: 'webm' | 'ogg' | 'm4a' | 'wav'; type: string }
/** sniff the container (never trust the Content-Type alone) */
function sniff(b: Uint8Array): Mime | null {
  const at = (i: number, s: string) => s.split('').every((ch, k) => b[i + k] === ch.charCodeAt(0))
  if (b.length > 12 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { ext: 'webm', type: 'audio/webm' }
  if (b.length > 12 && at(0, 'OggS')) return { ext: 'ogg', type: 'audio/ogg' }
  if (b.length > 44 && at(0, 'RIFF') && at(8, 'WAVE')) return { ext: 'wav', type: 'audio/wav' }
  if (b.length > 12 && at(4, 'ftyp')) return { ext: 'm4a', type: 'audio/mp4' }
  return null
}

/** exact duration of a PCM WAV from its header (ms), or null when it can't be read */
function wavMs(b: Uint8Array): number | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let p = 12, rate = 0, dataLen = -1
  while (p + 8 <= b.length) {
    const id = String.fromCharCode(b[p]!, b[p + 1]!, b[p + 2]!, b[p + 3]!)
    const len = dv.getUint32(p + 4, true)
    if (id === 'fmt ' && p + 20 <= b.length) rate = dv.getUint32(p + 16, true) // byte rate
    if (id === 'data') { dataLen = Math.min(len, b.length - p - 8); break }
    p += 8 + len + (len & 1)
  }
  return rate > 0 && dataLen >= 0 ? Math.round((dataLen / rate) * 1000) : null
}

const hits = new Map<number, { last: number; recent: number[] }>()
const inflight = new Set<number>()
const err = (c: Context<AuthEnv>, status: number, error: string, message: string, retryAfter?: number) => {
  if (retryAfter) c.header('Retry-After', String(retryAfter))
  return c.json({ error, message, ...(retryAfter ? { retryAfter } : {}) }, status as 400)
}

/** body of a request, refusing as soon as it goes over `max` (a lying or missing Content-Length can't make us buffer a lot) */
async function readCapped(req: Request, max: number): Promise<Uint8Array | null> {
  const cl = Number(req.headers.get('content-length'))
  if (Number.isFinite(cl) && cl > max) return null
  if (!req.body) return new Uint8Array()
  const parts: Uint8Array[] = []
  let n = 0
  const reader = req.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    n += value.byteLength
    if (n > max) { void reader.cancel().catch(() => {}); return null }
    parts.push(value)
  }
  const out = new Uint8Array(n)
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.byteLength }
  return out
}

const clean = (s: unknown) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300)
/** only punctuation / a lone sound: not worth sending to a pet */
const emptyish = (t: string) => !/[\p{L}\p{N}]/u.test(t)

const HINT: Record<string, { language?: string; prompt?: string }> = {
  en: { language: 'en' },
  hi: { language: 'hi' },
  hinglish: { prompt: 'Hinglish: Hindi spoken casually, written in Roman (English) letters, mixed with English words.' },
}

async function upstream(bytes: Uint8Array, mime: Mime, lang: string | null): Promise<{ text: string } | { status: number; retryAfter?: number }> {
  const form = new FormData()
  form.append('model', TRANSCRIBE_MODEL)
  form.append('file', new Blob([bytes as BlobPart], { type: mime.type }), `clip.${mime.ext}`)
  form.append('response_format', 'json')
  const h = lang ? HINT[lang] : undefined
  if (h?.language) form.append('language', h.language)
  if (h?.prompt) form.append('prompt', h.prompt)
  try {
    const r = await fetch(`${env.openaiBase.replace(/\/+$/, '')}/audio/transcriptions`, {
      method: 'POST', headers: { authorization: `Bearer ${env.openaiKey}` }, body: form, signal: AbortSignal.timeout(upstreamMs()),
    })
    if (r.status === 429) return { status: 429, retryAfter: Math.min(30, Math.max(1, Math.round(Number(r.headers.get('retry-after')) || 3))) }
    if (!r.ok) { void r.body?.cancel().catch(() => {}); return { status: r.status } }
    const j = (await r.json().catch(() => null)) as { text?: unknown } | null
    return j && typeof j.text === 'string' ? { text: j.text } : { status: 502 }
  } catch { return { status: 0 } } // network error or timeout
}

/**
 * POST /api/voice/transcribe?lang=en|hi|hinglish[&for=pet]   body = the clip (Content-Type audio/*)
 *   200 {ok, text, empty?, pet?}       text is plain; pet = {id,name,heard:true} when `for=pet` delivered it to the caller's own companion
 *   4xx/5xx {error, message, retryAfter?}  bad_audio 400 · unsupported 415 · too_large 413 · too_long 422 · not_member 403 · too_fast / too_many / busy / upstream_busy 429 · ai_off / ai_unavailable 503
 */
export async function transcribeRoute(c: Context<AuthEnv>) {
  const user = c.get('user')
  c.header('Cache-Control', 'no-store')
  if (!user.room_code || !(await R.holdsMember(user.room_code))) return err(c, 403, 'not_member', 'Join a room first')
  if (!aiEnabled()) return err(c, 503, 'ai_off', 'Speech recognition is not available right now', 30)
  const now = Date.now()
  const h = hits.get(user.id) ?? { last: 0, recent: [] }
  hits.set(user.id, h)
  h.recent = h.recent.filter((t) => now - t < 60_000)
  if (inflight.has(user.id)) return err(c, 429, 'busy', 'One clip at a time', 1)
  if (now - h.last < gapMs()) return err(c, 429, 'too_fast', 'Easy there, one clip every couple of seconds', Math.max(1, Math.ceil((gapMs() - (now - h.last)) / 1000)))
  if (h.recent.length >= perMin()) return err(c, 429, 'too_many', 'That is a lot of talking, wait a moment', Math.max(1, Math.ceil((60_000 - (now - h.recent[0]!)) / 1000)))
  if (hits.size > 5000) hits.clear()
  inflight.add(user.id)
  try {
    const body = await readCapped(c.req.raw, MAX_BYTES)
    if (!body) return err(c, 413, 'too_large', 'That clip is too long')
    const mime = sniff(body)
    if (!body.length) return err(c, 400, 'bad_audio', 'No audio received')
    if (!mime) return err(c, 415, 'unsupported', 'Send a webm, ogg, mp4 or wav clip')
    const declared = Number(c.req.query('ms'))
    const ms = mime.ext === 'wav' ? wavMs(body) : Number.isFinite(declared) && declared > 0 ? declared : null
    if ((ms !== null && ms > MAX_MS + 500) || (mime.ext !== 'wav' && body.length > MAX_COMPRESSED_BYTES)) return err(c, 422, 'too_long', `Clips are at most ${MAX_MS / 1000} seconds`)
    if (mime.ext === 'wav' && ms === null) return err(c, 400, 'bad_audio', 'Unreadable wav header')
    // a countable attempt from here on (the upstream may be spent)
    h.last = now
    h.recent.push(now)
    const lang = c.req.query('lang') ?? null
    const r = await upstream(body, mime, lang && lang in HINT ? lang : null)
    if ('status' in r) {
      if (r.status === 429) return err(c, 429, 'upstream_busy', 'The listening ears are busy, try again in a moment', r.retryAfter ?? 3)
      if (r.status >= 400 && r.status < 500 && r.status !== 401 && r.status !== 403 && r.status !== 404) return err(c, 422, 'unreadable', 'Could not make out that clip')
      console.warn(`[transcribe] upstream ${r.status || 'unreachable'}`)
      return err(c, 503, 'ai_unavailable', 'The listening ears are resting, try again soon', 5)
    }
    const text = clean(r.text)
    if (!text || emptyish(text)) return c.json({ ok: true, text: '', empty: true })
    if (c.req.query('for') === 'pet') {
      const d = await deliverOwnerMessageToPet(user.username, text, 'voice')
      return c.json({ ok: true, text, pet: d.ok ? { id: d.pet.id, name: d.pet.name, heard: true } : null, ...(d.ok ? {} : { petError: d.reason }) })
    }
    return c.json({ ok: true, text })
  } finally { inflight.delete(user.id) }
}
