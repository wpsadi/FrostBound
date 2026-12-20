/**
 * Voice-chat speaking indicators in the village: while someone talks, a soft ring of light breathes at
 * their feet and little sound-wave arcs ripple out beside their head. Driven by the smoothed level from
 * lib/voice (voiceLevel) — attack/decay smoothing there, a second gentle ease here, so it never flickers.
 *
 * The engine calls `rings.update(dt, chars, t)` once per frame with { user → {x, z, visible} } lookups.
 * `setSpeaking(user, level)` overrides the level (tests / previews).
 */
import { Container, Graphics, Sprite, type Texture } from 'pixi.js'
import { voiceLevel } from '@/lib/voice/store'
import { S } from './palette'

type Ring = { root: Container; floor: Graphics; waves: Graphics; glow: Sprite | null; v: number; phase: number }

export type SpeakTarget = { x: number; z: number; visible: boolean }

export class SpeakRings {
  private rings = new Map<string, Ring>()
  private manual = new Map<string, number>()

  constructor(private parent: Container, private lights: Container | null, private glowTex: Texture | null, private color: number, private head = 46) {}

  setSpeaking(user: string, level: number) {
    if (level > 0) this.manual.set(user, Math.min(1, level))
    else this.manual.delete(user)
  }

  setColor(c: number) { this.color = c }

  update(dt: number, t: number, at: (user: string) => SpeakTarget | null, users: Iterable<string>) {
    for (const u of users) {
      const raw = Math.max(voiceLevel(u), this.manual.get(u) ?? 0)
      let r = this.rings.get(u)
      if (!r) {
        if (raw < 0.03) continue
        r = this.make()
        this.rings.set(u, r)
      }
      r.v += (raw - r.v) * (1 - Math.exp(-dt * (raw > r.v ? 14 : 5)))
    }
    for (const [u, r] of this.rings) {
      const p = at(u)
      if (!p || (r.v < 0.015 && voiceLevel(u) < 0.01 && !this.manual.has(u))) { this.drop(u, r); continue }
      r.root.visible = p.visible
      if (r.glow) r.glow.visible = p.visible
      if (!p.visible) continue
      const px = p.x * S, py = p.z * S
      r.root.position.set(px, py)
      r.root.zIndex = py - 0.5
      r.phase += dt * (2.2 + r.v * 3)
      const v = r.v
      // the floor ring: a flattened ellipse that swells with the voice
      const f = r.floor
      f.clear()
      const rx = 17 + v * 9 + Math.sin(t * 9) * v * 1.2
      f.ellipse(0, 2, rx, rx * 0.42).stroke({ width: 2.2 + v * 1.6, color: this.color, alpha: 0.35 + v * 0.55 })
      f.ellipse(0, 2, rx + 5, (rx + 5) * 0.42).stroke({ width: 1.2, color: this.color, alpha: 0.12 + v * 0.3 })
      // sound-waves: three arcs on each side of the head, rippling outward
      const w = r.waves
      w.clear()
      for (let i = 0; i < 3; i++) {
        const k = (r.phase + i / 3) % 1
        const rad = 9 + k * 13
        const a = (1 - k) * Math.min(1, v * 1.8) * 0.9
        if (a < 0.03) continue
        w.arc(0, -this.head, rad, -0.55, 0.55).stroke({ width: 1.8, color: this.color, alpha: a, cap: 'round' })
        w.arc(0, -this.head, rad, Math.PI - 0.55, Math.PI + 0.55).stroke({ width: 1.8, color: this.color, alpha: a, cap: 'round' })
      }
      if (r.glow) {
        r.glow.position.set(px, py + 2)
        r.glow.alpha = 0.15 + v * 0.55
        r.glow.scale.set(0.8 + v * 0.5, (0.8 + v * 0.5) * 0.42)
      }
    }
  }

  private make(): Ring {
    const root = new Container()
    const floor = new Graphics()
    const waves = new Graphics()
    root.addChild(floor, waves)
    root.eventMode = 'none'
    this.parent.addChild(root)
    let glow: Sprite | null = null
    if (this.lights && this.glowTex) {
      glow = new Sprite(this.glowTex)
      glow.anchor.set(0.5)
      glow.blendMode = 'add'
      glow.tint = this.color
      glow.alpha = 0
      this.lights.addChild(glow)
    }
    return { root, floor, waves, glow, v: 0, phase: Math.random() }
  }

  private drop(u: string, r: Ring) {
    r.root.destroy({ children: true })
    r.glow?.destroy()
    this.rings.delete(u)
  }

  destroy() {
    for (const [u, r] of this.rings) this.drop(u, r)
    this.manual.clear()
  }
}
