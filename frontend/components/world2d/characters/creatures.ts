import { GraphicsContext } from 'pixi.js'
import { buildHat, HAT_TOP } from './hats'
import { lineStyle, rimStyle, scarfBand, scarfTail, SCARF_ANCHOR } from './humanoid'
import { shade, themed, type Ink, type Theme } from './palette'
import type { Anchor, FacingParts, Facing, HatShape, RigSpec } from './types'

const FACINGS: Facing[] = ['down', 'up', 'side']

export interface CreatureLook {
  primary: number
  secondary: number
  hat: HatShape
  hatMain: number
  scarf: boolean
  apron: boolean
  glasses: boolean
}

function hatsFor(o: CreatureLook, ink: Ink, theme: Theme, hair: number): Record<Facing, GraphicsContext | null> {
  return {
    down: buildHat(o.hat, 'down', { main: o.hatMain, second: o.secondary, hair }, ink, theme),
    up: buildHat(o.hat, 'up', { main: o.hatMain, second: o.secondary, hair }, ink, theme),
    side: buildHat(o.hat, 'side', { main: o.hatMain, second: o.secondary, hair }, ink, theme),
  }
}

/* ------------------------------------------------------------------ animal (fox / cat critter) */

export function buildAnimalSpec(o: CreatureLook, ink: Ink, theme: Theme): RigSpec {
  const fur = o.primary
  const belly = o.secondary
  const neckY = -18
  const leg = new GraphicsContext()
  leg.roundRect(-2.4, 0, 4.8, 5.6, 2).fill(fur).stroke(lineStyle(ink))
  leg.ellipse(0, 6.3, 3, 2).fill(belly).stroke(lineStyle(ink))
  const arm = new GraphicsContext()
  arm.roundRect(-2, -0.5, 4, 6.2, 2).fill(shade(fur, -0.06)).stroke(lineStyle(ink))
  arm.circle(0, 6.3, 2.2).fill(belly).stroke(lineStyle(ink))
  const t1 = new GraphicsContext()
  t1.ellipse(0, 5, 3.8, 6.2).fill(fur).stroke(lineStyle(ink))
  const t2 = new GraphicsContext()
  t2.ellipse(0, 3.6, 3.4, 4.8).fill(belly).stroke(lineStyle(ink))
  t2.moveTo(-1, 1.6).quadraticCurveTo(0, 4, 1.2, 6).stroke({ width: 0.8, color: shade(belly, -0.2), alpha: 0.7 })

  const parts = {} as Record<Facing, FacingParts>
  const hats = hatsFor(o, ink, theme, fur)
  for (const f of FACINGS) {
    const torso = new GraphicsContext()
    const head = new GraphicsContext()
    const blink = new GraphicsContext()
    if (f === 'side') {
      torso.ellipse(0, -13.5, 8, 8.6).fill(fur).stroke(lineStyle(ink))
      torso.ellipse(3, -12.5, 4, 6).fill(belly)
      if (o.apron) torso.roundRect(2, -18, 5.4, 11, 2).fill(themed(0xf4efe4, theme)).stroke(lineStyle(ink))
      if (o.scarf) scarfBand(torso, ink, f, o.hatMain, shade(o.hatMain, 0.3), -22.5, 8)
      head.poly([-6, -14, -3.5, -25.5, 3, -17.5]).fill(fur).stroke(lineStyle(ink))
      head.poly([-4, -15.5, -3, -22.5, 0.5, -17.5]).fill(belly)
      head.circle(-0.5, -9, 10.5).fill(fur).stroke(lineStyle(ink))
      head.ellipse(8, -5.5, 5.2, 3.7).fill(belly).stroke(lineStyle(ink))
      head.circle(12.8, -6.8, 1.7).fill(ink.eye)
      head.ellipse(4.4, -9.6, 1.5, 2.1).fill(ink.eye)
      head.circle(5, -10.4, 0.6).fill(0xffffff)
      head.ellipse(3.6, -5.4, 1.8, 1.1).fill({ color: ink.cheek, alpha: ink.cheekAlpha })
      head.moveTo(10, -4.6).lineTo(15, -5.6).stroke({ width: 0.7, color: ink.line, alpha: 0.5 })
      head.moveTo(10, -3.6).lineTo(15, -3).stroke({ width: 0.7, color: ink.line, alpha: 0.5 })
      if (o.glasses) head.circle(4.6, -9.6, 2.8).stroke({ width: 1, color: 0x3a3340 })
      head.arc(-0.5, -9, 11, -1.3, 0.3).stroke(rimStyle(ink))
      blink.ellipse(4.4, -9.6, 2, 2.6).fill(fur)
      blink.moveTo(3, -9.3).quadraticCurveTo(4.4, -8.1, 5.8, -9.3).stroke({ width: 1, color: ink.line, cap: 'round' })
    } else {
      torso.ellipse(0, -13.5, 9.2, 9).fill(fur).stroke(lineStyle(ink))
      if (f === 'down') {
        torso.ellipse(0, -12, 5.6, 6.6).fill(belly)
        if (o.apron) torso.roundRect(-5.5, -18, 11, 11, 2.5).fill(themed(0xf4efe4, theme)).stroke(lineStyle(ink))
      } else {
        torso.moveTo(-3, -18).quadraticCurveTo(0, -14, 3, -18).stroke({ width: 1, color: shade(fur, -0.2) })
      }
      if (o.scarf) scarfBand(torso, ink, f, o.hatMain, shade(o.hatMain, 0.3), -22.5, 8)
      torso.moveTo(8.6, -19).quadraticCurveTo(9.8, -13, 8.6, -7).stroke(rimStyle(ink))
      for (const s of [-1, 1]) {
        head.poly([s * 10, -13, s * 8.5, -25, s * 2, -18]).fill(fur).stroke(lineStyle(ink))
        if (f === 'down') head.poly([s * 8.6, -15, s * 8, -22, s * 4.6, -18]).fill(belly)
      }
      head.circle(0, -9, 10.5).fill(fur).stroke(lineStyle(ink))
      if (f === 'down') {
        head.ellipse(0, -4.5, 5.6, 3.9).fill(belly)
        head.ellipse(0, -15.5, 2.4, 3).fill({ color: belly, alpha: 0.6 })
        head.ellipse(0, -6.6, 1.9, 1.3).fill(ink.eye)
        head.moveTo(-1.8, -3.6).quadraticCurveTo(-0.9, -2.5, 0, -3.8).quadraticCurveTo(0.9, -2.5, 1.8, -3.6).stroke({ width: 0.9, color: ink.line, cap: 'round' })
        for (const s of [-1, 1]) {
          head.ellipse(s * 4, -9.6, 1.6, 2.1).fill(ink.eye)
          head.circle(s * 4 + 0.6, -10.5, 0.62).fill(0xffffff)
          head.ellipse(s * 6.3, -5.6, 1.7, 1.1).fill({ color: ink.cheek, alpha: ink.cheekAlpha })
          head.moveTo(s * 5, -4.6).lineTo(s * 10, -5.6).stroke({ width: 0.7, color: ink.line, alpha: 0.5 })
          head.moveTo(s * 5, -3.6).lineTo(s * 10, -3).stroke({ width: 0.7, color: ink.line, alpha: 0.5 })
          blink.ellipse(s * 4, -9.6, 2.1, 2.6).fill(fur)
          blink.moveTo(s * 4 - 1.5, -9.3).quadraticCurveTo(s * 4, -8.1, s * 4 + 1.5, -9.3).stroke({ width: 1, color: ink.line, cap: 'round' })
        }
        if (o.glasses) {
          head.circle(-4, -9.6, 2.8).stroke({ width: 1, color: 0x3a3340 })
          head.circle(4, -9.6, 2.8).stroke({ width: 1, color: 0x3a3340 })
        }
      } else {
        head.moveTo(-3, -4).quadraticCurveTo(0, -1, 3, -4).stroke({ width: 1, color: shade(fur, -0.2) })
      }
      head.arc(0, -9, 11, -1.3, 0.3).stroke(rimStyle(ink))
    }
    parts[f] = {
      torso,
      head,
      blink: f === 'up' ? null : blink,
      hat: o.hat === 'none' ? null : hats[f],
      legL: leg,
      legR: leg,
      armL: arm,
      armR: arm,
      tail1: t1,
      tail2: t2,
      extra: null,
    }
  }
  const tail: Record<Facing, Anchor> = {
    down: { x: 5, y: -9, behind: true, rot: 2.3 },
    up: { x: 0, y: -8, behind: false, rot: 2.95 },
    side: { x: -7, y: -10, behind: true, rot: 1.9 },
  }
  return {
    parts,
    gait: 'biped',
    neckY,
    hipY: -7,
    shoulderY: -17.5,
    legSpread: 4,
    armSpread: 7.8,
    armBase: 0.22,
    tail,
    tailLen: 9,
    tailStyle: 'wag',
    extra: null,
    glow: null,
    glowAdd: false,
    shadowScale: 0.95,
    hover: 0,
    puff: 'breath',
    puffTint: themed(0xffffff, theme),
    mouth: { down: { x: 0, y: neckY - 3 }, up: { x: 0, y: neckY - 2 }, side: { x: 14, y: neckY - 5 } },
    alpha: 1,
    topY: neckY + Math.min(-26, HAT_TOP[o.hat]),
    theme,
  }
}

/* ------------------------------------------------------------------ animal species (cat, dog, fox, bird…) */

export type AnimalSpecies = 'cat' | 'dog' | 'fox' | 'bird' | 'owl' | 'penguin' | 'deer' | 'rodent' | 'rabbit' | 'bear' | 'seal' | 'hoofed' | 'marten'
export const ANIMAL_SPECIES: readonly AnimalSpecies[] = ['cat', 'dog', 'fox', 'bird', 'owl', 'penguin', 'deer', 'rodent', 'rabbit', 'bear', 'seal', 'hoofed', 'marten']

const lum = (c: number): number => ((c >> 16) & 255) * 0.3 + ((c >> 8) & 255) * 0.59 + (c & 255) * 0.11

/**
 * Same chibi rig / head geometry as the generic critter (so hats, scarves and the walk cycle line up),
 * but with species ears, muzzles, tails, limbs and little tells: whiskers, a tongue, antlers, a beak…
 */
export function buildSpeciesSpec(o: CreatureLook, sp: AnimalSpecies, ink: Ink, theme: Theme): RigSpec {
  const fur = o.primary
  const belly = o.secondary
  const furD = shade(fur, -0.3)
  const pink = themed(0xf2a0ae, theme)
  const beak = themed(0xf0a53a, theme)
  const hoof = themed(0x4a3934, theme)
  const white = themed(0xfbf7f0, theme)
  const antler = themed(0xa8763f, theme)
  const mane = shade(fur, -0.4)
  const ln = lineStyle(ink)
  const thin = { width: 0.7, color: ink.line, alpha: 0.5 }
  const darkFur = lum(fur) < 70
  const neckY = -18
  const winged = sp === 'bird' || sp === 'owl'
  const flippered = sp === 'penguin' || sp === 'seal'
  const hoofed = sp === 'deer' || sp === 'hoofed'

  /* limbs */
  let leg: GraphicsContext | null = new GraphicsContext()
  if (winged) {
    leg.moveTo(0, 0).lineTo(0, 5.6).stroke({ width: 1.4, color: beak, cap: 'round' })
    leg.moveTo(-2.2, 6.6).lineTo(0, 5.4).lineTo(2.2, 6.6).moveTo(0, 5.4).lineTo(0, 7).stroke({ width: 1.1, color: beak, cap: 'round', join: 'round' })
  } else if (sp === 'penguin') {
    leg.ellipse(0, 6.4, 3.2, 1.6).fill(beak).stroke(lineStyle(ink, 0.8))
  } else if (sp === 'seal') {
    leg = null
  } else if (hoofed) {
    leg.roundRect(-2.2, 0, 4.4, 5.4, 1.8).fill(fur).stroke(ln)
    leg.roundRect(-2.5, 4.6, 5, 2.8, 1).fill(hoof).stroke(ln)
  } else {
    leg.roundRect(-2.4, 0, 4.8, 5.6, 2).fill(sp === 'bear' ? furD : fur).stroke(ln)
    leg.ellipse(0, 6.3, 3, 2).fill(belly).stroke(ln)
  }
  const arm = new GraphicsContext()
  if (winged) {
    arm.ellipse(0, 4.2, 2.8, 5.8).fill(shade(fur, -0.08)).stroke(ln)
    arm.ellipse(0, 3.2, 1.5, 2.6).fill({ color: belly, alpha: 0.9 })
    arm.moveTo(-1.6, 8).lineTo(0, 10).lineTo(1.6, 8).stroke({ width: 0.8, color: ink.line, alpha: 0.45 })
  } else if (flippered) {
    arm.ellipse(0, 4.6, 2.2, 5.8).fill(shade(fur, -0.1)).stroke(ln)
  } else if (hoofed) {
    arm.roundRect(-2, -0.5, 4, 5.6, 2).fill(shade(fur, -0.06)).stroke(ln)
    arm.roundRect(-2.2, 4.4, 4.4, 2.6, 1).fill(hoof).stroke(ln)
  } else {
    arm.roundRect(-2, -0.5, 4, 6.2, 2).fill(shade(fur, -0.06)).stroke(ln)
    arm.circle(0, 6.3, 2.2).fill(belly).stroke(ln)
  }

  /* tails: t1 hangs from the anchor along +y, t2 hangs from t1 at tailLen */
  const t1 = new GraphicsContext()
  let t2: GraphicsContext | null = new GraphicsContext()
  let tailLen = 8
  switch (sp) {
    case 'cat':
      t1.roundRect(-1.5, 0, 3, 9.5, 1.5).fill(fur).stroke(ln)
      t2.roundRect(-1.4, 0, 2.8, 6.5, 1.4).fill(fur).stroke(ln)
      t2.circle(0, 5.4, 1.4).fill(furD)
      break
    case 'dog':
      t1.ellipse(0, 4, 2.4, 5).fill(fur).stroke(ln)
      t2.ellipse(0, 2.4, 2, 3.2).fill(belly).stroke(ln)
      tailLen = 7
      break
    case 'fox':
      t1.ellipse(0, 5.5, 4.6, 7.4).fill(fur).stroke(ln)
      t2.ellipse(0, 3.6, 4.2, 5.2).fill(fur).stroke(ln)
      t2.ellipse(0, 6.6, 3, 2.6).fill(white)
      tailLen = 9.5
      break
    case 'bird':
      t1.poly([-1.6, 0, 1.6, 0, 3.8, 10, 0, 8.6, -3.8, 10]).fill(furD).stroke(ln)
      t1.moveTo(0, 1).lineTo(0, 8).stroke({ width: 0.8, color: belly, alpha: 0.6 })
      t2 = null
      break
    case 'owl':
      t1.poly([-1.8, 0, 1.8, 0, 3.4, 5.6, 0, 4.6, -3.4, 5.6]).fill(furD).stroke(ln)
      t2 = null
      tailLen = 5
      break
    case 'penguin':
      t1.poly([-2.6, 0, 2.6, 0, 0, 4.2]).fill(furD).stroke(ln)
      t2 = null
      tailLen = 4
      break
    case 'deer':
      t1.ellipse(0, 2.4, 2.3, 3.2).fill(fur).stroke(ln)
      t2.ellipse(0, 0.6, 1.7, 1.8).fill(white)
      tailLen = 3
      break
    case 'rodent':
      t1.roundRect(-0.9, 0, 1.8, 9.5, 0.9).fill(shade(fur, -0.12)).stroke(lineStyle(ink, 0.8))
      t2.roundRect(-0.8, 0, 1.6, 6, 0.8).fill(shade(fur, -0.12)).stroke(lineStyle(ink, 0.8))
      tailLen = 8.5
      break
    case 'rabbit':
      t1.circle(0, 2.4, 3.4).fill(white).stroke(ln)
      t2 = null
      tailLen = 2
      break
    case 'bear':
      t1.circle(0, 1.8, 2.4).fill(fur).stroke(ln)
      t2 = null
      tailLen = 2
      break
    case 'seal':
      t1.moveTo(0, -1).lineTo(-5, 5).quadraticCurveTo(0, 3.2, 5, 5).closePath().fill(furD).stroke(ln)
      t2 = null
      tailLen = 4
      break
    case 'hoofed':
      t1.ellipse(0, 5, 2.6, 6).fill(mane).stroke(ln)
      t2.ellipse(0, 3.4, 2.3, 4.4).fill(mane).stroke(ln)
      t2.moveTo(-0.8, 1).lineTo(-0.6, 6).moveTo(0.8, 1).lineTo(0.9, 6).stroke({ width: 0.6, color: shade(mane, 0.3), alpha: 0.7 })
      break
    case 'marten':
      t1.ellipse(0, 5.5, 3.4, 7.2).fill(shade(fur, -0.15)).stroke(ln)
      t2.ellipse(0, 4, 3, 5.4).fill(shade(fur, -0.28)).stroke(ln)
      tailLen = 10
      break
  }

  const eyesFront = (head: GraphicsContext, blink: GraphicsContext, lid: number, dx = 4, y = -9.6, big = 1): void => {
    for (const s of [-1, 1]) {
      if (darkFur && sp !== 'penguin' && sp !== 'owl') head.circle(s * dx, y, 2.5 * big).fill(shade(fur, 0.3))
      head.ellipse(s * dx, y, 1.6 * big, 2.1 * big).fill(ink.eye)
      head.circle(s * dx + 0.6, y - 0.9, 0.62 * big).fill(0xffffff)
      blink.ellipse(s * dx, y, 2.1 * big, 2.6 * big).fill(lid)
      blink.moveTo(s * dx - 1.5, y + 0.3).quadraticCurveTo(s * dx, y + 1.5, s * dx + 1.5, y + 0.3).stroke({ width: 1, color: ink.line, cap: 'round' })
    }
  }
  const eyeSide = (head: GraphicsContext, blink: GraphicsContext, lid: number, x = 4.4, y = -9.6, big = 1): void => {
    if (darkFur && sp !== 'penguin' && sp !== 'owl') head.circle(x, y, 2.5 * big).fill(shade(fur, 0.3))
    head.ellipse(x, y, 1.5 * big, 2.1 * big).fill(ink.eye)
    head.circle(x + 0.6, y - 0.8, 0.6 * big).fill(0xffffff)
    blink.ellipse(x, y, 2 * big, 2.6 * big).fill(lid)
    blink.moveTo(x - 1.4, y + 0.3).quadraticCurveTo(x, y + 1.5, x + 1.4, y + 0.3).stroke({ width: 1, color: ink.line, cap: 'round' })
  }
  const whiskers = (head: GraphicsContext, x: number, y: number, dir: number, n = 3, len = 6): void => {
    for (let i = 0; i < n; i++) {
      const dy = (i - (n - 1) / 2) * 1.1
      head.moveTo(x, y + dy).lineTo(x + dir * len, y + dy * 2 - 0.4).stroke(thin)
    }
  }
  const cheeks = (head: GraphicsContext, dx = 6.3, y = -5.6): void => {
    for (const s of [-1, 1]) head.ellipse(s * dx, y, 1.7, 1.1).fill({ color: ink.cheek, alpha: ink.cheekAlpha })
  }

  /** ears / tufts behind the head circle (front & back views, mirrored by s) */
  const earsBehind = (head: GraphicsContext, f: Facing): void => {
    const front = f === 'down'
    for (const s of [-1, 1]) {
      switch (sp) {
        case 'cat':
          head.poly([s * 9.8, -13.5, s * 8.8, -25.5, s * 2.6, -17.8]).fill(fur).stroke(ln)
          if (front) head.poly([s * 8.5, -15.5, s * 8.2, -22.5, s * 5, -18]).fill(pink)
          break
        case 'fox':
          head.poly([s * 10.6, -12.5, s * 10.2, -28.5, s * 2.4, -17.5]).fill(fur).stroke(ln)
          head.poly([s * 10.35, -22.8, s * 10.2, -28.5, s * 7.2, -24.4]).fill(furD)
          if (front) head.poly([s * 9.2, -15, s * 9.2, -22, s * 5.5, -18]).fill(belly)
          break
        case 'rodent':
          head.circle(s * 8.4, -17.2, 5.4).fill(fur).stroke(ln)
          if (front) head.circle(s * 8.4, -17.2, 3.4).fill(pink)
          break
        case 'rabbit':
          head.ellipse(s * 4.6, -24.5, 3.2, 9).fill(fur).stroke(ln)
          if (front) head.ellipse(s * 4.6, -23.6, 1.7, 6.4).fill(pink)
          break
        case 'bear':
          head.circle(s * 8.4, -17, 4.2).fill(fur).stroke(ln)
          if (front) head.circle(s * 8.4, -17, 2.3).fill(shade(belly, -0.08))
          break
        case 'deer':
          head.moveTo(s * 7, -15.5).quadraticCurveTo(s * 15, -21, s * 17.8, -15.8).quadraticCurveTo(s * 13, -11.6, s * 7.5, -12).closePath().fill(fur).stroke(ln)
          if (front) head.moveTo(s * 9, -14.6).quadraticCurveTo(s * 14, -17.8, s * 15.8, -15.6).quadraticCurveTo(s * 12.6, -13.4, s * 9, -13.4).closePath().fill(belly)
          break
        case 'hoofed':
          head.poly([s * 8.6, -14, s * 10, -24.5, s * 3.6, -17.8]).fill(fur).stroke(ln)
          if (front) head.poly([s * 8, -15.6, s * 9.2, -22, s * 5.6, -18]).fill(belly)
          break
        case 'marten':
          head.circle(s * 8.6, -16.4, 3.6).fill(fur).stroke(ln)
          if (front) head.circle(s * 8.6, -16.4, 1.9).fill(belly)
          break
        case 'owl':
          head.poly([s * 9.2, -15, s * 11.4, -25, s * 4, -18.6]).fill(furD).stroke(ln)
          break
      }
    }
  }
  /** ear in profile, behind the head circle */
  const earSide = (head: GraphicsContext): void => {
    switch (sp) {
      case 'cat':
        head.poly([-5.6, -15, -3.2, -25.5, 2.6, -17.6]).fill(fur).stroke(ln)
        head.poly([-3.8, -16, -3, -22.5, 0.6, -17.6]).fill(pink)
        break
      case 'fox':
        head.poly([-6.2, -14, -3.6, -28.5, 3, -17.2]).fill(fur).stroke(ln)
        head.poly([-4.2, -23.4, -3.6, -28.5, -1.2, -24]).fill(furD)
        break
      case 'rodent':
        head.circle(-3, -18.2, 5.4).fill(fur).stroke(ln)
        head.circle(-2.4, -18.2, 3.2).fill(pink)
        break
      case 'rabbit':
        head.ellipse(-6.4, -23, 2.8, 8.6).fill(furD).stroke(ln)
        head.ellipse(-2.6, -24, 3.2, 9).fill(fur).stroke(ln)
        head.ellipse(-2.2, -23.2, 1.6, 6.2).fill(pink)
        break
      case 'bear':
        head.circle(-3.6, -17.6, 4.2).fill(fur).stroke(ln)
        head.circle(-3.2, -17.6, 2.2).fill(shade(belly, -0.08))
        break
      case 'deer':
        head.moveTo(-3, -15.5).quadraticCurveTo(-11, -21.5, -15, -17).quadraticCurveTo(-10, -12.2, -3, -12.4).closePath().fill(fur).stroke(ln)
        break
      case 'hoofed':
        head.poly([-5.4, -15, -3.6, -24.5, 0.8, -17.4]).fill(fur).stroke(ln)
        break
      case 'marten':
        head.circle(-3.4, -17.6, 3.6).fill(fur).stroke(ln)
        head.circle(-3, -17.6, 1.8).fill(belly)
        break
      case 'owl':
        head.poly([-3.6, -16.6, -6, -25, 0.8, -18.6]).fill(furD).stroke(ln)
        break
    }
  }
  /** things on top of the head circle: antlers, forelock, floppy ears, crest */
  const crown = (head: GraphicsContext, f: Facing): void => {
    const st = { width: 1.7, color: antler, cap: 'round' as const, join: 'round' as const }
    if (sp === 'deer' && o.hat !== 'antlers') {
      if (f === 'side') {
        head.moveTo(-1, -18.5).lineTo(-2.4, -24).lineTo(-0.6, -28.5).moveTo(-1.9, -22).lineTo(-6.2, -25.2).stroke({ ...st, color: shade(antler, -0.2) })
        head.moveTo(1.4, -18.5).lineTo(1.2, -24.4).lineTo(3.6, -28.4).moveTo(1.3, -22.4).lineTo(-2.4, -26.6).stroke(st)
      } else {
        for (const s of [-1, 1]) {
          head.moveTo(s * 4.6, -18).lineTo(s * 6.8, -24).lineTo(s * 9.6, -28.4).moveTo(s * 6.2, -22.4).lineTo(s * 3.2, -26.6).moveTo(s * 8.3, -26).lineTo(s * 12.4, -26.4).stroke(st)
        }
      }
    }
    if (sp === 'hoofed') {
      if (f === 'side') {
        for (const [x, y, r] of [[-5.5, -17, 3], [-8.4, -13, 3.1], [-9.6, -8.4, 2.9], [-9.4, -4, 2.4], [0, -18.6, 2.6]] as const) head.circle(x, y, r).fill(mane)
      } else if (f === 'down') {
        for (const [x, y, r] of [[-2.2, -18.4, 3], [1.6, -18.8, 3.2], [-0.2, -16.4, 2.6]] as const) head.circle(x, y, r).fill(mane)
      } else {
        head.ellipse(0, -11, 3, 9).fill(mane)
      }
    }
    if (sp === 'dog') {
      const ear = furD
      if (f === 'side') {
        head.moveTo(-4.6, -16.5).quadraticCurveTo(1.2, -17.4, 0.4, -9).quadraticCurveTo(-0.4, -3.4, -3.8, -4.6).quadraticCurveTo(-6.4, -10, -4.6, -16.5).closePath().fill(ear).stroke(ln)
      } else {
        for (const s of [-1, 1]) {
          head.moveTo(s * 5.6, -17.6).quadraticCurveTo(s * 14.6, -17.6, s * 13.6, -6).quadraticCurveTo(s * 12.6, -1.8, s * 9.6, -3.8).quadraticCurveTo(s * 9, -10, s * 5.6, -14.4).closePath().fill(ear).stroke(ln)
        }
      }
    }
    if (sp === 'bird') {
      const cx = f === 'side' ? -1.5 : 0
      head.poly([cx - 1, -19, cx - 3.2, -24.4, cx + 0.4, -21, cx + 1.6, -24, cx + 1.4, -19]).fill(furD).stroke(lineStyle(ink, 0.8))
    }
  }

  const parts = {} as Record<Facing, FacingParts>
  const hats = hatsFor(o, ink, theme, fur)
  for (const f of FACINGS) {
    const torso = new GraphicsContext()
    const head = new GraphicsContext()
    const blink = new GraphicsContext()
    const side = f === 'side'

    /* ---------------- torso */
    if (sp === 'seal') {
      torso.ellipse(side ? -1 : 0, -10.6, side ? 10 : 9.4, 10.8).fill(fur).stroke(ln)
      if (f === 'down') torso.ellipse(0, -9.4, 6, 7.6).fill(belly)
      if (side) torso.ellipse(3.6, -9, 4.4, 7).fill(belly)
    } else if (sp === 'penguin') {
      torso.ellipse(0, -12.4, side ? 8.6 : 9.6, 10.6).fill(fur).stroke(ln)
      if (f === 'down') torso.ellipse(0, -11.4, 6.8, 8.6).fill(belly)
      if (side) torso.ellipse(3, -11.4, 4.6, 8.2).fill(belly)
    } else {
      const big = sp === 'bear' ? 1.1 : 1
      if (side) {
        torso.ellipse(sp === 'marten' ? -1.5 : 0, -13.5, (sp === 'marten' ? 9.6 : 8) * big, 8.6 * big).fill(fur).stroke(ln)
        if (sp === 'marten') torso.ellipse(4.2, -17, 3.6, 3.6).fill(belly)
        else torso.ellipse(3, -12.5, 4, 6).fill(belly)
      } else {
        torso.ellipse(0, -13.5, 9.2 * big, 9 * big).fill(fur).stroke(ln)
        if (f === 'down') {
          if (sp === 'marten') torso.ellipse(0, -17, 5.4, 3.8).fill(belly)
          else if (winged) torso.ellipse(0, -12.4, 6.4, 7.4).fill(belly)
          else torso.ellipse(0, -12, 5.6, 6.6).fill(belly)
        } else {
          torso.moveTo(-3, -18).quadraticCurveTo(0, -14, 3, -18).stroke({ width: 1, color: shade(fur, -0.2) })
        }
      }
      if (sp === 'owl' && f !== 'up') {
        const cx = side ? 3 : 0
        for (const [x, y] of [[-2.6, -14.5], [2.6, -14.5], [0, -11.5], [-2.6, -8.5], [2.6, -8.5]] as const) {
          torso.moveTo(cx + x - 1.2, y).lineTo(cx + x, y + 1).lineTo(cx + x + 1.2, y).stroke({ width: 0.8, color: furD, alpha: 0.7, cap: 'round', join: 'round' })
        }
      }
      if (sp === 'deer' && f !== 'down') {
        for (const [x, y] of [[-4.5, -16], [4.5, -14.6], [-2, -11], [3, -9.6]] as const) torso.circle(side ? x - 1 : x, y, 1.1).fill({ color: white, alpha: 0.8 })
      }
    }
    if (o.apron) torso.roundRect(side ? 2 : -5.5, -18, side ? 5.4 : 11, 11, 2.5).fill(themed(0xf4efe4, theme)).stroke(ln)
    if (o.scarf) scarfBand(torso, ink, f, o.hatMain, shade(o.hatMain, 0.3), -22.5, 8)
    torso.moveTo(8.6, -19).quadraticCurveTo(9.8, -13, 8.6, -7).stroke(rimStyle(ink))

    /* ---------------- head */
    if (side) {
      earSide(head)
      head.circle(-0.5, -9, sp === 'bear' ? 11 : 10.5).fill(fur).stroke(ln)
      let lid = fur
      switch (sp) {
        case 'cat':
          head.ellipse(8.4, -5.6, 3.4, 2.7).fill(belly).stroke(ln)
          head.poly([10.6, -7.6, 12.4, -7.4, 11.4, -6]).fill(pink)
          whiskers(head, 9.5, -5, 1)
          break
        case 'dog':
          head.ellipse(8.6, -5.2, 5.8, 4).fill(belly).stroke(ln)
          head.ellipse(13.8, -6.8, 2.1, 1.6).fill(ink.eye)
          head.ellipse(10.6, -1.6, 1.2, 1.5).fill(pink).stroke(lineStyle(ink, 0.7))
          break
        case 'fox':
          head.moveTo(3.4, -9.2).lineTo(15.6, -6.2).lineTo(4.6, -1.4).closePath().fill(belly).stroke(ln)
          head.circle(15, -6.3, 1.5).fill(ink.eye)
          break
        case 'bird':
          head.poly([8.4, -9.4, 15.4, -7.4, 8.4, -5]).fill(beak).stroke(lineStyle(ink, 0.8))
          break
        case 'owl':
          head.circle(4.6, -9.4, 4.8).fill(belly)
          lid = belly
          head.poly([8.6, -8.6, 11.2, -6.8, 8.6, -5]).fill(beak).stroke(lineStyle(ink, 0.8))
          break
        case 'penguin':
          head.circle(4, -9.4, 5.2).fill(belly)
          lid = belly
          head.poly([8.4, -8.6, 14.4, -6.8, 8.4, -5.4]).fill(beak).stroke(lineStyle(ink, 0.8))
          break
        case 'deer':
          head.ellipse(8.6, -5, 5.4, 4.2).fill(belly).stroke(ln)
          head.ellipse(13.4, -6.4, 1.8, 1.4).fill(ink.eye)
          break
        case 'rodent':
          head.ellipse(8.4, -6, 4.2, 3).fill(belly).stroke(ln)
          head.circle(12.5, -6.8, 1.3).fill(pink)
          head.rect(9.6, -3.6, 1.5, 2).fill(white).stroke(lineStyle(ink, 0.6))
          whiskers(head, 10.5, -5.6, 1, 2, 5)
          break
        case 'rabbit':
          head.ellipse(8.2, -5.8, 3.4, 2.8).fill(belly).stroke(ln)
          head.circle(11.3, -6.6, 1.1).fill(pink)
          break
        case 'bear':
          head.ellipse(8.6, -5.4, 5.4, 4.2).fill(belly).stroke(ln)
          head.ellipse(13.4, -7, 2.1, 1.5).fill(ink.eye)
          break
        case 'seal':
          head.ellipse(8.4, -5.4, 4.4, 3.4).fill(belly).stroke(ln)
          head.circle(12.4, -6.8, 1.2).fill(ink.eye)
          whiskers(head, 10, -4.8, 1, 3, 6)
          break
        case 'hoofed':
          head.ellipse(8.6, -4.8, 6, 4.6).fill(belly).stroke(ln)
          head.ellipse(13, -5.6, 0.8, 1).fill(furD)
          break
        case 'marten':
          head.ellipse(8.6, -6, 4.8, 3).fill(belly).stroke(ln)
          head.circle(13.2, -6.8, 1.3).fill(ink.eye)
          whiskers(head, 10.6, -5.2, 1, 2, 4.5)
          break
      }
      if (sp === 'owl') {
        head.circle(4.6, -9.6, 2.7).fill(beak)
        head.circle(4.9, -9.6, 1.6).fill(ink.eye)
        head.circle(5.4, -10.3, 0.6).fill(0xffffff)
        blink.circle(4.6, -9.6, 3).fill(lid)
        blink.moveTo(2.4, -9.4).quadraticCurveTo(4.6, -8, 6.8, -9.4).stroke({ width: 1, color: ink.line, cap: 'round' })
      } else {
        eyeSide(head, blink, lid, 4.4, -9.6, sp === 'seal' ? 1.2 : 1)
      }
      head.ellipse(3.6, -5.4, 1.8, 1.1).fill({ color: ink.cheek, alpha: ink.cheekAlpha })
      if (o.glasses) head.circle(4.6, -9.6, 2.8).stroke({ width: 1, color: 0x3a3340 })
      crown(head, f)
      head.arc(-0.5, -9, 11, -1.3, 0.3).stroke(rimStyle(ink))
    } else {
      earsBehind(head, f)
      head.circle(0, -9, sp === 'bear' ? 11 : 10.5).fill(fur).stroke(ln)
      if (f === 'down') {
        let lid = fur
        switch (sp) {
          case 'cat':
            for (const s of [-1, 1]) head.ellipse(s * 1.9, -4.8, 2.5, 1.9).fill(belly)
            head.poly([-1.3, -6.9, 1.3, -6.9, 0, -5.5]).fill(pink)
            head.moveTo(-1.8, -3.6).quadraticCurveTo(-0.9, -2.6, 0, -3.9).quadraticCurveTo(0.9, -2.6, 1.8, -3.6).stroke({ width: 0.9, color: ink.line, cap: 'round' })
            for (const s of [-1, 1]) whiskers(head, s * 4.4, -4.6, s, 3, 6.5)
            break
          case 'dog':
            head.ellipse(0, -4.8, 5.8, 4.2).fill(belly)
            head.ellipse(0, -6.5, 2.4, 1.7).fill(ink.eye)
            head.ellipse(-0.7, -7, 0.8, 0.45).fill({ color: 0xffffff, alpha: 0.6 })
            head.moveTo(0, -4.8).lineTo(0, -3.6).moveTo(-2, -3.4).quadraticCurveTo(0, -2.2, 2, -3.4).stroke({ width: 0.9, color: ink.line, cap: 'round' })
            head.ellipse(0.9, -1.8, 1.3, 1.6).fill(pink).stroke(lineStyle(ink, 0.7))
            break
          case 'fox':
            head.moveTo(-9.9, -8).quadraticCurveTo(-5, -0.8, 0, -1).quadraticCurveTo(5, -0.8, 9.9, -8).quadraticCurveTo(5, -5, 0, -6.6).quadraticCurveTo(-5, -5, -9.9, -8).closePath().fill(belly)
            head.ellipse(0, -5.4, 1.7, 1.2).fill(ink.eye)
            head.moveTo(-1.4, -3.4).quadraticCurveTo(0, -2.4, 1.4, -3.4).stroke({ width: 0.9, color: ink.line, cap: 'round' })
            break
          case 'bird':
            head.poly([-2.1, -6.8, 2.1, -6.8, 0, -3]).fill(beak).stroke(lineStyle(ink, 0.8))
            break
          case 'owl':
            for (const s of [-1, 1]) head.circle(s * 4.3, -9.4, 4.6).fill(belly)
            lid = belly
            head.poly([-1.3, -7, 1.3, -7, 0, -3.8]).fill(beak).stroke(lineStyle(ink, 0.8))
            break
          case 'penguin':
            for (const s of [-1, 1]) head.circle(s * 3.6, -9.2, 4.4).fill(belly)
            head.ellipse(0, -5.2, 6, 3.6).fill(belly)
            lid = belly
            head.poly([-1.9, -6.6, 1.9, -6.6, 0, -3.4]).fill(beak).stroke(lineStyle(ink, 0.8))
            break
          case 'deer':
            head.ellipse(0, -4, 4.6, 4.2).fill(belly)
            head.ellipse(0, -5.8, 2.2, 1.5).fill(ink.eye)
            head.moveTo(-1.4, -2.6).quadraticCurveTo(0, -1.6, 1.4, -2.6).stroke({ width: 0.9, color: ink.line, cap: 'round' })
            break
          case 'rodent':
            head.ellipse(0, -5, 3.8, 2.8).fill(belly)
            head.circle(0, -6.3, 1.4).fill(pink)
            head.rect(-1.1, -4.6, 2.2, 2.4).fill(white).stroke(lineStyle(ink, 0.6))
            head.moveTo(0, -4.6).lineTo(0, -2.2).stroke({ width: 0.5, color: ink.line, alpha: 0.5 })
            for (const s of [-1, 1]) whiskers(head, s * 3.4, -5.2, s, 2, 6)
            break
          case 'rabbit':
            for (const s of [-1, 1]) head.ellipse(s * 1.8, -4.8, 2.3, 1.8).fill(belly)
            head.ellipse(0, -6.2, 1.2, 0.9).fill(pink)
            head.rect(-0.9, -4.2, 1.8, 1.8).fill(white).stroke(lineStyle(ink, 0.5))
            break
          case 'bear':
            head.ellipse(0, -4.6, 5.4, 4).fill(belly)
            head.ellipse(0, -6, 2.6, 1.8).fill(ink.eye)
            head.ellipse(-0.8, -6.5, 0.8, 0.45).fill({ color: 0xffffff, alpha: 0.6 })
            head.moveTo(0, -4.4).lineTo(0, -3.2).moveTo(-1.8, -2.8).quadraticCurveTo(0, -1.8, 1.8, -2.8).stroke({ width: 0.9, color: ink.line, cap: 'round' })
            break
          case 'seal':
            for (const s of [-1, 1]) head.circle(s * 2.2, -4.8, 2.6).fill(belly)
            head.ellipse(0, -6.6, 1.7, 1.1).fill(ink.eye)
            for (const s of [-1, 1]) {
              for (const [x, y] of [[1.6, -5.2], [2.8, -4.2], [1.8, -3.6]] as const) head.circle(s * x, y, 0.35).fill({ color: ink.line, alpha: 0.6 })
              whiskers(head, s * 4.4, -4.6, s, 3, 5.5)
            }
            break
          case 'hoofed':
            head.ellipse(0, -3.8, 5, 4.6).fill(belly)
            for (const s of [-1, 1]) head.ellipse(s * 1.8, -4, 0.7, 0.95).fill(furD)
            head.moveTo(-1.6, -1.6).quadraticCurveTo(0, -0.8, 1.6, -1.6).stroke({ width: 0.9, color: ink.line, cap: 'round' })
            break
          case 'marten':
            head.ellipse(0, -4.6, 4, 3).fill(belly)
            head.ellipse(0, -6.1, 1.5, 1).fill(ink.eye)
            for (const s of [-1, 1]) whiskers(head, s * 3.4, -4.6, s, 2, 4.5)
            break
        }
        if (sp === 'owl') {
          for (const s of [-1, 1]) {
            head.circle(s * 4.3, -9.6, 2.8).fill(beak)
            head.circle(s * 4.3, -9.6, 1.7).fill(ink.eye)
            head.circle(s * 4.3 + 0.7, -10.4, 0.6).fill(0xffffff)
            blink.circle(s * 4.3, -9.6, 3.1).fill(lid)
            blink.moveTo(s * 4.3 - 2.2, -9.4).quadraticCurveTo(s * 4.3, -8, s * 4.3 + 2.2, -9.4).stroke({ width: 1, color: ink.line, cap: 'round' })
          }
        } else {
          eyesFront(head, blink, lid, sp === 'penguin' ? 3.6 : 4, -9.6, sp === 'seal' ? 1.2 : 1)
        }
        cheeks(head, sp === 'owl' ? 7.4 : 6.3, sp === 'owl' ? -5 : -5.6)
        if (o.glasses) {
          head.circle(-4, -9.6, 2.8).stroke({ width: 1, color: 0x3a3340 })
          head.circle(4, -9.6, 2.8).stroke({ width: 1, color: 0x3a3340 })
        }
      } else if (sp === 'marten' || sp === 'fox' || sp === 'deer') {
        head.moveTo(-3, -4).quadraticCurveTo(0, -1, 3, -4).stroke({ width: 1, color: shade(fur, -0.2) })
      }
      crown(head, f)
      head.arc(0, -9, 11, -1.3, 0.3).stroke(rimStyle(ink))
    }
    parts[f] = {
      torso,
      head,
      blink: f === 'up' ? null : blink,
      hat: o.hat === 'none' ? null : hats[f],
      legL: leg,
      legR: leg,
      armL: arm,
      armR: arm,
      tail1: t1,
      tail2: t2,
      extra: null,
    }
  }
  const tail: Record<Facing, Anchor> =
    sp === 'seal'
      ? { down: { x: 0, y: -1.5, behind: true, rot: 0 }, up: { x: 0, y: -2, behind: false, rot: 0 }, side: { x: -9, y: -3, behind: true, rot: 1.2 } }
      : sp === 'penguin' || sp === 'rabbit' || sp === 'bear'
        ? { down: { x: 0, y: -7, behind: true, rot: 0 }, up: { x: 0, y: -7, behind: false, rot: 0 }, side: { x: -8, y: -9, behind: true, rot: 1.4 } }
        : {
            down: { x: 5, y: -9, behind: true, rot: winged ? 2.6 : 2.3 },
            up: { x: 0, y: -8, behind: false, rot: 2.95 },
            side: { x: -7, y: -10, behind: true, rot: winged ? 1.3 : 1.9 },
          }
  const earTop = sp === 'rabbit' ? -34 : sp === 'fox' ? -29 : sp === 'deer' && o.hat !== 'antlers' ? -29.5 : sp === 'owl' ? -27 : -26
  return {
    parts,
    gait: flippered ? 'waddle' : 'biped',
    neckY,
    hipY: -7,
    shoulderY: flippered ? -18 : -17.5,
    legSpread: sp === 'penguin' ? 3.6 : 4,
    armSpread: flippered ? 8.8 : winged ? 7.4 : sp === 'bear' ? 8.6 : 7.8,
    armBase: flippered ? 0.32 : 0.22,
    tail,
    tailLen,
    tailStyle: 'wag',
    extra: null,
    glow: null,
    glowAdd: false,
    shadowScale: sp === 'bear' || sp === 'seal' ? 1.05 : 0.95,
    hover: 0,
    puff: 'breath',
    puffTint: themed(0xffffff, theme),
    mouth: { down: { x: 0, y: neckY - 3 }, up: { x: 0, y: neckY - 2 }, side: { x: 14, y: neckY - 5 } },
    alpha: 1,
    topY: neckY + Math.min(earTop, HAT_TOP[o.hat]),
    theme,
  }
}

/* ------------------------------------------------------------------ snowman */

export function buildSnowmanSpec(o: CreatureLook, ink: Ink, theme: Theme): RigSpec {
  const neckY = -31
  const snow = ink.snow
  const sh = ink.snowShade
  const stick = themed(0x6b4428, theme)
  const armR = new GraphicsContext()
  armR.moveTo(0, 0).lineTo(8, -4.5).lineTo(12.5, -8).stroke({ width: 1.9, color: stick, cap: 'round', join: 'round' })
  armR.moveTo(8, -4.5).lineTo(10.5, -0.8).stroke({ width: 1.5, color: stick, cap: 'round' })
  armR.moveTo(12.5, -8).lineTo(13.5, -11).stroke({ width: 1.3, color: stick, cap: 'round' })
  armR.moveTo(12.5, -8).lineTo(15.4, -8.6).stroke({ width: 1.3, color: stick, cap: 'round' })
  const armL = new GraphicsContext()
  armL.moveTo(0, 0).lineTo(-8, -4.5).lineTo(-12.5, -8).stroke({ width: 1.9, color: stick, cap: 'round', join: 'round' })
  armL.moveTo(-8, -4.5).lineTo(-10.5, -0.8).stroke({ width: 1.5, color: stick, cap: 'round' })
  armL.moveTo(-12.5, -8).lineTo(-13.5, -11).stroke({ width: 1.3, color: stick, cap: 'round' })
  armL.moveTo(-12.5, -8).lineTo(-15.4, -8.6).stroke({ width: 1.3, color: stick, cap: 'round' })
  const scarfCol = o.primary
  const stripe = o.secondary
  const tail = scarfTail(ink, scarfCol, stripe)
  const hats = hatsFor(o, ink, theme, snow)
  const parts = {} as Record<Facing, FacingParts>
  for (const f of FACINGS) {
    const torso = new GraphicsContext()
    torso.circle(0, -10, 11.5).fill(snow).stroke(lineStyle(ink))
    torso.ellipse(2.5, -6, 8.2, 4.6).fill({ color: sh, alpha: 0.55 })
    torso.circle(-4.5, -15, 2.8).fill({ color: 0xffffff, alpha: 0.7 })
    torso.circle(0, -24, 8.6).fill(snow).stroke(lineStyle(ink))
    torso.ellipse(2, -21, 6, 3.2).fill({ color: sh, alpha: 0.55 })
    if (f === 'down') {
      torso.circle(0, -26.5, 1.3).fill(ink.coal)
      torso.circle(0, -22.6, 1.3).fill(ink.coal)
      torso.circle(0, -12, 1.4).fill(ink.coal)
    } else if (f === 'side') {
      torso.circle(6.2, -25, 1.2).fill(ink.coal)
      torso.circle(6.6, -21.4, 1.2).fill(ink.coal)
    }
    // little snow sparkles
    torso.circle(-6, -6, 0.7).fill({ color: 0xffffff, alpha: 0.9 })
    torso.circle(5, -27, 0.6).fill({ color: 0xffffff, alpha: 0.9 })
    scarfBand(torso, ink, f, scarfCol, stripe, -33.5, 8)
    torso.moveTo(10.8, -16).quadraticCurveTo(12, -10, 10.5, -4).stroke(rimStyle(ink))

    const head = new GraphicsContext()
    const blink = new GraphicsContext()
    const hx = f === 'side' ? -0.5 : 0
    head.circle(hx, -9, 9.6).fill(snow).stroke(lineStyle(ink))
    head.ellipse(hx + 2, -5.5, 6.5, 3.2).fill({ color: sh, alpha: 0.5 })
    head.circle(hx - 3.6, -13, 2).fill({ color: 0xffffff, alpha: 0.75 })
    if (f === 'down') {
      for (const s of [-1, 1]) {
        head.circle(s * 3.3, -10.5, 1.45).fill(ink.coal)
        head.circle(s * 3.3 + 0.5, -11, 0.45).fill(0xffffff)
        blink.circle(s * 3.3, -10.5, 2).fill(snow)
        blink.moveTo(s * 3.3 - 1.4, -10.4).quadraticCurveTo(s * 3.3, -9.4, s * 3.3 + 1.4, -10.4).stroke({ width: 1, color: ink.coal, cap: 'round' })
      }
      head.poly([-1.3, -8.2, 1.3, -7.2, 5, -4.6]).fill(ink.carrot).stroke(lineStyle(ink, 0.8))
      const dots: number[] = [-3.6, -4.2, -1.8, -3.2, 0, -2.8, 1.8, -3.2, 3.6, -4.2]
      for (let i = 0; i < dots.length; i += 2) head.circle(dots[i], dots[i + 1], 0.75).fill(ink.coal)
    } else if (f === 'side') {
      head.circle(4, -10.5, 1.4).fill(ink.coal)
      head.circle(4.5, -11, 0.45).fill(0xffffff)
      head.poly([6.5, -8.6, 6.5, -6, 16.5, -7]).fill(ink.carrot).stroke(lineStyle(ink, 0.8))
      head.moveTo(9, -8).lineTo(9.6, -6.6).stroke({ width: 0.6, color: shade(ink.carrot, -0.3) })
      head.circle(3.2, -4.2, 0.7).fill(ink.coal)
      head.circle(5.2, -3.4, 0.7).fill(ink.coal)
      head.circle(7.2, -3.6, 0.7).fill(ink.coal)
      blink.circle(4, -10.5, 2).fill(snow)
      blink.moveTo(2.7, -10.4).quadraticCurveTo(4, -9.4, 5.3, -10.4).stroke({ width: 1, color: ink.coal, cap: 'round' })
    }
    head.arc(hx, -9, 10, -1.3, 0.3).stroke(rimStyle(ink))
    parts[f] = {
      torso,
      head,
      blink: f === 'up' ? null : blink,
      hat: o.hat === 'none' ? null : hats[f],
      legL: null,
      legR: null,
      armL,
      armR,
      tail1: tail[0],
      tail2: tail[1],
      extra: null,
    }
  }
  const off = neckY + 21.5
  const tailA: Record<Facing, Anchor> = {
    down: { ...SCARF_ANCHOR.down, y: SCARF_ANCHOR.down.y + off - 1, x: 4 },
    up: { ...SCARF_ANCHOR.up, y: SCARF_ANCHOR.up.y + off - 1 },
    side: { ...SCARF_ANCHOR.side, y: SCARF_ANCHOR.side.y + off - 1, x: -4 },
  }
  return {
    parts,
    gait: 'waddle',
    neckY,
    hipY: -8,
    shoulderY: -25,
    legSpread: 0,
    armSpread: 7.4,
    armBase: 0,
    tail: tailA,
    tailLen: 7.5,
    tailStyle: 'scarf',
    extra: null,
    glow: null,
    glowAdd: false,
    shadowScale: 1.1,
    hover: 0,
    puff: 'snowflake',
    puffTint: 0xffffff,
    mouth: { down: { x: 0, y: neckY - 18 }, up: { x: 0, y: neckY - 18 }, side: { x: 0, y: neckY - 18 } },
    alpha: 1,
    topY: neckY + (o.hat === 'none' ? -21 : HAT_TOP[o.hat] + 1),
    theme,
  }
}

/* ------------------------------------------------------------------ spirit (floating wisp) */

export function buildSpiritSpec(o: CreatureLook, ink: Ink, theme: Theme): RigSpec {
  const dark = theme === 'dark'
  // spirits keep their luminous colours even at night, they ARE the light
  const body = dark ? shade(o.primary, 0.05) : shade(o.primary, 0.35)
  const glowCol = dark ? shade(o.secondary, 0.25) : o.secondary
  const neckY = -13
  const glow = new GraphicsContext()
  const rings: number[] = dark ? [30, 0.05, 23, 0.08, 17, 0.12, 12, 0.18] : [24, 0.06, 18, 0.09, 13, 0.12]
  for (let i = 0; i < rings.length; i += 2) glow.circle(0, -22, rings[i]).fill({ color: glowCol, alpha: rings[i + 1] })

  const arm = new GraphicsContext()
  arm.ellipse(0, 3.4, 2.4, 3.8).fill({ color: body, alpha: 0.75 })
  arm.ellipse(0, 4.4, 1.2, 2).fill({ color: 0xffffff, alpha: 0.35 })
  const t1 = new GraphicsContext()
  t1.moveTo(-10.5, -1).quadraticCurveTo(-7, 8, 0, 11).quadraticCurveTo(7, 8, 10.5, -1).closePath().fill({ color: body, alpha: 0.72 })
  t1.moveTo(-4, 1).quadraticCurveTo(-1, 6, 1, 9).stroke({ width: 1, color: 0xffffff, alpha: 0.3 })
  const t2 = new GraphicsContext()
  t2.moveTo(-5, -1).quadraticCurveTo(-2, 6, 1.5, 9.5).quadraticCurveTo(2.5, 4, 5, -1).closePath().fill({ color: body, alpha: 0.6 })
  t2.circle(1.5, 9.5, 1).fill({ color: glowCol, alpha: 0.8 })

  const hats = hatsFor(o, ink, theme, body)
  const parts = {} as Record<Facing, FacingParts>
  for (const f of FACINGS) {
    const torso = new GraphicsContext()
    torso.circle(0, -22, 11.8).fill({ color: body, alpha: 0.8 }).stroke({ width: 1.3, color: glowCol, alpha: dark ? 0.8 : 0.55 })
    torso.circle(-3, -25.5, 5.2).fill({ color: 0xffffff, alpha: dark ? 0.22 : 0.4 })
    torso.circle(-5.5, -28, 1.4).fill({ color: 0xffffff, alpha: 0.8 })
    const head = new GraphicsContext()
    const eyeCol = dark ? glowCol : ink.eye
    if (f === 'down') {
      for (const s of [-1, 1]) {
        if (dark) head.ellipse(s * 3.8, -9.5, 3.2, 3.8).fill({ color: glowCol, alpha: 0.25 })
        head.ellipse(s * 3.8, -9.5, 1.9, 2.7).fill(eyeCol)
        head.circle(s * 3.8 + (dark ? 0 : 0.6), -10.4, dark ? 0.9 : 0.7).fill(0xffffff)
        head.ellipse(s * 6.4, -6, 1.8, 1.1).fill({ color: ink.cheek, alpha: ink.cheekAlpha * 0.7 })
      }
      head.ellipse(0, -5.2, 1.4, 1.9).fill({ color: dark ? glowCol : ink.eye, alpha: 0.85 })
    } else if (f === 'side') {
      if (dark) head.ellipse(5, -9.5, 3.2, 3.8).fill({ color: glowCol, alpha: 0.25 })
      head.ellipse(5, -9.5, 1.8, 2.6).fill(eyeCol)
      head.circle(5.3, -10.4, 0.8).fill(0xffffff)
      head.ellipse(8, -5.2, 1.1, 1.6).fill({ color: dark ? glowCol : ink.eye, alpha: 0.85 })
    } else {
      head.moveTo(-4.5, -14).quadraticCurveTo(1, -17.5, 4.5, -11).stroke({ width: 1.2, color: 0xffffff, alpha: 0.4 })
      head.moveTo(-3, -6).quadraticCurveTo(0, -8, 2.5, -4).stroke({ width: 1, color: 0xffffff, alpha: 0.3 })
    }
    parts[f] = {
      torso,
      head,
      blink: null,
      hat: o.hat === 'none' ? null : hats[f],
      legL: null,
      legR: null,
      armL: arm,
      armR: arm,
      tail1: t1,
      tail2: t2,
      extra: null,
    }
  }
  const ta: Anchor = { x: 0, y: -15, behind: true, rot: 0 }
  return {
    parts,
    gait: 'float',
    neckY,
    hipY: -8,
    shoulderY: -21,
    legSpread: 0,
    armSpread: 11.5,
    armBase: 0.55,
    tail: { down: ta, up: ta, side: { ...ta, x: -1 } },
    tailLen: 9,
    tailStyle: 'wisp',
    extra: null,
    glow,
    glowAdd: dark,
    shadowScale: 0.6,
    hover: 7,
    puff: 'sparkle',
    puffTint: glowCol,
    mouth: { down: { x: 0, y: -22 }, up: { x: 0, y: -22 }, side: { x: 0, y: -22 } },
    alpha: dark ? 0.92 : 0.95,
    topY: neckY + (o.hat === 'none' ? -21 : HAT_TOP[o.hat]),
    theme,
  }
}

/* ------------------------------------------------------------------ automaton (brass wind-up toy) */

export function buildAutomatonSpec(o: CreatureLook, ink: Ink, theme: Theme): RigSpec {
  const dark = theme === 'dark'
  const paint = o.primary
  const lamp = dark ? shade(o.secondary, 0.25) : o.secondary
  const brass = ink.brass
  const brassD = ink.brassDark
  const plate = shade(brass, -0.4)
  const neckY = -22
  const leg = new GraphicsContext()
  leg.roundRect(-2.6, 0, 5.2, 6, 1.5).fill(brassD).stroke(lineStyle(ink))
  leg.moveTo(-2.6, 2.5).lineTo(2.6, 2.5).stroke({ width: 0.8, color: brass })
  leg.roundRect(-3.6, 5.4, 7.2, 2.9, 1.4).fill(brass).stroke(lineStyle(ink))
  const arm = new GraphicsContext()
  arm.roundRect(-2, -0.5, 4, 7, 1.5).fill(brass).stroke(lineStyle(ink))
  arm.circle(0, 2.5, 0.8).fill(brassD)
  arm.circle(0, 7.8, 2.5).fill(brassD).stroke(lineStyle(ink))
  arm.rect(-0.6, 7.6, 1.2, 2.8).fill(shade(brassD, -0.3))
  const key = new GraphicsContext()
  key.rect(-1, -6, 2, 6.5).fill(brassD).stroke(lineStyle(ink, 0.8))
  key.circle(-4.2, -8, 3.1).stroke({ width: 2.1, color: brass })
  key.circle(4.2, -8, 3.1).stroke({ width: 2.1, color: brass })
  key.circle(0, -8, 1.6).fill(brassD)

  const parts = {} as Record<Facing, FacingParts>
  const hats = hatsFor(o, ink, theme, brass)
  for (const f of FACINGS) {
    const torso = new GraphicsContext()
    const head = new GraphicsContext()
    const blink = new GraphicsContext()
    const side = f === 'side'
    const hw = side ? 6.5 : 9
    torso.roundRect(-hw, -23.5, hw * 2, 16, 3.5).fill(paint).stroke(lineStyle(ink))
    torso.roundRect(-hw, -23.5, hw * 2, 3, 1.5).fill(brass)
    torso.roundRect(-hw, -10.5, hw * 2, 3, 1.5).fill(brass)
    for (const s of [-1, 1]) {
      torso.circle(s * (hw - 2), -22, 0.8).fill(brassD)
      torso.circle(s * (hw - 2), -9, 0.8).fill(brassD)
    }
    if (f === 'down') {
      torso.circle(0, -15.5, 3.8).fill(themed(0xfff3d6, theme)).stroke({ width: 1.2, color: brassD })
      torso.moveTo(0, -15.5).lineTo(2, -17.6).stroke({ width: 0.9, color: 0xc0303a, cap: 'round' })
      torso.circle(0, -15.5, 0.6).fill(brassD)
    } else if (f === 'up') {
      for (let y = -19; y <= -12; y += 2.4) torso.moveTo(-5, y).lineTo(5, y).stroke({ width: 0.9, color: shade(paint, -0.3) })
    } else {
      torso.circle(4, -15.5, 2.2).fill(themed(0xfff3d6, theme)).stroke({ width: 1, color: brassD })
    }
    torso.moveTo(hw - 0.3, -20).lineTo(hw - 0.3, -9).stroke(rimStyle(ink))

    const ls = { width: 1, color: brass, cap: 'round' as const }
    if (f === 'down') {
      head.moveTo(0, -18.5).lineTo(0, -23).stroke({ width: 1.3, color: brassD })
      head.circle(0, -24.2, 2).fill(lamp).stroke(lineStyle(ink, 0.8))
      head.circle(-10, -11, 1.9).fill(brassD).stroke(lineStyle(ink, 0.8))
      head.circle(10, -11, 1.9).fill(brassD).stroke(lineStyle(ink, 0.8))
      head.roundRect(-9.5, -18.5, 19, 15.5, 4.5).fill(brass).stroke(lineStyle(ink))
      head.roundRect(-7.5, -16, 15, 11, 3.5).fill(plate)
      for (const s of [-1, 1]) {
        if (dark) head.circle(s * 3.4, -11, 3.6).fill({ color: lamp, alpha: 0.3 })
        head.circle(s * 3.4, -11, 2.3).fill(lamp)
        head.circle(s * 3.4 + 0.7, -11.8, 0.7).fill(0xffffff)
        blink.circle(s * 3.4, -11, 2.6).fill(plate)
        blink.moveTo(s * 3.4 - 2.2, -11).lineTo(s * 3.4 + 2.2, -11).stroke(ls)
      }
      head.moveTo(-2.8, -7.2).lineTo(2.8, -7.2).stroke(ls)
      head.moveTo(-2.2, -5.8).lineTo(2.2, -5.8).stroke(ls)
      head.moveTo(-6.5, -17.5).lineTo(-3, -17.5).stroke({ width: 0.9, color: 0xffffff, alpha: 0.5 })
    } else if (f === 'up') {
      head.moveTo(0, -18.5).lineTo(0, -23).stroke({ width: 1.3, color: brassD })
      head.circle(0, -24.2, 2).fill(lamp).stroke(lineStyle(ink, 0.8))
      head.roundRect(-9.5, -18.5, 19, 15.5, 4.5).fill(brass).stroke(lineStyle(ink))
      head.roundRect(-5, -15, 10, 8, 2).stroke({ width: 1, color: brassD })
      for (const [x, y] of [[-3.6, -13.4], [3.6, -13.4], [-3.6, -8.6], [3.6, -8.6]] as const) head.circle(x, y, 0.7).fill(brassD)
    } else {
      head.moveTo(-1, -18.5).lineTo(-1, -23).stroke({ width: 1.3, color: brassD })
      head.circle(-1, -24.2, 2).fill(lamp).stroke(lineStyle(ink, 0.8))
      head.roundRect(-8.5, -18.5, 17, 15.5, 4.5).fill(brass).stroke(lineStyle(ink))
      head.roundRect(0.5, -16, 7.5, 11, 3).fill(plate)
      if (dark) head.circle(4.8, -11, 3.5).fill({ color: lamp, alpha: 0.3 })
      head.circle(4.8, -11, 2.2).fill(lamp)
      head.circle(5.4, -11.7, 0.7).fill(0xffffff)
      head.moveTo(3, -6.6).lineTo(7, -6.6).stroke(ls)
      head.circle(-3.4, -11, 2.3).fill(brassD).stroke(lineStyle(ink, 0.8))
      head.circle(-3.4, -11, 0.8).fill(brass)
      blink.circle(4.8, -11, 2.5).fill(plate)
      blink.moveTo(2.7, -11).lineTo(6.9, -11).stroke(ls)
    }
    head.arc(0, -11, 10.5, -1.2, 0.2).stroke(rimStyle(ink))
    parts[f] = {
      torso,
      head,
      blink: f === 'up' ? null : blink,
      hat: o.hat === 'none' ? null : hats[f],
      legL: leg,
      legR: leg,
      armL: arm,
      armR: arm,
      tail1: null,
      tail2: null,
      extra: key,
    }
  }
  const extra: Record<Facing, Anchor> = {
    down: { x: 0, y: -21, behind: true, rot: 0 },
    up: { x: 0, y: -14, behind: false, rot: 0 },
    side: { x: -6.5, y: -15.5, behind: true, rot: -Math.PI / 2 },
  }
  return {
    parts,
    gait: 'stiff',
    neckY,
    hipY: -8,
    shoulderY: -21,
    legSpread: 4.2,
    armSpread: 10.6,
    armBase: 0.12,
    tail: null,
    tailLen: 0,
    tailStyle: 'scarf',
    extra,
    glow: null,
    glowAdd: false,
    shadowScale: 1,
    hover: 0,
    puff: 'steam',
    puffTint: themed(0xf2f2f2, theme),
    mouth: { down: { x: 0, y: neckY - 26 }, up: { x: 0, y: neckY - 26 }, side: { x: -1, y: neckY - 26 } },
    alpha: 1,
    topY: neckY + (o.hat === 'none' ? -26 : Math.min(-26, HAT_TOP[o.hat])),
    theme,
  }
}
