'use client'
import type { PublicUser } from './game/protocol'
import { apiUrl, wsUrl as socketUrl } from './endpoint'

const TOKEN_KEY = 'ff_token'

export function getToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY) } catch { return null }
}
export function setToken(t: string | null) {
  try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY) } catch { /* private mode */ }
  // mirror into a readable cookie so the Next proxy can gate routes
  document.cookie = t ? `ff_session=1; path=/; max-age=${60 * 60 * 24 * 14}; samesite=lax` : 'ff_session=; path=/; max-age=0'
}

export class ApiError extends Error { constructor(public status: number, message: string, public data?: Record<string, unknown>) { super(message) } }

export async function api<T = unknown>(path: string, body?: unknown, init?: RequestInit): Promise<T> {
  const t = getToken()
  const res = await fetch(apiUrl(`/api${path}`), {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    ...init,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401) setToken(null)
    throw new ApiError(res.status, (data as { error?: string }).error ?? `Request failed (${res.status})`, data as Record<string, unknown>)
  }
  return data as T
}

/** Streams plain-text from a POST endpoint, calling onChunk with the accumulated text. */
export async function apiStream(path: string, body: unknown, onChunk: (full: string) => void, signal?: AbortSignal): Promise<{ text: string; headers: Headers }> {
  const t = getToken()
  const res = await fetch(apiUrl(`/api${path}`), {
    method: 'POST', signal,
    headers: { 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t}` } : {}) },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new ApiError(res.status, (data as { error?: string }).error ?? 'Request failed')
  }
  const reader = res.body?.getReader()
  const dec = new TextDecoder()
  let full = ''
  if (reader) {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      full += dec.decode(value, { stream: true })
      onChunk(full)
    }
  } else { full = await res.text(); onChunk(full) }
  return { text: full, headers: res.headers }
}

export type LoginResponse = { token: string; user: PublicUser; created: boolean; roomCode: string | null; roomStatus?: 'lobby' | 'playing' | 'finished' | null }

/** The game WebSocket endpoint (backend /ws), derived from NEXT_PUBLIC_API_URL. */
export function wsUrl(token: string, room: string): string {
  return `${socketUrl('/ws')}?token=${encodeURIComponent(token)}&room=${encodeURIComponent(room)}`
}
/** Kept as a list for the reconnect logic (net.ts / voice client): there is exactly one endpoint now. */
export function wsUrls(token: string, room: string): string[] { return [wsUrl(token, room)] }
