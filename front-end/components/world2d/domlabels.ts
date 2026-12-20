/**
 * Names, station signs and plaza labels as DOM overlays on top of the canvas.
 *
 * Why DOM: Pixi `Text` is rasterised once and then scaled by the camera zoom (and by CSS if the
 * canvas is ever stretched), so it goes soft the moment it is not 1:1 with the screen. A DOM label is
 * laid out by the browser at the real device resolution: always sharp, any zoom, Devanagari / emoji /
 * RTL shaping for free, and it is never touched by the colour grade, fog or god-rays (those only
 * exist in the canvas). The overlay is pointer-events:none, so clicks still reach the canvas.
 *
 * Pixi objects stay the source of truth for position: a tag points at a Pixi node (`node`) and is
 * projected through the camera chain each frame, snapped to whole device pixels (no shimmer).
 */
import type { Container } from 'pixi.js'

export interface DomTag {
  /** Pixi node whose camera-space position anchors the tag */
  node: Container
  text: () => string
  sub?: () => string
  me?: () => boolean
  dark: boolean
  /** 'bottom': the node sits at the tag's bottom centre (character tags), 'center': at its middle (signs) */
  anchor: 'bottom' | 'center'
  /** a sign draws its own background colour (0xRRGGBB) + alpha */
  bg?: () => { color: number; alpha: number } | null
  /** named: a character name; sign: a station / plaza label */
  kind: 'name' | 'sign'
}

const reg = new Set<DomTag>()
let on = false
let zoomHint = 1
/** True while an engine is mounted with its DOM label layer: Pixi-drawn tags then stay invisible. */
export const domTagsOn = () => on
export const setDomTags = (v: boolean) => { on = v }
/** current camera zoom, so a speech bubble can clear the (screen-sized) DOM name tag */
export const domTagZoom = () => zoomHint
export function registerTag(t: DomTag): () => void { reg.add(t); return () => { reg.delete(t) } }

/** CSS px height of a DOM name tag (without / with a subtitle line) */
export const DOM_TAG_H = { one: 24, two: 40 }

const CSS = `
.fbn-layer{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:2;contain:strict}
.fbn{position:absolute;left:0;top:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;
  padding:3px 9px 4px;border-radius:999px;white-space:pre;text-align:center;line-height:1.15;
  font-weight:800;font-size:13px;letter-spacing:.01em;color:#fff3dc;background:rgba(58,34,18,.84);
  border:1.5px solid rgba(255,235,200,.55);box-shadow:0 1px 0 rgba(0,0,0,.35),0 2px 6px rgba(0,0,0,.28);
  text-shadow:0 1px 1px rgba(0,0,0,.65);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;
  will-change:transform;backface-visibility:hidden}
.fbn[data-dark="1"]{color:#ece4ff;background:rgba(30,24,48,.86);border-color:rgba(190,170,255,.55)}
.fbn[data-me="1"]{color:#fffbe8;border-color:#ffd36b;box-shadow:0 0 0 2px rgba(255,211,107,.35),0 2px 6px rgba(0,0,0,.3)}
.fbn[data-dark="1"][data-me="1"]{border-color:#b9a0ff;box-shadow:0 0 0 2px rgba(155,123,255,.4),0 2px 6px rgba(0,0,0,.35)}
.fbn[data-kind="sign"]{border-radius:12px;padding:4px 11px 5px}
.fbn .s{font-size:11.5px;font-weight:700;font-style:italic;opacity:.92}
.fbn[data-kind="sign"] .s{font-style:normal;font-size:12px;opacity:.95}
.fbn[data-lo="1"]{font-size:12px}
@media (prefers-contrast: more){.fbn{background:#000;border-color:#fff}}
`

type El = HTMLDivElement & { _k?: string; _w?: number; _h?: number; _tx?: string }

export class DomLabels {
  readonly root: HTMLDivElement
  private pool: El[] = []
  private used = 0
  private style: HTMLStyleElement
  constructor(host: HTMLElement, fontFamily: string) {
    this.style = document.createElement('style')
    this.style.textContent = CSS
    this.root = document.createElement('div')
    this.root.className = 'fbn-layer'
    this.root.setAttribute('aria-hidden', 'true')
    this.root.dataset.w2dLabels = '1'
    this.root.style.fontFamily = fontFamily
    this.root.appendChild(this.style)
    host.appendChild(this.root)
  }
  setFont(f: string) { this.root.style.fontFamily = f }

  /** HUD panels (layer-local px) that a sign must not hide behind; refreshed ~2x/s, not per frame */
  private hud: { l: number; t: number; r: number; b: number }[] = []
  private hudAt = 0
  private readHud(now: number) {
    if (now - this.hudAt < 400) return
    this.hudAt = now
    const o = this.root.getBoundingClientRect()
    const out: { l: number; t: number; r: number; b: number }[] = []
    document.querySelectorAll<HTMLElement>('.hud-z-party,.hud-z-today,.hud-z-actions,.hud-z-story').forEach((el) => {
      const r = el.getBoundingClientRect()
      if (r.width < 8 || r.height < 8) return
      const pad = 6
      out.push({ l: r.left - o.left - pad, t: r.top - o.top - pad, r: r.right - o.left + pad, b: r.bottom - o.top + pad })
    })
    this.hud = out
  }
  /** nudge a sign box (x,y = top-left) out of every HUD panel by the smallest move, staying on screen */
  private clearHud(x: number, y: number, w: number, h: number, W: number, H: number): [number, number] {
    for (let pass = 0; pass < 2; pass++) {
      for (const p of this.hud) {
        if (x + w <= p.l || x >= p.r || y + h <= p.t || y >= p.b) continue
        const opts: [number, number][] = []
        if (p.r + w <= W) opts.push([p.r - x, 0])
        if (p.l - w >= 0) opts.push([p.l - w - x, 0])
        if (p.b + h <= H) opts.push([0, p.b - y])
        if (p.t - h >= 0) opts.push([0, p.t - h - y])
        if (!opts.length) continue
        opts.sort((a, b) => Math.abs(a[0]) + Math.abs(a[1]) - Math.abs(b[0]) - Math.abs(b[1]))
        x += opts[0]![0]; y += opts[0]![1]
      }
    }
    return [x, y]
  }

  private el(i: number): El {
    let e = this.pool[i]
    if (!e) {
      e = document.createElement('div') as El
      e.className = 'fbn'
      e.innerHTML = '<span class="n"></span><span class="s"></span>'
      this.root.appendChild(e)
      this.pool[i] = e
    }
    return e
  }

  /** Project every registered tag through the camera and place its DOM element. `dpr` snaps to device pixels. */
  sync(cam: Container, zoom: number, W: number, H: number, dpr: number) {
    zoomHint = zoom
    this.readHud(performance.now())
    let n = 0
    for (const t of reg) {
      const node = t.node
      if (node.destroyed) { reg.delete(t); continue }
      // camera-space position / scale / alpha / visibility by walking up to the camera container
      let x = node.x, y = node.y, sc = node.scale.x, al = node.alpha, vis = node.visible
      let p: Container | null = node.parent
      let hops = 0
      while (p && p !== cam && hops++ < 12) {
        if (!p.visible) { vis = false; break }
        x = x * p.scale.x + p.x; y = y * p.scale.y + p.y; sc *= p.scale.x; al *= p.alpha
        p = p.parent
      }
      if (!vis || p !== cam || al < 0.04) continue
      const sx = cam.x + x * zoom, sy = cam.y + y * zoom
      if (sx < -160 || sx > W + 160 || sy < -80 || sy > H + 120) continue
      const text = t.text()
      if (!text) continue
      const sub = t.sub?.() ?? ''
      const me = t.me?.() ? 1 : 0
      const bg = t.bg?.()
      const lo = zoom < 0.75 ? 1 : 0
      const e = this.el(n++)
      const key = `${text}\u0001${sub}\u0001${me}${t.dark ? 1 : 0}${t.kind}${lo}${bg ? bg.color + ':' + bg.alpha : ''}`
      if (e._k !== key) {
        e._k = key
        e.firstElementChild!.textContent = text
        const s = e.lastElementChild as HTMLElement
        s.textContent = sub
        s.style.display = sub ? '' : 'none'
        e.dataset.me = String(me); e.dataset.dark = t.dark ? '1' : '0'; e.dataset.kind = t.kind; e.dataset.lo = String(lo)
        if (me && t.kind === 'name') e.dataset.w2dNameMe = '1'; else delete e.dataset.w2dNameMe
        if (bg) { const c = bg.color; e.style.background = `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${Math.max(0.8, bg.alpha)})` } else e.style.background = ''
        e.style.display = ''
        e._w = e.offsetWidth; e._h = e.offsetHeight
      }
      const w = e._w ?? 0, h = e._h ?? 0
      let bx = sx - w / 2
      let by = sy - (t.anchor === 'bottom' ? h : h / 2)
      // signs / plaza labels stay clear of the Party, Today, Story and Actions panels
      if (t.kind === 'sign' && this.hud.length) [bx, by] = this.clearHud(bx, by, w * sc, h * sc, W, H)
      const px = Math.round(bx * dpr) / dpr
      const py = Math.round(by * dpr) / dpr
      const tx = `translate(${px}px,${py}px)${sc !== 1 ? ` scale(${sc.toFixed(3)})` : ''}`
      if (e._tx !== tx) { e._tx = tx; e.style.transform = tx }
      e.style.opacity = al < 1 ? al.toFixed(2) : ''
      e.style.visibility = ''
    }
    for (let i = n; i < this.used; i++) { const e = this.pool[i]!; e.style.visibility = 'hidden'; e._tx = undefined }
    this.used = n
  }

  destroy() { this.root.remove(); this.pool.length = 0; this.used = 0 }
}
