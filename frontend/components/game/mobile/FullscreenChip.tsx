'use client'
import { useEffect, useState } from 'react'
import { sfx } from '@/lib/audio/sfx'
import { enterLandscape, fullscreenSupported, isFullscreen, onFsChange } from './fullscreen'
import { useT } from '@/lib/i18n/client'

/** Tiny "full screen" chip for the phone HUD — only where the browser can do it and we're not already. */
export function FullscreenChip({ className = '' }: { className?: string }) {
  const tr = useT()
  const [state, setState] = useState<'na' | 'on' | 'off'>('na')
  useEffect(() => {
    const sync = () => setState(!fullscreenSupported() ? 'na' : isFullscreen() ? 'on' : 'off')
    sync()
    return onFsChange(sync)
  }, [])
  if (state !== 'off') return null
  return (
    <button
      type="button"
      onClick={() => { sfx.play('whoosh', { volume: 0.4 }); enterLandscape() }}
      aria-label={tr('a11y.fullscreen')}
      className={`chip pointer-events-auto flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold ${className}`}
    >
      <svg aria-hidden width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <path d="M1 4V1h3M8 1h3v3M11 8v3H8M4 11H1V8" />
      </svg>
      full screen
    </button>
  )
}
