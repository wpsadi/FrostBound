'use client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

type Rec = Record<string, unknown>
type Setter = (next: Rec | ((prev: Rec) => Rec)) => void

const TTL = 1500

function same(a: unknown, b: unknown) {
  if (a == null && b == null) return true
  if (a === b) return true
  try { return JSON.stringify(a) === JSON.stringify(b) } catch { return false }
}

/**
 * Optimistic overlay on top of server-owned shared state.
 * Local edits show instantly, but each key is dropped as soon as the server
 * echoes the same value, or after TTL ms — so a teammate's later change (or a
 * patch the server rejected) can never stay hidden behind a stale local copy.
 */
export function useOptimisticShared(shared: Rec): [Rec, Setter] {
  const pending = useRef(new Map<string, { v: unknown; t: number }>())
  const [ver, setVer] = useState(0)
  const timer = useRef<number | undefined>(undefined)

  const schedule = useCallback(() => {
    if (timer.current) window.clearTimeout(timer.current)
    if (!pending.current.size) return
    timer.current = window.setTimeout(() => {
      const now = Date.now()
      for (const [k, e] of pending.current) if (now - e.t >= TTL) pending.current.delete(k)
      setVer((x) => x + 1)
      schedule()
    }, TTL + 20)
  }, [])

  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current) }, [])

  // server echo reached us → those keys are no longer "pending"
  useEffect(() => {
    let changed = false
    for (const [k, e] of pending.current) if (same(shared[k], e.v)) { pending.current.delete(k); changed = true }
    if (changed) setVer((x) => x + 1)
  }, [shared])

  const set: Setter = useCallback((next) => {
    const prev: Rec = {}
    for (const [k, e] of pending.current) prev[k] = e.v
    const val = typeof next === 'function' ? next(prev) : next
    const now = Date.now()
    pending.current.clear()
    for (const [k, v] of Object.entries(val)) pending.current.set(k, { v, t: now })
    setVer((x) => x + 1)
    schedule()
  }, [schedule])

  const state = useMemo(() => {
    const out: Rec = { ...shared }
    const now = Date.now()
    for (const [k, e] of pending.current) if (now - e.t < TTL) out[k] = e.v
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared, ver])

  return [state, set]
}
