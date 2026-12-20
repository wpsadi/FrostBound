'use client'
/**
 * Photo mode — a little instant camera for the village.
 *
 *  - the camera button (or P) hides the HUD (`<html data-photo="1">`, CSS in globals.css "photo mode"
 *    block), and tells the 2D engine to free its camera, freeze the strolling villagers (optional),
 *    and lay a vignette + parchment polaroid frame over the world (`fb:photo` window event)
 *  - drag / WASD pan, scroll / pinch zoom, 1–6 emote, Z dance: strike a pose
 *  - the shutter (button, Space or Enter) asks the engine for the framed picture (`fb:photo-shot`),
 *    then develops it here into a polaroid: parchment border, a strip of tape, the tale's title in
 *    the storybook hand and today's date, with an optional film look. Download or share it.
 *  - your friends see a 📸 pop over your head, and villagers in shot react to the flash
 *
 * Bridge (no direct engine import, so the HUD never pulls PixiJS in):
 *   window 'fb:photo'      { on: boolean, freeze?: boolean }
 *   window 'fb:photo-shot' { resolve(canvas | null) }
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
import { send } from '@/lib/net'
import { sfx } from '@/lib/audio/sfx'
import { prefersReducedMotion } from '@/components/ui/a11y'
import { useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'

type Film = 'natural' | 'cocoa' | 'frost' | 'ink'
const FILMS: { id: Film; label: DictKey; emoji: string; css: string }[] = [
  { id: 'natural', label: 'photo.film.natural', emoji: '🌤️', css: 'none' },
  { id: 'cocoa', label: 'photo.film.cocoa', emoji: '☕', css: 'sepia(0.38) saturate(1.15) contrast(1.04) brightness(1.03)' },
  { id: 'frost', label: 'photo.film.frost', emoji: '❄️', css: 'saturate(0.78) hue-rotate(-12deg) brightness(1.07) contrast(1.05)' },
  { id: 'ink', label: 'photo.film.ink', emoji: '🖋️', css: 'grayscale(1) contrast(1.18) brightness(1.04)' },
]

/** Same maths as Engine.photoInsets(): the polaroid's chin, where our controls sit. */
const FRAMES_LIGHT: Frame[] = ['polaroid', 'snow', 'postcard']
const FRAMES_DARK: Frame[] = ['polaroid', 'spooky', 'postcard']
const TIMERS = [0, 3, 5, 10] as const
const FRAME_LABEL: Record<Frame, DictKey> = { polaroid: 'photo.frame.polaroid', snow: 'photo.frame.snow', postcard: 'photo.frame.postcard', spooky: 'photo.frame.spooky' }
const chinOf = (w: number, h: number) => Math.round(Math.max(64, Math.max(10, Math.min(w, h) * 0.035) * 3.4))

const isTyping = () => {
  const el = document.activeElement as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
}

function requestShot(): Promise<HTMLCanvasElement | null> {
  return new Promise((resolve) => {
    let done = false
    const fin = (c: HTMLCanvasElement | null) => { if (!done) { done = true; resolve(c) } }
    window.dispatchEvent(new CustomEvent('fb:photo-shot', { detail: { resolve: fin } }))
    setTimeout(() => fin(null), 1500) // no engine listening (still loading?)
  })
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'frostbound'

type Frame = 'polaroid' | 'snow' | 'postcard' | 'spooky'
const PAPER: Record<Frame, { bg: [string, string, string]; ink: string; sub: string }> = {
  polaroid: { bg: ['#fbf4e3', '#f3e7cb', '#ead9b5'], ink: '#3b2610', sub: 'rgba(59,38,16,0.7)' },
  snow: { bg: ['#f6fcff', '#e4f2fb', '#cfe3f2'], ink: '#1f3b57', sub: 'rgba(31,59,87,0.7)' },
  postcard: { bg: ['#fffaf0', '#f6ecd5', '#ecdfbf'], ink: '#4a2a14', sub: 'rgba(74,42,20,0.7)' },
  spooky: { bg: ['#2d2342', '#241b38', '#191228'], ink: '#f4e6c6', sub: 'rgba(244,230,198,0.75)' },
}

function flake(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rot)
  ctx.beginPath()
  for (let i = 0; i < 6; i++) {
    ctx.moveTo(0, 0); ctx.lineTo(0, -r)
    ctx.moveTo(0, -r * 0.55); ctx.lineTo(-r * 0.22, -r * 0.8)
    ctx.moveTo(0, -r * 0.55); ctx.lineTo(r * 0.22, -r * 0.8)
    ctx.rotate(Math.PI / 3)
  }
  ctx.stroke()
  ctx.restore()
}

export type PhotoCaption = { title: string; sub: string; names: string; dark: boolean }

/** Develop the raw frame (device pixels) into a framed print: polaroid, snowflake border, postcard or spooky. */
async function develop(src: HTMLCanvasElement, film: Film, frame: Frame, cap: PhotoCaption): Promise<HTMLCanvasElement> {
  const { dark } = cap
  const k = Math.min(1, 3000 / src.width)
  const pw = Math.round(src.width * k), ph = Math.round(src.height * k)
  const side = Math.round(pw * (frame === 'postcard' ? 0.055 : 0.045))
  const chin = Math.round(Math.max(pw * (frame === 'postcard' ? 0.15 : 0.17), ph * (frame === 'postcard' ? 0.17 : 0.2)))
  const W = pw + side * 2, H = ph + side + chin
  const px = side, py = side // photo origin
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const ctx = c.getContext('2d')!
  const pal = PAPER[frame]
  const bg = ctx.createLinearGradient(0, 0, W * 0.3, H)
  bg.addColorStop(0, pal.bg[0]); bg.addColorStop(0.6, pal.bg[1]); bg.addColorStop(1, pal.bg[2])
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)
  // grain + fibres (seeded, so the same picture develops the same)
  let seed = 1225
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const spooky = frame === 'spooky'
  for (let i = 0; i < (W * H) / 1400; i++) {
    ctx.fillStyle = `rgba(${spooky ? '200,180,255' : rnd() < 0.5 ? '120,86,40' : '255,255,255'},${0.03 + rnd() * 0.05})`
    ctx.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2, 1 + rnd() * 2)
  }
  if (frame === 'postcard') {
    // airmail stripes round the edge, paper inset over them
    const band = Math.round(side * 0.42)
    ctx.save()
    ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.rect(band, band, W - band * 2, H - band * 2)
    ctx.clip('evenodd')
    ctx.translate(W / 2, H / 2); ctx.rotate(-Math.PI / 4)
    const d = Math.hypot(W, H), sw = band * 1.6
    for (let x = -d, i = 0; x < d; x += sw, i++) { ctx.fillStyle = i % 2 ? '#2c5fa8' : '#d8483c'; ctx.fillRect(x, -d, sw * 0.5, d * 2) ; ctx.fillStyle = '#fffaf0'; ctx.fillRect(x + sw * 0.5, -d, sw * 0.5, d * 2) }
    ctx.restore()
  }
  const edge = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.45, W / 2, H / 2, Math.max(W, H) * 0.75)
  edge.addColorStop(0, 'rgba(0,0,0,0)')
  edge.addColorStop(1, spooky ? 'rgba(0,0,0,0.35)' : 'rgba(110,70,20,0.2)')
  ctx.fillStyle = edge
  ctx.fillRect(0, 0, W, H)
  // the photo, with its film look
  ctx.save()
  ctx.shadowColor = 'rgba(20,10,5,0.5)'
  ctx.shadowBlur = Math.round(side * 0.35)
  ctx.shadowOffsetY = 2
  ctx.fillStyle = '#000'
  ctx.fillRect(px, py, pw, ph)
  ctx.restore()
  const look = FILMS.find((f) => f.id === film)?.css ?? 'none'
  ctx.save()
  if (look !== 'none' && 'filter' in ctx) ctx.filter = look
  ctx.drawImage(src, px, py, pw, ph)
  ctx.restore()
  const sheen = ctx.createLinearGradient(px, py, px + pw, py + ph)
  sheen.addColorStop(0, 'rgba(255,240,210,0.10)'); sheen.addColorStop(0.5, 'rgba(255,255,255,0)'); sheen.addColorStop(1, 'rgba(40,20,60,0.10)')
  ctx.fillStyle = sheen
  ctx.fillRect(px, py, pw, ph)
  ctx.strokeStyle = spooky ? 'rgba(220,200,255,0.35)' : 'rgba(60,35,10,0.35)'
  ctx.lineWidth = 1.5
  ctx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1)

  const css = getComputedStyle(document.documentElement)
  const display = css.getPropertyValue('--font-display').trim() || 'Georgia, serif'
  const sans = css.getPropertyValue('--font-sans').trim() || 'system-ui, sans-serif'
  const emoji = (ch: string, x: number, y: number, size: number, alpha = 1, rot = 0) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.globalAlpha = alpha
    ctx.font = `${Math.round(size)}px ${sans}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = pal.ink
    ctx.fillText(ch, 0, 0); ctx.restore()
  }

  // frame decorations
  if (frame === 'polaroid' || frame === 'spooky') {
    ctx.save()
    ctx.translate(W / 2, side * 0.55); ctx.rotate(-0.04)
    const tw = Math.round(W * 0.18), th = Math.round(side * 1.25)
    ctx.fillStyle = frame === 'spooky' ? 'rgba(160,140,220,0.6)' : 'rgba(214,92,80,0.5)'
    ctx.fillRect(-tw / 2, -th / 2, tw, th)
    ctx.fillStyle = 'rgba(255,255,255,0.35)'
    for (let x = -tw / 2 + 6; x < tw / 2; x += 14) ctx.fillRect(x, -th / 2, 5, th)
    ctx.restore()
  }
  if (frame === 'snow') {
    ctx.strokeStyle = 'rgba(70,130,190,0.55)'; ctx.lineCap = 'round'
    const r = side * 0.3
    ctx.lineWidth = Math.max(1.2, r * 0.12)
    for (let x = side * 0.9; x < W - side * 0.5; x += r * 3.4) { flake(ctx, x, side / 2, r * (0.7 + rnd() * 0.5), rnd() * 3) }
    for (let y = side * 1.9; y < py + ph; y += r * 3.4) { flake(ctx, side / 2, y, r * (0.7 + rnd() * 0.5), rnd() * 3); flake(ctx, W - side / 2, y + r, r * (0.7 + rnd() * 0.5), rnd() * 3) }
    ctx.lineWidth = Math.max(1.5, r * 0.16)
    flake(ctx, W - side * 1.6, H - chin * 0.5, chin * 0.26, 0.3)
    flake(ctx, side * 1.6, H - chin * 0.5, chin * 0.18, 1)
    // frosted rim over the photo's lower edge
    const rim = ctx.createLinearGradient(0, py + ph - side, 0, py + ph)
    rim.addColorStop(0, 'rgba(255,255,255,0)'); rim.addColorStop(1, 'rgba(235,248,255,0.55)')
    ctx.fillStyle = rim; ctx.fillRect(px, py + ph - side, pw, side)
  }
  if (spooky) {
    // cobweb in the corner, bats, a pale moon
    ctx.strokeStyle = 'rgba(230,220,255,0.5)'; ctx.lineWidth = Math.max(1, side * 0.03)
    const cw = chin * 0.9
    for (let i = 1; i <= 4; i++) { ctx.beginPath(); ctx.arc(px, py, (cw * i) / 4, 0, Math.PI / 2); ctx.stroke() }
    for (let i = 0; i <= 3; i++) { const a = (i * Math.PI) / 6; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(a) * cw, py + Math.sin(a) * cw); ctx.stroke() }
    emoji('🦇', W - side * 1.8, side * 0.5, side * 0.9, 0.9, 0.2)
    emoji('🌙', W - side - chin * 0.25, H - chin * 0.5, chin * 0.3, 0.9)
    emoji('🕯️', side + chin * 0.25, H - chin * 0.5, chin * 0.26, 0.9)
  }
  if (frame === 'polaroid') emoji(dark ? '🕯️' : '❄️', W - side - chin * 0.22, H - chin * 0.25, chin * 0.2, 0.55)
  if (frame === 'postcard') {
    // a stamp with a wavy postmark across it
    const sw = chin * 0.62, sh = sw * 1.15, sx = W - side * 1.3 - sw, sy = H - chin + (chin - sh) / 2 - side * 0.1
    ctx.save(); ctx.translate(sx + sw / 2, sy + sh / 2); ctx.rotate(0.06)
    ctx.fillStyle = '#fffaf0'; ctx.fillRect(-sw / 2, -sh / 2, sw, sh)
    ctx.fillStyle = dark ? '#3b2a63' : '#2f7a58'; ctx.fillRect(-sw / 2 + sw * 0.08, -sh / 2 + sw * 0.08, sw * 0.84, sh - sw * 0.16)
    ctx.restore()
    emoji(dark ? '🌙' : '🎄', sx + sw / 2, sy + sh / 2, sw * 0.5, 1, 0.06)
    ctx.strokeStyle = 'rgba(60,30,20,0.55)'; ctx.lineWidth = Math.max(1.2, side * 0.04)
    for (let i = 0; i < 4; i++) { ctx.beginPath(); for (let x = 0; x <= sw * 1.7; x += 4) { const y = sy + sh * 0.3 + i * sh * 0.13 + Math.sin(x / (sw * 0.12)) * sh * 0.03; x ? ctx.lineTo(sx - sw * 0.5 + x, y) : ctx.moveTo(sx - sw * 0.5, y) } ctx.stroke() }
  }

  // caption, in the storybook hand
  const text = frame === 'postcard' ? cap.title : cap.title
  const big = Math.round(chin * (frame === 'postcard' ? 0.34 : 0.3))
  try { await Promise.race([document.fonts?.load(`italic ${big}px ${display}`, text), new Promise((r) => setTimeout(r, 600))]) } catch { /* fonts are a nicety */ }
  const hasNames = !!cap.names
  const cx = frame === 'postcard' ? W / 2 - chin * 0.3 : W / 2
  const maxTextW = frame === 'postcard' ? pw * 0.66 : pw * 0.9
  const cy = py + ph + chin * (hasNames ? 0.36 : 0.46)
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  ctx.fillStyle = pal.ink
  let size = big
  ctx.font = `italic ${size}px ${display}`
  while (ctx.measureText(text).width > maxTextW && size > 12) { size -= 2; ctx.font = `italic ${size}px ${display}` }
  ctx.fillText(text, cx, cy)
  let ly = cy + size * 0.5 + chin * 0.13
  const small = Math.round(chin * 0.115)
  ctx.font = `700 ${small}px ${sans}`
  ctx.fillStyle = pal.sub
  ctx.fillText(cap.sub, cx, ly)
  if (hasNames) {
    ly += small * 1.5
    let ns = Math.round(chin * 0.13)
    ctx.font = `italic ${ns}px ${display}`
    while (ctx.measureText(cap.names).width > maxTextW && ns > 9) { ns -= 1; ctx.font = `italic ${ns}px ${display}` }
    ctx.fillText(cap.names, cx, ly)
  }
  return c
}

export function PhotoMode() {
  const t = useT()
  const room = useGame((s) => s.room)
  const companions = useGame((s) => s.companions)
  const dark = room?.way.theme === 'dark'
  const frames = dark ? FRAMES_DARK : FRAMES_LIGHT
  const [frame, setFrame] = useState<Frame>('polaroid')
  const [timer, setTimer] = useState<(typeof TIMERS)[number]>(0)
  const [withNames, setWithNames] = useState(false)
  const [count, setCount] = useState<number | null>(null)
  const countRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const usedFrame: Frame = frames.includes(frame) ? frame : frames[0]
  const [on, setOn] = useState(false)
  const [freeze, setFreeze] = useState(true)
  const [film, setFilm] = useState<Film>('natural')
  const [busy, setBusy] = useState(false)
  const [flash, setFlash] = useState(0)
  const [shot, setShot] = useState<{ url: string; blob: Blob; name: string } | null>(null)
  const [chin, setChin] = useState(72)
  const onRef = useRef(on)
  onRef.current = on
  const shotRef = useRef(shot)
  shotRef.current = shot

  const toggle = useCallback((next?: boolean) => {
    const v = next ?? !onRef.current
    if (v === onRef.current) return
    onRef.current = v
    sfx.play(v ? 'open' : 'close', { volume: 0.5 })
    setOn(v)
  }, [])

  // mirror state onto <html> + the engine
  useEffect(() => {
    const root = document.documentElement
    if (on) root.dataset.photo = '1'
    else delete root.dataset.photo
    window.dispatchEvent(new CustomEvent('fb:photo', { detail: { on, freeze } }))
  }, [on, freeze])
  useEffect(() => {
    const root = document.documentElement
    if (on && film !== 'natural') root.dataset.photoFilm = film
    else delete root.dataset.photoFilm
  }, [on, film])
  // leave cleanly on unmount
  useEffect(() => () => {
    delete document.documentElement.dataset.photo
    delete document.documentElement.dataset.photoFilm
    window.dispatchEvent(new CustomEvent('fb:photo', { detail: { on: false } }))
  }, [])
  // a station / NPC panel or a story cutscene takes over: put the camera away
  useEffect(() => useGame.subscribe((s, prev) => {
    if (!onRef.current) return
    if ((s.panel && !prev.panel) || (s.cutscenes.length > 0 && prev.cutscenes.length === 0)) setOn(false)
  }), [])
  // chin height follows the viewport
  useEffect(() => {
    const fit = () => setChin(chinOf(window.innerWidth, window.innerHeight))
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])
  // free the blob url when the print is dismissed
  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url) }, [shot])

  const shoot = useCallback(async () => {
    if (busy || !room) return
    setBusy(true)
    const calm = prefersReducedMotion()
    sfx.duck(900, 0.55)
    sfx.play('click', { volume: 0.7, pitch: 0.62 })
    setTimeout(() => sfx.play('tick', { volume: 0.45, pitch: 1.6 }), 70)
    setFlash((n) => n + 1)
    try {
      const raw = await requestShot()
      if (!raw) { useGame.getState().toast(t('photo.fogged'), 'bad'); return }
      const date = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
      const sub = room.status === 'finished' ? t('photo.lastnight', { date }) : t('photo.dayline', { day: room.day, date })
      const who = withNames
        ? [...room.members.map((m) => m.username), ...Object.values(companions).map((c) => `🐾 ${c.name}`)].slice(0, 7).join(', ')
        : ''
      const title = usedFrame === 'postcard' ? t('photo.greetings', { title: room.way.title }) : room.way.title
      const card = await develop(raw, film, usedFrame, { title, sub, names: who ? t('photo.with', { names: who }) : '', dark: !!dark })
      const blob = await new Promise<Blob | null>((r) => card.toBlob(r, 'image/png'))
      if (!blob) { useGame.getState().toast(t('photo.jammed'), 'bad'); return }
      const name = `frostbound-${slug(room.way.title)}-day${room.day}.png`
      setShot({ url: URL.createObjectURL(blob), blob, name })
      setTimeout(() => sfx.play('whoosh', { volume: 0.22, pitch: 1.5 }), calm ? 0 : 180)
      send({ t: 'emote', emoji: '📸' })
      const g = useGame.getState()
      const me = g.user?.username
      if (me) useGame.setState({ emotes: { ...g.emotes, [me]: { emoji: '📸', at: Date.now() } } })
    } finally {
      setBusy(false)
    }
  }, [busy, room, film, usedFrame, withNames, companions, dark, t])

  const cancelCount = useCallback(() => {
    if (countRef.current) clearTimeout(countRef.current)
    countRef.current = null
    setCount(null)
  }, [])
  // the shutter: straight away, or after a self-timer countdown (press again to cancel)
  const snap = useCallback(async () => {
    if (countRef.current) { cancelCount(); sfx.play('close', { volume: 0.4 }); return }
    if (busy) return
    if (timer === 0) { await shoot(); return }
    const step = (n: number) => {
      if (n === 0) { countRef.current = null; setCount(null); void shoot(); return }
      setCount(n)
      sfx.play('tick', { volume: 0.5, pitch: n === 1 ? 1.7 : 1.2 })
      countRef.current = setTimeout(() => step(n - 1), 1000)
    }
    step(timer)
  }, [busy, timer, shoot, cancelCount])
  useEffect(() => { if (!on) cancelCount() }, [on, cancelCount])
  useEffect(() => cancelCount, [cancelCount])

  const download = useCallback(() => {
    const s = shotRef.current
    if (!s) return
    const a = document.createElement('a')
    a.href = s.url
    a.download = s.name
    document.body.appendChild(a)
    a.click()
    a.remove()
    sfx.play('success', { volume: 0.4 })
  }, [])
  const share = useCallback(async () => {
    const s = shotRef.current
    if (!s) return
    const file = new File([s.blob], s.name, { type: 'image/png' })
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: room?.way.title ?? 'Frostbound' })
      else download()
    } catch { /* cancelled */ }
  }, [room, download])

  const copy = useCallback(async () => {
    const s = shotRef.current
    if (!s) return
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': s.blob })])
      useGame.getState().toast(t('photo.copied'), 'good')
      sfx.play('success', { volume: 0.4 })
    } catch { useGame.getState().toast(t('photo.copyfail'), 'bad') }
  }, [t])

  // keys: P toggles, Space / Enter snap, Escape closes the print, then the camera
  useEffect(() => {
    // capture phase: we see the key before the chat box (Enter → focus chat) and the world (Space → snowball),
    // and keep the keys we handle to ourselves
    const onKey = (e: KeyboardEvent) => {
      if (isTyping() || e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      const k = e.key.toLowerCase()
      // a focused control keeps its own Space / Enter (the shutter is itself a button)
      if ((k === ' ' || k === 'enter') && t?.tagName === 'BUTTON' && t.closest('.fb-photo')) return
      const own = () => { e.preventDefault(); e.stopPropagation() }
      if (shotRef.current && (k === 'escape' || k === 'enter')) { own(); setShot(null); return }
      if (k === 'p' && !e.repeat) {
        if (!onRef.current && useGame.getState().panel) return
        own()
        toggle()
        return
      }
      if (!onRef.current) return
      if (k === 'escape') { own(); toggle(false) }
      else if (k === ' ' || k === 'enter') { own(); if (!e.repeat) void snap() }
      else if (k === 't') { own(); setTimer((v) => TIMERS[(TIMERS.indexOf(v) + 1) % TIMERS.length]); sfx.play('tick', { volume: 0.35 }) }
      else if (k === 'f') { own(); setFrame((f) => { const i = frames.indexOf(f); return frames[(i + 1) % frames.length] }); sfx.play('tick', { volume: 0.35, pitch: 1.2 }) }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [toggle, snap, frames])

  // Menu › Tools › Photo mode
  useEffect(() => {
    const onReq = (e: Event) => { if (useGame.getState().panel) return; toggle((e as CustomEvent<{ on?: boolean }>).detail?.on ?? true) }
    window.addEventListener('fb:photo-mode', onReq)
    return () => window.removeEventListener('fb:photo-mode', onReq)
  }, [toggle])

  if (!room) return null
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  const canCopy = typeof navigator !== 'undefined' && typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write
  const hasWho = room.members.length > 1 || Object.keys(companions).length > 0

  return (
    <div className="fb-photo pointer-events-none absolute inset-0 z-30">
      {/* no floating camera button: Menu › Tools › Photo mode (or P) opens it */}

      {on && (
        <div role="toolbar" aria-label={t('photo.bar')} className="fb-photo-chin pointer-events-auto absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 px-[max(0.75rem,3.5vmin)]" style={{ height: chin }}>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 max-sm:max-w-[34%]">
            <button type="button" onClick={() => { setFreeze((f) => !f); sfx.play('tick', { volume: 0.4 }) }} aria-pressed={freeze} className="fb-photo-pill" title={t('photo.still.title')}>
              {freeze ? `🧊 ${t('photo.still')}` : `🚶 ${t('photo.bustle')}`}
            </button>
            <div role="radiogroup" aria-label={t('photo.film')} className="flex items-center gap-1 max-lg:hidden">
              {FILMS.map((f) => (
                <button key={f.id} type="button" role="radio" aria-checked={film === f.id} onClick={() => { setFilm(f.id); sfx.play('tick', { volume: 0.35, pitch: 1.2 }) }} className="fb-photo-pill" title={t('photo.film.title', { name: t(f.label) })}>
                  <span aria-hidden>{f.emoji}</span> <span className="max-xl:hidden">{t(f.label)}</span>
                </button>
              ))}
            </div>
            <div role="radiogroup" aria-label={t('photo.frames')} className="flex items-center gap-1 max-md:hidden">
              {frames.map((f) => (
                <button key={f} type="button" role="radio" aria-checked={usedFrame === f} onClick={() => { setFrame(f); sfx.play('tick', { volume: 0.35, pitch: 1.3 }) }} className="fb-photo-pill">
                  {t(FRAME_LABEL[f])}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => void snap()}
            disabled={busy}
            aria-label={count !== null ? t('photo.count.cancel') : t('photo.shutter')}
            className="fb-shutter absolute left-1/2 -translate-x-1/2"
            style={{ width: Math.min(64, chin - 10), height: Math.min(64, chin - 10) }}
          >
            <span className="fb-shutter-core" />
          </button>

          <div className="flex items-center gap-1.5">
            <span className="fb-photo-hint max-xl:hidden">{t('photo.hint')}</span>
            <button
              type="button"
              onClick={() => { setTimer((v) => TIMERS[(TIMERS.indexOf(v) + 1) % TIMERS.length]); sfx.play('tick', { volume: 0.35 }) }}
              className="fb-photo-pill"
              aria-label={`${t('photo.timer')}: ${timer ? t('photo.timer.n', { n: timer }) : t('photo.timer.off')}`}
              title={`${t('photo.timer')} (T)`}
            >
              ⏱ {timer ? t('photo.timer.n', { n: timer }) : <span className="max-sm:hidden">{t('photo.timer.off')}</span>}
            </button>
            {hasWho && (
              <button type="button" onClick={() => { setWithNames((v) => !v); sfx.play('tick', { volume: 0.35 }) }} aria-pressed={withNames} className="fb-photo-pill" title={t('photo.names.title')}>
                🏷️ <span className="max-sm:hidden">{t('photo.names')}</span>
              </button>
            )}
            <button type="button" onClick={() => toggle(false)} className="fb-photo-pill" aria-label={t('photo.done.title')} title={t('photo.done.title')}>
              ✕ <span className="max-sm:hidden">{t('photo.done')}</span>
            </button>
          </div>
        </div>
      )}

      {count !== null && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center" role="status" aria-live="assertive">
          <span key={count} className="fb-photo-count" style={{ top: 0 }}>{count}</span>
        </div>
      )}

      {flash > 0 && <div key={flash} className="fb-photo-flash" aria-hidden />}

      {shot && (
        <div className="fb-photo-print-veil pointer-events-auto absolute inset-0 grid place-items-center p-4" onClick={() => setShot(null)}>
          <div role="dialog" aria-modal="true" aria-label={t('photo.dialog')} className="flex max-h-full flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={shot.url} alt={t('photo.alt', { frame: t(FRAME_LABEL[usedFrame]), title: room.way.title })} className="fb-photo-print max-h-[72svh] max-w-[min(92vw,56rem)] object-contain" />
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" onClick={download} className="btn-ember rounded-xl px-4 py-2 font-bold">⬇ {t('photo.save')}</button>
              {canCopy && <button type="button" onClick={() => void copy()} className="fb-photo-pill !px-4 !py-2">📋 {t('photo.copy')}</button>}
              {canShare && <button type="button" onClick={() => void share()} className="fb-photo-pill !px-4 !py-2">↗ {t('photo.share')}</button>}
              <button type="button" autoFocus onClick={() => setShot(null)} className="fb-photo-pill !px-4 !py-2">📸 {t('photo.keep')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function CameraIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.3-1.8c.3-.4.7-.6 1.2-.6h2.8c.5 0 .9.2 1.2.6L15.9 6h1.6A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5v-8Z" fill="currentColor" opacity=".18" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <circle cx="12" cy="12.5" r="3.6" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="12" cy="12.5" r="1.3" fill="currentColor" />
      <path d="M17 9h.01" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  )
}
