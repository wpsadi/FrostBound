import { GraphicsContext } from 'pixi.js'
import { shade, themed, type Ink, type Theme } from './palette'
import type { Facing, HatShape } from './types'

/**
 * Hats are drawn in head-local coordinates: origin = neck, head centre at (0,-9), radius ~11.6.
 * "side" always faces right (left is mirrored by the rig).
 */

export const HAT_TOP: Record<HatShape | 'hood', number> = {
  beanie: -29,
  santa: -31,
  antlers: -33,
  'top-hat': -36,
  earmuffs: -23,
  crown: -29.5,
  none: -26,
  elfcap: -31,
  hood: -23,
}

export function toHatShape(s: string): HatShape {
  switch (s) {
    case 'beanie':
    case 'santa':
    case 'antlers':
    case 'top-hat':
    case 'earmuffs':
    case 'crown':
    case 'elfcap':
    case 'none':
      return s
    case 'tophat':
    case 'top_hat':
      return 'top-hat'
    case 'bobble':
    case 'red':
      return 'santa'
    default:
      return 'none'
  }
}

export interface HatColors {
  /** main hat colour (beanie/earmuff/ribbon/gem) */
  main: number
  /** secondary hat colour (band / elfcap trim) */
  second: number
  hair: number
}

function line(ink: Ink, w = 1.1) {
  return { width: w, color: ink.line, alpha: ink.lineAlpha, join: 'round' as const, cap: 'round' as const }
}

/** Floppy cone hat (santa bobble / elf cap). dirX: +1 flops right, -1 left. */
function floppyCone(c: GraphicsContext, ink: Ink, cx: number, dirX: number, body: number, band: number, bob: number, bell: boolean): void {
  const tipX = cx + dirX * 15.5
  c.moveTo(cx - 11.6 * dirX, -13)
    .bezierCurveTo(cx - 9 * dirX, -31, cx + 7 * dirX, -32, tipX, -24)
    .lineTo(cx + 11 * dirX, -13)
    .closePath()
    .fill(body)
    .stroke(line(ink))
  // fold shading
  c.moveTo(cx + 1 * dirX, -27).quadraticCurveTo(cx + 7 * dirX, -27, cx + 10 * dirX, -20).stroke({ width: 1, color: shade(body, -0.25), alpha: 0.7 })
  c.roundRect(cx - 12.6, -15.5, 25.2, 5.6, 2.8).fill(band).stroke(line(ink))
  for (let i = -10; i <= 10; i += 4) c.circle(cx + i, -10.2, 1.4).fill(band)
  if (bell) {
    c.circle(tipX + dirX * 0.5, -22.6, 3).fill(0xf6c84c).stroke(line(ink))
    c.moveTo(tipX - 1.6 + dirX * 0.5, -21.4).lineTo(tipX + 1.6 + dirX * 0.5, -21.4).stroke({ width: 0.8, color: 0x7a5414 })
  } else {
    c.circle(tipX + dirX * 0.5, -23, 3.9).fill(bob).stroke(line(ink))
    c.circle(tipX + dirX * 0.5 - 1.2, -24.3, 1.2).fill({ color: 0xffffff, alpha: 0.8 })
  }
}

export function buildHat(hat: HatShape, f: Facing, col: HatColors, ink: Ink, theme: Theme): GraphicsContext | null {
  const c = new GraphicsContext()
  const cx = f === 'side' ? -1 : 0
  const cream = themed(0xfff7ec, theme)
  switch (hat) {
    case 'none': {
      // a little cowlick so bare heads still have personality
      c.moveTo(cx + 0.5, -20.5).quadraticCurveTo(cx + 1, -27, cx + 5.5, -25.5).stroke({ width: 2.1, color: col.hair, cap: 'round' })
      return c
    }
    case 'beanie': {
      c.moveTo(cx - 11.8, -12).arc(cx, -12, 11.8, Math.PI, Math.PI * 2).closePath().fill(col.main).stroke(line(ink))
      for (let i = -2; i <= 2; i++) {
        c.moveTo(cx + i * 4, -14).lineTo(cx + i * 2.8, -22).stroke({ width: 0.8, color: shade(col.main, -0.22), alpha: 0.8 })
      }
      c.roundRect(cx - 12.6, -14.8, 25.2, 5.2, 2.6).fill(shade(col.main, 0.2)).stroke(line(ink))
      const px = cx + (f === 'side' ? -2.5 : 0)
      c.circle(px, -25, 3.8).fill(cream).stroke(line(ink))
      c.circle(px - 1.2, -26.2, 1.2).fill({ color: 0xffffff, alpha: 0.9 })
      return c
    }
    case 'santa': {
      const red = themed(0xd8323c, theme)
      floppyCone(c, ink, cx, f === 'up' ? -1 : f === 'side' ? -1 : 1, red, cream, cream, false)
      return c
    }
    case 'elfcap': {
      floppyCone(c, ink, cx, f === 'up' ? -1 : f === 'side' ? -1 : 1, col.main, col.second, col.second, true)
      return c
    }
    case 'antlers': {
      const antler = themed(0x9a6a3c, theme)
      const sx = f === 'side' ? 0.55 : 1
      const ox = f === 'side' ? -1.5 : 0
      for (const s of [-1, 1]) {
        const k = s * sx
        const far = f === 'side' && s < 0
        const col2 = far ? shade(antler, -0.25) : antler
        c.moveTo(ox + 5 * k, -18.5).lineTo(ox + 8 * k, -26).lineTo(ox + 12.5 * k, -30).stroke({ width: 2.6, color: col2, cap: 'round', join: 'round' })
        c.moveTo(ox + 7.3 * k, -24.2).lineTo(ox + 12.5 * k, -23.6).stroke({ width: 2.2, color: col2, cap: 'round' })
        c.moveTo(ox + 10 * k, -28).lineTo(ox + 9.6 * k, -32.5).stroke({ width: 2, color: col2, cap: 'round' })
      }
      // holly sprig + ribbon in the accent colour
      const hx = ox + (f === 'side' ? 2 : 6)
      c.ellipse(hx - 2.2, -18.5, 2.6, 1.3).fill(themed(0x3f8a4a, theme))
      c.ellipse(hx + 2.2, -18.8, 2.6, 1.3).fill(themed(0x357a40, theme))
      c.circle(hx, -18, 1.4).fill(col.main).stroke(line(ink, 0.8))
      return c
    }
    case 'top-hat': {
      const dark = themed(0x2a2233, theme)
      c.ellipse(cx, -16.5, 14, 3.6).fill(dark).stroke(line(ink))
      c.roundRect(cx - 8.5, -35, 17, 19, 2.5).fill(dark).stroke(line(ink))
      c.ellipse(cx, -35, 8.5, 1.8).fill(shade(dark, 0.12))
      c.rect(cx - 8.5, -21.5, 17, 4).fill(col.main)
      c.rect(cx - 6.4, -33, 2, 10).fill({ color: 0xffffff, alpha: 0.13 })
      // tiny holly on the band
      c.ellipse(cx + 4.2, -19.6, 2.1, 1).fill(themed(0x3f8a4a, theme))
      c.circle(cx + 5.6, -19.4, 1.1).fill(themed(0xd8323c, theme))
      return c
    }
    case 'earmuffs': {
      c.arc(cx, -10, 12.6, Math.PI + 0.2, Math.PI * 2 - 0.2).stroke({ width: 2.8, color: themed(0x6c6276, theme), cap: 'round' })
      if (f === 'side') {
        c.circle(-1.6, -8, 4.9).fill(col.main).stroke(line(ink))
        c.circle(-1.6, -8, 2.6).fill(shade(col.main, 0.3))
      } else {
        for (const s of [-1, 1]) {
          c.circle(s * 11.6, -8, 4.5).fill(col.main).stroke(line(ink))
          c.circle(s * 11.6, -8, 2.4).fill(shade(col.main, 0.3))
        }
      }
      return c
    }
    case 'crown': {
      const k = f === 'side' ? 0.75 : 1
      const gold = themed(0xf4c64f, theme)
      c.poly([cx - 8 * k, -16, cx - 9 * k, -26, cx - 4.5 * k, -21, cx, -28, cx + 4.5 * k, -21, cx + 9 * k, -26, cx + 8 * k, -16])
        .fill(gold)
        .stroke(line(ink))
      c.roundRect(cx - 8.6 * k, -18.6, 17.2 * k, 3.6, 1.5).fill(shade(gold, -0.15)).stroke(line(ink, 0.8))
      c.circle(cx - 9 * k, -26, 1.3).fill(cream)
      c.circle(cx, -28, 1.6).fill(cream)
      c.circle(cx + 9 * k, -26, 1.3).fill(cream)
      c.ellipse(cx, -16.9, 1.9, 1.4).fill(col.main).stroke(line(ink, 0.7))
      c.moveTo(cx - 6 * k, -24).lineTo(cx - 5 * k, -19.5).stroke({ width: 0.9, color: 0xffffff, alpha: 0.55 })
      return c
    }
  }
}
