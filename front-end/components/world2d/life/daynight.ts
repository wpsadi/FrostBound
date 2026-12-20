/**
 * Frostbound 2D — slow day/night swell. One full-screen NORMAL-blend quad (no screen/add overdraw,
 * so it can't white out) whose tint + alpha follow a shared wall-clock cycle: every player in the
 * room sees the same hour. Dusk warms, night cools to indigo, dawn blushes. Spooky tales stay
 * moodier. Quality >=2 drops it; reduced motion keeps it but updates at 1 Hz (a fade, never a move).
 */
import { Sprite, Texture, type Container } from 'pixi.js'
import { mix } from '../palette'

const PERIOD = 12 * 60 * 1000
/** [phase 0..1, colour, alpha] — phase 0 = noon */
const KEYS: [number, number, number][] = [
  [0, 0xffffff, 0], [0.3, 0xffffff, 0], [0.4, 0xff9a5a, 0.1], [0.5, 0x2a3a82, 0.2], [0.7, 0x1c2a6a, 0.24],
  [0.88, 0xd488a8, 0.1], [0.95, 0xffe0b0, 0.03], [1, 0xffffff, 0],
]

export class DayNight {
  private s = new Sprite(Texture.WHITE)
  calm = false
  private level = 0
  private acc = 9
  constructor(screen: Container, private dark: boolean) {
    this.s.eventMode = 'none'
    this.s.visible = false
    screen.addChild(this.s)
  }
  quality(l: number) { this.level = l; if (l >= 2) this.s.visible = false }
  /** phase 0..1 of the shared cycle (exposed for ambience tweaks) */
  static phase(now = Date.now()) { return (now % PERIOD) / PERIOD }
  update(dt: number, W: number, H: number) {
    if (this.level >= 2) return
    this.acc += dt
    if (this.acc < (this.calm ? 1 : 0.25)) return
    this.acc = 0
    const p = DayNight.phase()
    let i = 1
    while (i < KEYS.length - 1 && KEYS[i]![0] < p) i++
    const a = KEYS[i - 1]!, b = KEYS[i]!
    const k = (p - a[0]) / (b[0] - a[0] || 1)
    const alpha = (a[2] + (b[2] - a[2]) * k) * (this.dark ? 0.8 : 1) * (this.calm ? 0.6 : 1)
    this.s.visible = alpha > 0.008
    if (!this.s.visible) return
    this.s.width = W; this.s.height = H
    this.s.tint = mix(a[1], b[1], k)
    this.s.alpha = alpha
  }
  destroy() { this.s.destroy() }
}
