/**
 * Frostbound 2D — shared-clock helpers for ambience: how "night" the shared day/night cycle is (for
 * lamp/window glow, bonfire flicker and the audio hush), the per-day weather forecast keys for the Day chip,
 * and the once-per-room "first snowfall" memory. Pure functions, no pixi.
 */
import { DayNight } from './daynight'

/** 0 (day) .. 1 (deep night), smooth, from the shared 12-min cycle (dusk ramps in 0.4-0.5, dawn out 0.88-0.95). */
export function nightness(now = Date.now()): number {
  const p = DayNight.phase(now)
  const ramp = (a: number, b: number, x: number) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k) }
  return ramp(0.38, 0.5, p) * (1 - ramp(0.86, 0.95, p))
}

/** extra bonfire flicker amplitude at night (0..0.12); `calm` (reduced motion) halves it. */
export const nightFlicker = (n: number, calm: boolean) => n * 0.12 * (calm ? 0.4 : 1)

type Amb = 'morning' | 'afternoon' | 'dusk' | 'night' | 'blizzard' | 'aurora' | 'fog'
export const FORECAST: Record<Amb, { glyph: string; key: `weather.${string}` }> = {
  morning: { glyph: '🌅', key: 'weather.morning' },
  afternoon: { glyph: '☀', key: 'weather.afternoon' },
  dusk: { glyph: '🌇', key: 'weather.dusk' },
  night: { glyph: '🌙', key: 'weather.night' },
  blizzard: { glyph: '☃', key: 'weather.blizzard' },
  aurora: { glyph: '✨', key: 'weather.aurora' },
  fog: { glyph: '🌫', key: 'weather.fog' },
}

const SNOW_KEY = (room: string) => `fb:firstsnow:${room}`
/** true exactly once per room (remembered in localStorage); false if storage is unavailable after the first call. */
export function claimFirstSnow(room: string): boolean {
  try {
    if (localStorage.getItem(SNOW_KEY(room))) return false
    localStorage.setItem(SNOW_KEY(room), '1')
    return true
  } catch { return false }
}
