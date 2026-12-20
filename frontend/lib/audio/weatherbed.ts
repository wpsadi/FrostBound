// Weather-matched ambience bed (0 bytes downloaded): a looped wind/blizzard layer whose strength follows the
// day's ambience + the shared day/night swell, plus a low spooky drone on dark-theme nights. Everything runs on
// the existing ambience bus (g.ambBus), so the Music&sound "Ambience" slider, the Quiet toggle and the global
// mute already scale it. Reduced motion: no gust wander (a steady bed). Quality >= 2 ("lite"): drone + gusts off.
import { getGraph, installGestureUnlock, isUnlocked, onUnlock, type AudioGraph } from './context'

export type BedAmbience = 'morning' | 'afternoon' | 'dusk' | 'night' | 'blizzard' | 'aurora' | 'fog'
interface Cfg { ambience: BedAmbience; dark: boolean; calm: boolean; lite: boolean; night: () => number }

let cfg: Cfg | null = null
let rt: { g: AudioGraph; src: AudioBufferSourceNode; lp: BiquadFilterNode; hp: BiquadFilterNode; wind: GainNode; o1: OscillatorNode; o2: OscillatorNode; dlp: BiquadFilterNode; drone: GainNode } | null = null
let timer: ReturnType<typeof setInterval> | null = null
let hooked = false

function build(g: AudioGraph) {
  const ctx = g.ctx
  const src = ctx.createBufferSource()
  src.buffer = g.noise
  src.loop = true
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500; lp.Q.value = 0.7
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 90
  const wind = ctx.createGain(); wind.gain.value = 0.0001
  src.connect(lp); lp.connect(hp); hp.connect(wind); wind.connect(g.ambBus)
  const o1 = ctx.createOscillator(); o1.type = 'sine'; o1.frequency.value = 48
  const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = 72.6
  const dlp = ctx.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 220
  const drone = ctx.createGain(); drone.gain.value = 0.0001
  o1.connect(dlp); o2.connect(dlp); dlp.connect(drone); drone.connect(g.ambBus)
  src.start(ctx.currentTime, Math.random() * 3); o1.start(); o2.start()
  rt = { g, src, lp, hp, wind, o1, o2, dlp, drone }
}

function teardown() {
  if (!rt) return
  const r = rt
  rt = null
  const t = r.g.ctx.currentTime
  r.wind.gain.setTargetAtTime(0.0001, t, 0.4)
  r.drone.gain.setTargetAtTime(0.0001, t, 0.4)
  setTimeout(() => {
    for (const n of [r.src, r.o1, r.o2]) { try { n.stop() } catch { /* ignore */ } }
    for (const n of [r.src, r.lp, r.hp, r.wind, r.o1, r.o2, r.dlp, r.drone]) { try { n.disconnect() } catch { /* ignore */ } }
  }, 2500)
}

/** [wind level, lowpass Hz] per ambience — blizzard roars, night hushes. */
const LEVEL: Record<BedAmbience, [number, number]> = {
  morning: [0.018, 420], afternoon: [0.022, 460], dusk: [0.03, 420], night: [0.012, 300],
  blizzard: [0.13, 1100], aurora: [0.01, 280], fog: [0.026, 330],
}

function tick() {
  const c = cfg
  if (!c) return
  const g = getGraph()
  if (!g || g.ctx.state !== 'running' || (typeof document !== 'undefined' && document.hidden)) {
    if (rt) rt.wind.gain.setTargetAtTime(0.0001, rt.g.ctx.currentTime, 0.3)
    return
  }
  if (!rt || rt.g !== g) build(g)
  const r = rt!
  const t = g.ctx.currentTime
  const night = c.night()
  const [base, freq] = LEVEL[c.ambience]
  // gust wander: a slow random swell, 60-100 % of base (blizzard 70-130 %); steady under reduced motion / lite
  const wander = c.calm || c.lite ? 0.85 : c.ambience === 'blizzard' ? 0.7 + Math.random() * 0.6 : 0.6 + Math.random() * 0.4
  // nights go hushed (no crickets, just breath of air) unless it is a blizzard
  const hush = c.ambience === 'blizzard' ? 1 : 1 - 0.35 * night
  const lvl = base * wander * hush * (c.dark ? 1.25 : 1)
  r.wind.gain.setTargetAtTime(Math.max(0.0001, lvl), t, c.calm ? 2.5 : 1.2)
  r.lp.frequency.setTargetAtTime(freq * (0.8 + wander * 0.3), t, 1.2)
  // spooky night drone: two slightly beating low partials, with a faint slow throb
  const spooky = c.dark && !c.lite ? Math.max(night, c.ambience === 'night' || c.ambience === 'fog' ? 0.8 : 0) : 0
  r.drone.gain.setTargetAtTime(Math.max(0.0001, spooky * (c.calm ? 0.05 : 0.06 + Math.random() * 0.03)), t, 2)
  r.o2.frequency.setTargetAtTime(72.6 + (c.calm ? 0 : Math.random() * 1.6), t, 3)
}

function ensureTimer() {
  if (typeof window === 'undefined') return
  if (!hooked) { hooked = true; installGestureUnlock(); onUnlock(() => { if (cfg) ensureTimer() }) }
  if (!cfg) { if (timer) { clearInterval(timer); timer = null } teardown(); return }
  if (!isUnlocked()) return
  if (!timer) timer = setInterval(tick, 2500)
  tick()
}

export const weatherBed = {
  /** Safe to call every time the mood changes; cheap when nothing changed. */
  set(c: Cfg | null) { cfg = c; ensureTimer() },
  stop() { cfg = null; ensureTimer() },
}
