/**
 * The storybook's link-preview card (1200×630): a gilt-framed clothbound cover with the tale's title,
 * the friends' names, a ribbon of numbers and a little tree hung with one bauble per friend (their colours).
 * Satori-friendly: the artwork is a single SVG data-URI, the text a flex overlay; no emoji, no custom fonts.
 */
import type { CoverInfo } from './server'
import { en } from '@/lib/i18n/en'
import { makeT, type TFn } from '@/lib/i18n/dict'

export const COVER_SIZE = { width: 1200, height: 630 }

const PAL = {
  cosy: { cloth: ['#5a1820', '#7a2430', '#3d0f16'], gild: '#e9c06a', gildDim: '#a8803a', ink: '#fff4df', sub: '#f3d9b0', ribbon: '#2f6b4f', ribbonInk: '#fff4df', tree: '#2f6b4f', treeHi: '#4f8f6a', snow: '#fff8ee', glow: '#ffcf6b' },
  spooky: { cloth: ['#17112e', '#241a45', '#0b0819'], gild: '#9fe8dc', gildDim: '#4f8f86', ink: '#f1edff', sub: '#c9bff0', ribbon: '#5b48a8', ribbonInk: '#f1edff', tree: '#21414a', treeHi: '#3a6670', snow: '#dfe5f5', glow: '#8ff5e0' },
} as const

const f = (n: number) => n.toFixed(1)

function art(c: CoverInfo): string {
  const P = PAL[c.mood]
  const W = COVER_SIZE.width, H = COVER_SIZE.height
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`
  s += `<defs>
    <radialGradient id="cl" cx="0.35" cy="0.3" r="0.9"><stop offset="0" stop-color="${P.cloth[1]}"/><stop offset="0.6" stop-color="${P.cloth[0]}"/><stop offset="1" stop-color="${P.cloth[2]}"/></radialGradient>
    <linearGradient id="sp" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity="0.55"/><stop offset="0.6" stop-color="#000" stop-opacity="0.1"/><stop offset="1" stop-color="#fff" stop-opacity="0.06"/></linearGradient>
    <radialGradient id="gl"><stop offset="0" stop-color="${P.glow}" stop-opacity="0.55"/><stop offset="1" stop-color="${P.glow}" stop-opacity="0"/></radialGradient>
  </defs>`
  s += `<rect width="${W}" height="${H}" fill="url(#cl)"/>`
  // cloth weave
  for (let y = 0; y < H; y += 6) s += `<rect x="0" y="${y}" width="${W}" height="1" fill="#fff" opacity="0.025"/>`
  // spine
  s += `<rect width="64" height="${H}" fill="url(#sp)"/>`
  for (const y of [70, 560]) s += `<rect x="0" y="${y}" width="64" height="6" fill="${P.gild}" opacity="0.8"/>`
  // gilt double frame
  s += `<rect x="96" y="30" width="${W - 126}" height="${H - 60}" rx="14" fill="none" stroke="${P.gild}" stroke-width="3"/>`
  s += `<rect x="108" y="42" width="${W - 150}" height="${H - 84}" rx="10" fill="none" stroke="${P.gildDim}" stroke-width="1.5"/>`
  // corner fleurons
  for (const [x, y, rx, ry] of [[108, 42, 1, 1], [W - 42, 42, -1, 1], [108, H - 42, 1, -1], [W - 42, H - 42, -1, -1]] as const) {
    s += `<path d="M${x} ${y + ry * 46} Q${x + rx * 6} ${y + ry * 6} ${x + rx * 46} ${y} M${x + rx * 14} ${y + ry * 30} q${rx * 10} ${-ry * 4} ${rx * 16} ${-ry * 16}" stroke="${P.gild}" stroke-width="2.4" fill="none"/>`
    s += `<circle cx="${x + rx * 18}" cy="${y + ry * 18}" r="4" fill="${P.gild}"/>`
  }
  // the little tree, one bauble per friend
  const tx = 970, base = 520
  s += `<circle cx="${tx}" cy="${base - 190}" r="210" fill="url(#gl)" opacity="0.6"/>`
  s += `<rect x="${tx - 12}" y="${base - 6}" width="24" height="30" fill="#4a2e22"/>`
  const tiers: [number, number, number][] = [[base - 330, base - 210, 70], [base - 270, base - 120, 115], [base - 200, base, 165]]
  for (const [top, bot, hw] of tiers) {
    s += `<path d="M${tx} ${top} Q${tx + hw * 0.4} ${top + (bot - top) * 0.6} ${tx + hw} ${bot} Q${tx} ${bot + 18} ${tx - hw} ${bot} Q${tx - hw * 0.4} ${top + (bot - top) * 0.6} ${tx} ${top}Z" fill="${P.tree}"/>`
    s += `<path d="M${tx - hw * 0.9} ${bot - 4} Q${tx} ${bot + 14} ${tx + hw * 0.9} ${bot - 4}" stroke="${P.snow}" stroke-width="7" fill="none" stroke-linecap="round" opacity="0.85"/>`
    s += `<path d="M${tx} ${top + 10} Q${tx + hw * 0.3} ${top + (bot - top) * 0.55} ${tx + hw * 0.55} ${bot - 20}" stroke="${P.treeHi}" stroke-width="3" fill="none" opacity="0.6"/>`
  }
  // garland
  s += `<path d="M${tx - 100} ${base - 170} Q${tx} ${base - 120} ${tx + 110} ${base - 180} M${tx - 140} ${base - 70} Q${tx} ${base - 20} ${tx + 150} ${base - 80}" stroke="${P.gild}" stroke-width="2.5" fill="none" opacity="0.8"/>`
  const slots: [number, number][] = [[tx - 40, base - 240], [tx + 50, base - 225], [tx - 80, base - 140], [tx + 75, base - 135], [tx - 120, base - 45], [tx + 115, base - 50], [tx, base - 95], [tx + 10, base - 290]]
  const colors = c.colors.length ? c.colors : ['#c9473f', '#e9c06a', '#6ec8ff']
  colors.slice(0, slots.length).forEach((col, i) => {
    const [x, y] = slots[i]!
    const safe = /^#[0-9a-f]{3,8}$/i.test(col) ? col : '#c9473f'
    s += `<rect x="${x - 4}" y="${y - 19}" width="8" height="6" rx="1.5" fill="${P.gild}"/>`
    s += `<circle cx="${x}" cy="${y}" r="15" fill="${safe}" stroke="${P.gild}" stroke-width="1.5"/>`
    s += `<circle cx="${x - 5}" cy="${y - 5}" r="4" fill="#fff" opacity="0.55"/>`
  })
  // star (lit when the tale was won)
  const sy = base - 345, lit = c.win !== false
  s += `<circle cx="${tx}" cy="${sy}" r="${lit ? 44 : 0}" fill="url(#gl)"/>`
  s += `<path d="M${tx} ${sy - 24} L${tx + 7} ${sy - 7} L${tx + 24} ${sy - 6} L${tx + 11} ${sy + 5} L${tx + 15} ${sy + 22} L${tx} ${sy + 12} L${tx - 15} ${sy + 22} L${tx - 11} ${sy + 5} L${tx - 24} ${sy - 6} L${tx - 7} ${sy - 7}Z" fill="${lit ? P.gild : P.gildDim}"/>`
  // snow
  let seed = 0
  for (let i = 0; i < c.code.length; i++) seed = (seed * 31 + c.code.charCodeAt(i)) >>> 0
  const rnd = () => { seed = (Math.imul(seed ^ (seed >>> 15), 2246822507) + 0x6d2b79f5) >>> 0; return seed / 4294967296 }
  for (let i = 0; i < 70; i++) s += `<circle cx="${f(110 + rnd() * (W - 160))}" cy="${f(50 + rnd() * (H - 100))}" r="${f(0.8 + rnd() * 2.2)}" fill="${P.snow}" opacity="${f(0.15 + rnd() * 0.45)}"/>`
  if (c.mood === 'spooky') {
    s += `<circle cx="1080" cy="120" r="34" fill="#eef4ff" opacity="0.9"/><circle cx="1080" cy="120" r="70" fill="url(#gl)" opacity="0.5"/>`
    s += `<path d="M${W - 42} 42 L${W - 110} 100 M${W - 42} 42 L${W - 80} 120 M${W - 42} 42 L${W - 130} 60 M${W - 60} 58 q-10 14 -24 10 M${W - 78} 74 q-14 20 -36 10" stroke="${P.gild}" stroke-width="1" fill="none" opacity="0.5"/>`
  }
  s += `</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}`
}

/** `t`: the viewer's translator (link-preview crawlers carry no language cookie, so English by default). */
export function CoverCard({ c, t = makeT(en) }: { c: CoverInfo; t?: TFn }) {
  const P = PAL[c.mood]
  const title = c.title.length > 56 ? c.title.slice(0, 53) + '…' : c.title
  const titleSize = title.length <= 18 ? 80 : title.length <= 30 ? 64 : 50
  const friends = (() => {
    const n = c.friends
    if (!n.length) return t('chronicle.cover.bandOfFriends')
    if (n.length === 1) return c.stats ? n[0]! : t('chronicle.cover.andFriends', { name: n[0]! })
    const line = `${n.slice(0, -1).join(', ')} & ${n[n.length - 1]}`
    return line.length > 70 ? t('chronicle.cover.andMore', { names: n.slice(0, 3).join(', '), n: n.length - 3 }) : line
  })()
  const tag = c.tagline.length > 110 ? c.tagline.slice(0, 107).trimEnd() + '…' : c.tagline
  const stats = c.stats ?? (c.finished ? t('chronicle.cover.finishedStats') : t('chronicle.cover.unfinishedStats'))
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', position: 'relative', background: P.cloth[0] }}>
      {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
      <img src={art(c)} width={COVER_SIZE.width} height={COVER_SIZE.height} style={{ position: 'absolute', top: 0, left: 0 }} />
      <div style={{ display: 'flex', flexDirection: 'column', padding: '78px 0 0 150px', width: 760 }}>
        <div style={{ display: 'flex', color: P.gild, fontSize: 20, letterSpacing: 6, textTransform: 'uppercase' }}>
          {c.mood === 'spooky' ? t('chronicle.cover.kickerSpooky') : t('chronicle.cover.kickerCosy')}
        </div>
        <div style={{ display: 'flex', marginTop: 24, color: P.ink, fontSize: titleSize, lineHeight: 1.04, letterSpacing: -1, textShadow: '0 3px 0 rgba(0,0,0,.35)' }}>{title}</div>
        {tag ? <div style={{ display: 'flex', marginTop: 16, color: P.sub, fontSize: 26, lineHeight: 1.3, fontStyle: 'italic' }}>{tag}</div> : null}
        <div style={{ display: 'flex', alignItems: 'center', marginTop: 30, gap: 14 }}>
          <div style={{ display: 'flex', width: 54, height: 2, background: P.gild }} />
          <div style={{ display: 'flex', color: P.gild, fontSize: 18, letterSpacing: 4, textTransform: 'uppercase' }}>{c.mood === 'spooky' ? t('chronicle.cover.bravedBy') : t('chronicle.cover.keptBy')}</div>
          <div style={{ display: 'flex', width: 54, height: 2, background: P.gild }} />
        </div>
        <div style={{ display: 'flex', marginTop: 10, color: P.ink, fontSize: 34, lineHeight: 1.2 }}>{friends}</div>
        <div style={{ display: 'flex', marginTop: 30 }}>
          <div style={{ display: 'flex', background: P.ribbon, color: P.ribbonInk, fontSize: 26, padding: '10px 30px 12px', borderRadius: 6, border: `2px solid ${P.gild}`, boxShadow: '0 4px 0 rgba(0,0,0,.35)' }}>
            {stats}
          </div>
        </div>
      </div>
    </div>
  )
}
