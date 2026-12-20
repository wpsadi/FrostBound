'use client'
/**
 * Tiny shared UI state for the in-game HUD zones (see the "hud zones" block in app/globals.css):
 *  - which drawer is open (chat / menu), which tab the Today panel shows (stations / map);
 *  - the Actions zone's slot element, so contextual extras (the evening chip, the decoration box, the
 *    bonfire bell …) render *inside* the bottom-centre bar instead of floating on their own.
 *
 *   <ActionSlot>{myButton}</ActionSlot>   → portals into the Actions bar (renders nothing until it exists)
 */
import { createPortal } from 'react-dom'
import { create } from 'zustand'

type HudUi = {
  chatOpen: boolean
  menuOpen: boolean
  todayTab: 'stations' | 'map'
  slot: HTMLElement | null
  /** chat length when the chat was last open (unread badge) */
  chatSeen: number
  setChat: (v: boolean) => void
  setMenu: (v: boolean) => void
  setTodayTab: (t: 'stations' | 'map') => void
}

export const useHudUi = create<HudUi>((set) => ({
  chatOpen: false,
  menuOpen: false,
  todayTab: 'stations',
  slot: null,
  chatSeen: 0,
  setChat: (v) => set(v ? { chatOpen: true, menuOpen: false } : { chatOpen: false }),
  setMenu: (v) => set(v ? { menuOpen: true, chatOpen: false } : { menuOpen: false }),
  setTodayTab: (t) => set({ todayTab: t }),
}))

/** The bar registers its slot element with this ref callback. */
export const registerActionSlot = (el: HTMLElement | null) => { if (useHudUi.getState().slot !== el) useHudUi.setState({ slot: el }) }

/** Render contextual extra actions inside the bottom-centre Actions bar. */
export function ActionSlot({ children }: { children: React.ReactNode }) {
  const slot = useHudUi((s) => s.slot)
  return slot ? createPortal(children, slot) : null
}

/** Ask PhotoMode to open (it listens for this; the P key still works on its own). */
export const openPhotoMode = () => window.dispatchEvent(new CustomEvent('fb:photo-mode', { detail: { on: true } }))
/** Ask GameClient to restart Wick's tour from the first lesson. */
export const replayGuide = () => window.dispatchEvent(new CustomEvent('fb:guide-replay'))
