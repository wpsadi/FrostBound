'use client'
import { useEffect, useRef } from 'react'
import { TOUCH_ONLY } from './media'

/**
 * Fullscreen + landscape lock for phones. Everything is best-effort: iPhone Safari has no element
 * fullscreen and no orientation lock, so every failure is swallowed (the portrait RotateGate covers that case).
 * requestFullscreen must run synchronously inside a user gesture; screen.orientation.lock needs fullscreen.
 */
type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitFullscreenEnabled?: boolean }
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void }
type Orient = { lock?: (o: string) => Promise<void>; unlock?: () => void }

export const fullscreenSupported = () =>
  typeof document !== 'undefined' && !!(document.fullscreenEnabled || (document as FsDoc).webkitFullscreenEnabled)
export const isFullscreen = () =>
  typeof document !== 'undefined' && !!(document.fullscreenElement || (document as FsDoc).webkitFullscreenElement)

export function requestFullscreen(): Promise<void> {
  try {
    if (isFullscreen() || !fullscreenSupported()) return Promise.resolve()
    const el = document.documentElement as FsEl
    const r = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen?.()
    return Promise.resolve(r).catch(() => {})
  } catch {
    return Promise.resolve()
  }
}

export function lockLandscape(): Promise<boolean> {
  try {
    const o = (typeof screen !== 'undefined' ? screen.orientation : undefined) as unknown as Orient | undefined
    if (!o?.lock) return Promise.resolve(false)
    return o.lock('landscape').then(() => true, () => false)
  } catch {
    return Promise.resolve(false)
  }
}

export function unlockOrientation() {
  try { ((screen.orientation as unknown) as Orient | undefined)?.unlock?.() } catch { /* not supported */ }
}

/** Call from inside a tap/click handler: fullscreen, then turn sideways. */
export function enterLandscape() {
  void requestFullscreen().then(() => lockLandscape())
}

const onFsChange = (fn: () => void) => {
  document.addEventListener('fullscreenchange', fn)
  document.addEventListener('webkitfullscreenchange', fn)
  return () => { document.removeEventListener('fullscreenchange', fn); document.removeEventListener('webkitfullscreenchange', fn) }
}
export { onFsChange }

/**
 * Mounted by GameClient for the whole room route (touch-only devices):
 * - entering the room (the click that navigated here is still an active user gesture) → try fullscreen;
 * - tapping "Begin…" in the room lobby, or the first tap once the tale is playing → fullscreen + landscape lock;
 * - when the tale starts while already fullscreen → lock landscape without waiting for a tap.
 * If the player leaves fullscreen on purpose we stop asking (the HUD keeps a small "full screen" chip).
 */
export function useLandscapeMode(status: string | undefined) {
  const statusRef = useRef(status)
  useEffect(() => { statusRef.current = status }, [status])
  const playing = status === 'playing' || status === 'finished'

  useEffect(() => {
    if (!window.matchMedia(TOUCH_ONLY).matches) return
    let userLeft = false
    let locked = false
    const nav = navigator as Navigator & { userActivation?: { isActive: boolean } }
    if (nav.userActivation?.isActive) void requestFullscreen()
    const offFs = onFsChange(() => { if (!isFullscreen()) { userLeft = true; locked = false } })
    const onTap = (e: Event) => {
      const st = statusRef.current
      const btn = (e.target as Element | null)?.closest?.('button')
      const begin = !!btn && /\bbegin\b/i.test(btn.textContent ?? '')
      if (!(begin || st === 'playing' || st === 'finished')) return
      if (!isFullscreen()) {
        if (userLeft && !begin) return
        void requestFullscreen().then(() => lockLandscape().then((ok) => { locked = ok }))
      } else if (!locked) {
        void lockLandscape().then((ok) => { locked = ok })
      }
    }
    document.addEventListener('click', onTap, true)
    return () => { offFs(); document.removeEventListener('click', onTap, true); unlockOrientation() }
  }, [])

  useEffect(() => {
    if (playing && isFullscreen()) void lockLandscape()
  }, [playing])
}
