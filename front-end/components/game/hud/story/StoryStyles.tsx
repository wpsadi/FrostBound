/**
 * Scoped keyframes + a few material classes for the story UI (prefix `fbs-`).
 * Rendered as a React 19 hoisted <style href precedence>, so it is deduped no matter
 * how many story components mount it.
 */
const CSS = `
@keyframes fbs-blink { 0%, 92%, 100% { transform: scaleY(1) } 94.5% { transform: scaleY(.08) } }
@keyframes fbs-breathe { 0%, 100% { transform: translateY(0) } 50% { transform: translateY(-1.4px) } }
@keyframes fbs-wisp { 0%, 100% { transform: translateY(0) } 50% { transform: translateY(-3.5px) } }
@keyframes fbs-pulse { 0%, 100% { opacity: 1 } 50% { opacity: .4 } }
@keyframes fbs-card-in { from { opacity: 0; transform: translateY(8px) scale(.94) rotate(-1.5deg) } to { opacity: 1; transform: none } }
/* page turns: transform + opacity only (compositor), no animated blur */
@keyframes fbs-in-next { from { opacity: 0; transform: translateX(46px) rotate(.6deg) } to { opacity: 1; transform: none } }
@keyframes fbs-in-prev { from { opacity: 0; transform: translateX(-46px) rotate(-.6deg) } to { opacity: 1; transform: none } }
@keyframes fbs-ink { from { opacity: 0; transform: translateY(8px) scale(1.08) } to { opacity: 1; transform: none } }
@keyframes fbs-rise { from { opacity: 0; transform: translateY(14px) } to { opacity: 1; transform: none } }
@keyframes fbs-deal { from { opacity: 0; transform: translate(var(--dx, 0px), 70px) rotate(var(--r0, -8deg)) scale(.85) } 70% { opacity: 1 } to { opacity: 1; transform: rotate(var(--r1, 0deg)) } }
@keyframes fbs-light { from { filter: grayscale(1) brightness(.45) } to { filter: none } }
@keyframes fbs-flame { 0%, 100% { transform: scale(1, 1) translateY(0) } 30% { transform: scale(.92, 1.08) translateY(-1px) } 60% { transform: scale(1.06, .95) translateY(.5px) } }
@keyframes fbs-flip { 0% { transform: rotateY(-180deg) scale(.86) } 60% { transform: rotateY(12deg) scale(1.03) } 100% { transform: rotateY(0) scale(1) } }
@keyframes fbs-burst { 0% { opacity: 0; transform: translate(0, 0) scale(.3) } 20% { opacity: 1 } 100% { opacity: 0; transform: translate(var(--bx), var(--by)) scale(1) rotate(160deg) } }
/* snow: tiled layers translated by an exact multiple of their tile height → seamless, compositor-only */
@keyframes fbs-snow-a { from { transform: translate3d(0, -600px, 0) } to { transform: translate3d(0, 0, 0) } }
@keyframes fbs-snow-b { from { transform: translate3d(0, -480px, 0) } to { transform: translate3d(0, 0, 0) } }
@keyframes fbs-sway { from { transform: translateX(-14px) } to { transform: translateX(14px) } }
@keyframes fbs-fog { 0%, 100% { transform: translateX(-6%) } 50% { transform: translateX(6%) } }
@keyframes fbs-glow { 0%, 100% { opacity: .75 } 40% { opacity: .95 } 55% { opacity: .7 } 80% { opacity: 1 } }
@keyframes fbs-unroll { from { clip-path: inset(0 0 100% 0); transform: translateY(-6px) } to { clip-path: inset(0 0 0 0); transform: none } }
@keyframes fbs-sheen { from { transform: translateX(-130%) skewX(-18deg) } to { transform: translateX(230%) skewX(-18deg) } }

.fbs-blink { transform-box: fill-box; transform-origin: center; animation: fbs-blink 5.6s infinite }
.fbs-breathe { animation: fbs-breathe 4.2s ease-in-out infinite }
.fbs-wisp { animation: fbs-wisp 3.4s ease-in-out infinite }
.fbs-pulse { animation: fbs-pulse 1.8s ease-in-out infinite }
.fbs-card-in { animation: fbs-card-in .22s cubic-bezier(.2, 1.3, .4, 1) both; transform-origin: var(--origin, 50% 0%) }
.fbs-page-next { animation: fbs-in-next .45s cubic-bezier(.2, .9, .2, 1) both }
.fbs-page-prev { animation: fbs-in-prev .45s cubic-bezier(.2, .9, .2, 1) both }
.fbs-ink { display: inline-block; white-space: pre; animation: fbs-ink .5s cubic-bezier(.2, .8, .2, 1) both }
/* gilded title: one drop-shadow filter on the heading instead of a blurred filter per animating letter */
.fbs-inktitle { filter: drop-shadow(0 2px 0 rgba(60, 25, 5, .55)) drop-shadow(0 0 14px rgba(255, 190, 90, .32)) }
:root[data-theme="spooky"] .fbs-inktitle { filter: drop-shadow(0 2px 0 rgba(10, 5, 30, .6)) drop-shadow(0 0 14px rgba(160, 140, 255, .32)) }
.fbs-inktitle .gilded { filter: none }
/* the book: a page unfolding toward you from its top edge, settling with a soft bounce.
   Opaque (readable) by 35% of .6 s; transform + opacity only, so it keeps playing on the compositor. */
@keyframes fbs-open { 0% { opacity: 0; transform: perspective(1400px) rotateX(-62deg) translateY(-10px); } 35% { opacity: 1; } 72% { transform: perspective(1400px) rotateX(3.5deg); } 100% { opacity: 1; transform: none; } }
.fbs-open { transform-origin: 50% 0%; animation: fbs-open .6s cubic-bezier(.2, .8, .25, 1) both; backface-visibility: hidden }
/* a warm candle-light sweep across the parchment once it has opened */
.fbs-open > .paper { position: relative; overflow: hidden }
.fbs-open > .paper::after { content: ""; position: absolute; top: 0; bottom: 0; left: 0; width: 45%; pointer-events: none;
  background: linear-gradient(90deg, transparent, rgba(255, 236, 190, .28), transparent);
  transform: translateX(-130%) skewX(-18deg); animation: fbs-sheen 1.1s .55s ease-in-out both }
:root[data-theme="spooky"] .fbs-open > .paper::after { background: linear-gradient(90deg, transparent, rgba(225, 236, 255, .34), transparent) } /* moonlight, not candle-light */
.fbs-rise { animation: fbs-rise .6s cubic-bezier(.2, .9, .2, 1) both }
.fbs-deal { animation: fbs-deal .8s cubic-bezier(.2, 1.15, .3, 1) both }
.fbs-light { animation: fbs-light .7s ease-out both }
.fbs-flame { transform-box: fill-box; transform-origin: 50% 100%; animation: fbs-flame 1.3s ease-in-out infinite }
.fbs-flip { animation: fbs-flip 1.05s cubic-bezier(.25, .9, .3, 1.05) both; transform-style: preserve-3d; backface-visibility: hidden }
.fbs-burst { position: absolute; left: 50%; top: 42%; pointer-events: none; animation: fbs-burst 1.1s ease-out both; color: var(--glow); text-shadow: 0 0 10px var(--glow) }
.fbs-unroll { animation: fbs-unroll .7s cubic-bezier(.3, .9, .3, 1) both }

/* sheen sweep across a gilded card */
.fbs-sheen { position: absolute; inset: 0; overflow: hidden; border-radius: inherit; pointer-events: none }
.fbs-sheen::after { content: ""; position: absolute; top: 0; bottom: 0; width: 40%; background: linear-gradient(90deg, transparent, rgba(255, 250, 230, .55), transparent); animation: fbs-sheen 1.3s .9s ease-in-out both }

/* inline name link inside story text */
.fbs-name {
  color: inherit; font: inherit; background: none; padding: 0 1px; margin: 0 -1px; border-radius: 5px; cursor: help;
  text-decoration-line: underline; text-decoration-style: dotted; text-decoration-thickness: 1.5px; text-underline-offset: 3px;
  text-decoration-color: color-mix(in srgb, currentColor 60%, transparent);
  transition: background-color .15s, text-decoration-color .15s, box-shadow .15s;
}
.fbs-name:hover, .fbs-name[aria-expanded="true"] {
  text-decoration-style: solid; text-decoration-color: var(--rim);
  background-color: color-mix(in srgb, var(--glow) 24%, transparent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--glow) 18%, transparent);
}
.fbs-name:active { transform: none !important }

/* full-screen opening stage: candlelit winter night (cosy) / moon-mist (spooky) */
.fbs-stage {
  background:
    radial-gradient(110% 60% at 50% 115%, rgba(255, 150, 60, .38), transparent 62%),
    radial-gradient(70% 50% at 15% 0%, rgba(120, 190, 220, .22), transparent 70%),
    linear-gradient(180deg, #10232c 0%, #0b161b 55%, #1a0f0a 100%);
}
:root[data-theme="spooky"] .fbs-stage {
  background:
    radial-gradient(28% 22% at 80% 12%, rgba(235, 230, 255, .42), transparent 70%),
    radial-gradient(90% 60% at 50% 120%, rgba(70, 200, 175, .22), transparent 65%),
    linear-gradient(180deg, #17142a 0%, #0c0b16 60%, #07070c 100%);
}
.fbs-snow { position: absolute; inset: 0 -20px; overflow: hidden; pointer-events: none; opacity: .85; animation: fbs-sway 7s ease-in-out infinite alternate }
.fbs-snow::before, .fbs-snow::after { content: ""; position: absolute; left: 0; right: 0; top: 0; will-change: transform }
.fbs-snow::before { height: calc(100% + 600px);
  background-image: radial-gradient(2px 2px at 20px 30px, #fff 50%, transparent 52%), radial-gradient(2.5px 2.5px at 140px 60px, rgba(255, 255, 255, .7) 50%, transparent 52%);
  background-size: 180px 200px, 220px 150px; animation: fbs-snow-a 14s linear infinite }
.fbs-snow::after { height: calc(100% + 480px);
  background-image: radial-gradient(1.5px 1.5px at 80px 70px, rgba(255, 255, 255, .85) 50%, transparent 52%);
  background-size: 130px 120px; animation: fbs-snow-b 19s linear infinite }
:root[data-theme="spooky"] .fbs-snow { opacity: .35 }
/* moon-mist only exists in the spooky theme (soft radial gradients: no blur filter needed) */
.fbs-fog { display: none }
:root[data-theme="spooky"] .fbs-fog { display: block; position: absolute; inset: auto -10% -6% -10%; height: 45%; pointer-events: none;
  background: radial-gradient(40% 60% at 25% 70%, rgba(200, 190, 255, .2), transparent 75%), radial-gradient(45% 55% at 75% 80%, rgba(150, 240, 220, .14), transparent 75%);
  will-change: transform; animation: fbs-fog 18s ease-in-out infinite }
.fbs-hearth { position: absolute; left: 50%; bottom: -30%; width: 120vmax; height: 60vmax; translate: -50% 0; pointer-events: none;
  background: radial-gradient(closest-side, rgba(255, 170, 80, .28), transparent); animation: fbs-glow 3.2s ease-in-out infinite }
:root[data-theme="spooky"] .fbs-hearth { background: radial-gradient(closest-side, rgba(110, 240, 210, .16), transparent) }

/* progress baubles */
.fbs-dot { width: 12px; height: 12px; border-radius: 999px; position: relative;
  background: radial-gradient(circle at 35% 30%, rgba(255, 255, 255, .7), transparent 45%), color-mix(in srgb, var(--frame-top) 80%, black);
  box-shadow: 0 0 0 1.5px color-mix(in srgb, var(--rim) 55%, transparent); transition: transform .25s cubic-bezier(.3, 1.6, .5, 1), background .25s, box-shadow .25s }
.fbs-dot[data-on="true"] { transform: scale(1.35);
  background: radial-gradient(circle at 35% 30%, rgba(255, 255, 255, .8), transparent 45%), linear-gradient(180deg, var(--act), var(--act-2));
  box-shadow: 0 0 0 1.5px var(--rim), 0 0 14px var(--glow) }
.fbs-dot[data-done="true"] { background: radial-gradient(circle at 35% 30%, rgba(255, 255, 255, .7), transparent 45%), var(--rim) }
.fbs-dot::before { content: ""; position: absolute; left: 50%; top: -5px; width: 1px; height: 5px; background: color-mix(in srgb, var(--rim) 60%, transparent) }

/* lantern on the five-day path */
.fbs-lantern { filter: grayscale(1) brightness(.45) }

/* wax seal */
.fbs-seal { background: radial-gradient(circle at 35% 30%, #ff8b7e, #b8323f 45%, #6d1420); box-shadow: inset 0 -3px 0 rgba(0, 0, 0, .25), 0 3px 6px rgba(0, 0, 0, .45) }
:root[data-theme="spooky"] .fbs-seal { background: radial-gradient(circle at 35% 30%, #b6fff0, #2f9f8d 45%, #123f38) }

.fbs-tilt { transform: perspective(900px) rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg)); transition: transform .25s ease-out; will-change: transform }

/* phones held sideways (same query as the phone-l: variant): fingertip-sized hit areas without changing the look */
@media (pointer: coarse) and (orientation: landscape) and (max-height: 500px) {
  .fbs-dot { margin: 0 14px }
  .fbs-dot::after { content: ""; position: absolute; inset: -14px }
  .fbs-name { position: relative }
  .fbs-name::after { content: ""; position: absolute; inset: -9px -3px }
}

@media (prefers-reduced-motion: reduce) {
  [class*="fbs-"], [class*="fbs-"]::after { animation-delay: 0s !important; transition-delay: 0s !important }
  .fbs-snow, .fbs-snow::before, .fbs-snow::after, .fbs-fog, .fbs-hearth { animation: none !important }
  .fbs-open > .paper::after { display: none }
  .fbs-tilt { transform: none !important }
}
`

export function StoryStyles() {
  return (
    <style href="frostbound-story-ui" precedence="default">
      {CSS}
    </style>
  )
}
