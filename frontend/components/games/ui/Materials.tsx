'use client'
/**
 * Materials — the hand-made chrome shared by every mini-game (puzzles + action).
 * Builds on the app-wide material classes from globals.css (`.frame`, `.paper`, `.chip`,
 * `.btn-primary`, `.field`, `.gilded`) and adds the game-only bits: parchment tags, carved
 * wells, sugar pills, bauble avatars, wax seals, snow/confetti bursts, candle timers.
 *
 * Styles are injected once via React 19 hoisted <style href precedence> (deduped by href),
 * inside `@layer components` so Tailwind utilities still win.
 */
import { tNow } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'
import { useId, useMemo, type CSSProperties, type ReactNode } from 'react'

/** Typed helper for CSS custom properties in `style`. */
export function cssVars(vars: Record<string, string | number>, base?: CSSProperties): CSSProperties {
  return { ...(base ?? {}), ...(vars as unknown as CSSProperties) }
}

const KIT_CSS = `
@layer components {
  /* ── parchment instruction tag: brass pin + slow sway ───────────────────────── */
  .fb-tag { transform-origin: 22px 0; animation: fb-sway 7s ease-in-out infinite; }
  .fb-tag::before {
    content: ""; position: absolute; top: -6px; left: 16px; width: 12px; height: 12px; border-radius: 50%;
    background: radial-gradient(circle at 35% 30%, #fff6d8 0 18%, #e5b454 40%, #8a5b16 100%);
    box-shadow: 0 2px 2px rgba(40, 20, 5, 0.55), 0 0 0 1px rgba(60, 30, 5, 0.35);
    pointer-events: none;
  }
  :root[data-theme="spooky"] .fb-tag::before { background: radial-gradient(circle at 35% 30%, #ffffff 0 18%, #b9a7ff 45%, #3d3170 100%); }
  .fb-tag::after {
    content: ""; position: absolute; inset: 5px; pointer-events: none;
    border: 1px dashed color-mix(in srgb, var(--paper-edge) 55%, transparent);
    border-radius: 4px 7px 5px 8px / 7px 4px 8px 5px;
  }
  .fb-tag > * { position: relative; z-index: 1; }

  /* ── carved well inside a walnut / iron frame ─────────────────────────────── */
  .fb-well {
    background: rgba(0, 0, 0, 0.24);
    border-radius: 12px 14px 12px 15px / 14px 12px 15px 12px;
    box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.5), inset 0 -1px 0 rgba(255, 230, 190, 0.07), 0 1px 0 rgba(255, 230, 190, 0.13);
  }

  /* ── sugar pill: tokens / small toggles sitting on a frame ────────────────── */
  .fb-pill {
    background: linear-gradient(180deg, rgba(255, 244, 222, 0.22), rgba(255, 244, 222, 0.07));
    border: 1px solid rgba(255, 236, 205, 0.26);
    border-radius: 999px;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22), 0 2px 0 rgba(0, 0, 0, 0.28);
  }
  @media (hover: hover) { button.fb-pill:hover:not(:disabled) { filter: brightness(1.18); } }
  .fb-pill[data-on="true"] { background: linear-gradient(180deg, color-mix(in srgb, var(--glow) 55%, transparent), color-mix(in srgb, var(--glow) 22%, transparent)); border-color: var(--rim); }

  /* ── ivory letter tile (scrabble-ish) ─────────────────────────────────────── */
  .fb-tile {
    color: var(--paper-ink);
    background: var(--grain), linear-gradient(180deg, #fffaf0, #ecd9b3);
    border-radius: 8px 9px 8px 10px / 9px 8px 10px 8px;
    box-shadow: inset 0 1px 0 #fff, inset 0 -2px 0 rgba(120, 80, 30, 0.18), 0 2px 0 color-mix(in srgb, var(--paper-edge) 70%, black), 0 5px 9px -4px rgba(0, 0, 0, 0.55);
  }

  /* ── ink note on parchment ─────────────────────────────────────────────────── */
  .fb-ink {
    background: color-mix(in srgb, var(--paper-2) 70%, transparent);
    border: 1.5px dashed color-mix(in srgb, var(--paper-ink) 28%, transparent);
    border-radius: 8px 10px 9px 11px / 10px 8px 11px 9px;
  }

  /* ── keycap ───────────────────────────────────────────────────────────────── */
  .fb-key {
    display: inline-block; min-width: 1.6em; padding: 0.05em 0.4em; text-align: center;
    font: 800 11px/1.5 var(--font-sans); color: var(--paper-ink);
    background: linear-gradient(180deg, #fffaf0, #ead8b4);
    border-radius: 6px 7px 6px 7px; border: 1px solid color-mix(in srgb, var(--paper-edge) 80%, black);
    box-shadow: 0 2px 0 color-mix(in srgb, var(--paper-edge) 70%, black), inset 0 1px 0 #fff;
  }

  /* ── bauble avatar (player dot) ───────────────────────────────────────────── */
  .fb-bauble {
    position: relative;
    background:
      radial-gradient(circle at 34% 28%, rgba(255, 255, 255, 0.9) 0 8%, transparent 26%),
      radial-gradient(circle at 50% 55%, var(--c) 0 52%, color-mix(in oklab, var(--c) 52%, black) 100%);
    box-shadow: inset 0 -2px 3px rgba(0, 0, 0, 0.25), 0 2px 4px rgba(0, 0, 0, 0.4);
  }
  .fb-bauble::before {
    content: ""; position: absolute; top: -3px; left: 50%; width: 38%; height: 4px; translate: -50% 0;
    background: linear-gradient(180deg, #fbe3a2, #b8862f); border-radius: 2px 2px 1px 1px;
    box-shadow: 0 1px 0 rgba(0, 0, 0, 0.3);
  }
  .fb-bauble[data-me="true"] { outline: 2px solid var(--rim); outline-offset: 1.5px; }

  /* ── HUD chip on a frame: smaller snow cap ────────────────────────────────── */
  .fb-chip.frame::before { top: -5px; height: 10px; left: 7px; right: 9px; }
  .fb-throb { animation: fb-throb 1.1s ease-in-out infinite; }

  /* ── candy-stripe progress groove ─────────────────────────────────────────── */
  .fb-groove {
    background: rgba(0, 0, 0, 0.32); border-radius: 999px;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.55), 0 1px 0 rgba(255, 230, 190, 0.14);
  }
  .fb-fill {
    border-radius: 999px;
    background:
      linear-gradient(180deg, rgba(255, 255, 255, 0.45), transparent 60%),
      linear-gradient(-45deg, rgba(255, 255, 255, 0.32) 25%, transparent 25% 50%, rgba(255, 255, 255, 0.32) 50% 75%, transparent 75%),
      var(--fill);
    background-size: 100% 100%, 12px 12px, 100% 100%;
    box-shadow: 0 0 10px color-mix(in srgb, var(--fill) 70%, transparent);
    animation: fb-stripes 0.9s linear infinite;
  }

  /* ── wax seal ─────────────────────────────────────────────────────────────── */
  .fb-seal { --seal: #b0222f; --seal-hi: #ec5a67; --seal-lo: #560a13; --seal-ink: rgba(255, 228, 214, 0.88); filter: drop-shadow(0 4px 4px rgba(40, 5, 5, 0.45)); }
  :root[data-theme="spooky"] .fb-seal { --seal: #2a8a7c; --seal-hi: #78e8d3; --seal-lo: #0b3530; --seal-ink: rgba(225, 255, 248, 0.9); filter: drop-shadow(0 0 10px rgba(120, 240, 215, 0.35)) drop-shadow(0 4px 4px rgba(0, 0, 0, 0.5)); }
  .fb-stamp { animation: fb-stamp 0.62s cubic-bezier(0.2, 1.3, 0.35, 1) both; }

  /* ── one-shot effects ─────────────────────────────────────────────────────── */
  .fb-shake { animation: fb-shake 0.5s cubic-bezier(0.36, 0.07, 0.19, 0.97) both; }
  .fb-bit {
    position: absolute; left: 0; top: 0; width: 7px; height: 10px; border-radius: 2px;
    animation: fb-burst 1.25s cubic-bezier(0.15, 0.7, 0.3, 1) both;
  }
  .fb-bit[data-flake="true"] { width: auto; height: auto; background: none !important; color: #fff; font-size: 14px; line-height: 1; text-shadow: 0 0 6px rgba(255, 255, 255, 0.9); }
  .fb-ring { position: absolute; inset: -3px; border-radius: inherit; pointer-events: none; border: 2px solid var(--ring, #ffd68a); animation: fb-ring 0.5s ease-out both; }

  /* ── candle timer ─────────────────────────────────────────────────────────── */
  .fb-candle { display: inline-flex; flex-direction: column; align-items: center; justify-content: flex-end; width: 12px; height: 28px; }
  .fb-flame {
    width: 8px; height: 12px; margin-bottom: -1px;
    border-radius: 50% 50% 50% 50% / 62% 62% 38% 38%;
    background: radial-gradient(circle at 50% 72%, #fffbe6 0 22%, #ffd36b 45%, #ff8a2a 78%, transparent 80%);
    box-shadow: 0 0 10px 3px rgba(255, 190, 90, 0.55);
    transform-origin: 50% 100%; animation: fb-flame 0.9s ease-in-out infinite alternate;
  }
  :root[data-theme="spooky"] .fb-flame { background: radial-gradient(circle at 50% 72%, #f2fffb 0 22%, #9df5e2 45%, #2f9f8d 78%, transparent 80%); box-shadow: 0 0 10px 3px rgba(157, 245, 226, 0.5); }
  .fb-flame[data-low="true"] { animation-duration: 0.35s; }
  .fb-wax {
    width: 9px; border-radius: 2px 2px 3px 3px;
    background: linear-gradient(90deg, #f7ead0, #fffaf0 40%, #e4cfa6);
    box-shadow: inset 0 -2px 0 rgba(0, 0, 0, 0.15), 0 1px 0 rgba(0, 0, 0, 0.35);
    transition: height 0.6s ease;
  }
  .fb-sand { display: inline-block; animation: fb-sand 2.4s cubic-bezier(0.6, 0, 0.3, 1) infinite; }

  /* ── frosted window edge drawn over a mini-game ───────────────────────────── */
  .fb-pane {
    position: absolute; inset: 0; pointer-events: none; border-radius: inherit; z-index: 30;
    box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--frame-edge) 80%, transparent), inset 0 0 0 4px color-mix(in srgb, var(--rim) 25%, transparent), inset 0 0 24px rgba(0, 0, 0, 0.35);
  }
  .fb-pane::before, .fb-pane::after {
    content: ""; position: absolute; width: 90px; height: 90px; pointer-events: none; opacity: 0.55;
    background: radial-gradient(circle at 0 0, rgba(255, 255, 255, 0.85), rgba(225, 240, 255, 0.35) 30%, transparent 62%);
  }
  .fb-pane::before { left: 0; top: 0; border-top-left-radius: inherit; }
  .fb-pane::after { right: 0; bottom: 0; transform: rotate(180deg); }
  :root[data-theme="spooky"] .fb-pane::before, :root[data-theme="spooky"] .fb-pane::after { background: radial-gradient(circle at 0 0, rgba(200, 185, 255, 0.55), rgba(150, 140, 220, 0.2) 30%, transparent 62%); }

  .fb-scrim { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(ellipse at center, rgba(10, 6, 2, 0.15), rgba(10, 6, 2, 0.55)); backdrop-filter: blur(1.5px); animation: fb-fade 0.4s ease both; }
  :root[data-theme="spooky"] .fb-scrim { background: radial-gradient(ellipse at center, rgba(8, 6, 20, 0.2), rgba(8, 6, 20, 0.65)); }
}

@keyframes fb-sway { 0%, 100% { rotate: -0.35deg } 50% { rotate: 0.35deg } }
@keyframes fb-throb { 0%, 100% { scale: 1; filter: none } 50% { scale: 1.06; filter: brightness(1.15) drop-shadow(0 0 8px var(--glow)) } }
@keyframes fb-stripes { from { background-position: 0 0, 0 0, 0 0 } to { background-position: 0 0, 12px 0, 0 0 } }
@keyframes fb-stamp {
  0% { transform: scale(2.6) rotate(-32deg); opacity: 0 }
  55% { transform: scale(0.9) rotate(-8deg); opacity: 1 }
  72% { transform: scale(1.06) rotate(-11deg) }
  100% { transform: scale(1) rotate(-10deg); opacity: 1 }
}
@keyframes fb-shake {
  10%, 90% { transform: translateX(-1px) } 20%, 80% { transform: translateX(3px) }
  30%, 50%, 70% { transform: translateX(-6px) rotate(-0.4deg) } 40%, 60% { transform: translateX(6px) rotate(0.4deg) }
}
@keyframes fb-burst {
  0% { transform: translate(-50%, -50%) rotate(0) scale(0.4); opacity: 1 }
  70% { opacity: 1 }
  100% { transform: translate(calc(-50% + var(--dx)), calc(-50% + var(--dy))) rotate(var(--r)) scale(1); opacity: 0 }
}
@keyframes fb-ring { from { transform: scale(0.92); opacity: 0.9 } to { transform: scale(1.25); opacity: 0 } }
@keyframes fb-flame { 0% { transform: scale(1, 1) rotate(-3deg) } 50% { transform: scale(0.92, 1.12) rotate(2deg) } 100% { transform: scale(1.05, 0.94) rotate(-1deg) } }
@keyframes fb-sand { 0%, 70% { rotate: 0deg } 100% { rotate: 180deg } }
@keyframes fb-fade { from { opacity: 0 } to { opacity: 1 } }
`

/** Mount once anywhere in a mini-game; React dedupes by href. */
export function KitStyles() {
  return (
    <style href="frostbound-games-kit" precedence="medium">
      {KIT_CSS}
    </style>
  )
}

/** Frosted-window edge (inset frame + frost corners). Purely decorative; sits above the canvas. */
export function WindowPane() {
  return <div aria-hidden className="fb-pane" />
}

/** Dims the scene behind a centered card. Place inside an absolutely-positioned overlay. */
export function Scrim() {
  return <div aria-hidden className="fb-scrim" />
}

// ------------------------------------------------------------------ wax seal
function blobPath(lobes: number, r: number, wobble: number): string {
  const pts: string[] = []
  const steps = lobes * 4
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2
    const rr = r + Math.sin(a * lobes) * wobble + Math.sin(a * 3 + 1.3) * wobble * 0.6
    pts.push(`${(50 + Math.cos(a) * rr).toFixed(2)} ${(50 + Math.sin(a) * rr).toFixed(2)}`)
  }
  return `M ${pts.join(' L ')} Z`
}
const SEAL_BLOB = blobPath(9, 44, 2.6)

/** A pressed wax seal with an arched label and an embossed snowflake. */
export function WaxSeal({ label = 'SOLVED', size = 84, stamp = true, className = '' }: { label?: string; size?: number; stamp?: boolean; className?: string }) {
  const raw = useId()
  const id = raw.replace(/[^a-zA-Z0-9_-]/g, '')
  const ring = `${label} ✦ `.repeat(2).trim() + ' ✦'
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      role="img"
      aria-label={`${label} seal`}
      className={`fb-seal shrink-0 ${stamp ? 'fb-stamp' : ''} ${className}`}
    >
      <defs>
        <radialGradient id={`${id}g`} cx="38%" cy="30%" r="75%">
          <stop offset="0%" style={{ stopColor: 'var(--seal-hi)' }} />
          <stop offset="45%" style={{ stopColor: 'var(--seal)' }} />
          <stop offset="100%" style={{ stopColor: 'var(--seal-lo)' }} />
        </radialGradient>
        <path id={`${id}a`} d="M 50 50 m -29 0 a 29 29 0 1 1 58 0 a 29 29 0 1 1 -58 0" />
      </defs>
      <path d={SEAL_BLOB} fill={`url(#${id}g)`} />
      <circle cx="50" cy="50" r="35" fill="none" stroke="rgba(0,0,0,.28)" strokeWidth="3" />
      <circle cx="50" cy="51" r="35" fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="1" />
      <circle cx="50" cy="50" r="21" fill="rgba(0,0,0,.14)" />
      <text style={{ fill: 'var(--seal-ink)', fontFamily: 'var(--font-sans)', fontWeight: 900, fontSize: 8.5, letterSpacing: 1.2 }}>
        <textPath href={`#${id}a`} textLength="178" lengthAdjust="spacing">
          {ring}
        </textPath>
      </text>
      <g transform="translate(50 50)" style={{ stroke: 'var(--seal-ink)' }} strokeWidth="2.2" strokeLinecap="round" fill="none">
        {[0, 60, 120, 180, 240, 300].map((deg) => (
          <g key={deg} transform={`rotate(${deg})`}>
            <path d="M0 0 V-14 M0 -8 L-4 -12 M0 -8 L4 -12" />
          </g>
        ))}
        <circle r="2.2" style={{ fill: 'var(--seal-ink)' }} stroke="none" />
      </g>
    </svg>
  )
}

// ------------------------------------------------------------------ burst
const BURST_COLORS = ['#e5b454', '#d7263d', '#2f9e6a', '#ffffff', '#7fd3ff', '#ffd68a']
/** DOM confetti + snowflakes exploding from the centre of the nearest positioned parent. */
export function SnowBurst({ colors = BURST_COLORS, count = 30, spread = 1 }: { colors?: string[]; count?: number; spread?: number }) {
  const bits = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const a = (i * 137.508 * Math.PI) / 180
        const dist = (70 + ((i * 37) % 90)) * spread
        return {
          dx: `${Math.round(Math.cos(a) * dist * 1.4)}px`,
          dy: `${Math.round(Math.sin(a) * dist - 30 * spread)}px`,
          r: `${(i * 73) % 540}deg`,
          flake: i % 4 === 0,
          color: colors[i % colors.length],
          delay: `${(i % 5) * 25}ms`,
        }
      }),
    [count, colors, spread],
  )
  return (
    <span aria-hidden className="pointer-events-none absolute top-1/2 left-1/2 z-20 size-0">
      {bits.map((b, i) => (
        <span
          key={i}
          className="fb-bit"
          data-flake={b.flake}
          style={cssVars({ '--dx': b.dx, '--dy': b.dy, '--r': b.r }, { background: b.color, animationDelay: b.delay })}
        >
          {b.flake ? '❄' : null}
        </span>
      ))}
    </span>
  )
}

// ------------------------------------------------------------------ timers
/** A little burning candle whose wax shrinks with `frac` (1 = full, 0 = out). */
export function CandleTimer({ frac, low, children }: { frac: number; low?: boolean; children?: ReactNode }) {
  const f = Math.max(0, Math.min(1, frac))
  return (
    <span className="inline-flex items-end gap-1.5">
      <span aria-hidden className="fb-candle">
        {f > 0 && <span className="fb-flame" data-low={low ? 'true' : 'false'} />}
        <span className="fb-wax" style={{ height: `${3 + f * 13}px` }} />
      </span>
      {children != null && <span className="tabular-nums">{children}</span>}
    </span>
  )
}

/** Turning sand-glass for "waiting" moments. */
export function SandGlass({ className = '' }: { className?: string }) {
  return (
    <span aria-hidden className={`fb-sand ${className}`}>
      ⏳
    </span>
  )
}

/** Deterministic encouraging line for a failed attempt. */
export function encouragement(seed: string, theme: 'light' | 'dark'): string {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0
  return tNow(`game.${theme === 'dark' ? 'spook' : 'cheer'}.${h % 5}` as DictKey)
}
