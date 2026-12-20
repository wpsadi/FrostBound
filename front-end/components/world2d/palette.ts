/**
 * Frostbound 2D — colour system.
 * Two hand-tuned palettes (cosy candle-lit day vs. moonlit violet/teal spook) blended
 * with the Way's own palette {sky, accent, glow}, plus per-ambience lighting moods.
 */

export type Theme = 'light' | 'dark'
export type Ambience = 'morning' | 'afternoon' | 'dusk' | 'night' | 'blizzard' | 'aurora' | 'fog'
export type WayPalette = { sky: string; accent: string; glow: string }

/** 1 world unit in pixels at zoom 1. */
export const S = 32

export function hex(c: string | number): number {
  if (typeof c === 'number') return c
  let s = c.trim().replace('#', '')
  if (s.length === 3) s = s.split('').map((ch) => ch + ch).join('')
  const n = parseInt(s.slice(0, 6), 16)
  return Number.isFinite(n) ? n : 0xffffff
}
export function mix(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255
  const k = Math.max(0, Math.min(1, t))
  return (Math.round(ar + (br - ar) * k) << 16) | (Math.round(ag + (bg - ag) * k) << 8) | Math.round(ab + (bb - ab) * k)
}
/** Multiply brightness (f<1 darker, f>1 lighter, clamped). */
export function shade(c: number, f: number): number {
  const r = Math.min(255, Math.round(((c >> 16) & 255) * f))
  const g = Math.min(255, Math.round(((c >> 8) & 255) * f))
  const b = Math.min(255, Math.round((c & 255) * f))
  return (r << 16) | (g << 8) | b
}
export const cssHex = (n: number) => '#' + n.toString(16).padStart(6, '0')

export type Pal = {
  theme: Theme
  bg: number
  snow: number; snowShade: number; snowDeep: number; sparkle: number
  outline: number; shadow: number
  path: number; pathEdge: number; pebble: number
  cobble: number; cobbleDark: number; cobbleGap: number; cobbleLight: number
  wood: number; woodDark: number; woodLight: number
  pine: number; pineDark: number; pineLight: number
  ice: number; iceDeep: number; iceShine: number
  stone: number; stoneDark: number; stoneLight: number
  brick: number
  windowLit: number; warm: number; fire: number; fireHot: number
  iron: number
  red: number; green: number; gold: number; blue: number; cream: number
  accent: number; glow: number; sky: number
  stripeA: number[]; stripeB: number
  houseTint: (c: string) => number
  roofTint: (c: string) => number
  mushroom: number
  text: number; textStroke: number
}

export function makePalette(theme: Theme, way?: WayPalette | null): Pal {
  const accent = hex(way?.accent ?? (theme === 'dark' ? '#8f6bff' : '#d9473b'))
  const glow = hex(way?.glow ?? (theme === 'dark' ? '#7ff5d9' : '#ffcf7a'))
  const sky = hex(way?.sky ?? (theme === 'dark' ? '#1b1638' : '#9ec9ec'))
  if (theme === 'dark') {
    const violet = 0x3a3358
    return {
      theme, bg: 0x2b2748,
      snow: 0xc9cde9, snowShade: 0xa7abd6, snowDeep: 0x8a8cc0, sparkle: 0xe7f7ff,
      outline: 0x15122a, shadow: 0x0d0a22,
      path: 0x948bb5, pathEdge: 0x736b99, pebble: 0x5f5884,
      cobble: 0x827fa6, cobbleDark: 0x66628c, cobbleGap: 0x47436c, cobbleLight: 0x9c99c0,
      wood: 0x5d4865, woodDark: 0x3b2b45, woodLight: 0x7f6688,
      pine: 0x1f4c55, pineDark: 0x12303a, pineLight: 0x2f7072,
      ice: 0x7fc6cc, iceDeep: 0x3d8690, iceShine: 0xd9fffb,
      stone: 0x6f7396, stoneDark: 0x4b4e70, stoneLight: 0x9094b8,
      brick: 0x6b3f5c,
      windowLit: 0xffcf6e, warm: mix(0xffb85c, glow, 0.45), fire: 0xff8a3c, fireHot: 0xffe08a,
      iron: 0x221d33,
      red: 0xb8436a, green: 0x2f8a78, gold: 0xe8c36a, blue: 0x5b7ad6, cream: 0xe6def5,
      accent, glow, sky,
      stripeA: [mix(accent, 0x6b3fa0, 0.3), 0x2f8a88, 0x9a3f6e], stripeB: 0xd9d2ee,
      houseTint: (c) => mix(hex(c), violet, 0.45),
      roofTint: (c) => mix(hex(c), 0x221a35, 0.35),
      mushroom: 0x9b5cff,
      text: 0xf1ecff, textStroke: 0x15122a,
    }
  }
  return {
    theme, bg: 0xe6edf6,
    snow: 0xf6f9fd, snowShade: 0xdde6f2, snowDeep: 0xc6d4e8, sparkle: 0xffffff,
    outline: 0x3b2a35, shadow: 0x2a3456,
    path: 0xe2d3bf, pathEdge: 0xcbb69c, pebble: 0xb09a80,
    cobble: 0xcdbca8, cobbleDark: 0xae9a84, cobbleGap: 0x8c7865, cobbleLight: 0xe2d6c6,
    wood: 0x8c5b3c, woodDark: 0x5e3a27, woodLight: 0xb67f55,
    pine: 0x2f6e50, pineDark: 0x1e4a39, pineLight: 0x46906a,
    ice: 0xc2e6f4, iceDeep: 0x8ccbe3, iceShine: 0xffffff,
    stone: 0x9ea6b8, stoneDark: 0x707a8e, stoneLight: 0xc3c9d6,
    brick: 0xa4523d,
    windowLit: 0xffd27a, warm: mix(0xffc46b, glow, 0.3), fire: 0xff8f3a, fireHot: 0xffe9a0,
    iron: 0x2e2a36,
    red: 0xd23c3c, green: 0x2e8a4e, gold: 0xf2c14e, blue: 0x3f7fd0, cream: 0xfff4de,
    accent, glow, sky,
    stripeA: [accent, 0x2e8a4e, 0x3f7fd0], stripeB: 0xfdf6ea,
    houseTint: (c) => hex(c),
    roofTint: (c) => hex(c),
    mushroom: 0xd8443c,
    text: 0xffffff, textStroke: 0x2a1f2e,
  }
}

/** Lighting mood: `tint` multiplies the world, `lights` scales additive glows. */
export type Mood = { tint: number; lights: number; snow: number; fog: number; aurora: boolean; dark: number }

export function makeMood(theme: Theme, ambience: Ambience, day: number, way?: WayPalette | null): Mood {
  const base: Record<Ambience, Mood> = {
    morning: { tint: 0xfff3e4, lights: 0.25, snow: 0.8, fog: 0, aurora: false, dark: 0.05 },
    afternoon: { tint: 0xfff7ec, lights: 0.2, snow: 0.9, fog: 0, aurora: false, dark: 0 },
    dusk: { tint: 0xe9b7b0, lights: 0.75, snow: 1, fog: 0, aurora: false, dark: 0.35 },
    night: { tint: 0x7f8cc4, lights: 1, snow: 1, fog: 0.05, aurora: false, dark: 0.75 },
    blizzard: { tint: 0xd2dbea, lights: 0.55, snow: 2.8, fog: 0.25, aurora: false, dark: 0.25 },
    aurora: { tint: 0x7d98c0, lights: 1, snow: 0.7, fog: 0, aurora: true, dark: 0.7 },
    fog: { tint: 0xc5ccd8, lights: 0.7, snow: 0.6, fog: 0.55, aurora: false, dark: 0.3 },
  }
  const m = { ...base[ambience] ?? base.dusk }
  // the story drifts later into the evening as the days go by
  const late = Math.max(0, Math.min(4, day - 1)) * 0.035
  m.tint = mix(m.tint, 0x6f7bb8, late)
  m.lights = Math.min(1, m.lights + late * 1.5)
  m.dark = Math.min(1, m.dark + late)
  if (theme === 'dark') {
    // moonlit violet/teal: never bright daylight, always fog curling between the houses
    m.tint = mix(m.tint, 0x8a86c8, 0.55)
    m.lights = Math.max(0.85, m.lights)
    m.fog = Math.max(0.35, m.fog)
    m.dark = Math.max(0.6, m.dark)
  }
  if (way?.sky) m.tint = mix(m.tint, mix(0xffffff, hex(way.sky), 0.6), 0.12)
  return m
}
