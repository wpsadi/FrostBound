/**
 * Station work, made visible from the village (wave-7 review #11) + overheard villagers (#7).
 *  - friends inside a station gather on its ring, facing the pillar, with little working poses
 *    (a quill ✍️, a cocoa sip + steam, a ❓ after a miss);
 *  - a progress lantern hangs beside each station: it fills from the shared puzzle state (where the
 *    kind has a measurable one), flickers while someone works, and blazes gold once solved;
 *  - a call for help rings the station's bell (spatial) and raises a pulsing beacon + 🔔 over it;
 *  - a villager's reply shows as a speech bubble over them for anyone within OVERHEAR_R tiles.
 * The engine owns one instance: `update()` once per frame, `slotFor()` inside updateRemotes.
 */
import { textRes } from './textres'
import { Container, Graphics, Sprite, Text, type Texture } from 'pixi.js'
import type { PublicActivity } from '@/lib/game/public'
import { collab, helpActive, OVERHEAR_R } from '@/lib/collab'
import { me, type useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import type { CharacterView } from './characters'
import { font, type Layers } from './map'
import { S, mix, type Pal } from './palette'
import { stationsOf } from './interact'

type GameState = ReturnType<typeof useGame.getState>
type Room = NonNullable<GameState['room']>
type Spawner = { spawn(x: number, y: number, o: { vx?: number; vy?: number; life: number; s0: number; s1: number; a0?: number; tint?: number; grav?: number; wob?: number }): void } | null
type Actor = { x: number; z: number; view: CharacterView }

export type CollabFrame = {
  room: Room; g: GameState; pal: Pal; meName: string; calm: boolean
  stations: readonly { id: string; x: number; y: number; status: string }[] // px, as the engine's stations
  npc(id: string): Actor | null
  remote(u: string): Actor | null
  sparks: Spawner; puffs: Spawner
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
/** 0..1 from a station's shared state, or null when its kind has no measurable shared progress. */
export function stationProgress(a: PublicActivity, sh: Record<string, unknown> | undefined): number | null {
  const s = sh ?? {}
  const keys = Object.keys(s)
  const cnt = (pre: string, ok: (v: unknown) => boolean = (v) => !!v) => keys.filter((k) => k.startsWith(pre) && ok(s[k])).length
  const k = (n: number, of: number) => Math.max(0, Math.min(1, of > 0 ? n / of : 0))
  switch (a.kind) {
    case 'hidden': return k(cnt('found:'), a.data.required)
    case 'match': return k(cnt(`pair:${num(s['match:attempt'])}:`), a.data.pairs.length)
    case 'quiz': return k(num(s.q), a.data.questions.length)
    case 'sketch': return k(cnt('feat:', (v) => v === true), a.data.features.length)
    case 'catch': return k(keys.filter((x) => x.startsWith('catch:')).reduce((t, x) => t + num(s[x]), 0), a.data.target)
    case 'rhythm': return k(Math.max(0, ...keys.filter((x) => x.startsWith('rhythm:')).map((x) => num((s[x] as { hits?: unknown } | null)?.hits))), a.data.required)
    case 'count': return k(cnt('mark:'), a.data.answer)
    default: return null
  }
}

type Lantern = {
  id: string; x: number; y: number
  root: Container; swing: Container; body: Graphics; fill: Graphics; glow: Sprite
  shown: number; want: number; measured: boolean; done: boolean; drawn: string
  helpAt: number; beacon: Graphics; bell: Text
}
type Slot = { x: number; z: number; fx: number; fz: number }

const LW = 14, LH = 18 // lantern glass (px)

export class CollabFx {
  private lanterns: Lantern[] = []
  private key = ''
  private slots = new Map<string, Slot>()
  private seenSay = 0
  private pose = new Map<string, number>() // username -> next working-pose time
  private missSeen = new Map<string, number>() // activityId -> act result `at` already reacted to
  private t = 0

  constructor(private L: Layers, private glowTex: Texture) {}

  /** A friend inside a station stands here (world units) and faces (fx, fz); null = their own position. */
  slotFor(u: string): Slot | null { return this.slots.get(u) ?? null }

  destroy() {
    for (const l of this.lanterns) { l.root.destroy({ children: true }); l.glow.destroy(); l.beacon.destroy(); l.bell.destroy() }
    this.lanterns = []
    this.slots.clear()
    this.key = ''
  }

  update(dt: number, f: CollabFrame) {
    this.t += dt
    this.syncLanterns(f)
    this.gather(f)
    this.updateLanterns(dt, f)
    this.overhear(f)
  }

  // ---------------------------------------------------------------- lanterns + help beacons
  private syncLanterns(f: CollabFrame) {
    const key = f.stations.map((s) => `${s.id}@${s.x},${s.y}`).join('|')
    if (key === this.key) return
    this.destroy()
    this.key = key
    for (const s of f.stations) {
      const root = new Container()
      const bx = s.x + 50, by = s.y - 4
      root.position.set(bx, by)
      root.zIndex = by
      // a crooked iron post with a little arm; the lantern swings from the arm's tip
      const post = new Graphics()
        .moveTo(0, 0).lineTo(0, -58).quadraticCurveTo(0, -66, -8, -66).lineTo(-14, -66)
        .stroke({ width: 3, color: 0x2b2233, cap: 'round' })
        .ellipse(0, 1, 6, 2.5).fill({ color: 0x000000, alpha: 0.25 })
      const swing = new Container()
      swing.position.set(-14, -66)
      const body = new Graphics()
      const fill = new Graphics()
      swing.addChild(fill, body)
      root.addChild(post, swing)
      this.L.actors.addChild(root)
      const glow = new Sprite(this.glowTex)
      glow.anchor.set(0.5)
      glow.blendMode = 'add'
      glow.position.set(bx - 14, by - 66 + 14)
      glow.alpha = 0
      this.L.lights.addChild(glow)
      const beacon = new Graphics()
      beacon.position.set(s.x, s.y)
      this.L.decal.addChild(beacon)
      const bell = new Text({ text: '🔔', style: { fontFamily: font.sans, fontSize: 26 }, resolution: textRes() })
      bell.anchor.set(0.5, 1)
      bell.position.set(s.x, s.y - 128)
      bell.visible = false
      this.L.ui.addChild(bell)
      this.lanterns.push({ id: s.id, x: s.x, y: s.y, root, swing, body, fill, glow, shown: 0, want: 0, measured: false, done: false, drawn: '', helpAt: 0, beacon, bell })
    }
  }

  private updateLanterns(dt: number, f: CollabFrame) {
    const { room, g, pal, calm } = f
    const t = this.t
    const now = Date.now()
    const acts = stationsOf(room)
    for (const l of this.lanterns) {
      const a = acts.find((s) => s.a.id === l.id)?.a
      const st = f.stations.find((s) => s.id === l.id)
      const done = room.activities[l.id]?.status === 'done'
      const prog = a ? stationProgress(a, g.shared[l.id]) : null
      const working = (g.presence[l.id]?.length ?? 0) > 0
      l.measured = prog !== null
      l.want = done ? 1 : prog ?? 0
      l.done = done
      l.shown += (l.want - l.shown) * (1 - Math.exp(-dt * 4))
      const locked = st?.status === 'locked'
      // glass + frame, redrawn only when the look changes
      const lvl = Math.round(l.shown * 40)
      const look = `${lvl}|${done}|${working}|${locked}|${pal.glow}`
      if (look !== l.drawn) {
        l.drawn = look
        const lit = done ? pal.gold : pal.glow
        l.fill.clear()
          .roundRect(-LW / 2, 6, LW, LH, 3).fill({ color: 0x141020, alpha: 0.85 })
        const h = (LH - 2) * (done ? 1 : l.shown)
        if (h > 0.5) l.fill.roundRect(-LW / 2 + 1, 6 + LH - 1 - h, LW - 2, h, 2).fill({ color: lit, alpha: 0.95 })
        if (!done && l.measured) for (const q of [0.25, 0.5, 0.75]) l.fill.moveTo(-LW / 2 + 1, 6 + LH - 1 - (LH - 2) * q).lineTo(-LW / 2 + 4, 6 + LH - 1 - (LH - 2) * q).stroke({ width: 1, color: 0xffffff, alpha: 0.35 })
        l.body.clear()
          .moveTo(0, 0).lineTo(0, 3).stroke({ width: 1.5, color: 0x2b2233 })
          .roundRect(-LW / 2 - 2, 3, LW + 4, 4, 2).fill({ color: done ? mix(pal.gold, 0x3a2a10, 0.3) : 0x3a3046 })
          .roundRect(-LW / 2, 6, LW, LH, 3).stroke({ width: 2, color: done ? pal.gold : 0x3a3046 })
          .moveTo(0, 6).lineTo(0, 6 + LH).stroke({ width: 1, color: 0x3a3046, alpha: 0.6 })
          .roundRect(-LW / 2 - 1, 6 + LH, LW + 2, 3, 1.5).fill({ color: done ? mix(pal.gold, 0x3a2a10, 0.3) : 0x3a3046 })
        l.root.alpha = locked && !done ? 0.55 : 1
      }
      // sway in the wind; a little jig while friends work inside
      l.swing.rotation = calm ? 0 : Math.sin(t * 1.3 + l.x * 0.01) * 0.07 + (working ? Math.sin(t * 7) * 0.03 : 0)
      const flick = calm ? 1 : 0.85 + Math.sin(t * 11 + l.x) * 0.08 + Math.sin(t * 7.3) * 0.07
      l.glow.tint = done ? pal.gold : pal.glow
      l.glow.alpha = (done ? 0.85 + Math.sin(t * 2.4) * 0.12 : (0.12 + l.shown * 0.6 + (working ? 0.15 : 0)) * flick)
      l.glow.scale.set(done ? 0.95 + Math.sin(t * 2.4) * 0.05 : 0.45 + l.shown * 0.4)
      if (done && !calm && Math.random() < dt * 1.5) f.sparks?.spawn(l.glow.x + (Math.random() - 0.5) * 10, l.glow.y - 8, { vy: -26, life: 1.3, s0: 0.28, s1: 0.04, tint: pal.gold, wob: 12 })

      // ---- call for help: bell rings (spatial), beacon rings pulse outward, a 🔔 bobs over the station
      const h = helpActive(l.id, now)
      if (h && h.at !== l.helpAt) {
        l.helpAt = h.at
        sfx.play('bell', { volume: 0.7, at: { x: l.x / S, z: l.y / S } })
        if (!calm) for (let i = 0; i < 14; i++) f.sparks?.spawn(l.x + (Math.random() - 0.5) * 60, l.y - 20, { vx: (Math.random() - 0.5) * 60, vy: -80 - Math.random() * 60, life: 1.4, s0: 0.4, s1: 0.05, tint: pal.gold, wob: 16 })
      }
      l.beacon.clear()
      l.bell.visible = !!h && !done
      if (h && !done) {
        const age = (now - h.at) / 1000
        const fade = Math.min(1, Math.max(0, 25 - age) / 4)
        for (let i = 0; i < 3; i++) {
          const ph = calm ? 0.5 : ((t * 0.7 + i / 3) % 1)
          const r = 40 + ph * 70
          l.beacon.ellipse(0, 0, r, r * 0.42).stroke({ width: 3, color: pal.gold, alpha: (1 - ph) * 0.8 * fade })
        }
        l.beacon.rect(-9, -150, 18, 150).fill({ color: pal.gold, alpha: 0.12 * fade })
        l.bell.alpha = fade
        l.bell.y = l.y - 128 + (calm ? 0 : Math.sin(t * 5) * 4)
        l.bell.rotation = calm ? 0 : Math.sin(t * 14) * 0.25 * Math.max(0, 1 - age / 3)
      }
    }
  }

  // ---------------------------------------------------------------- friends gather on the ring
  private gather(f: CollabFrame) {
    this.slots.clear()
    const { g, meName } = f
    const t = this.t
    for (const s of f.stations) {
      const users = (g.presence[s.id] ?? []).filter((u) => u !== meName).sort()
      const n = users.length
      if (!n) continue
      const cx = s.x / S, cz = s.y / S
      const R = 54 / S
      users.forEach((u, i) => {
        // spread over the front arc (never behind the pillar), centre first
        const a = Math.PI / 2 + (n === 1 ? 0 : (i / (n - 1) - 0.5) * Math.min(Math.PI * 1.1, 0.75 * n))
        this.slots.set(u, { x: cx + Math.cos(a) * R, z: cz + Math.sin(a) * R * 0.55 + 0.25, fx: cx, fz: cz })
        const ch = f.remote(u)
        if (!ch) return
        // working poses, now and then
        const next = this.pose.get(u) ?? 0
        if (t > next) {
          this.pose.set(u, t + 3.5 + Math.random() * 4)
          if (next === 0) return
          const r = Math.random()
          if (r < 0.45) ch.view.setEmote('✍️')
          else if (r < 0.75) {
            ch.view.gesture('sip')
            if (!f.calm) for (let k = 0; k < 4; k++) f.puffs?.spawn(ch.x * S + 6, ch.z * S - 44 - k * 3, { vy: -22, life: 1.6, s0: 0.1, s1: 0.4, a0: 0.5, tint: 0xffffff, wob: 10 })
          } else ch.view.setEmote(f.pal.theme === 'dark' ? '🕯️' : '🤔')
        }
      })
      // a miss by someone inside: a ❓ over their head
      const res = g.results[s.id]
      if (res && !res.ok && this.missSeen.get(s.id) !== res.at) {
        this.missSeen.set(s.id, res.at)
        if (Date.now() - res.at < 4000 && users.includes(res.by)) { const ch = f.remote(res.by); ch?.view.setEmote('❓'); ch?.view.gesture('flinch') }
      }
    }
  }

  // ---------------------------------------------------------------- overheard villagers
  private overhear(f: CollabFrame) {
    const says = collab.says
    if (!says.length || says[says.length - 1]!.seq <= this.seenSay) return
    const now = Date.now()
    for (const s of says) {
      if (s.seq <= this.seenSay) continue
      this.seenSay = s.seq
      if (now - s.at > 8000) continue
      const n = f.npc(s.npcId)
      if (!n || Math.hypot(n.x - me.p[0], n.z - me.p[2]) > OVERHEAR_R) continue
      n.view.setBubble(s.text)
      n.view.gesture('laugh')
    }
  }
}
