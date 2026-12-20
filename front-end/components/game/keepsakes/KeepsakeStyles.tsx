/**
 * Styles for the keepsake tree, finale overlay and storybook (scoped `ks-` classes, incl. @media print).
 * Rendered as a <style> tag by whichever keepsake surface is on screen (globals.css belongs to another team).
 */
const CSS = `
@keyframes ks-swing { 0%,100% { rotate: -4deg } 50% { rotate: 4deg } }
@keyframes ks-twinkle { 0%,100% { opacity: .55; filter: none } 50% { opacity: 1; filter: brightness(1.5) drop-shadow(0 0 3px rgba(255,240,200,.9)) } }
@keyframes ks-draw { from { stroke-dashoffset: 260 } to { stroke-dashoffset: 0 } }
@keyframes ks-star-in { 0% { scale: .2; rotate: -160deg; opacity: 0 } 70% { scale: 1.25; rotate: 12deg; opacity: 1 } 100% { scale: 1; rotate: 0deg; opacity: 1 } }
@keyframes ks-rays { to { rotate: 360deg } }
@keyframes ks-flake { from { translate: 0 -10vh } to { translate: var(--drift, 20px) 110vh } }
@keyframes ks-bob { 0%,100% { translate: 0 0 } 40% { translate: 0 -7px } }
@keyframes ks-rise { from { opacity: 0; translate: 0 14px } to { opacity: 1; translate: 0 0 } }
@keyframes ks-caption { from { opacity: 0; scale: .9 } to { opacity: 1; scale: 1 } }

@keyframes ks-name-twinkle { 0%,100% { opacity: .62; text-shadow: 0 0 2px rgba(0,0,0,.7) } 50% { opacity: 1; text-shadow: 0 0 2px rgba(0,0,0,.7), 0 0 7px var(--glow) } }
.ks-tree { container-type: inline-size; }
/* the friend's name under their bauble: only when the tree is big enough to read it */
.ks-name { display: none; position: absolute; left: 50%; top: 100%; translate: -50% -4%; white-space: nowrap; max-width: 9em; overflow: hidden; text-overflow: ellipsis; font: 700 8.5px/1.1 var(--font-display, serif); color: #fff8e6; pointer-events: none; }
@container (min-width: 230px) { .ks-lit .ks-name, .ks-name { display: block; } }
.ks-lit .ks-name { animation: ks-name-twinkle 2.6s ease-in-out infinite; }
.ks-swing { transform-origin: 50% 4%; animation: ks-swing 3.2s ease-in-out infinite; }
.ks-light { opacity: .35; transition: opacity .6s; }
.ks-lit .ks-light { animation: ks-twinkle 1.7s ease-in-out infinite; }
.ks-garland { stroke-dashoffset: 0; animation: ks-draw 1.6s ease-out both; }
.ks-glow { opacity: 0; transition: opacity 1.2s ease; }
.ks-lit .ks-glow { opacity: .55; }
.ks-star .ks-star-body, .ks-star .ks-rays { opacity: 0; transform-box: fill-box; transform-origin: center; }
.ks-star .ks-star-ghost { opacity: .45; }
.ks-lit .ks-star .ks-star-ghost { opacity: 0; }
.ks-lit .ks-star .ks-star-body { opacity: 1; animation: ks-star-in .9s cubic-bezier(.2,1.5,.4,1) both; filter: drop-shadow(0 0 8px var(--glow)); }
.ks-lit .ks-star .ks-rays { opacity: 1; animation: ks-rays 24s linear infinite; }
.ks-bob { animation: ks-bob .6s ease-out; }
.ks-rise { animation: ks-rise .6s cubic-bezier(.2,.9,.2,1) both; }
.ks-caption { animation: ks-caption .35s cubic-bezier(.2,1.5,.4,1) both; }
.ks-flake { position: absolute; top: 0; color: #fff; opacity: .7; pointer-events: none; animation: ks-flake linear infinite; text-shadow: 0 0 6px rgba(255,255,255,.6); }
:root[data-theme="spooky"] .ks-flake { color: #cfc6ff; opacity: .45; }

/* finale layout */
.ks-tree-tree { height: min(calc(100svh - 9.5rem), 560px); }
.ks-tree-story { height: min(40svh, 300px); }
@media (orientation: landscape) { .ks-tree-story { height: min(calc(100svh - 3.5rem), 520px); } }
.ks-panel-scroll { max-height: none; }
@media (orientation: landscape) { .ks-panel-scroll { max-height: calc(100svh - 2.5rem); overflow-y: auto; overscroll-behavior: contain; } }

/* gift tag with a string */
.ks-gifttag { position: relative; padding-left: 1.6rem; }
.ks-gifttag::after { content: ""; position: absolute; left: -14px; top: 50%; width: 18px; height: 1.5px; background: var(--rim); rotate: -14deg; opacity: .8; }

/* the storybook */
.ks-book .ks-chapter { break-inside: avoid-page; }
.ks-orn-card { break-inside: avoid; }
.ks-cover-title { font-size: clamp(2.2rem, 6vw, 3.6rem); line-height: 1.02; }

@media (prefers-reduced-motion: reduce) {
  .ks-swing, .ks-lit .ks-name, .ks-lit .ks-light, .ks-garland, .ks-lit .ks-star .ks-star-body, .ks-lit .ks-star .ks-rays, .ks-bob, .ks-rise, .ks-caption { animation: none !important; }
  .ks-flake { display: none; }
}

@media print {
  @page { size: A5; margin: 12mm 11mm; }
  html, body { background: #fff !important; }
  html, body, .ks-book { height: auto !important; min-height: 0 !important; overflow: visible !important; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .ks-noprint { display: none !important; }
  .ks-book { background: none !important; padding: 0 !important; }
  .ks-book article { box-shadow: none !important; max-width: none !important; padding: 0 !important; background: none !important; border-radius: 0 !important; }
  .ks-book article::after { display: none !important; }
  .ks-book .ks-cover { min-height: 180mm; break-after: page; display: flex; flex-direction: column; justify-content: center; }
  .ks-book .ks-chapter { break-before: page; }
  .ks-book .ks-chapter:first-of-type { break-before: auto; }
  .ks-book .ks-gallery, .ks-book .ks-cast, .ks-book .ks-ending { break-before: page; }
  .ks-swing, .ks-light, .ks-garland, .ks-star-body, .ks-rays { animation: none !important; }
  .ks-book p { orphans: 3; widows: 3; }
  .ks-book a[href]::after { content: none !important; }
}
`

export function KeepsakeStyles() {
  return <style dangerouslySetInnerHTML={{ __html: CSS }} />
}
