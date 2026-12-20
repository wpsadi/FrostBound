'use client'
import { useSyncExternalStore } from 'react'
import { api, ApiError } from '@/lib/api'

/** api() with a hard deadline, so no lobby request can ever hang the UI. */
export async function apiWithin<T>(path: string, body?: unknown, ms = 9000): Promise<T> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), ms)
  try {
    return await api<T>(path, body, { signal: ctrl.signal })
  } catch (e) {
    if (e instanceof ApiError) throw e
    if ((e as Error).name === 'AbortError') throw new Error('The snow is too deep — the village hall took too long to answer.')
    throw new Error('We could not reach the village hall. Check your connection and try again.')
  } finally {
    clearTimeout(timer)
  }
}

/** Deterministic PRNG so SSR + client render the same village. */
export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const RM = '(prefers-reduced-motion: reduce)'
function subscribeRM(cb: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {}
  const mq = window.matchMedia(RM)
  mq.addEventListener('change', cb)
  return () => mq.removeEventListener('change', cb)
}
const getRM = () => (typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(RM).matches)

export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeRM, getRM, () => false)
}

export function setTaleTheme(theme: 'light' | 'dark' | 'cosy' | 'spooky') {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.theme = theme === 'dark' || theme === 'spooky' ? 'spooky' : 'cosy'
}

/** Copy text with a clipboard API → execCommand fallback. Resolves true on success. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true }
  } catch { /* fall through */ }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'; ta.style.opacity = '0'; ta.style.left = '-9999px'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch { return false }
}

/** Pull a 5-letter room code out of whatever was typed or pasted (code or invite link). */
export function extractCode(raw: string): string {
  const s = raw.trim().toUpperCase()
  const m = s.match(/ROOM\/([A-Z0-9]{5})/) ?? s.match(/\b([A-Z0-9]{5})\b/)
  return (m?.[1] ?? s.replace(/[^A-Z0-9]/g, '')).slice(0, 5)
}
