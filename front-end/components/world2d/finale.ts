/**
 * Frostbound 2D — the village celebrates the end of the tale (room.status === 'finished').
 *
 * Runs behind / around the HUD's FinaleOverlay. A fixed timeline, everything pooled up front:
 *
 *   0 s      night falls with a warm grade (engine.applyMood) and a hearth-amber wash rises from
 *            the bottom of the screen; the camera starts its slow pull-back over the plaza (engine)
 *   2.6 s    ROLL CALL: every decoration the friends hung lights up, one by one, in the order it
 *            was placed: it steps out of the night tint, a halo blooms in the placer's colour, a
 *            rising bell note, sparkles, and a little name tag ("🏮 Mira") floats up
 *   then     a ripple of flares climbs the plaza tree (decor.chase), ornaments twinkle in their
 *            solver's colour, and the STAR IGNITES: a burst, a sparkle cross and a warm aura
 *   then     the sky: cosy tales get golden fireworks (peony / willow / snowflake / a heart on a
 *            win) and paper sky lanterns drifting up; spooky tales get friendly ghost-lights
 *            bobbing skyward, teal will-o'-wisps and slow spirit-blooms instead of bangs
 *
 * Win or "not quite", the mood stays warm: a near miss gets fewer fireworks but MORE lanterns
 * ("we'll light the way next year").
 * quality(level): ≥1 halves every particle count and the lantern pool; 2 drops fireworks / blooms.
 * calm (reduced motion): no fireworks, no wisps, no rising — a still constellation of lanterns /
 * ghost-lights hangs over the plaza, the roll call fades in without sparkles.
 * No allocations per frame: every sprite, tag and particle is created in the constructor.
 */
import { textRes } from './textres'
import { Container, Graphics, Sprite, Text, type Texture } from 'pixi.js'
import { mulberry32 } from '@/components/three/world/layout'
import { sfx } from '@/lib/audio/sfx'
import type { Baker, SoftTex } from './art'
import type { Decor } from './decor'
import type { View } from './life'
import { font, type Layers, type WorldMap } from './map'
import { S, mix, type Pal } from './palette'

type RoomLike = Parameters<Decor['rollCall']>[0]

export type FinaleCtx = {
  L: Layers; screen: Container; under: Container | null
  bk: Baker; soft: SoftTex; p: Pal; map: WorldMap; decor: Decor | null
}

const ROLL_START = 2.6
const MAX_ROLL = 80
const EMBERS = 420
const ROCKETS = 6
const FLASHES = 4
const LANTERNS = 22
const TAGS = 3

const ease = (k: number) => 1 - Math.pow(1 - k, 3)
const smooth = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k))

/** Pooled additive particles with positional spawn args (no option objects → no garbage). */
class Embers {
  readonly s: Sprite[] = []
  private x: Float32Array; private y: Float32Array; private vx: Float32Array; private vy: Float32Array
  private age: Float32Array; private max: Float32Array; private size: Float32Array
  private grav: Float32Array; private drag: Float32Array; private wob: Float32Array; private ph: Float32Array
  private flick: Uint8Array
  private next = 0
  live = 0
  constructor(layer: Container, tex: Texture, cap: number) {
    this.x = new Float32Array(cap); this.y = new Float32Array(cap); this.vx = new Float32Array(cap); this.vy = new Float32Array(cap)
    this.age = new Float32Array(cap); this.max = new Float32Array(cap); this.size = new Float32Array(cap)
    this.grav = new Float32Array(cap); this.drag = new Float32Array(cap); this.wob = new Float32Array(cap); this.ph = new Float32Array(cap)
    this.flick = new Uint8Array(cap)
    for (let i = 0; i < cap; i++) {
      const s = new Sprite(tex)
      s.anchor.set(0.5)
      s.blendMode = 'add'
      s.visible = false
      layer.addChild(s)
      this.s.push(s)
    }
  }
  spawn(x: number, y: number, vx: number, vy: number, life: number, size: number, tint: number, grav: number, drag: number, wob: number, flick: boolean) {
    const i = this.next
    this.next = (i + 1) % this.s.length
    const s = this.s[i]!
    if (!s.visible) this.live++
    this.x[i] = x; this.y[i] = y; this.vx[i] = vx; this.vy[i] = vy
    this.age[i] = 0; this.max[i] = life; this.size[i] = size
    this.grav[i] = grav; this.drag[i] = drag; this.wob[i] = wob; this.ph[i] = Math.random() * 6.28
    this.flick[i] = flick ? 1 : 0
    s.tint = tint
    s.visible = true
    s.position.set(x, y)
    s.scale.set(size)
    s.alpha = 0
  }
  update(dt: number) {
    if (!this.live) return
    let live = 0
    for (let i = 0; i < this.s.length; i++) {
      const s = this.s[i]!
      if (!s.visible) continue
      const a = this.age[i]! + dt
      this.age[i] = a
      const m = this.max[i]!
      if (a >= m) { s.visible = false; continue }
      live++
      const k = a / m
      const dr = Math.exp(-this.drag[i]! * dt)
      const vx = this.vx[i]! * dr
      const vy = this.vy[i]! * dr + this.grav[i]! * dt
      this.vx[i] = vx
      this.vy[i] = vy
      const x = this.x[i]! + (vx + Math.sin(this.ph[i]! + a * 2.2) * this.wob[i]!) * dt
      const y = this.y[i]! + vy * dt
      this.x[i] = x
      this.y[i] = y
      s.position.set(x, y)
      s.scale.set(this.size[i]! * (1 - 0.55 * k))
      let al = k < 0.06 ? k / 0.06 : 1 - (k - 0.06) / 0.94
      if (this.flick[i] && k > 0.45 && Math.random() < 0.45) al *= 0.25 // willow crackle
      s.alpha = al
    }
    this.live = live
  }
}

type Rocket = { s: Sprite; on: boolean; age: number; T: number; x0: number; y0: number; x1: number; y1: number; kind: number; col: number }
type Lantern = { body: Sprite; glow: Sprite; on: boolean; x: number; y: number; vy: number; sway: number; ph: number; age: number; life: number; size: number }
type Tag = { c: Container; bg: Graphics; t: Text; age: number; x: number; y: number }
type Roll = { id: number; x: number; y: number; color: number; label: string }

export class Finale {
  readonly win: boolean
  readonly spooky: boolean
  /** seconds since the celebration began */
  t = 0
  /** 0..1: the star on the tree has ignited */
  star = 0
  /** 0..1: how far the camera has pulled back over the plaza (engine reads it; 0 under calm) */
  cam = 0
  calm = false
  private camHeld = true
  private level = 0
  private night = 0
  private ctx: FinaleCtx
  private sky = new Container()
  private embers: Embers
  private rockets: Rocket[] = []
  private flashes: Sprite[] = []
  private flashAge = new Float32Array(FLASHES)
  private flashNext = 0
  private lanterns: Lantern[] = []
  private tags: Tag[] = []
  private tagNext = 0
  private halos: Sprite[] = []
  private haloAt: Float32Array
  private haloCol: Uint32Array
  private rolls: Roll[]
  private rollStep: number
  private rollNext = 0
  private chaseAt: number
  private chaseLen: number
  private chaseNote = 0
  private ornCount: number
  private starAt: number
  private cheered = false
  private nextRocket = 0
  private nextLantern = 0
  private wave = 0
  private wispAcc = 0
  private skyLight = 0
  private wash: Sprite
  private aura: Sprite
  private starHalo: Sprite
  private glints: Sprite[] = []
  private starX: number
  private starY: number
  private colsFw: number[]
  private colsBloom: number[]

  constructor(ctx: FinaleCtx, room: RoomLike, win: boolean, level: number) {
    this.ctx = ctx
    this.win = win
    this.level = level
    const p = ctx.p
    this.spooky = p.theme === 'dark'
    const { soft, L, map } = ctx
    ctx.L.lights.addChild(this.sky)
    this.embers = new Embers(this.sky, soft.spark, EMBERS)
    this.colsFw = [p.gold, 0xfff1c8, 0xffd27a, mix(p.gold, 0xffffff, 0.5), 0xff7a5c, p.warm]
    this.colsBloom = [p.glow, 0xb48cff, 0x7ff5d9, 0xe9e0ff, mix(p.glow, 0xffffff, 0.4)]

    // ---- the tree: aura + star fire (sit under the halos in the additive lights layer)
    this.starX = map.tree.x + map.star.s.x
    this.starY = map.tree.y + map.star.s.y
    this.aura = this.glowSprite(map.tree.x, map.tree.y - 4 * S, this.spooky ? mix(p.glow, p.warm, 0.35) : p.warm, 6.5)
    this.starHalo = this.glowSprite(this.starX, this.starY, this.spooky ? mix(p.glow, 0xffffff, 0.3) : mix(p.gold, 0xffffff, 0.35), 2.6)
    for (let i = 0; i < 2; i++) {
      const g = this.glowSprite(this.starX, this.starY, 0xffffff, 1)
      g.scale.set(3.4, 0.09)
      g.rotation = i * Math.PI / 2
      this.glints.push(g)
    }

    // ---- roll call halos (one per decoration, in placement order)
    this.rolls = ctx.decor ? ctx.decor.rollCall(room).slice(0, MAX_ROLL) : []
    const n = this.rolls.length
    this.rollStep = n ? Math.max(0.32, Math.min(0.85, 10 / n)) : 0
    this.haloAt = new Float32Array(n).fill(-1)
    this.haloCol = new Uint32Array(n)
    for (let i = 0; i < n; i++) {
      const r = this.rolls[i]!
      const col = mix(r.color, this.spooky ? p.glow : p.warm, 0.45)
      this.haloCol[i] = col
      this.halos.push(this.glowSprite(r.x, r.y, col, 0.9))
    }
    this.ornCount = ctx.decor?.ornamentCount ?? 0
    this.chaseAt = ROLL_START + n * this.rollStep + (n ? 0.9 : 0)
    this.chaseLen = this.ornCount * 0.16 + 0.7
    this.starAt = this.chaseAt + (this.ornCount ? this.chaseLen : 0.4)

    // ---- name tags for the roll call (re-used round robin)
    for (let i = 0; i < TAGS; i++) {
      const c = new Container()
      const bg = new Graphics()
      const t = new Text({ text: '', style: { fontFamily: font.sans, fontSize: 14, fontWeight: '800', fill: 0xffffff, stroke: { color: p.outline, width: 4, join: 'round' } }, resolution: textRes() })
      t.anchor.set(0.5)
      c.addChild(bg, t)
      c.visible = false
      L.ui.addChild(c)
      this.tags.push({ c, bg, t, age: 99, x: 0, y: 0 })
    }

    // ---- fireworks: rockets + burst flashes
    for (let i = 0; i < ROCKETS; i++) {
      const s = new Sprite(soft.spark)
      s.anchor.set(0.5)
      s.blendMode = 'add'
      s.visible = false
      s.scale.set(0.7)
      this.sky.addChild(s)
      this.rockets.push({ s, on: false, age: 0, T: 1, x0: 0, y0: 0, x1: 0, y1: 0, kind: 0, col: 0xffffff })
    }
    for (let i = 0; i < FLASHES; i++) {
      const s = this.glowSprite(0, 0, 0xffffff, 2.4)
      this.flashes.push(s)
      this.flashAge[i] = 9
    }

    // ---- sky lanterns / ghost-lights
    const bodyTex = this.spooky ? ghostTexture(ctx.bk) : lanternTexture(ctx.bk)
    for (let i = 0; i < LANTERNS; i++) {
      const glow = this.glowSprite(0, 0, this.spooky ? (i % 2 ? p.glow : 0xb48cff) : mix(p.warm, 0xffb060, 0.4), 0.8)
      const body = new Sprite(bodyTex)
      body.anchor.set(0.5)
      body.visible = false
      if (this.spooky) body.tint = mix(0xffffff, i % 2 ? p.glow : 0xd9c8ff, 0.25)
      this.sky.addChild(body)
      this.lanterns.push({ body, glow, on: false, x: 0, y: 0, vy: 0, sway: 0, ph: 0, age: 0, life: 1, size: 1 })
    }

    // ---- warm hearth wash from the bottom of the screen (under the vignette)
    this.wash = new Sprite(soft.glow)
    this.wash.anchor.set(0.5)
    this.wash.blendMode = 'add'
    this.wash.tint = this.spooky ? mix(p.glow, 0xffa860, 0.55) : 0xffa860
    this.wash.alpha = 0
    const at = ctx.under ? ctx.screen.getChildIndex(ctx.under) : ctx.screen.children.length
    ctx.screen.addChildAt(this.wash, at)
    this.quality(level)
  }

  private glowSprite(x: number, y: number, tint: number, scale: number): Sprite {
    const g = new Sprite(this.ctx.soft.glow)
    g.anchor.set(0.5)
    g.blendMode = 'add'
    g.position.set(x, y)
    g.scale.set(scale)
    g.tint = tint
    g.alpha = 0
    g.visible = false
    this.sky.addChild(g)
    return g
  }

  quality(level: number) {
    this.level = level
    this.wash.renderable = level < 1
  }

  /** The player took the camera back (walked / dragged): ease out of the plaza framing for good. */
  release() { this.camHeld = false }

  /** Keep the engine off its 30 fps idle cap while the show is at its busiest. */
  get busy() { return !this.calm && this.t < this.starAt + 40 }

  /** When the roll call is done and the star is lit, NPC cheering can go up a notch. */
  get starLit() { return this.t >= this.starAt }

  private n(count: number) { return Math.max(1, Math.round(count * (this.level >= 1 ? 0.5 : 1))) }

  update(dt: number, view: View, W: number, H: number) {
    const t = (this.t += dt)
    const p = this.ctx.p
    const calm = this.calm
    this.night = Math.min(1, this.night + dt / 3)

    // ---- camera pull-back weight (engine applies it)
    const camTgt = !calm && this.camHeld && t > 1 ? 1 : 0
    this.cam += (camTgt - this.cam) * (1 - Math.exp(-dt * (camTgt ? 0.32 : 1.6)))
    if (calm) this.cam = 0

    // ---- warm wash (+ a breath of sky-light from each burst)
    this.skyLight = Math.max(0, this.skyLight - dt * 1.8)
    const w = this.wash
    if (w.renderable) {
      w.position.set(W / 2, H * 1.08)
      w.scale.set((Math.max(W, H) * 1.5) / 128, (Math.max(W, H) * 0.9) / 128)
      w.alpha = (this.spooky ? 0.12 : 0.2) * this.night + this.skyLight * 0.08
    }

    // ---- roll call
    const rolls = this.rolls
    while (this.rollNext < rolls.length && t >= ROLL_START + this.rollNext * this.rollStep) this.call(this.rollNext++)
    for (let i = 0; i < this.halos.length; i++) {
      const h = this.halos[i]!
      const a0 = this.haloAt[i]!
      if (a0 < 0) continue
      const k = t - a0
      const vis = h.x > view.x0 - 80 && h.x < view.x1 + 80 && h.y > view.y0 - 80 && h.y < view.y1 + 80
      h.visible = vis
      if (!vis) continue
      const pop = k < 0.25 ? k / 0.25 : Math.exp(-(k - 0.25) * 2.2)
      const rest = calm ? 0.5 : 0.42 + 0.12 * Math.sin(t * 1.6 + i * 1.3)
      h.alpha = Math.min(1, smooth(Math.min(1, k / 0.25)) * rest + pop * 0.7)
      h.scale.set(0.9 + pop * (calm ? 0.3 : 1.1))
    }
    for (const tg of this.tags) {
      if (!tg.c.visible) continue
      tg.age += dt
      const k = tg.age / 2.2
      if (k >= 1) { tg.c.visible = false; continue }
      tg.c.y = tg.y - (calm ? 0 : 30 * ease(Math.min(1, k * 1.4)))
      tg.c.alpha = k < 0.1 ? k / 0.1 : k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1
      tg.c.scale.set(calm ? 1 : k < 0.1 ? 0.6 + k * 4 : 1)
    }

    // ---- the tree: a flare ripple climbing it, then the star
    const decor = this.ctx.decor
    if (t >= this.chaseAt && this.chaseNote === 0 && this.ornCount) { decor?.chase(); this.chaseNote = 1 }
    if (this.chaseNote > 0 && this.chaseNote <= this.ornCount && t >= this.chaseAt + (this.chaseNote - 1) * 0.16) {
      sfx.note(4 + this.chaseNote, 'ornaments', 0.3)
      this.chaseNote++
    }
    if (decor) decor.festive = Math.min(1, Math.max(decor.festive, t >= this.chaseAt ? (t - this.chaseAt) / 1.5 : 0))
    if (t >= this.starAt) {
      if (this.star === 0) this.ignite()
      this.star = Math.min(1, this.star + dt / 0.6)
      if (!this.cheered && t >= this.starAt + 0.35) { this.cheered = true; sfx.play('cheer', { volume: this.win ? 0.7 : 0.5 }) }
    }
    const st = this.star
    this.aura.visible = st > 0
    if (st > 0) {
      this.aura.alpha = (this.spooky ? 0.22 : 0.3) * ease(st) * (calm ? 1 : 0.9 + 0.1 * Math.sin(t * 1.3))
      const flash = Math.max(0, 1 - (t - this.starAt) / 0.9)
      this.starHalo.visible = true
      this.starHalo.alpha = Math.min(1, 0.75 * ease(st) + flash * 0.6)
      this.starHalo.scale.set(2.6 + flash * 3 + (calm ? 0 : Math.sin(t * 2.2) * 0.15))
      for (let i = 0; i < this.glints.length; i++) {
        const g = this.glints[i]!
        g.visible = true
        g.alpha = 0.7 * ease(st) + flash * 0.3
        g.rotation = i * Math.PI / 2 + (calm ? Math.PI / 4 : t * 0.25)
        g.scale.set(3.4 + flash * 3 + (calm ? 0 : Math.sin(t * 3 + i) * 0.4), 0.09)
      }
    }

    // ---- the sky
    const show = t - this.starAt
    if (show >= 0) {
      if (calm) this.stillSky()
      else {
        if (this.level < 2 && show < 95 && t >= this.nextRocket) {
          this.launch(view)
          const busy = show < 30
          this.nextRocket = t + (this.win ? (busy ? 0.7 + Math.random() : 2.5 + Math.random() * 2) : busy ? 1.6 + Math.random() * 1.6 : 4 + Math.random() * 3)
          if (show < 0.1) { this.nextRocket = t + 0.28 } // an opening volley
          if (show < 0.1 && this.win) { this.launch(view); this.launch(view) }
        }
        const cap = this.level >= 2 ? 6 : this.level >= 1 ? 11 : LANTERNS
        const waveN = this.win ? 10 : 16
        if (t >= this.nextLantern) {
          if (this.loose(view, cap)) this.wave++
          this.nextLantern = t + (this.wave < waveN ? 0.35 + Math.random() * 0.3 : (this.win ? 2.6 : 2) + Math.random() * 1.5)
        }
        if (this.spooky) {
          this.wispAcc += dt * (this.level >= 2 ? 2 : this.level >= 1 ? 4 : 8)
          while (this.wispAcc >= 1) {
            this.wispAcc -= 1
            const x = view.x0 + 80 + Math.random() * (view.x1 - view.x0 - 160)
            this.embers.spawn(x, view.y1 - 200 - Math.random() * 160, (Math.random() - 0.5) * 10, -30 - Math.random() * 30, 4 + Math.random() * 2, 0.45 + Math.random() * 0.4, Math.random() < 0.7 ? p.glow : 0xb48cff, -3, 0.1, 26, false)
          }
        }
      }
    }
    this.updateRockets(dt)
    this.updateLanterns(dt, t)
    for (let i = 0; i < FLASHES; i++) {
      const f = this.flashes[i]!
      if (!f.visible) continue
      const a = this.flashAge[i]! + dt
      this.flashAge[i] = a
      if (a > 0.45) { f.visible = false; continue }
      f.alpha = 0.55 * (1 - a / 0.45)
    }
    this.embers.update(dt)
  }

  /** Roll call: decoration i steps into the light. */
  private call(i: number) {
    const r = this.rolls[i]!
    const p = this.ctx.p
    this.haloAt[i] = this.t
    const h = this.halos[i]!
    h.visible = true
    this.ctx.decor?.illuminate(r.id, mix(0xffffff, p.warm, 0.12))
    sfx.note(i % 15, 'bells', 0.6)
    if (i % 4 === 3) sfx.play('chime', { volume: 0.3, pitch: 1 + (i % 5) * 0.06, at: { x: r.x / S, z: r.y / S } })
    if (!this.calm) {
      const n = this.n(14)
      const col = this.haloCol[i]!
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2, sp = 50 + Math.random() * 60
        this.embers.spawn(r.x, r.y, Math.cos(a) * sp, Math.sin(a) * sp - 30, 1 + Math.random() * 0.4, 0.42, k % 3 ? col : 0xffffff, 70, 1.4, 6, false)
      }
    }
    const tg = this.tags[this.tagNext]!
    this.tagNext = (this.tagNext + 1) % TAGS
    tg.t.text = r.label
    const w = tg.t.width + 18, hh = tg.t.height + 4
    tg.bg.clear().roundRect(-w / 2, -hh / 2, w, hh, hh / 2).fill({ color: r.color, alpha: 0.85 }).stroke({ width: 2, color: 0xffffff, alpha: 0.6 })
    tg.age = 0
    tg.x = r.x; tg.y = r.y - 30
    tg.c.position.set(tg.x, tg.y)
    tg.c.visible = true
    tg.c.alpha = 0
  }

  private ignite() {
    const p = this.ctx.p
    sfx.play('magic', { volume: 0.8 })
    if (this.ctx.decor) this.ctx.decor.festive = 1
    if (this.calm) return
    const n = this.n(48)
    const cols = this.spooky ? this.colsBloom : this.colsFw
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2, sp = 90 + Math.random() * 150
      this.embers.spawn(this.starX, this.starY, Math.cos(a) * sp, Math.sin(a) * sp - 40, 1.3 + Math.random() * 0.7, 0.55, k % 4 === 0 ? 0xffffff : cols[k % cols.length]!, 90, 1.1, 8, !this.spooky && k % 3 === 0)
    }
    this.flash(this.starX, this.starY, this.spooky ? p.glow : p.gold)
  }

  private flash(x: number, y: number, tint: number) {
    const i = this.flashNext
    this.flashNext = (i + 1) % FLASHES
    const f = this.flashes[i]!
    f.position.set(x, y)
    f.tint = tint
    f.visible = true
    f.alpha = 0.55
    this.flashAge[i] = 0
    this.skyLight = Math.min(1, this.skyLight + 0.6)
  }

  // ---------------------------------------------------------------- fireworks / spirit-blooms
  private launch(view: View) {
    const r = this.rockets.find((x) => !x.on)
    if (!r) return
    const vw = view.x1 - view.x0 - 160, vh = view.y1 - view.y0 - 300
    r.x1 = view.x0 + 80 + vw * (0.15 + Math.random() * 0.7)
    r.y1 = view.y0 + 80 + vh * (0.1 + Math.random() * 0.28)
    r.x0 = r.x1 + (Math.random() - 0.5) * 120
    r.y0 = view.y1 - 220
    r.age = 0
    r.T = 1 + Math.random() * 0.35
    r.on = true
    const roll = Math.random()
    // 0 peony, 1 willow, 2 snowflake, 3 heart (wins only); spooky tales: 4 spirit-bloom
    r.kind = this.spooky ? 4 : this.win && roll < 0.18 ? 3 : roll < 0.45 ? 0 : roll < 0.75 ? 1 : 2
    const cols = this.spooky ? this.colsBloom : this.colsFw
    r.col = r.kind === 3 ? 0xff6b7a : cols[Math.floor(Math.random() * cols.length)]!
    r.s.visible = true
    r.s.tint = this.spooky ? mix(r.col, 0xffffff, 0.3) : 0xfff1c8
    r.s.alpha = this.spooky ? 0.7 : 1
    if (!this.spooky) sfx.play('whoosh', { volume: 0.12, pitch: 1.5 + Math.random() * 0.4 })
  }

  private updateRockets(dt: number) {
    for (const r of this.rockets) {
      if (!r.on) continue
      r.age += dt
      const k = Math.min(1, r.age / r.T)
      const e = 1 - (1 - k) * (1 - k)
      const x = r.x0 + (r.x1 - r.x0) * e + (this.spooky ? Math.sin(r.age * 5) * 14 : 0)
      const y = r.y0 + (r.y1 - r.y0) * e
      r.s.position.set(x, y)
      if (Math.random() < (this.level >= 1 ? 0.5 : 1)) this.embers.spawn(x, y + 4, (Math.random() - 0.5) * 14, 20, this.spooky ? 0.9 : 0.5, this.spooky ? 0.4 : 0.28, r.s.tint, 30, 2, this.spooky ? 10 : 0, false)
      if (k >= 1) { r.on = false; r.s.visible = false; this.burst(r, x, y) }
    }
  }

  private burst(r: Rocket, x: number, y: number) {
    const cols = this.spooky ? this.colsBloom : this.colsFw
    const c2 = cols[Math.floor(Math.random() * cols.length)]!
    this.flash(x, y, r.col)
    if (this.spooky) {
      // a slow spirit-bloom: soft, weightless, drifting — no bang, just a hush and a shimmer
      const n = this.n(34)
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + Math.random() * 0.2, sp = 40 + Math.random() * 50
        this.embers.spawn(x, y, Math.cos(a) * sp, Math.sin(a) * sp, 2.4 + Math.random() * 0.8, 0.6, k % 2 ? r.col : c2, -6, 0.6, 22, false)
      }
      sfx.play('chime', { volume: 0.22, pitch: 0.7 + Math.random() * 0.2 })
      return
    }
    sfx.play('pop', { volume: 0.32, pitch: 0.4 + Math.random() * 0.15 })
    if (r.kind === 0) {
      const n = this.n(60)
      for (let k = 0; k < n; k++) {
        const a = Math.random() * Math.PI * 2, sp = 70 + Math.random() * 150
        this.embers.spawn(x, y, Math.cos(a) * sp, Math.sin(a) * sp, 1.5 + Math.random() * 0.6, 0.5, k % 3 ? r.col : c2, 60, 1.3, 0, false)
      }
    } else if (r.kind === 1) {
      // golden willow: long, drooping, crackling trails
      const n = this.n(48)
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2, sp = 90 + Math.random() * 60
        this.embers.spawn(x, y, Math.cos(a) * sp, Math.sin(a) * sp - 20, 2.4 + Math.random() * 0.8, 0.46, k % 4 ? this.ctx.p.gold : 0xfff1c8, 55, 1.6, 0, true)
      }
      sfx.play('tick', { volume: 0.18, pitch: 1.6 })
    } else if (r.kind === 2) {
      // a snowflake: six spokes with little side-branches
      const per = this.level >= 1 ? 4 : 7
      const rot = Math.random() * Math.PI
      for (let arm = 0; arm < 6; arm++) {
        const a = rot + (arm / 6) * Math.PI * 2
        for (let j = 1; j <= per; j++) {
          const sp = 26 * j
          this.embers.spawn(x, y, Math.cos(a) * sp, Math.sin(a) * sp, 1.8, 0.42, j % 2 ? 0xffffff : r.col, 20, 1.5, 0, false)
          if (j === Math.ceil(per * 0.6)) for (const side of [-0.5, 0.5]) this.embers.spawn(x, y, Math.cos(a + side) * sp * 0.75, Math.sin(a + side) * sp * 0.75, 1.8, 0.36, 0xdff4ff, 20, 1.5, 0, false)
        }
      }
    } else {
      // a heart, for a Christmas among friends
      const n = this.n(44)
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2
        const hx = 16 * Math.pow(Math.sin(a), 3)
        const hy = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))
        this.embers.spawn(x, y, hx * 7.5, hy * 7.5, 1.9, 0.5, k % 3 ? r.col : 0xffd6de, 18, 1.4, 0, false)
      }
    }
  }

  // ---------------------------------------------------------------- lanterns / ghost-lights
  private loose(view: View, cap: number): boolean {
    let on = 0
    let free: Lantern | null = null
    for (let i = 0; i < this.lanterns.length; i++) {
      const l = this.lanterns[i]!
      if (l.on) on++
      else if (!free && i < cap) free = l
    }
    if (!free || on >= cap) return false
    const l = free
    l.on = true
    l.x = view.x0 + 100 + Math.random() * (view.x1 - view.x0 - 200)
    l.y = view.y1 - 200 - Math.random() * 120
    l.vy = this.spooky ? -(16 + Math.random() * 12) : -(22 + Math.random() * 16)
    l.sway = this.spooky ? 22 + Math.random() * 16 : 8 + Math.random() * 10
    l.ph = Math.random() * 6.28
    l.age = 0
    l.life = 22 + Math.random() * 8
    l.size = 0.85 + Math.random() * 0.4
    l.body.visible = l.glow.visible = true
    return true
  }

  /** Reduced motion: a still constellation of lanterns / ghost-lights over the plaza. */
  private stillSky() {
    if (this.lanterns[0]!.on) return
    const rnd = mulberry32(2512)
    const n = Math.min(this.level >= 1 ? 8 : 14, this.lanterns.length)
    for (let i = 0; i < n; i++) {
      const l = this.lanterns[i]!
      l.on = true
      l.x = (-11 + (22 * i) / (n - 1) + (rnd() - 0.5) * 1.5) * S
      l.y = (-17 + rnd() * 6 + (i % 2) * 1.5) * S
      l.vy = 0; l.sway = 0; l.ph = 0; l.age = 2; l.life = 1e9; l.size = 0.8 + rnd() * 0.4
      l.body.visible = l.glow.visible = true
    }
  }

  private updateLanterns(dt: number, t: number) {
    for (const l of this.lanterns) {
      if (!l.on) continue
      l.age += dt
      if (l.age >= l.life) { l.on = false; l.body.visible = l.glow.visible = false; continue }
      l.y += l.vy * dt
      // they shrink a touch as they climb away into the night
      const far = 1 - Math.min(0.45, l.age / l.life * 0.45)
      const sw = Math.sin(t * (this.spooky ? 1.1 : 0.6) + l.ph) * l.sway
      const bob = this.spooky ? Math.sin(t * 2.3 + l.ph) * 4 : 0
      const x = l.x + sw, y = l.y + bob
      const fade = Math.min(1, l.age / 1.2) * Math.min(1, (l.life - l.age) / 3)
      const s = l.size * far
      l.body.position.set(x, y)
      l.body.scale.set(s)
      l.body.rotation = this.calm ? 0 : Math.cos(t * 0.6 + l.ph) * (this.spooky ? 0.12 : 0.05)
      l.body.alpha = fade * (this.spooky ? 0.85 : 1)
      l.glow.position.set(x, y + (this.spooky ? 0 : 4))
      l.glow.scale.set(s * (this.spooky ? 1.1 : 0.9) * (this.calm ? 1 : 1 + 0.08 * Math.sin(t * 7 + l.ph)))
      l.glow.alpha = fade * 0.75
    }
  }

  destroy() {
    if (this.ctx.decor) this.ctx.decor.festive = 0
    if (!this.sky.destroyed) this.sky.destroy({ children: true })
    if (!this.wash.destroyed) this.wash.destroy()
    for (const tg of this.tags) if (!tg.c.destroyed) tg.c.destroy({ children: true })
  }
}

// ================================================================== art
function lanternTexture(bk: Baker): Texture {
  return bk.canvas(56, 72, (ctx) => {
    ctx.scale(2, 2)
    // paper body: a rounded trapezoid, glowing from the flame inside
    ctx.beginPath()
    ctx.moveTo(8, 5)
    ctx.lineTo(20, 5)
    ctx.quadraticCurveTo(27, 16, 25, 27)
    ctx.quadraticCurveTo(24, 32, 20, 32)
    ctx.lineTo(8, 32)
    ctx.quadraticCurveTo(4, 32, 3, 27)
    ctx.quadraticCurveTo(1, 16, 8, 5)
    ctx.closePath()
    const g = ctx.createRadialGradient(14, 25, 1, 14, 20, 17)
    g.addColorStop(0, '#fffbe6')
    g.addColorStop(0.35, '#ffd98a')
    g.addColorStop(0.75, '#ff9f4a')
    g.addColorStop(1, '#d9612e')
    ctx.fillStyle = g
    ctx.fill()
    ctx.strokeStyle = 'rgba(122,52,20,0.7)'
    ctx.lineWidth = 1
    ctx.stroke()
    // ribs
    ctx.strokeStyle = 'rgba(170,80,30,0.35)'
    for (const x of [10, 14, 18]) { ctx.beginPath(); ctx.moveTo(x, 6); ctx.lineTo(x + (x - 14) * 0.35, 31); ctx.stroke() }
    // rim + the flame showing through the open bottom
    ctx.fillStyle = '#7a3a1e'
    ctx.fillRect(8, 3, 12, 3)
    ctx.fillStyle = '#fff6d8'
    ctx.beginPath(); ctx.ellipse(14, 32, 5, 1.6, 0, 0, Math.PI * 2); ctx.fill()
  })
}

function ghostTexture(bk: Baker): Texture {
  return bk.canvas(64, 76, (ctx) => {
    ctx.scale(2, 2)
    // a soft little sheet-ghost: round head, wavy hem, two shy eyes and rosy cheeks
    ctx.beginPath()
    ctx.moveTo(4, 20)
    ctx.arc(16, 17, 12, Math.PI, 0)
    ctx.lineTo(28, 31)
    for (let i = 0; i < 4; i++) {
      const x0 = 28 - i * 6
      ctx.quadraticCurveTo(x0 - 1.5, 36, x0 - 3, 33)
      ctx.quadraticCurveTo(x0 - 4.5, 30, x0 - 6, 33)
    }
    ctx.lineTo(4, 20)
    ctx.closePath()
    const g = ctx.createRadialGradient(16, 16, 2, 16, 20, 18)
    g.addColorStop(0, 'rgba(255,255,255,1)')
    g.addColorStop(0.7, 'rgba(244,240,255,0.92)')
    g.addColorStop(1, 'rgba(220,210,255,0.6)')
    ctx.fillStyle = g
    ctx.fill()
    ctx.fillStyle = '#2a2350'
    ctx.beginPath(); ctx.ellipse(12, 18, 1.8, 2.6, 0, 0, Math.PI * 2); ctx.fill()
    ctx.beginPath(); ctx.ellipse(20, 18, 1.8, 2.6, 0, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = 'rgba(255,150,190,0.55)'
    ctx.beginPath(); ctx.ellipse(9, 22.5, 2, 1.2, 0, 0, Math.PI * 2); ctx.fill()
    ctx.beginPath(); ctx.ellipse(23, 22.5, 2, 1.2, 0, 0, Math.PI * 2); ctx.fill()
    ctx.strokeStyle = '#2a2350'
    ctx.lineWidth = 1
    ctx.beginPath(); ctx.arc(16, 22, 2, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke()
  })
}
