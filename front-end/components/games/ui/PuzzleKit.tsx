'use client'
/**
 * Hand-made DOM chrome shared by the puzzle engines: snow-capped walnut / misted-iron frames,
 * parchment tags for instructions, glossy ornament buttons, bauble avatars, and a verdict banner
 * that stamps a wax seal on success and gently shakes (with encouragement) on a miss.
 */
import { useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react'
import type { EngineResult } from '@/components/games/types'
import { sfx } from '@/lib/audio/sfx'
import { initials, playerColor } from './puzzleUtils'
import { cssVars, encouragement, KitStyles, SnowBurst, WaxSeal, WindowPane } from './Materials'
import { Loader } from '@/components/ui/Loader'
import { useT } from '@/lib/i18n/client'
import { BusyFace } from '@/components/ui/BusyButton'

type Theme = 'light' | 'dark'

export function PuzzleShell({ theme, children, className = '' }: { theme: Theme; children: ReactNode; className?: string }) {
  return (
    <div
      className={`relative h-full min-h-[480px] w-full overflow-hidden rounded-[22px_26px_21px_25px] font-sans select-none [@media(orientation:landscape)_and_(max-height:500px)]:min-h-0 ${
        theme === 'light' ? 'bg-[#f4e4c9] text-amber-950' : 'bg-[#0b0f24] text-indigo-50'
      } ${className}`}
    >
      <KitStyles />
      {children}
      <WindowPane />
    </div>
  )
}

/**
 * The panel material. `frame` (default) = snow-capped walnut / misted iron for controls;
 * `tag` = pinned parchment for prompts & instructions; `paper` = plain parchment.
 */
export function GlassPanel({
  children,
  className = '',
  style,
  material = 'frame',
}: {
  theme: Theme
  children: ReactNode
  className?: string
  style?: CSSProperties
  material?: 'frame' | 'tag' | 'paper'
}) {
  const cls = material === 'frame' ? 'frame' : material === 'tag' ? 'paper fb-tag' : 'paper'
  return (
    <div style={style} className={`${cls} ${className}`}>
      {children}
    </div>
  )
}

export function BigButton({
  accent,
  busy,
  children,
  variant = 'solid',
  className = '',
  onClick,
  onPointerDown,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { accent: string; busy?: boolean; variant?: 'solid' | 'ghost' }) {
  const t = useT()
  const solid = variant === 'solid'
  const [ring, setRing] = useState(0)
  const disabled = rest.disabled || busy
  return (
    <button
      {...rest}
      disabled={disabled}
      aria-busy={busy || undefined}
      data-busy={busy || undefined}
      onPointerDown={(e) => {
        if (!disabled) sfx.play('click', { volume: 0.7 })
        onPointerDown?.(e)
      }}
      onClick={(e) => {
        setRing((r) => r + 1)
        onClick?.(e)
      }}
      style={cssVars({ '--glow': accent, '--ring': accent }, rest.style)}
      className={`relative inline-flex min-h-11 min-w-11 touch-manipulation items-center justify-center gap-2 px-5 py-2.5 text-base tracking-wide focus-visible:outline-none [@media(orientation:landscape)_and_(max-height:500px)]:px-3.5 [@media(orientation:landscape)_and_(max-height:500px)]:py-1.5 [@media(orientation:landscape)_and_(max-height:500px)]:text-sm hover:-translate-y-0.5 disabled:hover:translate-y-0 data-busy:translate-y-px data-busy:scale-[.985] data-busy:cursor-progress ${
        solid ? 'btn-primary' : 'chip font-extrabold disabled:cursor-not-allowed disabled:opacity-55'
      } ${className}`}
    >
      {ring > 0 && <span key={ring} aria-hidden className="fb-ring" />}
      {/* same-size swap: the label stays in the grid cell (hidden) under the little snow globe */}
      <BusyFace busy={!!busy} busyLabel={t('game.checking')}>{children}</BusyFace>
    </button>
  )
}

/** "Checking…" with a tiny snow globe (kept under its old name for the engines that import it). */
export function BusyDots({ label }: { label?: string }) {
  const t = useT()
  return <Loader size="button" label={label ? `${label}…` : t('game.checking')} />
}

/** A friend as a little glass bauble (with a gold cap); your own gets a gilded ring. */
export function PlayerDot({ name, me, size = 'md' }: { name: string; me?: string; size?: 'sm' | 'md' }) {
  return (
    <span
      title={name}
      data-me={name === me ? 'true' : 'false'}
      className={`fb-bauble inline-flex shrink-0 items-center justify-center rounded-full font-black text-black/75 [text-shadow:0_1px_0_rgb(255_255_255/0.45)] ${
        size === 'sm' ? 'size-5 text-[9px]' : 'size-7 text-[11px]'
      }`}
      style={cssVars({ '--c': playerColor(name) })}
    >
      {initials(name)}
    </span>
  )
}

export function PresenceRow({ present, me, label }: { present: string[]; me: string; label?: string }) {
  return (
    <div className="flex items-center gap-2">
      {label && <span className="font-display text-[15px] leading-none opacity-85">{label}</span>}
      <div className="flex items-center gap-1.5 pt-0.5">
        {present.map((p, i) => (
          <span key={p} className="inline-flex animate-pop" style={{ animationDelay: `${i * 60}ms` }}>
            <PlayerDot name={p} me={me} />
          </span>
        ))}
      </div>
    </div>
  )
}

/**
 * Verdict banner — server message + judge/oracle feedback.
 * Success: wax-seal stamp + snow burst. Miss: gentle shake on parchment + encouraging copy.
 */
export function ResultBanner({
  result,
  theme,
  accent,
  busy,
  className = '',
}: {
  result: EngineResult
  theme: Theme
  accent: string
  busy?: boolean
  className?: string
}) {
  const t = useT()
  if (busy)
    return (
      <div className={`paper fb-tag flex items-center gap-3 px-4 py-2.5 text-sm font-bold [@media(orientation:landscape)_and_(max-height:500px)]:px-3 [@media(orientation:landscape)_and_(max-height:500px)]:py-1.5 [@media(orientation:landscape)_and_(max-height:500px)]:text-xs ${className}`}>
        <Loader
          srLabel={t('game.checkingAnswer')}
          lines={theme === 'dark'
            ? [t('game.wait.dark1'), t('game.wait.dark2'), t('game.wait.dark3')]
            : [t('game.wait.light1'), t('game.wait.light2'), t('game.wait.light3')]}
        />
      </div>
    )
  if (!result) return null
  const key = `${result.ok}|${result.message}|${result.feedback ?? ''}`
  if (result.ok)
    return (
      <div key={key} role="status" className={`frame relative flex animate-pop items-center gap-3 py-2.5 pr-4 pl-2 [@media(orientation:landscape)_and_(max-height:500px)]:py-1 ${className}`} style={{ boxShadow: `0 0 44px -6px ${accent}` }}>
        <SnowBurst colors={[accent, '#e5b454', '#ffffff', '#d7263d', '#7fd3ff']} />
        <WaxSeal size={68} className="-my-4 -ml-1 [@media(orientation:landscape)_and_(max-height:500px)]:size-12 [@media(orientation:landscape)_and_(max-height:500px)]:-my-2" />
        <div className="min-w-0">
          <p className="gilded font-display text-xl leading-tight sm:text-2xl [@media(orientation:landscape)_and_(max-height:500px)]:text-lg">{result.message || 'Solved!'}</p>
          {result.feedback && <p className="mt-1 text-sm leading-snug italic opacity-90 [@media(orientation:landscape)_and_(max-height:500px)]:line-clamp-2 [@media(orientation:landscape)_and_(max-height:500px)]:text-xs">“{result.feedback}”</p>}
        </div>
      </div>
    )
  return (
    <div key={key} role="status" className={`paper fb-shake px-4 py-3 [@media(orientation:landscape)_and_(max-height:500px)]:px-3 [@media(orientation:landscape)_and_(max-height:500px)]:py-1.5 ${className}`}>
      <div className="flex items-start gap-3">
        <span aria-hidden className="mt-0.5 text-2xl leading-none">
          {theme === 'dark' ? '🕯️' : '❄️'}
        </span>
        <div className="min-w-0">
          <p className="font-display text-lg leading-tight [@media(orientation:landscape)_and_(max-height:500px)]:text-base">{result.message || 'Not quite — try again!'}</p>
          {result.feedback && <p className="fb-ink mt-1.5 px-2.5 py-1.5 text-sm leading-snug italic [@media(orientation:landscape)_and_(max-height:500px)]:mt-1 [@media(orientation:landscape)_and_(max-height:500px)]:line-clamp-2 [@media(orientation:landscape)_and_(max-height:500px)]:py-1 [@media(orientation:landscape)_and_(max-height:500px)]:text-xs">{result.feedback}</p>}
          <p className="mt-1.5 text-xs font-bold opacity-70 [@media(orientation:landscape)_and_(max-height:500px)]:hidden">{encouragement(key, theme)}</p>
        </div>
      </div>
    </div>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="fb-key">{children}</kbd>
}
