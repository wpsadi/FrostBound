'use client'
/**
 * PuzzleLabel — crisp text in 3D without downloading any font.
 * Draws with the system font stack into a CanvasTexture on a plane (troika/drei <Text> would
 * fetch fonts from a CDN, which we avoid). Supports wrapping, rounded "bubble" backgrounds,
 * an optional speech-bubble tail and emoji.
 */
import { useEffect, useMemo, useState } from 'react'
import { emojiReady, withEmoji } from '@/lib/fonts'
import * as THREE from 'three'
import type { ThreeElements } from '@react-three/fiber'

export type PuzzleLabelProps = {
  text: string
  /** world-space height of one line of text */
  size?: number
  color?: string
  /** CSS font weight + family; px size is managed internally */
  weight?: number
  family?: string
  /** wrap width in world units (0 = no wrap) */
  maxWidth?: number
  align?: 'left' | 'center' | 'right'
  /** background bubble fill (CSS color) — omit for transparent */
  bg?: string
  border?: string
  /** speech bubble tail pointing down */
  tail?: boolean
  padding?: number // in line-heights
  opacity?: number
  glow?: string // text shadow color
  depthTest?: boolean
} & Omit<ThreeElements['group'], 'children'>

const FONT_PX = 72
const FAMILY = 'ui-rounded, "SF Pro Rounded", "Nunito", "Segoe UI", system-ui, sans-serif'

function wrap(ctx: CanvasRenderingContext2D, text: string, maxPx: number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    if (!maxPx) {
      out.push(para)
      continue
    }
    const words = para.split(/\s+/)
    let line = ''
    for (const w of words) {
      const test = line ? line + ' ' + w : w
      if (ctx.measureText(test).width > maxPx && line) {
        out.push(line)
        line = w
      } else line = test
    }
    out.push(line)
  }
  return out
}

export function PuzzleLabel({
  text,
  size = 0.25,
  color = '#ffffff',
  weight = 700,
  family = FAMILY,
  maxWidth = 0,
  align = 'center',
  bg,
  border,
  tail = false,
  padding = 0.45,
  opacity = 1,
  glow,
  depthTest = true,
  ...group
}: PuzzleLabelProps) {
  const [fontTick, setFontTick] = useState(0)
  useEffect(() => {
    let live = true
    emojiReady(`${weight} ${FONT_PX}px ${withEmoji(family)}`, text)?.then(() => live && setFontTick((t) => t + 1))
    return () => { live = false }
  }, [text, weight, family])
  const { texture, w, h } = useMemo(() => {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    const font = `${weight} ${FONT_PX}px ${withEmoji(family)}`
    ctx.font = font
    const unit = size / FONT_PX // world units per px
    const safe = text.length > 240 ? `${text.slice(0, 237).trimEnd()}…` : text
    const lines = wrap(ctx, safe, maxWidth ? maxWidth / unit : 0)
    const lineH = FONT_PX * 1.22
    const pad = bg ? FONT_PX * padding : FONT_PX * 0.15
    const tailH = bg && tail ? FONT_PX * 0.55 : 0
    const textW = Math.max(1, ...lines.map((l) => ctx.measureText(l).width))
    const cw = Math.ceil(textW + pad * 2)
    const ch = Math.ceil(lines.length * lineH + pad * 2 + tailH)
    canvas.width = Math.min(4096, cw)
    canvas.height = Math.min(4096, ch)
    const k = Math.min(1, 4096 / cw, 4096 / ch)
    if (k < 1) ctx.setTransform(k, 0, 0, k, 0, 0)
    ctx.font = font
    if (bg) {
      const r = Math.min(FONT_PX * 0.6, (ch - tailH) / 2)
      const bh = ch - tailH
      ctx.beginPath()
      ctx.moveTo(r, 0)
      ctx.arcTo(cw, 0, cw, bh, r)
      ctx.arcTo(cw, bh, 0, bh, r)
      if (tail) {
        ctx.lineTo(cw * 0.5 + FONT_PX * 0.35, bh)
        ctx.lineTo(cw * 0.5, ch - 2)
        ctx.lineTo(cw * 0.5 - FONT_PX * 0.35, bh)
      }
      ctx.arcTo(0, bh, 0, 0, r)
      ctx.arcTo(0, 0, cw, 0, r)
      ctx.closePath()
      ctx.fillStyle = bg
      ctx.fill()
      if (border) {
        ctx.lineWidth = 5
        ctx.strokeStyle = border
        ctx.stroke()
      }
    }
    ctx.fillStyle = color
    ctx.textBaseline = 'middle'
    ctx.textAlign = align
    if (glow) {
      ctx.shadowColor = glow
      ctx.shadowBlur = FONT_PX * 0.35
    }
    const x = align === 'center' ? cw / 2 : align === 'left' ? pad : cw - pad
    lines.forEach((l, i) => ctx.fillText(l, x, pad + lineH * (i + 0.5)))
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    tex.needsUpdate = true
    return { texture: tex, w: cw * unit, h: ch * unit }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fontTick: redraw after emoji glyphs load
  }, [text, size, color, weight, family, maxWidth, align, bg, border, tail, padding, glow, fontTick])

  useEffect(() => () => texture.dispose(), [texture])

  return (
    <group {...group}>
      <mesh position={[0, tail && bg ? h * 0.5 : 0, 0]} renderOrder={2}>
        <planeGeometry args={[w, h]} />
        <meshBasicMaterial
          map={texture}
          transparent
          opacity={opacity}
          toneMapped={false}
          depthWrite={false}
          depthTest={depthTest}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  )
}
