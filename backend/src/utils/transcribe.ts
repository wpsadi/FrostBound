// Pure speech-to-text logic (sniffing, caps, upstream call). The HTTP handler lives in controllers/voice.controllers/transcribeAudio.ts.
// (docs/VOICE.md "Transcription").
// A short clip (webm/ogg/mp4/wav) goes to the upstream `gpt-transcribe` model (OpenAI-style multipart /audio/transcriptions).
// The key and base URL live in the backend env only: they are never sent to a client and never logged. Clips are never stored.
import { env } from '@/env'

export const TRANSCRIBE_MODEL = 'gpt-transcribe'
export const MAX_BYTES = 1_500_000
export const MAX_MS = 20_000
/** compressed clips (opus in webm/ogg, aac in mp4) are at most ~128 kbit/s: bytes bound the duration where the header can't tell */
export const MAX_COMPRESSED_BYTES = Math.round((MAX_MS / 1000) * 16_000)
const num = (v: string | undefined, d: number) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d)
// read at call time so a test can set them before boot; defaults are the documented limits
export const gapMs = () => num(process.env.TRANSCRIBE_GAP_MS, 2000)
export const perMin = () => num(process.env.TRANSCRIBE_PER_MIN, 20)
export const upstreamMs = () => num(process.env.TRANSCRIBE_TIMEOUT_MS, 20_000)

export type Mime = { ext: 'webm' | 'ogg' | 'm4a' | 'wav'; type: string }
/** sniff the container (never trust the Content-Type alone) */
export function sniff(b: Uint8Array): Mime | null {
  const at = (i: number, s: string) => s.split('').every((ch, k) => b[i + k] === ch.charCodeAt(0))
  if (b.length > 12 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { ext: 'webm', type: 'audio/webm' }
  if (b.length > 12 && at(0, 'OggS')) return { ext: 'ogg', type: 'audio/ogg' }
  if (b.length > 44 && at(0, 'RIFF') && at(8, 'WAVE')) return { ext: 'wav', type: 'audio/wav' }
  if (b.length > 12 && at(4, 'ftyp')) return { ext: 'm4a', type: 'audio/mp4' }
  return null
}

/** exact duration of a PCM WAV from its header (ms), or null when it can't be read */
export function wavMs(b: Uint8Array): number | null {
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

/** body of a request, refusing as soon as it goes over `max` (a lying or missing Content-Length can't make us buffer a lot) */
export async function readCapped(req: Request, max: number): Promise<Uint8Array | null> {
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


export const clean = (s: unknown) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300)
/** only punctuation / a lone sound: not worth sending to a pet */
export const emptyish = (t: string) => !/[\p{L}\p{N}]/u.test(t)

export const HINT: Record<string, { language?: string; prompt?: string }> = {
  en: { language: 'en' },
  hi: { language: 'hi' },
  hinglish: { prompt: 'Hinglish: Hindi spoken casually, written in Roman (English) letters, mixed with English words.' },
}

export async function upstream(bytes: Uint8Array, mime: Mime, lang: string | null): Promise<{ text: string } | { status: number; retryAfter?: number }> {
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

