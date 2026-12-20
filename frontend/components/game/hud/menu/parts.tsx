'use client'
/** Small building blocks for the game menu: every row is icon + label on the left, the control on the right. */
import { useId, type ReactNode } from 'react'
import { sfx } from '@/lib/audio/sfx'

/** A labelled row (min 44px tall). `children` is the control; `hint` is one short line under the label. */
export function Row({ icon, label, hint, children, onClick, htmlFor }: { icon?: ReactNode; label: ReactNode; hint?: ReactNode; children?: ReactNode; onClick?: () => void; htmlFor?: string }) {
  const body = (
    <>
      {icon != null && <span aria-hidden className="grid w-7 shrink-0 place-items-center text-xl leading-none">{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] leading-tight font-bold">{label}</span>
        {hint && <span className="mt-0.5 block text-sm leading-snug opacity-80">{hint}</span>}
      </span>
      {children}
    </>
  )
  const cls = 'hud-menu-row flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left'
  if (onClick) return <button type="button" onClick={() => { sfx.play('tick', { volume: 0.4 }); onClick() }} className={`${cls} hud-menu-row-btn`}>{body}</button>
  if (htmlFor) return <label htmlFor={htmlFor} className={cls}>{body}</label>
  return <div className={cls}>{body}</div>
}

export function Group({ title, children }: { title?: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={title ? id : undefined} className="hud-menu-group">
      {title && <h3 id={id} className="mb-1 px-1 font-display text-lg leading-none text-candle">{title}</h3>}
      <div className="flex flex-col gap-1">{children}</div>
    </section>
  )
}

/** A real on/off switch: wide track, white knob, a visible ✓ / ○ so it never relies on colour alone. */
export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => { onChange(!on); sfx.play('tick', { volume: 0.6 }) }}
      className="hud-switch" data-on={on}>
      <span aria-hidden className="hud-switch-knob">{on ? '✓' : ''}</span>
    </button>
  )
}

/** Label + value above a full-width slider. */
export function Slider({ icon, label, value, onChange }: { icon: string; label: string; value: number; onChange: (pct: number) => void }) {
  const id = useId()
  return (
    <div className="hud-menu-row flex min-h-11 flex-col justify-center gap-0.5 rounded-xl px-3 py-1.5">
      <label htmlFor={id} className="flex items-center justify-between text-[15px] font-bold">
        <span><span aria-hidden className="mr-2">{icon}</span>{label}</span>
        <span className="tabular-nums opacity-85">{value}%</span>
      </label>
      <input id={id} type="range" min={0} max={100} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))}
        aria-valuetext={`${value}%`} className="range-ribbon" style={{ ['--pct' as string]: `${value}%` }} />
    </div>
  )
}

/** A segmented radio control; options wrap onto their own row, never scroll. */
export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { id: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="hud-seg">
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} data-on={value === o.id} onClick={() => { onChange(o.id); sfx.play('tick', { volume: 0.5 }) }}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
