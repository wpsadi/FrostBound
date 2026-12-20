'use client'
import dynamic from 'next/dynamic'
import { useEffect, useState } from 'react'

/**
 * The music-box bell, kept out of every route's first-load JS: it (and the audio engine it drives)
 * is fetched once the first screen has painted. Comfort prefs (reduce motion / larger text) are
 * applied before paint by the inline script in app/layout.tsx, so nothing jumps when it arrives.
 */
const AudioToggle = dynamic(() => import('@/components/audio/AudioToggle').then((m) => m.AudioToggle), { ssr: false })

type IdleWin = Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void }

export function LazyAudioToggle() {
  const [show, setShow] = useState(false)
  useEffect(() => {
    const w = window as IdleWin
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(() => setShow(true), { timeout: 2000 })
      return () => w.cancelIdleCallback?.(id)
    }
    const t = window.setTimeout(() => setShow(true), 900)
    return () => window.clearTimeout(t)
  }, [])
  return show ? <AudioToggle /> : null
}
