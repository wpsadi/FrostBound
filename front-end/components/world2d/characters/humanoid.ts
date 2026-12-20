import { GraphicsContext } from 'pixi.js'
import { buildHat, HAT_TOP } from './hats'
import { shade, themed, type Ink, type Theme } from './palette'
import type { Anchor, FacingParts, Facing, HatShape, RigSpec } from './types'

/* Shared geometry (root origin = feet). Head-local origin = neck, head centre (0,-9). */
export const NECK_Y = -21
export const HIP_Y = -8
export const SHOULDER_Y = -20.5

export function lineStyle(ink: Ink, w = 1.1) {
  return { width: w, color: ink.line, alpha: ink.lineAlpha, join: 'round' as const, cap: 'round' as const }
}

export function rimStyle(ink: Ink, w = 1.4) {
  return { width: w, color: ink.rim, alpha: ink.rimAlpha, cap: 'round' as const }
}

export function legCtx(ink: Ink, trousers: number, boot: number, pointy: boolean): GraphicsContext {
  const c = new GraphicsContext()
  c.roundRect(-2.4, 0, 4.8, 6.6, 2).fill(trousers).stroke(lineStyle(ink))
  if (pointy) {
    c.poly([1.5, 5.4, 6.4, 3.6, 3, 8.4]).fill(boot).stroke(lineStyle(ink, 0.9))
    c.circle(6.4, 3.6, 0.9).fill(0xf6c84c)
  }
  c.ellipse(0, 6.9, 3.2, 2.1).fill(boot).stroke(lineStyle(ink))
  c.ellipse(-0.9, 6.2, 1.2, 0.6).fill({ color: 0xffffff, alpha: 0.25 })
  return c
}

export function armCtx(ink: Ink, sleeve: number, mitten: number, cuff: number): GraphicsContext {
  const c = new GraphicsContext()
  c.roundRect(-2.3, -0.5, 4.6, 8.2, 2.3).fill(sleeve).stroke(lineStyle(ink))
  c.roundRect(-2.4, 5.6, 4.8, 1.6, 0.8).fill(cuff)
  c.circle(0, 8.6, 2.6).fill(mitten).stroke(lineStyle(ink))
  c.circle(-0.8, 7.8, 0.8).fill({ color: 0xffffff, alpha: 0.3 })
  return c
}

export function scarfTail(ink: Ink, color: number, stripe: number): [GraphicsContext, GraphicsContext] {
  const a = new GraphicsContext()
  a.roundRect(-2.2, -0.5, 4.4, 8, 1.6).fill(color).stroke(lineStyle(ink))
  a.rect(-2.2, 3.2, 4.4, 1.4).fill(stripe)
  const b = new GraphicsContext()
  b.roundRect(-2, -0.5, 4, 6.5, 1.5).fill(color).stroke(lineStyle(ink))
  b.rect(-2, 1.6, 4, 1.2).fill(stripe)
  for (const x of [-1.3, 0, 1.3]) b.moveTo(x, 6).lineTo(x, 8.2).stroke({ width: 0.9, color, cap: 'round' })
  return [a, b]
}

/** Scarf collar band; drawn into the torso context. */
export function scarfBand(c: GraphicsContext, ink: Ink, f: Facing, color: number, stripe: number, y = -25, half = 9): void {
  const hw = f === 'side' ? half - 2.5 : half
  c.roundRect(-hw, y, hw * 2, 5, 2.5).fill(color).stroke(lineStyle(ink))
  for (let x = -hw + 3; x < hw - 1; x += 4) c.rect(x, y, 1.5, 5).fill(stripe)
}

export const SCARF_ANCHOR: Record<Facing, Anchor> = {
  down: { x: 4.5, y: -21.5, behind: false, rot: 0.08 },
  up: { x: -3, y: -21.5, behind: false, rot: -0.08 },
  side: { x: -5, y: -22, behind: true, rot: 0.35 },
}

export interface HumanoidLook {
  coat: number
  trim: number
  skin: number
  hair: number
  hat: HatShape | 'hood'
  /** hat main colour */
  hatMain: number
  hatSecond: number
  scarf: boolean
  scarfColor: number
  scarfStripe: number
  ears: 'round' | 'pointy'
  apron: number | null
  glasses: boolean
  /** hood colour + trim when hat === 'hood' */
  hoodTrim: number
}

function torso(f: Facing, o: HumanoidLook, ink: Ink): GraphicsContext {
  const c = new GraphicsContext()
  const seam = shade(o.coat, -0.2)
  if (f === 'side') {
    c.roundRect(-7, -23, 14, 17, 6).fill(o.coat).stroke(lineStyle(ink))
    c.roundRect(-8, -10, 16, 4.5, 2.2).fill(o.trim).stroke(lineStyle(ink))
    c.circle(4.6, -17, 1.1).fill(o.trim)
    c.circle(4.6, -13.4, 1.1).fill(o.trim)
    if (o.apron !== null) {
      c.roundRect(2.5, -19.5, 5, 13, 2).fill(o.apron).stroke(lineStyle(ink))
    }
    if (o.scarf) scarfBand(c, ink, f, o.scarfColor, o.scarfStripe)
    else c.ellipse(1, -22.5, 5.5, 2.2).fill(o.trim)
    c.moveTo(6.8, -20).quadraticCurveTo(7.6, -14, 7, -8).stroke(rimStyle(ink))
    return c
  }
  c.roundRect(-9.5, -23, 19, 17, 7).fill(o.coat).stroke(lineStyle(ink))
  c.roundRect(-10.5, -10, 21, 4.5, 2.2).fill(o.trim).stroke(lineStyle(ink))
  if (f === 'down') {
    c.rect(-0.7, -20, 1.4, 10).fill(seam)
    c.circle(0, -17, 1.15).fill(o.trim)
    c.circle(0, -13.3, 1.15).fill(o.trim)
    if (o.apron !== null) {
      c.roundRect(-6, -19.5, 12, 13.5, 2.5).fill(o.apron).stroke(lineStyle(ink))
      c.roundRect(-3, -14, 6, 3.6, 1).stroke({ width: 0.8, color: shade(o.apron, -0.25) })
      c.moveTo(-6, -19).lineTo(-8.6, -22).stroke({ width: 1, color: shade(o.apron, -0.1) })
      c.moveTo(6, -19).lineTo(8.6, -22).stroke({ width: 1, color: shade(o.apron, -0.1) })
    }
  } else {
    c.moveTo(0, -21).lineTo(0, -10.5).stroke({ width: 1, color: seam, alpha: 0.8 })
    c.ellipse(0, -21, 6.2, 2.6).fill(shade(o.coat, -0.12))
    if (o.apron !== null) c.rect(-9.4, -13, 18.8, 1.6).fill(o.apron)
  }
  if (o.scarf) scarfBand(c, ink, f, o.scarfColor, o.scarfStripe)
  else if (f === 'down') c.ellipse(0, -22.2, 6.4, 2.4).fill(o.trim)
  c.moveTo(9.2, -20).quadraticCurveTo(10.3, -14, 9.8, -8).stroke(rimStyle(ink))
  return c
}

function pointyEar(c: GraphicsContext, ink: Ink, skin: number, s: number): void {
  c.poly([s * 9.4, -11, s * 17.5, -16, s * 9.8, -5]).fill(skin).stroke(lineStyle(ink))
  c.poly([s * 10.5, -10, s * 15, -14, s * 10.6, -7]).fill({ color: ink.cheek, alpha: ink.cheekAlpha * 0.7 })
}

function head(f: Facing, o: HumanoidLook, ink: Ink): GraphicsContext {
  const c = new GraphicsContext()
  const hood = o.hat === 'hood'
  const hairHi = shade(o.hair, 0.25)
  if (f === 'up') {
    if (o.ears === 'pointy') {
      pointyEar(c, ink, o.skin, -1)
      pointyEar(c, ink, o.skin, 1)
    }
    if (hood) {
      c.circle(0, -9, 13.2).fill(o.coat).stroke(lineStyle(ink))
      c.moveTo(0, -22).lineTo(0, 3).stroke({ width: 1, color: shade(o.coat, -0.2) })
      c.moveTo(-12, -2).quadraticCurveTo(0, 6, 12, -2).stroke({ width: 2.2, color: o.hoodTrim })
    } else {
      c.ellipse(0, 0.6, 4.6, 2.2).fill(o.skin)
      c.circle(0, -10, 11.6).fill(o.hair).stroke(lineStyle(ink))
      c.moveTo(-4, -16).quadraticCurveTo(2, -19, 5.5, -13).stroke({ width: 1.2, color: hairHi, alpha: 0.8 })
      c.moveTo(-6, -6).quadraticCurveTo(-2, -9, 1, -4).stroke({ width: 1, color: hairHi, alpha: 0.5 })
    }
    c.arc(0, -9.5, 12, -1.3, 0.3).stroke(rimStyle(ink))
    return c
  }
  if (f === 'down') {
    if (hood) c.circle(0, -9, 13.2).fill(o.coat).stroke(lineStyle(ink))
    else c.circle(0, -10, 11.6).fill(o.hair).stroke(lineStyle(ink))
    if (o.ears === 'pointy') {
      pointyEar(c, ink, o.skin, -1)
      pointyEar(c, ink, o.skin, 1)
    }
    c.ellipse(0, -7.2, 9.6, 8.2).fill(o.skin)
    c.moveTo(-9.6, -7.2).bezierCurveTo(-9.6, -1, -5.3, 1, 0, 1).bezierCurveTo(5.3, 1, 9.6, -1, 9.6, -7.2).stroke(lineStyle(ink))
    if (hood) {
      c.ellipse(0, -7.4, 10, 8.7).stroke({ width: 2.4, color: o.hoodTrim })
    } else {
      c.ellipse(0, -14, 9, 3.6).fill(o.hair)
      c.poly([-4, -12.5, -1.5, -9.6, 0.6, -12.5]).fill(o.hair)
      c.poly([2, -12.5, 4.6, -10.2, 6, -12.6]).fill(o.hair)
    }
    for (const s of [-1, 1]) {
      c.ellipse(s * 3.8, -6.6, 1.6, 2.1).fill(ink.eye)
      c.circle(s * 3.8 + 0.6, -7.5, 0.65).fill(0xffffff)
      c.ellipse(s * 6.2, -3.6, 1.9, 1.2).fill({ color: ink.cheek, alpha: ink.cheekAlpha })
    }
    c.moveTo(-1.4, -2.6).quadraticCurveTo(0, -1.3, 1.4, -2.6).stroke({ width: 1, color: ink.line, cap: 'round' })
    if (o.glasses) {
      c.circle(-3.8, -6.6, 2.9).stroke({ width: 1, color: 0x3a3340 })
      c.circle(3.8, -6.6, 2.9).stroke({ width: 1, color: 0x3a3340 })
      c.moveTo(-0.9, -7).lineTo(0.9, -7).stroke({ width: 1, color: 0x3a3340 })
      c.moveTo(-4.6, -8).lineTo(-3.4, -8.8).stroke({ width: 0.7, color: 0xffffff, alpha: 0.7 })
    }
    c.arc(0, -9.5, 12, -1.3, 0.3).stroke(rimStyle(ink))
    return c
  }
  // side, facing right
  if (hood) c.circle(-0.5, -9, 13.2).fill(o.coat).stroke(lineStyle(ink))
  else c.circle(-1, -10, 11.6).fill(o.hair).stroke(lineStyle(ink))
  c.ellipse(2.2, -7.2, 8.6, 8.2).fill(o.skin)
  c.moveTo(-5.5, -1.6).quadraticCurveTo(3, 2.6, 9.8, -4).stroke(lineStyle(ink))
  if (hood) {
    c.moveTo(-3, -17.5).quadraticCurveTo(12, -19, 9.6, 0).stroke({ width: 2.4, color: o.hoodTrim })
  } else {
    c.ellipse(1.6, -14, 8.6, 3.6).fill(o.hair)
    c.poly([5, -12.6, 8.4, -10.6, 9.2, -13.2]).fill(o.hair)
    if (o.ears === 'round') c.circle(-1.6, -7, 2.3).fill(o.skin).stroke(lineStyle(ink, 0.9))
  }
  if (o.ears === 'pointy') {
    c.poly([-1, -10.5, -11, -16.5, -2, -5]).fill(o.skin).stroke(lineStyle(ink))
    c.poly([-2, -9.5, -8, -14, -2.6, -7]).fill({ color: ink.cheek, alpha: ink.cheekAlpha * 0.7 })
  }
  c.circle(10.3, -6.2, 1.4).fill(o.skin).stroke(lineStyle(ink, 0.8))
  c.ellipse(6, -6.8, 1.5, 2.1).fill(ink.eye)
  c.circle(6.6, -7.6, 0.6).fill(0xffffff)
  c.ellipse(5.2, -3.5, 1.9, 1.2).fill({ color: ink.cheek, alpha: ink.cheekAlpha })
  c.moveTo(7.2, -2.9).quadraticCurveTo(8.3, -2, 9.2, -3).stroke({ width: 1, color: ink.line, cap: 'round' })
  if (o.glasses) {
    c.circle(6.2, -6.8, 2.9).stroke({ width: 1, color: 0x3a3340 })
    c.moveTo(3.3, -7.2).lineTo(-1.2, -8.4).stroke({ width: 1, color: 0x3a3340 })
  }
  c.arc(-1, -9.5, 12, -1.3, 0.3).stroke(rimStyle(ink))
  return c
}

function blink(f: Facing, o: HumanoidLook, ink: Ink): GraphicsContext | null {
  if (f === 'up') return null
  const c = new GraphicsContext()
  const ls = { width: 1, color: ink.line, cap: 'round' as const }
  if (f === 'down') {
    for (const s of [-1, 1]) {
      c.ellipse(s * 3.8, -6.6, 2.1, 2.6).fill(o.skin)
      c.moveTo(s * 3.8 - 1.5, -6.4).quadraticCurveTo(s * 3.8, -5.2, s * 3.8 + 1.5, -6.4).stroke(ls)
    }
  } else {
    c.ellipse(6, -6.8, 2, 2.6).fill(o.skin)
    c.moveTo(4.6, -6.5).quadraticCurveTo(6, -5.3, 7.4, -6.5).stroke(ls)
  }
  return c
}

export function buildHumanoidSpec(o: HumanoidLook, ink: Ink, theme: Theme, pointyShoes: boolean): RigSpec {
  const leg = legCtx(ink, ink.trousers, pointyShoes ? shade(o.trim, -0.15) : ink.boot, pointyShoes)
  const sleeve = shade(o.coat, -0.08)
  const arm = armCtx(ink, sleeve, o.trim, shade(o.trim, 0.15))
  const tail = o.scarf ? scarfTail(ink, o.scarfColor, o.scarfStripe) : null
  const facings: Facing[] = ['down', 'up', 'side']
  const parts = {} as Record<Facing, FacingParts>
  for (const f of facings) {
    parts[f] = {
      torso: torso(f, o, ink),
      head: head(f, o, ink),
      blink: blink(f, o, ink),
      hat: o.hat === 'hood' ? null : buildHat(o.hat, f, { main: o.hatMain, second: o.hatSecond, hair: o.hair }, ink, theme),
      legL: leg,
      legR: leg,
      armL: arm,
      armR: arm,
      tail1: tail ? tail[0] : null,
      tail2: tail ? tail[1] : null,
      extra: null,
    }
  }
  return {
    parts,
    gait: 'biped',
    neckY: NECK_Y,
    hipY: HIP_Y,
    shoulderY: SHOULDER_Y,
    legSpread: 4,
    armSpread: 9.6,
    armBase: 0.18,
    tail: o.scarf ? SCARF_ANCHOR : null,
    tailLen: 7.5,
    tailStyle: 'scarf',
    extra: null,
    glow: null,
    glowAdd: false,
    shadowScale: 1,
    hover: 0,
    puff: 'breath',
    puffTint: themed(0xffffff, theme),
    mouth: { down: { x: 0, y: NECK_Y - 3 }, up: { x: 0, y: NECK_Y - 2 }, side: { x: 11, y: NECK_Y - 4 } },
    alpha: 1,
    topY: NECK_Y + HAT_TOP[o.hat],
    theme,
  }
}
