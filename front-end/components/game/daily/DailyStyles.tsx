/**
 * Scoped styles for the between-days layer (prefix `fbd-`): the advent window and its candle, the
 * "Until tomorrow" card, the pinned notes and the "Previously…" recap. Hoisted + deduped via React 19
 * <style href precedence>. No backdrop-filter anywhere (phones hate it).
 * Reduced motion: globals.css collapses every animation/transition to its end state; JS bits
 * (bursts, the door creak) check prefersReducedMotion() themselves.
 */
const CSS = `
@layer components {
:root {
  --fbd-wax-a: #fff4dc; --fbd-wax-b: #f1d7a6; --fbd-wax-c: #caa36a;
  --fbd-f1: #fffbe0; --fbd-f2: #ffc24a; --fbd-f3: #ff7a2a;
  --fbd-wood-a: #8a5634; --fbd-wood-b: #5c3420; --fbd-wood-c: #3a1f10;
  --fbd-behind-a: #fff2bf; --fbd-behind-b: #ffb35c; --fbd-behind-c: #b8323f;
  --fbd-veil: rgba(16, 8, 3, .72);
}
:root[data-theme="spooky"] {
  --fbd-wax-a: #d9d2ee; --fbd-wax-b: #8f84b3; --fbd-wax-c: #4a4068;
  --fbd-f1: #f0fffb; --fbd-f2: #6ff0da; --fbd-f3: #6a46d8;
  --fbd-wood-a: #3b3550; --fbd-wood-b: #25212f; --fbd-wood-c: #121018;
  --fbd-behind-a: #e6fffa; --fbd-behind-b: #66e0cc; --fbd-behind-c: #3d2b7a;
  --fbd-veil: rgba(4, 4, 14, .8);
}

@keyframes fbd-flame { 0%, 100% { scale: 1 1; rotate: -2deg; } 25% { scale: .94 1.08; rotate: 2deg; } 50% { scale: 1.05 .95; rotate: -1deg; } 75% { scale: .97 1.04; rotate: 3deg; } }
@keyframes fbd-halo { 0%, 100% { opacity: .55; scale: 1; } 50% { opacity: .85; scale: 1.08; } }
@keyframes fbd-smoke { 0% { translate: 0 0; opacity: 0; scale: .6; } 20% { opacity: .5; } 100% { translate: 6px -46px; opacity: 0; scale: 1.8; } }
@keyframes fbd-drip { 0%, 70% { scale: 1 0; } 100% { scale: 1 1; } }
@keyframes fbd-leak { 0%, 100% { opacity: .55; } 50% { opacity: 1; } }
@keyframes fbd-in { from { opacity: 0; translate: 0 14px; } to { opacity: 1; translate: 0 0; } }
@keyframes fbd-veil-in { from { opacity: 0; } }
@keyframes fbd-pin { 0% { translate: 0 -10px; rotate: -8deg; opacity: 0; } 70% { opacity: 1; } 100% { translate: 0 0; rotate: var(--r, -1.5deg); opacity: 1; } }
@keyframes fbd-glint { 0%, 85%, 100% { opacity: 0; } 90% { opacity: 1; } }
@keyframes fbd-curtain { from { clip-path: inset(0 0 100% 0); } to { clip-path: inset(0 0 0 0); } }

/* ── the advent window ── */
.fbd-advent { position: relative; width: var(--w, 150px); aspect-ratio: 150 / 196; perspective: 520px; flex-shrink: 0; }
.fbd-frame {
  position: absolute; inset: 0; border-radius: 10px 10px 8px 8px;
  background: linear-gradient(160deg, var(--fbd-wood-a), var(--fbd-wood-b) 55%, var(--fbd-wood-c));
  box-shadow: inset 0 0 0 2px rgba(255, 220, 170, .18), inset 0 -6px 12px rgba(0, 0, 0, .45), 0 10px 22px -10px rgba(0, 0, 0, .8);
}
.fbd-frame::before { /* a snow crust on the lintel */
  content: ''; position: absolute; left: -4px; right: -4px; top: -7px; height: 14px; border-radius: 10px;
  background: radial-gradient(circle at 12% 70%, #fff 0 6px, transparent 7px), radial-gradient(circle at 38% 55%, #fff 0 7px, transparent 8px),
    radial-gradient(circle at 66% 72%, #fff 0 6px, transparent 7px), radial-gradient(circle at 90% 60%, #fff 0 6px, transparent 7px), linear-gradient(#fbfdff, #dfeaf2);
  box-shadow: 0 2px 3px rgba(80, 110, 140, .4);
}
.fbd-opening { position: absolute; inset: 10px 10px 34% 10px; border-radius: 6px 6px 3px 3px; overflow: hidden; background: #160c05; }
.fbd-behind {
  position: absolute; inset: 0; display: grid; place-items: center; text-align: center;
  background: radial-gradient(circle at 50% 60%, var(--fbd-behind-a), var(--fbd-behind-b) 40%, var(--fbd-behind-c) 95%);
  opacity: calc(.25 + var(--p, 0) * .75);
}
.fbd-behind > span { font-size: calc(var(--w, 150px) * .26); filter: drop-shadow(0 2px 6px rgba(0, 0, 0, .35)); transition: scale .8s cubic-bezier(.2, 1.6, .4, 1); scale: .7; }
.fbd-advent[data-open="true"] .fbd-behind > span { scale: 1.05; }
.fbd-door {
  position: absolute; top: 0; bottom: 0; width: 50%; display: grid; place-items: center;
  background: linear-gradient(180deg, color-mix(in srgb, var(--fbd-wood-a) 92%, white), var(--fbd-wood-b));
  box-shadow: inset 0 0 0 2px rgba(0, 0, 0, .28), inset 0 0 0 5px rgba(255, 220, 170, .12);
  transition: rotate 1.6s cubic-bezier(.3, 1.25, .4, 1);
  backface-visibility: hidden;
}
.fbd-door::after { /* frost in the corners */
  content: ''; position: absolute; inset: 0; pointer-events: none;
  background: radial-gradient(circle at 0 0, rgba(255, 255, 255, .55), transparent 32%), radial-gradient(circle at 100% 100%, rgba(255, 255, 255, .35), transparent 28%);
}
.fbd-door-l { left: 0; transform-origin: 0 50%; rotate: y calc(var(--ajar, 0) * -1deg); border-radius: 6px 0 0 3px; }
.fbd-door-r { right: 0; transform-origin: 100% 50%; rotate: y calc(var(--ajar, 0) * 1deg); border-radius: 0 6px 3px 0; }
.fbd-advent[data-open="true"] .fbd-door-l { rotate: y -112deg; }
.fbd-advent[data-open="true"] .fbd-door-r { rotate: y 112deg; }
.fbd-knob { position: absolute; top: 52%; width: 6px; height: 6px; border-radius: 50%; background: radial-gradient(circle at 35% 30%, #ffe7a8, #c08a2c 60%, #6a4310); }
.fbd-door-l .fbd-knob { right: 5px; } .fbd-door-r .fbd-knob { left: 5px; }
.fbd-plate {
  position: absolute; left: 50%; top: 32%; translate: -50% -50%; z-index: 2; pointer-events: none;
  display: grid; place-items: center; width: calc(var(--w, 150px) * .36); aspect-ratio: 1; border-radius: 50%;
  font-family: var(--font-display); font-weight: 700; font-size: calc(var(--w, 150px) * .19); line-height: 1; color: #3a2208;
  background: radial-gradient(circle at 35% 30%, #fff1c4, #e5b454 55%, #8a5a14);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--leaf) 80%, black), 0 0 0 5px color-mix(in srgb, var(--berry) 70%, transparent), 0 4px 8px rgba(0, 0, 0, .5);
  transition: opacity .5s .3s, scale .6s .2s;
}
.fbd-advent[data-open="true"] .fbd-plate { opacity: 0; scale: .4; }
.fbd-leak { /* the crack of light between the doors as the hour nears */
  position: absolute; left: 50%; top: 0; bottom: 0; width: calc(2px + var(--p, 0) * 6px); translate: -50% 0; z-index: 1;
  background: linear-gradient(180deg, transparent, var(--fbd-behind-a), transparent); filter: blur(1.5px);
  opacity: calc(var(--p, 0) * var(--p, 0)); animation: fbd-leak 2.8s ease-in-out infinite;
}
.fbd-advent[data-open="true"] .fbd-leak { display: none; }

/* ── the candle on the sill ── */
.fbd-sill { position: absolute; left: -6px; right: -6px; bottom: 30%; height: 9px; border-radius: 3px; background: linear-gradient(var(--fbd-wood-a), var(--fbd-wood-c)); box-shadow: 0 3px 5px rgba(0, 0, 0, .4); z-index: 3; }
.fbd-candle-slot { position: absolute; left: 50%; bottom: calc(30% + 9px); translate: -50% 0; width: 26%; height: 52%; z-index: 4; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; pointer-events: none; }
.fbd-wax {
  position: relative; width: 100%; height: calc(14% + var(--left, 1) * 86%); border-radius: 5px 5px 2px 2px;
  background: linear-gradient(90deg, var(--fbd-wax-c), var(--fbd-wax-a) 35%, var(--fbd-wax-b) 70%, var(--fbd-wax-c));
  box-shadow: inset 0 3px 4px rgba(255, 255, 255, .35), 0 0 18px -2px color-mix(in srgb, var(--fbd-f2) 50%, transparent);
  transition: height 1.2s ease;
}
.fbd-wax::before { /* the hour bands of an advent candle */
  content: ''; position: absolute; inset: 0; border-radius: inherit; opacity: .45;
  background: repeating-linear-gradient(0deg, transparent 0 calc(100% / var(--bands, 6) - 1px), color-mix(in srgb, var(--berry) 80%, transparent) calc(100% / var(--bands, 6) - 1px) calc(100% / var(--bands, 6)));
}
.fbd-drip { position: absolute; top: 0; width: 5px; border-radius: 0 0 4px 4px; background: var(--fbd-wax-a); transform-origin: top; animation: fbd-drip 9s ease-in infinite; }
.fbd-wick { width: 2px; height: 7px; background: #2a1606; border-radius: 1px; margin-bottom: -1px; }
.fbd-flame {
  position: relative; width: 12px; height: 22px; margin-bottom: 1px; border-radius: 50% 50% 45% 45% / 62% 62% 38% 38%;
  background: radial-gradient(ellipse at 50% 78%, var(--fbd-f1) 0 22%, var(--fbd-f2) 48%, var(--fbd-f3) 78%, transparent 82%);
  transform-origin: 50% 90%; animation: fbd-flame 1.6s ease-in-out infinite; filter: drop-shadow(0 0 6px var(--fbd-f2));
}
.fbd-halo { position: absolute; left: 50%; bottom: 40%; width: 360%; aspect-ratio: 1; translate: -50% 50%; border-radius: 50%; background: radial-gradient(circle, color-mix(in srgb, var(--fbd-f2) 35%, transparent), transparent 68%); animation: fbd-halo 3s ease-in-out infinite; z-index: -1; }
.fbd-smoke { width: 6px; height: 6px; border-radius: 50%; background: rgba(220, 220, 230, .5); animation: fbd-smoke 2.4s ease-out infinite; }

/* ── card bits ── */
.fbd-veil { background: radial-gradient(ellipse at 50% 40%, color-mix(in srgb, var(--fbd-veil) 55%, transparent), var(--fbd-veil)); animation: fbd-veil-in .4s ease both; }
.fbd-rise { animation: fbd-in .5s cubic-bezier(.2, .9, .2, 1) both; }
.fbd-note { animation: fbd-pin .6s cubic-bezier(.2, 1.3, .4, 1) both; rotate: var(--r, -1.5deg); }
.fbd-glint { animation: fbd-glint 5s ease-in-out infinite; }
.fbd-unroll { animation: fbd-curtain .9s cubic-bezier(.3, .9, .3, 1) both; }
.fbd-dot { width: 9px; height: 9px; border-radius: 50%; flex-shrink: 0; box-shadow: 0 0 0 2px color-mix(in srgb, var(--paper-ink) 25%, transparent); }
.fbd-dot[data-on="true"] { box-shadow: 0 0 0 2px var(--glow), 0 0 10px 1px var(--glow); }

/* ── the bonfire bell ── */
@keyframes fbd-ring { 0%, 100% { rotate: 0deg; } 15% { rotate: 22deg; } 35% { rotate: -18deg; } 55% { rotate: 11deg; } 75% { rotate: -6deg; } }
@keyframes fbd-ember { 0% { translate: 0 0; opacity: 1; scale: 1; } 100% { translate: var(--ex, 0) -38px; opacity: 0; scale: .4; } }
.fbd-bell { display: inline-block; transform-origin: 50% 8%; }
.fbd-bell[data-ring="true"] { animation: fbd-ring .9s ease-out; }
.fbd-bell-dot { width: 7px; height: 7px; border-radius: 50%; background: color-mix(in srgb, var(--frame-text, #fff) 25%, transparent); transition: background .4s, box-shadow .4s; }
.fbd-bell-dot[data-on="true"] { background: var(--fbd-f2); box-shadow: 0 0 8px 1px var(--fbd-f2); }
.fbd-ember { position: absolute; left: 50%; top: 20%; width: 5px; height: 5px; border-radius: 50%; background: var(--fbd-f2); box-shadow: 0 0 6px var(--fbd-f3); pointer-events: none; animation: fbd-ember 1.1s ease-out both; }

/* ── "While you slept…": pages flutter down onto a little stack ── */
@keyframes fbd-flutter { 0% { opacity: 0; translate: 18px -26px; rotate: 7deg; } 60% { opacity: 1; translate: -3px 3px; rotate: -1.5deg; } 100% { opacity: 1; translate: 0 0; rotate: var(--r, -.6deg); } }
.fbd-page { animation: fbd-flutter .8s cubic-bezier(.2, .9, .3, 1) both; rotate: var(--r, -.6deg); background: color-mix(in srgb, var(--paper-2, #f6ecd6) 70%, white); box-shadow: 0 2px 0 color-mix(in srgb, var(--paper-edge, #c9b48a) 70%, transparent), 0 6px 14px -6px rgba(0, 0, 0, .35); }

/* ── the welcome garland ── */
@keyframes fbd-swing-in { 0% { translate: 0 -120%; rotate: -14deg; } 55% { translate: 0 6%; rotate: 8deg; } 80% { rotate: -4deg; } 100% { translate: 0 0; rotate: 0deg; } }
.fbd-swing-in { transform-origin: 50% 0; animation: fbd-swing-in 1.1s cubic-bezier(.2, .9, .3, 1) both; }
}
`

export function DailyStyles() {
  return (
    <style href="frostbound-daily" precedence="default">
      {CSS}
    </style>
  )
}
