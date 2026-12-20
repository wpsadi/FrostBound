/**
 * Frostbound 2D — procedural, original flat-illustrated art.
 * Everything is drawn with Pixi Graphics (outlines + soft two-tone shading) and baked once
 * into textures with renderer.generateTexture. Soft glows / fog / particles come from tiny
 * 2D-canvas gradients. All textures are tracked by the Baker and destroyed with it.
 */
import { Container, Graphics, GraphicsContext, Rectangle, Sprite, Texture, type Renderer, type StrokeStyle } from 'pixi.js'
import { mulberry32 } from '@/components/three/world/layout'
import { mix, shade, type Pal } from './palette'
import { bakeRes, bakeOn } from './textres'
import { bakeCacheKey, cachedBlob, fingerprint, persistTexture, primeBakeCache, textureFromBlob } from './bakecache'

/** A baked texture handle. While `ready` is false the texture is still queued (see Baker.lazy);
 *  sprites made with `sprite()` meanwhile get their real texture swapped in when it lands. */
export type Baked = { tex: Texture; ax: number; ay: number; ready: boolean; users: Sprite[] }
export type Pt = [number, number]

type Job = { seq: number; score: (cx: number, cy: number) => number; run: () => void }
type CtxSystem = { updateGpuContext(c: Graphics['context']): { isBatchable: boolean }; getContextRenderData(c: Graphics['context']): unknown }

/** Where a display object sits in camera space (sum of offsets up to the render group). */
function camPos(o: Container): [number, number] {
  let x = 0, y = 0
  let c: Container | null = o
  while (c && !c.isRenderGroup) { x += c.x; y += c.y; c = c.parent }
  return [x, y]
}

/** Pre-tessellate a Graphics so its first on-screen frame doesn't pay for it. */
export function warmGraphics(renderer: Renderer, g: Graphics) {
  const sys = (renderer as unknown as { graphicsContext?: CtxSystem }).graphicsContext
  if (!sys || g.destroyed) return
  try {
    const gc = sys.updateGpuContext(g.context)
    if (!gc.isBatchable) sys.getContextRenderData(g.context)
  } catch { /* the renderer will do it on first draw */ }
}

/** Warm every Graphics in a subtree (characters share contexts, so repeats are free). */
export function warmTree(renderer: Renderer, root: Container) {
  if (root instanceof Graphics) warmGraphics(renderer, root)
  for (const c of root.children) warmTree(renderer, c)
}

/**
 * Bakes Graphics into textures. With `lazy = true` the expensive part (tessellation +
 * render-to-texture) is queued instead and drained by `pump()` a few ms per frame,
 * nearest-to-camera first, so a weak GPU never blocks the main thread for seconds.
 */
export class Baker {
  readonly textures: Texture[] = []
  lazy = false
  /** called for every sprite whose texture just arrived (fade-in hook) */
  onReady: ((s: Sprite) => void) | null = null
  done = 0
  total = 0
  private jobs: Job[] = []
  private seq = 0
  private dead = false
  constructor(private readonly renderer: Renderer) { void primeBakeCache() }

  /** identical sprites baked in this session share one texture (key -> handle) */
  private memo = new Map<string, Baked>()
  private inflight = 0

  bake(g: Container, res = 2, now = false): Baked {
    const b = g.getLocalBounds()
    const pad = 4
    const frame = new Rectangle(Math.floor(b.x - pad), Math.floor(b.y - pad), Math.ceil(b.width + pad * 2), Math.ceil(b.height + pad * 2))
    const rr = bakeRes(res, frame.width, frame.height)
    const fp = fingerprint(g)
    const key = fp ? bakeCacheKey(fp, frame.width, frame.height, rr, bakeOn()) : null
    if (key) {
      const prev = this.memo.get(key)
      if (prev && (prev.ready || !now)) { g.destroy({ children: true }); return prev }
    }
    const out: Baked = { tex: Texture.EMPTY, ax: -frame.x / frame.width, ay: -frame.y / frame.height, ready: false, users: [] }
    if (key) this.memo.set(key, out)
    const land = (tex: Texture) => {
      try { tex.source.style.minFilter = 'linear' } catch { /* texture already gone */ }
      this.textures.push(tex)
      out.tex = tex
      out.ready = true
      for (const s of out.users) {
        if (s.destroyed) continue
        s.texture = tex
        this.onReady?.(s)
      }
      out.users.length = 0
    }
    const render = () => {
      const tex = this.renderer.generateTexture({ target: g, frame, resolution: rr, antialias: false })
      // pixel art: magnified texels stay hard (the global default is nearest); minified ones are filtered
      // so zooming out never shimmers
      g.destroy({ children: true })
      land(tex)
      if (key) persistTexture(this.renderer, key, tex)
    }
    const run = () => {
      if (this.dead || g.destroyed) return
      const blob = !now && key ? cachedBlob(key) : null
      if (!blob) { render(); return }
      // warm cache hit: decode the PNG off-thread instead of tessellating + rendering
      this.inflight++
      textureFromBlob(blob, frame.width).then(
        (tex) => {
          this.inflight--
          if (this.dead || g.destroyed) { tex.destroy(true); return }
          g.destroy({ children: true })
          land(tex)
        },
        () => { this.inflight--; if (!this.dead && !g.destroyed) try { render() } catch { /* ignore */ } },
      )
    }
    if (!this.lazy || now) { run(); return out }
    this.add((cx, cy) => {
      let best = Infinity
      for (const s of out.users) {
        if (s.destroyed) continue
        const [x, y] = camPos(s)
        const d = Math.hypot(x - cx, y - cy)
        if (d < best) best = d
      }
      return best
    }, run)
    return out
  }

  /** Hide a big Graphics until it has been tessellated off the critical path. */
  warm(g: Graphics, x: number, y: number, r: number) {
    if (!this.lazy) return
    g.visible = false
    this.add((cx, cy) => Math.max(0, Math.hypot(cx - x, cy - y) - r), () => {
      if (this.dead || g.destroyed) return
      warmGraphics(this.renderer, g)
      g.visible = true
    })
  }

  /** Queue any other deferred work (NPC rigs…) with a camera-space anchor. */
  defer(x: number, y: number, run: () => void) {
    if (!this.lazy) { run(); return }
    this.add((cx, cy) => Math.hypot(cx - x, cy - y), () => { if (!this.dead) run() })
  }

  private add(score: Job['score'], run: () => void) {
    this.jobs.push({ seq: this.seq++, score, run })
    this.total++
  }

  get pending() { return this.jobs.length + this.inflight }

  /** Queued jobs within `r` px (camera space) of (cx, cy): what is still missing from the first screenful. */
  pendingNear(cx: number, cy: number, r: number): number {
    let n = this.inflight
    for (const j of this.jobs) if (j.score(cx, cy) <= r) n++
    return n
  }

  /** Run queued jobs for up to `budgetMs` (always at least one), nearest to (cx, cy) first. */
  pump(budgetMs: number, cx: number, cy: number): boolean {
    const t0 = performance.now()
    while (this.jobs.length) {
      let bi = 0, bs = Infinity
      for (let i = 0; i < this.jobs.length; i++) {
        const j = this.jobs[i]!
        const sc = j.score(cx, cy)
        // gentle FIFO bias keeps painter order for things at the same distance
        if (sc < bs - 1e-3 || (Math.abs(sc - bs) <= 1e-3 && j.seq < this.jobs[bi]!.seq)) { bs = sc; bi = i }
      }
      const [job] = this.jobs.splice(bi, 1)
      try { job!.run() } catch (e) { console.warn('[world2d] bake job failed', e) }
      this.done++
      if (performance.now() - t0 >= budgetMs) break
    }
    return this.jobs.length > 0
  }

  /** Bake everything that is still queued right now (tests / non-lazy callers). */
  flush() { while (this.jobs.length) this.pump(1e9, 0, 0) }

  canvas(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): Texture {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const ctx = c.getContext('2d')
    if (ctx) draw(ctx)
    const tex = Texture.from(c, true)
    // gradients (glows, fog, vignette) are meant to be smooth when stretched: keep them bilinear even in nearest-pixel mode
    tex.source.scaleMode = 'linear'
    this.textures.push(tex)
    return tex
  }

  destroy() {
    this.dead = true
    this.jobs.length = 0
    for (const t of this.textures) t.destroy(true)
    this.textures.length = 0
  }
}

export function sprite(b: Baked, x = 0, y = 0, scale = 1): Sprite {
  const s = new Sprite(b.tex)
  if (!b.ready) b.users.push(s)
  s.anchor.set(b.ax, b.ay)
  s.position.set(x, y)
  s.scale.set(scale)
  return s
}

const ol = (p: Pal, w = 2, alpha = 0.9): StrokeStyle => ({ width: w, color: p.outline, alpha, join: 'round', cap: 'round' })

// ------------------------------------------------------------------ canvas textures
export function makeSoftTextures(bk: Baker) {
  const radial = (size: number, stops: [number, number][]) =>
    bk.canvas(size, size, (ctx) => {
      const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
      for (const [o, a] of stops) g.addColorStop(o, `rgba(255,255,255,${a})`)
      ctx.fillStyle = g
      ctx.fillRect(0, 0, size, size)
    })
  const glow = radial(128, [[0, 1], [0.25, 0.55], [0.6, 0.14], [1, 0]])
  const puff = radial(64, [[0, 0.95], [0.5, 0.6], [0.85, 0.12], [1, 0]])
  const flake = radial(16, [[0, 1], [0.45, 0.9], [1, 0]])
  const spark = bk.canvas(32, 32, (ctx) => {
    const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16)
    g.addColorStop(0, 'rgba(255,255,255,1)')
    g.addColorStop(0.3, 'rgba(255,255,255,0.35)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 32, 32)
    ctx.fillStyle = 'rgba(255,255,255,0.95)'
    ctx.beginPath()
    ctx.moveTo(16, 1); ctx.quadraticCurveTo(17.5, 14.5, 31, 16); ctx.quadraticCurveTo(17.5, 17.5, 16, 31)
    ctx.quadraticCurveTo(14.5, 17.5, 1, 16); ctx.quadraticCurveTo(14.5, 14.5, 16, 1)
    ctx.fill()
  })
  const fog = bk.canvas(512, 512, (ctx) => {
    const rnd = mulberry32(77)
    for (let i = 0; i < 26; i++) {
      const x = rnd() * 512, y = rnd() * 512, r = 60 + rnd() * 120
      for (const ox of [-512, 0, 512]) for (const oy of [-512, 0, 512]) {
        const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r)
        g.addColorStop(0, `rgba(255,255,255,${0.16 + rnd() * 0.12})`)
        g.addColorStop(1, 'rgba(255,255,255,0)')
        ctx.fillStyle = g
        ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2)
      }
    }
  })
  const vignette = bk.canvas(256, 256, (ctx) => {
    const g = ctx.createRadialGradient(128, 128, 70, 128, 128, 182)
    g.addColorStop(0, 'rgba(0,0,0,0)')
    g.addColorStop(1, 'rgba(0,0,0,1)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 256, 256)
  })
  const sheen = bk.canvas(256, 64, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 256, 0)
    g.addColorStop(0, 'rgba(255,255,255,0)')
    g.addColorStop(0.42, 'rgba(255,255,255,0.15)')
    g.addColorStop(0.5, 'rgba(255,255,255,0.75)')
    g.addColorStop(0.58, 'rgba(255,255,255,0.15)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 256, 64)
  })
  const aurora = bk.canvas(512, 128, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 128)
    g.addColorStop(0, 'rgba(255,255,255,0)')
    g.addColorStop(0.45, 'rgba(255,255,255,0.8)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.moveTo(0, 64)
    for (let x = 0; x <= 512; x += 16) ctx.lineTo(x, 64 + Math.sin(x / 40) * 26 + Math.sin(x / 13) * 6)
    ctx.lineTo(512, 128); ctx.lineTo(0, 128); ctx.closePath()
    ctx.fill()
  })
  // window light falling onto the snow: a soft trapezoid, narrow at the wall, fanning out and fading
  const spill = bk.canvas(64, 96, (ctx) => {
    const draw = (inset: number, a: number) => {
      const g = ctx.createLinearGradient(0, 0, 0, 96)
      g.addColorStop(0, `rgba(255,255,255,${a})`)
      g.addColorStop(0.55, `rgba(255,255,255,${a * 0.45})`)
      g.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.moveTo(20 + inset, 0); ctx.lineTo(44 - inset, 0); ctx.lineTo(62 - inset * 1.6, 96); ctx.lineTo(2 + inset * 1.6, 96)
      ctx.closePath(); ctx.fill()
    }
    // stacked insets fake a soft penumbra without canvas filters
    for (let i = 0; i < 6; i++) draw(i * 2.2, 0.16)
  })
  return { glow, puff, flake, spark, fog, vignette, sheen, aurora, spill }
}
export type SoftTex = ReturnType<typeof makeSoftTextures>

// ------------------------------------------------------------------ pines
function tier(g: Graphics, p: Pal, by: number, hw: number, h: number, col: number, snowAmt: number, rnd: () => number) {
  const dark = shade(col, 0.68), light = mix(col, 0xffffff, 0.2)
  g.moveTo(-hw, by).lineTo(-hw * 0.14, by - h * 0.92).quadraticCurveTo(0, by - h - 2, hw * 0.14, by - h * 0.92).lineTo(hw, by)
    .quadraticCurveTo(hw * 0.5, by + 7, 0, by + 5).quadraticCurveTo(-hw * 0.5, by + 7, -hw, by).closePath().fill(col).stroke(ol(p))
  g.moveTo(hw * 0.12, by - h * 0.9).lineTo(hw, by).quadraticCurveTo(hw * 0.5, by + 7, 0, by + 5).lineTo(hw * 0.25, by - h * 0.3).closePath().fill({ color: dark, alpha: 0.75 })
  g.moveTo(-hw * 0.78, by + 1).lineTo(-hw * 0.12, by - h * 0.8).lineTo(-hw * 0.36, by + 2).closePath().fill({ color: light, alpha: 0.5 })
  if (snowAmt <= 0) return
  const a = 0.3 + snowAmt * 0.3
  const sy = by - h * (1 - a)
  const ws = hw * a
  g.moveTo(-ws, sy).lineTo(-hw * 0.13, by - h * 0.92).quadraticCurveTo(0, by - h - 3, hw * 0.13, by - h * 0.92).lineTo(ws, sy)
    .quadraticCurveTo(ws * 0.65, sy + 7, ws * 0.3, sy + 1).quadraticCurveTo(0, sy + 8, -ws * 0.35, sy + 1).quadraticCurveTo(-ws * 0.7, sy + 6, -ws, sy)
    .closePath().fill(p.snow).stroke(ol(p, 1.5, 0.45))
  g.poly([hw * 0.1, by - h * 0.9, ws, sy, ws * 0.3, sy + 1], true).fill({ color: p.snowShade, alpha: 0.85 })
  for (let i = 0; i < 3; i++) {
    const x = (rnd() * 1.6 - 0.8) * hw
    const k = x / hw
    g.ellipse(x, by + 5 * (1 - k * k) - 1, 4 + rnd() * 5, 2.5).fill(p.snow)
  }
}

export function makePines(bk: Baker, p: Pal): Baked[] {
  const out: Baked[] = []
  for (let v = 0; v < 5; v++) {
    const rnd = mulberry32(31 + v * 7)
    const g = new Graphics()
    const col = v === 4 ? mix(p.pine, p.pineLight, 0.35) : mix(p.pine, v % 2 ? p.pineDark : p.pineLight, 0.12 * v)
    const snowAmt = [1, 0.6, 1.25, 0.3, 0.9][v]!
    g.ellipse(9, 1, 34, 10).fill({ color: p.shadow, alpha: 0.2 })
    g.roundRect(-5, -16, 10, 18, 2).fill(p.woodDark).stroke(ol(p))
    const tiers: [number, number, number][] = v === 3 ? [[-12, 30, 40], [-34, 24, 36], [-55, 17, 34]] : [[-12, 34, 44], [-36, 27, 38], [-58, 19, 34]]
    for (const [by, hw, h] of tiers) tier(g, p, by, hw, h, col, snowAmt, rnd)
    out.push(bk.bake(g, 1.5))
  }
  return out
}

/** The giant plaza tree. Returns bulb + ornament anchor points (px, relative to the trunk base). */
export function makeBigTree(bk: Baker, p: Pal) {
  const rnd = mulberry32(2512)
  const g = new Graphics()
  g.ellipse(14, 4, 150, 34).fill({ color: p.shadow, alpha: 0.22 })
  g.roundRect(-16, -40, 32, 44, 4).fill(p.woodDark).stroke(ol(p, 3))
  const bulbs: Pt[] = []
  const tiers: [number, number, number][] = []
  for (let i = 0; i < 5; i++) tiers.push([-30 - i * 60, 140 - i * 24, 112 - i * 6])
  const garlandCol = p.theme === 'dark' ? p.glow : p.gold
  const ornCols = [p.red, p.gold, p.blue, p.accent, p.cream]
  for (const [by, hw, h] of tiers) {
    tier(g, p, by, hw, h, p.pine, 0.8, rnd)
    // garland swoop
    const x0 = -hw * 0.82, y0 = by - h * 0.28, cx = 0, cy = by - h * 0.02, x1 = hw * 0.82, y1 = by - h * 0.42
    g.moveTo(x0, y0).quadraticCurveTo(cx, cy, x1, y1).stroke({ width: 4, color: garlandCol, alpha: 0.95, cap: 'round' })
    for (let k = 1; k <= 6; k++) {
      const t = k / 7
      const x = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * cx + t * t * x1
      const y = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * cy + t * t * y1
      bulbs.push([x, y])
    }
    for (let k = 0; k < 5; k++) {
      const y = by - 8 - rnd() * h * 0.5
      const wAt = hw * (1 - (by - y) / h) * 0.8
      const x = (rnd() * 2 - 1) * wAt
      const c = ornCols[Math.floor(rnd() * ornCols.length)]!
      g.circle(x, y, 6.5).fill(c).stroke(ol(p, 1.5))
      g.circle(x - 2, y - 2.2, 2).fill({ color: 0xffffff, alpha: 0.8 })
    }
  }
  const topY = tiers[4]![0] - tiers[4]![2]
  return { baked: bk.bake(g, 1.5), bulbs, topY }
}

export function makeStar(bk: Baker, p: Pal): Baked {
  const g = new Graphics()
  g.star(0, 0, 5, 22, 10).fill(p.theme === 'dark' ? mix(p.glow, 0xffffff, 0.3) : p.gold).stroke(ol(p, 2.5))
  g.star(0, -1, 5, 11, 5).fill({ color: 0xffffff, alpha: 0.55 })
  return bk.bake(g, 2)
}

// ------------------------------------------------------------------ houses
export type HouseArt = { baked: Baked; chimney: Pt | null; windows: Pt[]; eave: Pt[]; door: Pt; lanterns: Pt[] }
export type HouseOpts = { W: number; Hw: number; Hr: number; wall: number; roof: number; seed: number; wings?: boolean; porch?: boolean; big?: boolean }

export function makeHouse(bk: Baker, p: Pal, o: HouseOpts): HouseArt {
  const rnd = mulberry32(o.seed)
  const g = new Graphics()
  const { W, Hw, Hr } = o
  const half = W / 2
  const windows: Pt[] = []
  const eave: Pt[] = []
  const lanterns: Pt[] = []
  g.ellipse(14, -2, half * (o.wings ? 1.75 : 1.15), 16).fill({ color: p.shadow, alpha: 0.2 })

  if (o.wings) {
    // low side wings (woodshed left, little stable right)
    for (const side of [-1, 1]) {
      const ww = W * 0.42, wh = Hw * 0.62
      const x0 = side < 0 ? -half - ww + 10 : half - 10
      g.rect(x0, -wh, ww, wh).fill(shade(o.wall, 0.86)).stroke(ol(p))
      for (let y = -wh + 9; y < -4; y += 9) g.moveTo(x0 + 2, y).lineTo(x0 + ww - 2, y).stroke({ width: 1, color: p.outline, alpha: 0.12 })
      // lean-to roof
      g.poly([x0 - 6, -wh + 4, x0 + ww + 6, -wh + 4, x0 + ww + (side < 0 ? 6 : -10), -wh - 26, x0 + (side < 0 ? 10 : -6), -wh - 26], true).fill(o.roof).stroke(ol(p))
      g.poly([x0 - 8, -wh + 2, x0 + ww + 8, -wh + 2, x0 + ww + (side < 0 ? 4 : -10), -wh - 30, x0 + (side < 0 ? 10 : -4), -wh - 30], true).fill(p.snow).stroke(ol(p, 1.5, 0.5))
      if (side < 0) {
        // stacked firewood
        for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
          const cx = x0 + 14 + c * 13 + (r % 2) * 6, cy = -10 - r * 11
          g.circle(cx, cy, 5.5).fill(p.woodLight).stroke(ol(p, 1.2))
          g.circle(cx, cy, 2).fill(p.woodDark)
        }
      } else {
        g.roundRect(x0 + ww * 0.3, -wh * 0.75, ww * 0.4, wh * 0.75, 4).fill(p.woodDark).stroke(ol(p))
        g.moveTo(x0 + ww * 0.3, -wh * 0.75).lineTo(x0 + ww * 0.7, -4).stroke({ width: 2, color: p.woodLight })
        g.moveTo(x0 + ww * 0.7, -wh * 0.75).lineTo(x0 + ww * 0.3, -4).stroke({ width: 2, color: p.woodLight })
        lanterns.push([x0 + ww * 0.2, -wh * 0.7])
      }
    }
  }

  // foundation + wall
  g.rect(-half, -9, W, 9).fill(p.stone).stroke(ol(p))
  for (let x = -half + 6; x < half; x += 14) g.moveTo(x, -9).lineTo(x, 0).stroke({ width: 1, color: p.outline, alpha: 0.25 })
  g.rect(-half, -Hw, W, Hw - 9).fill(o.wall).stroke(ol(p))
  for (let y = -Hw + 9; y < -10; y += 9) g.moveTo(-half + 2, y).lineTo(half - 2, y).stroke({ width: 1, color: p.outline, alpha: 0.13 })
  g.rect(half - W * 0.16, -Hw + 1, W * 0.16 - 1, Hw - 10).fill({ color: p.outline, alpha: 0.12 })
  // timber corner posts
  g.rect(-half, -Hw, 5, Hw - 9).fill(shade(o.wall, 0.7))
  g.rect(half - 5, -Hw, 5, Hw - 9).fill(shade(o.wall, 0.7))

  // door
  const doorX = (rnd() < 0.5 ? -1 : 1) * (W > 150 ? 0 : W * 0.16)
  const dw = o.big ? 28 : 22, dh = o.big ? 40 : 32
  g.roundRect(doorX - dw / 2, -9 - dh, dw, dh, 9).fill(p.woodDark).stroke(ol(p))
  g.moveTo(doorX, -9 - dh + 4).lineTo(doorX, -10).stroke({ width: 1.2, color: p.outline, alpha: 0.35 })
  g.circle(doorX + dw * 0.3, -9 - dh * 0.45, 1.8).fill(p.gold)
  // wreath
  g.circle(doorX, -9 - dh * 0.72, 7).stroke({ width: 4, color: p.green })
  g.circle(doorX, -9 - dh * 0.72, 7).stroke({ width: 1, color: p.outline, alpha: 0.5 })
  g.poly([doorX - 4, -9 - dh * 0.72 + 6, doorX + 4, -9 - dh * 0.72 + 6, doorX, -9 - dh * 0.72 + 2], true).fill(p.red)
  for (const dx of [-3.5, 3]) g.circle(doorX + dx, -9 - dh * 0.72 - 5, 1.4).fill(p.red)
  // doorstep
  g.roundRect(doorX - dw / 2 - 4, -9, dw + 8, 5, 2).fill(p.stoneLight).stroke(ol(p, 1.2))

  // wind-drifted snow banked against the foundation (soft mounds, shaded underside, a lit crest);
  // its own seed so the rest of the house draws exactly as before
  {
    const dr = mulberry32(o.seed + 7717)
    const x1 = half + 6
    for (let x = -half - 6; x < x1; x += 11 + dr() * 9) {
      if (Math.abs(x - doorX) < dw / 2 + 7) continue
      const rx = 9 + dr() * 10, ry = 4 + dr() * 3.5
      g.ellipse(x + 2, -1.5, rx + 1, ry).fill({ color: p.snowDeep, alpha: 0.5 })
      g.ellipse(x, -3, rx, ry).fill(p.snow)
      g.ellipse(x - rx * 0.25, -3 - ry * 0.45, rx * 0.5, ry * 0.32).fill({ color: 0xffffff, alpha: 0.7 })
    }
  }

  // windows
  const wxs = W > 170 ? [-0.34, -0.17, 0.17, 0.34] : [-0.3, 0.3]
  for (const k of wxs) {
    const wx = k * W
    if (Math.abs(wx - doorX) < dw) continue
    const ww = 22, wh = 20, wy = -Hw * 0.62
    g.roundRect(wx - ww / 2 - 3, wy - wh / 2 - 3, ww + 6, wh + 6, 3).fill(p.woodLight).stroke(ol(p))
    g.rect(wx - ww / 2, wy - wh / 2, ww, wh).fill(p.windowLit)
    g.rect(wx - ww / 2, wy - wh / 2, ww, wh * 0.4).fill({ color: 0xffffff, alpha: 0.25 })
    g.moveTo(wx, wy - wh / 2).lineTo(wx, wy + wh / 2).moveTo(wx - ww / 2, wy).lineTo(wx + ww / 2, wy).stroke({ width: 2, color: p.woodDark })
    // curtains
    g.poly([wx - ww / 2, wy - wh / 2, wx - ww / 2 + 7, wy - wh / 2, wx - ww / 2, wy + 2], true).fill({ color: p.red, alpha: 0.7 })
    g.poly([wx + ww / 2, wy - wh / 2, wx + ww / 2 - 7, wy - wh / 2, wx + ww / 2, wy + 2], true).fill({ color: p.red, alpha: 0.7 })
    g.roundRect(wx - ww / 2 - 5, wy + wh / 2 + 2, ww + 10, 5, 2.5).fill(p.snow).stroke(ol(p, 1, 0.4))
    windows.push([wx, wy])
  }
  if (o.porch) for (const s of [-1, 1]) lanterns.push([doorX + s * (dw / 2 + 9), -9 - dh * 0.8])

  // roof: front gable
  const ov = 12
  const ry = -Hw + 4
  const peak = -Hw - Hr
  g.poly([-half - ov, ry, 0, peak, half + ov, ry], true).fill(o.roof).stroke(ol(p))
  g.poly([0, peak, half + ov, ry, half * 0.15, ry], true).fill({ color: 0x000000, alpha: 0.15 })
  // chimney
  const cxw = half * (0.35 + rnd() * 0.25)
  const chimney: Pt | null = [cxw + (o.big ? 10 : 7.5), peak + Hr * 0.12 - 8]
  // snow blanket
  {
    const bumps = 6
    g.moveTo(-half - ov - 2, ry - 3).lineTo(0, peak - 5).lineTo(half + ov + 2, ry - 3)
    for (let i = bumps; i > 0; i--) {
      const x1 = -half - ov - 2 + ((half + ov + 2) * 2 * (i - 1)) / bumps
      const xm = (x1 + (-half - ov - 2 + ((half + ov + 2) * 2 * i) / bumps)) / 2
      g.quadraticCurveTo(xm, ry + 5 + rnd() * 5, x1, ry - 3 - rnd() * 3)
    }
    g.closePath().fill(p.snow).stroke(ol(p, 1.8, 0.6))
    g.poly([0, peak - 5, half + ov + 2, ry - 3, half * 0.2, ry - 3], true).fill({ color: p.snowShade, alpha: 0.8 })
    // chimney sits in front of the snow
    if (chimney) {
      const cw = o.big ? 20 : 15
      const top = peak + Hr * 0.12
      const slope = peak + (Hr + 4) * (Math.abs(cxw) / (half + ov))
      g.rect(cxw, top, cw, slope - top - 2).fill(p.brick).stroke(ol(p))
      for (let y = top + 6; y < slope - 3; y += 6) g.moveTo(cxw + 1, y).lineTo(cxw + cw - 1, y).stroke({ width: 1, color: p.outline, alpha: 0.2 })
      g.roundRect(cxw - 3, top - 5, cw + 6, 7, 2).fill(shade(p.brick, 0.8)).stroke(ol(p, 1.5))
      g.ellipse(cxw + cw / 2, top - 6, cw / 2 + 4, 4).fill(p.snow)
      g.ellipse(cxw + cw / 2 - 2, slope - 3, cw / 2 + 6, 4).fill(p.snow)
    }
    // attic window
    const aw = o.big ? 11 : 8
    g.circle(0, ry - Hr * 0.42, aw + 3).fill(p.woodLight).stroke(ol(p))
    g.circle(0, ry - Hr * 0.42, aw).fill(p.windowLit)
    g.moveTo(-aw, ry - Hr * 0.42).lineTo(aw, ry - Hr * 0.42).moveTo(0, ry - Hr * 0.42 - aw).lineTo(0, ry - Hr * 0.42 + aw).stroke({ width: 1.5, color: p.woodDark })
    windows.push([0, ry - Hr * 0.42])
  }
  // icicles
  for (let x = -half - 2; x < half; x += 9 + rnd() * 6) {
    const l = 4 + rnd() * 9
    g.poly([x, ry + 2, x + 4, ry + 2, x + 2, ry + 2 + l], true).fill({ color: p.ice, alpha: 0.95 })
  }
  // string lights along the eaves
  for (let i = 0; i <= 10; i++) {
    const t = i / 10
    const x = -half - ov + 4 + t * (W + ov * 2 - 8)
    const y = ry + 6 + Math.sin(t * Math.PI * 5) * 2.5
    eave.push([x, y])
  }
  g.moveTo(eave[0]![0], eave[0]![1])
  for (const [x, y] of eave) g.lineTo(x, y)
  g.stroke({ width: 1.2, color: p.outline, alpha: 0.6 })
  return { baked: bk.bake(g, 1.5), chimney, windows, eave, door: [doorX, -9 - dh / 2], lanterns }
}

// ------------------------------------------------------------------ market
export function makeStall(bk: Baker, p: Pal, variant: number) {
  const rnd = mulberry32(400 + variant)
  const g = new Graphics()
  const W = 118, half = W / 2
  const stripe = p.stripeA[variant % p.stripeA.length]!
  g.ellipse(10, -1, half + 8, 12).fill({ color: p.shadow, alpha: 0.2 })
  // posts
  for (const s of [-1, 1]) g.rect(s * (half - 6) - 3, -86, 6, 86).fill(p.woodDark).stroke(ol(p))
  // back panel
  g.rect(-half + 6, -78, W - 12, 46).fill(shade(p.wood, 0.75)).stroke(ol(p))
  // shelves with goods
  const goods = [p.red, p.gold, p.green, p.cream, p.blue, p.accent]
  for (let r = 0; r < 2; r++) {
    const y = -64 + r * 18
    g.rect(-half + 8, y + 6, W - 16, 3).fill(p.woodLight)
    for (let x = -half + 14; x < half - 12; x += 11) {
      const c = goods[Math.floor(rnd() * goods.length)]!
      if (rnd() < 0.5) g.circle(x, y + 1, 4.5).fill(c).stroke(ol(p, 1))
      else g.roundRect(x - 4, y - 4, 8, 9, 2).fill(c).stroke(ol(p, 1))
    }
  }
  // counter
  g.rect(-half + 2, -32, W - 4, 32).fill(p.wood).stroke(ol(p))
  for (let x = -half + 12; x < half; x += 14) g.moveTo(x, -30).lineTo(x, -2).stroke({ width: 1, color: p.outline, alpha: 0.2 })
  g.rect(-half, -36, W, 6).fill(p.woodLight).stroke(ol(p))
  // goods on the counter: cookies / mugs / candles
  for (let x = -half + 14; x < half - 8; x += 18) {
    const k = rnd()
    if (k < 0.33) { g.circle(x, -41, 6).fill(0xc8894f).stroke(ol(p, 1.2)); g.circle(x - 2, -42, 1.2).fill(p.woodDark); g.circle(x + 2, -40, 1.2).fill(p.woodDark) }
    else if (k < 0.66) { g.roundRect(x - 5, -48, 10, 12, 2).fill(p.cream).stroke(ol(p, 1.2)); g.rect(x - 5, -44, 10, 3).fill(stripe) }
    else { g.rect(x - 2.5, -50, 5, 13).fill(p.cream).stroke(ol(p, 1)); g.ellipse(x, -53, 2, 3.5).fill(p.fireHot) }
  }
  // awning: stripes with scalloped edge
  const top = -112, bot = -82
  const n = 8
  for (let i = 0; i < n; i++) {
    const x0 = -half - 6 + ((W + 12) * i) / n, x1 = -half - 6 + ((W + 12) * (i + 1)) / n
    const c = i % 2 ? p.stripeB : stripe
    g.moveTo(x0 + (i === 0 ? 0 : 0), top + 6).lineTo(x1, top + 6).lineTo(x1, bot).quadraticCurveTo((x0 + x1) / 2, bot + 12, x0, bot).closePath().fill(c).stroke(ol(p, 1.5))
  }
  g.poly([-half - 6, top + 6, half + 6, top + 6, half - 4, top - 6, -half + 4, top - 6], true).fill(shade(stripe, 0.85)).stroke(ol(p))
  // snow on the awning
  g.moveTo(-half - 2, top - 4).lineTo(half + 2, top - 4).quadraticCurveTo(half - 10, top + 6, half * 0.4, top + 2).quadraticCurveTo(0, top + 9, -half * 0.4, top + 2).quadraticCurveTo(-half + 8, top + 7, -half - 2, top - 4).fill(p.snow).stroke(ol(p, 1.2, 0.5))
  // sign
  g.roundRect(-24, top - 26, 48, 18, 5).fill(p.cream).stroke(ol(p))
  g.moveTo(-14, top - 9).lineTo(-14, top - 5).moveTo(14, top - 9).lineTo(14, top - 5).stroke({ width: 2, color: p.iron })
  g.star(0, top - 17, 5, 6, 2.6).fill(stripe)
  const lanterns: Pt[] = [[-half + 4, bot + 8], [half - 4, bot + 8]]
  for (const [lx, ly] of lanterns) {
    g.moveTo(lx, bot).lineTo(lx, ly - 6).stroke({ width: 1.2, color: p.iron })
    g.roundRect(lx - 4, ly - 6, 8, 11, 3).fill(p.windowLit).stroke(ol(p, 1.2))
  }
  return { baked: bk.bake(g, 1.5), lanterns }
}

export function makeCocoaCart(bk: Baker, p: Pal) {
  const g = new Graphics()
  g.ellipse(6, -1, 34, 9).fill({ color: p.shadow, alpha: 0.2 })
  g.roundRect(-30, -40, 60, 30, 5).fill(p.red).stroke(ol(p))
  g.rect(-30, -32, 60, 5).fill(p.cream)
  for (const s of [-18, 18]) { g.circle(s, -8, 9).fill(p.woodDark).stroke(ol(p)); g.circle(s, -8, 3).fill(p.gold) }
  g.roundRect(-18, -56, 28, 18, 5).fill(p.stoneDark).stroke(ol(p))
  g.ellipse(-4, -56, 14, 4).fill(0x6b3a22)
  g.roundRect(14, -50, 10, 11, 2).fill(p.cream).stroke(ol(p, 1.2))
  g.rect(-34, -62, 4, 30).fill(p.iron)
  g.moveTo(-46, -62).quadraticCurveTo(-32, -82, -14, -62).closePath().fill(p.green).stroke(ol(p))
  return { baked: bk.bake(g, 2), steam: [-4, -60] as Pt }
}

// ------------------------------------------------------------------ landmarks
export function makeTower(bk: Baker, p: Pal) {
  const g = new Graphics()
  const W = 150, half = W / 2, H = 300
  g.ellipse(18, -2, half + 20, 20).fill({ color: p.shadow, alpha: 0.22 })
  // base
  g.poly([-half - 10, 0, half + 10, 0, half, -30, -half, -30], true).fill(p.stoneDark).stroke(ol(p))
  // shaft
  g.poly([-half, -30, half, -30, half - 12, -H, -half + 12, -H], true).fill(p.stone).stroke(ol(p))
  // bricks
  const rnd = mulberry32(99)
  for (let y = -40, r = 0; y > -H + 6; y -= 14, r++) {
    const inset = 12 * ((-y - 30) / (H - 30))
    for (let x = -half + inset + (r % 2) * 12; x < half - inset - 20; x += 24) {
      g.roundRect(x + 2, y - 5, 20, 10, 2).fill({ color: rnd() < 0.5 ? p.stoneLight : p.stoneDark, alpha: 0.35 })
    }
  }
  g.poly([half * 0.35, -30, half, -30, half - 12, -H, half * 0.35 - 6, -H], true).fill({ color: 0x000000, alpha: 0.13 })
  // door
  g.moveTo(-20, -4).lineTo(-20, -40).arc(0, -40, 20, Math.PI, 0).lineTo(20, -4).closePath().fill(p.woodDark).stroke(ol(p))
  g.circle(10, -24, 2).fill(p.gold)
  // windows
  const windows: Pt[] = []
  for (const [x, y] of [[-30, -110], [30, -110], [0, -170]] as Pt[]) {
    g.moveTo(x - 8, y + 12).lineTo(x - 8, y - 6).arc(x, y - 6, 8, Math.PI, 0).lineTo(x + 8, y + 12).closePath().fill(p.windowLit).stroke(ol(p))
    windows.push([x, y])
  }
  // clock face
  const clock: Pt = [0, -240]
  g.circle(clock[0], clock[1], 40).fill(p.woodDark).stroke(ol(p, 3))
  g.circle(clock[0], clock[1], 34).fill(p.cream).stroke(ol(p, 2))
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    const r0 = i % 3 === 0 ? 24 : 28
    g.moveTo(clock[0] + Math.sin(a) * r0, clock[1] - Math.cos(a) * r0).lineTo(clock[0] + Math.sin(a) * 31, clock[1] - Math.cos(a) * 31).stroke({ width: i % 3 === 0 ? 3 : 1.5, color: p.outline })
  }
  // belfry + cone roof
  g.rect(-half + 8, -H - 40, W - 16, 40).fill(p.stoneDark).stroke(ol(p))
  g.moveTo(-26, -H - 4).lineTo(-26, -H - 24).arc(0, -H - 24, 26, Math.PI, 0).lineTo(26, -H - 4).closePath().fill(0x1d1830)
  g.moveTo(-10, -H - 8).quadraticCurveTo(0, -H - 36, 10, -H - 8).closePath().fill(p.gold).stroke(ol(p, 1.5))
  const roofY = -H - 40
  g.poly([-half - 4, roofY + 2, 0, roofY - 150, half + 4, roofY + 2], true).fill(p.theme === 'dark' ? 0x2c2546 : 0x3d4a6b).stroke(ol(p, 2.5))
  g.poly([0, roofY - 150, half + 4, roofY + 2, 10, roofY + 2], true).fill({ color: 0x000000, alpha: 0.18 })
  g.moveTo(-half - 8, roofY + 2).lineTo(-half * 0.5, roofY - 72).quadraticCurveTo(-8, roofY - 60, 0, roofY - 150).lineTo(half * 0.5, roofY - 70).quadraticCurveTo(half * 0.9, roofY - 30, half + 8, roofY + 2)
    .quadraticCurveTo(half * 0.5, roofY + 12, 0, roofY + 4).quadraticCurveTo(-half * 0.5, roofY + 12, -half - 8, roofY + 2).closePath().fill(p.snow).stroke(ol(p, 1.8, 0.6))
  // weather vane
  g.moveTo(0, roofY - 150).lineTo(0, roofY - 176).stroke({ width: 2.5, color: p.iron })
  g.poly([0, roofY - 176, 16, roofY - 171, 0, roofY - 166], true).fill(p.gold).stroke(ol(p, 1.2))
  return { baked: bk.bake(g, 1.5), clock, windows, bell: [0, -H - 22] as Pt }
}

export function makeHall(bk: Baker, p: Pal) {
  const g = new Graphics()
  const W = 660, half = W / 2, H = 150
  const wall = p.theme === 'dark' ? 0x5b4f7c : 0xd8c3a5
  g.ellipse(20, -2, half + 20, 26).fill({ color: p.shadow, alpha: 0.22 })
  // steps
  for (let i = 0; i < 3; i++) g.rect(-120 + i * 10, -8 * (i + 1), 240 - i * 20, 8).fill(i % 2 ? p.stoneLight : p.stone).stroke(ol(p, 1.5))
  g.rect(-half, -H, W, H - 24).fill(wall).stroke(ol(p))
  g.rect(-half, -30, W, 6).fill(p.stoneDark)
  // columns + windows
  const windows: Pt[] = []
  const lanterns: Pt[] = []
  const cols = 9
  for (let i = 0; i < cols; i++) {
    const x = -half + 20 + ((W - 40) * i) / (cols - 1)
    g.rect(x - 9, -H + 2, 18, H - 28).fill(p.stoneLight).stroke(ol(p))
    g.rect(x - 12, -H + 2, 24, 8).fill(p.stone).stroke(ol(p, 1.5))
    g.rect(x - 12, -34, 24, 8).fill(p.stone).stroke(ol(p, 1.5))
    if (i < cols - 1) {
      const wx = x + (W - 40) / (cols - 1) / 2
      if (Math.abs(wx) < 50) continue
      g.moveTo(wx - 14, -46).lineTo(wx - 14, -100).arc(wx, -100, 14, Math.PI, 0).lineTo(wx + 14, -46).closePath().fill(p.windowLit).stroke(ol(p))
      g.moveTo(wx, -114).lineTo(wx, -46).moveTo(wx - 14, -80).lineTo(wx + 14, -80).stroke({ width: 2, color: p.woodDark })
      g.roundRect(wx - 18, -46, 36, 5, 2).fill(p.snow)
      windows.push([wx, -82])
      lanterns.push([x, -60])
    }
  }
  // great doors
  g.moveTo(-40, -26).lineTo(-40, -90).arc(0, -90, 40, Math.PI, 0).lineTo(40, -26).closePath().fill(p.woodDark).stroke(ol(p, 2.5))
  g.moveTo(0, -128).lineTo(0, -26).stroke({ width: 2, color: p.outline, alpha: 0.5 })
  for (const s of [-1, 1]) g.circle(s * 9, -70, 3).fill(p.gold)
  g.circle(0, -134, 14).stroke({ width: 5, color: p.green })
  g.poly([-5, -124, 5, -124, 0, -130], true).fill(p.red)
  // banner
  g.poly([-26, -H + 14, 26, -H + 14, 26, -H + 56, 0, -H + 46, -26, -H + 56], true).fill(p.accent).stroke(ol(p))
  g.star(0, -H + 32, 5, 9, 4).fill(p.gold)
  // long low gable roof
  const ry = -H + 2
  g.poly([-half - 18, ry, -half + 40, ry - 70, half - 40, ry - 70, half + 18, ry], true).fill(p.theme === 'dark' ? 0x33284f : 0x7b3f3a).stroke(ol(p, 2.5))
  g.poly([-half - 22, ry - 2, -half + 38, ry - 74, half - 38, ry - 74, half + 22, ry - 2, half - 60, ry + 6, half * 0.3, ry + 2, 0, ry + 8, -half * 0.3, ry + 2, -half + 60, ry + 6], true).fill(p.snow).stroke(ol(p, 1.8, 0.6))
  g.poly([half - 38, ry - 74, half + 22, ry - 2, half - 140, ry - 2], true).fill({ color: p.snowShade, alpha: 0.7 })
  // pediment with round window
  g.poly([-110, ry - 2, 0, ry - 96, 110, ry - 2], true).fill(wall).stroke(ol(p))
  g.poly([-118, ry, 0, ry - 104, 118, ry, 108, ry, 0, ry - 92, -108, ry], true).fill(p.snow).stroke(ol(p, 1.5, 0.5))
  g.circle(0, ry - 36, 20).fill(p.woodLight).stroke(ol(p))
  g.circle(0, ry - 36, 16).fill(p.windowLit)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    g.moveTo(0, ry - 36).lineTo(Math.sin(a) * 16, ry - 36 + Math.cos(a) * 16).stroke({ width: 1.5, color: p.woodDark })
  }
  windows.push([0, ry - 36])
  // icicles
  const rnd = mulberry32(5)
  for (let x = -half; x < half; x += 10 + rnd() * 8) g.poly([x, ry + 4, x + 4, ry + 4, x + 2, ry + 10 + rnd() * 10], true).fill({ color: p.ice, alpha: 0.9 })
  // eave lights
  const eave: Pt[] = []
  for (let i = 0; i <= 28; i++) eave.push([-half - 10 + (i / 28) * (W + 20), ry + 8 + Math.sin(i * 1.2) * 3])
  return { baked: bk.bake(g, 1.25), windows, lanterns, eave }
}

export function makeOldTree(bk: Baker, p: Pal) {
  const rnd = mulberry32(808)
  const g = new Graphics()
  g.ellipse(14, 4, 110, 26).fill({ color: p.shadow, alpha: 0.24 })
  // gnarled roots + trunk
  for (const s of [-1, 1]) {
    g.moveTo(s * 18, -30).quadraticCurveTo(s * 40, -6, s * 62, 6).quadraticCurveTo(s * 36, 2, s * 12, -8).closePath().fill(p.woodDark).stroke(ol(p))
  }
  g.moveTo(-26, 0).quadraticCurveTo(-18, -40, -22, -80).lineTo(22, -80).quadraticCurveTo(18, -40, 28, 0).closePath().fill(p.woodDark).stroke(ol(p, 2.5))
  // glowing hollow
  g.ellipse(0, -30, 10, 16).fill(p.theme === 'dark' ? p.glow : p.windowLit).stroke(ol(p, 2))
  const tiers: [number, number, number][] = []
  for (let i = 0; i < 4; i++) tiers.push([-70 - i * 52, 104 - i * 20, 96 - i * 4])
  const lanterns: Pt[] = []
  for (const [by, hw, h] of tiers) {
    tier(g, p, by, hw, h, mix(p.pineDark, p.pine, 0.5), 0.9, rnd)
    lanterns.push([-hw * 0.65, by + 4], [hw * 0.6, by + 2])
  }
  for (const [x, y] of lanterns) {
    g.moveTo(x, y - 10).lineTo(x, y - 4).stroke({ width: 1.2, color: p.iron })
    g.roundRect(x - 4, y - 4, 8, 10, 3).fill(p.windowLit).stroke(ol(p, 1.2))
  }
  return { baked: bk.bake(g, 1.5), lanterns, hollow: [0, -30] as Pt }
}

export function makeDock(bk: Baker, p: Pal) {
  const g = new Graphics()
  g.ellipse(0, 8, 46, 10).fill({ color: p.shadow, alpha: 0.15 })
  for (let i = 0; i < 6; i++) g.roundRect(-36, -40 + i * 9, 72, 8, 2).fill(i % 2 ? p.woodLight : p.wood).stroke(ol(p, 1.2))
  for (const [x, y] of [[-38, -42], [38, -42], [-38, 14], [38, 14]] as Pt[]) {
    g.roundRect(x - 5, y - 16, 10, 20, 3).fill(p.woodDark).stroke(ol(p))
    g.ellipse(x, y - 16, 6, 3).fill(p.snow)
  }
  g.roundRect(-30, -40, 50, 6, 3).fill({ color: p.snow, alpha: 0.9 })
  return bk.bake(g, 2)
}

export function makeBonfireBase(bk: Baker, p: Pal) {
  const g = new Graphics()
  g.ellipse(0, 0, 44, 18).fill({ color: 0x1a1210, alpha: 0.35 })
  const n = 12
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2
    g.ellipse(Math.cos(a) * 38, Math.sin(a) * 15 - 2, 9, 6).fill(i % 2 ? p.stone : p.stoneDark).stroke(ol(p, 1.5))
  }
  g.ellipse(0, -2, 28, 10).fill(0x2a1a14)
  g.roundRect(-26, -10, 52, 10, 5).fill(p.wood).stroke(ol(p))
  g.circle(-26, -5, 5).fill(p.woodLight).stroke(ol(p, 1.2))
  g.roundRect(-8, -18, 16, 22, 5).fill(p.woodDark).stroke(ol(p))
  return bk.bake(g, 2)
}

export function makeLog(bk: Baker, p: Pal) {
  const g = new Graphics()
  g.ellipse(4, 4, 34, 7).fill({ color: p.shadow, alpha: 0.2 })
  g.roundRect(-30, -14, 60, 18, 9).fill(p.wood).stroke(ol(p))
  g.moveTo(-20, -6).lineTo(18, -6).stroke({ width: 1.2, color: p.woodDark, alpha: 0.6 })
  g.ellipse(30, -5, 6, 9).fill(p.woodLight).stroke(ol(p, 1.5))
  g.ellipse(30, -5, 2.5, 4).fill(p.wood)
  g.moveTo(-28, -12).quadraticCurveTo(0, -20, 26, -13).quadraticCurveTo(0, -9, -28, -12).fill(p.snow)
  return bk.bake(g, 2)
}

export function makeClueBoard(bk: Baker, p: Pal) {
  const g = new Graphics()
  g.ellipse(6, 0, 50, 10).fill({ color: p.shadow, alpha: 0.2 })
  for (const s of [-1, 1]) g.rect(s * 40 - 4, -86, 8, 86).fill(p.woodDark).stroke(ol(p))
  g.roundRect(-48, -80, 96, 56, 4).fill(p.wood).stroke(ol(p, 2.5))
  g.rect(-42, -74, 84, 44).fill(0xb98c5a)
  const rnd = mulberry32(12)
  const notes = [p.cream, 0xfff1a8, 0xd9f0ff, 0xffd9e0, p.cream]
  for (let i = 0; i < 6; i++) {
    const x = -36 + (i % 3) * 26 + rnd() * 6, y = -70 + Math.floor(i / 3) * 20 + rnd() * 4
    g.rect(x, y, 18, 15).fill(notes[i % notes.length]!).stroke(ol(p, 1))
    g.moveTo(x + 3, y + 6).lineTo(x + 14, y + 6).moveTo(x + 3, y + 10).lineTo(x + 11, y + 10).stroke({ width: 1, color: p.outline, alpha: 0.4 })
    g.circle(x + 9, y + 1, 2).fill(i % 2 ? p.red : p.blue)
  }
  // red string between two notes — detective vibes
  g.moveTo(-26, -69).lineTo(4, -48).lineTo(28, -68).stroke({ width: 1.2, color: p.red, alpha: 0.9 })
  // little roof
  g.poly([-58, -78, 0, -102, 58, -78], true).fill(p.roofTint('#5a3a2e')).stroke(ol(p))
  g.poly([-60, -80, 0, -106, 60, -80, 30, -76, 0, -82, -30, -76], true).fill(p.snow).stroke(ol(p, 1.2, 0.5))
  return { baked: bk.bake(g, 2), lantern: [46, -70] as Pt }
}

export function makeLectern(bk: Baker, p: Pal) {
  const g = new Graphics()
  g.ellipse(4, 0, 30, 8).fill({ color: p.shadow, alpha: 0.2 })
  g.poly([-10, 0, 10, 0, 7, -40, -7, -40], true).fill(p.wood).stroke(ol(p))
  g.roundRect(-18, -6, 36, 8, 3).fill(p.woodDark).stroke(ol(p, 1.5))
  g.poly([-26, -38, 26, -38, 22, -50, -22, -50], true).fill(p.woodDark).stroke(ol(p))
  // open book
  g.moveTo(-24, -50).quadraticCurveTo(-12, -60, 0, -52).quadraticCurveTo(12, -60, 24, -50).lineTo(22, -44).quadraticCurveTo(12, -52, 0, -46).quadraticCurveTo(-12, -52, -22, -44).closePath().fill(p.cream).stroke(ol(p, 1.5))
  for (const s of [-1, 1]) for (let k = 0; k < 3; k++) g.moveTo(s * 5, -52 + k * 2.5).lineTo(s * 18, -54 + k * 3).stroke({ width: 0.8, color: p.outline, alpha: 0.35 })
  g.moveTo(2, -47).lineTo(4, -36).stroke({ width: 2, color: p.red })
  return { baked: bk.bake(g, 2), page: [0, -54] as Pt }
}

// ------------------------------------------------------------------ small props
export function makeLamp(bk: Baker, p: Pal) {
  const g = new Graphics()
  g.ellipse(4, 0, 12, 4).fill({ color: p.shadow, alpha: 0.25 })
  g.roundRect(-6, -8, 12, 8, 2).fill(p.iron).stroke(ol(p, 1.2))
  g.rect(-2.5, -76, 5, 70).fill(p.iron)
  g.moveTo(-2.5, -60).quadraticCurveTo(-10, -62, -12, -54).stroke({ width: 1.5, color: p.iron })
  // little ribbon bow
  g.poly([0, -44, -7, -49, -7, -39], true).fill(p.red)
  g.poly([0, -44, 7, -49, 7, -39], true).fill(p.red)
  g.circle(0, -44, 2).fill(shade(p.red, 0.8))
  g.moveTo(-2, -43).lineTo(-5, -34).moveTo(2, -43).lineTo(5, -35).stroke({ width: 2, color: p.red })
  // lantern
  g.poly([-9, -78, 9, -78, 7, -96, -7, -96], true).fill(p.windowLit).stroke(ol(p, 1.5))
  g.moveTo(0, -96).lineTo(0, -78).stroke({ width: 1, color: p.iron, alpha: 0.6 })
  g.poly([-12, -95, 12, -95, 0, -106], true).fill(p.iron).stroke(ol(p, 1.2))
  g.ellipse(0, -100, 9, 4).fill(p.snow)
  g.circle(0, -108, 2.5).fill(p.iron)
  return { baked: bk.bake(g, 2), light: [0, -87] as Pt }
}

export function makeCandyPole(bk: Baker, p: Pal) {
  const g = new Graphics()
  g.ellipse(3, 0, 10, 4).fill({ color: p.shadow, alpha: 0.25 })
  g.roundRect(-4, -104, 8, 104, 4).fill(p.stripeB).stroke(ol(p, 1.5))
  for (let y = -100; y < -4; y += 12) g.poly([-4, y + 6, 4, y, 4, y + 5, -4, y + 11], true).fill(p.red)
  g.circle(0, -108, 6).fill(p.gold).stroke(ol(p, 1.5))
  g.ellipse(0, -113, 5, 2.5).fill(p.snow)
  return { baked: bk.bake(g, 2), top: [0, -104] as Pt }
}

export function makeBench(bk: Baker, p: Pal) {
  const g = new Graphics()
  g.ellipse(4, 1, 34, 7).fill({ color: p.shadow, alpha: 0.2 })
  for (const s of [-24, 24]) g.rect(s - 2, -16, 4, 16).fill(p.iron)
  g.roundRect(-32, -34, 64, 9, 3).fill(p.wood).stroke(ol(p, 1.5))
  g.roundRect(-32, -22, 64, 8, 3).fill(p.woodLight).stroke(ol(p, 1.5))
  g.moveTo(-30, -35).quadraticCurveTo(0, -42, 30, -35).quadraticCurveTo(0, -32, -30, -35).fill(p.snow)
  g.moveTo(-30, -23).quadraticCurveTo(-6, -28, 22, -23).quadraticCurveTo(0, -20, -30, -23).fill(p.snow)
  return bk.bake(g, 2)
}

export function makeRocks(bk: Baker, p: Pal): Baked[] {
  const out: Baked[] = []
  for (let v = 0; v < 3; v++) {
    const rnd = mulberry32(60 + v)
    const g = new Graphics()
    const pts: number[] = []
    const n = 8
    for (let i = 0; i < n; i++) {
      const a = Math.PI + (i / (n - 1)) * Math.PI
      const r = 18 + rnd() * 8
      pts.push(Math.cos(a) * r * 1.2, Math.sin(a) * r * 0.9)
    }
    g.ellipse(5, 2, 26, 7).fill({ color: p.shadow, alpha: 0.2 })
    g.poly(pts, true).fill(p.stone).stroke(ol(p))
    g.poly([4, -18, 22, -6, 24, 0, 4, 0], true).fill({ color: 0x000000, alpha: 0.15 })
    g.moveTo(-18, -12).quadraticCurveTo(-6, -28, 14, -18).quadraticCurveTo(0, -12, -18, -12).fill(p.snow).stroke(ol(p, 1, 0.4))
    out.push(bk.bake(g, 1.5))
  }
  return out
}

export function makeSnowmen(bk: Baker, p: Pal): Baked[] {
  const out: Baked[] = []
  for (let v = 0; v < 2; v++) {
    const g = new Graphics()
    g.ellipse(4, 1, 22, 6).fill({ color: p.shadow, alpha: 0.2 })
    g.circle(0, -16, 17).fill(p.snow).stroke(ol(p))
    g.circle(0, -42, 13).fill(p.snow).stroke(ol(p))
    g.circle(0, -62, 10).fill(p.snow).stroke(ol(p))
    for (const [x, y] of [[4, -16], [7, -24], [6, -8]] as Pt[]) g.circle(x, y, 1).fill({ color: p.snowShade })
    g.circle(0, -45, 1.8).fill(p.iron); g.circle(0, -38, 1.8).fill(p.iron)
    g.circle(-3.5, -64, 1.6).fill(p.iron); g.circle(3.5, -64, 1.6).fill(p.iron)
    g.poly([0, -61, 10, -59, 0, -58], true).fill(0xf08a2e)
    g.moveTo(-4, -56).quadraticCurveTo(0, -54, 4, -56).stroke({ width: 1.2, color: p.iron })
    g.roundRect(-11, -54, 22, 6, 3).fill(v ? p.green : p.red).stroke(ol(p, 1.2))
    g.rect(4, -52, 5, 12).fill(v ? p.green : p.red)
    g.moveTo(-12, -44).lineTo(-26, -54).moveTo(12, -44).lineTo(25, -50).lineTo(29, -56).stroke({ width: 2, color: p.woodDark })
    if (v === 0) { g.rect(-8, -86, 16, 16).fill(p.iron).stroke(ol(p, 1.2)); g.rect(-12, -72, 24, 4).fill(p.iron); g.rect(-8, -76, 16, 3).fill(p.red) }
    else { g.ellipse(0, -71, 11, 6).fill(p.blue).stroke(ol(p, 1.2)); g.circle(0, -78, 4).fill(p.cream) }
    out.push(bk.bake(g, 2))
  }
  return out
}

export function makePresents(bk: Baker, p: Pal): Baked[] {
  const cols: [number, number][] = [[p.red, p.gold], [p.green, p.cream], [p.blue, p.gold], [p.accent, p.cream]]
  return cols.map(([box, rib], i) => {
    const g = new Graphics()
    const w = 22 + (i % 2) * 6, h = 18 + (i % 3) * 4
    g.ellipse(3, 0, w * 0.6, 4).fill({ color: p.shadow, alpha: 0.2 })
    g.rect(-w / 2, -h, w, h).fill(box).stroke(ol(p, 1.5))
    g.rect(w / 2 - w * 0.25, -h, w * 0.25, h).fill({ color: 0x000000, alpha: 0.13 })
    g.rect(-2, -h, 4, h).fill(rib)
    g.rect(-w / 2 - 2, -h - 4, w + 4, 6).fill(box).stroke(ol(p, 1.5))
    g.rect(-2, -h - 4, 4, 6).fill(rib)
    g.ellipse(-5, -h - 7, 5, 3.5).stroke({ width: 2.5, color: rib })
    g.ellipse(5, -h - 7, 5, 3.5).stroke({ width: 2.5, color: rib })
    return bk.bake(g, 2)
  })
}

export function makeMushrooms(bk: Baker, p: Pal): Baked[] {
  return [0, 1].map((v) => {
    const g = new Graphics()
    const cap = v ? mix(p.mushroom, p.gold, 0.4) : p.mushroom
    g.ellipse(2, 0, 9, 3).fill({ color: p.shadow, alpha: 0.2 })
    g.roundRect(-3, -10, 6, 10, 2).fill(p.cream).stroke(ol(p, 1.2))
    g.moveTo(-10, -9).quadraticCurveTo(0, -24, 10, -9).closePath().fill(cap).stroke(ol(p, 1.2))
    for (const [x, y] of [[-4, -13], [3, -16], [5, -11]] as Pt[]) g.circle(x, y, 1.6).fill(p.theme === 'dark' ? p.glow : p.cream)
    return bk.bake(g, 2)
  })
}

export function makePillar(bk: Baker, p: Pal) {
  const g = new Graphics()
  g.ellipse(3, 0, 18, 6).fill({ color: p.shadow, alpha: 0.25 })
  g.poly([-14, 0, 14, 0, 10, -36, -10, -36], true).fill(p.stone).stroke(ol(p))
  g.poly([4, 0, 14, 0, 10, -36, 3, -36], true).fill({ color: 0x000000, alpha: 0.15 })
  g.roundRect(-14, -42, 28, 8, 3).fill(p.stoneDark).stroke(ol(p, 1.5))
  g.ellipse(0, -44, 12, 4).fill(p.snow)
  // carved rune
  g.moveTo(-4, -28).lineTo(0, -12).lineTo(4, -28).moveTo(-5, -20).lineTo(5, -20).stroke({ width: 1.8, color: p.outline, alpha: 0.5 })
  return { baked: bk.bake(g, 2), top: [0, -46] as Pt, rune: [0, -20] as Pt }
}

export function makeFootprint(bk: Baker, p: Pal) {
  const g = new Graphics()
  g.ellipse(0, 0, 3.2, 4.6).fill(p.snowDeep)
  g.ellipse(0, -6.5, 2.6, 2.2).fill(p.snowDeep)
  return bk.bake(g, 2)
}

export function makeSnowball(bk: Baker, p: Pal) {
  const g = new Graphics()
  g.circle(0, 0, 5).fill(0xffffff).stroke(ol(p, 1.2))
  g.circle(-1.5, -1.5, 1.6).fill({ color: p.snowShade })
  return bk.bake(g, 2)
}

/** A short fence run between two pixel points: posts + two rails + snow. Drawn per segment for depth sorting. */
export function drawFence(g: Graphics, p: Pal, x1: number, y1: number, x2: number, y2: number) {
  const post = (x: number, y: number) => {
    g.roundRect(x - 3.5, y - 26, 7, 27, 2).fill(p.woodDark).stroke(ol(p, 1.3))
    g.ellipse(x, y - 27, 4.5, 2.5).fill(p.snow)
  }
  for (const h of [-19, -9]) g.moveTo(x1, y1 + h).lineTo(x2, y2 + h).stroke({ width: 4, color: p.wood, cap: 'round' })
  g.moveTo(x1, y1 - 21).lineTo(x2, y2 - 21).stroke({ width: 2, color: p.snow, cap: 'round' })
  post(x1, y1)
  post(x2, y2)
}

// ------------------------------------------------------------------ village life: splats & critters
/** A squashed snowball: soft blob + flung crumbs. Used for ground decals and stuck-on-coat splats. */
export function makeSplat(bk: Baker, p: Pal) {
  const rnd = mulberry32(1717)
  const g = new Graphics()
  g.ellipse(1, 1.5, 11, 6).fill({ color: p.snowDeep, alpha: 0.55 })
  g.ellipse(0, 0, 10, 5.5).fill(p.snow).stroke({ width: 1, color: p.snowShade, alpha: 0.9 })
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + rnd() * 0.5
    const r = 9 + rnd() * 6
    const s = 1.4 + rnd() * 2.4
    g.ellipse(Math.cos(a) * r, Math.sin(a) * r * 0.55, s, s * 0.7).fill(p.snow).stroke({ width: 0.8, color: p.snowShade, alpha: 0.8 })
  }
  g.ellipse(-3, -1.5, 4, 2).fill({ color: 0xffffff, alpha: 0.85 })
  return bk.bake(g, 2)
}

/** Three-toed little bird track. */
export function makeBirdTrack(bk: Baker, p: Pal) {
  const g = new Graphics()
  const c = { width: 1.1, color: p.snowDeep, cap: 'round' as const }
  g.moveTo(0, 0).lineTo(-2.2, -3.6).moveTo(0, 0).lineTo(0, -4.4).moveTo(0, 0).lineTo(2.2, -3.6).moveTo(0, 0).lineTo(0, 1.8).stroke(c)
  return bk.bake(g, 2)
}

/** Side-view songbird facing right, feet at (0,0). Light theme: a robin; dark theme: a glint-eyed raven. */
export function makeBird(bk: Baker, p: Pal) {
  const dark = p.theme === 'dark'
  const body = dark ? 0x2a2438 : 0x8a6a4f
  const wing = dark ? 0x1b1727 : 0x6e523c
  const g = new Graphics()
  g.moveTo(-1, -4).lineTo(-1.5, 0).moveTo(1.5, -4).lineTo(1.5, 0).stroke({ width: 1.2, color: p.iron, cap: 'round' })
  g.poly([-6, -9, -13, -13, -12, -7.5], true).fill(wing).stroke(ol(p, 1.1))
  g.ellipse(0, -8, 8, 5.8).fill(body).stroke(ol(p, 1.2))
  g.ellipse(3.2, -6.8, 4.6, 4).fill(dark ? { color: 0x5b4a86, alpha: 0.75 } : { color: 0xe2643a })
  g.circle(5, -13, 4.4).fill(body).stroke(ol(p, 1.2))
  g.ellipse(-1, -8.6, 5, 3.2).fill(wing).stroke(ol(p, 1))
  g.poly(dark ? [8.6, -14, 13.5, -12.6, 8.6, -11.8] : [8.6, -13.8, 12.2, -12.8, 8.6, -11.9], true).fill(dark ? 0x3a3450 : 0xe8a33c).stroke(ol(p, 0.8))
  g.circle(6.4, -14, dark ? 1.25 : 1.05).fill(dark ? 0x9ffbe6 : 0x1d1420)
  if (!dark) g.circle(6.8, -14.4, 0.4).fill(0xffffff)
  return bk.bake(g, 3)
}

/** A loafing fence cat (front view, sitting at (0,0)). Eyes and tail are live so they can blink and swish. */
export function makeCat(bk: Baker, p: Pal) {
  const dark = p.theme === 'dark'
  const fur = dark ? 0x221d33 : 0xe08a3c
  const furLight = dark ? 0x3a3156 : 0xf3b46f
  const stripe = dark ? 0x4a3f72 : 0xb5612a
  const g = new Graphics()
  g.ellipse(0, -7, 7, 7.5).fill(fur).stroke(ol(p, 1.2))
  g.ellipse(0, -5.5, 3.6, 4.6).fill(furLight)
  for (const s of [-1, 1]) g.ellipse(s * 5, -3, 3.8, 3.4).fill(fur).stroke(ol(p, 1))
  for (const s of [-1, 1]) g.ellipse(s * 2, -0.6, 1.9, 1.3).fill(furLight).stroke(ol(p, 0.9))
  for (const s of [-1, 1]) {
    g.poly([s * 6.2, -19, s * 5.2, -26.5, s * 1.4, -22], true).fill(fur).stroke(ol(p, 1.1))
    g.poly([s * 5.2, -20.4, s * 4.8, -24.6, s * 2.6, -22], true).fill(0xf2a0a8)
  }
  g.circle(0, -17, 6.6).fill(fur).stroke(ol(p, 1.2))
  g.moveTo(-2.4, -23).lineTo(-1.6, -20.6).moveTo(0, -23.4).lineTo(0, -20.8).moveTo(2.4, -23).lineTo(1.6, -20.6).stroke({ width: 1, color: stripe, cap: 'round' })
  g.ellipse(0, -14.4, 2.6, 1.8).fill(furLight)
  g.poly([-1, -15.6, 1, -15.6, 0, -14.5], true).fill(0xe88a96)
  for (const s of [-1, 1]) g.moveTo(s * 2.4, -14.6).lineTo(s * 8, -15.6).moveTo(s * 2.4, -14).lineTo(s * 7.6, -13.4).stroke({ width: 0.6, color: dark ? 0xc9c3e6 : 0xffffff, alpha: 0.85 })
  const body = bk.bake(g, 3)
  const eyes = new GraphicsContext()
  const eye = dark ? 0xd4ff6e : 0x2c6b3a
  for (const s of [-1, 1]) eyes.ellipse(s * 2.5, 0, 1.35, 1.65).fill(eye).ellipse(s * 2.5, 0, 0.45, 1.3).fill(0x120e18)
  const tail = new GraphicsContext()
  tail.moveTo(0, 0).bezierCurveTo(6, 1, 9, -4, 7, -11).stroke({ width: 3.4, color: p.outline, alpha: 0.9, cap: 'round' })
  tail.moveTo(0, 0).bezierCurveTo(6, 1, 9, -4, 7, -11).stroke({ width: 2.2, color: fur, cap: 'round' })
  return { body, eyes, tail, eyeY: -17.6, eyeGlow: dark }
}
