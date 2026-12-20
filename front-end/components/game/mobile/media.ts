'use client'
import { useSyncExternalStore } from 'react'

/**
 * Phone media queries for the game route. PHONE_LANDSCAPE must stay identical to the `phone-l:` Tailwind
 * variant declared in the "mobile landscape" section at the end of app/globals.css.
 */
export const PHONE_LANDSCAPE = '(pointer: coarse) and (orientation: landscape) and (max-height: 500px)'
export const PHONE_PORTRAIT = '(pointer: coarse) and (hover: none) and (orientation: portrait) and (max-width: 640px)'
export const TOUCH = '(pointer: coarse)'
export const TOUCH_ONLY = '(pointer: coarse) and (hover: none)'

const subscribers = new Map<string, (cb: () => void) => () => void>()
function subscribe(q: string) {
  let fn = subscribers.get(q)
  if (!fn) {
    fn = (cb) => {
      const m = window.matchMedia(q)
      m.addEventListener('change', cb)
      // rotation also fires resize first on some Androids; re-check then too so the gate lifts instantly
      window.addEventListener('orientationchange', cb)
      return () => { m.removeEventListener('change', cb); window.removeEventListener('orientationchange', cb) }
    }
    subscribers.set(q, fn)
  }
  return fn
}

export function useMedia(q: string): boolean {
  return useSyncExternalStore(subscribe(q), () => window.matchMedia(q).matches, () => false)
}

/** touch phone held sideways (≤500px tall) — the compact game HUD */
export const usePhoneLandscape = () => useMedia(PHONE_LANDSCAPE)
/** touch phone held upright — the game hides behind the "turn your phone" snow globe */
export const usePhonePortrait = () => useMedia(PHONE_PORTRAIT)
export const useTouch = () => useMedia(TOUCH)
