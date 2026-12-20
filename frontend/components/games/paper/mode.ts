'use client'
import { useSyncExternalStore } from 'react'
import { hasWebGL } from '@/components/three/WebGLGuard'
import { getWorldQuality } from '@/components/world2d/quality'

/**
 * "Paper mode": the 2D parchment versions of the station puzzles.
 *  - auto: paper when WebGL is missing, the device has ≤ 2 cores, or the village renderer had to drop to quality level 2
 *  - paper / 3d: the player's own choice (stored per device; 3D is never honoured without WebGL)
 */
export type PaperPref = 'auto' | 'paper' | '3d'
export type PaperReason = 'webgl' | 'cores' | 'quality' | null

const KEY = 'fb:paper-mode'
let pref: PaperPref | null = null
const subs = new Set<() => void>()

function readPref(): PaperPref {
  if (pref) return pref
  let v: string | null = null
  try { v = localStorage.getItem(KEY) } catch { /* private window */ }
  pref = v === 'paper' || v === '3d' ? v : 'auto'
  return pref
}
export function setPaperPref(p: PaperPref) {
  pref = p
  try { if (p === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, p) } catch { /* ignore */ }
  subs.forEach((f) => f())
}
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }

/** why this device should get paper stations by default (null = it can take the 3D ones) */
export function autoPaperReason(): PaperReason {
  if (typeof window === 'undefined') return null
  if (!hasWebGL()) return 'webgl'
  const cores = navigator.hardwareConcurrency
  if (typeof cores === 'number' && cores > 0 && cores <= 2) return 'cores'
  if (getWorldQuality() >= 2) return 'quality'
  return null
}

/** the stored preference, live across every open station */
export function usePaperPref(): PaperPref {
  return useSyncExternalStore(subscribe, readPref, () => 'auto')
}

/** should a station with a paper version show it? */
export function wantsPaper(p: PaperPref, reason: PaperReason): boolean {
  if (reason === 'webgl') return true
  if (p === 'auto') return reason !== null
  return p === 'paper'
}
