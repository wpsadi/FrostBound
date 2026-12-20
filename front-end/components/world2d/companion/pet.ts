/**
 * One companion pet on screen: rig (legs / body / head / ears / tail as shared GraphicsContexts), a name
 * tag with an activity dot, a thought cloud with a tiny initial badge, the clue orb it carries and the
 * shared speech / emote overlay from ../characters. All motion is transforms; update() allocates nothing.
 */
import { textRes } from '../textres'
import { Container, Graphics, GraphicsContext, Sprite, Text, TextStyle, type Texture } from 'pixi.js'
import { Overlay } from '../characters/overlay'
import type { Dir } from '../characters'
import { petSpec, type PetAnimal, type PetFacing, type PetSpec } from './art'

export type PetPose = 'stand' | 'sit'
export type PetDot = 'idle' | 'thinking' | 'acting' | 'off'

const NAME_FONT = '"Nunito", "Quicksand", ui-rounded, "SF Pro Rounded", "Segoe UI", system-ui, sans-serif'
const DOT: Record<PetDot, number> = { idle: 0x9aa0ab, thinking: 0xffb627, acting: 0x45d483, off: 0x6b6f78 }

let SHADOW: GraphicsContext | null = null
const shadowCtx = () => {
  if (!SHADOW) {
    SHADOW = new GraphicsContext()
    SHADOW.ellipse(0, 0, 11, 3.8).fill({ color: 0x2b2140, alpha: 0.12 })
    SHADOW.ellipse(0, 0, 8, 2.8).fill({ color: 0x2b2140, alpha: 0.2 })
  }
  return SHADOW
}

const easeOutBack = (t: number) => { const c1 = 1.9, c3 = c1 + 1, u = t - 1; return 1 + c3 * u * u * u + c1 * u * u }
const rnd = Math.random

export class PetView {
  readonly root = new Container()
  readonly spec: PetSpec
  private readonly aura: Sprite
  private readonly shadow: Graphics
  private readonly body = new Container()
  private readonly flip = new Container()
  private readonly torso: Graphics
  private readonly head = new Container()
  private readonly headG: Graphics
  private readonly blinkG: Graphics
  private readonly moodG: Graphics
  private readonly earA: Graphics
  private readonly earB: Graphics
  private readonly legs: Graphics[] = []
  private readonly tail: Graphics
  // ui
  private readonly ui = new Container()
  private readonly tag = new Container()
  private readonly tagBg = new Graphics()
  private readonly tagText: Text
  private readonly dot = new Graphics()
  private readonly dotHalo = new Graphics()
  private tagH = 15
  private readonly thought = new Container()
  private readonly thoughtDots: Graphics[] = []
  private readonly overlay: Overlay
  private readonly dark: boolean

  private dir: Dir = 'down'
  private facing: PetFacing = 'up'
  private pose: PetPose = 'stand'
  private dotState: PetDot = 'idle'
  private t = rnd() * 10
  private phase = 0
  private move = 0
  private blinkT = 2 + rnd() * 3
  private blinkLeft = 0
  private tilt = 0
  private tiltTo = 0
  private tiltT = 3
  // one-shots
  private jumpT = -1
  private jumpDur = 0.5
  private jumpH = 13
  private hops = 0
  private happyT = 0
  private sadT = 0
  private groomT = 0
  private waveT = 0
  private spinT = 0
  private bowT = 0
  private dozeT = 0
  private popT = -1
  private flashT = 0
  private flashTint = 0xffffff
  private thinking = false
  private sleepy = false
  /** reduced motion: no jumps or bounces, state is shown by a soft glow instead */
  calm = false

  constructor(animal: PetAnimal, theme: 'light' | 'dark', glowTex: Texture) {
    this.dark = theme === 'dark'
    this.spec = petSpec(animal, theme)
    const p = this.spec.parts.down
    this.root.label = `pet-${animal}`
    this.aura = new Sprite(glowTex)
    this.aura.anchor.set(0.5)
    this.aura.blendMode = 'add'
    this.aura.scale.set(0.5, 0.26)
    this.aura.alpha = 0
    this.shadow = new Graphics(shadowCtx())
    this.torso = new Graphics(p.body)
    this.headG = new Graphics(p.head)
    this.blinkG = new Graphics(p.blink ?? p.head)
    this.blinkG.visible = false
    this.moodG = new Graphics(p.happy ?? p.head)
    this.moodG.visible = false
    this.earA = new Graphics(p.earA)
    this.earB = new Graphics(p.earB)
    for (let i = 0; i < 4; i++) this.legs.push(new Graphics(p.leg))
    this.tail = new Graphics(p.tail)
    this.head.addChild(this.earA, this.earB, this.headG, this.blinkG, this.moodG)
    this.flip.addChild(this.tail, this.legs[3]!, this.legs[2]!, this.torso, this.legs[1]!, this.legs[0]!, this.head)
    this.body.addChild(this.flip)

    // ---- name tag (wood plank / iron like the villagers' tags) + activity dot
    this.tagText = new Text({
      text: '',
      resolution: textRes(),
      anchor: { x: 0, y: 0.5 },
      style: new TextStyle({ fontFamily: NAME_FONT, fontSize: 8.5, fontWeight: '800', fill: this.dark ? 0xe9e0ff : 0xfff3dc, letterSpacing: 0.2, dropShadow: { color: 0x000000, alpha: 0.35, blur: 0, distance: 1, angle: Math.PI / 2 } }),
    })
    this.dotHalo.circle(0, 0, 4.6).fill(0xffffff)
    this.dot.circle(0, 0, 2.6).fill(0xffffff).stroke({ width: 0.8, color: 0x000000, alpha: 0.35 })
    this.tag.addChild(this.tagBg, this.dotHalo, this.dot, this.tagText)
    this.tag.visible = false

    // ---- thought cloud "…" with a tiny initial badge
    const cloud = new Graphics()
    const paper = this.dark ? 0xe8dbc0 : 0xffffff
    const edge = this.dark ? 0x5f4c86 : 0xb88a52
    cloud.circle(-11, 13, 1.6).fill(paper).stroke({ width: 1, color: edge })
    cloud.circle(-7, 9, 2.4).fill(paper).stroke({ width: 1, color: edge })
    for (const [x, y, r] of [[-8, 0, 6], [0, -3, 7.5], [8, 0, 6], [0, 3, 6]] as const) cloud.circle(x, y, r).fill(paper).stroke({ width: 1.2, color: edge })
    for (const [x, y, r] of [[-8, 0, 5.2], [0, -3, 6.7], [8, 0, 5.2], [0, 3, 5.2]] as const) cloud.circle(x, y, r).fill(paper)
    this.thought.addChild(cloud)
    for (let i = 0; i < 3; i++) {
      const d = new Graphics().circle(0, 0, 1.6).fill(this.dark ? 0x5f4c86 : 0x6b4a2a)
      d.position.set(-5 + i * 5, 0)
      this.thoughtDots.push(d)
      this.thought.addChild(d)
    }
    const badge = new Container()
    const bcol = animal === 'dog' ? 0xe8893a : 0x3aa89a
    badge.addChild(new Graphics().circle(0, 0, 5).fill(bcol).stroke({ width: 1.2, color: 0xffffff }))
    const bt = new Text({ text: animal === 'dog' ? 'C' : 'G', resolution: 3, anchor: 0.5, style: new TextStyle({ fontFamily: NAME_FONT, fontSize: 6.5, fontWeight: '900', fill: 0xffffff }) })
    bt.y = 0.3
    badge.addChild(bt)
    badge.position.set(12, -7)
    this.thought.addChild(badge)
    this.thought.visible = false

    this.overlay = new Overlay(theme, this.spec.topY - 20)
    this.ui.addChild(this.tag, this.thought, this.overlay.root)
    this.root.addChild(this.aura, this.shadow, this.body, this.ui)
    this.applyDir('down', true)
    this.layoutUi()
    this.setDot('idle')
  }

  // ------------------------------------------------------------------ public API
  setName(label: string) {
    this.tagText.text = label
    const w = Math.ceil(this.tagText.width + 22), h = this.tagH
    const x = -w / 2, y = -h
    const dark = this.dark
    const fill = dark ? 0x2a2538 : 0x8b5a34, hi = dark ? 0x3e3753 : 0xb98150
    const g = this.tagBg.clear()
    g.roundRect(x, y + 1.2, w, h, 7).fill({ color: 0x000000, alpha: 0.22 })
    g.roundRect(x, y, w, h, 7).fill(fill)
    g.roundRect(x + 2, y + 1.3, w - 4, h * 0.42, 5).fill({ color: hi, alpha: 0.6 })
    g.roundRect(x, y, w, h, 7).stroke({ width: 1.2, color: this.spec.accent })
    this.dot.position.set(x + 8, y + h / 2)
    this.dotHalo.position.copyFrom(this.dot.position)
    this.tagText.position.set(x + 14, y + h / 2)
    this.tag.visible = !!label
  }

  setDot(s: PetDot) {
    this.dotState = s
    this.dot.tint = DOT[s]
    this.dotHalo.tint = DOT[s]
    this.dotHalo.alpha = s === 'acting' ? 0.35 : 0
  }

  setDir(d: Dir) { if (d !== this.dir) this.applyDir(d, false) }
  get direction() { return this.dir }
  setPose(p: PetPose) {
    if (p === this.pose) return
    this.pose = p
    this.applyPose()
  }
  get currentPose() { return this.pose }
  setThinking(on: boolean) {
    if (on === this.thinking) return
    this.thinking = on
    this.thought.visible = on
    this.thought.scale.set(0.2)
    this.layoutUi()
  }
  setSleepy(on: boolean) { this.sleepy = on }
  bubble(text: string | null) { this.overlay.setBubble(text) }
  emote(e: string | null) { this.overlay.setEmote(e) }

  /** happy hop(s); n > 1 chains hops (celebrate) */
  hop(n = 1, h = 13) {
    if (this.calm) { this.flash(0xffd36b); return }
    this.hops = n - 1
    this.jumpH = h
    this.jumpDur = 0.32 + h * 0.012
    this.jumpT = 0
  }
  happy(sec = 2.4) { this.happyT = sec; this.sadT = 0 }
  sad(sec = 3.2) { this.sadT = sec; this.happyT = 0; this.flash(0x7fb2ff) }
  groom(sec = 2.6) { if (this.spec.animal === 'cat') this.groomT = sec }
  wave(sec = 1.2) { this.waveT = sec; this.setPose('sit') }
  spin(sec = 1.2) { if (!this.calm) this.spinT = sec }
  bow(sec = 1.6) { this.bowT = sec; this.setPose('stand') }
  doze(sec = 5) { this.dozeT = sec }
  /** spawn pop (scale from 0 with an overshoot) */
  pop() { this.popT = 0; this.root.scale.set(0.01) }
  flash(tint: number) { this.flashT = 1; this.flashTint = tint }
  get busy() { return this.jumpT >= 0 || this.popT >= 0 || this.waveT > 0 || this.spinT > 0 }

  /** @param speed world units / s actually moved this frame (drives the trot) */
  update(dt: number, speed: number) {
    this.t += dt
    const t = this.t
    const L = this.spec.layout[this.facing]
    const side = this.facing === 'side'
    // ---- spin through the four facings (dance / spin emotes)
    if (this.spinT > 0) {
      this.spinT -= dt
      const k = Math.floor(this.spinT / 0.11) % 4
      const d: Dir = k === 0 ? 'down' : k === 1 ? 'left' : k === 2 ? 'up' : 'right'
      if (this.spinT <= 0) this.applyDir('down', false)
      else if (d !== this.dir) this.applyDir(d, false)
    }
    if (this.dozeT > 0) this.dozeT -= dt
    // ---- trot
    const target = Math.min(1, speed / 3.5)
    this.move += (target - this.move) * Math.min(1, dt * 12)
    const mv = this.move
    if (mv > 0.05 && this.pose === 'sit') this.setPose('stand')
    this.phase += dt * (9 + speed * 1.6) * (mv > 0.02 ? 1 : 0)
    const ph = this.phase
    const sitting = this.pose === 'sit'
    // ---- legs
    for (let i = 0; i < 4; i++) {
      const lg = this.legs[i]!
      const [lx, ly] = L.legs[i]!
      if (sitting && i >= 2) { lg.visible = false; continue }
      lg.visible = true
      const pair = i === 0 || i === 3 ? 0 : Math.PI
      const sw = Math.sin(ph + pair)
      if (side) {
        lg.position.set(lx, ly)
        lg.rotation = sw * 0.65 * mv
      } else {
        lg.rotation = 0
        lg.position.set(lx, ly - Math.max(0, sw) * 1.8 * mv)
      }
    }
    // ---- jump
    let jy = 0, sq = 1
    if (this.jumpT >= 0) {
      this.jumpT += dt
      const k = this.jumpT / this.jumpDur
      if (k >= 1) {
        if (this.hops > 0) { this.hops--; this.jumpT = 0 } else this.jumpT = -1
        sq = 0.86
      } else {
        jy = -Math.sin(Math.PI * k) * this.jumpH
        sq = k < 0.15 ? 1 - k * 0.8 : 1 + Math.sin(Math.PI * k) * 0.08
        for (let i = 0; i < 4; i++) if (side) this.legs[i]!.rotation = (i < 2 ? -0.7 : 0.7) * Math.sin(Math.PI * k)
      }
    }
    // ---- body bob / breathing
    const bob = -Math.abs(Math.sin(ph)) * 1.4 * mv
    const breathe = 1 + Math.sin(t * 2.4) * 0.025 * (1 - mv)
    // play-bow: front down, tail up
    let bowK = 0
    if (this.bowT > 0) { this.bowT -= dt; bowK = Math.min(1, Math.min(this.bowT, 1.6 - this.bowT) * 5) }
    this.body.y = jy + bob + bowK * 1.5
    this.flip.rotation = side ? -0.22 * bowK : 0
    this.body.scale.set(1 / Math.sqrt(sq * breathe) * (sq < 1 ? 1.06 : 1), sq * breathe)
    // ---- head
    const sad = this.sadT > 0, happy = this.happyT > 0
    if (this.sadT > 0) this.sadT -= dt
    if (this.happyT > 0) this.happyT -= dt
    this.tiltT -= dt
    if (this.tiltT <= 0) { this.tiltT = 2.5 + rnd() * 4; this.tiltTo = mv > 0.2 ? 0 : (rnd() - 0.5) * (this.thinking ? 0.5 : 0.3) }
    this.tilt += (this.tiltTo - this.tilt) * Math.min(1, dt * 4)
    const [hx, hy] = sitting ? L.headSit : L.head
    let headRot = this.tilt + (side ? Math.sin(ph * 2) * 0.04 * mv : 0)
    let headY = hy + (sad ? 1.6 : 0) + Math.sin(t * 2.4 + 0.6) * 0.3 + bowK * (side ? 0 : 2.5)
    // cat grooming: paw up to the mouth, eyes shut, little licks
    let groomK = 0
    if (this.groomT > 0) {
      this.groomT -= dt
      if (mv > 0.1) this.groomT = 0
      groomK = Math.min(1, Math.min(this.groomT, 2.6 - this.groomT) * 4)
      const lick = Math.sin(t * 14) * 0.12
      const lg = this.legs[0]!
      if (side) { lg.rotation = -2.3 * groomK + lick * groomK; headRot += 0.28 * groomK }
      else { lg.rotation = 2.6 * groomK + lick * groomK; lg.y -= 2 * groomK; headRot -= 0.22 * groomK }
      headY += 1 * groomK + Math.abs(lick) * 3 * groomK
    }
    // goodbye wave: sitting, near paw waving
    if (this.waveT > 0) {
      this.waveT -= dt
      const lg = this.legs[0]!
      const w = Math.sin(t * 16) * 0.35
      if (side) lg.rotation = -2.4 + w
      else { lg.rotation = -2.5 + w; lg.y -= 2 }
    }
    if (this.thinking && mv < 0.1 && !sad) headRot += Math.sin(t * 1.3) * 0.08
    this.head.position.set(hx, headY)
    this.head.rotation = headRot * (side ? 1 : 1)
    // ---- ears (droop when sad, perk when happy, twitch now and then)
    const dog = this.spec.animal === 'dog'
    const twitch = Math.max(0, Math.sin(t * 0.9 + 1.3)) > 0.995 ? 0.25 : 0
    this.ear(this.earA, L.earA, side ? 1 : -1, sad, happy, dog, mv, twitch)
    this.ear(this.earB, L.earB, 1, sad, happy, dog, mv, twitch)
    // ---- tail: the dog wags, the cat sways (and both droop when sad)
    const [tx, ty, tr] = sitting ? L.tailSit : L.tail
    this.tail.position.set(tx, ty)
    if (dog) {
      const speedW = happy ? 22 : this.thinking ? 6 : 12
      const amp = sad ? 0.05 : happy ? 0.6 : sitting ? 0.25 : 0.4
      this.tail.rotation = tr + (sad ? (side ? -0.9 : 0.7) : 0) + Math.sin(t * speedW) * amp
    } else {
      this.tail.rotation = tr + (sad ? (side ? -0.8 : 0.9) : 0) + Math.sin(t * 1.7) * (sad ? 0.05 : 0.22) + Math.sin(t * 4.1) * 0.04
    }
    // ---- face overlays: happy ^^ / sad / blink / sleepy / grooming
    const p = this.spec.parts[this.facing]
    if (happy && p.happy) { this.setMood(p.happy) }
    else if (sad && p.sad) { this.setMood(p.sad) }
    else this.moodG.visible = false
    this.blinkT -= dt
    if (this.blinkT <= 0) { this.blinkLeft = 0.13; this.blinkT = 2.2 + rnd() * 3.5 }
    if (this.blinkLeft > 0) this.blinkLeft -= dt
    const closed = (this.blinkLeft > 0 || groomK > 0.3 || this.sleepy || this.dozeT > 0) && !happy
    this.blinkG.visible = !!p.blink && closed
    // ---- spawn pop
    if (this.popT >= 0) {
      this.popT += dt
      const k = Math.min(1, this.popT / 0.45)
      this.root.scale.set(this.calm ? Math.min(1, 0.4 + k) : Math.max(0.01, easeOutBack(k)))
      if (k >= 1) { this.popT = -1; this.root.scale.set(1) }
    }
    // ---- state glow (always on under reduced motion; flashes on solve / fail)
    if (this.flashT > 0) this.flashT = Math.max(0, this.flashT - dt * 0.7)
    const pulse = this.dotState === 'thinking' ? 0.5 + 0.5 * Math.sin(t * 4) : 0
    const glow = Math.max(this.flashT * 0.9, this.calm && this.dotState !== 'idle' && this.dotState !== 'off' ? 0.25 + pulse * 0.2 : 0)
    this.aura.alpha = glow
    if (glow > 0) this.aura.tint = this.flashT > 0.05 ? this.flashTint : DOT[this.dotState]
    // ---- ui
    if (this.dotState === 'thinking') {
      this.dot.scale.set(1 + pulse * 0.25)
      this.dotHalo.alpha = 0.15 + pulse * 0.35
      this.dotHalo.scale.set(0.8 + pulse * 0.5)
    } else if (this.dot.scale.x !== 1) { this.dot.scale.set(1); this.dotHalo.scale.set(1) }
    if (this.thinking) {
      const s = this.thought.scale.x
      if (s < 1) this.thought.scale.set(Math.min(1, s + dt * 5))
      this.thought.y = this.thoughtY + Math.sin(t * 2) * 1.2
      for (let i = 0; i < 3; i++) {
        const k = Math.sin(t * 6 - i * 0.9)
        this.thoughtDots[i]!.y = this.calm ? 0 : -Math.max(0, k) * 2.2
        this.thoughtDots[i]!.alpha = 0.45 + Math.max(0, k) * 0.55
      }
    }
    this.ui.y = jy * 0.35
    this.overlay.update(dt, t)
  }

  destroy() {
    this.overlay.destroy()
    this.root.destroy({ children: true })
  }

  // ------------------------------------------------------------------ internals
  private thoughtY = 0
  private layoutUi() {
    const top = this.spec.topY
    this.tag.position.set(0, top - 2)
    const tagTop = top - 2 - this.tagH
    this.thoughtY = tagTop - 14
    this.thought.position.set(0, this.thoughtY)
    this.overlay.setTopY(this.thinking ? tagTop - 26 : tagTop + 1)
  }

  private ear(g: Graphics, a: [number, number, number], s: number, sad: boolean, happy: boolean, dog: boolean, mv: number, twitch: number) {
    const t = this.t
    let r = a[2]
    if (sad) r += dog ? -s * 0.15 : s * 1.05
    else if (happy) r += dog ? s * 0.55 + Math.sin(t * 18) * 0.1 : s * -0.1
    else r += (dog ? Math.sin(t * 3 + s) * 0.05 * (1 + mv * 3) : 0) + twitch * s
    g.position.set(a[0], a[1] + (sad && dog ? 1.2 : 0))
    g.rotation = r
  }

  private setMood(c: GraphicsContext) {
    if (this.moodG.context !== c) this.moodG.context = c
    this.moodG.visible = true
  }

  private applyDir(d: Dir, force: boolean) {
    this.dir = d
    this.flip.scale.x = d === 'left' ? -1 : 1
    const f: PetFacing = d === 'left' || d === 'right' ? 'side' : d
    if (f === this.facing && !force) return
    this.facing = f
    const p = this.spec.parts[f]
    const L = this.spec.layout[f]
    this.applyPose()
    this.headG.context = p.head
    if (p.blink) this.blinkG.context = p.blink
    this.blinkG.visible = false
    this.moodG.visible = false
    this.earA.context = p.earA
    this.earB.context = p.earB
    for (const lg of this.legs) lg.context = p.leg
    this.tail.context = p.tail
    // far limbs darker in profile
    const far = f === 'side' ? 0xc8c2d2 : f === 'down' ? 0xd8d2e0 : 0xffffff
    this.legs[1]!.tint = f === 'side' ? far : 0xffffff
    this.legs[3]!.tint = f === 'side' ? far : 0xd8d2e0
    this.legs[2]!.tint = f === 'side' ? 0xffffff : 0xd8d2e0
    if (f === 'up') { this.legs[2]!.tint = 0xffffff; this.legs[3]!.tint = 0xffffff; this.legs[0]!.tint = 0xd8d2e0; this.legs[1]!.tint = 0xd8d2e0 }
    else this.legs[0]!.tint = 0xffffff
    this.earA.tint = f === 'side' ? 0xd0cad8 : 0xffffff
    // draw order: tail behind (or in front from the back), far legs, body, near legs, head
    const order: Container[] = f === 'up'
      ? [this.legs[0]!, this.legs[1]!, this.torso, this.legs[2]!, this.legs[3]!, this.tail, this.head]
      : f === 'down'
        ? [this.tail, this.legs[2]!, this.legs[3]!, this.torso, this.legs[0]!, this.legs[1]!, this.head]
        : [this.tail, this.legs[3]!, this.legs[1]!, this.torso, this.legs[2]!, this.legs[0]!, this.head]
    for (let i = 0; i < order.length; i++) this.flip.setChildIndex(order[i]!, i)
    // ears over or under the head graphic
    const hOrder: Container[] = f === 'side'
      ? [this.earA, this.headG, this.earB, this.blinkG, this.moodG]
      : L.earsOver ? [this.headG, this.earA, this.earB, this.blinkG, this.moodG] : [this.earA, this.earB, this.headG, this.blinkG, this.moodG]
    for (let i = 0; i < hOrder.length; i++) this.head.setChildIndex(hOrder[i]!, i)
  }

  private applyPose() {
    const p = this.spec.parts[this.facing]
    this.torso.context = this.pose === 'sit' ? p.bodySit : p.body
  }
}
