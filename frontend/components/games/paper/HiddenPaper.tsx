'use client'
/**
 * Hidden, paper edition: a cut-paper parlour diorama (bookshelf, fireplace, tree, table, armchair, crates).
 * Things peek out from behind little paper flaps; tap one and the flap peels back as it pops up.
 * Same seeded layout as the 3D HiddenGame (same rng calls → same items, decoys and spots for everyone),
 * same shared keys (`found:<name>` = finder) and the same `{ success: true, score }` submit.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ASSET_KEYS, type AssetKey } from '@/lib/game/schema'
import { sfx } from '@/lib/audio/sfx'
import type { EngineProps, EngineResult } from '../types'
import { makeRng } from '../lib/rng'
import { celebrate, good, oops } from '../ui/juice'
import { ResultBanner } from '../ui/PuzzleKit'
import { cssVars, SandGlass } from '../ui/Materials'
import { PaperStage } from './PaperKit'
import { useT } from '@/lib/i18n/client'

/** Same 20 hiding places, in the same order as the 3D room (the seeded shuffle picks by index), drawn on a 1000×600 diorama. */
const SPOTS: { x: number; y: number; flap: number }[] = [
  { x: 130, y: 196, flap: 0 }, // bookshelf upper shelf
  { x: 212, y: 296, flap: 0 }, // bookshelf mid shelf
  { x: 98, y: 396, flap: 0 }, // bookshelf bottom shelf
  { x: 168, y: 108, flap: 1 }, // on top of the bookshelf
  { x: 418, y: 258, flap: 2 }, // mantle among candles
  { x: 588, y: 258, flap: 2 }, // mantle right
  { x: 318, y: 520, flap: 3 }, // by the log basket
  { x: 790, y: 545, flap: 4 }, // under the tree among presents
  { x: 828, y: 365, flap: 5 }, // in the tree branches
  { x: 512, y: 572, flap: 6 }, // under the table
  { x: 448, y: 452, flap: 7 }, // on the table behind the teapot
  { x: 40, y: 560, flap: 8 }, // behind the armchair
  { x: 138, y: 470, flap: 8 }, // armchair cushion
  { x: 305, y: 222, flap: 9 }, // window sill
  { x: 935, y: 440, flap: 3 }, // on top of crates
  { x: 912, y: 575, flap: 3 }, // between crates
  { x: 688, y: 582, flap: 6 }, // floor under the chair
  { x: 640, y: 132, flap: 1 }, // on the clock shelf
  { x: 268, y: 588, flap: 7 }, // on the rug corner
  { x: 976, y: 372, flap: 9 }, // corner shadows
]

const ASSET_EMOJI: Partial<Record<AssetKey, string>> = {
  present: '🎁', candycane: '🍬', bell: '🔔', ornament: '🔴', mitten: '🧤', stocking: '🧦', star: '⭐', lantern: '🏮', cookie: '🍪', mug: '☕',
  key: '🗝️', book: '📕', scarf: '🧣', pinecone: '🌲', snowglobe: '🔮', candle: '🕯️', teddy: '🧸', train: '🚂', nutcracker: '💂', gingerbread: '🍪',
  wreath: '🎄', hat: '🎩', letter: '✉️', note: '📝', clock: '🕰️', ribbon: '🎀', compass: '🧭', map: '🗺️', feather: '🪶', crystal: '💎',
  gear: '⚙️', mask: '🎭', acorn: '🌰', berry: '🍒', boot: '🥾', snowflake: '❄️', 'toy-soldier': '💂', drum: '🥁', horn: '📯', carrot: '🥕',
  ember: '🔥', rune: '🔣', shard: '🔷', potion: '🧪', scroll: '📜', pawprint: '🐾', mirror: '🪞', locket: '📿', button: '🔘', tag: '🏷️',
}

/** usernames → stable colours (same formula as the 3D engines' userColor) */
function userColor(name: string): string {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0
  return `hsl(${h % 360} 85% 62%)`
}
function fmtTime(sec: number): string {
  const s = Math.max(0, Math.ceil(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// ── the same submit guard + win fallback as action/common.tsx (copied: that file pulls in three.js) ──
function useSubmitOnce<P>(submit: (p: P) => void) {
  const sent = useRef<Set<string>>(new Set())
  return useCallback((attemptKey: string, payload: P) => {
    if (sent.current.has(attemptKey)) return false
    sent.current.add(attemptKey)
    submit(payload)
    return true
  }, [submit])
}
function useWinFallback<P>(opts: { won: boolean; attemptKey: string; payload: () => P; me: string; present: string[]; busy: boolean; lastResult: EngineResult; submitOnce: (key: string, p: P) => boolean }) {
  const { won, attemptKey, me, present, busy, lastResult, submitOnce } = opts
  const payloadRef = useRef(opts.payload)
  useEffect(() => { payloadRef.current = opts.payload })
  const solved = !!lastResult?.ok
  const leader = [...present, me].filter(Boolean).sort()[0] === me
  useEffect(() => {
    if (!won || solved || busy || !leader) return
    const id = window.setTimeout(() => submitOnce(attemptKey, payloadRef.current()), 1500)
    return () => window.clearTimeout(id)
  }, [won, solved, busy, leader, attemptKey, submitOnce])
}
function useTimeouts() {
  const ids = useRef<number[]>([])
  useEffect(() => { const list = ids.current; return () => list.forEach((id) => window.clearTimeout(id)) }, [])
  return useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => { ids.current = ids.current.filter((x) => x !== id); fn() }, ms)
    ids.current.push(id)
  }, [])
}

const CSS = `
.hp-spot { position: absolute; translate: -50% -78%; width: max(44px, 7cqw); height: max(44px, 7cqw); display: grid; place-items: end center; touch-action: manipulation; cursor: pointer; }
.hp-spot:focus-visible { outline: 2.5px solid var(--focus-ink, #7a4a12); outline-offset: 2px; border-radius: 12px; }
.hp-item { font-size: max(18px, 3.1cqw); line-height: 1; translate: 0 18%; filter: drop-shadow(0 2px 1px rgba(40, 20, 5, 0.45)); transition: translate 0.35s cubic-bezier(0.3, 1.6, 0.5, 1), scale 0.35s ease; }
@media (hover: hover) { .hp-spot:hover .hp-item { translate: 0 2% } .hp-spot:hover .hp-flap { rotate: -14deg } }
.hp-flap { position: absolute; bottom: 4%; left: 50%; width: 92%; translate: -50% 0; transform-origin: 8% 100%; transition: rotate 0.45s cubic-bezier(0.3, 1.4, 0.5, 1), opacity 0.4s ease; filter: drop-shadow(0 2px 1.5px rgba(40, 20, 5, 0.4)); }
.hp-spot[data-found] .hp-flap { rotate: -72deg; opacity: 0.85 }
.hp-spot[data-found] .hp-item { translate: 0 -38%; scale: 1.18; animation: hp-bob 2.4s ease-in-out 0.4s infinite; filter: drop-shadow(0 0 8px var(--c)) drop-shadow(0 2px 1px rgba(40, 20, 5, 0.4)); }
.hp-spot[data-scout] .hp-ring { position: absolute; inset: -12%; border-radius: 50%; border: 3px solid var(--glow); animation: pp-ping 1.2s ease-out infinite; pointer-events: none; }
.hp-tag { position: absolute; left: 50%; top: -30%; translate: -50% 0; white-space: nowrap; border-radius: 999px; padding: 1px 7px; font-size: max(9px, 1.15cqw); font-weight: 900; color: #fff; text-shadow: 0 1px 1px rgba(0, 0, 0, 0.45); pointer-events: none; }

.hp-flame { transform-box: fill-box; transform-origin: 50% 100%; animation: fb-flame 0.9s ease-in-out infinite alternate; }
.hp-pop { animation: hp-pop 0.9s ease-out forwards; }
@keyframes hp-bob { 0%, 100% { translate: 0 -38% } 50% { translate: 0 -48% } }
@keyframes hp-pop { 0% { scale: 0.4; opacity: 0; translate: 0 10px } 25% { scale: 1.12; opacity: 1 } 100% { scale: 1; opacity: 0; translate: 0 -26px } }
`

/** little cut-paper flaps that hide things: books, a scalloped doily, holly, logs, a present, fir sprig, tablecloth, a cushion, a curtain */
function Flap({ kind, dark, c }: { kind: number; dark: boolean; c: string }) {
  const ink = dark ? '#1b1838' : '#5d3a22'
  switch (kind) {
    case 0: // books
      return (<svg className="hp-flap" viewBox="0 0 60 34"><rect x="2" y="6" width="13" height="28" rx="1.5" fill={c} /><rect x="16" y="2" width="11" height="32" rx="1.5" fill={dark ? '#4a3d72' : '#2f4858'} /><rect x="28" y="9" width="14" height="25" rx="1.5" fill={dark ? '#7a4f8f' : '#7a1f2b'} /><rect x="43" y="5" width="13" height="29" rx="1.5" fill={dark ? '#30507a' : '#c9a24a'} transform="rotate(8 50 34)" /><path d="M4 12h9M18 8h7M30 15h10" stroke="rgba(255,255,255,.5)" strokeWidth="1.5" /></svg>)
    case 1: // scalloped doily
      return (<svg className="hp-flap" viewBox="0 0 60 26"><path d="M2 26 Q2 8 10 10 Q14 2 22 7 Q30 0 38 7 Q46 2 50 10 Q58 8 58 26 Z" fill={dark ? '#d9d4ec' : '#fffaf0'} /><path d="M10 22 Q30 12 50 22" fill="none" stroke={ink} strokeOpacity=".25" strokeDasharray="2 3" /></svg>)
    case 2: // holly sprig
      return (<svg className="hp-flap" viewBox="0 0 60 28"><path d="M4 26 C8 10 20 12 26 4 C26 16 34 22 30 28 Z" fill={dark ? '#2b6b66' : '#2f7a4f'} /><path d="M56 26 C52 10 40 12 34 4 C34 16 26 22 30 28 Z" fill={dark ? '#24605b' : '#276a43'} /><circle cx="27" cy="20" r="4" fill={dark ? '#9df5e2' : '#b8323f'} /><circle cx="34" cy="21" r="4" fill={dark ? '#7fe3d0' : '#d0414e'} /><circle cx="30" cy="15" r="3.5" fill={dark ? '#b9fff0' : '#c33340'} /></svg>)
    case 3: // logs / crate slats
      return (<svg className="hp-flap" viewBox="0 0 60 30"><rect x="1" y="12" width="58" height="17" rx="8" fill={dark ? '#4a3550' : '#8a5a36'} /><rect x="6" y="3" width="44" height="13" rx="6.5" fill={dark ? '#5a4262' : '#a06a40'} /><circle cx="52" cy="20" r="6" fill={dark ? '#6d5577' : '#d8b386'} /><circle cx="52" cy="20" r="3" fill="none" stroke={ink} strokeOpacity=".4" /></svg>)
    case 4: // present
      return (<svg className="hp-flap" viewBox="0 0 60 34"><rect x="6" y="8" width="48" height="26" rx="2" fill={c} /><rect x="27" y="8" width="6" height="26" fill="#fff" fillOpacity=".85" /><path d="M30 8 C20 -2 14 6 30 8 C46 6 40 -2 30 8" fill="#fff" fillOpacity=".9" /></svg>)
    case 5: // fir sprig
      return (<svg className="hp-flap" viewBox="0 0 60 30"><path d="M0 30 L14 6 L22 16 L30 0 L38 16 L46 6 L60 30 Z" fill={dark ? '#1e4a4a' : '#2f6b45'} /><circle cx="18" cy="22" r="3" fill={c} /><circle cx="42" cy="20" r="3" fill="#ffd36e" /></svg>)
    case 6: // tablecloth hem
      return (<svg className="hp-flap" viewBox="0 0 60 26"><path d="M0 0 H60 V18 Q52 26 45 18 Q37 26 30 18 Q22 26 15 18 Q7 26 0 18 Z" fill={dark ? '#5e4a7a' : '#f3ead8'} /><path d="M0 6 H60" stroke={c} strokeWidth="3" strokeOpacity=".8" /></svg>)
    case 7: // teapot / rug fringe
      return (<svg className="hp-flap" viewBox="0 0 60 32"><ellipse cx="30" cy="20" rx="20" ry="12" fill={c} /><path d="M10 18 Q0 12 4 6" fill="none" stroke={c} strokeWidth="4" strokeLinecap="round" /><path d="M50 16 Q60 18 56 28" fill="none" stroke={c} strokeWidth="4" /><rect x="24" y="4" width="12" height="5" rx="2" fill={c} /><path d="M16 18 Q30 24 44 18" stroke="#fff" strokeOpacity=".5" fill="none" /></svg>)
    case 8: // cushion
      return (<svg className="hp-flap" viewBox="0 0 60 30"><path d="M3 8 Q30 0 57 8 Q60 19 57 28 Q30 33 3 28 Q0 19 3 8 Z" fill={dark ? '#4a50a0' : '#93404d'} /><circle cx="30" cy="18" r="2" fill={ink} fillOpacity=".4" /><path d="M8 12 Q30 22 52 12" fill="none" stroke="#fff" strokeOpacity=".25" /></svg>)
    default: // curtain fold
      return (<svg className="hp-flap" viewBox="0 0 60 34"><path d="M0 0 Q10 34 4 34 H56 Q50 34 60 0 Z" fill={dark ? '#3a3f7a' : '#b3313d'} /><path d="M18 2 Q20 30 16 34 M30 2 V34 M42 2 Q40 30 44 34" stroke="rgba(0,0,0,.18)" strokeWidth="2" fill="none" /></svg>)
  }
}

/** the parlour, cut from paper: back wall, bookshelf, window, fireplace, clock, tree, table, armchair, chair, crates */
function Parlour({ dark, accent }: { dark: boolean; accent: string }) {
  const wall = dark ? '#2a2f52' : '#ecd5ad'
  const wood = dark ? '#3b2c4a' : '#8a5a3b'
  const woodDark = dark ? '#2a1f38' : '#6b4329'
  const festive = dark ? ['#9df5e2', '#b9a7ff', accent, '#f1fffc', '#7fb0ff'] : ['#b8323f', '#2f7a4f', '#e5b454', accent, '#2f4858']
  const books = useMemo(() => {
    const rng = makeRng('paper-books')
    const out: { x: number; y: number; w: number; h: number; c: string; r: number }[] = []
    for (const shelf of [210, 310, 410]) {
      let x = 68
      while (x < 250) {
        const w = 10 + rng.next() * 12
        const h = 44 + rng.next() * 30
        if (rng.chance(0.8)) out.push({ x, y: shelf - h, w, h, c: rng.pick(festive.concat(dark ? ['#4a3d72'] : ['#5b3a29', '#7a1f2b'])), r: rng.chance(0.12) ? 8 : 0 })
        x += w + 2 + (rng.chance(0.12) ? 26 : 0)
      }
    }
    return out
  }, [dark, festive])
  const shadow = 'drop-shadow(0 3px 2px rgba(30,15,5,.35))'
  return (
    <svg viewBox="0 0 1000 600" className="absolute inset-0 size-full" aria-hidden>
      {/* wall + wallpaper stripes + floor */}
      <rect width="1000" height="600" fill={wall} />
      {Array.from({ length: 25 }, (_, i) => <rect key={i} x={i * 40} y="0" width="18" height="470" fill={dark ? '#fff' : '#a0703c'} opacity={dark ? 0.03 : 0.07} />)}
      <path d="M0 470 H1000 V600 H0 Z" fill={dark ? '#2b2238' : '#b07c50'} />
      {Array.from({ length: 12 }, (_, i) => <path key={i} d={`M${i * 90} 470 L${i * 90 - 40} 600`} stroke={dark ? '#1b1526' : '#7d5233'} strokeWidth="2" />)}
      <rect y="462" width="1000" height="10" fill={woodDark} />
      {/* rug */}
      <ellipse cx="420" cy="560" rx="260" ry="44" fill={dark ? '#4b2d5c' : '#b3313d'} style={{ filter: shadow }} />
      <ellipse cx="420" cy="560" rx="225" ry="34" fill="none" stroke={dark ? accent : '#f2c15b'} strokeWidth="5" strokeDasharray="14 8" />
      {/* garland on the wall */}
      <path d="M300 30 Q500 90 700 30" fill="none" stroke={dark ? '#2f6b66' : '#2f6b45'} strokeWidth="10" strokeLinecap="round" />
      {Array.from({ length: 11 }, (_, i) => { const t = i / 10; const x = 300 + t * 400; const y = 30 + Math.sin(t * Math.PI) * 30; return <circle key={i} cx={x} cy={y + 8} r="6" fill={festive[i % festive.length]} /> })}
      {/* bookshelf */}
      <g style={{ filter: shadow }}>
        <rect x="56" y="118" width="208" height="300" fill={woodDark} />
        <rect x="52" y="112" width="216" height="12" fill={wood} />
        {[210, 310, 410].map((y) => <rect key={y} x="56" y={y} width="208" height="10" fill={wood} />)}
        {books.map((b, i) => <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} rx="1.5" fill={b.c} transform={b.r ? `rotate(${b.r} ${b.x + b.w / 2} ${b.y + b.h})` : undefined} />)}
      </g>
      {/* window */}
      <g style={{ filter: shadow }}>
        <rect x="270" y="96" width="74" height="124" rx="37" fill={dark ? '#1b2a66' : '#cfe8ff'} />
        <circle cx="318" cy="130" r="12" fill={dark ? '#f3e4b0' : '#fff'} opacity={dark ? 0.9 : 0.6} />
        <path d="M307 96 V220 M270 150 H344" stroke="#fff" strokeWidth="5" />
        <rect x="262" y="218" width="90" height="10" rx="3" fill="#fff" />
      </g>
      {/* fireplace + mantle + stockings */}
      <g style={{ filter: shadow }}>
        <rect x="350" y="270" width="300" height="200" fill={dark ? '#4a4660' : '#a08c7a'} />
        {Array.from({ length: 5 }, (_, r) => Array.from({ length: 6 }, (_, c) => <rect key={`${r}${c}`} x={352 + c * 50 + (r % 2) * 25} y={274 + r * 40} width="46" height="36" fill="none" stroke="rgba(0,0,0,.12)" strokeWidth="2" />))}
        <path d="M420 470 V360 Q500 300 580 360 V470 Z" fill="#140c0a" />
        <rect x="336" y="258" width="328" height="16" rx="3" fill={wood} />
        {[[-130, 0], [0, 1], [140, 2]].map(([dx, i]) => <g key={i} transform={`translate(${500 + dx} 274)`}><rect x="-10" y="0" width="22" height="36" fill={festive[i]} /><path d="M-10 30 h30 v12 h-30 z" fill={festive[i]} /><rect x="-12" y="0" width="26" height="9" fill="#fff" /></g>)}
        {[-120, -60, 110].map((dx) => <g key={dx} transform={`translate(${500 + dx} 222)`}><rect x="-5" y="0" width="10" height="36" fill="#fff4dc" /><ellipse className="hp-flame" cx="0" cy="-6" rx="5" ry="9" fill="#ffcf6b" /></g>)}
      </g>
      {/* fire */}
      <g transform="translate(500 470)">
        <ellipse className="hp-flame" cx="-24" cy="-26" rx="16" ry="30" fill="#ff7a2f" />
        <ellipse className="hp-flame" cx="24" cy="-24" rx="15" ry="26" fill="#ff7a2f" style={{ animationDelay: '-0.3s' }} />
        <ellipse className="hp-flame" cx="0" cy="-34" rx="18" ry="38" fill="#ffd36e" style={{ animationDelay: '-0.6s' }} />
        <rect x="-50" y="-10" width="100" height="12" rx="6" fill="#5a3d2b" />
        <ellipse cx="0" cy="-30" rx="110" ry="70" fill="#ff9a4a" opacity=".12" />
      </g>
      {/* log basket */}
      <g style={{ filter: shadow }}><rect x="290" y="490" width="62" height="40" rx="4" fill={woodDark} />{[0, 1, 2].map((k) => <circle key={k} cx={300 + k * 20} cy="490" r="9" fill="#a06a40" />)}</g>
      {/* clock shelf */}
      <g style={{ filter: shadow }}><rect x="590" y="140" width="120" height="8" fill={wood} /><circle cx="676" cy="112" r="26" fill="#f7ead2" stroke={wood} strokeWidth="4" /><path d="M676 112 V96 M676 112 L688 118" stroke={woodDark} strokeWidth="3" strokeLinecap="round" /></g>
      {/* tree */}
      <g style={{ filter: shadow }}>
        <rect x="806" y="500" width="22" height="40" fill="#5a3d2b" />
        {[[0, 500, 110], [0, 410, 88], [0, 330, 64]].map(([, y, w], i) => <path key={i} d={`M${817 - w} ${y} L817 ${y - 120 + i * 10} L${817 + w} ${y} Z`} fill={dark ? '#1e4a4a' : '#2f6b45'} />)}
        <path d="M817 200 l9 18 20 3 -15 13 4 20 -18 -10 -18 10 4 -20 -15 -13 20 -3 z" fill="#ffd36e" />
        {Array.from({ length: 14 }, (_, i) => { const y = 250 + (i / 14) * 240; const w = 30 + (y - 230) * 0.35; return <circle key={i} cx={817 + Math.sin(i * 2.4) * w * 0.8} cy={y} r="6" fill={festive[i % festive.length]} /> })}
        {[[-60, 40, 0], [40, 34, 1], [-6, 28, 2]].map(([dx, s, i]) => <g key={i}><rect x={817 + dx} y={540 - s} width={s * 1.2} height={s} fill={festive[(i + 2) % festive.length]} /><rect x={817 + dx + s * 0.55} y={540 - s} width="5" height={s} fill="#fff" /></g>)}
      </g>
      {/* table + teapot */}
      <g style={{ filter: shadow }}>
        <rect x="380" y="466" width="8" height="110" fill={woodDark} /><rect x="632" y="466" width="8" height="110" fill={woodDark} />
        <rect x="370" y="460" width="280" height="14" rx="3" fill={wood} />
        <path d="M376 470 H644 V500 Q620 512 600 500 Q580 512 560 500 Q540 512 520 500 Q500 512 480 500 Q460 512 440 500 Q420 512 400 500 Q388 508 376 500 Z" fill={dark ? '#5e4a7a' : '#f3ead8'} />
        <ellipse cx="470" cy="442" rx="26" ry="20" fill={accent} /><rect x="462" y="418" width="16" height="6" rx="2" fill={accent} />
        <rect x="560" y="440" width="18" height="20" rx="3" fill="#fff" />
      </g>
      {/* armchair */}
      <g style={{ filter: shadow }}>
        <path d="M30 430 Q30 400 70 400 H200 Q240 400 240 430 V500 H30 Z" fill={dark ? '#3a3f7a' : '#7a2f3a'} />
        <rect x="20" y="470" width="44" height="90" rx="14" fill={dark ? '#323670' : '#6b2733'} />
        <rect x="206" y="470" width="44" height="90" rx="14" fill={dark ? '#323670' : '#6b2733'} />
        <rect x="56" y="490" width="160" height="70" rx="10" fill={dark ? '#3a3f7a' : '#7a2f3a'} />
      </g>
      {/* chair */}
      <g style={{ filter: shadow }}><rect x="650" y="470" width="80" height="10" fill={wood} /><rect x="722" y="400" width="10" height="80" fill={wood} />{[652, 718].map((x) => <rect key={x} x={x} y="480" width="7" height="100" fill={woodDark} />)}</g>
      {/* crates */}
      <g style={{ filter: shadow }}>
        <rect x="880" y="450" width="100" height="100" fill={woodDark} /><path d="M880 450 L980 550 M980 450 L880 550" stroke={wood} strokeWidth="6" />
        <rect x="860" y="540" width="70" height="60" fill={wood} transform="rotate(-6 895 570)" />
      </g>
      {/* corner shadow */}
      <rect x="950" y="0" width="50" height="600" fill="url(#hp-shade)" />
      <defs><linearGradient id="hp-shade" x1="0" x2="1"><stop offset="0" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".28" /></linearGradient></defs>
    </svg>
  )
}

export function HiddenPaper(props: EngineProps<'hidden'>) {
  const t = useT()
  const { activity, playerCount, me, present, shared, patchShared, submit, busy, lastResult, perks, theme, accent } = props
  const { room, items, required } = activity.data
  const dark = theme === 'dark'
  const glow = dark ? '#9df5e2' : '#ffd68a'

  // identical rng sequence to HiddenGame → identical spot / decoy choice for 3D and paper players
  const layout = useMemo(() => {
    const rng = makeRng(`${activity.id}:hidden`)
    const spots = rng.shuffle(SPOTS.map((s, i) => ({ ...s, i })))
    const used = new Set(items.map((i) => i.asset))
    const decoyKinds = rng.shuffle(ASSET_KEYS.filter((k) => !used.has(k)))
    const decoyCount = Math.min(spots.length - items.length, playerCount >= 5 ? 6 : playerCount <= 2 ? 2 : 4)
    return {
      items: items.map((it, i) => ({ ...it, spot: spots[i % spots.length] })),
      decoys: Array.from({ length: Math.max(0, decoyCount) }, (_, i) => ({ asset: decoyKinds[i % decoyKinds.length] as AssetKey, spot: spots[items.length + i] })).filter((d) => d.spot),
    }
  }, [activity.id, items, playerCount])

  const [pending, setPending] = useState<Record<string, string>>({})
  const finder = (name: string): string | null => {
    const v = shared[`found:${name}`]
    return typeof v === 'string' ? v : (pending[name] ?? null)
  }
  const foundCount = items.filter((i) => finder(i.name)).length
  const done = foundCount >= required

  const submitOnce = useSubmitOnce(submit)
  const later = useTimeouts()
  const myFinds = useRef<Set<string>>(new Set())
  const startedAt = useRef<number>(0)
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    startedAt.current = performance.now()
    const id = window.setInterval(() => setElapsed((performance.now() - startedAt.current) / 1000), 500)
    return () => window.clearInterval(id)
  }, [])
  useWinFallback({ won: done, attemptKey: `hidden:${activity.id}`, payload: () => ({ success: true, score: Math.max(50, Math.round(1000 - elapsed * 3)) }), me, present, busy, lastResult, submitOnce })

  const scoutTarget = perks.scout && elapsed >= 20 ? (layout.items.find((i) => !finder(i.name))?.name ?? null) : null
  const [popup, setPopup] = useState({ text: '', color: accent, k: 0 })
  const stageRef = useRef<HTMLDivElement>(null)

  const find = (name: string, el: HTMLElement) => {
    if (finder(name) || lastResult?.ok) return
    sfx.play('coin')
    good(el, { sound: 'magic', volume: 0.5, count: 14, spread: 60, colors: [glow, accent, '#ffffff'], bounce: 1.3 })
    myFinds.current.add(name)
    setPending((p) => ({ ...p, [name]: me }))
    patchShared({ [`found:${name}`]: me })
    const next = foundCount + 1
    setPopup((p) => ({ text: next >= required ? t('game.hidden.allFound') : t('paper.dig.found', { name }), color: accent, k: p.k + 1 }))
    if (next >= required) {
      const payload = { success: true, score: Math.max(50, Math.round(1000 - elapsed * 3)) }
      celebrate(stageRef.current, undefined, { ms: 0, colors: [accent, glow, '#ffffff', userColor(me)] })
      later(() => sfx.play('cheer'), 200)
      later(() => submitOnce(`hidden:${activity.id}`, payload), 700)
    }
  }
  const decoy = (el: HTMLElement) => {
    oops(el, { volume: 0.4 })
    setPopup((p) => ({ text: t('game.hidden.notOnList'), color: '#9aa7c7', k: p.k + 1 }))
  }

  // notice others' finds
  const seen = useRef<Set<string>>(new Set())
  useEffect(() => {
    for (const it of layout.items) {
      const f = finder(it.name)
      if (f && !seen.current.has(it.name)) {
        seen.current.add(it.name)
        if (f !== me && !myFinds.current.has(it.name)) {
          sfx.play('pop')
          setPopup((p) => ({ text: `${f} found ${it.name}`, color: userColor(f), k: p.k + 1 }))
          const el = stageRef.current?.querySelector<HTMLElement>(`[data-spot="${it.spot.i}"]`)
          good(el, { sound: null, count: 10, colors: [userColor(f), '#ffffff'] })
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared])

  const festive = dark ? ['#9df5e2', '#b9a7ff', accent, '#7fb0ff'] : ['#b8323f', '#2f7a4f', '#e5b454', accent]

  return (
    <PaperStage theme={theme} accent={accent}>
      <style>{CSS}</style>
      <div className="absolute inset-0 flex flex-col gap-2 px-2 pt-11 pb-2 sm:px-4 phone-l:flex-row phone-l:pt-8 phone-l:pb-1.5" style={cssVars({ '--glow': glow })}>
        {/* the list */}
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-1.5 phone-l:w-[30%] phone-l:flex-col phone-l:flex-nowrap phone-l:items-stretch phone-l:overflow-y-auto">
          <div className="pp-card fb-tag flex items-center gap-2 px-3 py-1.5 text-sm font-bold phone-l:px-2 phone-l:py-1 phone-l:text-xs">
            <span className="font-display text-base font-normal phone-l:text-sm">{room}</span>
            <span className="pp-dash px-1.5">{foundCount}/{required}</span>
            <span className="inline-flex items-center gap-1 opacity-80"><SandGlass className="text-xs" />{fmtTime(elapsed)}</span>
          </div>
          <div className="pp-card flex max-w-full flex-wrap gap-1 px-2 py-1.5 phone-l:flex-col phone-l:flex-nowrap">
            {items.map((it) => {
              const f = finder(it.name)
              return (
                <span key={it.name} title={f ? t('game.foundBy', { name: f }) : undefined} className={`rounded-full px-2 py-0.5 text-xs font-bold ${f ? 'pp-pop text-white line-through decoration-2 [text-shadow:0_1px_1px_rgb(0_0_0/0.4)]' : 'pp-dash'}`} style={f ? { background: userColor(f) } : undefined}>
                  {f ? '✓ ' : '◦ '}{it.name}{f && <span className="ml-1 text-[10px] opacity-85">({f === me ? t('game.you') : f})</span>}
                </span>
              )
            })}
          </div>
          <p className="text-center text-[11px] font-bold opacity-70 max-sm:hidden phone-l:hidden">
            {t('game.hidden.tapSpot')}{perks.scout && elapsed < 20 ? ` ${t('game.hidden.scout', { n: Math.ceil(20 - elapsed) })}` : ''}
          </p>
        </div>

        {/* the diorama */}
        <div className="relative flex min-h-0 flex-1 items-center justify-center [container-type:size]">
          <div ref={stageRef} className="pp-card relative overflow-hidden" style={{ aspectRatio: '5 / 3', width: 'min(100cqw, calc(100cqh * 5 / 3))', rotate: '-0.3deg', containerType: 'inline-size' }}>
            <Parlour dark={dark} accent={accent} />
            {layout.decoys.map((d, k) => (
              <button key={`d${k}`} type="button" data-spot={d.spot.i} aria-label={t('game.hidden.tucked')} className="hp-spot" style={{ left: `${d.spot.x / 10}%`, top: `${d.spot.y / 6}%` }} onClick={(e) => decoy(e.currentTarget)}>
                <span className="hp-item">{ASSET_EMOJI[d.asset] ?? '⭐'}</span>
                <Flap kind={d.spot.flap} dark={dark} c={festive[k % festive.length]} />
              </button>
            ))}
            {layout.items.map((it, k) => {
              const f = finder(it.name)
              return (
                <button key={it.name} type="button" data-spot={it.spot.i} aria-label={f ? t('game.hidden.foundByAria', { item: it.name, name: f }) : t('game.hidden.tucked')} aria-disabled={!!f || undefined} className="hp-spot" data-found={f ? '' : undefined} data-scout={scoutTarget === it.name ? '' : undefined}
                  style={{ left: `${it.spot.x / 10}%`, top: `${it.spot.y / 6}%`, ...cssVars({ '--c': f ? userColor(f) : accent }) }} onClick={(e) => find(it.name, e.currentTarget)}>
                  <span className="hp-ring" />
                  <span className="hp-item">{ASSET_EMOJI[it.asset] ?? '⭐'}</span>
                  <Flap kind={it.spot.flap} dark={dark} c={festive[(k + 2) % festive.length]} />
                  {f && <span className="hp-tag pp-pop" style={{ background: userColor(f) }}>{it.name} · {f === me ? t('game.you') : f}</span>}
                </button>
              )
            })}
            {popup.text && (
              <div key={popup.k} className="pointer-events-none absolute inset-x-0 top-[18%] flex justify-center">
                <span className="hp-pop font-display text-3xl sm:text-4xl phone-l:text-2xl" style={{ color: popup.color, textShadow: '0 2px 0 rgba(40,20,5,.65), 0 0 18px rgba(255,255,255,.5)' }}>{popup.text}</span>
              </div>
            )}
          </div>
          {(done || lastResult?.ok || busy) && (
            <div className="absolute inset-x-2 bottom-2 flex justify-center">
              {busy || lastResult ? <ResultBanner result={lastResult} theme={theme} accent={accent} busy={busy} className="max-w-lg" />
                : <div className="pp-card pp-pop px-4 py-2 font-display text-xl">{t('game.hidden.allFoundBig')}</div>}
            </div>
          )}
        </div>
      </div>
    </PaperStage>
  )
}
