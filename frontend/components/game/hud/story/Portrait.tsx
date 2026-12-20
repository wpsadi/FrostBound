'use client'
/**
 * Procedural cameo portraits drawn from an NPC/player look — no external images.
 * human · elf · animal · snowman · spirit · automaton (+ 'stranger' monogram for minor cast).
 * Every portrait blinks and breathes on its own clock (seeded), so a row of them feels alive.
 */
import { useId, type ReactNode } from 'react'
import { hashStr, type PortraitLook } from './cast'
import { StoryStyles } from './StoryStyles'

// ───────────── colour helpers ─────────────
function rgb(hex: string): [number, number, number] {
  let h = hex.replace('#', '')
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  const n = parseInt(h, 16)
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [128, 128, 128]
}
/** amt < 0 darkens toward black, > 0 lightens toward white */
function shade(hex: string, amt: number): string {
  const [r, g, b] = rgb(hex)
  const f = (c: number) => Math.round(amt < 0 ? c * (1 + amt) : c + (255 - c) * amt)
  return `rgb(${f(r)}, ${f(g)}, ${f(b)})`
}

const SKINS = ['#f6d3b8', '#eec19f', '#d9a27c', '#b97c55', '#8d5a3b', '#f3c9a6', '#6e452c']
const HAIRS = ['#3b2418', '#6b3d22', '#a8642f', '#d9b36a', '#e8e1d6', '#2b2b35', '#8c2f1e', '#c9c3bb']
const INK = '#2a1a12'

type Parts = { skin: string; hair: string; style: number; beard: boolean; floppy: boolean; delay: number }
function partsFor(seed: string): Parts {
  const h = hashStr(seed || '?')
  return {
    skin: SKINS[h % SKINS.length]!,
    hair: HAIRS[(h >>> 5) % HAIRS.length]!,
    style: (h >>> 9) % 4,
    beard: (h >>> 13) % 5 === 0,
    floppy: ((h >>> 3) & 1) === 0,
    delay: ((h >>> 17) % 4000) / 1000,
  }
}

export type PortraitProps = {
  look: PortraitLook
  /** px */
  size?: number
  className?: string
  /** accessible label; omit for decorative portraits */
  label?: string
  /** draw the gilded / silvered rim */
  ring?: boolean
}

export function Portrait({ look, size = 72, className = '', label, ring = true }: PortraitProps) {
  const raw = useId()
  const id = 'p' + raw.replace(/[^a-zA-Z0-9]/g, '')
  const p = partsFor(look.seed)
  const bgTop = shade(look.secondary, 0.55)
  const bgBot = shade(look.primary, -0.45)
  const anim = { animationDelay: `${-p.delay}s` }

  let figure: ReactNode
  switch (look.kind) {
    case 'animal': figure = <Animal look={look} p={p} anim={anim} />; break
    case 'snowman': figure = <Snowman look={look} anim={anim} />; break
    case 'spirit': figure = <Spirit look={look} id={id} anim={anim} />; break
    case 'automaton': figure = <Automaton look={look} id={id} anim={anim} />; break
    case 'stranger': figure = <Stranger look={look} />; break
    default: figure = <Person look={look} p={p} anim={anim} elf={look.kind === 'elf'} />
  }

  return (
    <span className={`relative inline-block shrink-0 ${className}`} style={{ width: size, height: size }}>
      <StoryStyles />
      <svg viewBox="0 0 100 100" width={size} height={size} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} className="block overflow-visible drop-shadow-[0_4px_6px_rgba(0,0,0,0.45)]">
        <defs>
          <radialGradient id={`${id}bg`} cx="50%" cy="30%" r="75%">
            <stop offset="0%" stopColor={bgTop} />
            <stop offset="100%" stopColor={bgBot} />
          </radialGradient>
          <clipPath id={`${id}clip`}><circle cx="50" cy="50" r="46" /></clipPath>
        </defs>
        <circle cx="50" cy="50" r="46" fill={`url(#${id}bg)`} />
        {/* tiny snow specks in the background */}
        <g opacity="0.55" fill="#fff">
          <circle cx="20" cy="26" r="1.1" /><circle cx="80" cy="22" r="1.4" /><circle cx="74" cy="40" r="0.9" /><circle cx="27" cy="44" r="0.8" /><circle cx="86" cy="58" r="1" />
        </g>
        <g clipPath={`url(#${id}clip)`}>
          <g className={look.kind === 'spirit' ? 'fbs-wisp' : 'fbs-breathe'} style={anim}>{figure}</g>
        </g>
        {/* inner vignette + rim */}
        <circle cx="50" cy="50" r="45" fill="none" stroke="rgba(0,0,0,0.28)" strokeWidth="3" />
        {ring && (
          <>
            <circle cx="50" cy="50" r="47.5" fill="none" style={{ stroke: 'var(--rim)' }} strokeWidth="3.5" />
            <circle cx="50" cy="50" r="49.3" fill="none" stroke="rgba(0,0,0,0.35)" strokeWidth="0.8" />
            <path d="M18 24 A40 40 0 0 1 50 6" fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="1.4" strokeLinecap="round" />
          </>
        )}
      </svg>
    </span>
  )
}

type Anim = { animationDelay: string }

function Eyes({ y = 48, dx = 8, anim, glow }: { y?: number; dx?: number; anim: Anim; glow?: string }) {
  return (
    <g className="fbs-blink" style={anim}>
      <circle cx={50 - dx} cy={y} r="2.5" fill={glow ?? INK} />
      <circle cx={50 + dx} cy={y} r="2.5" fill={glow ?? INK} />
      {!glow && (
        <>
          <circle cx={50 - dx + 0.8} cy={y - 0.9} r="0.8" fill="#fff" />
          <circle cx={50 + dx + 0.8} cy={y - 0.9} r="0.8" fill="#fff" />
        </>
      )}
    </g>
  )
}

function Cheeks({ y = 55, dx = 13 }: { y?: number; dx?: number }) {
  return (
    <g fill="#ff7f7f" opacity="0.42">
      <ellipse cx={50 - dx} cy={y} rx="4" ry="2.6" />
      <ellipse cx={50 + dx} cy={y} rx="4" ry="2.6" />
    </g>
  )
}

/** Head-top accessories, positioned for a head whose crown is at y≈24 (use `dy` to shift). */
function Headwear({ look, dy = 0 }: { look: PortraitLook; dy?: number }) {
  const s = look.secondary
  const pr = look.primary
  switch (look.accessory) {
    case 'beanie':
      return (
        <g transform={`translate(0 ${dy})`}>
          <path d="M29 40 C28 21 40 14 50 14 C60 14 72 21 71 40 Z" fill={s} />
          <path d="M36 20 L36 38 M43 16 L43 38 M50 15 L50 38 M57 16 L57 38 M64 20 L64 38" stroke={shade(s, -0.18)} strokeWidth="1.2" />
          <rect x="27" y="34" width="46" height="8" rx="4" fill={shade(s, -0.25)} />
          <circle cx="50" cy="13" r="5.5" fill="#fbf7ef" />
        </g>
      )
    case 'santa':
      return (
        <g transform={`translate(0 ${dy})`}>
          <path d="M29 38 C30 20 44 12 56 14 C66 16 74 22 80 34 L74 36 C70 28 64 24 60 24 L71 38 Z" fill="#c8323f" />
          <rect x="26" y="33" width="48" height="8" rx="4" fill="#fbf7ef" />
          <circle cx="78" cy="36" r="5" fill="#fbf7ef" />
        </g>
      )
    case 'top-hat':
      return (
        <g transform={`translate(0 ${dy})`}>
          <rect x="35" y="4" width="30" height="27" rx="2" fill="#221d28" />
          <rect x="35" y="22" width="30" height="5" fill={s} />
          <ellipse cx="50" cy="31" rx="24" ry="4" fill="#1a161f" />
          <path d="M38 7 L38 20" stroke="rgba(255,255,255,0.2)" strokeWidth="2" />
        </g>
      )
    case 'crown':
      return (
        <g transform={`translate(0 ${dy})`}>
          <path d="M32 30 L33 13 L41.5 22 L50 9 L58.5 22 L67 13 L68 30 Z" fill="#e8b84a" stroke="#a87620" strokeWidth="1.2" strokeLinejoin="round" />
          <circle cx="50" cy="24" r="2.6" fill={s} /><circle cx="40" cy="26" r="1.8" fill={pr} /><circle cx="60" cy="26" r="1.8" fill={pr} />
          <circle cx="50" cy="9" r="1.8" fill="#fff3c4" />
        </g>
      )
    case 'antlers':
      return (
        <g transform={`translate(0 ${dy})`} stroke="#7a4e2b" strokeWidth="3.2" strokeLinecap="round" fill="none">
          <path d="M37 28 C33 18 30 12 26 6 M31 16 L22 14 M28 10 L30 3" />
          <path d="M63 28 C67 18 70 12 74 6 M69 16 L78 14 M72 10 L70 3" />
        </g>
      )
    case 'earmuffs':
      return (
        <g transform={`translate(0 ${dy})`}>
          <path d="M30 46 C28 22 72 22 70 46" fill="none" stroke={shade(s, -0.3)} strokeWidth="3" />
          <circle cx="29" cy="47" r="7" fill={s} /><circle cx="71" cy="47" r="7" fill={s} />
          <circle cx="27" cy="45" r="2.2" fill="rgba(255,255,255,0.5)" /><circle cx="69" cy="45" r="2.2" fill="rgba(255,255,255,0.5)" />
        </g>
      )
    default:
      return null
  }
}

function Scarf({ color, y = 70 }: { color: string; y?: number }) {
  return (
    <g>
      <path d={`M31 ${y} Q50 ${y + 10} 69 ${y} L70 ${y + 8} Q50 ${y + 18} 30 ${y + 8} Z`} fill={color} />
      <path d={`M58 ${y + 9} L63 ${y + 30} L71 ${y + 28} L66 ${y + 7} Z`} fill={shade(color, -0.12)} />
      <path d={`M38 ${y + 4} L38 ${y + 12} M46 ${y + 6} L46 ${y + 14} M54 ${y + 6} L54 ${y + 14} M62 ${y + 3} L62 ${y + 11}`} stroke="rgba(255,255,255,0.4)" strokeWidth="2" />
    </g>
  )
}

function Glasses({ y = 48, dx = 8 }: { y?: number; dx?: number }) {
  return (
    <g fill="rgba(220,240,255,0.18)" stroke="#3a2a20" strokeWidth="1.6">
      <circle cx={50 - dx} cy={y} r="5.6" /><circle cx={50 + dx} cy={y} r="5.6" />
      <path d={`M${50 - dx + 5.6} ${y} Q50 ${y - 2.5} ${50 + dx - 5.6} ${y}`} fill="none" />
    </g>
  )
}

const HAIR_FRONT = [
  'M30 46 C29 27 40 20 50 20 C61 20 71 27 70 46 C66 36 58 31 50 32 C42 31 34 36 30 46 Z',
  'M30 44 C30 25 42 20 52 21 C63 22 71 30 70 44 C62 40 54 32 52 27 C48 34 38 40 30 44 Z',
  'M29 50 C27 28 40 19 50 19 C60 19 73 28 71 50 L68 50 C68 36 60 31 50 31 C40 31 32 36 32 50 Z',
  'M31 42 C31 28 41 22 50 22 C59 22 69 28 69 42 C64 34 57 30 50 30 C43 30 36 34 31 42 Z',
]

function Person({ look, p, anim, elf }: { look: PortraitLook; p: Parts; anim: Anim; elf: boolean }) {
  const hooded = look.accessory === 'hood'
  const skinShade = shade(p.skin, -0.18)
  return (
    <g>
      {/* coat + shoulders */}
      <path d="M12 104 C14 80 30 70 50 70 C70 70 86 80 88 104 Z" fill={look.primary} />
      <path d="M50 70 L50 104" stroke={shade(look.primary, -0.25)} strokeWidth="1.5" />
      <circle cx="50" cy="84" r="1.6" fill={look.secondary} /><circle cx="50" cy="93" r="1.6" fill={look.secondary} />
      {look.accessory === 'apron' && (
        <g>
          <path d="M37 76 L63 76 L66 104 L34 104 Z" fill={look.secondary} />
          <path d="M37 76 L33 70 M63 76 L67 70" stroke={look.secondary} strokeWidth="2.4" />
          <rect x="44" y="86" width="12" height="8" rx="2" fill={shade(look.secondary, -0.12)} />
        </g>
      )}
      {hooded && <circle cx="50" cy="46" r="27" fill={shade(look.primary, -0.12)} />}
      {/* long hair behind */}
      {!hooded && p.style === 2 && <path d="M29 46 C26 60 28 70 34 72 L66 72 C72 70 74 60 71 46 Z" fill={shade(p.hair, -0.1)} />}
      <rect x="44" y="60" width="12" height="13" rx="4" fill={skinShade} />
      {/* ears */}
      {elf ? (
        <g fill={p.skin}>
          <path d="M31 44 L17 36 L30 53 Z" /><path d="M69 44 L83 36 L70 53 Z" />
        </g>
      ) : (
        <g fill={p.skin}><circle cx="30" cy="49" r="4.2" /><circle cx="70" cy="49" r="4.2" /></g>
      )}
      <ellipse cx="50" cy="47" rx="20" ry="22" fill={p.skin} />
      {!hooded && <path d={HAIR_FRONT[p.style]!} fill={p.hair} />}
      {!hooded && p.style === 3 && <circle cx="50" cy="20" r="7" fill={p.hair} />}
      {hooded && <path d="M25 50 C24 26 38 19 50 19 C62 19 76 26 75 50 C70 34 62 29 50 29 C38 29 30 34 25 50 Z" fill={look.primary} />}
      <Eyes anim={anim} />
      <path d="M41 42 Q43 40.5 45 42 M55 42 Q57 40.5 59 42" stroke={shade(p.hair, -0.2)} strokeWidth="1.3" fill="none" strokeLinecap="round" />
      <Cheeks />
      <path d="M49 50 Q50.5 53 52 51" stroke={skinShade} strokeWidth="1.4" fill="none" strokeLinecap="round" />
      {p.beard && !elf ? (
        <path d="M33 52 C34 66 42 71 50 71 C58 71 66 66 67 52 C62 58 56 59 50 58 C44 59 38 58 33 52 Z" fill={p.hair} />
      ) : null}
      <path d="M45 57.5 Q50 61.5 55 57.5" stroke={INK} strokeWidth="1.6" fill="none" strokeLinecap="round" />
      {look.accessory === 'glasses' && <Glasses />}
      {(look.accessory === 'scarf' || look.scarf) && <Scarf color={look.secondary} />}
      <Headwear look={look} />
    </g>
  )
}

/** Which creature an animal NPC is (from `look.species`); unknown/missing → the generic critter. */
export type PortraitSpecies = 'cat' | 'dog' | 'fox' | 'bird' | 'owl' | 'penguin' | 'deer' | 'rodent' | 'rabbit' | 'bear' | 'seal' | 'hoofed' | 'marten'
const SPECIES = new Set<string>(['cat', 'dog', 'fox', 'bird', 'owl', 'penguin', 'deer', 'rodent', 'rabbit', 'bear', 'seal', 'hoofed', 'marten'])
function speciesOf(look: PortraitLook): PortraitSpecies | null {
  const s = (look as PortraitLook & { species?: string | null }).species
  return s && SPECIES.has(s) ? (s as PortraitSpecies) : null
}

const PINK = '#f2a0ae'
const BEAK = '#eea43a'
const SNOWY = '#fbf7ef'

function Whiskers({ y, dx = 9, len = 15, n = 3 }: { y: number; dx?: number; len?: number; n?: number }) {
  const rows = Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * 3.2)
  return (
    <g stroke={INK} strokeWidth="0.8" strokeLinecap="round" opacity="0.55" fill="none">
      {rows.map((d) => (
        <path key={d} d={`M${50 - dx} ${y + d * 0.5} L${50 - dx - len} ${y + d * 1.6 - 1} M${50 + dx} ${y + d * 0.5} L${50 + dx + len} ${y + d * 1.6 - 1}`} />
      ))}
    </g>
  )
}

/** Accessories every animal shares (glasses / scarf / apron / hood / hats). */
function AnimalAccessories({ look, eyeY = 46, eyeDx = 9, hatDy = 4 }: { look: PortraitLook; eyeY?: number; eyeDx?: number; hatDy?: number }) {
  return (
    <>
      {look.accessory === 'glasses' && <Glasses y={eyeY} dx={eyeDx} />}
      {look.accessory === 'scarf' && <Scarf color={look.secondary === look.primary ? '#c8323f' : shade(look.secondary, -0.35)} y={70} />}
      {look.accessory === 'apron' && <path d="M38 80 L62 80 L64 104 L36 104 Z" fill={look.secondary} />}
      {look.accessory === 'hood' && <path d="M26 54 C24 30 38 24 50 24 C62 24 76 30 74 54 C70 38 62 33 50 33 C38 33 30 38 26 54 Z" fill={shade(look.secondary, -0.3)} />}
      <Headwear look={look} dy={hatDy} />
    </>
  )
}

function Animal({ look, p, anim }: { look: PortraitLook; p: Parts; anim: Anim }) {
  const sp = speciesOf(look)
  if (sp) return <Creature look={look} sp={sp} p={p} anim={anim} />
  const fur = look.primary
  const dark = shade(fur, -0.3)
  return (
    <g>
      <path d="M18 104 C20 82 34 74 50 74 C66 74 80 82 82 104 Z" fill={shade(fur, -0.08)} />
      <ellipse cx="50" cy="90" rx="13" ry="12" fill={look.secondary} opacity="0.85" />
      {p.floppy ? (
        <g fill={dark}>
          <path d="M31 34 C20 36 16 52 20 64 C26 66 30 56 33 46 Z" />
          <path d="M69 34 C80 36 84 52 80 64 C74 66 70 56 67 46 Z" />
        </g>
      ) : (
        <g>
          <path d="M30 42 L30 18 L46 32 Z" fill={fur} /><path d="M70 42 L70 18 L54 32 Z" fill={fur} />
          <path d="M33 36 L33 25 L41 32 Z" fill={look.secondary} /><path d="M67 36 L67 25 L59 32 Z" fill={look.secondary} />
        </g>
      )}
      <ellipse cx="50" cy="49" rx="22" ry="20" fill={fur} />
      <ellipse cx="50" cy="59" rx="12" ry="9" fill={look.secondary} />
      <Eyes y={46} dx={9} anim={anim} />
      <ellipse cx="50" cy="54.5" rx="4" ry="2.8" fill={INK} />
      <ellipse cx="49" cy="53.6" rx="1.2" ry="0.7" fill="rgba(255,255,255,0.6)" />
      <path d="M50 57 L50 60 M45.5 61 Q50 64.5 54.5 61" stroke={INK} strokeWidth="1.4" fill="none" strokeLinecap="round" />
      <Cheeks y={56} dx={15} />
      <AnimalAccessories look={look} />
    </g>
  )
}

/** Mirror a left-side shape onto the right (viewBox is 100 wide). */
const Mirror = ({ children }: { children: ReactNode }) => (
  <>
    {children}
    <g transform="translate(100 0) scale(-1 1)">{children}</g>
  </>
)

/** Species portraits: same frame, eye line and hat line as the generic critter, distinct silhouettes. */
function Creature({ look, sp, p, anim }: { look: PortraitLook; sp: PortraitSpecies; p: Parts; anim: Anim }) {
  const fur = look.primary
  const sec = look.secondary
  const dark = shade(fur, -0.3)
  const deep = shade(fur, -0.45)
  const darkFur = rgb(fur).reduce((a, c, i) => a + c * [0.3, 0.59, 0.11][i]!, 0) < 70
  const mouth = (y: number, w = 4.5) => (
    <path d={`M${50 - w} ${y} Q${50 - w / 2} ${y + 2.6} 50 ${y} Q${50 + w / 2} ${y + 2.6} ${50 + w} ${y}`} stroke={INK} strokeWidth="1.3" fill="none" strokeLinecap="round" />
  )
  const nose = (y: number, rx = 4, ry = 2.8, fill = INK) => (
    <>
      <ellipse cx="50" cy={y} rx={rx} ry={ry} fill={fill} />
      <ellipse cx={50 - rx / 4} cy={y - ry / 3} rx={rx / 3.4} ry={ry / 4} fill="rgba(255,255,255,0.6)" />
    </>
  )
  // dark-furred faces (magpies, ravens, black cats) get a soft ring so the eyes still read
  const eyes = (y = 46, dx = 9) => (
    <>
      {darkFur && <g fill={shade(fur, 0.32)}><circle cx={50 - dx} cy={y} r="4.2" /><circle cx={50 + dx} cy={y} r="4.2" /></g>}
      <Eyes y={y} dx={dx} anim={anim} />
    </>
  )
  const shoulders = <path d="M18 104 C20 82 34 74 50 74 C66 74 80 82 82 104 Z" fill={shade(fur, -0.08)} />
  const chest = <ellipse cx="50" cy="90" rx="13" ry="12" fill={sec} opacity="0.85" />

  let body: ReactNode = null
  switch (sp) {
    case 'cat':
      body = (
        <g>
          <path d="M70 104 C88 100 92 82 84 70 C81 66 76 67 77.5 71.5" stroke={dark} strokeWidth="5" fill="none" strokeLinecap="round" />
          {shoulders}{chest}
          <Mirror><path d="M30 44 L31 15 L47 30 Z" fill={fur} /><path d="M33 37 L33.6 22 L42 30.5 Z" fill={PINK} /></Mirror>
          <ellipse cx="50" cy="50" rx="21.5" ry="19" fill={fur} />
          {p.style === 1 && <path d="M44 31.5 L46 38 M50 31 L50 38 M56 31.5 L54 38" stroke={dark} strokeWidth="2" strokeLinecap="round" />}
          {eyes()}
          <ellipse cx="46" cy="58.5" rx="4.8" ry="3.6" fill={sec} /><ellipse cx="54" cy="58.5" rx="4.8" ry="3.6" fill={sec} />
          <path d="M47.3 54 L52.7 54 L50 57.2 Z" fill={PINK} stroke={shade(PINK, -0.35)} strokeWidth="0.6" strokeLinejoin="round" />
          {mouth(59.5, 4)}
          <Whiskers y={57} dx={8} len={16} />
          <Cheeks y={55} dx={15} />
        </g>
      )
      break
    case 'dog':
      body = (
        <g>
          <path d="M72 100 C80 94 86 86 88 76" stroke={fur} strokeWidth="5" fill="none" strokeLinecap="round" />
          {shoulders}{chest}
          <ellipse cx="50" cy="49" rx="21" ry="20" fill={fur} />
          {p.style === 1 && <ellipse cx="59" cy="45" rx="7" ry="6.5" fill={dark} opacity="0.85" />}
          {p.beard && <path d="M44 30 Q50 27 56 30 L54 44 Q50 46 46 44 Z" fill={sec} opacity="0.9" />}
          {eyes()}
          <Mirror><path d="M33 32 C20 32 15 52 19 67 C24 72 31 63 34 50 C35 43 35 37 33 32 Z" fill={dark} /></Mirror>
          <ellipse cx="50" cy="60" rx="11" ry="8.6" fill={sec} />
          {nose(55.4, 4.8, 3.4)}
          <path d="M50 58.5 L50 61.5" stroke={INK} strokeWidth="1.3" strokeLinecap="round" />
          <path d="M47.6 62.5 Q47.4 69.5 50.8 69.5 Q54 69.5 53.4 62.5 Z" fill="#e8708a" stroke={shade('#e8708a', -0.35)} strokeWidth="0.7" />
          <path d="M44.5 62 Q50 65.6 55.5 62" stroke={INK} strokeWidth="1.3" fill="none" strokeLinecap="round" />
          <Cheeks y={56} dx={15} />
        </g>
      )
      break
    case 'fox':
      body = (
        <g>
          <g transform="rotate(24 80 84)">
            <ellipse cx="80" cy="84" rx="10.5" ry="21" fill={fur} />
            <ellipse cx="80" cy="67" rx="7.4" ry="6.4" fill={SNOWY} />
          </g>
          {shoulders}
          <ellipse cx="50" cy="90" rx="12" ry="13" fill={SNOWY} opacity="0.9" />
          <Mirror>
            <path d="M28 44 L25 9 L47 29 Z" fill={fur} />
            <path d="M26 21 L25 9 L33.5 17 Z" fill={deep} />
            <path d="M30.5 37 L29 19 L41 30 Z" fill={SNOWY} opacity="0.8" />
          </Mirror>
          <path d="M28 46 C28 32 38 29 50 29 C62 29 72 32 72 46 C72 52 76 58 80 60 C70 64 62 67 50 67 C38 67 30 64 20 60 C24 58 28 52 28 46 Z" fill={fur} />
          <path d="M22 60 Q34 58 40 54 Q44 66 50 67 Q56 66 60 54 Q66 58 78 60 Q66 70 50 71 Q34 70 22 60 Z" fill={SNOWY} />
          {eyes(45, 9)}
          {nose(57, 3.2, 2.4)}
          {mouth(60.5, 3.5)}
          <Cheeks y={55} dx={17} />
        </g>
      )
      break
    case 'bird':
      body = (
        <g>
          <path d="M70 104 L86 64 L92 66 L79 104 Z" fill={deep} />
          <path d="M76 104 L94 72 L98 76 L84 104 Z" fill={dark} />
          {shoulders}
          <ellipse cx="50" cy="92" rx="15" ry="14" fill={sec} />
          <Mirror><path d="M20 104 C18 88 24 78 34 77 C33 88 30 98 26 104 Z" fill={dark} /><path d="M23 97 C23 90 26 84 31 82" stroke={sec} strokeWidth="2.4" fill="none" strokeLinecap="round" /></Mirror>
          <ellipse cx="50" cy="49" rx="20" ry="19.5" fill={fur} />
          <path d="M48 31 C46 24 42 21 38 21 C43 25 44 28 44.5 32 Z M52 31 C53 25 56 22 60 22 C56 26 55 29 55 32 Z" fill={dark} />
          <ellipse cx="42" cy="38" rx="5" ry="2.4" fill="rgba(255,255,255,0.18)" transform="rotate(-20 42 38)" />
          {eyes(46, 8.5)}
          <path d="M44.5 52.5 L55.5 52.5 L50 62 Z" fill={BEAK} stroke={shade(BEAK, -0.4)} strokeWidth="0.8" strokeLinejoin="round" />
          <path d="M45 52.5 L55 52.5" stroke={shade(BEAK, -0.4)} strokeWidth="0.8" />
          <Cheeks y={55} dx={14} />
        </g>
      )
      break
    case 'owl':
      body = (
        <g>
          {shoulders}
          <ellipse cx="50" cy="92" rx="16" ry="15" fill={sec} />
          <g stroke={dark} strokeWidth="1.4" fill="none" strokeLinecap="round" strokeLinejoin="round" opacity="0.75">
            {[[44, 84], [56, 84], [50, 90], [44, 96], [56, 96]].map(([x, y]) => <path key={`${x}${y}`} d={`M${x! - 3} ${y} L${x} ${y! + 2.5} L${x! + 3} ${y}`} />)}
          </g>
          <Mirror><path d="M18 104 C16 88 22 78 32 76 C32 88 28 98 24 104 Z" fill={dark} /></Mirror>
          <Mirror><path d="M30 38 L25 15 L43 29 Z" fill={deep} /></Mirror>
          <ellipse cx="50" cy="50" rx="23" ry="21" fill={fur} />
          <circle cx="41" cy="48" r="10" fill={sec} /><circle cx="59" cy="48" r="10" fill={sec} />
          <path d="M31 40 Q41 34 50 42 Q59 34 69 40" stroke={dark} strokeWidth="1.6" fill="none" strokeLinecap="round" />
          <g className="fbs-blink" style={anim}>
            {[41, 59].map((x) => (
              <g key={x}>
                <circle cx={x} cy="48" r="6.2" fill="#f2b33d" />
                <circle cx={x} cy="48" r="3.6" fill={INK} />
                <circle cx={x + 1.4} cy="46.4" r="1.3" fill="#fff" />
              </g>
            ))}
          </g>
          <path d="M47 54 L53 54 L50 61 Z" fill={BEAK} stroke={shade(BEAK, -0.4)} strokeWidth="0.8" strokeLinejoin="round" />
          <Cheeks y={58} dx={17} />
        </g>
      )
      return (
        <g>
          {body}
          <AnimalAccessories look={look} eyeY={48} eyeDx={9} hatDy={3} />
        </g>
      )
    case 'penguin':
      body = (
        <g>
          <path d="M16 104 C18 82 32 72 50 72 C68 72 82 82 84 104 Z" fill={fur} />
          <ellipse cx="50" cy="96" rx="19" ry="20" fill={sec} />
          <Mirror><path d="M20 82 C12 88 10 98 12 104 L24 104 C24 96 24 88 26 80 Z" fill={dark} /></Mirror>
          <ellipse cx="50" cy="49" rx="21" ry="20" fill={fur} />
          <path d="M50 46 C46 38 34 38 33 48 C32 58 40 66 50 67 C60 66 68 58 67 48 C66 38 54 38 50 46 Z" fill={sec} />
          <Eyes y={48} dx={8} anim={anim} />
          <path d="M45 54 L55 54 L50 61 Z" fill={BEAK} stroke={shade(BEAK, -0.4)} strokeWidth="0.8" strokeLinejoin="round" />
          <Cheeks y={58} dx={12} />
        </g>
      )
      return (
        <g>
          {body}
          <AnimalAccessories look={look} eyeY={48} eyeDx={8} />
        </g>
      )
    case 'deer':
      body = (
        <g>
          {shoulders}{chest}
          <g fill={sec} opacity="0.75"><circle cx="30" cy="88" r="1.8" /><circle cx="36" cy="82" r="1.5" /><circle cx="68" cy="86" r="1.8" /><circle cx="73" cy="93" r="1.5" /></g>
          {look.accessory !== 'antlers' && (
            <Mirror>
              <path d="M40 31 C36 22 34 16 30 9 M35.5 21 L26 19 M32.5 14 L35 6 M30 9 L24 6" stroke="#8a5a33" strokeWidth="3.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </Mirror>
          )}
          <Mirror>
            <path d="M33 43 C24 33 14 34 9 39 C14 46 24 49 33 48 Z" fill={fur} />
            <path d="M30 43 C24 38 17 38 13 40 C18 44 24 46 30 46 Z" fill={sec} opacity="0.8" />
          </Mirror>
          <path d="M31 45 C31 33 40 28 50 28 C60 28 69 33 69 45 C69 56 64 70 50 71 C36 70 31 56 31 45 Z" fill={fur} />
          <ellipse cx="50" cy="35.5" rx="4" ry="2.6" fill={sec} opacity="0.55" />
          {eyes(46, 8.5)}
          <ellipse cx="50" cy="62" rx="9.5" ry="7.6" fill={sec} />
          {nose(58.5, 4.2, 3)}
          {mouth(63.5, 3.5)}
          <Cheeks y={55} dx={14} />
        </g>
      )
      break
    case 'rodent':
      body = (
        <g>
          <path d="M72 104 C84 98 90 88 86 78 C84 74 80 76 82 80" stroke={shade(fur, -0.15)} strokeWidth="2.6" fill="none" strokeLinecap="round" />
          {shoulders}{chest}
          <Mirror><circle cx="31" cy="31" r="11" fill={fur} /><circle cx="31" cy="31" r="6.8" fill={PINK} /></Mirror>
          <ellipse cx="50" cy="52" rx="20" ry="18" fill={fur} />
          {eyes(47, 8.5)}
          <ellipse cx="50" cy="60" rx="8.4" ry="5.8" fill={sec} />
          <circle cx="50" cy="56.2" r="2.8" fill={PINK} stroke={shade(PINK, -0.35)} strokeWidth="0.6" />
          <rect x="47.4" y="60.6" width="5.2" height="5.2" rx="1" fill={SNOWY} stroke={INK} strokeWidth="0.8" />
          <path d="M50 60.6 L50 65.8" stroke={INK} strokeWidth="0.6" />
          <Whiskers y={58} dx={7} len={15} n={2} />
          <Cheeks y={56} dx={14} />
        </g>
      )
      break
    case 'rabbit': {
      const flop = p.floppy
      body = (
        <g>
          {shoulders}{chest}
          <g transform="rotate(-10 41 36)"><ellipse cx="41" cy="18" rx="6" ry="17" fill={fur} /><ellipse cx="41" cy="19" rx="3.2" ry="12.5" fill={PINK} /></g>
          <g transform={flop ? 'rotate(62 59 34)' : 'rotate(10 59 36)'}><ellipse cx="59" cy="18" rx="6" ry="17" fill={fur} /><ellipse cx="59" cy="19" rx="3.2" ry="12.5" fill={PINK} /></g>
          <ellipse cx="50" cy="52" rx="20" ry="18" fill={fur} />
          <Mirror><path d="M31 56 L25 59 L32 61 Z" fill={fur} /></Mirror>
          {eyes(48, 8.5)}
          <ellipse cx="46.4" cy="60" rx="4.4" ry="3.4" fill={sec} /><ellipse cx="53.6" cy="60" rx="4.4" ry="3.4" fill={sec} />
          <path d="M48 56 L52 56 L50 58.4 Z" fill={PINK} stroke={shade(PINK, -0.35)} strokeWidth="0.6" strokeLinejoin="round" />
          <rect x="48.2" y="61.2" width="3.6" height="3.6" rx="0.8" fill={SNOWY} stroke={INK} strokeWidth="0.7" />
          <Cheeks y={57} dx={13} />
        </g>
      )
      return (
        <g>
          {body}
          <AnimalAccessories look={look} eyeY={48} eyeDx={8.5} hatDy={6} />
        </g>
      )
    }
    case 'bear':
      body = (
        <g>
          <path d="M12 104 C14 80 30 72 50 72 C70 72 86 80 88 104 Z" fill={shade(fur, -0.08)} />
          <ellipse cx="50" cy="92" rx="15" ry="13" fill={sec} opacity="0.7" />
          <Mirror><circle cx="31" cy="31" r="8" fill={fur} /><circle cx="31" cy="31" r="4.6" fill={sec} /></Mirror>
          <ellipse cx="50" cy="50" rx="23" ry="21" fill={fur} />
          {eyes(45, 9)}
          <ellipse cx="50" cy="59" rx="11.5" ry="9" fill={sec} />
          {nose(54.8, 5.2, 3.6)}
          <path d="M50 58 L50 61" stroke={INK} strokeWidth="1.3" strokeLinecap="round" />
          {mouth(61.5, 4)}
          <Cheeks y={56} dx={16} />
        </g>
      )
      break
    case 'seal':
      body = (
        <g>
          <path d="M16 104 C18 84 32 74 50 74 C68 74 82 84 84 104 Z" fill={shade(fur, -0.06)} />
          <ellipse cx="50" cy="96" rx="16" ry="16" fill={sec} opacity="0.8" />
          <Mirror><path d="M22 84 C14 90 12 100 14 104 L26 104 C26 96 27 90 28 84 Z" fill={dark} /></Mirror>
          <ellipse cx="50" cy="50" rx="21" ry="20.5" fill={fur} />
          <ellipse cx="43" cy="37" rx="7" ry="3" fill="rgba(255,255,255,0.22)" transform="rotate(-18 43 37)" />
          <g className="fbs-blink" style={anim}>
            {[41, 59].map((x) => (
              <g key={x}>
                <ellipse cx={x} cy="47" rx="3.6" ry="4" fill={INK} />
                <circle cx={x + 1.2} cy="45.6" r="1.2" fill="#fff" />
                <circle cx={x - 1} cy="48.4" r="0.5" fill="#fff" />
              </g>
            ))}
          </g>
          <circle cx="45.6" cy="59" r="5.6" fill={sec} /><circle cx="54.4" cy="59" r="5.6" fill={sec} />
          {nose(54.6, 3.4, 2.3)}
          <g fill={INK} opacity="0.5">{[[43, 58], [45, 61], [42, 61.5], [57, 58], [55, 61], [58, 61.5]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="0.6" />)}</g>
          <Whiskers y={59.5} dx={9} len={16} />
          <Cheeks y={56} dx={15} />
        </g>
      )
      return (
        <g>
          {body}
          <AnimalAccessories look={look} eyeY={47} eyeDx={9} />
        </g>
      )
    case 'hoofed': {
      const mane = shade(fur, -0.42)
      body = (
        <g>
          {shoulders}{chest}
          <path d="M60 30 C74 36 78 58 74 80 C70 70 66 54 62 42 Z" fill={mane} />
          <Mirror><path d="M34 40 L30 15 L44 30 Z" fill={fur} /><path d="M35 34 L33 21 L41 30 Z" fill={sec} opacity="0.8" /></Mirror>
          <path d="M32 44 C32 32 40 27 50 27 C60 27 68 32 68 44 C68 56 64 72 50 73 C36 72 32 56 32 44 Z" fill={fur} />
          <path d="M40 30 C42 24 48 22 52 23 C56 22 61 26 60 31 C56 29 54 36 50 38 C47 33 43 32 40 30 Z" fill={mane} />
          {eyes(45, 9)}
          <ellipse cx="50" cy="63" rx="11.5" ry="9.4" fill={sec} />
          <ellipse cx="45.5" cy="62" rx="1.4" ry="2" fill={shade(sec, -0.45)} /><ellipse cx="54.5" cy="62" rx="1.4" ry="2" fill={shade(sec, -0.45)} />
          {mouth(67, 4)}
          <Cheeks y={55} dx={14} />
        </g>
      )
      break
    }
    case 'marten':
      body = (
        <g>
          <g transform="rotate(30 80 86)"><ellipse cx="80" cy="86" rx="8" ry="20" fill={dark} /><ellipse cx="80" cy="70" rx="6" ry="6" fill={deep} /></g>
          {shoulders}
          <path d="M34 76 Q50 70 66 76 Q64 96 50 100 Q36 96 34 76 Z" fill={sec} />
          <Mirror><circle cx="32" cy="34" r="7" fill={fur} /><circle cx="32" cy="34" r="3.8" fill={sec} /></Mirror>
          <path d="M30 47 C30 36 39 30 50 30 C61 30 70 36 70 47 C70 56 62 66 50 67 C38 66 30 56 30 47 Z" fill={fur} />
          <path d="M38 64 Q50 72 62 64 Q58 58 50 56 Q42 58 38 64 Z" fill={sec} />
          {eyes(46, 8.5)}
          <ellipse cx="50" cy="60" rx="8" ry="5.6" fill={sec} />
          {nose(57, 3, 2.1)}
          {mouth(61, 3)}
          <Whiskers y={59} dx={7} len={12} n={2} />
          <Cheeks y={55} dx={14} />
        </g>
      )
      break
  }
  return (
    <g>
      {body}
      <AnimalAccessories look={look} />
    </g>
  )
}

function Snowman({ look, anim }: { look: PortraitLook; anim: Anim }) {
  return (
    <g>
      <circle cx="50" cy="104" r="32" fill="#f4f9ff" stroke="#c9d7e6" strokeWidth="1.5" />
      <circle cx="50" cy="84" r="2" fill={INK} /><circle cx="50" cy="94" r="2" fill={INK} />
      <circle cx="50" cy="48" r="21" fill="#f7fbff" stroke="#cdd9e8" strokeWidth="1.5" />
      <path d="M36 38 A18 18 0 0 1 58 30" stroke="#fff" strokeWidth="3" fill="none" opacity="0.9" />
      <Eyes y={45} dx={7} anim={anim} />
      <path d="M50 50 L68 54 L50 55.5 Z" fill="#f08a2c" />
      {[[41, 59], [45, 61.5], [50, 62.3], [55, 61.5], [59, 59]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="1.3" fill={INK} />)}
      <Cheeks y={53} dx={12} />
      <Scarf color={look.accessory === 'scarf' ? look.secondary : look.primary} y={65} />
      {look.accessory === 'glasses' && <Glasses y={45} dx={7} />}
      <Headwear look={look} dy={2} />
    </g>
  )
}

function Spirit({ look, id, anim }: { look: PortraitLook; id: string; anim: Anim }) {
  return (
    <g>
      <defs>
        <radialGradient id={`${id}sp`} cx="50%" cy="35%" r="65%">
          <stop offset="0%" stopColor={shade(look.secondary, 0.6)} stopOpacity="0.95" />
          <stop offset="60%" stopColor={look.primary} stopOpacity="0.8" />
          <stop offset="100%" stopColor={look.primary} stopOpacity="0.15" />
        </radialGradient>
      </defs>
      <circle cx="50" cy="48" r="34" fill={look.secondary} opacity="0.18" />
      <path d="M28 104 C25 74 28 26 50 22 C72 26 75 74 72 104 Q66 94 61 104 Q55.5 94 50 104 Q44.5 94 39 104 Q33.5 94 28 104 Z" fill={`url(#${id}sp)`} />
      <g className="fbs-blink" style={anim}>
        <ellipse cx="42" cy="47" rx="3.6" ry="5" fill={INK} opacity="0.85" />
        <ellipse cx="58" cy="47" rx="3.6" ry="5" fill={INK} opacity="0.85" />
        <circle cx="43" cy="45" r="1.1" fill="#fff" /><circle cx="59" cy="45" r="1.1" fill="#fff" />
      </g>
      <ellipse cx="50" cy="59" rx="3" ry="3.6" fill={INK} opacity="0.7" />
      <Cheeks y={54} dx={14} />
      <g fill="#fff" opacity="0.8">
        <circle cx="24" cy="36" r="1.4" className="fbs-pulse" /><circle cx="78" cy="30" r="1.2" className="fbs-pulse" style={{ animationDelay: '.6s' }} />
      </g>
      {look.accessory === 'glasses' && <Glasses y={47} dx={8} />}
      {look.accessory === 'scarf' && <Scarf color={look.secondary} y={68} />}
      <Headwear look={look} dy={-1} />
    </g>
  )
}

function Automaton({ look, id, anim }: { look: PortraitLook; id: string; anim: Anim }) {
  const metal = look.primary
  return (
    <g>
      <defs>
        <linearGradient id={`${id}mt`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={shade(metal, 0.45)} />
          <stop offset="55%" stopColor={metal} />
          <stop offset="100%" stopColor={shade(metal, -0.4)} />
        </linearGradient>
      </defs>
      <path d="M14 104 C16 84 28 76 50 76 C72 76 84 84 86 104 Z" fill={`url(#${id}mt)`} />
      {[24, 76].map((x) => <circle key={x} cx={x} cy="90" r="1.8" fill={shade(metal, -0.5)} />)}
      <rect x="44" y="64" width="12" height="13" fill={shade(metal, -0.35)} />
      <path d="M44 68 H56 M44 72 H56" stroke={shade(metal, 0.3)} strokeWidth="1" />
      <line x1="50" y1="26" x2="50" y2="14" stroke={shade(metal, -0.3)} strokeWidth="2" />
      <circle cx="50" cy="12" r="3.6" fill={look.secondary} className="fbs-pulse" />
      <rect x="29" y="25" width="42" height="40" rx="10" fill={`url(#${id}mt)`} stroke={shade(metal, -0.45)} strokeWidth="1.5" />
      <rect x="34" y="33" width="32" height="16" rx="7" fill="#1c1a22" />
      <Eyes y={41} dx={8} anim={anim} glow={look.secondary} />
      <circle cx="42" cy="41" r="5" fill={look.secondary} opacity="0.25" /><circle cx="58" cy="41" r="5" fill={look.secondary} opacity="0.25" />
      <path d="M40 56 H60 M40 59 H60" stroke={shade(metal, -0.5)} strokeWidth="1.4" strokeLinecap="round" />
      {[[32, 28], [68, 28], [32, 62], [68, 62]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.4" fill={shade(metal, -0.5)} />)}
      <rect x="24" y="38" width="5" height="12" rx="2" fill={shade(metal, -0.25)} /><rect x="71" y="38" width="5" height="12" rx="2" fill={shade(metal, -0.25)} />
      {look.accessory === 'scarf' && <Scarf color={look.secondary} y={68} />}
      {look.accessory === 'glasses' && <Glasses y={41} dx={8} />}
      <Headwear look={look} dy={2} />
    </g>
  )
}

function Stranger({ look }: { look: PortraitLook }) {
  return (
    <g>
      <path d="M14 104 C16 80 30 72 50 72 C70 72 84 80 86 104 Z" fill={shade(look.primary, -0.35)} />
      <ellipse cx="50" cy="46" rx="18" ry="20" fill={shade(look.primary, -0.25)} />
      <text x="50" y="54" textAnchor="middle" fontSize="24" fill={look.secondary} opacity="0.92" style={{ fontFamily: 'var(--font-display)' }}>{look.initial ?? '?'}</text>
    </g>
  )
}
