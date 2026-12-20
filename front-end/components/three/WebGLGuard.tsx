'use client'
import { Component, useSyncExternalStore, type ReactNode } from 'react'

let cached: boolean | null = null
export function hasWebGL(): boolean {
  if (cached !== null) return cached
  try {
    const c = document.createElement('canvas')
    cached = !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch { cached = false }
  return cached
}

class Boundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(e: unknown) { console.warn('[3D] render failed, showing fallback', e) }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}

const noop = () => () => {}
/** Renders children only when WebGL is available; catches render/context errors and shows a frosty fallback. */
export function WebGLGuard({ children, fallback }: { children: ReactNode; fallback?: ReactNode }) {
  const ok = useSyncExternalStore(noop, hasWebGL, () => true)
  const fb = fallback ?? <FrostFallback />
  if (!ok) return <>{fb}</>
  return <Boundary fallback={fb}>{children}</Boundary>
}

export function FrostFallback({ message }: { message?: string }) {
  return (
    <div className="absolute inset-0 overflow-hidden bg-[radial-gradient(ellipse_at_top,#1d3b6e,#0b1530_55%,#070d1f)]">
      <div className="absolute inset-0 opacity-70 [background-image:radial-gradient(2px_2px_at_20%_30%,#fff,transparent),radial-gradient(1.5px_1.5px_at_70%_20%,#fff,transparent),radial-gradient(2px_2px_at_40%_70%,#fff,transparent),radial-gradient(1px_1px_at_85%_60%,#fff,transparent),radial-gradient(1.5px_1.5px_at_10%_85%,#fff,transparent)] [background-size:300px_300px] animate-[float_9s_ease-in-out_infinite]" />
      {message && (
        <div className="pointer-events-none absolute left-1/2 top-[38%] w-[min(440px,86%)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-white/15 bg-[#0b1530]/70 px-5 py-4 text-center shadow-2xl backdrop-blur-md">
          <div className="mb-1 font-display text-lg text-amber-100">The snow globe is resting</div>
          <p className="text-sm leading-relaxed text-white/80">{message}</p>
        </div>
      )}
    </div>
  )
}
