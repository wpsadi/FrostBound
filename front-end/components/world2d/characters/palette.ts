import { Color } from 'pixi.js'

export type Theme = 'light' | 'dark'

/** Parse any CSS-ish colour string ('#e33', 'crimson', '#aabbcc') to 0xRRGGBB. */
export function parseColor(c: string | undefined | null, fallback: number): number {
  if (!c) return fallback
  try {
    return new Color(c).toNumber()
  } catch {
    return fallback
  }
}

const r = (c: number): number => (c >> 16) & 0xff
const g = (c: number): number => (c >> 8) & 0xff
const b = (c: number): number => c & 0xff
const pack = (rr: number, gg: number, bb: number): number =>
  (Math.max(0, Math.min(255, Math.round(rr))) << 16) |
  (Math.max(0, Math.min(255, Math.round(gg))) << 8) |
  Math.max(0, Math.min(255, Math.round(bb)))

export function mix(a: number, bc: number, t: number): number {
  return pack(r(a) + (r(bc) - r(a)) * t, g(a) + (g(bc) - g(a)) * t, b(a) + (b(bc) - b(a)) * t)
}

/** amt > 0 lightens toward white, amt < 0 darkens toward black. */
export function shade(c: number, amt: number): number {
  return amt >= 0 ? mix(c, 0xffffff, amt) : mix(c, 0x000000, -amt)
}

export function desaturate(c: number, amt: number): number {
  const l = r(c) * 0.3 + g(c) * 0.59 + b(c) * 0.11
  return pack(r(c) + (l - r(c)) * amt, g(c) + (l - g(c)) * amt, b(c) + (l - b(c)) * amt)
}

/** Dark theme: cooler, a touch desaturated, moonlit. Light theme: untouched. */
export function themed(c: number, theme: Theme): number {
  if (theme === 'light') return c
  return shade(mix(desaturate(c, 0.22), 0x5b6aa0, 0.16), -0.08)
}

export function hashStr(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export const SKIN_TONES: readonly number[] = [0xffdcbf, 0xf5c29b, 0xe2a77c, 0xbd7f55, 0x8d5a3b, 0xffe6d2]
export const HAIR_TONES: readonly number[] = [0x3a2a22, 0x6e4124, 0xc98b3e, 0x2b2533, 0xa64c2b, 0xe9d7a6, 0x8c8c99]

export interface Ink {
  /** soft outline colour */
  line: number
  lineAlpha: number
  /** rim light (dark theme only, alpha 0 in light) */
  rim: number
  rimAlpha: number
  shadow: number
  shadowAlpha: number
  cheek: number
  cheekAlpha: number
  eye: number
  snow: number
  snowShade: number
  brass: number
  brassDark: number
  boot: number
  trousers: number
  wood: number
  gold: number
  coal: number
  carrot: number
}

export function inkFor(theme: Theme): Ink {
  const dark = theme === 'dark'
  return {
    line: dark ? 0x120e1e : 0x3b2726,
    lineAlpha: dark ? 0.85 : 0.7,
    rim: 0xa9b8ff,
    rimAlpha: dark ? 0.6 : 0,
    shadow: dark ? 0x05030c : 0x2b2140,
    shadowAlpha: dark ? 0.45 : 0.22,
    cheek: dark ? 0xc77fa0 : 0xff8f9c,
    cheekAlpha: dark ? 0.35 : 0.55,
    eye: dark ? 0x17121f : 0x2a1f2b,
    snow: themed(0xfbfdff, theme),
    snowShade: themed(0xcfe0f2, theme),
    brass: themed(0xd4a548, theme),
    brassDark: themed(0x8f6a26, theme),
    boot: themed(0x6b4128, theme),
    trousers: themed(0x3d3550, theme),
    wood: themed(0x7a4e2d, theme),
    gold: themed(0xf4c64f, theme),
    coal: 0x26222c,
    carrot: themed(0xf08a2c, theme),
  }
}
