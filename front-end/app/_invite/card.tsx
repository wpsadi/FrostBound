/**
 * The shared link-preview card (1200×630) used by app/opengraph-image and room/[code]/opengraph-image.
 * Satori-friendly: the whole winter scene is one SVG data-URI backdrop; the text is a flex overlay.
 * No emoji and no custom fonts (both would be fetched at runtime) — the bundled default face only.
 */

export const OG_SIZE = { width: 1200, height: 630 }

type Mood = "cosy" | "spooky"

const PAL = {
  cosy: {
    sky: ["#0d1734", "#2b2452", "#7a3f58", "#f0a063"], glow: "#ffb46b", moon: "#fff1d0",
    far: "#3a2440", mid: "#22172e", near: "#120b19", snow: "#f6f1ff", snowShade: "#c9c3e6",
    win: "#ffcf6b", win2: "#ff9d5c", star: "#fff6dd", accent: "#ffd58a", pill: "#b8323f", pillText: "#fff4e4",
    ink: "#fff7ea", sub: "#ffe1bd",
  },
  spooky: {
    sky: ["#03050d", "#0d1330", "#1b2a4a", "#2f6b70"], glow: "#7ff0dd", moon: "#eef4ff",
    far: "#18233a", mid: "#0c1324", near: "#04060c", snow: "#d8e2f4", snowShade: "#8fa0c2",
    win: "#8ff5e0", win2: "#c7a6ff", star: "#e6f0ff", accent: "#b9f3ea", pill: "#3a2f63", pillText: "#ece6ff",
    ink: "#f1edff", sub: "#bfe9e2",
  },
} as const

function rng(seedStr: string) {
  let a = 2166136261
  for (let i = 0; i < seedStr.length; i++) a = Math.imul(a ^ seedStr.charCodeAt(i), 16777619)
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const f = (n: number) => n.toFixed(1)

function house(r: () => number, x: number, base: number, w: number, h: number, body: string, P: (typeof PAL)[Mood], lit: number, smoke: boolean) {
  const top = base - h
  const roofH = w * (0.36 + r() * 0.14)
  let s = ""
  // chimney + breath-puff smoke
  const cx = x + w * (0.62 + r() * 0.12)
  s += `<rect x="${f(cx)}" y="${f(top - roofH * 0.75)}" width="${f(w * 0.12)}" height="${f(roofH * 0.75)}" fill="${body}"/>`
  s += `<rect x="${f(cx - 2)}" y="${f(top - roofH * 0.75 - 4)}" width="${f(w * 0.12 + 4)}" height="5" rx="2" fill="${P.snow}"/>`
  if (smoke) for (let i = 0; i < 4; i++) s += `<circle cx="${f(cx + w * 0.06 + i * 9 + r() * 5)}" cy="${f(top - roofH * 0.8 - 14 - i * 17)}" r="${f(6 + i * 3.5)}" fill="${P.snowShade}" opacity="${f(0.22 - i * 0.045)}"/>`
  s += `<rect x="${f(x)}" y="${f(top)}" width="${f(w)}" height="${f(h + 2)}" fill="${body}"/>`
  s += `<polygon points="${f(x - 7)},${f(top + 1)} ${f(x + w / 2)},${f(top - roofH)} ${f(x + w + 7)},${f(top + 1)}" fill="${body}"/>`
  // snow cap on the roof
  s += `<path d="M${f(x - 7)} ${f(top + 1)} L${f(x + w / 2)} ${f(top - roofH)} L${f(x + w + 7)} ${f(top + 1)}" stroke="${P.snow}" stroke-width="6" fill="none" stroke-linejoin="round" stroke-linecap="round"/>`
  // lit windows with a soft halo
  const n = Math.max(1, Math.floor(w / 38))
  for (let i = 0; i < n; i++) {
    if (r() > lit) continue
    const wx = x + (w / (n + 1)) * (i + 1) - 7
    const wy = top + h * 0.3
    const c = r() > 0.75 ? P.win2 : P.win
    s += `<circle cx="${f(wx + 7)}" cy="${f(wy + 8)}" r="24" fill="url(#${c === P.win ? "gw" : "gw2"})"/>`
    s += `<rect x="${f(wx)}" y="${f(wy)}" width="14" height="17" rx="2" fill="${c}"/>`
    s += `<path d="M${f(wx + 7)} ${f(wy)} V${f(wy + 17)} M${f(wx)} ${f(wy + 8.5)} H${f(wx + 14)}" stroke="${body}" stroke-width="1.6"/>`
  }
  return s
}

function pine(r: () => number, x: number, base: number, h: number, body: string, P: (typeof PAL)[Mood]) {
  let s = `<rect x="${f(x - 3)}" y="${f(base - h * 0.15)}" width="6" height="${f(h * 0.15 + 2)}" fill="${body}"/>`
  for (let i = 0; i < 3; i++) {
    const tierTop = base - h + i * h * 0.24
    const tierW = h * (0.22 + i * 0.1)
    const tierB = tierTop + h * 0.42
    s += `<polygon points="${f(x - tierW)},${f(tierB)} ${f(x)},${f(tierTop)} ${f(x + tierW)},${f(tierB)}" fill="${body}"/>`
    s += `<polygon points="${f(x - tierW * 0.35)},${f(tierTop + h * 0.15)} ${f(x)},${f(tierTop)} ${f(x + tierW * 0.35)},${f(tierTop + h * 0.15)}" fill="${P.snow}" opacity="${f(0.75 + r() * 0.2)}"/>`
  }
  return s
}

function scene(mood: Mood, seed: string) {
  const P = PAL[mood]
  const r = rng(seed)
  const W = OG_SIZE.width, H = OG_SIZE.height
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`
  s += `<defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${P.sky[0]}"/><stop offset="0.45" stop-color="${P.sky[1]}"/>
      <stop offset="0.75" stop-color="${P.sky[2]}"/><stop offset="1" stop-color="${P.sky[3]}"/>
    </linearGradient>
    <radialGradient id="halo" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${P.moon}" stop-opacity="0.55"/><stop offset="0.4" stop-color="${P.glow}" stop-opacity="0.18"/><stop offset="1" stop-color="${P.glow}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="horizon" cx="0.5" cy="1" r="0.75">
      <stop offset="0" stop-color="${P.glow}" stop-opacity="0.55"/><stop offset="1" stop-color="${P.glow}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="shade" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#000" stop-opacity="0.55"/><stop offset="0.62" stop-color="#000" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="gw"><stop offset="0" stop-color="${P.win}" stop-opacity="0.5"/><stop offset="1" stop-color="${P.win}" stop-opacity="0"/></radialGradient>
    <radialGradient id="gw2"><stop offset="0" stop-color="${P.win2}" stop-opacity="0.5"/><stop offset="1" stop-color="${P.win2}" stop-opacity="0"/></radialGradient>
    <radialGradient id="ga"><stop offset="0" stop-color="${P.accent}" stop-opacity="0.75"/><stop offset="1" stop-color="${P.accent}" stop-opacity="0"/></radialGradient>
    <radialGradient id="gs"><stop offset="0" stop-color="#fff" stop-opacity="0.3"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
  </defs>`
  s += `<rect width="${W}" height="${H}" fill="url(#sky)"/>`
  s += `<ellipse cx="760" cy="${H}" rx="760" ry="330" fill="url(#horizon)"/>`
  // stars
  for (let i = 0; i < 70; i++) {
    const x = r() * W, y = r() * 330
    s += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(0.6 + r() * 1.5)}" fill="${P.star}" opacity="${f(0.35 + r() * 0.6)}"/>`
  }
  for (let i = 0; i < 4; i++) { // a few twinkling four-point stars
    const x = 520 + r() * 640, y = 30 + r() * 220, k = 5 + r() * 6
    s += `<path d="M${f(x)} ${f(y - k)} L${f(x + 1.4)} ${f(y - 1.4)} L${f(x + k)} ${f(y)} L${f(x + 1.4)} ${f(y + 1.4)} L${f(x)} ${f(y + k)} L${f(x - 1.4)} ${f(y + 1.4)} L${f(x - k)} ${f(y)} L${f(x - 1.4)} ${f(y - 1.4)}Z" fill="${P.star}" opacity="0.9"/>`
  }
  // moon
  if (mood === "spooky") {
    s += `<circle cx="985" cy="150" r="230" fill="url(#halo)"/>`
    s += `<circle cx="985" cy="150" r="84" fill="${P.moon}"/>`
    s += `<circle cx="958" cy="128" r="14" fill="#c9d3ea" opacity="0.6"/><circle cx="1012" cy="176" r="20" fill="#c9d3ea" opacity="0.5"/><circle cx="1010" cy="118" r="8" fill="#c9d3ea" opacity="0.55"/>`
    s += `<ellipse cx="1000" cy="178" rx="170" ry="9" fill="${P.sky[1]}" opacity="0.7"/><ellipse cx="960" cy="200" rx="110" ry="6" fill="${P.sky[1]}" opacity="0.55"/><ellipse cx="1050" cy="104" rx="70" ry="5" fill="${P.sky[1]}" opacity="0.45"/>`
    // three little bats on a moonlit errand (cute, not scary)
    for (const [bx, by, k] of [[905, 92, 1], [1078, 236, 0.8], [1120, 70, 0.65]] as const) {
      s += `<path d="M${bx} ${by} q${-9 * k} ${-10 * k} ${-20 * k} ${-4 * k} q${5 * k} ${3 * k} ${4 * k} ${9 * k} q${8 * k} ${-6 * k} ${16 * k} ${-5 * k} q${8 * k} ${-1 * k} ${16 * k} ${5 * k} q${-1 * k} ${-6 * k} ${4 * k} ${-9 * k} q${-11 * k} ${-6 * k} ${-20 * k} ${4 * k}z" fill="${P.near}"/>`
    }
  } else {
    s += `<circle cx="1010" cy="120" r="170" fill="url(#halo)"/>`
    s += `<path d="M1010 74 A46 46 0 1 0 1052 140 A40 40 0 0 1 1010 74Z" fill="${P.moon}"/>`
  }
  // far hills + far houses (atmospheric)
  s += `<path d="M0 470 C 160 420, 300 455, 430 438 S 720 410, 860 440 S 1080 420, 1200 445 V ${H} H 0Z" fill="${P.far}"/>`
  for (let x = 20; x < W; ) {
    const w = 46 + r() * 40
    s += house(r, x, 500, w, 28 + r() * 26, P.far, P, 0.55, false)
    x += w + 22 + r() * 60
  }
  // mid ridge with pines
  s += `<path d="M0 525 C 200 500, 360 520, 600 505 S 980 495, 1200 512 V ${H} H 0Z" fill="${P.mid}"/>`
  for (let i = 0; i < 16; i++) s += pine(r, r() * W, 528, 46 + r() * 40, P.mid, P)
  // the near village: houses, pines and a bell tower crowned with a star
  const base = 600
  let x = -30
  let towerDone = false
  while (x < W + 20) {
    if (!towerDone && x > 880) {
      const tw = 54
      s += `<rect x="${x}" y="${base - 150}" width="${tw}" height="152" fill="${P.near}"/>`
      s += `<polygon points="${x - 6},${base - 149} ${x + tw / 2},${base - 240} ${x + tw + 6},${base - 149}" fill="${P.near}"/>`
      s += `<path d="M${x - 6} ${base - 149} L${x + tw / 2} ${base - 240} L${x + tw + 6} ${base - 149}" stroke="${P.snow}" stroke-width="5" fill="none" stroke-linejoin="round"/>`
      s += `<circle cx="${x + tw / 2}" cy="${base - 92}" r="30" fill="url(#gw)"/>`
      s += `<path d="M${x + tw / 2 - 11} ${base - 98} v-16 a11 11 0 0 1 22 0 v16z" fill="${P.win}"/>`
      const sx = x + tw / 2, sy = base - 256
      s += `<circle cx="${sx}" cy="${sy}" r="30" fill="url(#ga)"/>`
      s += `<path d="M${sx} ${sy - 13} L${sx + 3.5} ${sy - 3.5} L${sx + 13} ${sy} L${sx + 3.5} ${sy + 3.5} L${sx} ${sy + 13} L${sx - 3.5} ${sy + 3.5} L${sx - 13} ${sy} L${sx - 3.5} ${sy - 3.5}Z" fill="${P.accent}"/>`
      x += tw + 26
      towerDone = true
      continue
    }
    if (r() < 0.3) {
      const h = 60 + r() * 40
      s += pine(r, x + 22, base + 2, h, P.near, P)
      x += 40 + r() * 20
      continue
    }
    const w = 76 + r() * 52
    s += house(r, x, base, w, 44 + r() * 34, P.near, P, 0.8, r() < 0.6)
    x += w + 14 + r() * 26
  }
  // a string of festive lights (cosy) / floating ghost-lanterns (spooky) across the lanes
  if (mood === "cosy") {
    const cols = ["#ff5a5f", "#ffd166", "#6bdc8b", "#6ec8ff", "#ff9de2"]
    s += `<path d="M160 470 Q 330 530 500 478" stroke="${P.near}" stroke-width="2" fill="none"/>`
    for (let i = 1; i < 12; i++) {
      const t = i / 12, bx = 160 + 340 * t, by = (1 - t) * (1 - t) * 470 + 2 * (1 - t) * t * 530 + t * t * 478
      s += `<circle cx="${f(bx)}" cy="${f(by + 5)}" r="8" fill="${cols[i % 5]}" opacity="0.22"/><circle cx="${f(bx)}" cy="${f(by + 5)}" r="4" fill="${cols[i % 5]}"/>`
    }
  } else {
    for (const [lx, ly] of [[260, 430], [420, 395], [560, 440], [1060, 420]] as const) {
      s += `<circle cx="${lx}" cy="${ly}" r="30" fill="url(#gw)"/><rect x="${lx - 6}" y="${ly - 9}" width="12" height="16" rx="4" fill="${P.win}"/><rect x="${lx - 4}" y="${ly - 12}" width="8" height="3" rx="1.5" fill="${P.near}"/>`
    }
  }
  // snowy foreground drift
  s += `<path d="M0 586 C 140 570, 260 600, 420 588 S 760 572, 900 590 S 1120 580, 1200 588 V ${H} H 0Z" fill="${P.snow}"/>`
  s += `<path d="M0 606 C 220 596, 420 614, 640 604 S 1000 600, 1200 610 V ${H} H 0Z" fill="${P.snowShade}" opacity="0.45"/>`
  // falling snow (a few soft, out-of-focus flakes in front)
  for (let i = 0; i < 110; i++) {
    const fx = r() * W, fy = r() * H, rr = 1 + r() * 2.6
    s += `<circle cx="${f(fx)}" cy="${f(fy)}" r="${f(rr)}" fill="#fff" opacity="${f(0.35 + r() * 0.55)}"/>`
  }
  for (let i = 0; i < 6; i++) s += `<circle cx="${f(r() * W)}" cy="${f(r() * H)}" r="${f(8 + r() * 8)}" fill="url(#gs)"/>`
  // readability scrim behind the text column
  s += `<rect width="${W}" height="${H}" fill="url(#shade)"/>`
  s += `</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}`
}

function Flake({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="-12 -12 24 24">
      <g stroke={color} strokeWidth="1.8" strokeLinecap="round" fill="none">
        <path d="M0 -10 V10 M-8.7 -5 L8.7 5 M-8.7 5 L8.7 -5" />
        <path d="M-2.5 -7.5 L0 -5 L2.5 -7.5 M-2.5 7.5 L0 5 L2.5 7.5" />
      </g>
    </svg>
  )
}

export type CardProps = {
  mood: Mood
  seed: string
  kicker: string
  title: string
  tagline: string
  cta: string
  note?: string
}

/** The JSX handed to ImageResponse. */
export function InviteCard({ mood, seed, kicker, title, tagline, cta, note }: CardProps) {
  const P = PAL[mood]
  const t = title.length > 60 ? title.slice(0, 57) + "…" : title
  const tag = tagline.length > 120 ? tagline.slice(0, 117).trimEnd() + "…" : tagline
  const titleSize = t.length <= 20 ? 84 : t.length <= 32 ? 68 : 54
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: P.sky[0] }}>
      {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
      <img src={scene(mood, seed)} width={OG_SIZE.width} height={OG_SIZE.height} style={{ position: "absolute", top: 0, left: 0 }} />
      <div style={{ display: "flex", flexDirection: "column", padding: "56px 64px 0", width: 800 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, color: P.accent, fontSize: 20, letterSpacing: 5, textTransform: "uppercase", whiteSpace: "nowrap" }}>
          <Flake size={26} color={P.accent} />
          <span>{kicker}</span>
        </div>
        <div style={{ display: "flex", marginTop: 22, color: P.ink, fontSize: titleSize, lineHeight: 1.02, letterSpacing: -1.5, textShadow: "0 2px 4px rgba(0,0,0,.6)" }}>
          {t}
        </div>
        <div style={{ display: "flex", marginTop: 18, color: P.sub, fontSize: 28, lineHeight: 1.3, maxWidth: 700, textShadow: "0 1px 3px rgba(0,0,0,.7)" }}>
          {tag}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 16, marginTop: 30 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, background: P.pill, color: P.pillText, fontSize: 30, padding: "12px 28px 14px", borderRadius: 999, border: `2px solid ${P.accent}88`, boxShadow: "0 4px 0 rgba(0,0,0,.35)" }}>
            <Flake size={24} color={P.pillText} />
            <span>{cta}</span>
          </div>
          {note ? <div style={{ display: "flex", whiteSpace: "nowrap", color: P.sub, fontSize: 22, opacity: 0.9, textShadow: "0 1px 3px rgba(0,0,0,.8)" }}>{note}</div> : null}
        </div>
      </div>
    </div>
  )
}
