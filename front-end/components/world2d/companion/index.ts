/**
 * Companions — "play along with your AI agent". Each paired agent shows up in the village as a pet that
 * trots after its owner, and plays out every `companion:act` the moment it arrives (walks to a station and
 * sits there thinking, hops with confetti on a solve, droops its ears on a miss, chats with villagers,
 * carries a glowing clue orb to the clue board…). Everyone in the room sees every pet.
 *
 * Driven by `useGame().companions` (state) + `companionBus` (one-shot acts). The engine owns one instance
 * per scene and calls update() each frame; nothing here allocates per frame.
 */
import { Container, Sprite } from 'pixi.js'
import { PLAZA, PLAZA_RADIUS } from '@/components/three/world/layout'
import { useGame, companionBus } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { onChatTr, showOriginalNow } from '@/lib/chatTranslate'
import { currentLang } from '@/lib/i18n/client'
import type { Dir } from '../characters'
import type { SoftTex } from '../art'
import { Particles } from '../fx'
import type { Layers } from '../map'
import { S, type Pal } from '../palette'
import { planRoute } from '../route'
import { PetView } from './pet'
import { COMPANION_SPECIES, type CompanionAct, type CompanionKind, type CompanionPublic } from './types'

export type { CompanionPublic, CompanionAct } from './types'

/** What the pets need from the engine. */
export interface PetHost {
  meName(): string
  /** where a player stands (+ facing), if they are in the village */
  ownerAt(name: string): { x: number; z: number; dir: Dir } | null
  npcAt(id: string): { x: number; z: number } | null
  /** a villager answers (speech bubble + voice), turning towards (x, z) */
  npcSay(id: string, text: string, x: number, z: number): void
  stationAt(id: string): { x: number; z: number } | null
  collide(x: number, z: number): [number, number]
  onScreen(x: number, z: number): boolean
  /** dev only: walk the local player somewhere (keeps the camera on the scripted pet) */
  walkMe?(x: number, z: number): void
}

type Ent = {
  id: string
  c: CompanionPublic
  view: PetView
  /** displayed + desired positions (world units); displayed eases to desired like remote players */
  x: number; z: number; dx: number; dz: number
  route: [number, number][]
  arrive: (() => void) | null
  stayUntil: number
  thinkUntil: number
  following: boolean
  still: number
  nextGroom: number
  face: Dir | null
  gone: number
  label: string
  orb: Container | null
  /** trot speed for the current walk (paced to the server's eta), 0 = default */
  pace: number
  step: number
  foot: number
  orbFly: { x0: number; y0: number; x1: number; y1: number; t: number; text: string } | null
  later: { at: number; fn: () => void }[]
}

const TROT = 5.2
const RUN = 8
const trunc = (s: unknown, n: number) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t
}
const EMOTES: Record<string, string> = {
  wave: '👋', hi: '👋', hello: '👋', heart: '❤️', love: '❤️', cheer: '🎉', party: '🎉', celebrate: '🎉', yay: '🎉',
  dance: '💃', bow: '🙇', jump: '⭐', spin: '🌀', sit: '🐾', wag: '💛',
  think: '🤔', thinking: '🤔', hmm: '🤔', laugh: '😂', lol: '😂', wow: '😮', surprised: '😮', snow: '❄️', snowflake: '❄️',
  star: '⭐', sparkle: '✨', magic: '✨', tree: '🎄', gift: '🎁', cocoa: '☕', bell: '🔔', sleep: '💤', thumbsup: '👍', ok: '👍',
  sad: '🥺', clap: '👏', music: '🎵', ghost: '👻', moon: '🌙', candle: '🕯️', paw: '🐾',
}
const emojiFor = (name: unknown) => {
  const n = String(name ?? '').trim()
  if (!n) return '✨'
  if (/\p{Extended_Pictographic}/u.test(n)) return [...n].slice(0, 2).join('')
  return EMOTES[n.toLowerCase()] ?? '✨'
}
const CONFETTI = [0xff5a6e, 0xffd23f, 0x4fd1a5, 0x5aa9ff, 0xc77dff, 0xffffff, 0xff9f43]

export class Companions {
  private ents = new Map<string, Ent>()
  private last: Record<string, CompanionPublic> | null = null
  private t = 0
  private unsub: () => void
  /** chat line id → (pet id, when it spoke): a chat:tr for it re-says the bubble in my language */
  private said = new Map<string, { pet: string; at: number }>()
  private unsubTr: () => void
  private confetti: Particles
  private level = 0
  private tintV = 0xffffff
  /** little paw prints in the snow (pooled, fade as the snow fills them in) */
  private paws: { s: Sprite; t: number }[] = []
  private pawI = 0
  calm = false

  constructor(
    private L: Layers,
    private soft: SoftTex,
    private pal: Pal,
    private puffs: Particles | null,
    private sparks: Particles | null,
    private host: PetHost,
  ) {
    this.confetti = new Particles(L.over, soft.flake, 90, false)
    for (let i = 0; i < 48; i++) {
      const s = new Sprite(soft.flake)
      s.anchor.set(0.5)
      s.tint = pal.theme === 'dark' ? 0x6d6aa0 : 0x9fb3cf
      s.scale.set(0.32, 0.22)
      s.visible = false
      L.decal.addChild(s)
      this.paws.push({ s, t: 0 })
    }
    this.unsub = companionBus.on((a) => this.act(a))
    this.unsubTr = onChatTr((m) => {
      const s = this.said.get(m.id)
      if (!s || performance.now() - s.at > 8000 || m.lang !== currentLang() || showOriginalNow()) return
      const e = this.ents.get(s.pet)
      if (e && e.gone < 0) e.view.bubble(trunc(m.text, 90))
    })
  }

  /** anything animating (keeps the engine out of its 30 fps idle cap) */
  get busy() {
    for (const e of this.ents.values()) if (e.route.length || e.gone >= 0 || e.orbFly || e.view.busy || Math.abs(e.dx - e.x) + Math.abs(e.dz - e.z) > 0.02) return true
    return false
  }

  /** positions for the critters / weather (they scatter / react around walkers) */
  walkers(out: { x: number; z: number }[]) { for (const e of this.ents.values()) if (e.gone < 0) out.push(e) }

  quality(level: number) { this.level = level }
  tint(c: number) { this.tintV = c; for (const e of this.ents.values()) e.view.root.tint = c }

  /** Tap on a pet (owner only) → `fb:companion-card` {id}. True when the tap was a pet. */
  tap(wx: number, wz: number): boolean {
    const meName = this.host.meName()
    let best: Ent | null = null, bd = 0.85
    for (const e of this.ents.values()) {
      if (e.gone >= 0 || e.c.owner !== meName) continue
      const d = Math.hypot(wx - e.x, (wz - (e.z - 0.45)) * 1.3)
      if (d < bd) { bd = d; best = e }
    }
    if (!best) return false
    best.view.hop(1, 7)
    best.view.emote(best.c.kind === 'claude' ? '🐾' : '😺')
    sfx.play('pop', { volume: 0.5 })
    window.dispatchEvent(new CustomEvent('fb:companion-card', { detail: { id: best.id } }))
    return true
  }

  // ------------------------------------------------------------------ store sync
  private sync() {
    const cur = useGame.getState().companions
    if (cur === this.last) return
    this.last = cur
    for (const id in cur) {
      const c = cur[id]!
      const e = this.ents.get(id)
      if (!e) this.spawn(c)
      else if (e.gone < 0) { e.c = c; this.relabel(e) }
    }
    for (const [id, e] of this.ents) if (!cur[id] && e.gone < 0) this.despawn(e)
  }

  private spawn(c: CompanionPublic): Ent {
    const animal = COMPANION_SPECIES[c.kind]?.animal ?? 'dog'
    const view = new PetView(animal, this.pal.theme, this.soft.glow)
    view.calm = this.calm
    view.root.tint = this.tintV
    // pop out of the snow right beside the owner (or where the server says it is)
    const o = this.host.ownerAt(c.owner)
    let x = c.x, z = c.z
    if (o) { const off = this.offset(o); x = o.x + off[0]; z = o.z + off[1] }
    else if (!Number.isFinite(x) || !Number.isFinite(z)) { x = 0; z = 8 }
    const e: Ent = {
      id: c.id, c, view, x, z, dx: x, dz: z, route: [], arrive: null, stayUntil: 0, thinkUntil: 0, following: false,
      still: 0, nextGroom: this.t + 5 + Math.random() * 6, face: null, gone: -1, label: '', orb: null, pace: 0, step: 0, foot: 1, orbFly: null, later: [],
    }
    this.ents.set(c.id, e)
    view.root.position.set(x * S, z * S)
    this.L.actors.addChild(view.root)
    this.relabel(e)
    view.pop()
    view.hop(1, 16)
    view.happy(1.6)
    this.poof(x, z, true)
    sfx.play('magic', { volume: 0.55, at: { x, z } })
    sfx.play('pop', { volume: 0.6, pitch: 1.3, at: { x, z } })
    return e
  }

  private despawn(e: Ent) {
    e.gone = 0
    e.route = []
    e.arrive = null
    e.view.setThinking(false)
    e.view.wave(1.1)
    e.view.emote('👋')
    this.dropOrb(e)
  }

  private relabel(e: Ent) {
    const c = e.c
    const sp = COMPANION_SPECIES[c.kind] ?? COMPANION_SPECIES.claude
    const label = `${trunc(c.name, 18)} · ${trunc(c.owner, 14)}'s ${sp.brand} ${sp.animal}`
    if (label !== e.label) { e.label = label; e.view.setName(label) }
    e.view.setDot(!c.connected ? 'off' : c.paused ? 'idle' : c.state)
    e.view.setSleepy(c.paused || !c.connected)
    e.view.root.alpha = c.connected ? 1 : 0.62
  }

  private offset(o: { dir: Dir }): [number, number] {
    // a little behind and to the side of where the owner is facing
    switch (o.dir) {
      case 'up': return [0.95, 1.05]
      case 'down': return [-0.95, -0.85]
      case 'left': return [1.1, 0.55]
      case 'right': return [-1.1, 0.55]
    }
  }

  private poof(x: number, z: number, big: boolean) {
    const px = x * S, py = z * S
    const n = this.level >= 2 ? 6 : big ? 14 : 9
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2
      this.puffs?.spawn(px + Math.cos(a) * 6, py - 6 + Math.sin(a) * 3, { vx: Math.cos(a) * (50 + Math.random() * 40), vy: Math.sin(a) * 18 - 30 - Math.random() * 30, grav: 60, life: 0.8 + Math.random() * 0.3, s0: 0.22, s1: 0.5, a0: 0.95 })
    }
    if (this.calm) return
    for (let i = 0; i < (big ? 10 : 5); i++) {
      this.sparks?.spawn(px + (Math.random() - 0.5) * 34, py - 10 - Math.random() * 26, { vx: (Math.random() - 0.5) * 50, vy: -40 - Math.random() * 50, life: 0.9 + Math.random() * 0.5, s0: 0.42, s1: 0.05, tint: i % 3 === 0 ? 0xffffff : this.pal.glow, wob: 14 })
    }
  }

  private burstConfetti(x: number, z: number) {
    if (this.calm) return
    const px = x * S, py = z * S - 26
    const n = this.level >= 2 ? 14 : 30
    for (let i = 0; i < n; i++) {
      this.confetti.spawn(px + (Math.random() - 0.5) * 10, py, { vx: (Math.random() - 0.5) * 170, vy: -110 - Math.random() * 110, grav: 260, life: 1.2 + Math.random() * 0.6, s0: 0.42, s1: 0.3, a0: 1, tint: CONFETTI[i % CONFETTI.length]!, wob: 40 })
    }
    for (let i = 0; i < 8; i++) this.sparks?.spawn(px + (Math.random() - 0.5) * 30, py - Math.random() * 20, { vx: (Math.random() - 0.5) * 60, vy: -50 - Math.random() * 40, life: 1, s0: 0.5, s1: 0.05, tint: this.pal.gold, wob: 10 })
  }

  // ------------------------------------------------------------------ acts
  private goTo(e: Ent, x: number, z: number, arrive: (() => void) | null) {
    e.following = false
    e.stayUntil = 0
    const pts = planRoute(e.dx, e.dz, x, z)
    e.route = pts.length ? pts : [[x, z]]
    e.arrive = arrive
    e.pace = 0
    e.view.setPose('stand')
  }

  private act(a: CompanionAct) {
    let e = this.ents.get(a.id)
    if (!e) {
      const c = useGame.getState().companions[a.id]
      if (!c) return
      e = this.spawn(c)
      this.last = null
    }
    if (e.gone >= 0) return
    const d = a.data ?? {}
    const t = this.t
    const v = e.view
    const at = { x: e.x, z: e.z }
    switch (a.action) {
      case 'walk': {
        // the server sends its goal (+ coarse waypoints and an eta); we trot there on our own A* and pace it to the eta
        const st = d.stationId ? this.host.stationAt(String(d.stationId)) : null
        const path = Array.isArray(d.path) ? (d.path as [number, number][]) : null
        const end = path && path.length ? path[path.length - 1] : null
        let x = Number(d.x), z = Number(d.z)
        if ((!Number.isFinite(x) || !Number.isFinite(z)) && end) { x = Number(end[0]); z = Number(end[1]) }
        if ((!Number.isFinite(x) || !Number.isFinite(z)) && st) { x = st.x; z = st.z + 1.3 }
        if (!Number.isFinite(x) || !Number.isFinite(z)) return
        this.goTo(e, x, z, () => { e.stayUntil = this.t + 8 })
        const eta = Number(d.eta)
        if (Number.isFinite(eta) && eta > 300) {
          let len = 0, px = e.dx, pz = e.dz
          for (const [rx, rz] of e.route) { len += Math.hypot(rx - px, rz - pz); px = rx; pz = rz }
          e.pace = Math.max(3, Math.min(10, len / (eta / 1000)))
        }
        v.emote('🐾')
        // a thought bubble says where it is heading (and why, when the agent shared it)
        { const why = trunc(d.reasoning, 80), ttl = trunc(d.title, 40); if (why) v.bubble(`💭 ${why}`); else if (ttl) v.bubble(`📍 ${ttl}`) }
        break
      }
      case 'open': {
        const st = d.stationId ? this.host.stationAt(String(d.stationId)) : null
        e.thinkUntil = t + 30
        v.setThinking(true)
        const sit = () => { e.stayUntil = this.t + 30; e.face = 'up'; v.setDir('up'); v.setPose('sit') }
        if (st && Math.hypot(st.x - e.dx, st.z + 1.3 - e.dz) > 0.6) this.goTo(e, st.x, st.z + 1.3, sit)
        else sit()
        sfx.play('open', { volume: 0.35, at })
        break
      }
      case 'read':
        e.thinkUntil = t + 5
        v.setThinking(true)
        v.emote('📖')
        if (!e.route.length) v.setPose('sit')
        break
      case 'try': {
        // working animation: sits, thinking dots, pencil emote + the answer it is trying, in its own words
        e.thinkUntil = t + 25
        v.setThinking(true)
        v.emote('✏️')
        const ans = trunc(d.answer, 40), why = trunc(d.reasoning, 70)
        v.bubble(why ? `💭 ${why}` : ans ? `✏️ ${ans}` : '✏️ …')
        if (!e.route.length) v.setPose('sit')
        sfx.play('pop', { volume: 0.25, pitch: 1.1, at })
        break
      }
      case 'oracle': {
        e.thinkUntil = 0
        v.setThinking(false)
        v.emote('🔮')
        v.flash(0xb28cff)
        v.hop(1, 10)
        const h = trunc(d.hint, 80)
        v.bubble(h ? `🔮 ${h}` : '🔮')
        sfx.play('magic', { volume: 0.35, at })
        e.stayUntil = t + 6
        break
      }
      case 'bell':
        v.emote('🔔')
        v.hop(2, 9)
        v.wave(1.6)
        sfx.play('bell', { volume: 0.4, at })
        e.stayUntil = t + 6
        break
      case 'nap':
        v.emote('💤')
        v.setPose('sit'); e.still = 3; v.doze(5)
        e.thinkUntil = 0
        v.setThinking(false)
        break
      case 'wake':
        v.emote('🐾')
        v.setPose('stand')
        v.happy(1.8); v.hop(1, 10)
        break
      case 'think':
        e.thinkUntil = t + 14
        v.setThinking(true)
        if (!e.route.length) v.setPose('sit')
        break
      case 'solve':
        e.thinkUntil = 0
        v.setThinking(false)
        v.happy(2.8)
        v.hop(3, 12)
        v.flash(0xffd36b)
        v.emote('🎉')
        { const ttl = trunc(d.title, 40); v.bubble(ttl ? `✓ ${ttl}` : '✓') }
        this.burstConfetti(e.x, e.z)
        sfx.play('success', { volume: 0.45, at })
        sfx.play('cheer', { volume: 0.35, at })
        e.stayUntil = t + 2.6
        break
      case 'fail':
        e.thinkUntil = 0
        v.setThinking(false)
        v.sad(3.4)
        v.emote('💧')
        { const fb = trunc(d.feedback, 60); v.bubble(fb ? `✗ ${fb}` : '✗ Hmm…') }
        sfx.play('fail', { volume: 0.3, at })
        if (e.stayUntil > t + 3.5) e.stayUntil = t + 3.5
        break
      case 'talk': {
        const id = String(d.npcId ?? '')
        const npc = id ? this.host.npcAt(id) : null
        const say = trunc(d.text, 70)
        const reply = trunc(d.reply, 90)
        const speak = () => {
          const n = id ? this.host.npcAt(id) : null
          if (n) { e.face = Math.abs(n.x - e.x) > Math.abs(n.z - e.z) ? (n.x > e.x ? 'right' : 'left') : n.z > e.z ? 'down' : 'up'; v.setDir(e.face) }
          if (say) v.bubble(say)
          sfx.play('pop', { volume: 0.4, pitch: e.c.kind === 'claude' ? 0.9 : 1.25, at: { x: e.x, z: e.z } })
          e.stayUntil = this.t + 6
          if (reply && id) e.later.push({ at: this.t + Math.min(3.2, 1.2 + say.length * 0.03), fn: () => this.host.npcSay(id, reply, e.x, e.z) })
        }
        v.emote('💬')
        if (npc && Math.hypot(npc.x - e.dx, npc.z - e.dz) > 2.2) {
          const ang = Math.atan2(e.dz - npc.z, e.dx - npc.x)
          this.goTo(e, npc.x + Math.cos(ang) * 1.3, npc.z + Math.sin(ang) * 1.3, speak)
        } else speak()
        break
      }
      case 'clue': {
        const text = trunc(d.text, 60)
        this.holdOrb(e)
        sfx.play('magic', { volume: 0.4, at })
        const [bx, , bz] = PLAZA.clueBoard
        this.goTo(e, bx, bz + 1.7, () => {
          e.face = 'up'
          v.setDir('up')
          e.stayUntil = this.t + 4
          const o = e.orb
          if (o) e.orbFly = { x0: o.x, y0: o.y, x1: bx * S, y1: bz * S - 64, t: 0, text }
          else if (text) v.bubble(`📌 ${text}`)
        })
        break
      }
      case 'chat':
        if (d.text) {
          v.bubble(trunc(d.text, 90)); sfx.play('pop', { volume: 0.35, at })
          if (d.id) { this.said.set(String(d.id), { pet: a.id, at: performance.now() }); if (this.said.size > 20) this.said.delete(this.said.keys().next().value!) }
        }
        break
      case 'emote': {
        const name = String(d.name ?? d.text ?? '').toLowerCase()
        v.emote(emojiFor(name))
        switch (name) {
          case 'wave': v.wave(1.6); e.still = 3; break
          case 'cheer': v.happy(2.4); v.hop(2, 11); break
          case 'jump': v.hop(1, 16); break
          case 'dance': v.happy(2.6); v.spin(2.4); v.hop(3, 6); break
          case 'spin': v.spin(1.2); break
          case 'bow': v.bow(1.6); break
          case 'sit': v.setPose('sit'); e.still = 3; break
          case 'wag': v.happy(2.4); break
          case 'laugh': v.happy(2); v.hop(2, 5); break
          case 'think': e.thinkUntil = t + 4; break
          case 'sleep': v.setPose('sit'); e.still = 3; v.doze(5); break
          case 'heart': v.happy(1.8); v.hop(1, 8); break
          default: v.hop(1, 8)
        }
        break
      }
      case 'vote': {
        v.emote('🗳️')
        const [vx, , vz] = PLAZA.voteCircle
        const ang = Math.atan2(e.dz - vz, e.dx - vx)
        this.goTo(e, vx + Math.cos(ang) * 2.6, vz + Math.sin(ang) * 2.6, () => { v.hop(1, 10); e.stayUntil = this.t + 5; sfx.play('vote', { volume: 0.4, at: { x: e.x, z: e.z } }) })
        break
      }
    }
  }

  private holdOrb(e: Ent) {
    if (e.orb) return
    const o = new Container()
    const glow = new Sprite(this.soft.glow)
    glow.anchor.set(0.5)
    glow.blendMode = 'add'
    glow.tint = this.pal.glow
    glow.scale.set(0.32)
    const core = new Sprite(this.soft.spark)
    core.anchor.set(0.5)
    core.blendMode = 'add'
    core.tint = 0xffffff
    core.scale.set(0.6)
    const ball = new Sprite(this.soft.puff)
    ball.anchor.set(0.5)
    ball.tint = this.pal.theme === 'dark' ? 0xbff8ea : 0xfff1b8
    ball.scale.set(0.2)
    o.addChild(glow, ball, core)
    this.L.over.addChild(o)
    e.orb = o
  }

  private dropOrb(e: Ent) {
    if (!e.orb) return
    e.orb.destroy({ children: true })
    e.orb = null
    e.orbFly = null
  }

  // ------------------------------------------------------------------ frame
  update(dt: number) {
    this.t += dt
    const t = this.t
    this.sync()
    this.confetti.update(dt, 0)
    for (const p of this.paws) {
      if (!p.s.visible) continue
      p.t += dt
      if (p.t > 6) p.s.visible = false
      else p.s.alpha = 0.55 * (1 - p.t / 6)
    }
    const k = 1 - Math.exp(-dt * 10)
    for (const e of this.ents.values()) {
      const v = e.view
      if (v.calm !== this.calm) v.calm = this.calm
      // scheduled beats (npc replies)
      if (e.later.length) {
        for (let i = e.later.length - 1; i >= 0; i--) { const l = e.later[i]!; if (l.at <= t) { e.later.splice(i, 1); l.fn() } }
      }
      // goodbye: wave, then vanish in a puff of snow
      if (e.gone >= 0) {
        e.gone += dt
        v.update(dt, 0)
        if (e.gone > 1.15) {
          this.poof(e.x, e.z, true)
          sfx.play('pop', { volume: 0.55, pitch: 0.8, at: { x: e.x, z: e.z } })
          v.destroy()
          this.ents.delete(e.id)
        }
        continue
      }
      // ---- where does it want to be?
      let spd = 0
      if (e.route.length) {
        const [wx, wz] = e.route[0]!
        const ddx = wx - e.dx, ddz = wz - e.dz
        const d = Math.hypot(ddx, ddz)
        let left = 0
        for (let i = 0; i < e.route.length; i++) left += i === 0 ? d : Math.hypot(e.route[i]![0] - e.route[i - 1]![0], e.route[i]![1] - e.route[i - 1]![1])
        spd = e.pace || (left > 7 ? RUN : TROT)
        const step = spd * dt
        if (d <= step) {
          e.dx = wx; e.dz = wz
          e.route.shift()
          if (!e.route.length) { const fn = e.arrive; e.arrive = null; fn?.() }
        } else { e.dx += (ddx / d) * step; e.dz += (ddz / d) * step }
      } else if (t < e.stayUntil) {
        // stays put (sitting at a station, chatting with a villager, at the clue board)
      } else {
        e.face = null
        if (e.thinkUntil < t && e.view.currentPose === 'sit' && e.still < 1) e.view.setPose('stand')
        const o = this.host.ownerAt(e.c.owner)
        let gx = e.c.x, gz = e.c.z
        if (o) { const off = this.offset(o); gx = o.x + off[0]; gz = o.z + off[1] }
        const d = Math.hypot(gx - e.dx, gz - e.dz)
        if (d > 28) {
          // too far to trot: snow-poof over
          this.poof(e.x, e.z, false)
          e.dx = e.x = gx; e.dz = e.z = gz
          this.poof(gx, gz, false)
        } else if (d > 9) {
          this.goTo(e, gx, gz, null)
        } else if (d > (e.following ? 0.25 : 1.1)) {
          e.following = true
          spd = Math.min(RUN, 1.6 + d * 2.2)
          const step = Math.min(d, spd * dt)
          const [cx, cz] = this.host.collide(e.dx + ((gx - e.dx) / d) * step, e.dz + ((gz - e.dz) / d) * step)
          e.dx = cx; e.dz = cz
        } else e.following = false
      }
      // ---- remote-player smoothing: the shown pet eases towards where it wants to be
      const nx = e.x + (e.dx - e.x) * k
      const nz = e.z + (e.dz - e.z) * k
      const mx = nx - e.x, mz = nz - e.z
      const moved = Math.hypot(mx, mz)
      e.x = nx; e.z = nz
      const speed = dt > 0 ? moved / dt : 0
      if (moved > 0.002) {
        e.step += moved
        if (e.step > 0.32) {
          e.step = 0
          e.foot = -e.foot
          if (e.x * e.x + e.z * e.z > PLAZA_RADIUS * PLAZA_RADIUS) {
            const pw = this.paws[this.pawI]!
            this.pawI = (this.pawI + 1) % this.paws.length
            const inv = 1 / moved
            pw.s.position.set(e.x * S - mz * inv * e.foot * 3, e.z * S + mx * inv * e.foot * 3 + 1)
            pw.s.visible = true
            pw.s.alpha = 0.55
            pw.t = 0
          }
        }
      }
      if (moved > 0.004) {
        const ax = Math.abs(mx), az = Math.abs(mz)
        const cur = v.direction
        const horiz = cur === 'left' || cur === 'right'
        const useX = horiz ? ax * 1.25 >= az : ax > az * 1.25
        v.setDir(useX ? (mx > 0 ? 'right' : 'left') : mz > 0 ? 'down' : 'up')
      } else if (e.face) v.setDir(e.face)
      // ---- idle life: sit after a while, the cat grooms, sleepy when paused
      if (speed > 0.3) e.still = 0
      else e.still += dt
      const thinking = e.c.state === 'thinking' || e.thinkUntil > t
      v.setThinking(thinking && e.c.connected)
      if (e.still > 2.6 && (e.c.paused || !e.c.connected || thinking || e.still > 4)) v.setPose('sit')
      if (e.still > 3 && t > e.nextGroom && !thinking) {
        e.nextGroom = t + 9 + Math.random() * 9
        if (e.c.kind === 'chatgpt') v.groom(2.6)
        else v.hop(1, 5)
      }
      const r = v.root
      r.position.set(e.x * S, e.z * S)
      r.zIndex = e.z * S
      const vis = this.host.onScreen(e.x, e.z)
      if (r.visible !== vis) r.visible = vis
      if (vis) v.update(dt, speed)
      // ---- the clue orb
      const o = e.orb
      if (o) {
        const f = e.orbFly
        if (f) {
          f.t += dt / 0.7
          const q = Math.min(1, f.t)
          const ease = q * q * (3 - 2 * q)
          o.position.set(f.x0 + (f.x1 - f.x0) * ease, f.y0 + (f.y1 - f.y0) * ease - Math.sin(Math.PI * q) * 40)
          o.scale.set(1 + Math.sin(Math.PI * q) * 0.4)
          if (q >= 1) {
            for (let i = 0; i < (this.calm ? 4 : 16); i++) this.sparks?.spawn(f.x1 + (Math.random() - 0.5) * 20, f.y1 + (Math.random() - 0.5) * 20, { vx: (Math.random() - 0.5) * 140, vy: (Math.random() - 0.5) * 140 - 30, life: 1.1, s0: 0.5, s1: 0.05, tint: i % 2 ? this.pal.glow : 0xffffff, wob: 10 })
            sfx.play('magic', { volume: 0.5, at: { x: e.x, z: e.z } })
            sfx.play('paper', { volume: 0.4 })
            if (f.text) v.bubble(`📌 ${f.text}`)
            v.happy(2)
            v.hop(1, 9)
            this.dropOrb(e)
          }
        } else {
          o.position.set(e.x * S + (v.direction === 'left' ? -7 : v.direction === 'right' ? 7 : 0), e.z * S - 50 + Math.sin(t * 3) * 2.5 + (r.scale.y - 1) * 0)
          o.scale.set(1 + Math.sin(t * 5) * 0.06)
          if (!this.calm && Math.random() < dt * 8) this.sparks?.spawn(o.x + (Math.random() - 0.5) * 10, o.y + (Math.random() - 0.5) * 10, { vy: -20, life: 0.8, s0: 0.3, s1: 0.04, tint: this.pal.glow, wob: 12 })
        }
      }
    }
  }

  // ------------------------------------------------------------------ dev: scripted demo
  /**
   * `__w2d.spawnTestCompanion('claude' | 'chatgpt')` — fakes a companion for the local player and plays
   * spawn → walk to a station → think → solve → fail → talk → clue → chat + emote → despawn.
   * `window.__petStep` names the current beat (for screenshots).
   */
  async test(kind: CompanionKind, ctx: { station: { id: string; x: number; z: number } | null; npc: { id: string; name: string } | null }) {
    const w = window as unknown as { __petStep?: string }
    const id = `test-${kind}-${Math.random().toString(36).slice(2, 7)}`
    const owner = this.host.meName()
    const base: CompanionPublic = {
      id, owner, kind, name: kind === 'claude' ? 'Biscuit' : 'Mochi', state: 'idle', paused: false, canVote: false, connected: true,
      x: 0, z: 8,
    }
    const o = this.host.ownerAt(owner)
    if (o) { base.x = o.x; base.z = o.z + 1 }
    const put = (patch: Partial<CompanionPublic>) => {
      const cur = useGame.getState().companions
      const c = { ...(cur[id] ?? base), ...patch }
      useGame.setState({ companions: { ...cur, [id]: c } })
    }
    const emit = (action: CompanionAct['action'], data: CompanionAct['data'] = {}) => companionBus.emit({ t: 'companion:act', id, owner, action, data })
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const settle = async (max = 15000) => {
      const t0 = performance.now()
      await sleep(150)
      while (performance.now() - t0 < max) {
        const e = this.ents.get(id)
        if (!e || (!e.route.length && Math.hypot(e.dx - e.x, e.dz - e.z) < 0.05)) return
        await sleep(100)
      }
    }
    const step = (s: string) => { w.__petStep = s; console.info('[pets] step', s) }
    step('spawn')
    put(base)
    await sleep(1800)
    const st = ctx.station
    if (st) {
      step('walk')
      put({ state: 'acting', lastAction: { type: 'walk', label: 'Trotting to a station', at: Date.now() } })
      this.host.walkMe?.(st.x - 1.6, st.z + 2.2)
      emit('walk', { stationId: st.id, x: st.x, z: st.z + 1.3 })
      await sleep(700)
      step('walking')
      await settle()
      step('open')
      put({ state: 'thinking' })
      emit('open', { stationId: st.id })
      await sleep(2600)
      step('solve')
      put({ state: 'acting' })
      emit('solve', { stationId: st.id })
      await sleep(900)
      step('solve-peak')
      await sleep(1500)
      step('fail')
      emit('fail', { stationId: st.id })
      await sleep(1400)
    }
    if (ctx.npc) {
      const n = this.host.npcAt(ctx.npc.id)
      if (n) this.host.walkMe?.(n.x - 2, n.z + 2.4)
      step('talk')
      emit('talk', { npcId: ctx.npc.id, text: `Hi ${ctx.npc.name}! Did you see anyone near the bell tower last night?`, reply: 'Only a shadow with a jingle in its step… and it smelled of cinnamon.' })
      await sleep(400)
      await settle()
      await sleep(1200)
      step('talk-reply')
      await sleep(2400)
    }
    step('clue')
    const [bx, , bz] = PLAZA.clueBoard
    this.host.walkMe?.(bx + 1.8, bz + 3)
    emit('clue', { text: 'Cinnamon prints lead to the bakery' })
    await sleep(600)
    step('clue-carry')
    await settle()
    await sleep(400)
    step('clue-pinned')
    await sleep(1600)
    step('emote')
    put({ state: 'idle' })
    emit('chat', { text: 'We make a good team! 🐾' })
    emit('emote', { name: 'heart' })
    await sleep(1800)
    step('despawn')
    const cur = { ...useGame.getState().companions }
    delete cur[id]
    useGame.setState({ companions: cur })
    await sleep(500)
    step('despawn-poof')
    await sleep(1200)
    step('done')
    return id
  }

  destroy() {
    this.unsub()
    this.unsubTr()
    for (const e of this.ents.values()) { this.dropOrb(e); e.view.destroy() }
    this.ents.clear()
    this.confetti.clear()
  }
}
