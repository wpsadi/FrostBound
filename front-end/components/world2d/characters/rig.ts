import { Container, Graphics, GraphicsContext } from 'pixi.js'
import { Overlay } from './overlay'
import type { Theme } from './palette'
import type { CharacterView, CharAnim, Dir, Facing, Gesture, PuffKind, RigSpec } from './types'

/* ------------------------------------------------------------------ shared, lazily-built contexts */

let EMPTY: GraphicsContext | null = null
function emptyCtx(): GraphicsContext {
  if (!EMPTY) EMPTY = new GraphicsContext()
  return EMPTY
}

const SHADOW: Partial<Record<Theme, GraphicsContext>> = {}
function shadowCtx(theme: Theme): GraphicsContext {
  let c = SHADOW[theme]
  if (!c) {
    c = new GraphicsContext()
    const col = theme === 'dark' ? 0x05030c : 0x2b2140
    const a = theme === 'dark' ? 0.42 : 0.2
    c.ellipse(0, 0, 13, 4.4).fill({ color: col, alpha: a * 0.55 })
    c.ellipse(0, 0, 9.5, 3.2).fill({ color: col, alpha: a })
    SHADOW[theme] = c
  }
  return c
}

const PUFF: Partial<Record<PuffKind | 'dust', GraphicsContext>> = {}
function puffCtx(kind: PuffKind | 'dust'): GraphicsContext {
  let c = PUFF[kind]
  if (c) return c
  c = new GraphicsContext()
  switch (kind) {
    case 'breath':
    case 'steam':
    case 'dust':
      c.circle(0, 0, 2.8).fill({ color: 0xffffff, alpha: 0.55 })
      c.circle(2.4, -1, 2.2).fill({ color: 0xffffff, alpha: 0.5 })
      c.circle(-2.1, -0.5, 2).fill({ color: 0xffffff, alpha: 0.45 })
      c.circle(0.4, -2, 1.7).fill({ color: 0xffffff, alpha: 0.5 })
      break
    case 'sparkle':
      c.circle(0, 0, 3.4).fill({ color: 0xffffff, alpha: 0.18 })
      c.star(0, 0, 4, 3.2, 0.9).fill({ color: 0xffffff, alpha: 0.95 })
      break
    case 'snowflake':
      c.circle(0, 0, 1.5).fill({ color: 0xffffff, alpha: 0.95 })
      c.moveTo(-2.4, 0).lineTo(2.4, 0).stroke({ width: 0.6, color: 0xffffff, alpha: 0.8 })
      c.moveTo(0, -2.4).lineTo(0, 2.4).stroke({ width: 0.6, color: 0xffffff, alpha: 0.8 })
      break
  }
  PUFF[kind] = c
  return c
}

interface Puff {
  g: Graphics
  life: number
  max: number
  vx: number
  vy: number
  grow: number
  spin: number
}

const SPIN_DIRS: readonly Dir[] = ['down', 'right', 'up', 'left']
const GESTURE_DUR: Record<Gesture, number> = { hop: 0.5, stretch: 1.7, sip: 2.1, look: 2.4, laugh: 1.3, flinch: 0.45 }
const PUFF_POOL = 4
const DUST_POOL = 4

function mk(ctx: GraphicsContext | null): Graphics {
  const g = new Graphics(ctx ?? emptyCtx())
  if (!ctx) g.visible = false
  return g
}

function setCtx(g: Graphics, ctx: GraphicsContext | null): void {
  if (ctx) {
    if (g.context !== ctx) g.context = ctx
    g.visible = true
  } else {
    g.visible = false
  }
}

const rnd = Math.random

/**
 * Procedural, fully-animated character. All geometry lives in shared GraphicsContexts
 * (cached per look+theme), so each instance is just a handful of lightweight Graphics views.
 */
export class Rig implements CharacterView {
  readonly root = new Container()
  private readonly spec: RigSpec
  private readonly shadow: Graphics
  private readonly dust = new Container()
  private readonly body = new Container()
  private readonly glow: Graphics | null
  private readonly flip = new Container()
  private readonly torso: Graphics
  private readonly head = new Container()
  private readonly headG: Graphics
  private readonly blinkG: Graphics
  private readonly hatG: Graphics
  private readonly legL: Graphics
  private readonly legR: Graphics
  private readonly armL: Graphics
  private readonly armR: Graphics
  private readonly tail = new Container()
  private readonly tail1: Graphics
  private readonly tail2: Graphics
  private readonly extra: Graphics
  private readonly fx = new Container()
  private readonly puffs: Puff[] = []
  private readonly dusts: Puff[] = []
  private readonly overlay: Overlay
  private readonly orders: Record<Facing, Container[]>

  private dir: Dir = 'down'
  private shownDir: Dir = 'down'
  private facing: Facing = 'down'
  private anim: CharAnim = 'idle'
  private hasBlink = false
  private hasLegs = false
  private dead = false

  private t = rnd() * 10
  private phase = 0
  private move = 0
  private run = 0
  private danceT = 0
  private blinkT = 1 + rnd() * 3
  private blinkLeft = 0
  private tilt = 0
  private tiltTarget = 0
  private tiltT = 2 + rnd() * 3
  private puffT = 1 + rnd() * 3
  private keyA = 0
  private lastStep = 0
  private gest: Gesture | null = null
  private gestT = 0
  private gestDur = 0

  constructor(spec: RigSpec) {
    this.spec = spec
    const p = spec.parts.down
    this.root.label = 'character'
    this.shadow = new Graphics(shadowCtx(spec.theme))
    this.shadow.scale.set(spec.shadowScale)
    this.glow = spec.glow ? new Graphics(spec.glow) : null
    if (this.glow && spec.glowAdd) this.glow.blendMode = 'add'
    this.torso = mk(p.torso)
    this.headG = mk(p.head)
    this.blinkG = mk(p.blink)
    this.blinkG.visible = false
    this.hatG = mk(p.hat)
    this.legL = mk(p.legL)
    this.legR = mk(p.legR)
    this.armL = mk(p.armL)
    this.armR = mk(p.armR)
    this.tail1 = mk(p.tail1)
    this.tail2 = mk(p.tail2)
    this.tail2.y = spec.tailLen
    this.tail1.addChild(this.tail2)
    this.tail.addChild(this.tail1)
    this.tail.visible = spec.tail !== null
    this.extra = mk(p.extra)
    this.head.addChild(this.headG, this.blinkG, this.hatG)

    this.flip.addChild(this.tail, this.extra, this.legL, this.legR, this.torso, this.armL, this.armR, this.head)
    this.flip.alpha = spec.alpha
    if (this.glow) this.body.addChild(this.glow)
    this.body.addChild(this.flip)

    const puffKind = spec.puff
    for (let i = 0; i < PUFF_POOL; i++) {
      const g = new Graphics(puffCtx(puffKind))
      g.visible = false
      g.tint = spec.puffTint
      if (puffKind === 'sparkle' && spec.glowAdd) g.blendMode = 'add'
      this.fx.addChild(g)
      this.puffs.push({ g, life: 0, max: 1, vx: 0, vy: 0, grow: 1, spin: 0 })
    }
    if (spec.gait === 'biped' || spec.gait === 'stiff') {
      for (let i = 0; i < DUST_POOL; i++) {
        const g = new Graphics(puffCtx('dust'))
        g.visible = false
        g.tint = spec.theme === 'dark' ? 0xc9d2ef : 0xffffff
        this.dust.addChild(g)
        this.dusts.push({ g, life: 0, max: 1, vx: 0, vy: 0, grow: 1, spin: 0 })
      }
    }

    this.overlay = new Overlay(spec.theme, spec.topY - spec.hover)
    this.root.addChild(this.shadow, this.dust, this.body, this.fx, this.overlay.root)

    this.orders = {
      down: this.buildOrder('down'),
      up: this.buildOrder('up'),
      side: this.buildOrder('side'),
    }
    this.facing = 'up' // force first apply
    this.applyDir('down')
    this.update(0)
  }

  private buildOrder(f: Facing): Container[] {
    const tb = this.spec.tail ? this.spec.tail[f].behind : true
    const eb = this.spec.extra ? this.spec.extra[f].behind : true
    const o: Container[] = []
    if (f === 'side') {
      o.push(this.armL)
      if (eb) o.push(this.extra)
      if (tb) o.push(this.tail)
      o.push(this.legL, this.legR, this.torso)
      if (!tb) o.push(this.tail)
      o.push(this.armR, this.head)
      if (!eb) o.push(this.extra)
      return o
    }
    if (f === 'up') {
      if (eb) o.push(this.extra)
      if (tb) o.push(this.tail)
      o.push(this.armL, this.armR, this.legL, this.legR, this.torso)
      if (!tb) o.push(this.tail)
      o.push(this.head)
      if (!eb) o.push(this.extra)
      return o
    }
    if (eb) o.push(this.extra)
    if (tb) o.push(this.tail)
    o.push(this.legL, this.legR, this.torso, this.armL, this.armR)
    if (!tb) o.push(this.tail)
    o.push(this.head)
    if (!eb) o.push(this.extra)
    return o
  }

  private applyDir(d: Dir): void {
    this.shownDir = d
    this.flip.scale.x = d === 'left' ? -1 : 1
    const f: Facing = d === 'left' || d === 'right' ? 'side' : d
    if (f === this.facing) return
    this.facing = f
    const s = this.spec
    const p = s.parts[f]
    setCtx(this.torso, p.torso)
    setCtx(this.headG, p.head)
    if (p.blink) this.blinkG.context = p.blink
    this.hasBlink = p.blink !== null
    this.blinkG.visible = false
    setCtx(this.hatG, p.hat)
    setCtx(this.legL, p.legL)
    setCtx(this.legR, p.legR)
    this.hasLegs = p.legL !== null
    setCtx(this.armL, p.armL)
    setCtx(this.armR, p.armR)
    setCtx(this.tail1, p.tail1)
    setCtx(this.tail2, p.tail2)
    setCtx(this.extra, p.extra)

    const side = f === 'side'
    const ls = side ? 1.5 : s.legSpread
    this.legL.position.set(-ls, s.hipY)
    this.legR.position.set(ls, s.hipY)
    const as = side ? (s.gait === 'float' ? 6 : 1.5) : s.armSpread
    this.armL.position.set(-as, s.shoulderY)
    this.armR.position.set(as, s.shoulderY)
    // far limbs a touch darker in profile for depth
    const far = side ? 0xc4c0d0 : 0xffffff
    this.armL.tint = far
    this.legL.tint = far
    this.head.position.set(0, s.neckY)
    if (s.tail) {
      const a = s.tail[f]
      this.tail.position.set(a.x, a.y)
      this.tail.rotation = a.rot
    }
    if (s.extra) {
      const a = s.extra[f]
      this.extra.position.set(a.x, a.y)
      this.extra.rotation = a.rot
    }
    const order = this.orders[f]
    for (let i = 0; i < order.length; i++) this.flip.setChildIndex(order[i], i)
  }

  setDir(d: Dir): void {
    if (this.dead) return
    this.dir = d
    if (this.anim !== 'dance') this.applyDir(d)
  }

  setAnim(a: CharAnim): void {
    if (this.dead || a === this.anim) return
    const wasDance = this.anim === 'dance'
    this.anim = a
    if (a === 'dance') this.danceT = 0
    if (wasDance) {
      this.body.scale.set(1)
      this.applyDir(this.dir)
    }
  }

  setName(name: string, opts?: { me?: boolean; subtitle?: string }): void {
    if (this.dead) return
    this.overlay.setName(name, opts?.me === true, opts?.subtitle)
  }

  setEmote(emoji: string | null): void {
    if (this.dead) return
    this.overlay.setEmote(emoji)
    if (emoji) this.puffT = Math.min(this.puffT, 0.05)
  }

  setBubble(text: string | null): void {
    if (this.dead) return
    this.overlay.setBubble(text)
  }

  gesture(g: Gesture): void {
    if (this.dead) return
    this.gest = g
    this.gestT = 0
    this.gestDur = GESTURE_DUR[g]
    if (g === 'sip' || g === 'laugh') this.puffT = Math.min(this.puffT, 0.4)
  }

  private spawn(pool: Puff[], x: number, y: number, vx: number, vy: number, life: number, grow: number): void {
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i]
      if (p.life > 0) continue
      p.life = life
      p.max = life
      p.vx = vx
      p.vy = vy
      p.grow = grow
      p.spin = (rnd() - 0.5) * 2
      p.g.position.set(x, y)
      p.g.visible = true
      p.g.alpha = 0
      p.g.scale.set(0.4)
      return
    }
  }

  private emitPuff(): void {
    const s = this.spec
    const m = s.mouth[this.facing]
    const sign = this.shownDir === 'left' ? -1 : 1
    const x = m.x * sign
    const y = m.y + this.body.y
    switch (s.puff) {
      case 'breath': {
        const vx = this.facing === 'side' ? sign * (7 + rnd() * 3) : (rnd() - 0.5) * 4
        const vy = this.facing === 'up' ? -7 : this.facing === 'down' ? 2 : -2.5
        this.spawn(this.puffs, x, y, vx, vy, 1.3 + rnd() * 0.4, 1.1)
        break
      }
      case 'steam':
        this.spawn(this.puffs, x + (rnd() - 0.5) * 2, y, (rnd() - 0.5) * 3, -11, 1.3, 1.5)
        break
      case 'sparkle':
        this.spawn(this.puffs, x + (rnd() - 0.5) * 24, y + (rnd() - 0.5) * 18, (rnd() - 0.5) * 3, -9, 1 + rnd() * 0.5, 0.2)
        break
      case 'snowflake':
        this.spawn(this.puffs, x + (rnd() - 0.5) * 18, y + rnd() * 4, (rnd() - 0.5) * 4, 7, 1.8, 0.1)
        break
    }
  }

  private tickPool(pool: Puff[], dt: number, sparkle: boolean): void {
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i]
      if (p.life <= 0) continue
      p.life -= dt
      if (p.life <= 0) {
        p.g.visible = false
        continue
      }
      const k = 1 - p.life / p.max
      p.g.x += p.vx * dt
      p.g.y += p.vy * dt
      p.vx *= 0.97
      p.g.scale.set(0.55 + k * p.grow)
      p.g.rotation += p.spin * dt
      p.g.alpha = sparkle ? Math.sin(k * Math.PI) : (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85) * 0.75
    }
  }

  update(dtSeconds: number): void {
    if (this.dead) return
    const dt = dtSeconds > 0.1 ? 0.1 : dtSeconds < 0 ? 0 : dtSeconds
    const s = this.spec
    this.t += dt
    const t = this.t
    const anim = this.anim
    const moving = anim === 'walk' || anim === 'run'
    const kMove = dt * 10 > 1 ? 1 : dt * 10
    this.move += ((moving ? 1 : 0) - this.move) * kMove
    this.run += ((anim === 'run' ? 1 : 0) - this.run) * kMove
    const amp = this.move
    const run = this.run
    const still = 1 - amp
    const side = this.facing === 'side'
    const dirSign = this.shownDir === 'left' ? -1 : 1

    const freq = (s.gait === 'waddle' ? 7 : 9.5) + 6.5 * run
    if (amp > 0.01) this.phase += dt * freq
    const sp = Math.sin(this.phase)
    const cp = Math.cos(this.phase)

    let bodyY = 0
    let bodyRot = 0
    let lift = 0

    // ---------------------------------------------------------------- gait
    if (s.gait === 'float') {
      bodyY = -s.hover - Math.sin(t * 2.2) * 2.2 - amp * 1.5
      bodyRot = side ? 0.14 * dirSign * amp : 0
      const wave = Math.sin(t * 3.1)
      this.armL.rotation = s.armBase + wave * 0.3 + amp * 0.4
      this.armR.rotation = -s.armBase - wave * 0.3 - amp * 0.4
      this.armL.y = s.shoulderY + Math.sin(t * 3.1 + 1) * 1.2
      this.armR.y = s.shoulderY + Math.sin(t * 3.1 + 2) * 1.2
    } else if (s.gait === 'waddle') {
      bodyRot = sp * 0.13 * amp + Math.sin(t * 1.3) * 0.025 * still
      bodyY = -Math.abs(sp) * 1.6 * amp
      this.armL.rotation = sp * 0.35 * amp + Math.sin(t * 1.7) * 0.06
      this.armR.rotation = sp * 0.35 * amp - Math.sin(t * 1.7 + 0.6) * 0.06
      this.armL.y = s.shoulderY
      this.armR.y = s.shoulderY
    } else {
      const stiff = s.gait === 'stiff'
      const swing = (0.5 + 0.25 * run) * amp * (stiff ? 0.45 : 1)
      if (side) {
        this.legL.rotation = sp * swing
        this.legR.rotation = -sp * swing
        this.legL.y = s.hipY
        this.legR.y = s.hipY
        const aw = (0.6 + 0.35 * run) * amp * (stiff ? 0.5 : 1)
        this.armL.rotation = -sp * aw
        this.armR.rotation = sp * aw
        this.armL.y = s.shoulderY
        this.armR.y = s.shoulderY
        bodyRot = 0.13 * run * dirSign
      } else {
        const lh = (2.2 + run) * amp
        this.legL.rotation = 0
        this.legR.rotation = 0
        this.legL.y = s.hipY - (sp > 0 ? sp : 0) * lh
        this.legR.y = s.hipY - (sp < 0 ? -sp : 0) * lh
        const ab = s.armBase + 0.2 * run
        this.armL.rotation = ab + sp * 0.12 * amp
        this.armR.rotation = -ab + sp * 0.12 * amp
        this.armL.y = s.shoulderY + sp * 0.9 * amp
        this.armR.y = s.shoulderY - sp * 0.9 * amp
      }
      if (stiff) {
        bodyY = -(Math.abs(cp) > 0.6 ? 1.3 : 0.2) * amp
        bodyRot += Math.sin(this.phase * 2) * 0.03 * amp
      } else {
        bodyY = -Math.abs(cp) * (1.3 + 1.3 * run) * amp
      }
      // idle: arms rest with a lazy sway
      if (still > 0.01) {
        const sway = Math.sin(t * 1.6) * 0.05 * still
        this.armL.rotation += sway
        this.armR.rotation += sway
      }
      // snow kicked up by running feet
      if (this.dusts.length > 0 && run > 0.5) {
        const step = sp > 0 ? 1 : -1
        if (step !== this.lastStep) {
          this.lastStep = step
          const fx = side ? -dirSign * 3 : step * s.legSpread
          this.spawn(this.dusts, fx, -1, side ? -dirSign * (8 + rnd() * 4) : (rnd() - 0.5) * 6, -5 - rnd() * 3, 0.45, 0.9)
        }
      }
    }

    // ---------------------------------------------------------------- dance (overrides)
    let sx = 1
    let sy = 1
    if (anim === 'dance') {
      this.danceT += dt
      const dT = this.danceT
      const hop = Math.abs(Math.sin(dT * 7.2))
      lift = hop * 6
      bodyY += -lift
      const land = 1 - hop
      const squash = land * land * land * land * 0.14
      sy = 1 - squash
      sx = 1 + squash
      const wave = Math.sin(dT * 14)
      if (s.gait !== 'float') {
        this.armL.rotation = 2.5 + wave * 0.35
        this.armR.rotation = -2.5 - Math.sin(dT * 14 + 1.2) * 0.35
      }
      if (this.hasLegs) {
        this.legL.rotation = Math.sin(dT * 7.2) * 0.35
        this.legR.rotation = -Math.sin(dT * 7.2) * 0.35
      }
      bodyRot = Math.sin(dT * 3.6) * 0.1
      const cyc = dT % 3.2
      if (cyc > 1.7) {
        const idx = Math.floor((cyc - 1.7) * 6) % 4
        const want = SPIN_DIRS[idx]
        if (want !== this.shownDir) this.applyDir(want)
      } else if (this.shownDir !== this.dir) {
        this.applyDir(this.dir)
      }
    }

    // ---------------------------------------------------------------- breathing / head life
    const breath = Math.sin(t * 2.4)
    const ts = 1 + breath * 0.028 * still
    this.torso.scale.y = ts
    this.tiltT -= dt
    if (this.tiltT <= 0) {
      this.tiltTarget = (rnd() - 0.5) * (s.gait === 'stiff' ? 0.3 : 0.18)
      this.tiltT = 2 + rnd() * 4
    }
    const kTilt = dt * 4 > 1 ? 1 : dt * 4
    this.tilt += (this.tiltTarget * still - this.tilt) * kTilt
    this.head.rotation = this.tilt + (side ? 0.06 * run : 0)
    this.head.y = s.neckY * ts + (s.gait === 'stiff' ? 0 : Math.sin(t * 2.4 - 0.6) * 0.35 * still)

    // blink
    if (this.hasBlink) {
      this.blinkT -= dt
      if (this.blinkT <= 0) {
        this.blinkLeft = 0.12
        this.blinkT = rnd() < 0.2 ? 0.22 : 2 + rnd() * 3.5
      }
      if (this.blinkLeft > 0) this.blinkLeft -= dt
      this.blinkG.visible = this.blinkLeft > 0
    }

    // tail (scarf / critter tail / wisp)
    if (s.tail) {
      const a = s.tail[this.facing]
      if (s.tailStyle === 'scarf') {
        const w = 3.5 + 9 * amp
        const flutter = side ? amp * (0.9 + 0.4 * run) : 0
        this.tail.rotation = a.rot + flutter + Math.sin(t * w) * (0.06 + 0.2 * amp)
        this.tail2.rotation = Math.sin(t * w - 1.2) * (0.12 + 0.35 * amp)
      } else if (s.tailStyle === 'wag') {
        const w = 6 + 6 * amp + (anim === 'dance' ? 8 : 0)
        this.tail.rotation = a.rot + Math.sin(t * w) * 0.35
        this.tail2.rotation = Math.sin(t * w - 0.9) * 0.45
      } else {
        this.tail.rotation = a.rot + Math.sin(t * 2.6) * 0.18 + (side ? 0.4 * amp : 0)
        this.tail2.rotation = Math.sin(t * 2.6 - 1.1) * 0.45
      }
    }

    // wind-up key
    if (s.extra) {
      this.keyA += dt * (2.2 + 6 * amp + (anim === 'dance' ? 6 : 0))
      this.extra.scale.x = Math.cos(this.keyA)
    }

    // glow + ghostly flicker
    if (this.glow) {
      this.glow.alpha = 0.75 + 0.25 * Math.sin(t * 2.7)
      this.glow.scale.set(1 + 0.05 * Math.sin(t * 1.9))
      this.flip.alpha = s.alpha * (0.9 + 0.1 * Math.sin(t * 7.3) * Math.sin(t * 3.1))
    }

    // ---------------------------------------------------------------- one-shot gestures (over idle / walk)
    if (this.gest) {
      this.gestT += dt
      const k = this.gestT / this.gestDur
      if (k >= 1 || anim === 'dance') {
        this.gest = null
      } else {
        const e = Math.sin(k * Math.PI) // 0 → 1 → 0 envelope
        const legs = s.gait !== 'float'
        switch (this.gest) {
          case 'hop': {
            const h = Math.sin(k * Math.PI)
            bodyY -= h * 9
            const sq = k < 0.18 ? (0.18 - k) / 0.18 : k > 0.82 ? (k - 0.82) / 0.18 : 0
            sy *= 1 - sq * 0.16 + h * 0.06
            sx *= 1 + sq * 0.14 - h * 0.03
            if (legs) { this.armL.rotation += h * 1.2; this.armR.rotation -= h * 1.2 }
            break
          }
          case 'stretch': {
            const up = Math.min(1, e * 1.6)
            sy *= 1 + up * 0.07
            sx *= 1 - up * 0.035
            bodyY -= up * 1.5
            if (legs) {
              this.armL.rotation += (2.7 - this.armL.rotation) * up
              this.armR.rotation += (-2.7 - this.armR.rotation) * up
            }
            this.head.rotation -= up * 0.12
            break
          }
          case 'sip': {
            const lift = Math.min(1, e * 2.2)
            if (legs) this.armR.rotation += (-2.05 - this.armR.rotation) * lift
            this.head.rotation += lift * (side ? -0.16 * dirSign : -0.08)
            break
          }
          case 'look': {
            this.head.rotation += Math.sin(k * Math.PI * 4) * 0.3 * e
            break
          }
          case 'laugh': {
            bodyY -= Math.abs(Math.sin(this.gestT * 26)) * 2.4 * e
            bodyRot += Math.sin(this.gestT * 19) * 0.07 * e
            this.head.rotation += -0.18 * e
            if (legs) { this.armL.rotation += 0.5 * e; this.armR.rotation -= 0.5 * e }
            break
          }
          case 'flinch': {
            const j = 1 - k
            sx *= 1 + j * 0.16
            sy *= 1 - j * 0.13
            bodyRot += Math.sin(this.gestT * 50) * 0.12 * j
            break
          }
        }
      }
    }

    this.body.y = bodyY
    this.body.rotation = bodyRot
    this.body.scale.set(sx, sy)

    // shadow shrinks as we leave the ground
    const air = -bodyY - s.hover
    const lf = air > 0 ? (air > 12 ? 1 : air / 12) : 0
    const ss = s.shadowScale * (1 - lf * 0.35) * (s.gait === 'float' ? 0.92 + 0.08 * Math.sin(t * 2.2) : 1)
    this.shadow.scale.set(ss)
    this.shadow.alpha = 1 - lf * 0.4

    // puffs: breath / steam / sparkles / snowflakes
    this.puffT -= dt * (1 + run * 2)
    if (this.puffT <= 0) {
      this.emitPuff()
      switch (s.puff) {
        case 'sparkle':
          this.puffT = 0.35 + rnd() * 0.5
          break
        case 'snowflake':
          this.puffT = 1.4 + rnd() * 1.8
          break
        case 'steam':
          this.puffT = (amp > 0.5 ? 0.6 : 2.2) + rnd() * 1.4
          break
        default:
          this.puffT = 2.6 + rnd() * 3.5
      }
    }
    this.tickPool(this.puffs, dt, s.puff === 'sparkle' || s.puff === 'snowflake')
    if (this.dusts.length > 0) this.tickPool(this.dusts, dt, false)

    this.overlay.update(dt, t)
  }

  destroy(): void {
    if (this.dead) return
    this.dead = true
    // shared contexts are externally supplied, so they survive; overlay graphics/texts are freed.
    this.root.destroy({ children: true })
  }
}
