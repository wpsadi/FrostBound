'use client'
/**
 * Wick — a tiny flame-sprite who lives in a brass lantern. Pure SVG + CSS (no backdrop-filter):
 * a breathing glow halo, a flickering flame with a face (blinks, grins when pleased),
 * and a firefly that orbits the jar to point at whatever Wick is talking about.
 * Cosy tales: candle-gold flame. Spooky tales: ghost-teal (follows --glow).
 */
import type { Ref } from 'react'

export type WickMood = 'chat' | 'proud' | 'sleepy'

export function Wick({ mood, calm, needleRef, needleOn }: { mood: WickMood; calm: boolean; needleRef?: Ref<HTMLSpanElement>; needleOn: boolean }) {
  return (
    <span className="fb-wick relative block size-16 phone-l:size-12" data-calm={calm || undefined} data-mood={mood}>
      {/* halo */}
      <span aria-hidden className="fb-wick-halo pointer-events-none absolute -inset-5 rounded-full" />
      {/* the firefly that points the way: the wrapper is rotated by the guide's rAF loop */}
      <span ref={needleRef} aria-hidden className="pointer-events-none absolute inset-0 block" style={{ opacity: needleOn ? 1 : 0, transition: 'opacity .4s' }}>
        <span className="fb-wick-fly absolute top-1/2 left-1/2" />
      </span>
      <svg viewBox="0 0 64 64" className="fb-wick-body relative size-full overflow-visible" aria-hidden>
        <defs>
          <radialGradient id="fbw-glass" cx="50%" cy="60%" r="60%">
            <stop offset="0" stopColor="var(--wick-b)" stopOpacity=".55" />
            <stop offset=".6" stopColor="var(--wick-a)" stopOpacity=".22" />
            <stop offset="1" stopColor="#1a0e05" stopOpacity=".35" />
          </radialGradient>
          <linearGradient id="fbw-flame" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0" stopColor="var(--wick-a)" />
            <stop offset=".7" stopColor="var(--wick-b)" />
            <stop offset="1" stopColor="#ffffff" />
          </linearGradient>
          <linearGradient id="fbw-brass" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#f3d28a" />
            <stop offset=".5" stopColor="#b9822f" />
            <stop offset="1" stopColor="#6e4614" />
          </linearGradient>
        </defs>
        {/* handle ring */}
        <path d="M24 10 Q32 0 40 10" fill="none" stroke="url(#fbw-brass)" strokeWidth="2.6" strokeLinecap="round" />
        {/* cap */}
        <path d="M18 16 L32 8 L46 16 Z" fill="url(#fbw-brass)" stroke="#4a2c0b" strokeWidth=".8" />
        <rect x="16" y="15.5" width="32" height="4" rx="1.5" fill="url(#fbw-brass)" stroke="#4a2c0b" strokeWidth=".8" />
        {/* glass */}
        <rect x="19" y="19.5" width="26" height="30" rx="3" fill="url(#fbw-glass)" />
        {/* the flame himself */}
        <g className="fb-wick-flame">
          <path d="M32 24 C38 31 41 36 40 41 C39 46 35.5 48 32 48 C28.5 48 25 46 24 41 C23 36 27 31 32 24 Z" fill="url(#fbw-flame)" />
          <g className="fb-wick-eyes" fill="#3a1d07">
            <ellipse cx="29" cy="39.5" rx="1.25" ry="1.7" />
            <ellipse cx="35" cy="39.5" rx="1.25" ry="1.7" />
          </g>
          <path className="fb-wick-mouth" d="M29.6 43.2 Q32 45.4 34.4 43.2" fill="none" stroke="#3a1d07" strokeWidth="1" strokeLinecap="round" />
          <circle cx="27.2" cy="42.2" r="1.1" fill="#ff8a6b" opacity=".55" />
          <circle cx="36.8" cy="42.2" r="1.1" fill="#ff8a6b" opacity=".55" />
        </g>
        {/* frost glint on the glass + bars */}
        <path d="M21.5 22 L21.5 30" stroke="#fff" strokeOpacity=".5" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M23 22 L26 22" stroke="#fff" strokeOpacity=".35" strokeWidth="1" strokeLinecap="round" />
        <rect x="19" y="19.5" width="26" height="30" rx="3" fill="none" stroke="url(#fbw-brass)" strokeWidth="2" />
        <path d="M32 19.5 V24 M32 48 V49.5" stroke="url(#fbw-brass)" strokeWidth="1.2" />
        {/* base + a little snow cap on it */}
        <rect x="15" y="49" width="34" height="6" rx="2" fill="url(#fbw-brass)" stroke="#4a2c0b" strokeWidth=".8" />
        <path d="M15.5 50.5 Q20 47.6 24 49.4 Q28 47.8 31 49.6 Q36 47.4 40 49.4 Q45 48 48.5 50.5" fill="#fbfdff" />
        <path d="M18 16.4 Q24 13.6 30 14.2 Q35 12.4 40 14.5 Q44 14.2 46 16" fill="#fbfdff" opacity=".95" />
      </svg>
    </span>
  )
}

/** Colocated styles (the guide owns no global CSS). Honours data-calm (reduced motion). */
export const WICK_CSS = `
.fb-wick { --wick-a: #ff9f3a; --wick-b: #ffe9a8; }
:root[data-theme="spooky"] .fb-wick { --wick-a: #3fd6c0; --wick-b: #d9fff7; }
.fb-wick-halo { background: radial-gradient(circle, color-mix(in srgb, var(--wick-b) 55%, transparent) 0%, color-mix(in srgb, var(--wick-a) 22%, transparent) 38%, transparent 68%); animation: fbw-breathe 3.4s ease-in-out infinite; }
.fb-wick-body { animation: fbw-bob 2.8s ease-in-out infinite; filter: drop-shadow(0 4px 6px rgba(0,0,0,.45)); }
.fb-wick-flame { transform-origin: 32px 46px; animation: fbw-flick 1.7s ease-in-out infinite; }
.fb-wick-eyes { transform-origin: 32px 39.5px; animation: fbw-blink 4.6s infinite; }
.fb-wick[data-mood="proud"] .fb-wick-flame { animation: fbw-hop .55s cubic-bezier(.3,1.6,.5,1) 2; }
.fb-wick[data-mood="proud"] .fb-wick-mouth { d: path("M28.8 42.6 Q32 47 35.2 42.6"); }
.fb-wick[data-mood="sleepy"] .fb-wick-eyes { transform: scaleY(.2); animation: none; }
.fb-wick[data-mood="sleepy"] .fb-wick-halo { opacity: .45; }
.fb-wick-fly { width: 9px; height: 9px; margin: -4.5px 0 0 -4.5px; border-radius: 50%; translate: 38px 0;
  background: radial-gradient(circle, #fff 0 30%, var(--wick-b) 45%, transparent 72%);
  box-shadow: 0 0 10px 3px color-mix(in srgb, var(--wick-a) 70%, transparent), -9px 0 6px -3px color-mix(in srgb, var(--wick-b) 60%, transparent);
  animation: fbw-fly 1.1s ease-in-out infinite; }
.fb-guide-arrow-core { animation: fbw-nudge 1.1s ease-in-out infinite;
  background: radial-gradient(circle, rgba(20,12,40,.55) 0 38%, color-mix(in srgb, var(--glow) 60%, transparent) 52%, transparent 72%);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--glow) 70%, transparent) inset, 0 0 22px 6px color-mix(in srgb, var(--glow) 55%, transparent);
  filter: drop-shadow(0 0 6px var(--glow)); }
.fb-guide-arrow::after { content: ""; position: absolute; inset: -6px; border-radius: 50%; border: 2px solid var(--glow); opacity: 0;
  animation: fbw-ping 1.6s ease-out infinite; pointer-events: none; }
.fb-guide-calm.fb-guide-arrow::after { animation: none; }
.fb-guide-card { animation: fbw-in .45s cubic-bezier(.2,1.5,.4,1) both; }
.fb-wick[data-calm] *, .fb-wick[data-calm], .fb-guide-calm .fb-guide-card, .fb-guide-calm .fb-guide-arrow-core { animation: none !important; }
@keyframes fbw-breathe { 50% { scale: 1.12; opacity: .8; } }
@keyframes fbw-bob { 50% { translate: 0 -4px; rotate: 2deg; } }
@keyframes fbw-flick { 25% { scale: .96 1.05; } 50% { scale: 1.03 .97; skew: -2deg; } 75% { scale: .98 1.03; skew: 2deg; } }
@keyframes fbw-blink { 0%, 92%, 100% { scale: 1 1; } 95% { scale: 1 .1; } }
@keyframes fbw-hop { 40% { translate: 0 -5px; scale: 1.1 .92; } }
@keyframes fbw-fly { 50% { translate: 44px 0; scale: 1.25; } }
@keyframes fbw-nudge { 50% { translate: 6px 0; } }
@keyframes fbw-ping { 0% { opacity: .9; scale: .7; } 100% { opacity: 0; scale: 1.35; } }
@keyframes fbw-in { from { opacity: 0; translate: -10px 4px; scale: .92; } }
`
