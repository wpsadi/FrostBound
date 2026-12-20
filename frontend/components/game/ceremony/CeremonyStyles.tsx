/**
 * Scoped styles for the evening ceremony (prefix `fbc-`): the bonfire, the friends' lanterns, the flying
 * vote-sparks, the reveal flare, the day keepsake and the page turn. Rendered as a React 19 hoisted
 * <style href precedence>, so it is deduped however many ceremony pieces mount it.
 * Reduced motion is handled by the global rules in globals.css (animations collapse to their end state)
 * plus JS checks (prefersReducedMotion) that skip the sparks / ember storms entirely.
 */
const CSS = `
@layer components {
:root { --fbc-f1: #fff6c8; --fbc-f2: #ffb13b; --fbc-f3: #e2491b; --fbc-smoke: rgba(255, 214, 160, .08); --fbc-night: rgba(4, 3, 8, .9); --fbc-warm: rgba(36, 16, 4, .5); }
:root[data-theme="spooky"] { --fbc-f1: #eafffb; --fbc-f2: #5fe3cf; --fbc-f3: #5b3fb8; --fbc-smoke: rgba(190, 170, 255, .08); --fbc-night: rgba(3, 4, 12, .92); --fbc-warm: rgba(12, 22, 30, .55); }

@keyframes fbc-lick { 0%, 100% { scale: 1 1; } 30% { scale: .92 1.1; } 55% { scale: 1.06 .94; } 80% { scale: .97 1.05; } }
@keyframes fbc-breathe { 0%, 100% { opacity: .75; scale: 1; } 50% { opacity: 1; scale: 1.06; } }
@keyframes fbc-ember { 0% { translate: 0 0; opacity: 0; scale: 1; } 12% { opacity: 1; } 100% { translate: var(--dx, 10px) calc(-1 * var(--rise, 120px)); opacity: 0; scale: .3; } }
@keyframes fbc-sway { 0%, 100% { rotate: -3deg; } 50% { rotate: 3deg; } }
@keyframes fbc-catch { 0% { scale: .6; filter: brightness(2.4); } 45% { scale: 1.25; } 100% { scale: 1; filter: none; } }
@keyframes fbc-wait { 0%, 100% { box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--glow) 25%, transparent); } 50% { box-shadow: inset 0 0 0 1.5px var(--glow), 0 0 14px -2px var(--glow); } }
@keyframes fbc-fly {
  0% { left: var(--x0); top: var(--y0); opacity: 0; scale: .3; }
  12% { opacity: 1; scale: 1.1; }
  50% { left: calc((var(--x0) + var(--x1)) / 2); top: var(--ym); }
  100% { left: var(--x1); top: var(--y1); opacity: .95; scale: .55; }
}
@keyframes fbc-bump { 0% { scale: 1; } 35% { scale: 1.07; } 100% { scale: 1; } }
@keyframes fbc-veil-in { from { opacity: 0; } }
@keyframes fbc-flash { 0% { opacity: 0; scale: .4; } 18% { opacity: .95; } 100% { opacity: 0; scale: 2.6; } }
@keyframes fbc-win { 0% { scale: 1; } 30% { scale: 1.16; } 60% { scale: 1.06; } 100% { scale: 1.09; } }
@keyframes fbc-halo { 0%, 100% { box-shadow: 0 0 0 3px var(--hue), 0 0 26px 6px color-mix(in srgb, var(--hue) 70%, transparent), 0 18px 40px -12px rgba(0,0,0,.8); } 50% { box-shadow: 0 0 0 3px var(--hue), 0 0 46px 14px color-mix(in srgb, var(--hue) 80%, transparent), 0 18px 40px -12px rgba(0,0,0,.8); } }
@keyframes fbc-rise { from { opacity: 0; translate: 0 14px; } to { opacity: 1; translate: 0 0; } }
@keyframes fbc-drop { 0% { opacity: 0; translate: 0 -40px; rotate: -6deg; scale: .9; } 60% { opacity: 1; rotate: 1.5deg; scale: 1.02; } 100% { opacity: 1; translate: 0 0; rotate: -.6deg; scale: 1; } }
@keyframes fbc-stamp { 0% { opacity: 0; scale: 2.4; rotate: -24deg; } 60% { opacity: 1; scale: .9; } 100% { opacity: 1; scale: 1; rotate: var(--r, -8deg); } }
@keyframes fbc-turn { 0% { transform: rotateY(0deg); } 100% { transform: rotateY(-178deg); } }
@keyframes fbc-shade { 0% { opacity: 0; } 50% { opacity: .55; } 100% { opacity: 0; } }
@keyframes fbc-dawn { from { opacity: 0; translate: 0 30%; } to { opacity: 1; translate: 0 0; } }
@keyframes fbc-beat { 0%, 100% { scale: 1; } 12% { scale: 1.08; } 24% { scale: 1; } 36% { scale: 1.05; } }
@keyframes fbc-twinkle { 0%, 100% { opacity: .25; } 50% { opacity: 1; } }

/* ── bonfire ── */
.fbc-fire { position: relative; width: var(--fs, 120px); aspect-ratio: 1; pointer-events: none; transition: scale .9s cubic-bezier(.2,1.4,.4,1), filter .9s; }
.fbc-fire[data-dim="true"] { scale: .82; filter: brightness(.65) saturate(.8); }
.fbc-fire[data-flare="true"] { scale: 1.35; filter: brightness(1.25); }
.fbc-glow { position: absolute; inset: -70%; border-radius: 50%; background: radial-gradient(circle, color-mix(in srgb, var(--fbc-f2) 50%, transparent) 0, color-mix(in srgb, var(--fbc-f3) 18%, transparent) 35%, transparent 62%); animation: fbc-breathe 2.6s ease-in-out infinite; }
.fbc-flame { position: absolute; left: 50%; bottom: 22%; width: 46%; height: 70%; translate: -50% 0; transform-origin: 50% 100%; animation: fbc-lick 1.1s ease-in-out infinite; }
.fbc-flame::before { content: ""; position: absolute; left: 0; right: 0; bottom: 0; aspect-ratio: 1; border-radius: 50% 0 50% 50%; rotate: -45deg; background: radial-gradient(circle at 62% 38%, var(--fbc-f1) 0, var(--fbc-f2) 38%, var(--fbc-f3) 72%, transparent 100%); box-shadow: 0 0 calc(var(--fs, 120px) * .18) color-mix(in srgb, var(--fbc-f2) 70%, transparent); }
.fbc-flame[data-k="l"] { left: 33%; width: 30%; height: 48%; animation-duration: .9s; animation-delay: -.3s; opacity: .9; }
.fbc-flame[data-k="r"] { left: 67%; width: 32%; height: 52%; animation-duration: 1.3s; animation-delay: -.6s; opacity: .9; }
.fbc-flame[data-k="core"] { width: 22%; height: 38%; bottom: 23%; animation-duration: .7s; }
.fbc-flame[data-k="core"]::before { background: radial-gradient(circle at 60% 40%, #fff 0, var(--fbc-f1) 55%, transparent 100%); box-shadow: none; }
.fbc-log { position: absolute; left: 50%; bottom: 14%; width: 74%; height: 12%; margin-left: -37%; border-radius: 999px; background: linear-gradient(180deg, #7a4a2a, #3b2010 70%); box-shadow: inset 0 -2px 0 rgba(0,0,0,.35), 0 2px 6px rgba(0,0,0,.5); }
.fbc-log[data-k="a"] { rotate: 14deg; }
.fbc-log[data-k="b"] { rotate: -14deg; }
.fbc-log::after { content: ""; position: absolute; inset: 20% 30%; border-radius: 999px; background: color-mix(in srgb, var(--fbc-f3) 70%, transparent); filter: blur(2px); }
.fbc-stones { position: absolute; left: 6%; right: 6%; bottom: 6%; height: 14%; border-radius: 50%; background: radial-gradient(ellipse, rgba(0,0,0,.45), transparent 70%); }
.fbc-ember { position: absolute; left: var(--x, 50%); bottom: 42%; width: 4px; height: 4px; border-radius: 50%; background: var(--fbc-f1); box-shadow: 0 0 6px 2px var(--fbc-f2); animation: fbc-ember var(--d, 2.4s) ease-out var(--dl, 0s) infinite; }
.fbc-ember[data-once="true"] { animation-iteration-count: 1; animation-fill-mode: both; }

/* ── lantern (one per friend) ── */
.fbc-lantern { --c: #ffd68a; --ls: 30px; position: relative; width: var(--ls); height: calc(var(--ls) * 1.4); transform-origin: 50% -30%; animation: fbc-sway 3.4s ease-in-out var(--sd, 0s) infinite; }
.fbc-lantern::before { content: ""; position: absolute; left: 32%; right: 32%; top: -16%; height: 22%; border: 2px solid #2b1a10; border-bottom: 0; border-radius: 999px 999px 0 0; }
.fbc-l-cap { position: absolute; left: 8%; right: 8%; top: 0; height: 18%; border-radius: 40% 40% 4px 4px; background: linear-gradient(180deg, #4a2e1a, #24140a); }
.fbc-l-glass { position: absolute; left: 14%; right: 14%; top: 17%; bottom: 13%; border-radius: 22%; display: grid; place-items: center; font-weight: 800; font-size: calc(var(--ls) * .38); line-height: 1; color: rgba(255,255,255,.35); background: linear-gradient(180deg, rgba(30,24,32,.9), rgba(12,10,16,.95)); box-shadow: inset 0 0 0 1.5px rgba(255,255,255,.12); transition: background .5s, box-shadow .5s, color .5s; }
.fbc-l-base { position: absolute; left: 4%; right: 4%; bottom: 0; height: 14%; border-radius: 4px 4px 40% 40%; background: linear-gradient(180deg, #3a2414, #1c0f07); }
.fbc-lantern[data-lit="true"] .fbc-l-glass { color: #2a1606; background: radial-gradient(circle at 50% 58%, #fffbe8 0, var(--c) 48%, color-mix(in srgb, var(--c) 55%, #1a0d05) 100%); box-shadow: inset 0 0 0 1.5px rgba(255,255,255,.4), 0 0 calc(var(--ls) * .7) calc(var(--ls) * .12) color-mix(in srgb, var(--c) 75%, transparent); }
.fbc-lantern[data-fresh="true"] .fbc-l-glass { animation: fbc-catch .7s cubic-bezier(.2,1.5,.4,1); }
.fbc-lantern[data-waiting="true"] .fbc-l-glass { animation: fbc-wait 1.4s ease-in-out infinite; }
.fbc-lantern[data-away="true"] { opacity: .45; }
.fbc-name { font-size: 11px; font-weight: 800; line-height: 1.1; white-space: nowrap; max-width: 6.5rem; overflow: hidden; text-overflow: ellipsis; padding: 1px 6px; border-radius: 999px; background: rgba(0,0,0,.45); color: #fff; text-shadow: 0 1px 2px rgba(0,0,0,.6); }
.fbc-name[data-me="true"] { box-shadow: 0 0 0 1.5px var(--glow); }

/* ── reveal stage ── */
.fbc-veil { background: radial-gradient(ellipse at 50% 52%, var(--fbc-warm), var(--fbc-night) 70%); animation: fbc-veil-in .6s ease-out both; }
.fbc-stage { position: relative; container-type: inline-size; aspect-ratio: 1.6; width: min(980px, calc(100vw - 1.5rem), calc((100dvh - 2.5rem) * 1.6)); }
.fbc-at { position: absolute; translate: -50% -50%; }
.fbc-spark { --c: #ffd68a; position: absolute; width: 12px; height: 12px; margin: -6px 0 0 -6px; border-radius: 50%; background: radial-gradient(circle, #fff 0, var(--c) 55%, transparent 72%); box-shadow: 0 0 14px 5px color-mix(in srgb, var(--c) 70%, transparent); pointer-events: none; animation: fbc-fly .8s cubic-bezier(.45,0,.3,1) forwards; }
.fbc-card { --hue: var(--glow); transition: opacity .6s, filter .6s, scale .4s; }
.fbc-card[data-bump="true"] { animation: fbc-bump .35s ease-out; }
.fbc-card[data-win="true"] { animation: fbc-win 1s cubic-bezier(.2,1.4,.4,1) both, fbc-halo 2.4s ease-in-out 1s infinite; z-index: 2; }
.fbc-card[data-lose="true"] { opacity: .42; filter: saturate(.4) brightness(.8); }
.fbc-flash { position: absolute; left: 50%; top: 52%; width: 40%; aspect-ratio: 1; margin: -20% 0 0 -20%; border-radius: 50%; pointer-events: none; background: radial-gradient(circle, color-mix(in srgb, var(--fbc-f1) 90%, transparent), color-mix(in srgb, var(--fbc-f2) 40%, transparent) 40%, transparent 70%); animation: fbc-flash 1.4s ease-out both; }
.fbc-beat { animation: fbc-beat 1.2s ease-in-out infinite; }
.fbc-rise { animation: fbc-rise .6s cubic-bezier(.2,.9,.2,1) both; }
.fbc-tally { display: inline-grid; place-items: center; min-width: 1.6em; height: 1.6em; border-radius: 999px; font-weight: 900; color: #2a1606; background: var(--hue); box-shadow: 0 0 10px -1px var(--hue); }
.fbc-star { position: absolute; width: 2px; height: 2px; border-radius: 50%; background: #fff; animation: fbc-twinkle var(--d, 3s) ease-in-out var(--dl, 0s) infinite; }

/* ── keepsake ── */
.fbc-keepsake { animation: fbc-drop .8s cubic-bezier(.2,1.2,.4,1) both; }
.fbc-stamp { animation: fbc-stamp .55s cubic-bezier(.2,1.4,.4,1) both; rotate: var(--r, -8deg); }
.fbc-postmark { border: 2px dashed color-mix(in srgb, var(--paper-ink) 45%, transparent); border-radius: 12px; }
.fbc-tick { font-variant-numeric: tabular-nums; }

/* ── page turn ── */
.fbc-book { perspective: 1800px; }
.fbc-page { position: absolute; inset: 0; transform-origin: 0% 50%; backface-visibility: hidden; animation: fbc-turn 1.35s cubic-bezier(.62,.04,.3,1) .45s both; }
.fbc-page-shade { position: absolute; inset: 0; pointer-events: none; background: linear-gradient(90deg, rgba(0,0,0,.5), transparent 60%); animation: fbc-shade 1.35s ease-in-out .45s both; }
.fbc-dawn { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(ellipse at 50% 110%, color-mix(in srgb, var(--glow) 55%, transparent), transparent 60%); animation: fbc-dawn 1.6s ease-out .9s both; }
}
`

export function CeremonyStyles() {
  return (
    <style href="frostbound-ceremony" precedence="default">
      {CSS}
    </style>
  )
}
