import { Container, Graphics, Text, TextStyle } from 'pixi.js'
import type { Theme } from './palette'
import { DOM_TAG_H, domTagsOn, domTagZoom, registerTag } from '../domlabels'
import { textRes } from '../textres'

const NAME_FONT = '"Nunito", "Quicksand", ui-rounded, "SF Pro Rounded", "Segoe UI", system-ui, sans-serif'
const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", "Twemoji Mozilla", "EmojiOne Color", sans-serif'

export const EMOTE_LIFE = 3.5
export const BUBBLE_LIFE = 7
const BUBBLE_MAX_W = 180

function easeOutBack(t: number): number {
  const c1 = 1.9
  const c3 = c1 + 1
  const u = t - 1
  return 1 + c3 * u * u * u + c1 * u * u
}

interface TagPalette {
  fill: number
  hi: number
  grain: number
  edge: number
  me: number
  nail: number
  text: number
  sub: number
}

const TAG: Record<Theme, TagPalette> = {
  light: { fill: 0x8b5a34, hi: 0xb98150, grain: 0x5e3a1f, edge: 0x4a2c18, me: 0xffd36b, nail: 0xf3d58a, text: 0xfff3dc, sub: 0xf6dcb4 },
  dark: { fill: 0x2a2538, hi: 0x3e3753, grain: 0x18141f, edge: 0x4d4563, me: 0x9b7bff, nail: 0x9aa0b5, text: 0xe9e0ff, sub: 0xb7a9e0 },
}

/** Name tag + emote + speech bubble, stacked above a character. Lives in root space (never mirrored). */
export class Overlay {
  readonly root = new Container()
  private readonly theme: Theme
  private topY: number

  private readonly tag = new Container()
  private readonly tagBg = new Graphics()
  private readonly nameText: Text
  private readonly subText: Text
  private tagH = 0
  private isMe = false
  /** DOM mode: the name tag is a crisp DOM element (domlabels.ts); the Pixi tag only reserves its room */
  private readonly dom: boolean
  private unreg: (() => void) | null = null
  private nameStr = ''
  private subStr = ''
  private zKey = 1

  private readonly emote = new Container()
  private readonly emoteText: Text
  private emoteAge = -1

  private readonly bubble = new Container()
  private readonly bubbleBg = new Graphics()
  private readonly bubbleText: Text
  private bubbleAge = -1
  private bubbleH = 0
  private bubbleW = 0

  constructor(theme: Theme, topY: number) {
    this.theme = theme
    this.topY = topY
    const p = TAG[theme]
    this.root.label = 'overlay'
    this.nameText = new Text({
      text: '',
      resolution: textRes(),
      anchor: { x: 0.5, y: 0.5 },
      style: new TextStyle({
        fontFamily: NAME_FONT,
        fontSize: 9.5,
        fontWeight: '800',
        fill: p.text,
        letterSpacing: 0.3,
        dropShadow: { color: 0x000000, alpha: 0.35, blur: 0, distance: 1, angle: Math.PI / 2 },
      }),
    })
    this.subText = new Text({
      text: '',
      resolution: textRes(),
      anchor: { x: 0.5, y: 0.5 },
      style: new TextStyle({ fontFamily: NAME_FONT, fontSize: 7, fontStyle: 'italic', fontWeight: '600', fill: p.sub }),
    })
    this.tag.addChild(this.tagBg, this.nameText, this.subText)
    this.tag.visible = false
    this.dom = domTagsOn()
    if (this.dom) {
      this.tag.renderable = false
      this.unreg = registerTag({ node: this.tag, text: () => this.nameStr, sub: () => this.subStr, me: () => this.isMe, dark: theme === 'dark', anchor: 'bottom', kind: 'name' })
    }

    this.emoteText = new Text({
      text: '',
      resolution: textRes(),
      anchor: { x: 0.5, y: 1 },
      style: new TextStyle({ fontFamily: EMOJI_FONT, fontSize: 20 }),
    })
    this.emote.addChild(this.emoteText)
    this.emote.visible = false

    this.bubbleText = new Text({
      text: '',
      resolution: textRes(),
      anchor: { x: 0.5, y: 1 },
      style: new TextStyle({
        fontFamily: NAME_FONT,
        fontSize: 10,
        fontWeight: '600',
        fill: theme === 'dark' ? 0x2c2238 : 0x3d2a1a,
        wordWrap: true,
        breakWords: true,
        wordWrapWidth: BUBBLE_MAX_W - 16,
        align: 'center',
        lineHeight: 12.5,
      }),
    })
    this.bubble.addChild(this.bubbleBg, this.bubbleText)
    this.bubble.visible = false

    this.root.addChild(this.tag, this.bubble, this.emote)
    this.layout()
  }

  setTopY(y: number): void {
    this.topY = y
    this.layout()
  }

  setName(name: string, me: boolean, subtitle: string | undefined): void {
    const p = TAG[this.theme]
    const trimmed = name.trim()
    if (!trimmed) {
      this.tag.visible = false
      this.layout()
      return
    }
    this.isMe = me
    this.nameText.text = me ? `★ ${trimmed}` : trimmed
    this.nameStr = this.nameText.text
    this.nameText.style.fill = me ? (this.theme === 'dark' ? 0xfff2c4 : 0xfff8e6) : p.text
    const sub = subtitle?.trim() ?? ''
    this.subText.text = sub
    this.subStr = sub
    this.subText.visible = sub.length > 0
    const padX = 7
    const w = Math.ceil(Math.max(this.nameText.width, sub ? this.subText.width : 0) + padX * 2)
    const h = sub ? 22 : 14
    this.tagH = h
    const g = this.tagBg
    g.clear()
    const x = -w / 2
    const y = -h
    const rr = Math.min(7, h / 2)
    if (me) {
      g.roundRect(x - 2.5, y - 2.5, w + 5, h + 5, rr + 2.5).fill({ color: p.me, alpha: this.theme === 'dark' ? 0.35 : 0.45 })
    }
    g.roundRect(x, y + 1.2, w, h, rr).fill({ color: 0x000000, alpha: 0.22 })
    g.roundRect(x, y, w, h, rr).fill(p.fill)
    g.roundRect(x + 2, y + 1.3, w - 4, h * 0.42, rr * 0.7).fill({ color: p.hi, alpha: 0.6 })
    // wood grain / forged lines
    g.moveTo(x + 6, y + h * 0.62).quadraticCurveTo(x + w * 0.45, y + h * 0.5, x + w - 9, y + h * 0.7).stroke({ width: 0.6, color: p.grain, alpha: 0.4 })
    g.moveTo(x + 10, y + h * 0.82).quadraticCurveTo(x + w * 0.6, y + h * 0.9, x + w - 6, y + h * 0.78).stroke({ width: 0.5, color: p.grain, alpha: 0.3 })
    g.roundRect(x, y, w, h, rr).stroke({ width: me ? 1.4 : 1.1, color: me ? p.me : p.edge })
    // nails / rivets
    g.circle(x + 3.4, y + h / 2, 1).fill(p.nail)
    g.circle(x + w - 3.4, y + h / 2, 1).fill(p.nail)
    if (sub) {
      this.nameText.position.set(0, y + 7.3)
      this.subText.position.set(0, y + 16.2)
    } else {
      this.nameText.position.set(0, y + h / 2)
    }
    this.tag.visible = true
    this.layout()
  }

  setEmote(emoji: string | null): void {
    if (!emoji) {
      this.emote.visible = false
      this.emoteAge = -1
      return
    }
    this.emoteText.text = emoji
    this.emoteAge = 0
    this.emote.visible = true
    this.emote.scale.set(0.01)
    this.layout()
  }

  setBubble(text: string | null): void {
    const t = text?.trim() ?? ''
    if (!t) {
      // let it fade out gracefully if visible
      if (this.bubbleAge >= 0 && this.bubbleAge < BUBBLE_LIFE - 0.35) this.bubbleAge = BUBBLE_LIFE - 0.35
      return
    }
    this.bubbleText.text = t.length > 220 ? `${t.slice(0, 217)}…` : t
    const w = Math.ceil(Math.max(34, Math.min(BUBBLE_MAX_W, this.bubbleText.width + 16)))
    const h = Math.ceil(this.bubbleText.height + 9)
    this.bubbleW = w
    this.bubbleH = h
    const dark = this.theme === 'dark'
    const paper = dark ? 0xe8dbc0 : 0xfdf3dc
    const edge = dark ? 0x5f4c86 : 0xb88a52
    const tailH = 6
    const g = this.bubbleBg
    g.clear()
    const x = -w / 2
    const y = -tailH - h
    if (dark) g.roundRect(x - 2, y - 2, w + 4, h + 4, 10).fill({ color: 0x9b7bff, alpha: 0.18 })
    g.roundRect(x, y + 1.5, w, h, 8).fill({ color: 0x000000, alpha: 0.18 })
    g.roundRect(x, y, w, h, 8).fill(paper).stroke({ width: 1.3, color: edge })
    // parchment flecks + folded corner
    g.circle(x + 6, y + h - 4, 0.7).fill({ color: edge, alpha: 0.25 })
    g.circle(x + w - 9, y + 4, 0.6).fill({ color: edge, alpha: 0.25 })
    g.poly([x + w - 7, y, x + w, y + 7, x + w - 7, y + 7]).fill({ color: edge, alpha: 0.18 })
    // tail
    g.poly([-5, -tailH - 1.2, 5, -tailH - 1.2, 0.5, 0]).fill(paper)
    g.moveTo(-5, -tailH).lineTo(0.5, 0).lineTo(5, -tailH).stroke({ width: 1.3, color: edge, join: 'round' })
    this.bubbleText.position.set(0, -tailH - 4.5)
    this.bubbleAge = 0
    this.bubble.visible = true
    this.bubble.alpha = 0
    this.layout()
  }

  private layout(): void {
    const tagBottom = this.topY - 3
    this.tag.position.set(0, tagBottom)
    const th = this.dom ? (this.subStr ? DOM_TAG_H.two : DOM_TAG_H.one) / Math.max(0.4, domTagZoom()) : this.tagH
    const above = this.tag.visible ? tagBottom - th - 3 : tagBottom
    this.bubble.position.set(0, above)
    if (this.bubbleAge >= 0) {
      this.emote.position.set(this.bubbleW / 2 + 4, above - this.bubbleH - 2)
    } else {
      this.emote.position.set(0, above - 1)
    }
  }

  update(dt: number, t: number): void {
    if (this.dom && this.zKey !== domTagZoom()) { this.zKey = domTagZoom(); this.layout() }
    if (this.emoteAge >= 0) {
      this.emoteAge += dt
      const a = this.emoteAge
      if (a >= EMOTE_LIFE) {
        this.emote.visible = false
        this.emoteAge = -1
      } else {
        const pop = a < 0.45 ? easeOutBack(a / 0.45) : 1
        const wob = a < 0.45 ? 0 : Math.sin(t * 5) * 0.05
        this.emote.scale.set(pop)
        this.emote.rotation = wob
        this.emoteText.y = a < 0.45 ? 0 : -(a - 0.45) * 3
        this.emote.alpha = a > EMOTE_LIFE - 0.6 ? (EMOTE_LIFE - a) / 0.6 : 1
      }
    }
    if (this.bubbleAge >= 0) {
      this.bubbleAge += dt
      const a = this.bubbleAge
      if (a >= BUBBLE_LIFE) {
        this.bubble.visible = false
        this.bubbleAge = -1
        this.layout()
      } else {
        const inT = a < 0.22 ? a / 0.22 : 1
        const outT = a > BUBBLE_LIFE - 0.35 ? (BUBBLE_LIFE - a) / 0.35 : 1
        this.bubble.alpha = Math.min(inT, outT)
        const s = a < 0.3 ? 0.75 + 0.25 * easeOutBack(a / 0.3) : 1
        this.bubble.scale.set(s)
      }
    }
    if (this.isMe && this.tag.visible) {
      // gentle glow pulse on your own tag
      this.tagBg.alpha = 0.92 + Math.sin(t * 2.2) * 0.08
    }
  }

  destroy(): void {
    this.unreg?.()
    this.root.destroy({ children: true })
  }
}
