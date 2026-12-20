'use client'
/**
 * PaperKit — the papercut stage the 2D ("paper mode") station puzzles sit on, instead of a three.js <Canvas>.
 * Layered cut-paper hills and firs with real drop shadows, a bunting garland that flutters on a win,
 * paper snowflakes drifting down, a cut-out moon for spooky tales, and a candle that flickers in the corner.
 * Pure DOM/SVG/CSS: works without WebGL, costs almost nothing on weak phones, and all motion stops
 * under prefers-reduced-motion / <html data-motion="reduce"> (handled globally in globals.css).
 */
import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { nudge } from '../ui/juice'
import { PuzzleShell } from '../ui/PuzzleKit'
import { seeded } from '../ui/puzzleUtils'

type Theme = 'light' | 'dark'

const CSS = `
@layer components {
  .pp-desk { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
  .pp-desk[data-theme="light"] { background: var(--grain), radial-gradient(130% 90% at 50% 0%, #fdf3df 0%, #f1dcb7 55%, #e2c391 100%); }
  .pp-desk[data-theme="dark"] { background: var(--grain), radial-gradient(130% 90% at 50% 0%, #2a2f66 0%, #171a42 55%, #0c0e26 100%); }
  .pp-layer { position: absolute; left: -2%; width: 104%; bottom: 0; filter: drop-shadow(0 -3px 4px rgba(60, 30, 10, 0.22)); }
  .pp-desk[data-theme="dark"] .pp-layer { filter: drop-shadow(0 -3px 6px rgba(0, 0, 0, 0.45)); }
  .pp-flake { position: absolute; top: -8%; color: #fff; text-shadow: 0 1px 1px rgba(80, 50, 20, 0.35); animation: pp-fall linear infinite; opacity: 0.9; }
  .pp-desk[data-theme="dark"] .pp-flake { color: #d9e4ff; text-shadow: 0 0 6px rgba(160, 190, 255, 0.7); }
  .pp-flag { transform-box: fill-box; transform-origin: 50% 0; animation: pp-sway 3.6s ease-in-out infinite; }
  .pp-desk[data-win] .pp-flag { animation: pp-flutter 0.42s ease-in-out 5, pp-sway 3.6s ease-in-out 2.1s infinite; }
  .pp-moon { position: absolute; right: 9%; top: 9%; width: 62px; height: 62px; border-radius: 50%; background: radial-gradient(circle at 38% 35%, #fffbe8, #f3e4b0 60%, #d8c381); box-shadow: 0 0 40px 8px rgba(255, 240, 190, 0.25), 0 3px 0 rgba(0, 0, 0, 0.35); }
  .pp-moon::after { content: ""; position: absolute; inset: 0; border-radius: 50%; background: radial-gradient(circle at 70% 40%, rgba(0, 0, 0, 0.12) 0 8%, transparent 9%), radial-gradient(circle at 40% 70%, rgba(0, 0, 0, 0.1) 0 6%, transparent 7%); }
  .pp-star { position: absolute; width: 3px; height: 3px; border-radius: 50%; background: #fff; box-shadow: 0 0 6px #cfe0ff; animation: pp-twinkle 3s ease-in-out infinite; }
  .pp-candle { position: absolute; left: 14px; bottom: 10px; display: flex; flex-direction: column; align-items: center; }

  /* paper surfaces for the puzzle itself */
  .pp-card { position: relative; color: var(--paper-ink); background: var(--grain), linear-gradient(175deg, var(--paper), var(--paper-2)); border-radius: 5px 9px 6px 10px / 9px 5px 10px 6px;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.4), inset 0 0 22px var(--paper-stain), 0 1px 0 var(--paper-edge), 0 10px 18px -10px rgba(40, 20, 5, 0.6); }
  .pp-tile { position: relative; display: inline-flex; align-items: center; justify-content: center; color: var(--paper-ink); font-weight: 900;
    background: var(--grain), linear-gradient(180deg, #fffaf0, #ecd9b3); border-radius: 7px 9px 7px 10px / 9px 7px 10px 7px;
    box-shadow: inset 0 1px 0 #fff, inset 0 -2px 0 rgba(120, 80, 30, 0.18), 0 2px 0 color-mix(in srgb, var(--paper-edge) 70%, black), 0 6px 10px -5px rgba(0, 0, 0, 0.5);
    transition: translate 0.15s ease, box-shadow 0.15s ease, rotate 0.2s ease; touch-action: manipulation; }
  button.pp-tile { cursor: pointer; }
  @media (hover: hover) { button.pp-tile:hover:not(:disabled) { translate: 0 -3px; box-shadow: inset 0 1px 0 #fff, inset 0 -2px 0 rgba(120, 80, 30, 0.18), 0 4px 0 color-mix(in srgb, var(--paper-edge) 70%, black), 0 10px 14px -6px rgba(0, 0, 0, 0.5); } }
  button.pp-tile:active:not(:disabled) { translate: 0 2px; box-shadow: inset 0 1px 0 #fff, 0 0 0 color-mix(in srgb, var(--paper-edge) 70%, black), 0 2px 4px -2px rgba(0, 0, 0, 0.5); }
  button.pp-tile:focus-visible { outline: 2.5px solid var(--focus-ink, #7a4a12); outline-offset: 2px; }
  .pp-tile[data-on="true"] { background: var(--grain), linear-gradient(180deg, color-mix(in srgb, var(--glow) 45%, #fffaf0), color-mix(in srgb, var(--glow) 30%, #ecd9b3)); box-shadow: inset 0 1px 0 #fff, 0 0 0 2px var(--glow), 0 2px 0 color-mix(in srgb, var(--paper-edge) 70%, black), 0 0 16px -2px var(--glow); }
  .pp-tile[data-frost="true"] { color: #fff; background: var(--grain), linear-gradient(180deg, #c9d6ee, #94a6c9); }
  .pp-ping { position: absolute; inset: -5px; border-radius: 10px; border: 2.5px solid var(--c); pointer-events: none; animation: pp-ping 1.1s ease-out both; }
  .pp-flip { animation: pp-flip 0.7s cubic-bezier(0.3, 1.3, 0.5, 1) both; }
  .pp-pop { animation: pp-pop 0.32s cubic-bezier(0.3, 1.5, 0.5, 1) both; }
  .pp-dash { border: 1.5px dashed color-mix(in srgb, var(--paper-ink) 30%, transparent); border-radius: 8px 10px 9px 11px / 10px 8px 11px 9px; }
  .pp-scroll { scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--paper-ink) 35%, transparent) transparent; }
}
@keyframes pp-fall { from { translate: 0 0; rotate: 0deg } to { translate: var(--dx, 20px) 118cqh; rotate: 300deg } }
@keyframes pp-sway { 0%, 100% { rotate: -4deg } 50% { rotate: 4deg } }
@keyframes pp-flutter { 0%, 100% { rotate: -18deg; scale: 1 } 50% { rotate: 18deg; scale: 1.12 } }
@keyframes pp-twinkle { 0%, 100% { opacity: 0.25 } 50% { opacity: 1 } }
@keyframes pp-ping { from { opacity: 1; scale: 0.9 } to { opacity: 0; scale: 1.35 } }
@keyframes pp-flip { 0% { rotate: y 0deg } 60% { rotate: y 200deg } 100% { rotate: y 360deg } }
@keyframes pp-pop { 0% { scale: 0.6; opacity: 0 } 100% { scale: 1; opacity: 1 } }
`

export function PaperStyles() {
  return (
    <style href="frostbound-paper-kit" precedence="medium">
      {CSS}
    </style>
  )
}

/** hills: [fill light, fill dark, path] — three cut layers, back to front */
const HILLS: [string, string, string][] = [
  ['#e9d7b4', '#2c3270', 'M0 70 C 120 30 210 40 320 62 S 520 28 640 50 S 860 70 1000 40 L1000 120 L0 120 Z'],
  ['#f6ecd8', '#3a3f86', 'M0 88 C 160 58 260 92 420 74 S 700 56 820 80 S 940 84 1000 70 L1000 120 L0 120 Z'],
  ['#fffaf0', '#4a4f9a', 'M0 104 C 140 90 300 108 480 98 S 760 88 1000 102 L1000 120 L0 120 Z'],
]

function Fir({ x, y, s, fill }: { x: number; y: number; s: number; fill: string }) {
  return <path d={`M${x} ${y - 34 * s} L${x + 12 * s} ${y - 14 * s} L${x + 7 * s} ${y - 14 * s} L${x + 15 * s} ${y} L${x - 15 * s} ${y} L${x - 7 * s} ${y - 14 * s} L${x - 12 * s} ${y - 14 * s} Z`} fill={fill} />
}

/**
 * The paper backdrop + frame. `win` / `fail` are the counters from useVerdict: the garland flutters on a win,
 * the whole desk gives a little shake on a miss. Children are laid over it (use absolute / flex layout inside).
 */
export function PaperStage({ theme, accent, win = 0, fail = 0, children }: { theme: Theme; accent: string; win?: number; fail?: number; children: ReactNode }) {
  const dark = theme === 'dark'
  const flakes = useMemo(() => {
    const r = seeded('paper-snow')
    return Array.from({ length: 14 }, (_, i) => ({ left: `${Math.round(r() * 100)}%`, dur: 9 + r() * 9, delay: -r() * 18, size: 10 + Math.round(r() * 10), dx: `${Math.round((r() - 0.5) * 80)}px`, i }))
  }, [])
  const stars = useMemo(() => {
    const r = seeded('paper-stars')
    return Array.from({ length: 16 }, () => ({ left: `${Math.round(r() * 100)}%`, top: `${Math.round(r() * 45)}%`, delay: `${(r() * 3).toFixed(2)}s` }))
  }, [])
  const wrap = useRef<HTMLDivElement>(null)
  useEffect(() => { if (fail) nudge(wrap.current, 1.6) }, [fail])
  const flagColors = dark ? [accent, '#9df5e2', '#b9a7ff', '#f1fffc'] : [accent, '#b8323f', '#2f7a4f', '#e5b454']
  return (
    <PuzzleShell theme={theme}>
      <PaperStyles />
      <div ref={wrap} className="absolute inset-0">
        <div aria-hidden className="pp-desk [container-type:size]" data-theme={theme} data-win={win ? '' : undefined} key={`w${win}`}>
          {dark && (<>
            <div className="pp-moon" />
            {stars.map((s, i) => <span key={i} className="pp-star" style={{ left: s.left, top: s.top, animationDelay: s.delay }} />)}
          </>)}
          {/* bunting garland */}
          <svg className="absolute inset-x-0 top-0 h-14 w-full" viewBox="0 0 1000 60" preserveAspectRatio="none">
            <path d="M-10 6 Q 250 40 500 14 T 1010 8" fill="none" stroke={dark ? '#8d86c9' : '#8a5a36'} strokeWidth="2" />
          </svg>
          <div className="absolute inset-x-0 top-0 flex justify-around px-[3%]">
            {Array.from({ length: 12 }, (_, i) => {
              const y = 6 + Math.sin((i / 11) * Math.PI * 2 - 0.4) * 10 + 8
              return (
                <svg key={i} width="22" height="28" viewBox="0 0 22 28" style={{ marginTop: y, animationDelay: `${-i * 0.3}s` }} className="pp-flag drop-shadow-[0_2px_1px_rgba(0,0,0,0.25)]">
                  <path d="M1 0 H21 L11 26 Z" fill={flagColors[i % flagColors.length]} />
                  <path d="M4 3 H18" stroke="rgba(255,255,255,.45)" strokeWidth="1.2" strokeDasharray="2 2" />
                </svg>
              )
            })}
          </div>
          {flakes.map((f) => (
            <span key={f.i} className="pp-flake" style={{ left: f.left, fontSize: f.size, animationDuration: `${f.dur}s`, animationDelay: `${f.delay}s`, ['--dx' as string]: f.dx }}>❄</span>
          ))}
          {/* papercut hills + firs, back to front */}
          {HILLS.map(([l, d, path], i) => (
            <svg key={i} className="pp-layer" style={{ height: `${16 + i * 3}%` }} viewBox="0 0 1000 120" preserveAspectRatio="none">
              <path d={path} fill={dark ? d : l} />
              {i === 0 && [90, 140, 610, 660, 700, 930].map((x, k) => <Fir key={k} x={x} y={62 - (k % 2) * 4} s={0.9 + (k % 3) * 0.2} fill={dark ? '#23285e' : '#c7b48c'} />)}
              {i === 1 && [40, 300, 820, 870].map((x, k) => <Fir key={k} x={x} y={84} s={1 + (k % 2) * 0.3} fill={dark ? '#2f356f' : '#6e8c5a'} />)}
            </svg>
          ))}
          <div className="pp-candle">
            <span className="fb-flame" />
            <span className="fb-wax" style={{ height: 22 }} />
          </div>
        </div>
        {children}
      </div>
    </PuzzleShell>
  )
}
