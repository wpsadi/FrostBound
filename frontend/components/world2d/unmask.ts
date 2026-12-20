/**
 * World hook for the Trickster unmask: the unmasked avatar spins on the spot, a paper mask pops off its
 * head in an arc, and confetti bursts around it. Driven by useCeremony.unmask (set by ceremony/Unmask.tsx).
 * The engine calls update() every frame with the avatar's container + a confetti spawner.
 */
import { textRes } from './textres'
import { Text, type Container } from 'pixi.js'

type Spawn = (x: number, y: number, vx: number, vy: number, tint: number) => void
const CONFETTI = [0xff6f7d, 0xffd166, 0x6fd3a8, 0x8fb6ff, 0xffffff, 0xc59bff]

export class UnmaskFx {
  private seen = 0
  private t = -1
  private root: Container | null = null
  private mask: Text | null = null
  private mx = 0
  private my = 0

  /** returns true while the effect is running */
  update(dt: number, req: { u: string; at: number } | null, find: (u: string) => Container | null, spawn: Spawn, reduced: boolean): boolean {
    if (req && req.at !== this.seen) {
      this.seen = req.at
      this.stop()
      const root = find(req.u)
      if (root && Date.now() - req.at < 10_000) {
        this.root = root
        this.t = 0
        if (root.parent) {
          const m = new Text({ text: '🎭', style: { fontSize: 40 }, resolution: textRes() })
          m.anchor.set(0.5)
          this.mx = root.x; this.my = root.y - 70
          m.position.set(this.mx, this.my)
          root.parent.addChild(m)
          this.mask = m
        }
        for (let i = 0; i < 40; i++) {
          const a = (i / 40) * Math.PI * 2, sp = 110 + Math.random() * 160
          spawn(root.x, root.y - 60, Math.cos(a) * sp, Math.sin(a) * sp - 120, CONFETTI[i % CONFETTI.length]!)
        }
      }
    }
    if (this.t < 0 || !this.root) return false
    this.t += dt
    const T = this.t
    // spin: 3 full turns easing out over 1.6 s (scale.x through cos fakes a turn in 2D)
    const k = Math.min(1, T / 1.6)
    this.root.scale.x = reduced ? 1 : Math.cos((1 - (1 - k) ** 3) * Math.PI * 6)
    if (this.mask) {
      // the mask pops off: up and away with a twirl, then fades
      const m = this.mask
      m.position.set(this.root.x + T * 120, this.my - (T * 260 - T * T * 260) + (this.root.y - 70 - this.my))
      m.rotation = T * 5
      m.alpha = Math.max(0, 1 - Math.max(0, T - 0.8) / 0.8)
    }
    if (T > 1.7) this.stop()
    return true
  }

  stop() {
    if (this.root && !this.root.destroyed) this.root.scale.x = 1
    this.root = null
    this.t = -1
    if (this.mask) { this.mask.destroy(); this.mask = null }
  }
}
