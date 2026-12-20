/**
 * Voice relay wire format (see docs/VOICE.md — the backend implements exactly this).
 *
 *  client → server  binary: [codec u8][seq u16 BE][ts ms u32 BE][payload…]          (≤ 1200 B, ≤ 60/s)
 *  server → client  binary: [codec u8][slot u8][seq u16 BE][ts ms u32 BE][payload…]
 *  text: state / hostmute / speaking / ping   ←→   roster / joined / left / pong / error
 */
export const CODEC_OPUS = 1
export const CODEC_ULAW = 2
export type CodecId = typeof CODEC_OPUS | typeof CODEC_ULAW

export const FRAME_MS = 20
export const MAX_FRAME = 1200

export type RosterSlot = {
  slot: number
  user: string
  mic: boolean
  muted: boolean
  deaf: boolean
  hostMuted: boolean
  /** newer servers: in the call (connected) — older ones list only connected people anyway */
  inCall?: boolean
  speaking?: boolean
  /** optional hint we send: 'ulaw' when this browser cannot decode Opus */
  dec?: 'opus' | 'ulaw'
  /** 'pet' = a companion in the call with its OWNER (no audio; `user` is the companion id). Absent = a person. Mirrors VoiceRosterSlot (game/protocol.ts) */
  kind?: 'user' | 'pet'
  owner?: string
  name?: string
  petKind?: 'claude' | 'chatgpt'
}

export const isPet = (r: RosterSlot) => r.kind === 'pet'

export type VoiceServerText =
  | { t: 'roster'; host?: string | null; slots: RosterSlot[] }
  | { t: 'pong'; at: number; serverAt: number }
  | { t: 'error'; message: string }
  | { t: 'joined'; user: string; slot?: number }
  | { t: 'left'; user: string; slot?: number }
  | { t: 'speaking'; user: string; slot?: number; value: boolean }

export type VoiceClientText =
  | { t: 'state'; mic: boolean; muted: boolean; deaf: boolean; inCall?: boolean; dec?: 'opus' | 'ulaw' }
  | { t: 'hostmute'; user: string; value: boolean }
  | { t: 'speaking'; value: boolean }
  | { t: 'ping'; at: number }

/** Build an outgoing frame (client → server). */
export function packFrame(codec: CodecId, seq: number, ts: number, payload: Uint8Array): Uint8Array | null {
  if (payload.byteLength + 7 > MAX_FRAME) return null
  const out = new Uint8Array(7 + payload.byteLength)
  out[0] = codec
  out[1] = (seq >>> 8) & 0xff
  out[2] = seq & 0xff
  const t = ts >>> 0
  out[3] = (t >>> 24) & 0xff
  out[4] = (t >>> 16) & 0xff
  out[5] = (t >>> 8) & 0xff
  out[6] = t & 0xff
  out.set(payload, 7)
  return out
}

export type InFrame = { codec: number; slot: number; seq: number; ts: number; payload: Uint8Array }

/** Parse an incoming frame (server → client). */
export function unpackFrame(buf: ArrayBuffer): InFrame | null {
  if (buf.byteLength < 9) return null
  const b = new Uint8Array(buf)
  return {
    codec: b[0]!,
    slot: b[1]!,
    seq: (b[2]! << 8) | b[3]!,
    ts: ((b[4]! << 24) | (b[5]! << 16) | (b[6]! << 8) | b[7]!) >>> 0,
    payload: b.subarray(8),
  }
}

/** Signed distance a→b on a u16 ring. */
export const seqDelta = (a: number, b: number) => ((b - a + 0x18000) & 0xffff) - 0x8000

// ───────────── G.711 μ-law (fallback codec, 16 kHz mono) ─────────────
const BIAS = 0x84
const CLIP = 32635

export function ulawEncode(pcm: Float32Array): Uint8Array {
  const out = new Uint8Array(pcm.length)
  for (let i = 0; i < pcm.length; i++) {
    let s = Math.max(-1, Math.min(1, pcm[i]!)) * 32767 | 0
    const sign = s < 0 ? 0x80 : 0
    if (sign) s = -s
    if (s > CLIP) s = CLIP
    s += BIAS
    let exp = 7
    for (let m = 0x4000; (s & m) === 0 && exp > 0; m >>= 1) exp--
    const mant = (s >> (exp + 3)) & 0x0f
    out[i] = ~(sign | (exp << 4) | mant) & 0xff
  }
  return out
}

const ULAW_TABLE = (() => {
  const t = new Float32Array(256)
  for (let i = 0; i < 256; i++) {
    const u = ~i & 0xff
    const sign = u & 0x80, exp = (u >> 4) & 0x07, mant = u & 0x0f
    const s = (((mant << 3) + BIAS) << exp) - BIAS
    t[i] = (sign ? -s : s) / 32768
  }
  return t
})()

export function ulawDecode(bytes: Uint8Array): Float32Array {
  const out = new Float32Array(bytes.length)
  for (let i = 0; i < bytes.length; i++) out[i] = ULAW_TABLE[bytes[i]!]!
  return out
}

/** rms → 0..1 display level (−52 dBFS silent, −12 dBFS full). */
export function levelOf(rms: number): number {
  if (!(rms > 0)) return 0
  const db = 20 * Math.log10(rms)
  return Math.max(0, Math.min(1, (db + 52) / 40))
}
