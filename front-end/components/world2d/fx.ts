/**
 * Frostbound 2D — pooled particles (fixed-size, allocation-free per frame):
 * smoke / steam / breath puffs, embers / magic sparks / bursts, footprints, parallax snowfall.
 */
import { Container, Sprite, type Texture } from 'pixi.js'

type P = { s: Sprite; x: number; y: number; vx: number; vy: number; life: number; max: number; s0: number; s1: number; a0: number; grav: number; wob: number; ph: number }

export class Particles {
  private items: P[] = []
  private next = 0
  constructor(layer: Container, tex: Texture, cap: number, additive: boolean) {
    for (let i = 0; i < cap; i++) {
      const s = new Sprite(tex)
      s.anchor.set(0.5)
      s.visible = false
      if (additive) s.blendMode = 'add'
      layer.addChild(s)
      this.items.push({ s, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 0, s0: 1, s1: 1, a0: 1, grav: 0, wob: 0, ph: 0 })
    }
  }
  spawn(x: number, y: number, o: { vx?: number; vy?: number; life: number; s0: number; s1: number; a0?: number; tint?: number; grav?: number; wob?: number }) {
    const p = this.items[this.next]!
    this.next = (this.next + 1) % this.items.length
    p.x = x; p.y = y; p.vx = o.vx ?? 0; p.vy = o.vy ?? 0; p.life = 0; p.max = o.life
    p.s0 = o.s0; p.s1 = o.s1; p.a0 = o.a0 ?? 1; p.grav = o.grav ?? 0; p.wob = o.wob ?? 0; p.ph = Math.random() * 6.28
    p.s.tint = o.tint ?? 0xffffff
    p.s.visible = true
    p.s.position.set(x, y)
    p.s.scale.set(o.s0)
    p.s.alpha = p.a0
  }
  update(dt: number, wind: number) {
    for (const p of this.items) {
      if (!p.s.visible) continue
      p.life += dt
      if (p.life >= p.max) { p.s.visible = false; continue }
      const k = p.life / p.max
      p.vy += p.grav * dt
      // the sway widens as a puff ages, so chimney smoke curls lazily instead of rising in a column
      p.x += (p.vx + wind) * dt + Math.sin(p.ph + p.life * 3) * p.wob * (0.5 + k) * dt
      p.y += p.vy * dt
      p.s.position.set(p.x, p.y)
      p.s.scale.set(p.s0 + (p.s1 - p.s0) * k)
      p.s.alpha = p.a0 * (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85)
    }
  }
  clear() { for (const p of this.items) p.s.visible = false }
}

/** Footprints that slowly fill back in with snow. */
export class Footprints {
  private items: { s: Sprite; t: number }[] = []
  private next = 0
  constructor(layer: Container, tex: Texture, ax: number, ay: number, cap = 200) {
    for (let i = 0; i < cap; i++) {
      const s = new Sprite(tex)
      s.anchor.set(ax, ay)
      s.visible = false
      layer.addChild(s)
      this.items.push({ s, t: 0 })
    }
  }
  stamp(x: number, y: number, rot: number) {
    const f = this.items[this.next]!
    this.next = (this.next + 1) % this.items.length
    f.t = 0
    f.s.visible = true
    f.s.position.set(x, y)
    f.s.rotation = rot
    f.s.alpha = 0.75
  }
  /** @param fill how fast fresh snow fills the prints back in (blizzard ≈ 2.5, still air ≈ 0.8) */
  update(dt: number, fill = 1) {
    for (const f of this.items) {
      if (!f.s.visible) continue
      f.t += dt * fill
      if (f.t > 7) { f.s.visible = false; continue }
      f.s.alpha = 0.75 * (1 - f.t / 7)
    }
  }
}

/** Screen-space snowfall in two parallax depths, wrapped around the viewport. */
export class Snowfall {
  private flakes: { s: Sprite; x: number; y: number; depth: number; speed: number; ph: number; size: number }[] = []
  constructor(layer: Container, tex: Texture, cap = 360) {
    for (let i = 0; i < cap; i++) {
      const s = new Sprite(tex)
      s.anchor.set(0.5)
      const depth = i % 4 === 0 ? 1.4 : 0.45 + Math.random() * 0.5
      layer.addChild(s)
      this.flakes.push({ s, x: Math.random() * 2000, y: Math.random() * 1200, depth, speed: 30 + Math.random() * 40, ph: Math.random() * 6.28, size: 0.22 + Math.random() * 0.3 })
    }
  }
  update(dt: number, t: number, w: number, h: number, camDx: number, camDy: number, intensity: number, wind: number, tint: number) {
    const active = Math.min(this.flakes.length, Math.round(110 * intensity))
    for (let i = 0; i < this.flakes.length; i++) {
      const f = this.flakes[i]!
      if (i >= active) { f.s.visible = false; continue }
      f.s.visible = true
      f.y += f.speed * f.depth * dt * (0.8 + intensity * 0.25) - camDy * f.depth
      f.x += (Math.sin(t * 0.9 + f.ph) * 14 + wind * 40) * f.depth * dt - camDx * f.depth
      if (f.y > h + 10) { f.y -= h + 20; f.x = Math.random() * w }
      if (f.y < -10) f.y += h + 20
      if (f.x > w + 10) f.x -= w + 20
      if (f.x < -10) f.x += w + 20
      f.s.position.set(f.x, f.y)
      f.s.scale.set(f.size * f.depth * 1.6)
      f.s.alpha = f.depth > 1 ? 0.95 : 0.55 + f.depth * 0.3
      f.s.tint = tint
    }
  }
}
