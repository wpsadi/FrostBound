/**
 * Graphics preference for the 2D village (Pixi-free, tiny, SSR-safe).
 *   sharp     native device resolution (up to 2x) always; only effects degrade on a slow device (default on desktop)
 *   balanced  up to 1.5x; effects degrade first, then resolution may step down to 1x on a struggling device
 *   battery   1x, no fog / aurora / god-rays, fewer particles
 * Stored in localStorage `fb.gfx` (always behind try/catch: private windows throw).
 */
import { useCallback, useSyncExternalStore } from 'react'

export type GfxMode = 'sharp' | 'balanced' | 'battery'
export const GFX_MODES: readonly GfxMode[] = ['sharp', 'balanced', 'battery']
export const GFX_LABEL: Record<GfxMode, { name: string; hint: string }> = {
  sharp: { name: 'Sharp', hint: 'Full resolution, crisp pixels and text' },
  balanced: { name: 'Balanced', hint: 'Slightly lower resolution if the game struggles' },
  battery: { name: 'Battery', hint: 'Lowest resolution and fewer effects, cool and quiet' },
}
const KEY = 'fb.gfx'
const EVENT = 'fb:gfx'

const isMode = (v: unknown): v is GfxMode => v === 'sharp' || v === 'balanced' || v === 'battery'

/** phones / tablets default to balanced, everything else to sharp */
function defaultMode(): GfxMode {
  try { if (window.matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820) return 'balanced' } catch { /* ignore */ }
  return 'sharp'
}
export function getGfxMode(): GfxMode {
  if (typeof window === 'undefined') return 'sharp'
  try {
    const v = new URLSearchParams(window.location.search).get('gfx') ?? window.localStorage.getItem(KEY)
    if (isMode(v)) return v
  } catch { /* storage blocked */ }
  return defaultMode()
}
export function setGfxMode(m: GfxMode) {
  try { window.localStorage.setItem(KEY, m) } catch { /* storage blocked: still applies for this session */ }
  cached = m
  window.dispatchEvent(new CustomEvent(EVENT, { detail: m }))
}
let cached: GfxMode | null = null
const snap = (): GfxMode => (cached ??= getGfxMode())
function subscribe(cb: () => void) {
  const on = () => { cached = getGfxMode(); cb() }
  window.addEventListener(EVENT, on)
  window.addEventListener('storage', on)
  return () => { window.removeEventListener(EVENT, on); window.removeEventListener('storage', on) }
}
/** [mode, setMode] — re-renders on change, also from another tab */
export function useGfxMode(): [GfxMode, (m: GfxMode) => void] {
  const mode = useSyncExternalStore(subscribe, snap, () => 'sharp' as GfxMode)
  return [mode, useCallback((m: GfxMode) => setGfxMode(m), [])]
}
/** engine: listen for changes (returns an unsubscribe) */
export function onGfxMode(cb: (m: GfxMode) => void): () => void {
  const on = (e: Event) => cb((e as CustomEvent<GfxMode>).detail ?? getGfxMode())
  window.addEventListener(EVENT, on)
  return () => window.removeEventListener(EVENT, on)
}

/** renderer resolution for a mode on a screen with this devicePixelRatio (never above 2, never below 1 unless `floor` says so) */
export function resolutionFor(mode: GfxMode, dpr: number, step = 0): number {
  const d = Math.max(1, dpr || 1)
  const cap = mode === 'sharp' ? Math.min(d, 2) : mode === 'balanced' ? Math.min(d, 1.5) : 1
  // `step` = how many resolution steps the adaptive governor has taken (never in sharp mode, which only drops effects)
  return Math.max(mode === 'balanced' ? 1 : 0.75, cap - step * 0.5)
}
/** first effect level for a mode (0 full, 1 = lighter, 2 = fog / aurora / god-rays off) */
export const startEffectLevel = (m: GfxMode): number => (m === 'battery' ? 2 : 0)

/**
 * QA baseline only: `?w2dLegacy=1` renders the village the way it did before the sharpness pass
 * (antialiased / smoothed, Pixi text, free-float zoom) so before / after can be measured on one build.
 */
export function isLegacyGfx(): boolean {
  try { return new URLSearchParams(window.location.search).has('w2dLegacy') } catch { return false } // crisp is the default again (haze root cause fixed: no additive glow in L.actors); ?w2dLegacy=1 is the QA baseline
}
