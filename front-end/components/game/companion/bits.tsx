'use client'
import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { sfx } from '@/lib/audio/sfx'
import { burst } from '@/components/ui/burst'
import { useT } from '@/lib/i18n/client'

/** satin-ribbon switch with a bauble knob (same look as the music box's comfort switches) */
export function Switch({ label, glyph, on, onFlip, disabled, hint }: { label: string; glyph?: string; on: boolean; onFlip: () => void; disabled?: boolean; hint?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={onFlip} disabled={disabled} title={hint}
      className="flex w-full items-center justify-between gap-2 rounded-lg py-1 text-left text-xs font-bold disabled:opacity-50">
      <span>{glyph && <span aria-hidden className="mr-1">{glyph}</span>}{label}</span>
      <span aria-hidden className="relative inline-block h-4 w-8 shrink-0 rounded-full shadow-[inset_0_1px_2px_rgba(0,0,0,.35)]"
        style={{ background: on ? 'var(--ribbon)' : 'color-mix(in srgb, var(--paper-edge) 45%, transparent)' }}>
        <span className="absolute top-1/2 size-3.5 -translate-y-1/2 rounded-full shadow-[0_0_0_1.5px_var(--rim),0_1px_2px_rgba(0,0,0,.45)] transition-[left] duration-200"
          style={{ left: on ? 'calc(100% - 15px)' : '1px', background: 'radial-gradient(circle at 35% 30%, #fff 0 14%, var(--berry) 45%, color-mix(in srgb, var(--berry) 50%, black))' }} />
      </span>
    </button>
  )
}

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true } catch { /* insecure origin / denied → fallback */ }
  try {
    const ta = document.createElement('textarea')
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0'
    document.body.appendChild(ta); ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch { return false }
}

/** a copy button that turns into "Copied ✓" for a moment (sound + sparkle) */
export function CopyButton({ text, label, className = '', big }: { text: string; label?: string; className?: string; big?: boolean }) {
  const tr = useT()
  const [done, setDone] = useState<null | 'ok' | 'fail'>(null)
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(null), 1800); return () => clearTimeout(t) }, [done])
  return (
    <button type="button" aria-live="polite"
      onClick={async (e) => {
        const el = e.currentTarget
        const ok = await copyText(text)
        setDone(ok ? 'ok' : 'fail')
        if (ok) { sfx.play('chime', { volume: 0.6 }); burst(el, { glyphs: ['✦', '🐾', '❄'], count: 7, spread: 30, size: 13 }) }
      }}
      className={`${big ? 'btn-primary px-4 py-2 text-sm' : 'chip px-2.5 py-1 text-xs'} inline-flex shrink-0 items-center justify-center gap-1.5 font-bold ${className}`}>
      <span aria-hidden>{done === 'ok' ? '✓' : done === 'fail' ? '✕' : '⧉'}</span>
      {done === 'ok' ? tr('companion.copied') : done === 'fail' ? tr('companion.copyFail') : label ?? tr('companion.copy')}
    </button>
  )
}

/** mm:ss countdown to an epoch-ms deadline (re-renders once a second) */
export function useCountdown(until: number | undefined) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!until) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [until])
  if (!until) return { left: 0, text: '', expired: false }
  const left = Math.max(0, until - now)
  const s = Math.ceil(left / 1000)
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60
  const text = h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}:${String(sec).padStart(2, '0')}`
  return { left, text, expired: left <= 0 }
}

/** portal + fixed layer so the crafted (absolutely positioned) Modal works from anywhere — lobby, HUD, page */
export function Layer({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  if (!ready) return null
  return createPortal(<div className="fixed inset-0 z-[70]">{children}</div>, document.body)
}
