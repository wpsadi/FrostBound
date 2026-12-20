/**
 * Scoped styles for the companion UI (prefix `fbc-`): pet idles, the two big choice cards, the
 * secret code mask, the nudge card and the pet card. Hoisted + deduped via React 19 <style href precedence>.
 * Reduced motion: globals.css collapses every animation to its end state, so every resting pose here is the
 * element's base style.
 */
const CSS = `
@layer components {
:root { --log-companion: #fdc99a; }
:root[data-theme="spooky"] { --log-companion: #c8f3ea; }

@keyframes fbc-bob { 0%, 100% { translate: 0 0; } 50% { translate: 0 1.6px; } }
@keyframes fbc-blink { 0%, 92%, 100% { scale: 1 1; } 95% { scale: 1 .1; } }
@keyframes fbc-wag { 0%, 100% { rotate: -9deg; } 50% { rotate: 12deg; } }
@keyframes fbc-ear { 0%, 80%, 100% { rotate: 0deg; } 86% { rotate: -8deg; } 92% { rotate: 4deg; } }
@keyframes fbc-snow { from { translate: 0 -6px; } to { translate: 0 10px; } }
@keyframes fbc-think { 0%, 100% { opacity: .4; } 50% { opacity: 1; } }
@keyframes fbc-z { 0% { translate: 0 4px; opacity: 0; } 40% { opacity: 1; } 100% { translate: 6px -8px; opacity: 0; } }
@keyframes fbc-tongue { 0%, 100% { scale: 1 1; } 50% { scale: 1 1.25; } }
@keyframes fbc-glow { 0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--fbc-accent) 0%, transparent), inset 0 0 0 2px color-mix(in srgb, var(--fbc-accent) 45%, transparent); }
  50% { box-shadow: 0 0 22px 2px color-mix(in srgb, var(--fbc-accent) 45%, transparent), inset 0 0 0 2px color-mix(in srgb, var(--fbc-accent) 80%, transparent); } }
@keyframes fbc-in { from { opacity: 0; translate: 0 10px; } to { opacity: 1; translate: 0 0; } }
@keyframes fbc-dot { 0%, 100% { opacity: .35; } 50% { opacity: 1; } }

.fbc-pet { overflow: visible; }
.fbc-pet .fbc-bob { animation: fbc-bob 2.6s ease-in-out infinite; }
.fbc-pet .fbc-blink { transform-box: fill-box; transform-origin: 50% 50%; animation: fbc-blink 4.2s infinite; }
.fbc-pet .fbc-closed { display: none; }
.fbc-pet[data-sleepy] .fbc-blink { display: none; }
.fbc-pet[data-sleepy] .fbc-closed { display: inline; }
.fbc-pet .fbc-wag { transform-box: fill-box; transform-origin: 0% 100%; animation: fbc-wag .5s ease-in-out infinite alternate; }
.fbc-pet[data-sleepy] .fbc-wag { animation-duration: 3s; }
.fbc-pet .fbc-ear-l, .fbc-pet .fbc-ear-r { transform-box: fill-box; transform-origin: 50% 0%; animation: fbc-ear 5s ease-in-out infinite; }
.fbc-pet .fbc-ear-r { animation-delay: 2.3s; }
.fbc-pet .fbc-snow { animation: fbc-snow 3.4s linear infinite alternate; }
.fbc-pet .fbc-think circle { animation: fbc-think 1.2s ease-in-out infinite; }
.fbc-pet .fbc-think circle:nth-child(2) { animation-delay: .2s; } .fbc-pet .fbc-think circle:nth-child(3) { animation-delay: .4s; }
.fbc-pet .fbc-zzz { animation: fbc-z 2.4s ease-out infinite; }
.fbc-pet .fbc-tongue { transform-box: fill-box; transform-origin: 50% 0; animation: fbc-tongue .5s ease-in-out infinite; }

/* the two big choices */
.fbc-choice {
  --fbc-accent: #e0843a;
  position: relative; display: flex; flex-direction: column; align-items: center; gap: .5rem; padding: 1rem .75rem .9rem;
  border-radius: 20px 16px 22px 18px; text-align: center; cursor: pointer;
  background: color-mix(in srgb, var(--fbc-accent) 12%, var(--well-bg, rgba(10, 18, 30, .55)));
  box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--fbc-accent) 40%, transparent);
  transition: translate .2s, box-shadow .2s, background .2s;
}
.fbc-choice[data-kind="chatgpt"] { --fbc-accent: #7cc7d6; }
.fbc-choice:hover, .fbc-choice:focus-visible { translate: 0 -3px; animation: fbc-glow 1.8s ease-in-out infinite; outline: none; }
.fbc-choice:active { translate: 0 1px; }
.fbc-choice[aria-busy="true"] { opacity: .7; pointer-events: none; }

/* text wordmark in a neutral chip (we deliberately do not use the companies' logos) */
.fbc-wordmark {
  display: inline-block; padding: .18rem .7rem; border-radius: 999px;
  font: 800 .95rem/1.2 var(--font-sans); letter-spacing: .01em; color: #1d1d1f;
  background: #f5f4f0; box-shadow: 0 0 0 1px rgba(0, 0, 0, .15), 0 2px 0 rgba(0, 0, 0, .18);
}

.fbc-prompt {
  position: relative; white-space: pre-wrap; font: 500 12.5px/1.55 ui-monospace, SFMono-Regular, Menlo, monospace;
  max-height: 9.5rem; overflow-y: auto; padding: .7rem .8rem; border-radius: 12px;
}
.fbc-secret { font: 700 15px/1 ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: .18em; }
.fbc-steps { counter-reset: fbc; }
.fbc-steps > li { counter-increment: fbc; display: flex; gap: .5rem; align-items: baseline; }
.fbc-steps > li::before { content: counter(fbc); flex: none; display: grid; place-items: center; width: 1.2rem; height: 1.2rem; border-radius: 50%;
  font: 800 10px/1 var(--font-sans); background: var(--wax, #b8323f); color: var(--wax-text, #fff3e0); translate: 0 -1px; }

.fbc-nudge { animation: fbc-in .5s cubic-bezier(.2, 1.4, .4, 1) both; }
.fbc-live-dot { display: inline-block; width: .5rem; height: .5rem; border-radius: 50%; background: #34d399; box-shadow: 0 0 8px #34d399; animation: fbc-dot 1.6s ease-in-out infinite; }
.fbc-live-dot[data-off] { background: #94a3b8; box-shadow: none; animation: none; }

.fbc-card { animation: fbc-in .35s ease-out both; }

/* pet at work: banner inside a station, status dock in the party panel */
@keyframes fbc-pencil { 0%, 100% { rotate: -14deg; translate: 0 0; } 50% { rotate: 10deg; translate: 3px 1px; } }
@keyframes fbc-paw { 0%, 100% { translate: 0 0; } 50% { translate: 3px -2px; } }
@keyframes fbc-shake { 0%, 100% { translate: 0 0; } 20% { translate: -6px 0; } 40% { translate: 6px 0; } 60% { translate: -4px 0; } 80% { translate: 3px 0; } }
@keyframes fbc-pulse { 0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--fbc-accent) 0%, transparent); } 50% { box-shadow: 0 0 14px 1px color-mix(in srgb, var(--fbc-accent) 55%, transparent); } }
@keyframes fbc-win { 0% { scale: .9; } 40% { scale: 1.06; } 100% { scale: 1; } }
.fbc-work { --fbc-accent: #e0843a; display: flex; align-items: center; gap: .6rem; padding: .35rem .7rem .35rem .4rem; border-radius: 18px 14px 20px 14px;
  background: color-mix(in srgb, var(--fbc-accent) 16%, var(--well-bg, rgba(10, 18, 30, .55)));
  box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--fbc-accent) 55%, transparent); animation: fbc-in .4s cubic-bezier(.2, 1.4, .4, 1) both; }
.fbc-work[data-kind="chatgpt"] { --fbc-accent: #7cc7d6; }
.fbc-work[data-live] { animation: fbc-in .4s cubic-bezier(.2, 1.4, .4, 1) both, fbc-pulse 1.8s ease-in-out .4s infinite; }
.fbc-work[data-tone="good"] { --fbc-accent: #34d399; animation: fbc-in .4s both, fbc-win .7s ease-out; }
.fbc-work[data-tone="bad"] { --fbc-accent: #f08a7a; animation: fbc-in .3s both, fbc-shake .5s ease-in-out; }
.fbc-dots { display: inline-flex; gap: 3px; align-items: center; vertical-align: middle; margin-left: .3rem; }
.fbc-dots i { width: 5px; height: 5px; border-radius: 50%; background: currentColor; animation: fbc-dot 1.1s ease-in-out infinite; }
.fbc-dots i:nth-child(2) { animation-delay: .18s; } .fbc-dots i:nth-child(3) { animation-delay: .36s; }
.fbc-tool { display: inline-block; transform-origin: 20% 90%; }
.fbc-tool[data-t="pencil"] { animation: fbc-pencil .6s ease-in-out infinite; }
.fbc-tool[data-t="paw"] { animation: fbc-paw .5s ease-in-out infinite; }
.fbc-bubble { position: relative; margin: .15rem 0 0 2.6rem; padding: .35rem .7rem; border-radius: 14px 14px 14px 4px; font-size: 13px; line-height: 1.35;
  overflow-wrap: anywhere; background: color-mix(in srgb, var(--fbc-accent, #e0843a) 14%, var(--paper, #fff8ea)); color: var(--ink, #3a2415);
  box-shadow: 0 0 0 1.5px color-mix(in srgb, var(--fbc-accent, #e0843a) 60%, transparent); animation: fbc-in .35s cubic-bezier(.2, 1.4, .4, 1) both; }
.fbc-bubble[data-kind="chatgpt"] { --fbc-accent: #7cc7d6; }
.fbc-bubble[data-tone="good"] { --fbc-accent: #34d399; animation: fbc-in .35s both, fbc-win .7s ease-out; }
.fbc-bubble[data-tone="bad"] { --fbc-accent: #f08a7a; animation: fbc-in .3s both, fbc-shake .5s ease-in-out; }
}
`

export function CompanionStyles() {
  return (
    <style href="frostbound-companion" precedence="default">
      {CSS}
    </style>
  )
}
