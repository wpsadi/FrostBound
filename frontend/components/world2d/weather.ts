/**
 * Frostbound 2D — per-day weather that *reads*. Everything here is cheap: pooled sprites,
 * additive blending, one baked frost texture, zero per-frame filters.
 *
 *   blizzard  driving diagonal streaks, gusts that shove the snow sideways (+ a whoosh and a tiny
 *             camera nudge), frost creeping in from the screen edges
 *   clear     (morning / afternoon) crisp sun-glints winking on the snow around you
 *   fog       big soft fog banks rolling through the streets in world space
 *   aurora    the ribbons slowly shift colour, and a field of twinkling stars (night too)
 *   dusk      long low-sun shadows stretching from everyone walking about
 *
 * Every layer has a weight that eases toward its target, so a new day cross-fades rather than pops.
 * `quality(level)`: at ≥1 the ground-fog banks (the big overdraw) go and streaks thin out.
 * `calm`: reduced motion → no gusts, no streaks, slow drift, steady stars.
 */
import { Container, Sprite, type Texture } from 'pixi.js'
import { PLAZA_RADIUS } from '@/components/three/world/layout'
import type { Baker, SoftTex } from './art'
import { S, mix, type Ambience, type Pal } from './palette'
import type { View } from './life'

const damp = (a: number, b: number, lambda: number, dt: number) => a + (b - a) * (1 - Math.exp(-lambda * dt))

type W = { blizzard: number; clear: number; fog: number; stars: number; shadows: number }
const KEYS = ['blizzard', 'clear', 'fog', 'stars', 'shadows'] as const

function targetOf(amb: Ambience, dark: boolean): W {
  const w: W = { blizzard: 0, clear: 0, fog: 0, stars: 0, shadows: 0 }
  switch (amb) {
    case 'blizzard': w.blizzard = 1; break
    case 'morning': w.clear = 1; w.shadows = 0.55; break
    case 'afternoon': w.clear = 1; w.shadows = 0.3; break
    case 'dusk': w.shadows = 1; w.clear = 0.25; break
    case 'fog': w.fog = 1; break
    case 'aurora': w.stars = 1; break
    case 'night': w.stars = 0.75; w.fog = 0.15; break
  }
  if (dark) { w.clear *= 0.45; w.stars = Math.max(w.stars, 0.35); w.fog = Math.max(w.fog, 0.3) }
  return w
}

/** Bakes the frost-vignette (ice ferns creeping in from the corners) and a snow streak. */
export function makeWeatherTextures(bk: Baker) {
  const frost = bk.canvas(512, 512, (ctx) => {
    let s = 913
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
    // milky rim
    const g = ctx.createRadialGradient(256, 256, 150, 256, 256, 362)
    g.addColorStop(0, 'rgba(255,255,255,0)')
    g.addColorStop(0.55, 'rgba(255,255,255,0.18)')
    g.addColorStop(1, 'rgba(255,255,255,0.85)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 512, 512)
    // feathery ice ferns growing inward from the border
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'
    ctx.lineCap = 'round'
    const fern = (x: number, y: number, a: number, len: number, depth: number) => {
      if (depth > 2 || len < 6) return
      const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len
      ctx.lineWidth = Math.max(0.6, 2.4 - depth * 0.6)
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke()
      const n = 3 + Math.floor(rnd() * 3)
      for (let i = 1; i <= n; i++) {
        const k = i / (n + 1)
        const bx = x + (x2 - x) * k, by = y + (y2 - y) * k
        fern(bx, by, a + 0.75 + (rnd() - 0.5) * 0.3, len * 0.42, depth + 1)
        fern(bx, by, a - 0.75 + (rnd() - 0.5) * 0.3, len * 0.42, depth + 1)
      }
    }
    for (let i = 0; i < 34; i++) {
      const side = i % 4, t = rnd() * 512
      const [x, y] = side === 0 ? [t, 0] : side === 1 ? [512, t] : side === 2 ? [t, 512] : [0, t]
      const a = Math.atan2(256 - y, 256 - x) + (rnd() - 0.5) * 0.9
      fern(x, y, a, 40 + rnd() * 70, 0)
    }
  })
  const streak = bk.canvas(64, 8, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 64, 0)
    g.addColorStop(0, 'rgba(255,255,255,0)')
    g.addColorStop(0.75, 'rgba(255,255,255,0.75)')
    g.addColorStop(1, 'rgba(255,255,255,1)')
    ctx.fillStyle = g
    ctx.beginPath(); ctx.ellipse(32, 4, 32, 2.2, 0, 0, Math.PI * 2); ctx.fill()
  })
  return { frost, streak }
}

type Streak = { s: Sprite; x: number; y: number; v: number; len: number }
type Glint = { s: Sprite; t: number; life: number; size: number }
type Bank = { s: Sprite; x: number; y: number; vx: number; a: number; sc: number }
type Star = { s: Sprite; x: number; y: number; ph: number; sp: number; b: number }

export type Shadowed = { x: number; z: number; view: { root: { visible: boolean } } }

export class Weather {
  /** current eased weights */
  readonly w: W = { blizzard: 0, clear: 0, fog: 0, stars: 0, shadows: 0 }
  private tgt: W = { blizzard: 0, clear: 0, fog: 0, stars: 0, shadows: 0 }
  private level = 0
  calm = false
  /** extra wind from gusts (snowfall units, ≈ px/s ÷ 40) */
  gust = 0
  private gustT = 0
  private nextGust = 4
  private gustPeak = 0
  /** set for one frame when a gust kicks in (engine plays a whoosh + nudges the camera) */
  gustStart = false
  // layers
  private frost: Sprite
  private streaks: Streak[] = []
  private streakC = new Container()
  private glints: Glint[] = []
  private glintC = new Container()
  private banks: Bank[] = []
  private bankC = new Container()
  private stars: Star[] = []
  private starC = new Container()
  private shadows: Sprite[] = []
  private shadowC = new Container()
  private hue = 0

  /**
   * screen: screen-space container (stars go at the back, streaks/frost on top);
   * decal: world ground decals (shadows); over: world overlay (glints, fog banks).
   */
  constructor(screen: Container, decal: Container, over: Container, soft: SoftTex, tex: { frost: Texture; streak: Texture }, private p: Pal) {
    // stars behind everything else on screen
    for (let i = 0; i < 70; i++) {
      const s = new Sprite(i % 9 === 0 ? soft.spark : soft.flake)
      s.anchor.set(0.5); s.blendMode = 'add'; s.visible = false
      this.starC.addChild(s)
      this.stars.push({ s, x: Math.random(), y: Math.random() * Math.random(), ph: Math.random() * 6.28, sp: 0.6 + Math.random() * 2.2, b: i % 9 === 0 ? 0.55 : 0.2 + Math.random() * 0.25 })
    }
    screen.addChildAt(this.starC, 0)
    for (let i = 0; i < 90; i++) {
      const s = new Sprite(tex.streak)
      s.anchor.set(1, 0.5); s.visible = false
      this.streakC.addChild(s)
      this.streaks.push({ s, x: Math.random() * 2000, y: Math.random() * 1200, v: 0.7 + Math.random() * 0.6, len: 0.5 + Math.random() * 0.9 })
    }
    screen.addChild(this.streakC)
    this.frost = new Sprite(tex.frost)
    this.frost.visible = false
    screen.addChild(this.frost)
    // world: shadows on the ground, glints + fog banks above
    for (let i = 0; i < 48; i++) {
      const s = new Sprite(soft.puff)
      s.anchor.set(0.08, 0.5); s.visible = false; s.tint = p.shadow
      this.shadowC.addChild(s)
      this.shadows.push(s)
    }
    decal.addChildAt(this.shadowC, 0)
    for (let i = 0; i < 46; i++) {
      const s = new Sprite(soft.spark)
      s.anchor.set(0.5); s.blendMode = 'add'; s.visible = false
      this.glintC.addChild(s)
      this.glints.push({ s, t: 0, life: 0, size: 0 })
    }
    over.addChild(this.glintC)
    for (let i = 0; i < 9; i++) {
      const s = new Sprite(soft.puff)
      s.anchor.set(0.5); s.visible = false
      s.tint = p.theme === 'dark' ? 0xb9b0f0 : 0xf4f7fc
      this.bankC.addChild(s)
      this.banks.push({ s, x: 0, y: 0, vx: 0, a: 0, sc: 1 })
    }
    over.addChild(this.bankC)
  }

  /** New day / phase: retarget the weights (they ease over ~3 s). */
  set(amb: Ambience, instant = false) {
    this.tgt = targetOf(amb, this.p.theme === 'dark')
    if (instant) for (const k of KEYS) this.w[k] = this.tgt[k]
  }

  quality(level: number) {
    this.level = level
    if (level >= 1) { this.bankC.visible = false; for (const b of this.banks) b.a = 0 }
  }

  /**
   * @param view   world-space view rect (px)
   * @param W,H    screen size
   * @param wind   base wind (px/s, world)
   * @param walkers everyone who should cast a dusk shadow
   * @param aurora the aurora ribbons, for the slow colour shift
   */
  update(dt: number, t: number, view: View, W: number, H: number, camDx: number, camDy: number, walkers: readonly Shadowed[], aurora: Sprite[]) {
    const calm = this.calm
    for (const k of KEYS) this.w[k] = damp(this.w[k], this.tgt[k], 1.1, dt)
    const w = this.w
    const p = this.p

    // ---- gusts (blizzard only, never under reduced motion)
    this.gustStart = false
    if (w.blizzard > 0.3 && !calm) {
      this.nextGust -= dt
      if (this.nextGust <= 0 && this.gustT <= 0) {
        this.gustT = 2.2
        this.gustPeak = 1.6 + Math.random() * 1.6
        this.nextGust = 6 + Math.random() * 8
        this.gustStart = true
      }
    }
    if (this.gustT > 0) {
      this.gustT -= dt
      const k = 1 - Math.max(0, this.gustT) / 2.2 // 0 → 1 over the gust
      this.gust = this.gustPeak * Math.sin(Math.PI * Math.min(1, k)) * Math.min(1, w.blizzard * 1.5)
    } else this.gust = damp(this.gust, 0, 3, dt)

    // ---- blizzard: driving diagonal streaks
    const sOn = w.blizzard > 0.02 && !calm
    this.streakC.visible = sOn
    if (sOn) {
      const n = Math.round(this.streaks.length * w.blizzard * (this.level >= 1 ? 0.45 : 1))
      const vx = 520 + this.gust * 260, vy = 330
      const ang = Math.atan2(vy, vx)
      const a = 0.32 + this.gust * 0.08
      for (let i = 0; i < this.streaks.length; i++) {
        const f = this.streaks[i]!
        if (i >= n) { f.s.visible = false; continue }
        f.s.visible = true
        f.x += vx * f.v * dt - camDx
        f.y += vy * f.v * dt - camDy
        if (f.x > W + 60) { f.x -= W + 120; f.y = Math.random() * H }
        if (f.y > H + 20) { f.y -= H + 40; f.x = Math.random() * W }
        if (f.x < -60) f.x += W + 120
        if (f.y < -20) f.y += H + 40
        f.s.position.set(f.x, f.y)
        f.s.rotation = ang
        f.s.scale.set(f.len * (1 + this.gust * 0.35), 0.8)
        f.s.alpha = a * w.blizzard * (0.6 + f.v * 0.4)
      }
    }
    // frost creeping in from the edges (breathes a little with each gust)
    const fa = w.blizzard * (0.42 + this.gust * 0.07) + w.fog * 0.08
    this.frost.visible = fa > 0.01
    if (this.frost.visible) {
      this.frost.width = W; this.frost.height = H
      this.frost.alpha = fa
      this.frost.tint = p.theme === 'dark' ? 0xc8c2ff : 0xeaf6ff
    }

    // ---- clear: sun glints winking on the snow around you
    const gOn = w.clear > 0.02
    this.glintC.visible = gOn
    if (gOn) {
      const rate = (calm ? 7 : 22) * w.clear
      for (const g of this.glints) {
        const s = g.s
        if (s.visible) {
          g.t += dt
          if (g.t >= g.life) { s.visible = false; continue }
          const k = g.t / g.life
          const tw = Math.sin(Math.PI * k)
          s.alpha = tw * tw * w.clear * 0.9
          s.scale.set(g.size * (0.6 + tw * 0.6))
          if (!calm) s.rotation += dt * 0.8
        } else if (Math.random() < (rate * dt) / this.glints.length) {
          const x = view.x0 + Math.random() * (view.x1 - view.x0), y = view.y0 + Math.random() * (view.y1 - view.y0)
          if (x * x + y * y < (PLAZA_RADIUS * S) ** 2) continue // no snow on the cobbles
          g.t = 0; g.life = calm ? 2.4 : 0.7 + Math.random() * 0.9; g.size = 0.22 + Math.random() * 0.3
          s.position.set(x, y); s.visible = true; s.alpha = 0
          s.tint = Math.random() < 0.25 ? 0xfff1c4 : p.sparkle
        }
      }
    }

    // ---- fog: soft banks rolling down the streets (world space, wrapped around the view)
    const bOn = w.fog > 0.02 && this.level < 1
    this.bankC.visible = bOn
    if (bOn) {
      const vw = view.x1 - view.x0, vh = view.y1 - view.y0
      const drift = (calm ? 8 : 26) + this.gust * 40
      for (let i = 0; i < this.banks.length; i++) {
        const b = this.banks[i]!
        if (b.a === 0) {
          b.x = view.x0 + Math.random() * vw; b.y = view.y0 + Math.random() * vh
          b.vx = (0.6 + Math.random() * 0.8) * (i % 3 === 0 ? -0.6 : 1)
          b.sc = 7 + Math.random() * 6
          b.a = 0.001
        }
        b.x += b.vx * drift * dt
        b.y += Math.sin(t * 0.13 + i) * 4 * dt
        // recycle off the far side so the banks keep "rolling through"
        const m = b.sc * 32
        if (b.x > view.x1 + m) b.x = view.x0 - m * 0.9
        else if (b.x < view.x0 - m) b.x = view.x1 + m * 0.9
        if (b.y > view.y1 + m) b.y = view.y0 - m * 0.5
        else if (b.y < view.y0 - m) b.y = view.y1 + m * 0.5
        b.s.visible = true
        b.s.position.set(b.x, b.y)
        b.s.scale.set(b.sc, b.sc * 0.48)
        b.s.alpha = w.fog * (0.32 + 0.1 * Math.sin(t * 0.21 + i * 1.7)) * (p.theme === 'dark' ? 0.8 : 1)
      }
    }

    // ---- stars + the aurora's slow colour shift
    const stOn = w.stars > 0.02
    this.starC.visible = stOn
    if (stOn) {
      const band = H * 0.55
      for (const s of this.stars) {
        const tw = calm ? 0.8 : 0.55 + 0.45 * Math.sin(t * s.sp + s.ph)
        s.s.visible = true
        // a whisper of parallax so the sky feels far away
        s.x = (s.x - camDx * 0.00004 + 1) % 1
        s.s.position.set(s.x * W, s.y * band)
        s.s.alpha = w.stars * s.b * tw * (1 - s.y * 0.6)
        s.s.scale.set(s.b > 0.5 ? 0.45 : 0.28)
      }
    }
    if (aurora.length && aurora[0]!.visible) {
      this.hue += dt * (calm ? 0.01 : 0.035)
      const cols = [0x5dffb0, 0x6be4ff, 0xb06bff, 0xff7ad9, 0x5dffb0]
      aurora.forEach((a, i) => {
        const h = (this.hue + i * 0.33) % 1 * 4
        const k = Math.floor(h)
        a.tint = mix(cols[k]!, cols[k + 1]!, h - k)
      })
    }

    // ---- dusk: long shadows thrown away from a low western sun
    const shOn = w.shadows > 0.02
    this.shadowC.visible = shOn
    if (shOn) {
      let k = 0
      const len = 2.6 + w.shadows * 1.4
      const a = (p.theme === 'dark' ? 0.18 : 0.24) * w.shadows
      const rot = -0.32 + (calm ? 0 : Math.sin(t * 0.02) * 0.04)
      for (const c of walkers) {
        if (k >= this.shadows.length) break
        if (!c.view.root.visible) continue
        const px = c.x * S, py = c.z * S
        if (px < view.x0 || px > view.x1 || py < view.y0 || py > view.y1) continue
        const s = this.shadows[k++]!
        s.visible = true
        s.position.set(px + 2, py + 1)
        s.rotation = rot
        s.scale.set(len * 0.42, 0.28)
        s.alpha = a
      }
      for (; k < this.shadows.length; k++) this.shadows[k]!.visible = false
    }
  }

  // no destroy(): every sprite lives in an engine layer, which tears its children down with the scene
}
