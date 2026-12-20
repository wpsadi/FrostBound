/**
 * Frostbound 2D — screen-space colour grade + low light. A handful of quads, zero filters:
 *
 *   lift    one full-screen 'screen'-blend quad with a baked two-colour gradient: it lifts the
 *           shadows toward a cool blue (cosy) or violet→teal (spooky) while the bright snow
 *           barely moves, i.e. a cheap split-tone (the warm highlights come from the mood tint).
 *   sun     a huge soft additive wash from a screen corner: low amber winter sun in the morning,
 *           pale gold in the afternoon, rose at dusk, a cold moon at night / in spooky tales.
 *   shafts  three long soft god-rays fanning from the sun / moon, breathing very slowly.
 *
 * Every weight eases toward its target, so a new day / the vote cross-fades instead of popping.
 * `quality(level)`: ≥1 drops sun wash + shafts (big additive overdraw), ≥2 drops the lift too.
 * `calm` (reduced motion): the shafts hold still.
 * No allocations per frame: positions / alphas are written into existing sprites.
 */
import { Container, Sprite, type Texture } from 'pixi.js'
import type { Baker, SoftTex } from './art'
import { mix, type Ambience, type Pal } from './palette'

const damp = (a: number, b: number, lambda: number, dt: number) => a + (b - a) * (1 - Math.exp(-lambda * dt))
/** step a colour toward another; snaps once 8-bit rounding would stall it */
const easeCol = (a: number, b: number, k: number) => { const m = mix(a, b, Math.min(1, k)); return m === a ? b : m }

type Look = {
  /** lift strength (sprite alpha) and multiplier on the gradient colours */
  lift: number; liftTint: number
  /** sun / moon wash: alpha, colour, where it sits (0..1 screen fractions, may be off-screen) */
  sun: number; sunTint: number; sx: number; sy: number
  /** god-ray strength */
  rays: number
}

function lookOf(theme: Pal['theme'], amb: Ambience, dark: number, glow: number): Look {
  if (theme === 'dark') {
    // moonlit teal + violet: the moon always hangs top-right, beams cut through the fog
    const moon = mix(mix(glow, 0xa99bff, 0.5), 0xffffff, 0.25)
    const l: Look = { lift: 0.62, liftTint: 0xffffff, sun: 0.2, sunTint: moon, sx: 0.92, sy: -0.12, rays: 0.55 }
    if (amb === 'blizzard') { l.sun = 0.1; l.rays = 0.15 }
    if (amb === 'fog') { l.sun = 0.14; l.rays = 0.8 }
    if (amb === 'night' || amb === 'aurora') { l.lift = 0.72; l.sun = 0.24 }
    l.lift = Math.min(0.85, l.lift + Math.max(0, dark - 0.75) * 0.4)
    return l
  }
  const l: Look = { lift: 0.38, liftTint: 0xffffff, sun: 0, sunTint: 0xffd9a0, sx: 0.05, sy: -0.1, rays: 0 }
  switch (amb) {
    case 'morning': Object.assign(l, { lift: 0.36, sun: 0.26, sunTint: 0xffc98a, sx: 0.02, sy: -0.08, rays: 0.9 }); break
    case 'afternoon': Object.assign(l, { lift: 0.3, sun: 0.18, sunTint: 0xfff0c4, sx: 0.88, sy: -0.16, rays: 0.6 }); break
    case 'dusk': Object.assign(l, { lift: 0.48, liftTint: 0xffd6ea, sun: 0.3, sunTint: 0xff9a72, sx: -0.04, sy: 0.08, rays: 0.75 }); break
    case 'night': Object.assign(l, { lift: 0.62, sun: 0.12, sunTint: 0x9db8ff, sx: 0.9, sy: -0.12, rays: 0.25 }); break
    case 'aurora': Object.assign(l, { lift: 0.58, liftTint: 0xd8fff0, sun: 0.1, sunTint: 0x9dffd8, sx: 0.5, sy: -0.25, rays: 0 }); break
    case 'blizzard': Object.assign(l, { lift: 0.42, sun: 0.05, sunTint: 0xe8f0ff, sx: 0.5, sy: -0.2, rays: 0 }); break
    case 'fog': Object.assign(l, { lift: 0.4, sun: 0.1, sunTint: 0xfff3e0, sx: 0.1, sy: -0.1, rays: 0.45 }); break
  }
  // the vote / finale deepen the evening
  l.lift = Math.min(0.8, l.lift + Math.max(0, dark - 0.4) * 0.3)
  return l
}

/** Two-colour vertical gradient (premultiplied by the canvas). */
function liftTexture(bk: Baker, theme: Pal['theme']): Texture {
  return bk.canvas(4, 128, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 128)
    if (theme === 'dark') {
      g.addColorStop(0, 'rgb(62,30,104)') // violet sky-side
      g.addColorStop(0.55, 'rgb(34,34,86)')
      g.addColorStop(1, 'rgb(12,60,66)') // teal at your feet
    } else {
      g.addColorStop(0, 'rgb(44,60,112)')
      g.addColorStop(1, 'rgb(28,42,74)')
    }
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 4, 128)
  })
}

/** A long soft beam: gaussian across, fading out along its length. */
function rayTexture(bk: Baker): Texture {
  return bk.canvas(64, 512, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 64, 0)
    g.addColorStop(0, 'rgba(255,255,255,0)')
    g.addColorStop(0.3, 'rgba(255,255,255,0.35)')
    g.addColorStop(0.5, 'rgba(255,255,255,1)')
    g.addColorStop(0.7, 'rgba(255,255,255,0.35)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 64, 512)
    ctx.globalCompositeOperation = 'destination-in'
    const v = ctx.createLinearGradient(0, 0, 0, 512)
    v.addColorStop(0, 'rgba(0,0,0,0.2)')
    v.addColorStop(0.12, 'rgba(0,0,0,1)')
    v.addColorStop(0.55, 'rgba(0,0,0,0.5)')
    v.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = v
    ctx.fillRect(0, 0, 64, 512)
  })
}

const RAYS = [
  { spread: -0.22, width: 1.9, len: 1.35, ph: 0.0, sp: 0.21 },
  { spread: 0.04, width: 1.1, len: 1.6, ph: 2.1, sp: 0.17 },
  { spread: 0.27, width: 2.6, len: 1.2, ph: 4.0, sp: 0.13 },
] as const

const GRADE_ON = (() => { try { return new URLSearchParams(window.location.search).has('w2dGrade') } catch { return false } })()

export class Grade {
  private lift: Sprite
  private sun: Sprite
  private rays: Sprite[] = []
  private cur: Look
  private tgt: Look
  private level = 0
  calm = false

  constructor(screen: Container, bk: Baker, soft: SoftTex, private p: Pal) {
    this.lift = new Sprite(liftTexture(bk, p.theme))
    this.lift.blendMode = 'screen'
    this.sun = new Sprite(soft.glow)
    this.sun.anchor.set(0.5)
    this.sun.blendMode = 'add'
    const rt = rayTexture(bk)
    for (let i = 0; i < RAYS.length; i++) {
      const s = new Sprite(rt)
      s.anchor.set(0.5, 0)
      s.blendMode = 'add'
      this.rays.push(s)
    }
    // lift sits over the world (and the fog), light on top of it, all under the vignette
    screen.addChild(this.lift, this.sun, ...this.rays)
    this.quality(0)
    this.cur = lookOf(p.theme, 'dusk', 0.35, p.glow)
    this.tgt = { ...this.cur }
  }

  /** New day / phase. `instant` skips the cross-fade (first frame of a scene). */
  set(amb: Ambience, dark: number, instant: boolean) {
    this.tgt = lookOf(this.p.theme, amb, dark, this.p.glow)
    if (instant) Object.assign(this.cur, this.tgt)
  }

  quality(level: number) {
    this.level = level
    // STOPGAP: the full-screen screen/add grade quads wash the village out to white on real GPUs. Opt back in with ?w2dGrade=1
    const on = GRADE_ON
    this.sun.renderable = on && level < 1
    for (const r of this.rays) r.renderable = on && level < 1
    this.lift.renderable = on && level < 2
  }

  update(dt: number, t: number, W: number, H: number) {
    const c = this.cur, g = this.tgt
    // ease weights, colours and the light's anchor together
    c.lift = damp(c.lift, g.lift, 1.2, dt)
    c.sun = damp(c.sun, g.sun, 1.2, dt)
    c.rays = damp(c.rays, g.rays, 1.2, dt)
    c.sx = damp(c.sx, g.sx, 1.2, dt)
    c.sy = damp(c.sy, g.sy, 1.2, dt)
    if (c.liftTint !== g.liftTint) c.liftTint = easeCol(c.liftTint, g.liftTint, dt * 1.5)
    if (c.sunTint !== g.sunTint) c.sunTint = easeCol(c.sunTint, g.sunTint, dt * 1.5)

    const lf = this.lift
    if (lf.renderable) {
      lf.width = W; lf.height = H
      lf.alpha = c.lift
      lf.tint = c.liftTint
      lf.visible = c.lift > 0.01
    }
    if (this.level >= 1) return
    const sx = c.sx * W, sy = c.sy * H
    const big = Math.max(W, H)
    const sn = this.sun
    sn.visible = c.sun > 0.01
    if (sn.visible) {
      sn.position.set(sx, sy)
      sn.scale.set((big * 1.5) / 128)
      sn.alpha = c.sun
      sn.tint = c.sunTint
    }
    // rays fan from the light toward the middle of the screen
    const base = Math.atan2(-(W * 0.5 - sx), H * 0.62 - sy)
    for (let i = 0; i < this.rays.length; i++) {
      const r = this.rays[i]!, d = RAYS[i]!
      const breathe = this.calm ? 0.8 : 0.62 + 0.38 * Math.sin(t * d.sp + d.ph)
      const a = c.rays * 0.11 * breathe
      r.visible = a > 0.004
      if (!r.visible) continue
      r.position.set(sx, sy)
      r.rotation = base + d.spread + (this.calm ? 0 : Math.sin(t * d.sp * 0.5 + d.ph) * 0.025)
      r.scale.set((d.width * big) / 1280 * 1.6, (d.len * big) / 512)
      r.alpha = a
      r.tint = c.sunTint
    }
  }
}
