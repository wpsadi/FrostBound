/**
 * Companion pets — chibi quadrupeds drawn in the village's character style (same ink, outline weight,
 * cheeks and rim light as ../characters). Claude plays as an orange dog in a green knit scarf, ChatGPT as a
 * white cat with a red ribbon and a tiny brass bell.
 *
 * Every part is a GraphicsContext cached per (animal, theme), so a pet instance is just a handful of light
 * Graphics views and there is no per-frame drawing: animation is transforms only.
 * Root origin = feet. Head-local origin = neck.
 */
import { GraphicsContext } from 'pixi.js'
import { lineStyle, rimStyle } from '../characters/humanoid'
import { inkFor, shade, themed, type Ink, type Theme } from '../characters/palette'

export type PetAnimal = 'dog' | 'cat'
export type PetFacing = 'down' | 'up' | 'side'

export interface PetParts {
  body: GraphicsContext
  bodySit: GraphicsContext
  head: GraphicsContext
  blink: GraphicsContext | null
  happy: GraphicsContext | null
  sad: GraphicsContext | null
  /** screen-left / far ear, screen-right / near ear (pivot at the ear base) */
  earA: GraphicsContext
  earB: GraphicsContext
  leg: GraphicsContext
  tail: GraphicsContext
}

export interface PetLayout {
  head: [number, number]
  headSit: [number, number]
  earA: [number, number, number]
  earB: [number, number, number]
  /** front legs (near, far) and back legs (near, far): x, y of the hip pivot */
  legs: [number, number][]
  tail: [number, number, number]
  tailSit: [number, number, number]
  /** ears drawn over the head graphic (floppy dog ears from the front / back) */
  earsOver: boolean
}

export interface PetSpec {
  animal: PetAnimal
  theme: Theme
  parts: Record<PetFacing, PetParts>
  layout: Record<PetFacing, PetLayout>
  /** top of the ears (root space) */
  topY: number
  fur: number
  accent: number
}

const CACHE = new Map<string, PetSpec>()

export function petSpec(animal: PetAnimal, theme: Theme): PetSpec {
  const key = `${animal}|${theme}`
  let s = CACHE.get(key)
  if (!s) {
    s = animal === 'dog' ? buildDog(inkFor(theme), theme) : buildCat(inkFor(theme), theme)
    CACHE.set(key, s)
  }
  return s
}

/** Frees the cached contexts. Only when no pet views are alive. */
export function clearPetCache() {
  const seen = new Set<GraphicsContext>()
  for (const s of CACHE.values()) for (const f of Object.values(s.parts)) for (const c of Object.values(f)) if (c) seen.add(c as GraphicsContext)
  for (const c of seen) c.destroy()
  CACHE.clear()
}

/* ------------------------------------------------------------------ shared bits */

function legCtx(ink: Ink, fur: number, paw: number): GraphicsContext {
  const c = new GraphicsContext()
  c.roundRect(-2, 0, 4, 5.4, 1.8).fill(fur).stroke(lineStyle(ink))
  c.ellipse(0, 5.5, 2.5, 1.55).fill(paw).stroke(lineStyle(ink, 0.9))
  c.moveTo(-0.7, 5).lineTo(-0.7, 6.2).moveTo(0.7, 5).lineTo(0.7, 6.2).stroke({ width: 0.5, color: ink.line, alpha: 0.35 })
  return c
}

function eyesFront(c: GraphicsContext, ink: Ink, iris: number | null, dx = 3.8, y = -6.8) {
  for (const s of [-1, 1]) {
    if (iris !== null) {
      c.ellipse(s * dx, y, 2, 2.5).fill(iris)
      c.ellipse(s * dx, y + 0.2, 1.1, 1.9).fill(ink.eye)
    } else c.ellipse(s * dx, y, 1.8, 2.3).fill(ink.eye)
    c.circle(s * dx + 0.7, y - 1, 0.75).fill(0xffffff)
    c.circle(s * dx - 0.6, y + 0.9, 0.35).fill({ color: 0xffffff, alpha: 0.8 })
  }
}

function blinkFront(c: GraphicsContext, ink: Ink, lid: number, dx = 3.8, y = -6.8) {
  for (const s of [-1, 1]) {
    c.ellipse(s * dx, y, 2.4, 2.9).fill(lid)
    c.moveTo(s * dx - 1.7, y + 0.2).quadraticCurveTo(s * dx, y + 1.5, s * dx + 1.7, y + 0.2).stroke({ width: 1, color: ink.line, cap: 'round' })
  }
}

/** ^ ^ eyes + open smile */
function happyFront(c: GraphicsContext, ink: Ink, lid: number, mouthY: number, dx = 3.8, y = -6.8) {
  for (const s of [-1, 1]) {
    c.ellipse(s * dx, y, 2.4, 2.9).fill(lid)
    c.moveTo(s * dx - 1.8, y + 0.8).quadraticCurveTo(s * dx, y - 1.6, s * dx + 1.8, y + 0.8).stroke({ width: 1.2, color: ink.line, cap: 'round' })
  }
  c.moveTo(-2, mouthY).quadraticCurveTo(0, mouthY + 3.6, 2, mouthY).closePath().fill(0x8a2f3c).stroke(lineStyle(ink, 0.8))
  c.ellipse(0, mouthY + 1.9, 1.1, 0.8).fill(0xf27a8c)
}

/** worried brows, a wobbly mouth and one tiny tear */
function sadFront(c: GraphicsContext, ink: Ink, mouthY: number, dx = 3.8, y = -6.8) {
  for (const s of [-1, 1]) c.moveTo(s * (dx - 2), y - 3.6).lineTo(s * (dx + 1.6), y - 2.6).stroke({ width: 1, color: ink.line, cap: 'round' })
  c.moveTo(-1.6, mouthY + 1).quadraticCurveTo(0, mouthY - 0.4, 1.6, mouthY + 1).stroke({ width: 0.9, color: ink.line, cap: 'round' })
  c.moveTo(dx + 1.4, y + 2).quadraticCurveTo(dx + 2.6, y + 3.8, dx + 1.4, y + 4.4).quadraticCurveTo(dx + 0.2, y + 3.8, dx + 1.4, y + 2).fill({ color: 0x9fdcff, alpha: 0.95 })
}

function eyeSide(c: GraphicsContext, ink: Ink, iris: number | null, x: number, y: number) {
  if (iris !== null) {
    c.ellipse(x, y, 1.8, 2.4).fill(iris)
    c.ellipse(x + 0.3, y + 0.2, 1, 1.8).fill(ink.eye)
  } else c.ellipse(x, y, 1.6, 2.2).fill(ink.eye)
  c.circle(x + 0.7, y - 0.9, 0.7).fill(0xffffff)
}

/* ------------------------------------------------------------------ dog */

function buildDog(ink: Ink, theme: Theme): PetSpec {
  const fur = themed(0xe8893a, theme)
  const furD = shade(fur, -0.22)
  const ear = themed(0xb85f22, theme)
  const cream = themed(0xfff1de, theme)
  const scarf = themed(0x3f9b5a, theme)
  const stripe = themed(0xfff3d6, theme)
  const pink = themed(0xff8fa0, theme)
  const ln = lineStyle(ink)
  const rim = rimStyle(ink)
  const leg = legCtx(ink, fur, cream)

  const scarfFront = (c: GraphicsContext, y: number, back: boolean) => {
    c.roundRect(-6.8, y, 13.6, 3.8, 1.9).fill(scarf).stroke(lineStyle(ink, 0.9))
    for (let i = -5; i <= 5; i += 2.5) c.moveTo(i, y + 0.6).lineTo(i + 0.8, y + 3.2).stroke({ width: 0.9, color: stripe, alpha: 0.85 })
    if (!back) {
      c.roundRect(2.2, y + 2.6, 3.4, 6, 1.4).fill(scarf).stroke(lineStyle(ink, 0.9))
      c.moveTo(2.7, y + 8.4).lineTo(2.7, y + 9.6).moveTo(3.9, y + 8.6).lineTo(3.9, y + 9.8).moveTo(5.1, y + 8.4).lineTo(5.1, y + 9.6).stroke({ width: 0.8, color: stripe })
    }
  }

  // ---- down
  const dBody = new GraphicsContext()
  dBody.ellipse(0, -8, 8, 6.4).fill(fur).stroke(ln)
  dBody.ellipse(0, -6.6, 4.6, 4.2).fill(cream)
  dBody.arc(0, -8, 8.4, -1.1, 0.2).stroke(rim)
  scarfFront(dBody, -14.6, false)
  const dSit = new GraphicsContext()
  for (const s of [-1, 1]) dSit.ellipse(s * 6.4, -1.4, 3.4, 2).fill(cream).stroke(ln)
  dSit.ellipse(0, -8.4, 7.6, 7.6).fill(fur).stroke(ln)
  dSit.ellipse(0, -7, 4.4, 5).fill(cream)
  scarfFront(dSit, -15.4, false)
  const dHead = new GraphicsContext()
  dHead.circle(0, -6, 9).fill(fur).stroke(ln)
  dHead.ellipse(0, -11.6, 2, 3).fill({ color: cream, alpha: 0.75 })
  dHead.ellipse(0, -2.2, 5, 3.5).fill(cream).stroke(lineStyle(ink, 0.8))
  dHead.ellipse(0, -3.5, 2, 1.35).fill(ink.eye)
  dHead.ellipse(-0.5, -3.9, 0.7, 0.35).fill({ color: 0xffffff, alpha: 0.7 })
  dHead.moveTo(0, -2.2).lineTo(0, -1.2).stroke({ width: 0.8, color: ink.line })
  dHead.moveTo(-2, -0.8).quadraticCurveTo(-1, 0.2, 0, -1.2).quadraticCurveTo(1, 0.2, 2, -0.8).stroke({ width: 0.9, color: ink.line, cap: 'round' })
  dHead.ellipse(0.9, 0.2, 1, 1.2).fill(pink)
  eyesFront(dHead, ink, null)
  for (const s of [-1, 1]) dHead.ellipse(s * 6.3, -3.2, 1.8, 1.1).fill({ color: ink.cheek, alpha: ink.cheekAlpha })
  dHead.arc(0, -6, 9.5, -1.2, 0.3).stroke(rim)
  const dBlink = new GraphicsContext()
  blinkFront(dBlink, ink, fur)
  const dHappy = new GraphicsContext()
  happyFront(dHappy, ink, fur, -1.3)
  const dSad = new GraphicsContext()
  sadFront(dSad, ink, -0.6)
  const earL = new GraphicsContext()
  earL.ellipse(-0.6, 4.4, 3.2, 5.8).fill(ear).stroke(ln)
  earL.ellipse(-0.2, 3.6, 1.5, 3.4).fill({ color: shade(ear, -0.15), alpha: 0.6 })
  const earR = new GraphicsContext()
  earR.ellipse(0.6, 4.4, 3.2, 5.8).fill(ear).stroke(ln)
  earR.ellipse(0.2, 3.6, 1.5, 3.4).fill({ color: shade(ear, -0.15), alpha: 0.6 })
  const tail = new GraphicsContext()
  tail.ellipse(0, -4.6, 2.4, 5.2).fill(fur).stroke(ln)
  tail.ellipse(0, -8.4, 1.6, 1.9).fill(cream)

  // ---- up (back view)
  const uBody = new GraphicsContext()
  uBody.ellipse(0, -8, 8, 6.4).fill(fur).stroke(ln)
  uBody.moveTo(0, -13).quadraticCurveTo(0.6, -8, 0, -3).stroke({ width: 0.9, color: furD, alpha: 0.7 })
  scarfFront(uBody, -14.6, true)
  uBody.poly([-1.5, -12, 1.5, -12, 3, -6, -2.6, -6.6]).fill(scarf).stroke(lineStyle(ink, 0.9))
  const uSit = new GraphicsContext()
  for (const s of [-1, 1]) uSit.ellipse(s * 5.6, -3.6, 3.6, 4).fill(furD).stroke(ln)
  uSit.ellipse(0, -8.4, 7.6, 7.6).fill(fur).stroke(ln)
  scarfFront(uSit, -15.4, true)
  uSit.poly([-1.5, -12.8, 1.5, -12.8, 3, -6.8, -2.6, -7.4]).fill(scarf).stroke(lineStyle(ink, 0.9))
  const uHead = new GraphicsContext()
  uHead.circle(0, -6, 9).fill(fur).stroke(ln)
  uHead.ellipse(0, -9, 5, 4).fill({ color: shade(fur, 0.1), alpha: 0.6 })
  uHead.arc(0, -6, 9.5, -1.2, 0.3).stroke(rim)

  // ---- side (facing +x)
  const sBody = new GraphicsContext()
  sBody.ellipse(-1.5, -9, 9.6, 6).fill(fur).stroke(ln)
  sBody.ellipse(1.5, -6.4, 6, 2.8).fill(cream)
  sBody.arc(-1.5, -9, 10, -2.2, -0.6).stroke(rim)
  sBody.roundRect(1.6, -16.2, 4.4, 9, 2).fill(scarf).stroke(lineStyle(ink, 0.9))
  sBody.moveTo(2.4, -14.6).lineTo(5.2, -13.6).moveTo(2.4, -11.8).lineTo(5.2, -10.8).stroke({ width: 0.9, color: stripe })
  sBody.poly([1.8, -10, -1.8, -6.4, 0.4, -5.8, 2.8, -9]).fill(scarf).stroke(lineStyle(ink, 0.8))
  const sSit = new GraphicsContext()
  sSit.ellipse(-4.4, -4.4, 5.4, 4.6).fill(fur).stroke(ln)
  sSit.ellipse(-1.2, -1, 3.6, 1.6).fill(cream).stroke(lineStyle(ink, 0.9))
  sSit.ellipse(-1.4, -9, 6.4, 7.8).fill(fur).stroke(ln)
  sSit.ellipse(1.8, -8, 3, 5.2).fill(cream)
  sSit.roundRect(0.4, -17.4, 4.4, 8.4, 2).fill(scarf).stroke(lineStyle(ink, 0.9))
  sSit.moveTo(1.2, -15.8).lineTo(4, -14.8).moveTo(1.2, -13).lineTo(4, -12).stroke({ width: 0.9, color: stripe })
  const sHead = new GraphicsContext()
  sHead.circle(0, -6, 8.6).fill(fur).stroke(ln)
  sHead.ellipse(6.6, -2.8, 4.8, 3.3).fill(cream).stroke(lineStyle(ink, 0.8))
  sHead.ellipse(10.8, -4, 1.7, 1.4).fill(ink.eye)
  sHead.moveTo(7.4, -1.2).quadraticCurveTo(8.8, -0.2, 10.2, -1.6).stroke({ width: 0.9, color: ink.line, cap: 'round' })
  sHead.ellipse(8.4, 0, 0.9, 1.1).fill(pink)
  eyeSide(sHead, ink, null, 3.6, -7.2)
  sHead.ellipse(2.4, -3, 1.8, 1.1).fill({ color: ink.cheek, alpha: ink.cheekAlpha })
  sHead.arc(0, -6, 9, -1.3, 0.3).stroke(rim)
  const sBlink = new GraphicsContext()
  sBlink.ellipse(3.6, -7.2, 2.2, 2.8).fill(fur)
  sBlink.moveTo(2.2, -7).quadraticCurveTo(3.6, -5.8, 5, -7).stroke({ width: 1, color: ink.line, cap: 'round' })
  const sHappy = new GraphicsContext()
  sHappy.ellipse(3.6, -7.2, 2.2, 2.8).fill(fur)
  sHappy.moveTo(2, -6.4).quadraticCurveTo(3.6, -8.8, 5.2, -6.4).stroke({ width: 1.2, color: ink.line, cap: 'round' })
  sHappy.moveTo(7.2, -1.4).quadraticCurveTo(9, 2.2, 10.6, -1.8).closePath().fill(0x8a2f3c).stroke(lineStyle(ink, 0.8))
  sHappy.ellipse(8.8, 0.8, 1.1, 1.3).fill(0xf27a8c)
  const sSad = new GraphicsContext()
  sSad.moveTo(1.8, -10.6).lineTo(5, -11.2).stroke({ width: 1, color: ink.line, cap: 'round' })
  sSad.moveTo(5.2, -4.6).quadraticCurveTo(6.2, -2.8, 5.2, -2.4).quadraticCurveTo(4.2, -2.8, 5.2, -4.6).fill({ color: 0x9fdcff, alpha: 0.95 })
  const sEarFar = new GraphicsContext()
  sEarFar.ellipse(0, 4.2, 3, 5.4).fill(shade(ear, -0.2)).stroke(ln)
  const sEarNear = new GraphicsContext()
  sEarNear.ellipse(0, 4.4, 3.2, 5.8).fill(ear).stroke(ln)
  sEarNear.ellipse(0.3, 3.6, 1.5, 3.4).fill({ color: shade(ear, -0.15), alpha: 0.6 })

  const frontLegs: [number, number][] = [[3.3, -5], [-3.3, -5], [5.6, -6.5], [-5.6, -6.5]]
  return {
    animal: 'dog',
    theme,
    fur,
    accent: scarf,
    topY: -30,
    parts: {
      down: { body: dBody, bodySit: dSit, head: dHead, blink: dBlink, happy: dHappy, sad: dSad, earA: earL, earB: earR, leg, tail },
      up: { body: uBody, bodySit: uSit, head: uHead, blink: null, happy: null, sad: null, earA: earL, earB: earR, leg, tail },
      side: { body: sBody, bodySit: sSit, head: sHead, blink: sBlink, happy: sHappy, sad: sSad, earA: sEarFar, earB: sEarNear, leg, tail },
    },
    layout: {
      down: { head: [0, -13], headSit: [0, -15], earA: [-7, -11.5, 0.25], earB: [7, -11.5, -0.25], legs: frontLegs, tail: [4.6, -11, 0.45], tailSit: [5.6, -6, 1.1], earsOver: true },
      up: { head: [0, -13], headSit: [0, -15], earA: [-7, -11.5, 0.25], earB: [7, -11.5, -0.25], legs: [[5.6, -6.5], [-5.6, -6.5], [3.3, -5], [-3.3, -5]], tail: [0, -9.5, 0], tailSit: [0, -4, 0.2], earsOver: true },
      side: { head: [5, -12], headSit: [3, -15], earA: [1.6, -12.6, 0.15], earB: [-1.4, -12.6, 0.3], legs: [[5.2, -6], [3.6, -6.4], [-7, -6], [-8.6, -6.4]], tail: [-10, -11, -0.9], tailSit: [-8, -4, -1.7], earsOver: true },
    },
  }
}

/* ------------------------------------------------------------------ cat */

function buildCat(ink: Ink, theme: Theme): PetSpec {
  const fur = themed(0xfbf8f3, theme)
  const shadeC = themed(0xe4dccf, theme)
  const stripes = themed(0xc9bfb2, theme)
  const pink = themed(0xf4a3b4, theme)
  const iris = themed(0x5fb6cf, theme)
  const ribbon = themed(0xd8323c, theme)
  const bell = themed(0xf2c14e, theme)
  const ln = lineStyle(ink)
  const rim = rimStyle(ink)
  const thin = { width: 0.6, color: ink.line, alpha: 0.45 }
  const leg = legCtx(ink, fur, shadeC)

  const collar = (c: GraphicsContext, y: number, back: boolean) => {
    c.roundRect(-6, y, 12, 2.6, 1.3).fill(ribbon).stroke(lineStyle(ink, 0.8))
    if (back) {
      c.poly([0, y + 1.3, -4, y - 1.4, -4, y + 4, 0, y + 1.3, 4, y - 1.4, 4, y + 4]).fill(ribbon).stroke(lineStyle(ink, 0.8))
      c.circle(0, y + 1.3, 1.3).fill(shade(ribbon, -0.15))
    } else {
      c.circle(0, y + 4, 1.9).fill(bell).stroke(lineStyle(ink, 0.8))
      c.moveTo(-1.2, y + 4.4).lineTo(1.2, y + 4.4).stroke({ width: 0.5, color: ink.line, alpha: 0.6 })
      c.circle(-0.6, y + 3.4, 0.5).fill({ color: 0xffffff, alpha: 0.9 })
    }
  }
  const tabby = (c: GraphicsContext) => {
    c.moveTo(-2, -14).lineTo(-1.4, -11.6).moveTo(0, -14.6).lineTo(0, -11.8).moveTo(2, -14).lineTo(1.4, -11.6).stroke({ width: 1.1, color: stripes, cap: 'round' })
  }

  // ---- down
  const dBody = new GraphicsContext()
  dBody.ellipse(0, -8, 7.6, 6.2).fill(fur).stroke(ln)
  dBody.ellipse(0, -6.2, 4.2, 3.8).fill({ color: shadeC, alpha: 0.55 })
  dBody.arc(0, -8, 8, -1.1, 0.2).stroke(rim)
  collar(dBody, -14.2, false)
  const dSit = new GraphicsContext()
  for (const s of [-1, 1]) dSit.ellipse(s * 6, -1.4, 3.2, 1.9).fill(fur).stroke(ln)
  dSit.ellipse(0, -8.4, 7.2, 7.6).fill(fur).stroke(ln)
  dSit.ellipse(0, -6.8, 4, 4.6).fill({ color: shadeC, alpha: 0.55 })
  collar(dSit, -15.2, false)
  const dHead = new GraphicsContext()
  dHead.circle(0, -6, 8.8).fill(fur).stroke(ln)
  tabby(dHead)
  dHead.ellipse(0, -2.6, 3.8, 2.6).fill({ color: shadeC, alpha: 0.5 })
  dHead.poly([-1.2, -4, 1.2, -4, 0, -2.8]).fill(pink).stroke(lineStyle(ink, 0.6))
  dHead.moveTo(-1.8, -1.6).quadraticCurveTo(-0.9, -0.6, 0, -2).quadraticCurveTo(0.9, -0.6, 1.8, -1.6).stroke({ width: 0.9, color: ink.line, cap: 'round' })
  eyesFront(dHead, ink, iris, 3.7, -6.8)
  for (const s of [-1, 1]) {
    dHead.ellipse(s * 6, -3.4, 1.7, 1.05).fill({ color: ink.cheek, alpha: ink.cheekAlpha })
    for (let i = 0; i < 3; i++) dHead.moveTo(s * 4.6, -3 + i * 1).lineTo(s * 10.8, -3.6 + i * 1.9).stroke(thin)
  }
  dHead.arc(0, -6, 9.3, -1.2, 0.3).stroke(rim)
  const dBlink = new GraphicsContext()
  blinkFront(dBlink, ink, fur, 3.7)
  const dHappy = new GraphicsContext()
  happyFront(dHappy, ink, fur, -1.6, 3.7)
  const dSad = new GraphicsContext()
  sadFront(dSad, ink, -0.8, 3.7)
  const earL = new GraphicsContext()
  earL.poly([-3.8, 0, -1, -8.6, 3.4, 0]).fill(fur).stroke(ln)
  earL.poly([-2.2, -0.6, -1, -6.2, 1.8, -0.6]).fill(pink)
  const earR = new GraphicsContext()
  earR.poly([-3.4, 0, 1, -8.6, 3.8, 0]).fill(fur).stroke(ln)
  earR.poly([-1.8, -0.6, 1, -6.2, 2.2, -0.6]).fill(pink)
  const tail = new GraphicsContext()
  tail.moveTo(0, 0).quadraticCurveTo(-1.5, -8, 3, -13).stroke({ width: 5.2, color: ink.line, alpha: ink.lineAlpha, cap: 'round' })
  tail.moveTo(0, 0).quadraticCurveTo(-1.5, -8, 3, -13).stroke({ width: 3.2, color: fur, cap: 'round' })
  tail.moveTo(1.4, -11.4).lineTo(3, -13).stroke({ width: 3.2, color: stripes, cap: 'round' })

  // ---- up
  const uBody = new GraphicsContext()
  uBody.ellipse(0, -8, 7.6, 6.2).fill(fur).stroke(ln)
  uBody.moveTo(-3, -12).quadraticCurveTo(0, -11, 3, -12).moveTo(-3.6, -9).quadraticCurveTo(0, -8, 3.6, -9).stroke({ width: 1, color: stripes, cap: 'round' })
  collar(uBody, -14.2, true)
  const uSit = new GraphicsContext()
  for (const s of [-1, 1]) uSit.ellipse(s * 5.2, -3.6, 3.4, 3.8).fill(shadeC).stroke(ln)
  uSit.ellipse(0, -8.4, 7.2, 7.6).fill(fur).stroke(ln)
  uSit.moveTo(-3, -12.5).quadraticCurveTo(0, -11.5, 3, -12.5).moveTo(-3.6, -9.5).quadraticCurveTo(0, -8.5, 3.6, -9.5).stroke({ width: 1, color: stripes, cap: 'round' })
  collar(uSit, -15.2, true)
  const uHead = new GraphicsContext()
  uHead.circle(0, -6, 8.8).fill(fur).stroke(ln)
  tabby(uHead)
  uHead.arc(0, -6, 9.3, -1.2, 0.3).stroke(rim)
  const uEarL = new GraphicsContext()
  uEarL.poly([-3.8, 0, -1, -8.6, 3.4, 0]).fill(shadeC).stroke(ln)
  const uEarR = new GraphicsContext()
  uEarR.poly([-3.4, 0, 1, -8.6, 3.8, 0]).fill(shadeC).stroke(ln)

  // ---- side
  const sBody = new GraphicsContext()
  sBody.ellipse(-1.5, -9, 9.2, 5.8).fill(fur).stroke(ln)
  sBody.ellipse(1.2, -6.4, 5.6, 2.6).fill({ color: shadeC, alpha: 0.55 })
  sBody.moveTo(-5, -14).quadraticCurveTo(-4.4, -11.5, -5.4, -9.5).moveTo(-8, -13.2).quadraticCurveTo(-7.4, -11, -8.2, -9.4).stroke({ width: 1, color: stripes, cap: 'round' })
  sBody.arc(-1.5, -9, 9.6, -2.2, -0.6).stroke(rim)
  sBody.roundRect(2.2, -15.6, 2.8, 7.8, 1.4).fill(ribbon).stroke(lineStyle(ink, 0.8))
  sBody.circle(5.4, -9, 1.8).fill(bell).stroke(lineStyle(ink, 0.8))
  const sSit = new GraphicsContext()
  sSit.ellipse(-4.2, -4.4, 5.2, 4.5).fill(fur).stroke(ln)
  sSit.ellipse(-1.2, -1, 3.4, 1.5).fill(shadeC).stroke(lineStyle(ink, 0.9))
  sSit.ellipse(-1.2, -9, 6, 7.8).fill(fur).stroke(ln)
  sSit.ellipse(1.6, -8, 2.8, 5).fill({ color: shadeC, alpha: 0.55 })
  sSit.roundRect(1, -17, 2.8, 7.4, 1.4).fill(ribbon).stroke(lineStyle(ink, 0.8))
  sSit.circle(4.2, -10.6, 1.8).fill(bell).stroke(lineStyle(ink, 0.8))
  const sHead = new GraphicsContext()
  sHead.circle(0, -6, 8.4).fill(fur).stroke(ln)
  sHead.moveTo(-1.5, -14).lineTo(-1, -11.4).moveTo(-4, -13).lineTo(-3, -10.8).stroke({ width: 1.1, color: stripes, cap: 'round' })
  sHead.ellipse(6, -3, 3.4, 2.5).fill({ color: shadeC, alpha: 0.6 })
  sHead.poly([8.4, -5, 9.4, -4.2, 8.4, -3.4]).fill(pink)
  sHead.moveTo(6.6, -1.8).quadraticCurveTo(7.6, -1, 8.6, -2).stroke({ width: 0.9, color: ink.line, cap: 'round' })
  for (let i = 0; i < 3; i++) sHead.moveTo(6.8, -3 + i).lineTo(12.6, -3.8 + i * 1.8).stroke(thin)
  eyeSide(sHead, ink, iris, 3.6, -7)
  sHead.ellipse(2.4, -3, 1.7, 1.05).fill({ color: ink.cheek, alpha: ink.cheekAlpha })
  sHead.arc(0, -6, 8.9, -1.3, 0.3).stroke(rim)
  const sBlink = new GraphicsContext()
  sBlink.ellipse(3.6, -7, 2.4, 2.9).fill(fur)
  sBlink.moveTo(2.2, -6.8).quadraticCurveTo(3.6, -5.6, 5, -6.8).stroke({ width: 1, color: ink.line, cap: 'round' })
  const sHappy = new GraphicsContext()
  sHappy.ellipse(3.6, -7, 2.4, 2.9).fill(fur)
  sHappy.moveTo(2, -6.2).quadraticCurveTo(3.6, -8.6, 5.2, -6.2).stroke({ width: 1.2, color: ink.line, cap: 'round' })
  sHappy.moveTo(6.4, -2).quadraticCurveTo(7.8, 1, 9, -2.2).closePath().fill(0x8a2f3c).stroke(lineStyle(ink, 0.8))
  const sSad = new GraphicsContext()
  sSad.moveTo(1.8, -10.6).lineTo(5, -11.2).stroke({ width: 1, color: ink.line, cap: 'round' })
  sSad.moveTo(5.2, -4.4).quadraticCurveTo(6.2, -2.6, 5.2, -2.2).quadraticCurveTo(4.2, -2.6, 5.2, -4.4).fill({ color: 0x9fdcff, alpha: 0.95 })
  const sEarFar = new GraphicsContext()
  sEarFar.poly([-3.4, 0, 0.4, -8.4, 3.4, 0]).fill(shadeC).stroke(ln)
  const sEarNear = new GraphicsContext()
  sEarNear.poly([-3.6, 0, -0.2, -8.8, 3.4, 0]).fill(fur).stroke(ln)
  sEarNear.poly([-2, -0.6, -0.3, -6.4, 1.8, -0.6]).fill(pink)

  return {
    animal: 'cat',
    theme,
    fur,
    accent: ribbon,
    topY: -33,
    parts: {
      down: { body: dBody, bodySit: dSit, head: dHead, blink: dBlink, happy: dHappy, sad: dSad, earA: earL, earB: earR, leg, tail },
      up: { body: uBody, bodySit: uSit, head: uHead, blink: null, happy: null, sad: null, earA: uEarL, earB: uEarR, leg, tail },
      side: { body: sBody, bodySit: sSit, head: sHead, blink: sBlink, happy: sHappy, sad: sSad, earA: sEarFar, earB: sEarNear, leg, tail },
    },
    layout: {
      down: { head: [0, -12.6], headSit: [0, -14.8], earA: [-5, -12.2, -0.3], earB: [5, -12.2, 0.3], legs: [[3.1, -5], [-3.1, -5], [5.3, -6.4], [-5.3, -6.4]], tail: [4.6, -9, 0.2], tailSit: [6.2, -2.4, 1.3], earsOver: false },
      up: { head: [0, -12.6], headSit: [0, -14.8], earA: [-5, -12.2, -0.3], earB: [5, -12.2, 0.3], legs: [[5.3, -6.4], [-5.3, -6.4], [3.1, -5], [-3.1, -5]], tail: [0, -7, 0], tailSit: [0, -2.6, 0.3], earsOver: true },
      side: { head: [5, -12], headSit: [3, -15], earA: [2.6, -12.4, 0.35], earB: [-1.6, -12.6, -0.05], legs: [[5, -6], [3.4, -6.4], [-6.8, -6], [-8.4, -6.4]], tail: [-10, -10, -0.5], tailSit: [-7.6, -2.6, -1.9], earsOver: true },
    },
  }
}
