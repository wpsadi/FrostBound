/**
 * Frostbound 2D — small village life that isn't a character rig:
 *  - Splats: snowball splats on the ground (pop in, slowly melt) and stuck on coats (slide off).
 *  - Critters: robins (ravens in the dark theme) hopping around the plaza rim and leaving tiny
 *    tracks, scattering when someone walks up; cats loafing on fences whose eyes follow you.
 * Everything is pooled, culled to the view and allocation-free per frame.
 */
import { textRes } from './textres'
import { Container, Graphics, Sprite, Text, type GraphicsContext } from 'pixi.js'
import { PLAZA_RADIUS, SCATTER, type Collider } from '@/components/three/world/layout'
import { makeBird, makeBirdTrack, makeCat, makeSplat, sprite, type Baked, type Baker, type SoftTex } from './art'
import { Footprints } from './fx'
import { collide2d, font, type Layers } from './map'
import { S, type Pal } from './palette'
import { planRoute } from './route'
import type { CharacterView, CharAnim, Dir } from './characters'
import { buddyFx } from '@/lib/buddy'
import type { BuddyMood, BuddyPublic } from '@/lib/game/protocol'

/** Camera-space pixel rectangle that is (about to be) on screen. */
export type View = { x0: number; x1: number; y0: number; y1: number }
/** Something that walks around, in world units. */
export type Walker = { x: number; z: number }

const inView = (v: View, x: number, y: number, m = 40) => x > v.x0 - m && x < v.x1 + m && y > v.y0 - m && y < v.y1 + m

// ================================================================== splats
type Stuck = { s: Sprite; t: number; on: boolean }

export class Splats {
  private ground: { s: Sprite; t: number }[] = []
  private stuck: Stuck[] = []
  private gi = 0
  private si = 0
  readonly baked: Baked

  constructor(L: Layers, bk: Baker, p: Pal) {
    const lazy = bk.lazy
    bk.lazy = false
    this.baked = makeSplat(bk, p)
    bk.lazy = lazy
    for (let i = 0; i < 28; i++) {
      const s = sprite(this.baked)
      s.visible = false
      L.decal.addChild(s)
      this.ground.push({ s, t: 99 })
    }
    for (let i = 0; i < 14; i++) this.stuck.push({ s: this.fresh(), t: 99, on: false })
  }

  private fresh() {
    const s = sprite(this.baked)
    s.visible = false
    return s
  }

  /** A splat on the snow at camera-space px. */
  splat(x: number, y: number) {
    const g = this.ground[this.gi]!
    this.gi = (this.gi + 1) % this.ground.length
    g.t = 0
    g.s.visible = true
    g.s.position.set(x, y)
    g.s.rotation = (Math.random() - 0.5) * 0.5
    g.s.scale.set(0.2)
    g.s.alpha = 0.95
  }

  /** Stick a splat onto a character (host = its root, origin at the feet). */
  stick(host: Container) {
    const st = this.stuck[this.si]!
    this.si = (this.si + 1) % this.stuck.length
    if (st.s.destroyed) st.s = this.fresh()
    st.s.parent?.removeChild(st.s)
    // under the name tag / bubble overlay, which is the rig's last child
    host.addChildAt(st.s, Math.max(0, host.children.length - 1))
    st.t = 0
    st.on = true
    st.s.visible = true
    st.s.position.set((Math.random() - 0.5) * 12, -18 - Math.random() * 12)
    st.s.rotation = (Math.random() - 0.5) * 1.2
    st.s.scale.set(0.2)
    st.s.alpha = 1
  }

  update(dt: number) {
    for (const g of this.ground) {
      if (!g.s.visible) continue
      g.t += dt
      const t = g.t
      if (t > 8) { g.s.visible = false; continue }
      // pop with a little overshoot, then melt away
      const sc = t < 0.1 ? 0.2 + (t / 0.1) * 1.0 : t < 0.2 ? 1.2 - ((t - 0.1) / 0.1) * 0.2 : 1
      g.s.scale.set(sc, sc * 0.9)
      g.s.alpha = t < 5 ? 0.95 : 0.95 * (1 - (t - 5) / 3)
    }
    for (const st of this.stuck) {
      if (!st.on) continue
      if (st.s.destroyed) { st.on = false; st.s = this.fresh(); continue }
      st.t += dt
      const t = st.t
      if (t > 2.8) { st.on = false; st.s.visible = false; st.s.parent?.removeChild(st.s); continue }
      const sc = t < 0.08 ? 0.2 + (t / 0.08) * 0.45 : 0.62
      st.s.scale.set(sc)
      if (t > 1.6) { st.s.y += dt * 9; st.s.alpha = 1 - (t - 1.6) / 1.2 } // slides off the coat
    }
  }

  /** Free pooled sprites that live outside the layers (call before layers are destroyed). */
  destroy() {
    for (const st of this.stuck) if (!st.s.destroyed) { st.s.parent?.removeChild(st.s); st.s.destroy() }
    this.stuck = []
    this.ground = []
  }
}

// ================================================================== critters
type Bird = {
  c: Container; body: Sprite; sh: Sprite
  x: number; y: number; hx: number; hy: number; h: number
  dir: number; state: 'idle' | 'hop' | 'fly' | 'land'
  t: number; next: number; hops: number
  fx: number; fy: number; tx: number; ty: number
  vx: number; vy: number; peck: number
}
type Cat = {
  c: Container; body: Sprite; eyes: Graphics; glows: Sprite[]; tail: Graphics; mark: Text
  x: number; y: number; t: number; blink: number; nextBlink: number; startle: number; markT: number; lastLove: number; near: boolean
}

const BIRD_ANGLES = [14, 78, 142, 206, 262, 328]

export class Critters {
  private birds: Bird[] = []
  private cats: Cat[] = []
  private homes: [number, number][] = []
  private tracks: Footprints
  private ctx: GraphicsContext[] = []
  private dark: boolean
  private tint = 0xffffff

  constructor(L: Layers, bk: Baker, soft: SoftTex, p: Pal, extra: Collider[]) {
    this.dark = p.theme === 'dark'
    const lazy = bk.lazy
    bk.lazy = false
    const track = makeBirdTrack(bk, p)
    bk.lazy = lazy
    this.tracks = new Footprints(L.decal, track.tex, track.ax, track.ay, 60)

    // ---- birds around the plaza rim
    const bird = makeBird(bk, p)
    for (const deg of BIRD_ANGLES) {
      const a = (deg * Math.PI) / 180
      const [x, z] = collide2d(Math.sin(a) * (PLAZA_RADIUS + 1.6), Math.cos(a) * (PLAZA_RADIUS + 1.6), 0.6, extra)
      this.homes.push([x * S, z * S])
    }
    for (let i = 0; i < 5; i++) {
      const [hx, hy] = this.homes[i]!
      const c = new Container()
      const sh = new Sprite(soft.puff)
      sh.anchor.set(0.5)
      sh.tint = p.shadow
      sh.alpha = 0.22
      sh.scale.set(0.2, 0.08)
      const body = sprite(bird)
      body.scale.set(0.85)
      c.addChild(sh, body)
      c.position.set(hx, hy)
      c.zIndex = hy
      L.actors.addChild(c)
      this.birds.push({ c, body, sh, x: hx, y: hy, hx, hy, h: 0, dir: Math.random() < 0.5 ? -1 : 1, state: 'idle', t: 0, next: 0.5 + Math.random() * 2, hops: 0, fx: hx, fy: hy, tx: hx, ty: hy, vx: 0, vy: 0, peck: 0 })
    }

    // ---- cats on the fences (cottage garden + lake rink)
    const cat = makeCat(bk, p)
    this.ctx.push(cat.eyes, cat.tail)
    const perches: [number, number][] = []
    const f0 = SCATTER.fences[0], f1 = SCATTER.fences[1]
    if (f0 && f0.length > 4) perches.push(mid(f0[3]!, f0[4]!))
    if (f1 && f1.length > 6) perches.push(mid(f1[5]!, f1[6]!))
    for (const [px, pz] of perches) {
      const x = px * S, y = pz * S
      const c = new Container()
      const tail = new Graphics(cat.tail)
      tail.position.set(5, -3)
      const body = sprite(cat.body)
      const eyes = new Graphics(cat.eyes)
      eyes.position.set(0, cat.eyeY)
      const glows: Sprite[] = []
      if (cat.eyeGlow) {
        for (const s of [-1, 1]) {
          const g = new Sprite(soft.glow)
          g.anchor.set(0.5)
          g.tint = 0xd4ff6e
          g.alpha = 0.45
          g.scale.set(0.08)
          g.position.set(s * 2.5, cat.eyeY)
          glows.push(g)
        }
      }
      const mark = new Text({ text: this.dark ? '✦' : '♥', style: { fontFamily: font.sans, fontSize: 13, fontWeight: '900', fill: this.dark ? 0x9ffbe6 : 0xff6b8b, stroke: { color: 0xffffff, width: 2 } }, resolution: textRes() })
      mark.anchor.set(0.5)
      mark.visible = false
      c.addChild(tail, body, eyes, ...glows, mark)
      c.position.set(x, y - 21)
      c.zIndex = y + 2
      L.actors.addChild(c)
      this.cats.push({ c, body, eyes, glows, tail, mark, x, y: y - 21, t: Math.random() * 10, blink: 0, nextBlink: 2 + Math.random() * 4, startle: 0, markT: 0, lastLove: -99, near: false })
    }
  }

  setTint(t: number) {
    if (t === this.tint) return
    this.tint = t
    for (const b of this.birds) b.body.tint = t
    for (const c of this.cats) { c.body.tint = t; c.tail.tint = t }
  }

  /** A snowball landed at world (x, z): birds scatter, cats startle. */
  react(x: number, z: number) {
    const px = x * S, py = z * S
    for (const b of this.birds) if (b.state !== 'fly' && Math.hypot(b.x - px, b.y - py) < 2.6 * S) this.scare(b, px, py)
    for (const c of this.cats) if (Math.hypot(c.x - px, c.y + 21 - py) < 2 * S && c.startle <= 0) { c.startle = 0.6; this.showMark(c, '!') }
  }

  private scare(b: Bird, fromX: number, fromY: number) {
    let dx = b.x - fromX, dy = b.y - fromY
    const l = Math.hypot(dx, dy) || 1
    dx /= l; dy /= l
    b.state = 'fly'
    b.t = 0
    b.vx = dx * 150 + (Math.random() - 0.5) * 40
    b.vy = dy * 90
    b.dir = b.vx >= 0 ? 1 : -1
  }

  private showMark(c: Cat, text: string) {
    if (c.mark.text !== text) c.mark.text = text
    c.mark.visible = true
    c.markT = 0
  }

  update(dt: number, view: View, walkers: readonly Walker[], me: Walker) {
    // ---- birds
    for (const b of this.birds) {
      const vis = b.state === 'fly' || b.state === 'land' || inView(view, b.x, b.y)
      if (b.c.visible !== vis) b.c.visible = vis
      if (!vis) continue
      b.t += dt
      if (b.state === 'idle' || b.state === 'hop') {
        for (const w of walkers) {
          if (Math.abs(w.x * S - b.x) < 2.2 * S && Math.hypot(w.x * S - b.x, w.z * S - b.y) < 2.2 * S) { this.scare(b, w.x * S, w.z * S); break }
        }
      }
      switch (b.state) {
        case 'idle': {
          if (b.peck > 0) {
            b.peck -= dt
            b.body.rotation = b.dir * Math.max(0, Math.sin((0.4 - b.peck) * Math.PI * 5)) * 0.55
            if (b.peck <= 0) b.body.rotation = 0
          }
          if (b.t > b.next) {
            b.t = 0
            const r = Math.random()
            if (r < 0.55) {
              b.state = 'hop'
              b.hops = 1 + Math.floor(Math.random() * 3)
              this.hopTarget(b)
            } else if (r < 0.88) {
              b.peck = 0.4
              b.next = 0.6 + Math.random() * 1.6
            } else {
              b.dir = -b.dir
              b.next = 0.8 + Math.random() * 2
            }
          }
          break
        }
        case 'hop': {
          const k = Math.min(1, b.t / 0.2)
          b.x = b.fx + (b.tx - b.fx) * k
          b.y = b.fy + (b.ty - b.fy) * k
          b.h = Math.sin(k * Math.PI) * 6
          if (k >= 1) {
            b.h = 0
            const rot = Math.atan2(b.ty - b.fy, b.tx - b.fx) + Math.PI / 2
            this.tracks.stamp(b.x - 2, b.y + 1, rot)
            this.tracks.stamp(b.x + 2, b.y - 1, rot)
            b.t = 0
            if (--b.hops > 0) this.hopTarget(b)
            else { b.state = 'idle'; b.next = 0.8 + Math.random() * 2.5 }
          }
          break
        }
        case 'fly': {
          b.x += b.vx * dt
          b.y += b.vy * dt
          b.h += (60 + b.t * 50) * dt
          b.body.scale.y = 0.85 * (1 + Math.sin(b.t * 42) * 0.28)
          b.c.alpha = b.t < 0.7 ? 1 : Math.max(0, 1 - (b.t - 0.7) / 0.6)
          if (b.t > 1.3) {
            // re-home at the rim spot farthest from everyone, then glide back down
            let best = this.homes[0]!, bd = -1
            for (const hm of this.homes) {
              let d = Infinity
              for (const w of walkers) d = Math.min(d, Math.hypot(w.x * S - hm[0], w.z * S - hm[1]))
              if (d > bd) { bd = d; best = hm }
            }
            b.hx = best[0] + (Math.random() - 0.5) * 30
            b.hy = best[1] + (Math.random() - 0.5) * 20
            b.x = b.hx; b.y = b.hy
            b.state = 'land'
            b.t = 0
            b.h = 70
          }
          break
        }
        case 'land': {
          const k = Math.min(1, b.t / 1.1)
          b.h = 70 * (1 - k) * (1 - k)
          b.c.alpha = Math.min(1, k * 2)
          b.body.scale.y = 0.85 * (1 + Math.sin(b.t * 30) * 0.22 * (1 - k))
          if (k >= 1) { b.state = 'idle'; b.next = 1 + Math.random() * 2; b.body.scale.y = 0.85; b.h = 0 }
          break
        }
      }
      b.body.scale.x = 0.85 * b.dir
      b.body.y = -b.h
      b.sh.scale.set(0.2 * (1 - Math.min(0.6, b.h / 90)), 0.08)
      b.c.position.set(b.x, b.y)
      b.c.zIndex = b.y
    }

    // ---- cats
    for (const c of this.cats) {
      const vis = inView(view, c.x, c.y)
      if (c.c.visible !== vis) c.c.visible = vis
      if (!vis) continue
      c.t += dt
      // who's closest? the eyes follow them
      let bx = 0, by = 0, bd = Infinity
      for (const w of walkers) {
        const d = Math.hypot(w.x * S - c.x, w.z * S - (c.y + 21))
        if (d < bd) { bd = d; bx = w.x * S; by = w.z * S }
      }
      const watching = bd < 6 * S
      const ex = watching ? Math.max(-1.3, Math.min(1.3, (bx - c.x) / 60)) : Math.sin(c.t * 0.3) * 0.6
      const ey = watching ? Math.max(-0.6, Math.min(0.8, (by - c.y) / 120)) : 0
      c.eyes.x += (ex - c.eyes.x) * Math.min(1, dt * 6)
      const eyeBase = -17.6
      c.eyes.y = eyeBase + ey
      // blinking (a slow "I trust you" blink when you stand close)
      const close = Math.hypot(me.x * S - c.x, me.z * S - (c.y + 21)) < 1.9 * S
      c.nextBlink -= dt
      if (c.nextBlink <= 0) { c.blink = close ? 0.7 : 0.14; c.nextBlink = 2.5 + Math.random() * 4.5 }
      if (c.blink > 0) c.blink -= dt
      const shut = c.blink > 0
      c.eyes.scale.y = shut ? 0.15 : 1
      for (const g of c.glows) { g.visible = !shut; g.x = (g.x < 0 ? -2.5 : 2.5) + c.eyes.x; g.y = c.eyes.y; g.alpha = 0.55 + Math.sin(c.t * 2.3) * 0.15 }
      if (close && !c.near && c.t - c.lastLove > 6) { c.lastLove = c.t; this.showMark(c, this.dark ? '✦' : '♥') }
      c.near = close
      // tail: lazy swish, quicker when someone is near
      const sp = watching ? 3.2 : 1.5
      c.tail.rotation = 0.15 + Math.sin(c.t * sp) * (watching ? 0.45 : 0.3)
      // startle: fur puffs up with a little jump
      if (c.startle > 0) {
        c.startle -= dt
        const k = Math.max(0, c.startle / 0.6)
        c.body.y = -Math.sin((1 - k) * Math.PI) * 7
        c.body.scale.set(1 + k * 0.12, 1 + k * 0.1)
        c.tail.rotation = -0.6 + Math.sin(c.t * 30) * 0.2 * k
      } else if (c.body.y !== 0) { c.body.y = 0; c.body.scale.set(1) }
      c.eyes.y += c.body.y
      for (const g of c.glows) g.y = c.eyes.y
      if (c.mark.visible) {
        c.markT += dt
        c.mark.position.set(Math.sin(c.markT * 5) * 2, -30 - c.markT * 16 + c.body.y)
        c.mark.alpha = c.markT < 0.2 ? c.markT / 0.2 : Math.max(0, 1 - (c.markT - 0.9) / 0.6)
        c.mark.scale.set(Math.min(1.15, 0.5 + c.markT * 4))
        if (c.markT > 1.5) c.mark.visible = false
      }
    }
    this.tracks.update(dt)
  }

  private hopTarget(b: Bird) {
    const a = Math.random() * Math.PI * 2
    const d = 8 + Math.random() * 10
    let tx = b.x + Math.cos(a) * d, ty = b.y + Math.sin(a) * d * 0.7
    // stay on the home patch
    if (Math.hypot(tx - b.hx, ty - b.hy) > 48) { tx = b.x + (b.hx - b.x) * 0.4; ty = b.y + (b.hy - b.y) * 0.4 }
    b.fx = b.x; b.fy = b.y; b.tx = tx; b.ty = ty
    if (Math.abs(tx - b.x) > 1) b.dir = tx > b.x ? 1 : -1
    b.t = 0
  }

  destroy() {
    for (const c of this.ctx) c.destroy()
    this.ctx = []
    this.birds = []
    this.cats = []
  }
}

function mid(a: [number, number], b: [number, number]): [number, number] {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
}

// ================================================================== the villager buddy
/**
 * A solo player's villager friend (server: backend/src/game/villagerBuddy.ts). It is a normal NPC that,
 * while `buddy.with`, walks at a polite distance (never at heel — that's where AI pets trot), carrying a
 * small swinging lantern so it reads as "a friend from the village", not a pet. Lines arrive as `buddy:say`
 * (lib/buddy.ts) and pop as a bubble + a little gesture. When it steps aside it strolls home along a route
 * and hands the NPC back to the engine's ordinary village life.
 */
export type BuddyBody = Walker & { id: string; name: string; dir: Dir; view: CharacterView; loop: [number, number][]; emoji: string | null; emoteUntil: number }
export type BuddyStep = { x: number; z: number; dir: Dir; anim: CharAnim; moved: number; blink: boolean }

/** stop this close; start walking again beyond FAR; run beyond RUN; pop over (with a puff) beyond BLINK */
const POLITE = 2.3, FAR = 3.2, RUN = 6.5, BLINK = 17
const MOOD_FX: Record<BuddyMood, { e: string; dark: string; g: 'hop' | 'laugh' | 'look' | 'stretch' | 'sip' }> = {
  hello: { e: '👋', dark: '👋', g: 'hop' },
  morning: { e: '☕', dark: '🍵', g: 'stretch' },
  station: { e: '💭', dark: '👀', g: 'look' },
  cheer: { e: '🎉', dark: '✨', g: 'hop' },
  chin: { e: '🤞', dark: '🕯️', g: 'sip' },
  vote: { e: '🏮', dark: '🏮', g: 'look' },
  react: { e: '😄', dark: '😏', g: 'laugh' },
  bye: { e: '👋', dark: '👋', g: 'hop' },
  back: { e: '💛', dark: '💚', g: 'hop' },
  finale: { e: '🎄', dark: '🌙', g: 'hop' },
}

const faceTo = (dx: number, dz: number, cur: Dir): Dir => {
  if (Math.abs(dx) < 0.05 && Math.abs(dz) < 0.05) return cur
  return Math.abs(dx) > Math.abs(dz) * 0.9 ? (dx > 0 ? 'right' : 'left') : dz > 0 ? 'down' : 'up'
}

export class BuddyWalk {
  /** npc id walking with me (null = none) */
  id: string | null = null
  private body: BuddyBody | null = null
  private pub: BuddyPublic | null = null
  private home: { id: string; route: [number, number][] } | null = null
  private route: [number, number][] = []
  private replanAt = 0
  private stuck = 0
  private moving = false
  private seen = buddyFx.seq
  private lantern: Container | null = null
  private glow: Sprite | null = null
  private t = 0

  constructor(private soft: SoftTex, private dark: boolean) {}

  /** Follow the server: who walks with me now. `find` = the engine's NPC by id (null while not built yet). */
  sync(b: BuddyPublic | null | undefined, find: (id: string) => BuddyBody | null) {
    const want = b?.with ? b.npcId : null
    if (this.id && want !== this.id) {
      const n = find(this.id) // the live one (the village may have been rebuilt)
      if (n) {
        const [hx, hz] = n.loop[0] ?? [n.x, n.z]
        this.home = { id: n.id, route: planRoute(n.x, n.z, hx, hz) }
        this.detach(n)
      }
      this.id = null; this.body = null; this.route = []
    }
    if (b) this.pub = b
    if (!want) return
    const n = find(want)
    if (!n) return
    if (n !== this.body) { // first time, or the village was rebuilt (theme / tale change)
      this.id = want
      this.body = n
      if (this.home?.id === want) this.home = null
      this.attach(n)
    }
  }

  /** 'follow' | 'home' | null for this NPC (the engine runs ordinary village life when null). */
  mode(id: string): 'follow' | 'home' | null {
    if (id === this.id && this.body) return 'follow'
    if (this.home?.id === id) return 'home'
    return null
  }

  /** One frame of following `me` (world units). frozen = photo mode: stand still and smile at the camera. */
  step(n: BuddyBody, dt: number, me: Walker, frozen: boolean, extra: Collider[], onScreen: boolean): BuddyStep {
    this.t += dt
    let x = n.x, z = n.z, moved = 0, anim: CharAnim = 'idle', blink = false
    const dx = me.x - n.x, dz = me.z - n.z
    const d = Math.hypot(dx, dz)
    let dir = faceTo(dx, dz, n.dir)
    if (n.emoji && this.t > n.emoteUntil) { n.view.setEmote(null); n.emoji = null }
    if (frozen) { this.moving = false; this.animLantern(dt, false, 'down'); return { x, z, dir: 'down', anim, moved, blink } }
    if (d > BLINK && !onScreen) {
      // left far behind (you ran, or took the long way): turn up a few steps back, with a puff of snow
      ;[x, z] = collide2d(me.x - (dx / d) * (POLITE + 1.2), me.z - (dz / d) * (POLITE + 1.2), 0.45, extra)
      this.route = []; this.moving = false; blink = true
    } else if (d > (this.moving ? POLITE : FAR)) {
      this.moving = true
      let tx = me.x - (dx / d) * POLITE, tz = me.z - (dz / d) * POLITE
      while (this.route.length && Math.hypot(this.route[0]![0] - n.x, this.route[0]![1] - n.z) < 0.35) this.route.shift()
      if (this.route.length) [tx, tz] = this.route[0]!
      const ddx = tx - n.x, ddz = tz - n.z, dd = Math.hypot(ddx, ddz)
      if (dd > 0.01) {
        const sp = d > 10 ? 9 : d > RUN ? 6.6 : d > 4.5 ? 5 : 3.6
        const st = Math.min(dd, sp * dt)
        ;[x, z] = collide2d(n.x + (ddx / dd) * st, n.z + (ddz / dd) * st, 0.4, extra)
        moved = Math.hypot(x - n.x, z - n.z)
        // wedged on a fence or a cottage corner: ask the village map for a way round
        if (moved < st * 0.3) {
          this.stuck += dt
          if (this.stuck > 0.4 && this.t > this.replanAt) { this.route = planRoute(n.x, n.z, me.x, me.z).slice(0, -1); this.replanAt = this.t + 1.5; this.stuck = 0 }
        } else this.stuck = Math.max(0, this.stuck - dt)
        anim = sp >= 6.6 ? 'run' : 'walk'
        dir = faceTo(ddx, ddz, n.dir)
      }
      if (d < FAR) this.route = []
    } else {
      this.moving = false
      this.route = []
    }
    this.animLantern(dt, anim !== 'idle', dir)
    return { x, z, dir, anim, moved, blink }
  }

  /** Stepping aside: stroll home. Returns null once there (the engine resumes ordinary village life). */
  stepHome(n: BuddyBody, dt: number, extra: Collider[]): BuddyStep | null {
    const h = this.home
    if (!h) return null
    const wp = h.route[0]
    if (!wp) { this.home = null; return null }
    const dx = wp[0] - n.x, dz = wp[1] - n.z, d = Math.hypot(dx, dz)
    if (d < 0.3) { h.route.shift(); return { x: n.x, z: n.z, dir: n.dir, anim: 'walk', moved: 0, blink: false } }
    const st = Math.min(d, 2.2 * dt)
    const [x, z] = collide2d(n.x + (dx / d) * st, n.z + (dz / d) * st, 0.4, extra)
    const moved = Math.hypot(x - n.x, z - n.z)
    if (moved < st * 0.2) h.route.shift()
    return { x, z, dir: faceTo(dx, dz, n.dir), anim: 'walk', moved, blink: false }
  }

  /** New `buddy:say` lines → bubble, gesture and emote over that villager; `voice` plays its babble. */
  consume(find: (id: string) => BuddyBody | null, voice: (n: BuddyBody, text: string, mood: BuddyMood) => void) {
    if (buddyFx.seq <= this.seen) return
    const now = Date.now()
    for (const s of buddyFx.says) {
      if (s.seq <= this.seen) continue
      this.seen = s.seq
      if (now - s.at > 10_000) continue
      const n = find(s.npcId)
      if (!n) continue
      const fx = MOOD_FX[s.mood] ?? MOOD_FX.station
      n.view.setBubble(s.text)
      n.view.gesture(fx.g)
      const e = this.dark ? fx.dark : fx.e
      n.view.setEmote(e); n.emoji = e; n.emoteUntil = this.t + 2.6
      if (s.mood === 'cheer' && this.glow) this.glow.alpha = 0.6 // the lantern flares with joy
      voice(n, s.text, s.mood)
    }
  }

  // ---------------------------------------------------------------- the lantern (its tell: an NPC, not a pet)
  private attach(n: BuddyBody) {
    this.detachLantern()
    const c = new Container()
    const glow = new Sprite(this.soft.glow)
    glow.anchor.set(0.5)
    // NOT additive: an 'add' sprite inside the y-sorted actors layer breaks the batch state on real GPUs (everything drawn after it turns white)
    glow.tint = this.dark ? 0xffc27a : 0xffb347
    glow.alpha = 0.28
    glow.scale.set(0.32)
    const g = new Graphics()
    // handle, cap, warm glass, frame
    g.moveTo(-2.5, -9).quadraticCurveTo(0, -14, 2.5, -9).stroke({ width: 1.2, color: 0x3b2714 })
    g.roundRect(-3.6, -9, 7.2, 2.2, 1).fill(0x3b2714)
    g.roundRect(-3.2, -7, 6.4, 7.5, 1.6).fill(this.dark ? 0xffd9a0 : 0xffe08a).stroke({ width: 1.1, color: 0x3b2714 })
    g.moveTo(0, -7).lineTo(0, 0.5).stroke({ width: 0.8, color: 0x3b2714, alpha: 0.7 })
    g.roundRect(-3.6, 0.3, 7.2, 1.8, 0.8).fill(0x3b2714)
    c.addChild(glow, g)
    c.position.set(9, -16)
    c.pivot.set(0, -12) // swings from the handle
    const root = n.view.root
    root.addChildAt(c, Math.max(0, root.children.length - 1)) // under the name tag / bubble overlay
    this.lantern = c; this.glow = glow
    n.view.setName(n.name, { subtitle: this.dark ? '🏮 by your side' : '🏮 your friend' })
  }

  private detach(n: BuddyBody) {
    this.detachLantern()
    n.view.setName(n.name, { subtitle: this.pub?.npcId === n.id ? this.pub.title : undefined })
  }

  private detachLantern() {
    if (this.lantern && !this.lantern.destroyed) { this.lantern.parent?.removeChild(this.lantern); this.lantern.destroy({ children: true }) }
    this.lantern = null; this.glow = null
  }

  private animLantern(dt: number, walking: boolean, dir: Dir) {
    const c = this.lantern, g = this.glow
    if (!c || c.destroyed || !g) return
    c.x = dir === 'left' ? -9 : 9
    c.rotation = Math.sin(this.t * (walking ? 7 : 1.6)) * (walking ? 0.28 : 0.08)
    const flicker = 0.5 + Math.sin(this.t * 9.1) * 0.04 + Math.sin(this.t * 23.7) * 0.03
    g.alpha += (flicker * 0.5 - g.alpha) * Math.min(1, dt * 3)
  }

  destroy() {
    this.detachLantern()
    this.body = null; this.id = null; this.home = null
  }
}
