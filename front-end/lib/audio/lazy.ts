'use client'
import { useEffect } from 'react'
import type { AmbientKind, MusicTrack } from './music'

/**
 * Lazy front door to the audio engine for the first screens (login, lobby).
 *
 * The engine (sfx + music + ambient + DSP + synth, ~60 KB of JS) is useless before the first
 * user gesture (browsers keep the AudioContext suspended until then), so these screens don't ship
 * it in their first-load JS. It is fetched in idle time right after the page settles, or at the
 * latest on the first pointer/key press. Calls made before it arrives are replayed once it loads.
 * The room (GameClient + HUD) imports `./sfx` directly; that's the same module instance.
 */
type Sfx = (typeof import('./sfx'))['sfx']
type Music = (typeof import('./music'))['music']
type Engine = { sfx: Sfx; music: Music }

let engine: Engine | null = null
let loading: Promise<Engine> | null = null

/** Fetch + evaluate the audio engine (once). */
export function loadAudio(): Promise<Engine> {
  loading ??= Promise.all([import('./sfx'), import('./music')])
    .then(([s, m]) => (engine = { sfx: s.sfx, music: m.music }))
    .catch((e) => {
      loading = null
      throw e
    })
  return loading
}

/** Run now if the engine is here, otherwise as soon as it is. */
function withEngine(fn: (e: Engine) => void) {
  if (engine) fn(engine)
  else loadAudio().then(fn, () => {})
}

export const sfx = {
  play: (...args: Parameters<Sfx['play']>) => withEngine((e) => e.sfx.play(...args)),
  /** cheap inside a gesture: resumes an existing context, or schedules its creation just after the tap paints */
  unlock: () => withEngine((e) => e.sfx.unlock()),
}

/**
 * Same contract as `useMusic` in ./useMusic, but never pulls the engine into the caller's chunk.
 * A request still waiting for the engine is dropped if the screen unmounts first (so a slow load
 * on the lobby can't override the room's music); music already playing keeps playing.
 */
export function useMusic(track: MusicTrack | null, ambient?: AmbientKind | null) {
  useEffect(() => {
    if (!track) return
    let live = true
    withEngine((e) => { if (live) e.music.play(track) })
    return () => { live = false }
  }, [track])
  useEffect(() => {
    if (ambient === undefined) return
    let live = true
    withEngine((e) => { if (live) e.music.ambient(ambient) })
    return () => { live = false }
  }, [ambient])
}

// Boot: warm the engine once the first screen has painted; a gesture before that loads it at once
// and unlocks (Chrome/Firefox honour the gesture's sticky activation; Safari unlocks on the next tap
// through the engine's own gesture hooks).
if (typeof window !== 'undefined') {
  type IdleWin = Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }
  const w = window as IdleWin
  // load the engine, then (another idle slice) build the WebAudio graph if the page was already
  // activated (e.g. the login tap before a soft navigation), so no later tap pays for `new AudioContext()`
  const warm = () => {
    loadAudio()
      .then((e) => (w.requestIdleCallback ? w.requestIdleCallback(() => e.sfx.prepare(), { timeout: 4000 }) : setTimeout(() => e.sfx.prepare(), 1500)))
      .catch(() => {})
  }
  const onGesture = () => {
    window.removeEventListener('pointerdown', onGesture, true)
    window.removeEventListener('keydown', onGesture, true)
    if (engine) return // the engine's own listeners already handled this gesture
    withEngine((e) => { e.sfx.unlock(); e.music.resume() })
  }
  window.addEventListener('pointerdown', onGesture, true)
  window.addEventListener('keydown', onGesture, true)
  const idle = () => (w.requestIdleCallback ? w.requestIdleCallback(warm, { timeout: 2500 }) : setTimeout(warm, 1200))
  if (document.readyState === 'complete') idle()
  else window.addEventListener('load', idle, { once: true })
}
