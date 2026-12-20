'use client'
/**
 * Minimap — a round parchment map of the village in a carved wooden frame.
 * Cheap 2D canvas (≤10 fps): a cached static layer (paper, districts, paths, houses, trees,
 * landmarks) + live stations (open / done / failed / locked), wandering NPCs, friends as
 * coloured pins, you as an arrow, and a dashed route hint to the nearest open station.
 * Clicking the map walks you there (`fb:walkto` → the 2D engine). Phones held sideways get a
 * small live button that opens a big map sheet.
 */
import { useEffect, useRef, useState } from 'react'
import { useGame, me, players } from '@/lib/store'
import { helpActive } from '@/lib/collab'
import { registry } from '@/components/game/interactables'
import {
  PATHS, PLAZA, PLAZA_RADIUS, SCATTER, WORLD_RADIUS, ZONE_CENTERS, ZONE_INFO, ZONE_LIST, landmarkPosition, mulberry32,
} from '@/components/three/world/layout'
import { currentDay, stationEmoji, stationStatus, stationsOf, type StationStatus } from '@/components/world2d/interact'
import { planRoute } from '@/components/world2d/route'
import { sfx } from '@/lib/audio/sfx'
import { useT } from '@/lib/i18n/client'
import { FORECAST } from '@/components/world2d/life/lamplight'
import { usePhoneLandscape } from '../mobile/media'
import type { Zone } from '@/lib/game/schema'

type Room = NonNullable<ReturnType<typeof useGame.getState>['room']>

const FPS_MS = 100
const ZONE_TINT: Record<Zone, string> = { cottage: '#c8553d', market: '#d99a2b', forest: '#3f7d52', lake: '#4a8fc0', tower: '#7b7f95', hall: '#8a5cd6' }

export function walkTo(x: number, z: number, target?: { kind: string; id: string }) {
  window.dispatchEvent(new CustomEvent('fb:walkto', { detail: { x, z, ...target } }))
}

/**
 * The map lives in the Today zone (hud/Hud.tsx → TodayPanel): on desktop it is the panel's "Map" tab
 * (a framed live map, always unfolded while that tab is showing); on phones held sideways it is a small
 * live button beside the "Today" chip that opens the big map sheet. The M key is handled by the Today panel
 * (desktop: switch tabs; phone: `fb:map-sheet`).
 */
export function Minimap() {
  const tr = useT()
  const room = useGame((s) => s.room)
  const phone = usePhoneLandscape()
  const [sheet, setSheet] = useState(false)
  useEffect(() => {
    const onSheet = () => setSheet((s) => !s)
    window.addEventListener('fb:map-sheet', onSheet)
    return () => window.removeEventListener('fb:map-sheet', onSheet)
  }, [])

  if (!room || room.status === 'lobby') return null

  if (phone) {
    return (
      <>
        <button
          type="button"
          onClick={() => { setSheet(true); sfx.play('open') }}
          aria-label={tr('a11y.openMap')}
          title={tr('a11y.mapTitle')}
          className="fb-minimap-frame pointer-events-auto relative shrink-0 rounded-full p-[3px] active:scale-95"
          style={frameStyle(3)}
        >
          <MapCanvas room={room} size={34} lite />
          <OpenBadge room={room} />
        </button>
        {sheet && <MapSheet room={room} onClose={() => setSheet(false)} />}
      </>
    )
  }

  return (
    <div className="pointer-events-auto relative flex flex-col items-center">
      <div className="fb-minimap-frame relative rounded-full p-[7px]" style={frameStyle(7)}>
        <Nails />
        <MapCanvas room={room} size={150} />
        <span aria-hidden className="pointer-events-none absolute top-[3px] left-1/2 -translate-x-1/2 font-display text-[9px] font-bold tracking-[.2em] text-[var(--frame-text)]/80">N</span>
      </div>
      <PlaceRibbon room={room} />
    </div>
  )
}

function frameStyle(pad: number): React.CSSProperties {
  return {
    padding: pad,
    background: 'radial-gradient(circle at 35% 25%, var(--frame-hi), transparent 55%), linear-gradient(160deg, var(--frame-top), var(--frame-bot))',
    boxShadow: '0 0 0 2px var(--frame-edge), inset 0 2px 0 var(--frame-hi), inset 0 -3px 6px rgba(0,0,0,.35), 0 8px 18px -6px rgba(0,0,0,.6), 0 0 22px -8px var(--glow)',
  }
}

function Nails() {
  return (
    <>
      {[45, 135, 225, 315].map((a) => (
        <span
          key={a}
          aria-hidden
          className="pointer-events-none absolute size-[5px] rounded-full bg-[var(--nail)] shadow-[inset_0_-1px_0_rgba(0,0,0,.4),0_0_0_1px_var(--frame-edge)]"
          style={{ left: `calc(50% + ${Math.sin((a * Math.PI) / 180) * 79}px - 2.5px)`, top: `calc(50% - ${Math.cos((a * Math.PI) / 180) * 79}px - 2.5px)` }}
        />
      ))}
    </>
  )
}

/** Little count of open stations (a wax seal on the frame). */
function OpenBadge({ room }: { room: Room }) {
  const n = stationsOf(room).filter((s) => { const st = stationStatus(room, s.a.id); return st === 'open' || st === 'failed' }).length
  if (!n) return null
  return (
    <span className="pointer-events-none absolute -right-1 -bottom-1 grid size-[18px] animate-pulse place-items-center rounded-full bg-[var(--wax)] text-[10px] font-black text-[var(--wax-text)] shadow-[0_0_0_2px_var(--frame-edge),0_0_10px_var(--glow)]">
      {n}
    </span>
  )
}

function PlaceRibbon({ room }: { room: Room }) {
  const t = useT()
  const day = currentDay(room)
  if (!day || room.status !== 'playing') return null
  const fc = FORECAST[day.ambience as keyof typeof FORECAST]
  const nx = room.way.days[room.day]?.ambience as keyof typeof FORECAST | undefined
  const wx = fc ? `${fc.glyph} ${t(fc.key as 'weather.dusk')}` : ''
  const tip = [`Day ${room.day} · ${day.locationName}`, wx, nx && FORECAST[nx] ? t('weather.tomorrow', { w: t(FORECAST[nx].key as 'weather.dusk') }) : ''].filter(Boolean).join(' — ')
  return (
    <div
      className="-mt-2.5 max-w-[11.5rem] truncate rounded-[3px] px-2.5 py-0.5 text-center font-display text-[10.5px] italic font-bold text-[var(--wax-text)] shadow-[0_2px_4px_rgba(0,0,0,.4)]"
      style={{ background: 'linear-gradient(180deg, var(--ribbon), var(--ribbon-2))', clipPath: 'polygon(0 0, 100% 0, 96% 50%, 100% 100%, 0 100%, 4% 50%)' }}
      title={tip}
    >
      {ZONE_INFO[day.zone].emoji}{fc && <span className="opacity-70" aria-label={wx}>{fc.glyph}</span>} Day {room.day} · {day.locationName}
    </div>
  )
}

function MapSheet({ room, onClose }: { room: Room; onClose: () => void }) {
  const tr = useT()
  const [size, setSize] = useState(300)
  useEffect(() => {
    const fit = () => setSize(Math.max(200, Math.min(380, Math.floor(Math.min(window.innerHeight * 0.86, window.innerWidth * 0.6)) - 20)))
    fit()
    window.addEventListener('resize', fit)
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('resize', fit); window.removeEventListener('keydown', esc) }
  }, [onClose])
  const day = currentDay(room)
  return (
    <div role="dialog" aria-label={tr('a11y.mapTitle')} className="pointer-events-auto fixed inset-0 z-[45] flex items-center justify-center gap-4 bg-black/45 animate-pop" onClick={onClose}>
      <div className="relative rounded-full" style={frameStyle(9)} onClick={(e) => e.stopPropagation()}>
        <MapCanvas room={room} size={size} big onPicked={onClose} />
        <span aria-hidden className="pointer-events-none absolute top-[3px] left-1/2 -translate-x-1/2 font-display text-[10px] font-bold tracking-[.2em] text-[var(--frame-text)]/80">N</span>
      </div>
      <div className="paper flex max-w-[11rem] flex-col gap-1.5 px-3 py-2.5 text-[11px] leading-tight" onClick={(e) => e.stopPropagation()}>
        {day && <div className="font-display text-xs font-bold italic">{ZONE_INFO[day.zone].emoji} {day.locationName}</div>}
        <div className="opacity-80">Tap a station to walk there.</div>
        <Legend dot="#ffcf6a" label="Open station" />
        <Legend dot="#5fae6e" label="Solved" />
        <Legend dot="#ff7a6b" label="Try again" />
        <Legend dot="#8a8f9e" label="Not yet" />
        <button type="button" onClick={onClose} className="chip mt-1 px-2 py-1 text-xs font-bold">Close map</button>
      </div>
    </div>
  )
}
function Legend({ dot, label }: { dot: string; label: string }) {
  return <div className="flex items-center gap-1.5"><span className="size-2.5 rounded-full ring-1 ring-black/40" style={{ background: dot }} />{label}</div>
}

// =================================================================== canvas
type Hot = { x: number; y: number; r: number; label: string; wx: number; wz: number; kind?: string; id?: string }

function cssVar(name: string, fb: string) {
  try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fb } catch { return fb }
}

function MapCanvas({ room, size, lite = false, big = false, onPicked }: { room: Room; size: number; lite?: boolean; big?: boolean; onPicked?: () => void }) {
  const tr = useT()
  const ref = useRef<HTMLCanvasElement>(null)
  const roomRef = useRef(room)
  roomRef.current = room
  const hot = useRef<Hot[]>([])
  const ping = useRef<{ x: number; z: number; at: number } | null>(null)

  useEffect(() => {
    const cv = ref.current
    if (!cv) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    cv.width = Math.round(size * dpr)
    cv.height = Math.round(size * dpr)
    const ctx = cv.getContext('2d')
    if (!ctx) return
    const c = size / 2
    const k = (size / 2 - (lite ? 2 : 5)) / (WORLD_RADIUS + 1)
    const u = size / 150 // ui scale
    let staticKey = ''
    let layer: HTMLCanvasElement | null = null
    let ink = '#3a2415', glow = '#ffd68a'
    let route: { tx: number; tz: number; fx: number; fz: number; at: number; pts: [number, number][] } | null = null
    const born = performance.now()

    const tick = () => {
      if (document.hidden || !cv.isConnected || cv.offsetParent === null) return
      const r = roomRef.current
      const day = currentDay(r)
      const today = r.status === 'playing' ? day?.zone ?? null : null
      const theme = r.way.theme
      const key = `${r.way.id}|${theme}|${today}|${size}|${dpr}`
      if (key !== staticKey || !layer) {
        staticKey = key
        layer = drawStatic(size, dpr, k, today, new Set(r.way.days.map((d) => d.zone)), lite, big)
        ink = cssVar('--paper-ink', ink)
        glow = cssVar('--glow', glow)
      }
      const t = performance.now() / 1000
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, cv.width, cv.height)
      ctx.drawImage(layer, 0, 0)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.save()
      ctx.beginPath()
      ctx.arc(c, c, c - 0.5, 0, Math.PI * 2)
      ctx.clip()
      const X = (x: number) => c + x * k, Y = (z: number) => c + z * k
      const hots: Hot[] = []

      // ---- stations
      const sts = stationsOf(r).map((s) => ({ s, st: stationStatus(r, s.a.id) as StationStatus }))
      let best: { x: number; z: number } | null = null
      let bd = Infinity
      for (const { s, st } of sts) if (st === 'open' || st === 'failed') {
        const d = Math.hypot(s.pos[0] - me.p[0], s.pos[2] - me.p[2])
        if (d < bd) { bd = d; best = { x: s.pos[0], z: s.pos[2] } }
      }
      // ---- dashed route hint to the nearest open station (route re-planned only when needed)
      if (!lite && best && bd > 3.2 && performance.now() - born > 600) {
        const now = performance.now()
        const stale = !route || route.tx !== best.x || route.tz !== best.z || (Math.hypot(route.fx - me.p[0], route.fz - me.p[2]) > 1.6 && now - route.at > 450)
        if (stale) route = { tx: best.x, tz: best.z, fx: me.p[0], fz: me.p[2], at: now, pts: planRoute(me.p[0], me.p[2], best.x, best.z) }
        const pts = route!.pts
        ctx.beginPath()
        ctx.moveTo(X(me.p[0]), Y(me.p[2]))
        for (const [x, z] of pts) ctx.lineTo(X(x), Y(z))
        ctx.lineJoin = 'round'
        ctx.lineCap = 'round'
        ctx.setLineDash([])
        ctx.strokeStyle = 'rgba(40,20,8,.28)'
        ctx.lineWidth = 3.4 * u + 0.6
        ctx.stroke()
        ctx.setLineDash([4 * u + 1, 3.5 * u + 1])
        ctx.lineDashOffset = -t * 14
        ctx.strokeStyle = glow
        ctx.lineWidth = 1.7 * u + 0.4
        ctx.stroke()
        ctx.setLineDash([])
      } else route = null

      for (const { s, st } of sts) {
        const x = X(s.pos[0]), y = Y(s.pos[2])
        const rr = (lite ? 2.4 : 4.2) * Math.max(1, u * 0.75)
        const col = st === 'open' ? '#ffcf6a' : st === 'done' ? '#5fae6e' : st === 'failed' ? '#ff7a6b' : '#8a8f9e'
        if (st === 'open' || st === 'failed') {
          const ph = (t * 0.9 + s.index * 0.3) % 1
          ctx.beginPath()
          ctx.arc(x, y, rr + ph * rr * 2.2, 0, Math.PI * 2)
          ctx.strokeStyle = st === 'open' ? `rgba(255,190,70,${0.75 * (1 - ph)})` : `rgba(255,110,90,${0.75 * (1 - ph)})`
          ctx.lineWidth = 1.5
          ctx.stroke()
        }
        ctx.beginPath()
        ctx.arc(x, y, rr, 0, Math.PI * 2)
        ctx.fillStyle = col
        ctx.globalAlpha = st === 'locked' ? 0.7 : 1
        ctx.fill()
        ctx.lineWidth = lite ? 1 : 1.4
        ctx.strokeStyle = '#2a1a0c'
        ctx.stroke()
        ctx.globalAlpha = 1
        if (!lite) {
          ctx.strokeStyle = '#fff'
          ctx.lineWidth = 1.3 * Math.max(1, u * 0.7)
          ctx.beginPath()
          if (st === 'done') { ctx.moveTo(x - rr * 0.5, y); ctx.lineTo(x - rr * 0.1, y + rr * 0.45); ctx.lineTo(x + rr * 0.55, y - rr * 0.45); ctx.stroke() }
          else if (st === 'failed') { ctx.arc(x, y, rr * 0.45, 0.4, Math.PI * 1.7); ctx.stroke() }
          else if (st === 'open') { ctx.arc(x, y, rr * 0.28, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill() }
        }
        if (big) {
          ctx.font = `${Math.round(13 * Math.min(1.4, u))}px ui-rounded, system-ui, sans-serif`
          ctx.textAlign = 'center'
          ctx.textBaseline = 'bottom'
          ctx.fillText(stationEmoji(s.a), x, y - rr - 2)
          const here = (useGame.getState().presence[s.a.id] ?? []).length
          if (here) {
            ctx.font = `bold ${Math.round(9 * Math.min(1.4, u))}px ui-rounded, system-ui, sans-serif`
            ctx.textBaseline = 'top'
            ctx.fillStyle = ink
            ctx.fillText(`👥${here}`, x, y + rr + 1)
          }
        }
        // a friend called for help here: gold rings ping outward from the station
        if (helpActive(s.a.id) && st !== 'done') {
          for (let i = 0; i < 2; i++) {
            const ph = (t * 1.2 + i * 0.5) % 1
            ctx.beginPath()
            ctx.arc(x, y, rr + 2 + ph * rr * 3.4, 0, Math.PI * 2)
            ctx.strokeStyle = `rgba(255,214,110,${0.95 * (1 - ph)})`
            ctx.lineWidth = 2.2
            ctx.stroke()
          }
          ctx.font = `${Math.round(11 * Math.max(1, u * 0.8))}px ui-rounded, system-ui, sans-serif`
          ctx.textAlign = 'center'
          ctx.textBaseline = 'bottom'
          ctx.fillText('🔔', x + rr + 3, y - rr + 2)
        }
        hots.push({ x, y, r: Math.max(9, rr + 6), label: `${s.a.title} — ${st === 'done' ? 'solved' : st === 'failed' ? 'try again' : st === 'locked' ? 'not yet' : 'open'}`, wx: s.pos[0], wz: s.pos[2], kind: 'activity', id: s.a.id })
      }

      // ---- NPCs (positions follow their strolls through the shared registry)
      const npcR = lite ? 1.2 : 2 * Math.max(1, u * 0.7)
      for (const it of registry.list) {
        if (it.kind !== 'npc') continue
        const x = X(it.pos[0]), y = Y(it.pos[2])
        ctx.beginPath()
        ctx.arc(x, y, npcR, 0, Math.PI * 2)
        ctx.fillStyle = '#6b3d1f'
        ctx.fill()
        if (!lite) { ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,244,222,.9)'; ctx.stroke() }
        const name = it.label.replace(/^Talk to /, '')
        if (big) {
          ctx.font = `600 ${Math.round(9 * Math.min(1.4, u))}px ui-rounded, system-ui, sans-serif`
          ctx.textAlign = 'center'
          ctx.textBaseline = 'top'
          ctx.fillStyle = ink
          ctx.fillText(name, x, y + npcR + 1)
        }
        if (!lite) hots.push({ x, y, r: 7, label: `Talk to ${name}`, wx: it.pos[0], wz: it.pos[2], kind: 'npc', id: it.id })
      }

      // ---- friends: coloured pins
      const myName = useGame.getState().user?.username
      for (const pl of players.map.values()) {
        if (pl.u === myName) continue
        const x = X(pl.p[0]), y = Y(pl.p[2])
        const h = (lite ? 4 : 7) * Math.max(1, u * 0.7), hr = h * 0.48
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(x - hr * 0.8, y - h + hr * 0.4)
        ctx.arc(x, y - h, hr, Math.PI * 0.8, Math.PI * 2.2)
        ctx.closePath()
        ctx.fillStyle = pl.avatar?.body || '#d23c3c'
        ctx.fill()
        ctx.lineWidth = 1.2
        ctx.strokeStyle = '#fff'
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(x, y - h, hr * 0.38, 0, Math.PI * 2)
        ctx.fillStyle = '#fff'
        ctx.fill()
        if (big) {
          ctx.font = `bold ${Math.round(9 * Math.min(1.4, u))}px ui-rounded, system-ui, sans-serif`
          ctx.textAlign = 'center'
          ctx.textBaseline = 'bottom'
          ctx.fillStyle = ink
          ctx.fillText(pl.u, x, y - h - hr - 1)
        }
      }

      // ---- the spot you clicked
      const pg = ping.current
      if (pg) {
        const a = (performance.now() - pg.at) / 1100
        if (a >= 1) ping.current = null
        else {
          ctx.beginPath()
          ctx.arc(X(pg.x), Y(pg.z), 3 + a * 10 * u, 0, Math.PI * 2)
          ctx.strokeStyle = `rgba(255,214,138,${1 - a})`
          ctx.lineWidth = 2
          ctx.stroke()
        }
      }

      // ---- you: a glowing arrow
      {
        const x = X(me.p[0]), y = Y(me.p[2])
        const s = (lite ? 4 : 6) * Math.max(1, u * 0.75)
        const halo = ctx.createRadialGradient(x, y, 0, x, y, s * 2.6)
        halo.addColorStop(0, 'rgba(255,240,190,.75)')
        halo.addColorStop(1, 'rgba(255,240,190,0)')
        ctx.fillStyle = halo
        ctx.beginPath()
        ctx.arc(x, y, s * (2.3 + Math.sin(t * 4) * 0.3), 0, Math.PI * 2)
        ctx.fill()
        const ang = Math.atan2(Math.cos(me.r), Math.sin(me.r))
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(ang)
        ctx.beginPath()
        ctx.moveTo(s * 1.15, 0)
        ctx.lineTo(-s * 0.75, s * 0.72)
        ctx.lineTo(-s * 0.35, 0)
        ctx.lineTo(-s * 0.75, -s * 0.72)
        ctx.closePath()
        ctx.fillStyle = '#e8402f'
        ctx.fill()
        ctx.lineWidth = 1.4
        ctx.strokeStyle = '#fff'
        ctx.stroke()
        ctx.restore()
      }
      ctx.restore()
      hot.current = hots
    }
    tick()
    const iv = window.setInterval(tick, FPS_MS)
    return () => window.clearInterval(iv)
  }, [size, lite, big])

  const toWorld = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const b = e.currentTarget.getBoundingClientRect()
    const mx = ((e.clientX - b.left) / b.width) * size, my = ((e.clientY - b.top) / b.height) * size
    const k = (size / 2 - (lite ? 2 : 5)) / (WORLD_RADIUS + 1)
    return { mx, my, x: (mx - size / 2) / k, z: (my - size / 2) / k }
  }
  const pick = (mx: number, my: number) => {
    let best: Hot | null = null
    let bd = Infinity
    for (const h of hot.current) {
      const d = Math.hypot(h.x - mx, h.y - my)
      if (d < h.r && d < bd) { bd = d; best = h }
    }
    return best
  }

  if (lite) return <canvas ref={ref} aria-hidden className="pointer-events-none block rounded-full" style={{ width: size, height: size }} />
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={tr('a11y.mapClick')}
      className="block cursor-pointer rounded-full"
      style={{ width: size, height: size, touchAction: 'none' }}
      onPointerMove={(e) => {
        if (e.pointerType !== 'mouse') return
        const { mx, my } = toWorld(e)
        const h = pick(mx, my)
        const title = h ? h.label : 'Walk here'
        if (e.currentTarget.title !== title) e.currentTarget.title = title
      }}
      onPointerUp={(e) => {
        e.stopPropagation()
        const { mx, my, x, z } = toWorld(e)
        if (Math.hypot(mx - size / 2, my - size / 2) > size / 2) return
        const h = pick(mx, my)
        if (h) walkTo(h.wx, h.wz, h.kind && h.id ? { kind: h.kind, id: h.id } : undefined)
        else walkTo(x, z)
        ping.current = { x: h ? h.wx : x, z: h ? h.wz : z, at: performance.now() }
        sfx.play(h ? 'chime' : 'click', { volume: 0.3 })
        onPicked?.()
      }}
    />
  )
}

// =================================================================== static parchment
function drawStatic(size: number, dpr: number, k: number, today: Zone | null, tale: Set<Zone>, lite: boolean, big: boolean): HTMLCanvasElement {
  const cv = document.createElement('canvas')
  cv.width = Math.round(size * dpr)
  cv.height = Math.round(size * dpr)
  const ctx = cv.getContext('2d')!
  ctx.scale(dpr, dpr)
  const c = size / 2
  const X = (x: number) => c + x * k, Y = (z: number) => c + z * k
  const paper = cssVar('--paper', '#f2e3c2'), paper2 = cssVar('--paper-2', '#e6d0a1'), edge = cssVar('--paper-edge', '#b98f55'), ink = cssVar('--paper-ink', '#3a2415')
  const rnd = mulberry32(31337)

  ctx.save()
  ctx.beginPath()
  ctx.arc(c, c, c, 0, Math.PI * 2)
  ctx.clip()
  // parchment
  const bg = ctx.createRadialGradient(c * 0.85, c * 0.8, 0, c, c, c)
  bg.addColorStop(0, paper)
  bg.addColorStop(0.75, paper2)
  bg.addColorStop(1, edge)
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, size, size)
  if (!lite) {
    for (let i = 0; i < size * 1.6; i++) {
      ctx.fillStyle = rnd() < 0.5 ? 'rgba(90,60,20,.07)' : 'rgba(255,255,255,.12)'
      ctx.fillRect(rnd() * size, rnd() * size, 1 + rnd() * 1.5, 1 + rnd())
    }
  }
  // the village disc's edge
  ctx.beginPath()
  ctx.arc(c, c, WORLD_RADIUS * k, 0, Math.PI * 2)
  ctx.setLineDash(lite ? [] : [3, 3])
  ctx.strokeStyle = 'rgba(80,50,20,.35)'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.setLineDash([])

  // district washes (tale districts stronger, today's in gold)
  for (const zn of ZONE_LIST) {
    const zc = ZONE_CENTERS[zn]
    const x = X(zc[0]), y = Y(zc[2]), r = 12.5 * k
    const isToday = zn === today
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    const col = isToday ? '#f2b33d' : ZONE_TINT[zn]
    g.addColorStop(0, hexA(col, isToday ? 0.55 : tale.has(zn) ? 0.34 : 0.18))
    g.addColorStop(1, hexA(col, 0))
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
    if (isToday && !lite) {
      ctx.beginPath()
      ctx.arc(x, y, r * 0.86, 0, Math.PI * 2)
      ctx.setLineDash([2.5, 2.5])
      ctx.strokeStyle = 'rgba(160,90,10,.75)'
      ctx.lineWidth = 1.2
      ctx.stroke()
      ctx.setLineDash([])
    }
  }
  // lake
  {
    const lk = landmarkPosition('lake')
    ctx.beginPath()
    ctx.arc(X(lk[0]), Y(lk[2]), 8.4 * k, 0, Math.PI * 2)
    ctx.fillStyle = '#bfe0ee'
    ctx.fill()
    ctx.strokeStyle = 'rgba(40,80,110,.6)'
    ctx.lineWidth = 1
    ctx.stroke()
    if (!lite) {
      ctx.beginPath()
      ctx.ellipse(X(lk[0]) - 2 * k, Y(lk[2]) - 1.5 * k, 3 * k, 1.4 * k, -0.4, 0, Math.PI * 2)
      ctx.strokeStyle = 'rgba(255,255,255,.7)'
      ctx.stroke()
    }
  }
  // roads
  ctx.lineCap = 'round'
  ctx.strokeStyle = hexA(edge, 0.85)
  ctx.lineWidth = Math.max(1.4, 3.2 * k)
  ctx.beginPath()
  for (const [x1, z1, x2, z2] of PATHS) { ctx.moveTo(X(x1), Y(z1)); ctx.lineTo(X(x2), Y(z2)) }
  ctx.stroke()
  if (!lite) {
    ctx.strokeStyle = hexA(paper, 0.9)
    ctx.lineWidth = Math.max(0.6, 1.8 * k)
    ctx.stroke()
  }
  // plaza
  ctx.beginPath()
  ctx.arc(c, c, PLAZA_RADIUS * k, 0, Math.PI * 2)
  ctx.fillStyle = hexA(edge, 0.45)
  ctx.fill()
  ctx.strokeStyle = hexA(ink, 0.45)
  ctx.lineWidth = 1
  ctx.stroke()
  // trees
  if (!lite) {
    ctx.fillStyle = 'rgba(38,92,62,.55)'
    for (const t of SCATTER.trees) {
      if (Math.hypot(t.x, t.z) > WORLD_RADIUS) continue
      const x = X(t.x), y = Y(t.z), s = Math.max(1.6, 0.9 * k * t.s)
      ctx.beginPath()
      ctx.moveTo(x, y - s * 1.4)
      ctx.lineTo(x + s, y + s * 0.6)
      ctx.lineTo(x - s, y + s * 0.6)
      ctx.closePath()
      ctx.fill()
    }
  }
  // houses
  for (const h of SCATTER.houses) {
    const x = X(h.x), y = Y(h.z), w = Math.max(2, h.w * k * 0.8), d = Math.max(2, h.d * k * 0.7)
    ctx.fillStyle = h.roof
    ctx.globalAlpha = 0.8
    ctx.fillRect(x - w / 2, y - d / 2, w, d)
    ctx.globalAlpha = 1
    if (!lite) { ctx.strokeStyle = hexA(ink, 0.6); ctx.lineWidth = 0.8; ctx.strokeRect(x - w / 2, y - d / 2, w, d) }
  }
  // the big tree + bonfire
  {
    const s = Math.max(2.5, 3.2 * k)
    ctx.beginPath()
    ctx.moveTo(c, c - s * 1.6)
    ctx.lineTo(c + s, c + s * 0.7)
    ctx.lineTo(c - s, c + s * 0.7)
    ctx.closePath()
    ctx.fillStyle = '#2f6e50'
    ctx.fill()
    if (!lite) {
      ctx.fillStyle = '#f2c14e'
      ctx.beginPath()
      ctx.arc(c, c - s * 1.6, 1.6, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#ff8f3a'
      ctx.beginPath()
      ctx.arc(X(PLAZA.voteCircle[0]), Y(PLAZA.voteCircle[2]), 1.8, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  // landmark glyphs
  if (!lite) {
    const fs = Math.round(Math.max(10, 11 * (size / 150)))
    ctx.font = `${fs}px ui-rounded, system-ui, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (const zn of ZONE_LIST) {
      const lm = landmarkPosition(zn)
      ctx.globalAlpha = tale.has(zn) || zn === today ? 1 : 0.7
      ctx.fillText(ZONE_INFO[zn].emoji, X(lm[0]), Y(lm[2]) + (zn === 'lake' ? 0 : 1))
      if (big) {
        const zc = ZONE_CENTERS[zn]
        const [x, y] = [X(zc[0] * 0.62), Y(zc[2] * 0.62)]
        ctx.font = `italic 600 ${Math.round(fs * 0.72)}px Georgia, serif`
        ctx.fillStyle = hexA(ink, 0.85)
        ctx.fillText(ZONE_INFO[zn].label, x, y)
        ctx.font = `${fs}px ui-rounded, system-ui, sans-serif`
      }
    }
    ctx.globalAlpha = 1
  }
  // burnt rim
  const v = ctx.createRadialGradient(c, c, c * 0.72, c, c, c)
  v.addColorStop(0, 'rgba(60,30,8,0)')
  v.addColorStop(1, 'rgba(60,30,8,.45)')
  ctx.fillStyle = v
  ctx.fillRect(0, 0, size, size)
  ctx.restore()
  // inked border
  ctx.beginPath()
  ctx.arc(c, c, c - 0.75, 0, Math.PI * 2)
  ctx.strokeStyle = hexA(ink, 0.7)
  ctx.lineWidth = 1.5
  ctx.stroke()
  return cv
}

/** '#rrggbb' (or any css colour we can't parse → as-is) with alpha. */
function hexA(col: string, a: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(col.trim())
  if (!m) return col
  const n = parseInt(m[1]!, 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}
