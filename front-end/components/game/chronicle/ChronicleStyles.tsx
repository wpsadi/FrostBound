/**
 * Storybook styles (scoped `cb-` classes). Mood via <main class="cb-root" data-mood="cosy|spooky">.
 * - screen: a bound book of parchment pages on the tale's sky, pages stacked with a soft edge
 * - print: an A5 booklet — the cover fills page one, every chapter starts a new page, folios at the foot
 * - reduced motion (OS setting or the game's data-motion="reduce"): every animation stops
 * - phone landscape (`phone-l`): plates sit beside the prose, the toolbar shrinks
 * No backdrop-filter anywhere.
 */
const CSS = `
.cb-root[data-mood="cosy"] {
  --cb-paper: #fbf3e2; --cb-paper-2: #f1e0bf; --cb-ink: #3b2415; --cb-soft: #7a5a40; --cb-accent: #b3363f;
  --cb-gild: #b8862f; --cb-gild-hi: #f3d58b; --cb-leaf: #2f6b4f; --cb-edge: #d9c29a; --cb-plate-frame: #8a5a2b; --cb-print: #fbf6ea;
}
.cb-root[data-mood="spooky"] {
  --cb-paper: #efebf8; --cb-paper-2: #d8d0ec; --cb-ink: #221a3a; --cb-soft: #5d5480; --cb-accent: #6b56b8;
  --cb-gild: #4f9e93; --cb-gild-hi: #b9f3ea; --cb-leaf: #2f4f5b; --cb-edge: #b9b0d6; --cb-plate-frame: #3a2f63; --cb-print: #f3f0f9;
}
.cb-root { color: var(--cb-ink); }

.cb-book {
  position: relative; color: var(--cb-ink);
  background:
    radial-gradient(ellipse at 50% -10%, rgba(255,255,255,.55), transparent 60%),
    radial-gradient(ellipse at 100% 100%, color-mix(in srgb, var(--cb-paper-2) 80%, transparent), transparent 55%),
    linear-gradient(180deg, var(--cb-paper), var(--cb-paper-2));
  border-radius: 6px 14px 14px 6px;
  box-shadow:
    inset 10px 0 18px -12px rgba(60, 30, 10, .45),
    3px 3px 0 -1px var(--cb-paper-2), 3px 3px 0 0 var(--cb-edge),
    7px 7px 0 -1px var(--cb-paper-2), 7px 7px 0 0 var(--cb-edge),
    0 34px 70px -24px rgba(0, 0, 0, .7);
}
.cb-root[data-mood="spooky"] .cb-book { box-shadow: inset 10px 0 18px -12px rgba(20, 10, 50, .5), 3px 3px 0 -1px var(--cb-paper-2), 3px 3px 0 0 var(--cb-edge), 7px 7px 0 -1px var(--cb-paper-2), 7px 7px 0 0 var(--cb-edge), 0 34px 70px -24px rgba(0,0,0,.85), 0 0 60px -20px rgba(143, 245, 224, .35); }

.cb-page { position: relative; padding-block: 2.75rem; }
.cb-page + .cb-page { border-top: 1px dashed color-mix(in srgb, var(--cb-soft) 35%, transparent); }
.cb-folio { display: none; }

.cb-kicker { font-size: .7rem; font-weight: 700; letter-spacing: .35em; text-transform: uppercase; color: var(--cb-soft); }
.cb-h2 { font-family: var(--font-display); font-size: clamp(1.6rem, 4.6vw, 2.3rem); line-height: 1.05; text-align: center; }
.cb-gild { color: var(--cb-gild); }
.cb-flourish { display: flex; align-items: center; gap: .6rem; color: var(--cb-gild); font-size: 1rem; }
.cb-flourish::before, .cb-flourish::after { content: ""; flex: 1; height: 1px; background: linear-gradient(90deg, transparent, currentColor, transparent); }

/* the cover */
.cb-cover { text-align: center; padding-top: 2rem; }
.cb-cover-frame { position: relative; border: 2px solid var(--cb-gild); outline: 1px solid var(--cb-gild); outline-offset: 5px; border-radius: 10px; padding: 2rem 1.25rem 1.75rem; }
.cb-cover-frame::before, .cb-cover-frame::after { content: "❦"; position: absolute; color: var(--cb-gild); font-size: 1.4rem; line-height: 1; background: var(--cb-paper); padding: 0 .4rem; }
.cb-cover-frame::before { top: -.8rem; left: 50%; translate: -50% 0; }
.cb-cover-frame::after { bottom: -.8rem; left: 50%; translate: -50% 0; rotate: 180deg; }
.cb-title { font-family: var(--font-display); font-size: clamp(2.3rem, 7vw, 3.8rem); line-height: 1; letter-spacing: -.01em;
  background: linear-gradient(180deg, var(--cb-ink) 30%, color-mix(in srgb, var(--cb-gild) 70%, var(--cb-ink)));
  -webkit-background-clip: text; background-clip: text; color: transparent; }
.cb-stats-ribbon { display: inline-flex; align-items: center; gap: .5rem; padding: .4rem 1.25rem; color: #fff8ea; font-weight: 700; font-size: .85rem; letter-spacing: .06em;
  background: var(--cb-accent); clip-path: polygon(0 0, 100% 0, calc(100% - 10px) 50%, 100% 100%, 0 100%, 10px 50%); }
.cb-seal { display: grid; place-items: center; width: 4.2rem; height: 4.2rem; border-radius: 50%; font-size: 1.8rem; color: #fff3cf;
  background: radial-gradient(circle at 35% 30%, color-mix(in srgb, var(--cb-accent) 60%, white), var(--cb-accent) 55%, color-mix(in srgb, var(--cb-accent) 60%, black));
  box-shadow: inset 0 -3px 6px rgba(0,0,0,.35), 0 3px 0 color-mix(in srgb, var(--cb-accent) 50%, black); rotate: -8deg; }
.cb-friend { display: flex; flex-direction: column; align-items: center; gap: .25rem; }

/* illustrated plates: an arched window with a gilt double frame */
.cb-plate { position: relative; overflow: hidden; aspect-ratio: 400 / 190; border-radius: 48% 48% 10px 10px / 34% 34% 10px 10px;
  box-shadow: 0 0 0 3px var(--cb-paper), 0 0 0 5px var(--cb-gild), 0 10px 22px -12px rgba(0,0,0,.6); background: var(--cb-paper-2); }
.cb-plate-svg { display: block; width: 100%; height: 100%; }
.cb-plate-cap { font-family: var(--font-display); font-style: italic; font-size: .9rem; color: var(--cb-soft); text-align: center; margin-top: .6rem; }

/* chapter prose with a drop cap */
.cb-prose { font-family: var(--font-display); font-size: 1.12rem; line-height: 1.7; white-space: pre-line; }
.cb-prose::first-letter { float: left; font-size: 3.4em; line-height: .82; padding: .08em .12em 0 0; margin-top: .06em; color: var(--cb-accent); text-shadow: 1px 1px 0 var(--cb-gild-hi); }

/* who lit what */
.cb-station { display: grid; grid-template-columns: 1.6rem 1fr; gap: .1rem .5rem; align-items: baseline; }
.cb-station[data-status="failed"] { opacity: .65; }
.cb-mark { font-size: 1rem; color: var(--cb-gild); text-align: center; }

/* the bonfire ballot */
.cb-ballot { border: 1px solid color-mix(in srgb, var(--cb-soft) 40%, transparent); border-radius: 10px; padding: .85rem 1rem; background: color-mix(in srgb, var(--cb-paper) 70%, white); }
.cb-bar { height: .5rem; border-radius: 99px; background: color-mix(in srgb, var(--cb-soft) 18%, transparent); overflow: hidden; }
.cb-bar > i { display: block; height: 100%; border-radius: inherit; background: var(--cb-soft); }
.cb-bar[data-chosen="true"] > i { background: linear-gradient(90deg, var(--cb-accent), var(--cb-gild)); }

/* margin notes: handwritten scraps, slightly askew */
.cb-note { position: relative; font-family: var(--font-display); font-style: italic; font-size: .95rem; padding: .55rem .8rem .55rem 2rem; border-radius: 3px;
  background: color-mix(in srgb, #fff8d6 75%, var(--cb-paper)); box-shadow: 0 1px 0 var(--cb-edge), 0 6px 10px -8px rgba(0,0,0,.45); }
.cb-root[data-mood="spooky"] .cb-note { background: color-mix(in srgb, #e9fff9 60%, var(--cb-paper)); }
.cb-note::before { content: "✎"; position: absolute; left: .65rem; top: .5rem; color: var(--cb-accent); font-style: normal; }
.cb-note:nth-child(odd) { rotate: -.6deg; } .cb-note:nth-child(even) { rotate: .5deg; }

/* the tally */
.cb-num { font-family: var(--font-display); font-size: 2.2rem; line-height: 1; color: var(--cb-accent); }
.cb-tile { text-align: center; padding: .9rem .5rem .7rem; border-radius: 12px; border: 1px solid color-mix(in srgb, var(--cb-gild) 50%, transparent); background: color-mix(in srgb, var(--cb-paper) 60%, white); }
.cb-award { display: grid; grid-template-columns: 2.4rem 1fr; gap: .1rem .75rem; align-items: center; padding: .6rem .2rem; border-bottom: 1px dotted color-mix(in srgb, var(--cb-soft) 40%, transparent); }
.cb-award-icon { display: grid; place-items: center; width: 2.4rem; height: 2.4rem; border-radius: 50%; font-size: 1.15rem; background: color-mix(in srgb, var(--cb-gild) 22%, transparent); }

.cb-orn-card { break-inside: avoid; border-radius: 10px; padding: .9rem 1rem; background: color-mix(in srgb, var(--cb-paper) 55%, white); border: 1px solid color-mix(in srgb, var(--cb-edge) 80%, transparent); }
.cb-orn-card[data-me="true"] { border-color: var(--cb-gild); box-shadow: 0 0 0 2px color-mix(in srgb, var(--cb-gild) 35%, transparent); }

.cb-closing { font-family: var(--font-display); font-size: clamp(1.25rem, 3.4vw, 1.6rem); line-height: 1.45; text-align: center; font-style: italic; }
.cb-closing::before { content: "“"; display: block; font-size: 3.5rem; line-height: .6; color: var(--cb-gild); font-style: normal; }
.cb-the-end { font-family: var(--font-display); font-size: 2rem; letter-spacing: .1em; text-align: center; color: var(--cb-accent); }

.cb-toolbar { position: sticky; top: .5rem; z-index: 20; }
.cb-toolbar > * { box-shadow: 0 6px 14px -8px rgba(0,0,0,.6); }

/* motion */
@keyframes cb-fall { from { transform: translate(0, -190px); } to { transform: translate(8px, 190px); } }
@keyframes cb-flicker { 0%, 100% { opacity: .2; } 45% { opacity: .32; } 55% { opacity: .14; } 70% { opacity: .28; } }
@keyframes cb-twinkle { 0%, 100% { opacity: 1; } 50% { opacity: .35; } }
@keyframes cb-smoke { from { transform: translate(0, 0); opacity: .5; } to { transform: translate(6px, -14px); opacity: 0; } }
@keyframes cb-bob { 0%, 100% { transform: translate(0, 0); } 50% { transform: translate(0, -4px); } }
@keyframes cb-ghost { 0%, 100% { transform: translate(0, 0); } 50% { transform: translate(10px, -6px); } }
@keyframes cb-drift { 0%, 100% { transform: translate(0, 0); } 50% { transform: translate(-24px, 0); } }
@keyframes cb-aurora { 0%, 100% { opacity: .85; transform: translate(0, 0); } 50% { opacity: .55; transform: translate(-12px, 3px); } }
@keyframes cb-rise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
.cb-fall { animation: cb-fall 8s linear infinite; }
.cb-flicker { animation: cb-flicker 2.6s ease-in-out infinite; }
.cb-twinkle { animation: cb-twinkle 1.8s ease-in-out infinite; }
.cb-smoke { animation: cb-smoke 3.9s ease-out infinite; }
.cb-bob { animation: cb-bob 2.4s ease-in-out infinite; }
.cb-ghost { animation: cb-ghost 6s ease-in-out infinite; }
.cb-drift { animation: cb-drift 14s ease-in-out infinite; }
.cb-aurora { animation: cb-aurora 9s ease-in-out infinite; }
.cb-rise { animation: cb-rise .7s cubic-bezier(.2,.9,.2,1) both; }

@media (prefers-reduced-motion: reduce) {
  .cb-anim, .cb-rise, .cb-root .ks-swing { animation: none !important; }
  .cb-fall { display: none; }
}
:root[data-motion="reduce"] .cb-anim, :root[data-motion="reduce"] .cb-rise, :root[data-motion="reduce"] .cb-root .ks-swing { animation: none !important; }
:root[data-motion="reduce"] .cb-fall, :root[data-motion="reduce"] .cb-root .ks-flake { display: none; }

/* phone held sideways: plates beside the prose, a slimmer toolbar */
@media (pointer: coarse) and (orientation: landscape) and (max-height: 500px) {
  .cb-page { padding-block: 1.5rem; }
  .cb-dayhead { display: grid; grid-template-columns: minmax(0, 15rem) 1fr; gap: 1.25rem; align-items: center; text-align: left; }
  .cb-dayhead .cb-h2, .cb-dayhead .cb-kicker { text-align: left; }
  .cb-toolbar { position: static; }
  .cb-title { font-size: 2.2rem; }
}

@media print {
  @page { size: A5; margin: 12mm 11mm 14mm; @bottom-center { content: "— " counter(page) " —"; font-family: Georgia, serif; font-size: 9pt; color: #8a7a68; } }
  @page :first { @bottom-center { content: none; } }
  html, body { background: #fbf6ea !important; }
  :root:has(.cb-root[data-mood="spooky"]), :root:has(.cb-root[data-mood="spooky"]) body { background: #f3f0f9 !important; }
  html, body, .cb-root { height: auto !important; min-height: 0 !important; overflow: visible !important; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .cb-noprint { display: none !important; }
  .cb-root { background: none !important; padding: 0 !important; }
  .cb-book { background: none !important; box-shadow: none !important; max-width: none !important; padding: 0 !important; border-radius: 0 !important; }
  .cb-page { padding-block: 0 !important; border-top: 0 !important; break-before: page; }
  .cb-page.cb-cover { break-before: auto; min-height: 178mm; display: flex; flex-direction: column; justify-content: center; padding-top: 0; }
  .cb-cover-frame { min-height: 170mm; display: flex; flex-direction: column; justify-content: center; }
  .cb-cover-frame::before, .cb-cover-frame::after { background: var(--cb-print); }
  .cb-plate { break-inside: avoid; }
  .cb-ballot, .cb-note, .cb-tile, .cb-award, .cb-station { break-inside: avoid; }
  .cb-prose { font-size: 11pt; line-height: 1.55; orphans: 3; widows: 3; }
  .cb-anim, .cb-rise, .ks-swing, .ks-light, .ks-garland, .ks-star-body, .ks-rays { animation: none !important; }
  .cb-fall { display: none; }
  .cb-root a[href]::after { content: none !important; }
}
`

export function ChronicleStyles() {
  return <style dangerouslySetInnerHTML={{ __html: CSS }} />
}
