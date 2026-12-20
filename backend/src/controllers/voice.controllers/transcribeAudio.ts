import { createRoute } from '@hono/zod-openapi'
import { aiEnabled } from '@/ai'
import * as R from '@/game/rooms'
import { deliverOwnerMessageToPet } from '@/game/companionInbox'
import { TranscribeErrorSchema, TranscribeQuerySchema, TranscribeResultSchema } from '@/schemas/voice.schemas'
import { MAX_BYTES, MAX_COMPRESSED_BYTES, MAX_MS, HINT, clean, emptyish, gapMs, perMin, readCapped, sniff, upstream, wavMs } from '@/utils/transcribe'
import type { AppContext } from '@/utils/app-context'

const errBody = (description: string) => ({ content: { 'application/json': { schema: TranscribeErrorSchema } }, description })

export const transcribeAudioRoute = createRoute({
  method: 'post',
  path: '/transcribe',
  tags: ['Voice'],
  summary: 'Transcribe a short clip',
  description:
    'Speech-to-text for the call and "talk to your pet". Body = the raw clip (webm/ogg/mp4/wav, at most ~20 s), Content-Type audio/*. Clips are never stored. With `for=pet` the text is delivered to the caller\'s own companion.',
  request: {
    query: TranscribeQuerySchema,
    body: { required: true, content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } }, description: 'The audio clip (raw bytes).' },
  },
  responses: {
    200: { content: { 'application/json': { schema: TranscribeResultSchema } }, description: 'Transcription' },
    400: errBody('bad_audio'),
    401: errBody('Not signed in'),
    403: errBody('not_member'),
    413: errBody('too_large'),
    415: errBody('unsupported'),
    422: errBody('too_long / unreadable'),
    429: errBody('too_fast / too_many / busy / upstream_busy'),
    503: errBody('ai_off / ai_unavailable'),
  },
})

const hits = new Map<number, { last: number; recent: number[] }>()
const inflight = new Set<number>()
const err = (c: AppContext, status: number, error: string, message: string, retryAfter?: number) => {
  if (retryAfter) c.header('Retry-After', String(retryAfter))
  return c.json({ error, message, ...(retryAfter ? { retryAfter } : {}) }, status as 400)
}

/**
 * POST /api/voice/transcribe?lang=en|hi|hinglish[&for=pet]   body = the clip (Content-Type audio/*)
 *   200 {ok, text, empty?, pet?}       text is plain; pet = {id,name,heard:true} when `for=pet` delivered it to the caller's own companion
 *   4xx/5xx {error, message, retryAfter?}
 * The body is read raw and capped (not through a validator).
 */
export const transcribeAudioHandler = async (c: AppContext) => {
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
  } finally {
    inflight.delete(user.id)
  }
}
