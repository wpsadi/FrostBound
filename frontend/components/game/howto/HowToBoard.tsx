'use client'
/**
 * "How to play" as an illustrated notice board: eight pinned slips, each ONE line plus a tiny looping
 * SVG/CSS scene (prefix `fbh-`). No walls of text.
 *
 *   <HowToBoard onClose/>        the Modal (HelpPanel in hud/Panels.tsx renders this)
 *   <HowToNoticeBoard/>          the same board inline, for a notice-board panel (lobby, village board…)
 *   openHowTo('vote')            open the board focused on a section (Wick's lessons link here)
 *   WICK_TO_HOWTO[stepId]        Wick's lesson ids → board sections
 *
 * Reduced motion: globals.css collapses every animation to its end state; each scene's base pose is readable.
 */
import { useEffect, useRef } from 'react'
import { create } from 'zustand'
import { useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { Modal } from '@/components/ui/Panel'
import { Kbd } from '@/components/ui/Field'
import { useTouch } from '../mobile/media'
import { rich, useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'
import { openCompanionDialog } from '../companion/store'
import { CompanionLayer } from '../companion'

export type HowToSection = 'move' | 'talk' | 'stations' | 'clues' | 'vote' | 'days' | 'role' | 'companion'
export const HOWTO_SECTIONS: readonly HowToSection[] = ['move', 'talk', 'stations', 'clues', 'vote', 'days', 'role', 'companion']

/** Wick's lesson ids (components/game/guide/steps.ts) → the matching board section */
export const WICK_TO_HOWTO: Record<'move' | 'station' | 'villager' | 'snowball' | 'bonfire', HowToSection> = {
  move: 'move', station: 'stations', villager: 'talk', snowball: 'move', bonfire: 'vote',
}

const useHowTo = create<{ focus: HowToSection | null; seq: number }>(() => ({ focus: null, seq: 0 }))

/** Open the How-to board (the in-game help panel) and spotlight one section. */
export function openHowTo(section?: HowToSection) {
  useHowTo.setState((s) => ({ focus: section ?? null, seq: s.seq + 1 }))
  if (useGame.getState().room) { sfx.play('open'); useGame.getState().setPanel({ kind: 'help' }) }
  else window.dispatchEvent(new CustomEvent('fb:howto', { detail: { section } }))
}

function useLines(): Record<HowToSection, React.ReactNode> {
  const tr = useT()
  const touch = useTouch()
  const way = useGame((s) => s.room?.way)
  const meter = way?.meter.name ?? 'Cheer meter'
  const winAt = way?.meter.winAt
  const need = way?.cluesNeeded
  const token = way?.tokenName ?? 'clues'
  return {
    move: touch ? <>{tr('howto.l.moveTouch')}</> : <>{rich(tr('howto.l.moveKeys', { wasd: '{wasd}', shift: '{shift}', space: '{space}' }), { wasd: <Kbd>WASD</Kbd>, shift: <Kbd>Shift</Kbd>, space: <Kbd>Space</Kbd> })}</>,
    talk: <>{tr('howto.l.talk')}</>,
    stations: touch ? <>{tr('howto.l.stationsTouch')}</> : <>{rich(tr('howto.l.stationsKey', { key: '{key}' }), { key: <Kbd>E</Kbd> })}</>,
    clues: <>{rich(tr('howto.l.clues', { need: '{need}' }), { need: need ? <b>{need} {token}</b> : tr('howto.l.cluesAny') })}</>,
    vote: <>{tr('howto.l.vote')}</>,
    days: <>{winAt ? rich(tr('howto.l.daysTo', { meter: '{meter}', n: '{n}' }), { meter: <b>{meter}</b>, n: <b>{winAt}</b> }) : rich(tr('howto.l.days', { meter: '{meter}' }), { meter: <b>{meter}</b> })}</>,
    role: <>{tr('howto.l.role')}</>,
    companion: <>{tr('howto.l.companion')}</>,
  }
}


const SLIPS = ['var(--slip-1)', 'var(--slip-2)', 'var(--slip-3)']

function HowToGrid({ compact }: { compact?: boolean }) {
  const tr = useT()
  const lines = useLines()
  const focus = useHowTo((s) => s.focus)
  const seq = useHowTo((s) => s.seq)
  const box = useRef<HTMLOListElement>(null)
  useEffect(() => {
    if (!focus) return
    const el = box.current?.querySelector<HTMLElement>(`[data-section="${focus}"]`)
    el?.scrollIntoView({ block: 'nearest' })
    el?.focus({ preventScroll: true })
  }, [focus, seq])
  return (
    <ol ref={box} className={`fbh-grid grid grid-cols-2 gap-4 sm:grid-cols-4 phone-l:grid-cols-4 phone-l:gap-2.5 ${compact ? 'gap-3' : ''}`} aria-label={tr('howto.title')}>
      {HOWTO_SECTIONS.map((s, i) => (
        <li key={s} id={`howto-${s}`} data-section={s} tabIndex={-1} data-focus={focus === s || undefined}
          className="fbh-slip pin-note flex flex-col p-2 pt-3 text-[13px] leading-snug outline-none phone-l:p-1.5 phone-l:pt-2.5 phone-l:text-[11px]"
          style={{ rotate: `${((i * 37) % 5) - 2}deg`, ['--slip' as string]: SLIPS[i % SLIPS.length] }}>
          <span className="pin" aria-hidden />
          <Scene s={s} />
          <h3 className="mt-1.5 font-display text-[17px] leading-none phone-l:mt-1 phone-l:text-[14px]">{tr(`howto.t.${s}` as DictKey)}</h3>
          <p className="mt-0.5">{lines[s]}</p>
          {s === 'companion' && (
            <button type="button" className="mt-auto self-start pt-1 text-[11px] font-extrabold underline decoration-dotted underline-offset-2"
              onClick={() => openCompanionDialog()}>{tr('howto.bring')}</button>
          )}
        </li>
      ))}
    </ol>
  )
}

export function HowToBoard({ onClose, extra }: { onClose: () => void; extra?: React.ReactNode }) {
  const tr = useT()
  // closing clears the spotlight so the next plain open starts fresh
  useEffect(() => () => useHowTo.setState({ focus: null }), [])
  return (
    <Modal wide onClose={onClose} icon="❄️" title={tr('howto.title')} subtitle={tr('howto.subtitle')}>
      <HowToStyles />
      {/* hosts the pairing dialog for the "Bring one" slip if the HUD hasn't mounted a CompanionLayer (singleton) */}
      <CompanionLayer />
      {extra}
      <div className="corkboard p-6 phone-l:p-3.5"><HowToGrid /></div>
    </Modal>
  )
}

/** The board as an inline panel (no modal), e.g. pinned in the lobby or on a notice-board screen. */
export function HowToNoticeBoard({ className = '' }: { className?: string }) {
  const tr = useT()
  return (
    <section aria-label={tr('howto.title')} className={`corkboard p-5 phone-l:p-3 ${className}`}>
      <HowToStyles />
      <h2 className="mb-3 text-center font-display text-xl text-[color:var(--slip-1)] drop-shadow phone-l:mb-2 phone-l:text-base">How to play</h2>
      <HowToGrid compact />
    </section>
  )
}

// ─────────────── the eight little scenes (72×48, a window onto the village at night) ───────────────
function Scene({ s }: { s: HowToSection }) {
  return (
    <svg viewBox="0 0 96 56" className="fbh-scene block w-full rounded-[4px]" aria-hidden data-scene={s}>
      <rect width="96" height="56" fill="#16233f" />
      <circle cx="10" cy="9" r=".9" fill="#fff" opacity=".7" /><circle cx="70" cy="6" r=".7" fill="#fff" opacity=".6" /><circle cx="86" cy="15" r=".9" fill="#fff" opacity=".7" />
      <path d="M0 44 q24 -5 48 0 t48 0 v12 h-96z" fill="#e6f0f7" />
      {s === 'move' && <Move />}
      {s === 'talk' && <Talk />}
      {s === 'stations' && <Stations />}
      {s === 'clues' && <Clues />}
      {s === 'vote' && <Vote />}
      {s === 'days' && <Days />}
      {s === 'role' && <Role />}
      {s === 'companion' && <Companion />}
    </svg>
  )
}

const Kid = ({ x = 0, scarf = '#c8323f', coat = '#2f5d46' }: { x?: number; scarf?: string; coat?: string }) => (
  <g transform={`translate(${x} 0)`}>
    <path d="M-6 44 q0 -12 6 -12 q6 0 6 12z" fill={coat} />
    <circle cx="0" cy="27" r="5.5" fill="#f3c9a0" />
    <path d="M-5.5 26 q5.5 -8 11 0z" fill={scarf} /><circle cx="0" cy="19.5" r="1.6" fill="#fff" />
    <rect x="-5" y="32" width="10" height="2.4" rx="1.2" fill={scarf} />
    <circle cx="-2" cy="27.5" r=".8" fill="#2a1a10" /><circle cx="2" cy="27.5" r=".8" fill="#2a1a10" />
  </g>
)

function Move() {
  return (
    <>
      <g fill="#a9bfd6">{[14, 24, 34, 44, 54].map((x, i) => <ellipse key={x} className="fbh-step" style={{ animationDelay: `${i * 0.3}s` }} cx={x} cy={i % 2 ? 49 : 51} rx="1.8" ry="1" />)}</g>
      <g className="fbh-walk"><g className="fbh-hop"><Kid x={0} /></g></g>
      <circle className="fbh-ball" cx="0" cy="0" r="2.3" fill="#fff" />
    </>
  )
}
function Talk() {
  return (
    <>
      <Kid x={28} />
      <g transform="translate(66 0)">
        <path d="M-7 44 q0 -13 7 -13 q7 0 7 13z" fill="#7b4a8a" />
        <circle cx="0" cy="26" r="6" fill="#e9b98d" /><path d="M-6.5 25 l6.5 -10 l6.5 10z" fill="#3b2a5e" /><circle cx="0" cy="15" r="1.4" fill="#ffd66b" />
        <circle cx="-2" cy="26.5" r=".8" fill="#2a1a10" /><circle cx="2" cy="26.5" r=".8" fill="#2a1a10" />
      </g>
      <g className="fbh-bubble">
        <path d="M34 6 h26 a4 4 0 0 1 4 4 v8 a4 4 0 0 1 -4 4 h-16 l-5 5 v-5 h-5 a4 4 0 0 1 -4 -4 v-8 a4 4 0 0 1 4 -4z" fill="#fff" />
        {[41, 47, 53].map((x, i) => <circle key={x} className="fbh-dot" style={{ animationDelay: `${i * 0.18}s` }} cx={x} cy="14" r="1.8" fill="#3a2415" />)}
      </g>
    </>
  )
}
function Stations() {
  return (
    <>
      <ellipse className="fbh-ring" cx="48" cy="46" rx="22" ry="5.5" fill="none" stroke="#ffd36b" strokeWidth="2" />
      <ellipse cx="48" cy="46" rx="22" ry="5.5" fill="#ffd36b" opacity=".18" />
      <g className="fbh-beam"><path d="M38 46 L44 4 h8 L58 46z" fill="url(#fbh-beam)" /></g>
      <defs><linearGradient id="fbh-beam" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#ffd36b" stopOpacity=".55" /><stop offset="1" stopColor="#ffd36b" stopOpacity="0" /></linearGradient></defs>
      <Kid x={40} /><Kid x={56} scarf="#1f8a86" coat="#5a3420" />
      <g className="fbh-key"><rect x="74" y="10" width="14" height="13" rx="2.5" fill="#f5ead2" stroke="#6b4226" strokeWidth="1.2" /><text x="81" y="20" textAnchor="middle" fontSize="9" fontWeight="800" fill="#3a2415" fontFamily="var(--font-sans)">E</text></g>
    </>
  )
}
function Clues() {
  return (
    <>
      <rect x="20" y="6" width="56" height="36" rx="2" fill="#b07a45" stroke="#6b4226" strokeWidth="2" />
      <rect x="25" y="11" width="14" height="12" fill="#fff8e3" transform="rotate(-6 32 17)" />
      <rect x="44" y="12" width="14" height="12" fill="#ffe3e3" transform="rotate(4 51 18)" />
      <g className="fbh-pinin"><rect x="58" y="22" width="14" height="13" fill="#e8f6ff" /><circle cx="65" cy="22" r="2" fill="#c8323f" /><path d="M60 27 h10 M60 30 h7" stroke="#3a2415" strokeWidth=".8" /></g>
      <path d="M27 15 h9 M27 18 h7 M46 16 h9 M46 19 h6" stroke="#3a2415" strokeWidth=".8" />
      <circle cx="32" cy="11" r="1.6" fill="#2f5d46" /><circle cx="51" cy="12" r="1.6" fill="#c8323f" />
      <g className="fbh-spark" fill="#ffd36b"><path d="M80 10 l1.2 3 3 1.2 -3 1.2 -1.2 3 -1.2 -3 -3 -1.2 3 -1.2z" /></g>
    </>
  )
}
function Vote() {
  return (
    <>
      <path d="M38 46 l20 -6 M58 46 l-20 -6" stroke="#6b4226" strokeWidth="3" strokeLinecap="round" />
      <g className="fbh-flame">
        <path d="M48 44 q-10 -8 -2 -22 q2 8 6 8 q2 -6 0 -12 q12 10 4 26z" fill="#ff8a2a" />
        <path d="M48 44 q-5 -5 -1 -12 q2 5 4 4 q3 5 -3 8z" fill="#ffe08a" />
      </g>
      {[[22, 0], [72, 0.8], [84, 1.6]].map(([x, d]) => (
        <g key={x} className="fbh-lantern" style={{ animationDelay: `${d}s` }}>
          <rect x={x! - 3} y="30" width="6" height="8" rx="1.5" fill="#ffd36b" /><rect x={x! - 2} y="28.5" width="4" height="1.5" fill="#6b4226" />
        </g>
      ))}
      <Kid x={14} />
    </>
  )
}
function Days() {
  return (
    <>
      <path d="M12 40 A36 30 0 0 1 84 40" fill="none" stroke="#ffffff" strokeOpacity=".18" strokeDasharray="2 3" />
      <g className="fbh-orbit"><circle cx="12" cy="40" r="5" fill="#ffd36b" /><circle cx="12" cy="40" r="8" fill="#ffd36b" opacity=".25" /></g>
      {[0, 1, 2, 3, 4].map((i) => <circle key={i} className="fbh-day" style={{ animationDelay: `${i * 0.6}s` }} cx={30 + i * 9} cy="50" r="2.6" fill="#c8323f" stroke="#6b4226" strokeWidth=".8" />)}
      <path d="M44 22 l2 -6 2 6 -6 -4 h8z" fill="#ffd36b" className="fbh-star" />
    </>
  )
}
function Role() {
  return (
    <>
      <g className="fbh-flip">
        <rect x="34" y="8" width="28" height="36" rx="3" fill="#f5ead2" stroke="#6b4226" strokeWidth="1.4" />
        <text x="48" y="32" textAnchor="middle" fontSize="16">☕</text>
      </g>
      <g className="fbh-mask">
        <path d="M66 20 q8 -4 16 0 q0 9 -8 9 q-8 0 -8 -9z" fill="#a2387f" /><circle cx="71" cy="22" r="1.6" fill="#16233f" /><circle cx="77" cy="22" r="1.6" fill="#16233f" />
      </g>
      <Kid x={18} />
    </>
  )
}
function Companion() {
  return (
    <>
      <g fill="#a9bfd6">{[10, 20, 30, 40].map((x, i) => <g key={x} className="fbh-step" style={{ animationDelay: `${i * 0.3}s` }}><circle cx={x} cy={i % 2 ? 49 : 51.5} r="1.3" /><circle cx={x - 1.6} cy={(i % 2 ? 49 : 51.5) - 1.8} r=".6" /><circle cx={x + 1.6} cy={(i % 2 ? 49 : 51.5) - 1.8} r=".6" /></g>)}</g>
      <g className="fbh-pup">
        <ellipse cx="50" cy="40" rx="9" ry="6" fill="#e0843a" />
        <circle cx="58" cy="32" r="6" fill="#e8913f" /><path d="M53 29 q-3 2 -2 8 q3 0 4 -3z M63 29 q3 2 2 8 q-3 0 -4 -3z" fill="#b85f22" />
        <circle cx="56" cy="31.5" r=".9" fill="#2a1a10" /><circle cx="60" cy="31.5" r=".9" fill="#2a1a10" /><ellipse cx="58" cy="34.5" rx="1.5" ry="1.1" fill="#2a1a10" />
        <path className="fbh-tail" d="M41 38 q-6 -6 -4 -11" stroke="#e0843a" strokeWidth="3" strokeLinecap="round" fill="none" />
      </g>
      <g className="fbh-kitty">
        <ellipse cx="78" cy="41" rx="8" ry="5" fill="#f4f1ea" />
        <circle cx="84" cy="33" r="5.5" fill="#fbfaf6" /><path d="M79.5 30 l.5 -6 4.5 3.5z M88.5 30 l-.5 -6 -4.5 3.5z" fill="#fbfaf6" />
        <circle cx="82" cy="33" r=".9" fill="#16302a" /><circle cx="86" cy="33" r=".9" fill="#16302a" /><path d="M83.4 35 h1.2 l-.6 .7z" fill="#f08aa0" />
        <path className="fbh-tail" d="M70 41 q-6 -2 -5 -9" stroke="#f4f1ea" strokeWidth="2.6" strokeLinecap="round" fill="none" />
      </g>
      <g className="fbh-heart" fill="#ff6b81"><path d="M70 16 c-2 -3 -6 0 -3 3 l3 3 3 -3 c3 -3 -1 -6 -3 -3z" /></g>
    </>
  )
}

const CSS = `
@layer components {
@keyframes fbh-walk { 0% { translate: 12px 0; } 50% { translate: 62px 0; } 100% { translate: 12px 0; } }
@keyframes fbh-hop { 0%, 100% { translate: 0 0; } 50% { translate: 0 -1.6px; } }
@keyframes fbh-step { 0%, 100% { opacity: .15; } 30% { opacity: .9; } }
@keyframes fbh-ball { 0% { translate: 30px 30px; opacity: 0; } 10% { opacity: 1; } 60% { translate: 88px 14px; opacity: 1; } 70%, 100% { translate: 90px 18px; opacity: 0; } }
@keyframes fbh-bubble { 0%, 100% { scale: 1; } 50% { scale: 1.05; } }
@keyframes fbh-dot { 0%, 100% { translate: 0 0; opacity: .4; } 40% { translate: 0 -1.6px; opacity: 1; } }
@keyframes fbh-ring { 0%, 100% { stroke-opacity: .55; stroke-width: 1.4; } 50% { stroke-opacity: 1; stroke-width: 2.6; } }
@keyframes fbh-beam { 0%, 100% { opacity: .5; } 50% { opacity: 1; } }
@keyframes fbh-key { 0%, 70%, 100% { translate: 0 0; } 80% { translate: 0 2px; } }
@keyframes fbh-pinin { 0% { translate: 18px -26px; rotate: -20deg; opacity: 0; } 30%, 85% { translate: 0 0; rotate: 0deg; opacity: 1; } 100% { translate: 0 0; opacity: 1; } }
@keyframes fbh-spark { 0%, 100% { scale: .6; opacity: .3; } 50% { scale: 1.2; opacity: 1; } }
@keyframes fbh-flame { 0%, 100% { scale: 1 1; } 33% { scale: .93 1.08; } 66% { scale: 1.05 .95; } }
@keyframes fbh-lantern { 0% { translate: 0 6px; opacity: 0; } 20% { opacity: 1; } 100% { translate: 0 -26px; opacity: 0; } }
@keyframes fbh-orbit { 0% { rotate: 0deg; } 100% { rotate: 180deg; } }
@keyframes fbh-day { 0%, 100% { fill: #c8323f; } 50% { fill: #ffd36b; } }
@keyframes fbh-flip { 0%, 40% { scale: 1 1; } 50% { scale: 0 1; } 60%, 100% { scale: 1 1; } }
@keyframes fbh-mask { 0%, 100% { translate: 0 0; opacity: .85; } 50% { translate: -3px -3px; opacity: .25; } }
@keyframes fbh-pup { 0%, 100% { translate: 0 0; } 50% { translate: 0 -2px; } }
@keyframes fbh-tail { 0%, 100% { rotate: -14deg; } 50% { rotate: 16deg; } }
@keyframes fbh-heart { 0% { translate: 0 6px; opacity: 0; scale: .6; } 40% { opacity: 1; scale: 1; } 100% { translate: 0 -10px; opacity: 0; } }

.fbh-scene { box-shadow: inset 0 0 0 1px rgba(0, 0, 0, .3); }
.fbh-scene * { transform-box: fill-box; }
.fbh-walk { animation: fbh-walk 6s ease-in-out infinite; translate: 30px 0; }
.fbh-hop { animation: fbh-hop .5s ease-in-out infinite; }
.fbh-step { animation: fbh-step 1.5s ease-in-out infinite; }
.fbh-ball { animation: fbh-ball 3s ease-out infinite 1s; opacity: 0; }
.fbh-bubble { transform-origin: 30% 100%; animation: fbh-bubble 2s ease-in-out infinite; }
.fbh-dot { animation: fbh-dot 1.1s ease-in-out infinite; }
.fbh-ring { animation: fbh-ring 1.8s ease-in-out infinite; }
.fbh-beam { animation: fbh-beam 1.8s ease-in-out infinite; opacity: .8; }
.fbh-key { animation: fbh-key 1.8s ease-in-out infinite; }
.fbh-pinin { animation: fbh-pinin 3.2s cubic-bezier(.2, 1.3, .4, 1) infinite; }
.fbh-spark { transform-origin: 50% 50%; animation: fbh-spark 1.6s ease-in-out infinite; }
.fbh-flame { transform-origin: 50% 100%; animation: fbh-flame .9s ease-in-out infinite; }
.fbh-lantern { animation: fbh-lantern 2.6s ease-out infinite; }
.fbh-orbit { transform-box: view-box; transform-origin: 48px 40px; animation: fbh-orbit 6s linear infinite; rotate: 90deg; }
.fbh-day { animation: fbh-day 3s ease-in-out infinite; }
.fbh-star { transform-origin: 50% 50%; animation: fbh-spark 2.2s ease-in-out infinite; }
.fbh-flip { transform-origin: 50% 50%; animation: fbh-flip 3.4s ease-in-out infinite; }
.fbh-mask { animation: fbh-mask 3.4s ease-in-out infinite; }
.fbh-pup { animation: fbh-pup .45s ease-in-out infinite; }
.fbh-kitty { animation: fbh-pup .6s ease-in-out infinite .2s; }
.fbh-tail { transform-origin: 0% 100%; animation: fbh-tail .5s ease-in-out infinite; }
.fbh-heart { transform-origin: 50% 100%; animation: fbh-heart 2.4s ease-out infinite; opacity: 0; }
:root[data-motion="reduce"] .fbh-ball, :root[data-motion="reduce"] .fbh-heart { opacity: 0; }
:root[data-motion="reduce"] .fbh-lantern { opacity: 1; translate: 0 -8px; }
@media (prefers-reduced-motion: reduce) { .fbh-lantern { translate: 0 -8px; } }

.fbh-slip[data-focus] { scale: 1.04; z-index: 3; box-shadow: 0 0 0 3px var(--candle), 0 0 26px 4px color-mix(in srgb, var(--candle) 60%, transparent), 0 10px 18px -8px rgba(0, 0, 0, .6); }
.fbh-slip:focus-visible { box-shadow: 0 0 0 3px var(--focus-ink, var(--candle)); }
}
`
function HowToStyles() {
  return <style href="frostbound-howto" precedence="default">{CSS}</style>
}
