'use client'
/**
 * Cosy little life actions that need no engine hooks: near a plaza bench press B to sit; near the bonfire press H to
 * warm your hands. We only read the shared `me` position, show a prompt chip, broadcast a fitting emote (so friends
 * see it over your head), and fade in a warm glow while you linger by the fire. Walking away ends it.
 */
import { useEffect, useRef, useState } from 'react'
import { me, useGame } from '@/lib/store'
import { PLAZA, COLLIDERS } from '@/components/three/world/layout'
import { send } from '@/lib/net'
import { sfx } from '@/lib/audio/sfx'
import { useT } from '@/lib/i18n/client'

type Spot = { kind: 'sit' | 'warm'; x: number; z: number; r: number }
// same ring the map draws (world2d/map.ts): 12 benches around the plaza edge
const SPOTS: Spot[] = (() => {
  const out: Spot[] = [{ kind: 'warm', x: PLAZA.voteCircle[0], z: PLAZA.voteCircle[2], r: 4.2 }]
  for (let k = 0; k < 6; k++) for (const da of [-9, 9]) {
    const a = ((30 + k * 60 + da) * Math.PI) / 180
    const x = Math.sin(a) * 16.8, z = Math.cos(a) * 16.8
    if (COLLIDERS.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 1.6)) continue
    out.push({ kind: 'sit', x, z, r: 2.2 })
  }
  return out
})()

function nearSpot(): Spot | null {
  let best: Spot | null = null, bd = Infinity
  for (const s of SPOTS) { const d = Math.hypot(s.x - me.p[0], s.z - me.p[2]); if (d < s.r && d < bd) { best = s; bd = d } }
  return best
}

export function SitWarm() {
  const t = useT()
  const playing = useGame((s) => s.room?.status === 'playing')
  const busy = useGame((s) => !!s.panel || s.cutscenes.length > 0)
  const [spot, setSpot] = useState<Spot['kind'] | null>(null)
  const [warm, setWarm] = useState(false)
  const at = useRef<Spot | null>(null)

  useEffect(() => {
    if (!playing) return
    const id = window.setInterval(() => {
      const s = nearSpot()
      at.current = s
      setSpot((p) => (p === (s?.kind ?? null) ? p : s?.kind ?? null))
      if (!s || s.kind !== 'warm') setWarm(false)
    }, 250)
    return () => clearInterval(id)
  }, [playing])

  useEffect(() => {
    if (!playing || busy) return
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable))) return
      const k = e.key.toLowerCase()
      const s = at.current
      if (!s) return
      if (k === 'b' && s.kind === 'sit') act(s)
      if (k === 'h' && s.kind === 'warm') act(s)
    }
    const act = (s: Spot) => {
      const g = useGame.getState()
      const emoji = s.kind === 'sit' ? '😌' : '🔥'
      send({ t: 'emote', emoji })
      useGame.setState({ emotes: { ...g.emotes, [g.user?.username ?? 'me']: { emoji, at: Date.now() } } })
      g.toast(t(s.kind === 'sit' ? 'life.sit.toast' : 'life.warm.toast'), 'info')
      sfx.play('pop', { volume: 0.4 })
      if (s.kind === 'warm') setWarm(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [playing, busy, t])

  if (!playing || busy) return null
  return (
    <>
      {warm && <div aria-hidden className="fb-warm-glow pointer-events-none fixed inset-0 z-[15] bg-[radial-gradient(ellipse_at_50%_100%,rgba(255,150,60,0.38),transparent_60%)]" />}
      {spot && (
        <button
          type="button"
          onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { key: spot === 'sit' ? 'b' : 'h' }))}
          aria-label={t(spot === 'sit' ? 'life.sit.sr' : 'life.warm.sr')}
          style={{ bottom: 'calc(var(--hud-b, 0.75rem) + var(--hud-act-h, 3.75rem) + 6.5rem)' }}
          className="pointer-events-auto fixed left-1/2 z-[18] flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/55 px-3 py-1.5 text-xs whitespace-nowrap text-white backdrop-blur-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <kbd className="rounded bg-white/90 px-1.5 font-bold text-black">{spot === 'sit' ? 'B' : 'H'}</kbd>
          {t(spot === 'sit' ? 'life.sit.prompt' : 'life.warm.prompt')}
        </button>
      )}
    </>
  )
}
