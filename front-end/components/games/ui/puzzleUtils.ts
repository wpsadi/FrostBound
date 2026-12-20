'use client'
import { useCallback, useEffect, useRef, useState, type FocusEvent } from 'react'
import type { EngineResult } from '@/components/games/types'
import { sfx } from '@/lib/audio/sfx'

/** Stable warm-ish colour per username so everyone sees the same colour for a friend. */
export function playerColor(name: string): string {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0
  const hue = (h * 137.508) % 360
  return `hsl(${Math.round(hue)} 75% 62%)`
}

export function initials(name: string): string {
  const parts = name.replace(/[_\-.]+/g, ' ').trim().split(/\s+/)
  const s = parts.length > 1 ? parts[0][0] + parts[1][0] : name.slice(0, 2)
  return s.toUpperCase()
}

export function hashString(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Deterministic PRNG (mulberry32) — everyone in the room gets identical layouts. */
export function seeded(seed: number | string) {
  let a = typeof seed === 'string' ? hashString(seed) : seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Split a string into user-perceived characters (handles emoji / symbol ciphers). */
export function graphemes(s: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: 'grapheme' }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter
  if (Seg) return Array.from(new Seg(undefined, { granularity: 'grapheme' }).segment(s), (x) => x.segment)
  return Array.from(s)
}

export function countWords(s: string): number {
  return s.trim().split(/\s+/).filter(Boolean).length
}

/**
 * Watches the server verdict and turns it into juicy one-shot effects.
 * Fires on content change, or when a busy→idle transition delivers a (possibly identical) verdict.
 */
export function useVerdict(lastResult: EngineResult, busy: boolean) {
  const [fx, setFx] = useState({ win: 0, fail: 0 })
  const prevKey = useRef(lastResult ? `${lastResult.ok}|${lastResult.message}|${lastResult.feedback ?? ''}` : '')
  const wasBusy = useRef(busy)
  useEffect(() => {
    const key = lastResult ? `${lastResult.ok}|${lastResult.message}|${lastResult.feedback ?? ''}` : ''
    const fresh = (key && key !== prevKey.current) || (wasBusy.current && !busy && !!lastResult)
    prevKey.current = key
    wasBusy.current = busy
    if (!fresh || !lastResult) return
    if (lastResult.ok) {
      sfx.play('success')
      setTimeout(() => sfx.play('cheer'), 250)
    } else sfx.play('fail')
    setFx((f) => (lastResult.ok ? { ...f, win: f.win + 1 } : { ...f, fail: f.fail + 1 }))
  }, [lastResult, busy])
  return { ...fx, solved: !!lastResult?.ok }
}

/**
 * Text that is mirrored live into the shared activity state, so everybody sees each other type.
 * Local edits win for a short grace period so remote echoes don't fight the cursor.
 */
export function useSharedText(
  shared: Record<string, unknown>,
  patchShared: (p: Record<string, unknown>) => void,
  key: string,
  me: string,
) {
  const remote = typeof shared[key] === 'string' ? (shared[key] as string) : ''
  const remoteBy = typeof shared[`${key}By`] === 'string' ? (shared[`${key}By`] as string) : ''
  const [local, setLocal] = useState(remote)
  const lastEdit = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (Date.now() - lastEdit.current > 700 && remote !== local) setLocal(remote)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remote])

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])

  const set = useCallback(
    (v: string) => {
      lastEdit.current = Date.now()
      setLocal(v)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => patchShared({ [key]: v, [`${key}By`]: me }), 90)
    },
    [key, me, patchShared],
  )
  return { value: local, set, by: remoteBy && remoteBy !== me && remote ? remoteBy : '' }
}

/** Majority vote helper: returns the winning value (ties → `prefer` if tied, else lowest). */
export function majority(values: number[], prefer?: number): number | undefined {
  if (!values.length) return undefined
  const c = new Map<number, number>()
  values.forEach((v) => c.set(v, (c.get(v) ?? 0) + 1))
  const max = Math.max(...c.values())
  const top = [...c.entries()].filter(([, n]) => n === max).map(([v]) => v)
  if (prefer !== undefined && top.includes(prefer)) return prefer
  return Math.min(...top)
}

/**
 * Phones held sideways have ~390px of height and the on-screen keyboard eats the bottom half of it.
 * `useTypingDock()` tells a text-answer engine when to "dock" its answer panel at the TOP of the station
 * (above the keyboard) while the field is focused on a touch phone. Spread `bind` on the <input>.
 * It also keeps iOS from zooming (inputs must be ≥16px — the caller adds `text-base`) and, once the
 * keyboard has animated in, nudges the field into the visible part of the visual viewport.
 */
export function useTypingDock() {
  const [focused, setFocused] = useState(false)
  const [phone, setPhone] = useState(false)
  useEffect(() => {
    const m = window.matchMedia('(pointer: coarse)')
    const on = () => setPhone(m.matches)
    on()
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  const docked = phone && focused
  const bind = {
    onFocus: (e: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setFocused(true)
      const el = e.currentTarget
      if (!window.matchMedia('(pointer: coarse)').matches) return
      // after the keyboard slides in: make sure the field is inside the visual viewport
      window.setTimeout(() => {
        if (document.activeElement !== el) return
        const vv = window.visualViewport
        const r = el.getBoundingClientRect()
        if (vv && (r.bottom > vv.offsetTop + vv.height || r.top < vv.offsetTop)) el.scrollIntoView({ block: 'nearest', behavior: 'auto' })
      }, 320)
    },
    onBlur: () => setFocused(false),
  }
  return { docked, bind }
}

/**
 * How many px of `ref`'s box the on-screen keyboard currently covers (0 when none / not active).
 * Works off window.visualViewport, so it is right on iOS Safari and Chrome's default resizes-visual mode.
 */
export function useKeyboardOverlap(ref: { current: HTMLElement | null }, active: boolean) {
  const [px, setPx] = useState(0)
  useEffect(() => {
    const vv = window.visualViewport
    if (!active || !vv) { setPx(0); return }
    const measure = () => {
      const el = ref.current
      if (!el) return
      const r = el.getBoundingClientRect()
      setPx(Math.max(0, Math.round(r.bottom - (vv.offsetTop + vv.height))))
    }
    measure()
    vv.addEventListener('resize', measure)
    vv.addEventListener('scroll', measure)
    return () => { vv.removeEventListener('resize', measure); vv.removeEventListener('scroll', measure) }
  }, [ref, active])
  return px
}
