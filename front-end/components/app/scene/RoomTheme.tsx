'use client'
import { useLayoutEffect } from 'react'

/**
 * Applies a room's tale mood (from the server's invite fetch) before the browser paints the room, on
 * client-side navigations too (the root layout's server-set data-theme only covers full page loads).
 * GameClient keeps it in sync once the live room arrives and resets to cosy when you leave.
 */
export function RoomTheme({ theme }: { theme: 'cosy' | 'spooky' | null }) {
  useLayoutEffect(() => {
    if (theme) document.documentElement.dataset.theme = theme
  }, [theme])
  return null
}
