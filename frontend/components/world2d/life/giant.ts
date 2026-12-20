/**
 * Frostbound 2D — the Giant Snowman of the "All vs the Giant" Snowball Frolic (server: backend/src/game/frolic.ts).
 * A big papercut snowman stands in the plaza while a giant round runs. Snowballs that reach its hit-circle
 * make it wobble + splat + sparkle (the thrower's client reports the hit, the server counts it), it visibly
 * melts a little as HP drops (hat slips, cocoa-coloured puddle widens) and, when the friends win, it melts
 * into a steaming puddle of cocoa with a marshmallow. If the round just times out it chuckles and waves bye.
 * Cosy: nobody is hurt. Reduced motion (`calm`): no wobble/shake, melt is a plain fade.
 */
import { Container, Graphics, Sprite, Text } from 'pixi.js'
import { sprite, type Baked, type Baker } from '../art'
import { S, mix, type Pal } from '../palette'
import type { Particles } from '../fx'
import { useFrolic } from '@/lib/frolic'
import { sfx } from '@/lib/audio/sfx'
import { tNow } from '@/lib/i18n/client'

/** world position (plaza, between two spawn spots, clear of the tree and stations) */
export const GIANT_POS: [number, number] = [-4.5, -7.8]
const BODY_H = 188 // px of the baked art, feet to crown
const HAT_Y = -176
const BAR_W = 128

type Env = { actors: Container; decal: Container; ui: Container; bk: Baker; p: Pal; puffs: Particles | null; sparks: Particles | null }
type Phase = 'idle' | 'melt' | 'bye' | 'gone'

const ol = (p: Pal, w = 2.5) => ({ width: w, color: p.outline, alpha: 0.9, join: 'round' as const, cap: 'round' as const })

function makeGiantArt(bk: Baker, p: Pal): { body: Baked; hat: Baked } {
  const dark = p.theme === 'dark'
  const g = new Graphics()
  g.ellipse(6, 2, 62, 11).fill({ color: p.shadow, alpha: 0.22 })
  // twig arms behind the balls
  g.moveTo(-34, -112).lineTo(-78, -140).moveTo(-62, -132).lineTo(-70, -156).moveTo(-62, -132).lineTo(-84, -128)
  g.moveTo(34, -112).lineTo(76, -128).moveTo(60, -124).lineTo(74, -150).moveTo(60, -124).lineTo(84, -118).stroke({ width: 4.5, color: p.woodDark, cap: 'round', join: 'round' })
  g.circle(0, -42, 44).fill(p.snow).stroke(ol(p))
  g.circle(0, -108, 33).fill(p.snow).stroke(ol(p))
  g.circle(0, -154, 24).fill(p.snow).stroke(ol(p))
  // shading crescents (snowShade) + a few snow dimples
  g.arc(0, -42, 38, -0.2, 1.3).stroke({ width: 7, color: p.snowShade, alpha: 0.55, cap: 'round' })
  g.arc(0, -108, 28, -0.2, 1.3).stroke({ width: 6, color: p.snowShade, alpha: 0.55, cap: 'round' })
  for (const [x, y] of [[14, -30], [24, -50], [-20, -22]] as const) g.circle(x, y, 2.4).fill({ color: p.snowShade, alpha: 0.7 })
  // coal buttons + scarf
  for (const y of [-52, -38, -24]) g.circle(0, y, 3.6).fill(p.iron)
  g.roundRect(-30, -140, 60, 11, 5).fill(dark ? p.accent : p.red).stroke(ol(p, 2))
  g.poly([8, -132, 24, -132, 28, -98, 14, -98], true).fill(dark ? p.accent : p.red).stroke(ol(p, 2))
  g.rect(10, -122, 14, 3).fill({ color: p.cream, alpha: 0.85 }); g.rect(11, -112, 14, 3).fill({ color: p.cream, alpha: 0.85 })
  // face: happy eyes (glowing when spooky), carrot nose, big grin of coals
  const eye = dark ? p.glow : p.iron
  g.circle(-9, -160, 3.4).fill(eye); g.circle(9, -160, 3.4).fill(eye)
  if (dark) { g.circle(-9, -160, 6.5).fill({ color: p.glow, alpha: 0.25 }); g.circle(9, -160, 6.5).fill({ color: p.glow, alpha: 0.25 }) }
  g.poly([0, -156, 20, -152, 0, -148], true).fill(0xf08a2e).stroke(ol(p, 1.6))
  for (let i = 0; i < 5; i++) { const a = -0.15 + (i / 4) * (Math.PI + 0.3); g.circle(Math.cos(a) * 12, -145 + Math.sin(a) * 6 + 1, 1.7).fill(p.iron) }
  // rosy cheeks
  g.circle(-15, -151, 4).fill({ color: p.red, alpha: 0.22 }); g.circle(15, -151, 4).fill({ color: p.red, alpha: 0.22 })
  const body = bk.bake(g, 2)

  const h = new Graphics()
  h.ellipse(0, 0, 32, 8).fill(p.iron).stroke(ol(p, 2))
  h.roundRect(-20, -30, 40, 30, 5).fill(p.iron).stroke(ol(p, 2))
  h.rect(-20, -9, 40, 6).fill(dark ? p.accent : p.red)
  if (dark) h.circle(0, -9, 3).fill(p.glow)
  else { h.circle(14, -9, 3).fill(p.gold); h.circle(-14, -9, 2.2).fill(p.green) } // holly berry + leaf
  return { body, hat: bk.bake(h, 2) }
}

type Fleck = { g: Graphics; life: number; max: number; vy: number }

export class Giant {
  private root = new Container()
  private body: Sprite
  private hat: Sprite
  private puddle = new Graphics()
  private bar = new Graphics()
  private tag: Text
  private bubble: Text
  private flecks: Fleck[] = []
  private phase: Phase = 'gone'
  private id = ''
  private hp = 1
  private max = 1
  private shown = 1 // smoothed hp ratio
  private lastHp = -1
  private wob = 0
  private wobT = 0
  private born = 0
  private t = 0
  private phaseT = 0
  private puddleR = -1
  private barKey = ''
  private steam = 0
  private drip = 0
  private lastLocalHit = -9
  private won = false
  private meltFrom = 0.42
  private waitRes = 0
  calm = false

  constructor(private readonly e: Env) {
    const art = makeGiantArt(e.bk, e.p)
    this.body = sprite(art.body); this.body.anchor.set(art.body.ax, art.body.ay)
    this.hat = sprite(art.hat)
    this.hat.position.set(0, HAT_Y)
    this.root.addChild(this.body, this.hat)
    this.root.position.set(GIANT_POS[0] * S, GIANT_POS[1] * S)
    this.root.zIndex = GIANT_POS[1] * S
    this.root.visible = false
    this.puddle.position.set(GIANT_POS[0] * S, GIANT_POS[1] * S)
    this.puddle.visible = false
    const st = { fontFamily: 'system-ui, sans-serif', fontSize: 13, fontWeight: '700' as const, fill: 0xffffff, stroke: { color: mix(e.p.outline, 0x10142a, 0.4), width: 4 } }
    this.tag = new Text({ text: '⛄ ' + tNow('frolic.giantName'), style: st }); this.tag.anchor.set(0.5, 1); this.tag.resolution = 2
    this.bubble = new Text({ text: '', style: { ...st, fontSize: 15 } }); this.bubble.anchor.set(0.5, 1); this.bubble.visible = false
    this.bar.position.set(GIANT_POS[0] * S, GIANT_POS[1] * S - BODY_H - 22)
    this.tag.position.set(GIANT_POS[0] * S, GIANT_POS[1] * S - BODY_H - 30)
    this.tag.visible = this.bar.visible = false
    e.actors.addChild(this.root)
    e.decal.addChild(this.puddle)
    e.ui.addChild(this.bar, this.tag, this.bubble)
  }

  get active() { return this.phase === 'idle' }
  private get s() { return 0.42 + 0.58 * Math.pow(Math.max(0, Math.min(1, this.shown)), 0.8) }

  /** Does a ball at world (x, y height, z) touch the giant? Fixed-ish circle that shrinks as it melts. */
  hits(x: number, z: number, y: number): boolean {
    if (this.phase !== 'idle' || this.t - this.born < 0.5) return false
    const r = 0.95 + 0.85 * this.s
    return Math.hypot(x - GIANT_POS[0], z - GIANT_POS[1]) < r && y < 4.3 * this.s + 0.4
  }

  /** A snowball landed (mine or a friend's): wobble, splat, sparkles. `local` hits skip the HP-change flourish. */
  splat(x: number, y: number, z: number, local: boolean) {
    const { puffs, sparks, p } = this.e
    if (local) this.lastLocalHit = this.t
    this.wob = Math.min(0.22, this.wob + (this.calm ? 0.02 : 0.12)); this.wobT = 0
    const px = x * S, py = (z - y) * S
    for (let i = 0; i < 10; i++) puffs?.spawn(px, py, { vx: (Math.random() - 0.5) * 140, vy: -20 - Math.random() * 70, grav: 170, life: 0.7, s0: 0.28, s1: 0.08, a0: 0.95 })
    const n = this.calm ? 3 : 9
    for (let i = 0; i < n; i++) sparks?.spawn(px, py, { vx: (Math.random() - 0.5) * 150, vy: -50 - Math.random() * 90, grav: 150, life: 0.9, s0: 0.35, s1: 0.06, tint: i % 2 ? p.gold : p.glow })
    // a lump of snow stuck on its coat, slowly sliding off
    if (this.flecks.length < 9) {
      const g = new Graphics()
      const lx = (x - GIANT_POS[0]) * S, ly = (z - y - GIANT_POS[1]) * S
      g.ellipse(0, 0, 7 + Math.random() * 4, 5 + Math.random() * 3).fill({ color: p.snow, alpha: 0.98 }).stroke({ width: 1.5, color: p.outline, alpha: 0.5 })
      g.position.set(Math.max(-40, Math.min(40, lx)), Math.max(-BODY_H + 20, Math.min(-14, ly)))
      this.root.addChild(g)
      this.flecks.push({ g, life: 0, max: 1.6 + Math.random() * 0.6, vy: 14 })
    }
  }

  private say(text: string, secs: number) { this.bubble.text = text; this.bubble.visible = true; this.bubble.alpha = 1; this.bubbleLeft = secs }
  private bubbleLeft = 0

  private begin(f: { id: string; giant?: { hp: number; max: number } }) {
    this.id = f.id; this.phase = 'idle'; this.phaseT = 0; this.t = 0; this.born = 0
    this.hp = f.giant?.hp ?? 1; this.max = f.giant?.max ?? 1; this.shown = this.hp / this.max; this.lastHp = this.hp
    this.won = false; this.wob = 0; this.waitRes = 0; this.puddleR = -1; this.barKey = ''
    this.root.visible = true; this.root.alpha = 1; this.root.scale.set(this.calm ? this.s : 0.01)
    this.hat.position.set(0, HAT_Y); this.hat.rotation = 0; this.hat.alpha = 1
    this.puddle.visible = false; this.puddle.alpha = 1
    this.tag.visible = this.bar.visible = true; this.tag.alpha = this.bar.alpha = 1
    this.bubble.visible = false
    sfx.play('bell', { volume: 0.35 })
    this.sparkleRing(this.calm ? 6 : 22)
  }

  private sparkleRing(n: number) {
    const { sparks, p } = this.e
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2
      sparks?.spawn(GIANT_POS[0] * S + Math.cos(a) * 50, GIANT_POS[1] * S - 70 + Math.sin(a) * 24, { vx: Math.cos(a) * 50, vy: -50 - Math.random() * 40, grav: 90, life: 1.2, s0: 0.4, s1: 0.06, tint: i % 2 ? p.gold : p.glow })
    }
  }

  update(dt: number) {
    const fs = useFrolic.getState()
    const f = fs.f
    this.t += dt; this.phaseT += dt
    if (f && f.mode === 'giant' && f.giant) {
      if (this.phase !== 'idle' || this.id !== f.id) this.begin(f)
      if (f.giant.hp < this.lastHp) { // friends' hits arrive as state (4/s); give a soft wobble if I did not see the ball
        if (this.t - this.lastLocalHit > 0.4) { this.wob = Math.min(0.22, this.wob + (this.calm ? 0.01 : 0.06)); this.wobT = 0 }
        if (this.t - this.lastLocalHit > 0.4 && !this.calm) this.e.sparks?.spawn(GIANT_POS[0] * S + (Math.random() - 0.5) * 60, GIANT_POS[1] * S - 60 - Math.random() * 90, { vx: 0, vy: -40, grav: 60, life: 0.8, s0: 0.3, s1: 0.05, tint: this.e.p.glow })
        if (f.giant.hp / this.max < 0.5 && this.lastHp / this.max >= 0.5) { this.say(tNow('frolic.giantHalf'), 2.4); sfx.play('pop', { volume: 0.4, pitch: 0.8 }) }
        else if (f.giant.hp / this.max < 0.2 && this.lastHp / this.max >= 0.2) { this.say(tNow('frolic.giantLow'), 2.4); sfx.play('pop', { volume: 0.4, pitch: 0.7 }) }
      }
      this.hp = f.giant.hp; this.lastHp = f.giant.hp
    } else if (this.phase === 'idle') {
      // the round just ended: wait a beat for the result so we know whether it melted or merely chuckled
      const r = fs.result
      if (r && r.id === this.id) this.endRound(r.winner === 'all')
      else if ((this.waitRes += dt) > 0.7) this.endRound(this.hp <= Math.max(2, this.max * 0.04))
    }
    if (this.phase === 'gone') return

    // --- animate
    const k = Math.min(1, dt * (this.calm ? 3 : 6))
    if (this.phase === 'idle') this.shown += (this.hp / this.max - this.shown) * k
    const ease = (x: number) => x * x * (3 - 2 * x)
    const sc = this.phase === 'melt' ? this.meltFrom * (0.05 + 0.95 * ease(Math.max(0, 1 - this.phaseT / 3.4)))
      : this.phase === 'bye' ? this.s : this.s
    const age = this.t - this.born
    const pop = this.phase !== 'idle' || this.calm ? 1 : age < 0.6 ? 1 - Math.pow(1 - age / 0.6, 3) + Math.sin(age * 14) * 0.06 * (1 - age / 0.6) : 1
    this.wobT += dt
    const w = this.calm ? 0 : this.wob * Math.exp(-this.wobT * 3.2) * Math.sin(this.wobT * 17)
    const breathe = this.calm ? 0 : Math.sin(this.t * 1.7) * 0.012
    let sx = sc * pop * (1 + w + breathe), sy = sc * pop * (1 - w * 0.8 - breathe)
    if (this.phase === 'melt') { const m = Math.min(1, this.phaseT / 3.4); sx *= 1 + 0.25 * Math.sin(m * Math.PI); sy *= 1 - 0.15 * Math.sin(m * Math.PI) }
    this.root.scale.set(sx, sy)
    this.root.rotation = w * 0.35
    if (this.calm && this.phase === 'idle' && this.wob > 0) this.wob = Math.max(0, this.wob - dt)

    // hat: sits on the crown, tilts as the giant melts, slides off the puddle at the end
    const ratio = this.phase === 'melt' ? Math.max(0, 0.2 - this.phaseT * 0.1) : this.shown
    const hatTilt = ratio < 0.35 ? (0.35 - ratio) * 1.4 : 0
    this.hat.rotation = this.calm ? 0 : hatTilt + w * 0.5
    this.hat.x = ratio < 0.25 ? (0.25 - ratio) * 70 : 0
    this.hat.y = HAT_Y + (ratio < 0.2 ? (0.2 - ratio) * 40 : 0)

    // snow lumps slide off
    for (let i = this.flecks.length - 1; i >= 0; i--) {
      const fl = this.flecks[i]!
      fl.life += dt
      fl.g.y += fl.vy * dt; fl.vy += 40 * dt
      fl.g.alpha = Math.max(0, 1 - Math.max(0, fl.life - fl.max * 0.5) / (fl.max * 0.5))
      if (fl.life >= fl.max) { fl.g.destroy(); this.flecks.splice(i, 1) }
    }

    // melt drips (happy, tiny) once it has lost a bit
    if (this.phase === 'idle' && ratio < 0.8 && !this.calm && (this.drip -= dt) < 0) {
      this.drip = 0.5 + ratio * 1.2
      this.e.puffs?.spawn(GIANT_POS[0] * S + (Math.random() - 0.5) * 70 * sc, GIANT_POS[1] * S - 10, { vx: 0, vy: 20, grav: 120, life: 0.5, s0: 0.12, s1: 0.05, a0: 0.7, tint: this.e.p.ice })
    }

    this.drawPuddle(ratio)
    this.drawBar()
    this.updateText(dt, sc)

    if (this.phase === 'melt') this.updateMelt(dt)
    else if (this.phase === 'bye') this.updateBye(dt)
  }

  private endRound(won: boolean) {
    this.won = won
    this.meltFrom = this.s
    this.bar.visible = this.tag.visible = false
    this.phaseT = 0
    if (won) {
      this.phase = 'melt'
      this.say(tNow('frolic.giantMelt'), 3.2)
      sfx.play('bell', { volume: 0.4, pitch: 1.2 })
      sfx.cheer('small', { volume: 0.5 })
      this.sparkleRing(this.calm ? 8 : 30)
    } else {
      this.phase = 'bye'
      this.say(tNow('frolic.giantBye'), 2.4)
    }
  }

  private updateMelt(dt: number) {
    const { puffs, sparks, p } = this.e
    const m = Math.min(1, this.phaseT / 3.4)
    if (!this.calm && (this.steam -= dt) < 0) {
      this.steam = 0.07
      puffs?.spawn(GIANT_POS[0] * S + (Math.random() - 0.5) * 80 * (1 - m * 0.4), GIANT_POS[1] * S - 20 - Math.random() * 60 * (1 - m), { vx: (Math.random() - 0.5) * 14, vy: -30 - Math.random() * 25, grav: -8, life: 1.6, s0: 0.2, s1: 0.65, a0: 0.5, tint: p.cream, wob: 10 })
      if (Math.random() < 0.3) sparks?.spawn(GIANT_POS[0] * S + (Math.random() - 0.5) * 100, GIANT_POS[1] * S - 30, { vx: (Math.random() - 0.5) * 40, vy: -60 - Math.random() * 50, grav: 60, life: 1.2, s0: 0.35, s1: 0.05, tint: p.gold })
    }
    // the body is gone by ~80%: fade the last bit, the puddle (+ hat + marshmallow) stays
    this.root.alpha = this.calm ? Math.max(0, 1 - this.phaseT / 2) : m < 0.7 ? 1 : Math.max(0, 1 - (m - 0.7) / 0.3)
    this.body.alpha = this.root.alpha
    this.hat.alpha = 1
    if (this.phaseT > 3.4 + 6) { this.puddle.alpha = Math.max(0, 1 - (this.phaseT - 9.4) / 1.6) }
    if (this.phaseT > 11) this.finish()
  }

  private updateBye(dt: number) {
    // a happy chuckle-wobble and a slow fade; nothing is lost, it just goes home for cocoa
    if (!this.calm && this.phaseT < 1.2) { this.wob = 0.1; this.wobT = this.phaseT * 0.3 }
    const a = Math.max(0, 1 - Math.max(0, this.phaseT - 1.4) / 1.4)
    this.root.alpha = a; this.puddle.alpha = a
    if (this.phaseT > 3) this.finish()
    void dt
  }

  private finish() {
    this.phase = 'gone'
    this.root.visible = false; this.puddle.visible = false; this.bubble.visible = false
    for (const fl of this.flecks) fl.g.destroy()
    this.flecks = []
  }

  private drawPuddle(ratio: number) {
    const melt = this.phase === 'melt' ? Math.min(1, 0.4 + this.phaseT / 3.4) : 1 - Math.max(0, Math.min(1, ratio))
    const r = Math.round((8 + melt * (this.won || this.phase === 'melt' ? 72 : 46)) / 2) * 2
    if (r === this.puddleR) return
    this.puddleR = r
    const g = this.puddle
    g.clear()
    if (melt < 0.08 && this.phase === 'idle') { g.visible = false; return }
    g.visible = true
    const cocoa = this.phase === 'melt' || this.phase === 'gone'
    const water = cocoa ? 0x7a4a2e : mix(this.e.p.ice, this.e.p.snowShade, 0.4)
    g.ellipse(0, 4, r, r * 0.38).fill({ color: water, alpha: cocoa ? 0.92 : 0.6 }).stroke({ width: 2, color: this.e.p.outline, alpha: 0.35 })
    g.ellipse(-r * 0.2, 1, r * 0.55, r * 0.17).fill({ color: cocoa ? 0xa36a46 : 0xffffff, alpha: cocoa ? 0.5 : 0.35 })
    if (cocoa && r > 40) {
      for (const [x, y, rr] of [[r * 0.35, 5, 7], [r * 0.12, 9, 5.5], [-r * 0.32, 3, 6]] as const) g.circle(x, y, rr).fill(this.e.p.cream).stroke({ width: 1.5, color: this.e.p.outline, alpha: 0.4 })
    }
  }

  private drawBar() {
    const frac = Math.max(0, Math.min(1, this.hp / this.max))
    const key = String(Math.round(frac * 200))
    if (key === this.barKey) return
    this.barKey = key
    const { p } = this.e
    const g = this.bar
    g.clear()
    g.roundRect(-BAR_W / 2 - 2, -2, BAR_W + 4, 14, 7).fill({ color: mix(p.outline, 0x10142a, 0.5), alpha: 0.75 })
    const col = mix(p.accent, p.ice, frac) // warms up (cocoa) as it melts
    if (frac > 0) g.roundRect(-BAR_W / 2, 0, Math.max(10, BAR_W * frac), 10, 5).fill(col)
    g.roundRect(-BAR_W / 2 + 4, 1.5, Math.max(4, BAR_W * frac - 8), 2.5, 1.25).fill({ color: 0xffffff, alpha: 0.4 })
  }

  private updateText(dt: number, sc: number) {
    const top = GIANT_POS[1] * S - (BODY_H + 8) * Math.max(0.55, sc)
    this.bar.y = top - 6; this.tag.y = top - 8
    if (this.bubbleLeft > 0) {
      this.bubbleLeft -= dt
      this.bubble.position.set(GIANT_POS[0] * S, top - 30 - (this.calm ? 0 : (1 - Math.min(1, this.bubbleLeft)) * 8))
      this.bubble.alpha = Math.min(1, this.bubbleLeft * 2)
      if (this.bubbleLeft <= 0) this.bubble.visible = false
    }
  }

  destroy() {
    for (const o of [this.root, this.puddle, this.bar, this.tag, this.bubble]) if (!o.destroyed) o.destroy({ children: true })
    this.flecks = []
  }
}
