// Spatial, fully synthesized ambience (0 bytes downloaded). Routed through the sfx ("Jingles") bus, so
// the Jingles slider and the global mute apply. Silent and node-free until the first user gesture.
//
//   cosy   : soft gusting wind, crackling bonfire(s), wind chimes that ring on gusts, distant church bells
//            on the hour (real clock), the odd far-off sleigh jingle and snow sliding off a branch.
//   spooky : colder wind with a howl whistle, owl hoots, creaking timber, chimes in a minor key, one deep
//            toll on the hour. Fire still crackles (warm islands in the dark).
//
// The whole thing is driven by a 4 Hz tick that only runs while there is something to play; loops far from
// the listener (or while muted / Jingles = 0 / tab hidden) are stopped entirely to save CPU.
import { getGraph, installGestureUnlock, isUnlocked, loadPrefs, onUnlock, type AudioGraph } from './context'
import { renderCrackle, renderCreak, renderFireLoop, renderWindNoise } from './dsp'
import { acquire, getHearing, hasBank, playOn, reducedData, setHearing, setListener, spatial, trickle, variants, type Chain } from './spatial'
import { mtof, noise, sleighShake, tone, type Out } from './synth'

export type AmbientTheme = 'cosy' | 'spooky' | 'light' | 'dark'
export type AmbientSourceKind = 'fire' | 'chimes' | 'church' | 'owl' | 'creak'
export interface AmbientSource {
  /** stable id (used to diff successive setSources calls) */
  id: string
  kind: AmbientSourceKind
  x: number
  z: number
  /** audible radius in world units (defaults per kind) */
  radius?: number
  /** 0..2 multiplier (default 1) */
  volume?: number
}
export type AmbientEvent = 'owl' | 'creak' | 'bells' | 'chimes' | 'gust' | 'sleigh' | 'snowslide'

const RADIUS: Record<AmbientSourceKind, number> = { fire: 16, chimes: 18, church: 90, owl: 45, creak: 22 }

type Mode = 'cosy' | 'spooky'
const norm = (t: AmbientTheme | null | undefined): Mode | null => (t === 'light' || t === 'cosy' ? 'cosy' : t === 'dark' || t === 'spooky' ? 'spooky' : null)

interface Live {
  src: AmbientSource
  chain?: Chain
  loop?: AudioBufferSourceNode
  quietSince: number
  gain: number
}

const state = {
  theme: null as Mode | null,
  sources: new Map<string, Live>(),
  level: 1,
  enabled: true,
}

let rt: {
  g: AudioGraph
  bus: GainNode
  far: BiquadFilterNode // distant-sound colouring (lowpass) → bus
  wind?: { src: AudioBufferSourceNode; bp: BiquadFilterNode; gain: GainNode; howl: BiquadFilterNode; howlGain: GainNode; pan: StereoPannerNode | null }
} | null = null
let ticker: ReturnType<typeof setInterval> | null = null
let unlockHooked = false
let gust = 0 // 0..1 current gust strength (drives chimes)
const nextAt: Record<string, number> = {}
let lastHourRung = -1

const rnd = (a: number, b: number) => a + Math.random() * (b - a)

// Big moments (sfx.duck) pull the ambience bed down a little — about half as deep as the music.
// (now done on the graph: ambBus -> ambDuck in context.ts, which also handles the talking duck)
const ambDuck = 1

/** 'cosy' | 'spooky' | null — lets sfx colour its one-shots to match the world's mood. */
export function ambientMode(): Mode | null {
  return state.theme
}

function wanted(): boolean {
  return state.enabled && (state.theme !== null || state.sources.size > 0)
}

function audible(): boolean {
  if (typeof document !== 'undefined' && document.hidden) return false
  const p = loadPrefs()
  return !p.muted && p.amb > 0 && state.level > 0
}

function ensureRuntime(): boolean {
  const g = getGraph()
  if (!g || g.ctx.state !== 'running') return false
  if (rt && rt.g === g) return true
  const bus = g.ctx.createGain()
  bus.gain.value = 0.0001
  bus.connect(g.ambBus)
  bus.gain.setTargetAtTime(Math.max(0.0001, 0.85 * state.level * ambDuck), g.ctx.currentTime, 0.8)
  const far = g.ctx.createBiquadFilter()
  far.type = 'lowpass'
  far.frequency.value = 1500
  far.Q.value = 0.5
  far.connect(bus)
  rt = { g, bus, far }
  // warm the banks in idle time: ONE buffer per idle slice, and only when the frame has real slack
  // (a fire loop is seconds of audio; a whole bank in one task was a long task during page loads)
  const sets = [windNoiseBank, fireLoops, crackles, creaks]
  trickle(() => {
    if (!rt) return false
    while (sets.length && !sets[0](rt.g).fill()) sets.shift()
    return sets.length > 0
  })
  return true
}

const windNoiseBank = (g: AudioGraph) => variants(g.ctx, 'amb.windnoise', 1, () => renderWindNoise(g.ctx))
const windNoise = (g: AudioGraph) => windNoiseBank(g).at(0)
const fireLoops = (g: AudioGraph) => variants(g.ctx, 'amb.fire', 2, (i) => renderFireLoop(g.ctx, i + 1))
const crackles = (g: AudioGraph) => variants(g.ctx, 'amb.crackle', 6, (i) => renderCrackle(g.ctx, i + 1))
const creaks = (g: AudioGraph) => variants(g.ctx, 'amb.creak', 4, (i) => renderCreak(g.ctx, i + 1))

// ───────────────────────────── wind ─────────────────────────────

function startWind() {
  if (!rt || rt.wind || !hasBank('amb.windnoise')) return // noise renders in idle time first
  const { g } = rt
  const ctx = g.ctx
  const src = ctx.createBufferSource()
  src.buffer = windNoise(g)
  src.loop = true
  const bp = ctx.createBiquadFilter()
  bp.type = 'bandpass'
  bp.frequency.value = 500
  bp.Q.value = 0.6
  const gain = ctx.createGain()
  gain.gain.value = 0.0001
  const howl = ctx.createBiquadFilter()
  howl.type = 'bandpass'
  howl.frequency.value = 700
  howl.Q.value = 14
  const howlGain = ctx.createGain()
  howlGain.gain.value = 0
  const pan = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null
  src.connect(bp)
  bp.connect(gain)
  src.connect(howl)
  howl.connect(howlGain)
  const out: AudioNode = pan ?? rt.bus
  gain.connect(out)
  howlGain.connect(out)
  if (pan) pan.connect(rt.bus)
  src.start(ctx.currentTime + 0.01, Math.random() * 5)
  rt.wind = { src, bp, gain, howl, howlGain, pan }
  nextAt.gust = 0
}

function stopWind() {
  const w = rt?.wind
  if (!w || !rt) return
  const t = rt.g.ctx.currentTime
  w.gain.gain.setTargetAtTime(0.0001, t, 0.3)
  w.howlGain.gain.setTargetAtTime(0, t, 0.3)
  try {
    w.src.stop(t + 1.5)
  } catch {
    /* ignore */
  }
  w.src.onended = () => {
    for (const n of [w.src, w.bp, w.gain, w.howl, w.howlGain, w.pan]) {
      try {
        n?.disconnect()
      } catch {
        /* ignore */
      }
    }
  }
  rt.wind = undefined
}

function gustTick(now: number) {
  const w = rt?.wind
  if (!w || !rt) return
  if (now < (nextAt.gust ?? 0)) return
  const spooky = state.theme === 'spooky'
  const t = rt.g.ctx.currentTime
  const strong = Math.random() < 0.25
  gust = strong ? rnd(0.6, 1) : rnd(0.1, 0.5)
  const tc = strong ? rnd(0.5, 0.9) : rnd(1, 2.2)
  const lvl = (spooky ? 0.06 : 0.035) + gust * (spooky ? 0.2 : 0.11)
  w.gain.gain.setTargetAtTime(lvl, t, tc)
  w.bp.frequency.setTargetAtTime((spooky ? 380 : 450) + gust * (spooky ? 700 : 900), t, tc)
  w.bp.Q.value = spooky ? 0.9 : 0.6
  w.howlGain.gain.setTargetAtTime(spooky ? 0.02 + gust * 0.09 : gust > 0.8 ? 0.012 : 0, t, tc)
  w.howl.frequency.setTargetAtTime(rnd(520, 950) * (spooky ? 1 : 1.3), t, tc * 1.5)
  if (w.pan) w.pan.pan.setTargetAtTime(rnd(-0.6, 0.6), t, 2)
  nextAt.gust = now + (strong ? rnd(1500, 3000) : rnd(2500, 6000))
  if (strong) {
    // a strong gust sets the nearest chimes going and might shake snow off a branch
    for (const l of Array.from(state.sources.values())) if (l.src.kind === 'chimes') chimes(l.src, 2 + Math.floor(gust * 4))
    if (Math.random() < 0.25) event('snowslide')
  }
}

// ───────────────────────────── sources ─────────────────────────────

function srcGain(s: AmbientSource): { gain: number; pan: number } {
  const sp = spatial(s.x, s.z, s.radius ?? RADIUS[s.kind])
  return { gain: sp.gain * Math.max(0, Math.min(2, s.volume ?? 1)), pan: sp.pan }
}

function updateFire(l: Live, now: number) {
  if (!rt) return
  const { g } = rt
  const { gain, pan } = srcGain(l.src)
  l.gain = gain
  const t = g.ctx.currentTime
  if (gain > 0.004 && hasBank('amb.fire') && hasBank('amb.crackle')) {
    l.quietSince = 0
    if (!l.chain) l.chain = acquire(g, 0.0001, pan, 0.08, rt.bus) ?? undefined
    const c = l.chain
    if (!c) return
    if (!l.loop) {
      const bufs = fireLoops(g)
      const b = bufs.at(Math.abs(hashId(l.src.id)))
      const src = g.ctx.createBufferSource()
      src.buffer = b
      src.loop = true
      src.playbackRate.value = 0.94 + (Math.abs(hashId(l.src.id)) % 12) / 100
      src.connect(c.input)
      src.start(t + 0.01, Math.random() * b.duration)
      l.loop = src
    }
    c.input.gain.setTargetAtTime(gain * 0.55, t, 0.25)
    if (c.pan) c.pan.pan.setTargetAtTime(pan, t, 0.25)
    // live crackles on top of the loop, denser up close
    if (Math.random() < 0.35 * Math.min(1, gain * 3) * (reducedData() ? 0.5 : 1)) {
      const cb = crackles(g)
      playOn(g, c, cb.at(Math.floor(Math.random() * cb.length)), t + Math.random() * 0.2, rnd(0.8, 1.25), rnd(0.25, 0.7))
    }
    // occasionally a log settles: soft woody thump + ember sizzle
    if (now > (nextAt['log:' + l.src.id] ?? 0)) {
      nextAt['log:' + l.src.id] = now + rnd(9000, 22000)
      if (gain > 0.05) {
        const o: Out = { ctx: g.ctx, dest: c.input, send: g.reverbSend, noise: g.noise }
        tone(o, t + 0.05, rnd(70, 95), 0.25, 0.5, { glideTo: 50, attack: 0.004 })
        noise(o, t + 0.05, 0.08, 0.35, { type: 'lowpass', freq: 900 })
        noise(o, t + 0.12, 0.9, 0.12, { type: 'highpass', freq: 5000, attack: 0.2 })
      }
    }
  } else if (l.loop) {
    if (!l.quietSince) l.quietSince = now
    if (l.chain) l.chain.input.gain.setTargetAtTime(0.0001, t, 0.2)
    if (now - l.quietSince > 2500) stopLive(l) // far away for a while → free the loop
  }
}

function stopLive(l: Live) {
  if (!rt) return
  const t = rt.g.ctx.currentTime
  if (l.chain) l.chain.input.gain.setTargetAtTime(0.0001, t, 0.15)
  const loop = l.loop
  const chain = l.chain
  l.loop = undefined
  l.chain = undefined
  if (loop) {
    try {
      loop.stop(t + 0.8)
    } catch {
      /* ignore */
    }
  }
  setTimeout(() => {
    try {
      loop?.disconnect()
      chain?.input.disconnect()
      chain?.pan?.disconnect()
      chain?.send.disconnect()
    } catch {
      /* ignore */
    }
  }, 1200)
}

function hashId(s: string) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return h
}

// ───────────────────────────── one-shot events ─────────────────────────────

/** Out routed at a position (pan + distance) or, without one, through the "far" lowpass. */
function outAt(g: AudioGraph, at: AmbientSource | null, vol: number, minGain = 0, lifeSec = 9): { o: Out; ok: boolean } {
  if (!rt) return { o: null as unknown as Out, ok: false }
  let gain = vol
  let pan = rnd(-0.7, 0.7)
  let dest: AudioNode = rt.far
  if (at) {
    const s = srcGain(at)
    gain = vol * Math.max(minGain, s.gain)
    pan = s.pan
    dest = s.gain < 0.15 ? rt.far : rt.bus
  }
  if (gain < 0.004) return { o: null as unknown as Out, ok: false }
  const c = acquire(g, gain, pan, 0, dest)
  if (!c) return { o: null as unknown as Out, ok: false }
  setTimeout(() => {
    try {
      c.input.disconnect()
      c.pan?.disconnect()
      c.send.disconnect()
    } catch {
      /* ignore */
    }
  }, lifeSec * 1000)
  return { o: { ctx: g.ctx, dest: c.input, send: g.reverbSend, noise: g.noise }, ok: true }
}

const nearest = (kind: AmbientSourceKind): AmbientSource | null => {
  let best: AmbientSource | null = null
  let bd = Infinity
  for (const l of Array.from(state.sources.values())) {
    if (l.src.kind !== kind) continue
    const d = spatial(l.src.x, l.src.z, 1e9).dist
    if (d < bd) {
      bd = d
      best = l.src
    }
  }
  return best
}

/** Church bell: hum / prime / tierce / quint / nominal partials with long, staggered decays. */
function bellStrike(o: Out, t: number, f: number, vol: number) {
  const partials: Array<[number, number, number]> = [
    [0.5, 0.45, 6],
    [1, 0.8, 4],
    [1.19, 0.55, 3.5],
    [1.5, 0.28, 2.5],
    [2, 0.6, 3],
    [2.52, 0.2, 1.4],
    [3.01, 0.14, 0.9],
  ]
  for (const [r, a, d] of partials) tone(o, t, f * r, d, vol * a, { attack: 0.003, reverb: 0.45 })
  noise(o, t, 0.03, vol * 0.5, { type: 'bandpass', freq: f * 4, q: 2 })
}

function ringBells(count?: number) {
  const g = getGraph()
  if (!g || !rt) return
  const spooky = state.theme === 'spooky'
  const church = nearest('church')
  const n = spooky ? Math.max(1, Math.min(3, count ?? 1)) : Math.max(1, Math.min(12, count ?? 1))
  const life = spooky ? n * 3.2 + 8 : 3.4 + n * 2.1 + 8
  const { o, ok } = outAt(g, church, spooky ? 0.32 : 0.26, 0.35, life)
  if (!ok) return
  const t = g.ctx.currentTime + 0.05
  if (spooky) {
    // one deep, slow toll (or `count` of them), minor-tinged
    for (let i = 0; i < n; i++) bellStrike(o, t + i * 3.2, mtof(43), 0.5)
    return
  }
  // a little descending peal, then the hour
  const peal = [67, 64, 65, 60]
  peal.forEach((m, i) => bellStrike(o, t + i * 0.7, mtof(m), 0.28))
  for (let i = 0; i < n; i++) bellStrike(o, t + 3.4 + i * 2.1, mtof(55), 0.42)
}

function chimes(at: AmbientSource | null, n: number) {
  const g = getGraph()
  if (!g || !rt) return
  const key = 'chimes:' + (at?.id ?? '*')
  const now = performance.now()
  if (now < (nextAt[key] ?? 0)) return
  nextAt[key] = now + 1500
  const { o, ok } = outAt(g, at, 0.22)
  if (!ok) return
  const scale = state.theme === 'spooky' ? [0, 1, 6, 7, 10] : [0, 2, 4, 7, 9]
  const t = g.ctx.currentTime + 0.02
  for (let i = 0; i < n; i++) {
    const m = 84 + scale[Math.floor(Math.random() * scale.length)] + (Math.random() < 0.3 ? 12 : 0)
    const f = mtof(m)
    const tt = t + i * rnd(0.08, 0.28)
    tone(o, tt, f, 2.2, 0.16, { attack: 0.002, reverb: 0.5 })
    tone(o, tt, f * 2.76, 0.9, 0.05, { attack: 0.001, reverb: 0.5 })
  }
}

function owl(at: AmbientSource | null) {
  const g = getGraph()
  if (!g || !rt) return
  const { o, ok } = outAt(g, at, 0.34)
  if (!ok) return
  const t = g.ctx.currentTime + 0.05
  const f = rnd(330, 410)
  // "hoo ... hoo-hoo hoooo"
  const pattern: Array<[number, number, number]> = Math.random() < 0.5
    ? [[0, 0.32, 1], [0.75, 0.16, 0.8], [0.98, 0.16, 0.85], [1.25, 0.6, 1]]
    : [[0, 0.45, 1], [0.6, 0.9, 0.9]]
  for (const [dt, d, a] of pattern) {
    tone(o, t + dt, f, d, 0.4 * a, { glideTo: f * 0.93, attack: 0.05, reverb: 0.55 })
    tone(o, t + dt, f * 2, d * 0.6, 0.05 * a, { glideTo: f * 1.85, attack: 0.05 })
    noise(o, t + dt, d, 0.04 * a, { type: 'bandpass', freq: f * 2.5, q: 3, attack: 0.05 })
  }
}

function creak(at: AmbientSource | null) {
  const g = getGraph()
  if (!g || !rt || !hasBank('amb.creak')) return
  const b = creaks(g)
  const buf = b.at(Math.floor(Math.random() * b.length))
  if (at) {
    const s = srcGain(at)
    if (s.gain < 0.004) return
    const c = acquire(g, 0.4 * s.gain, s.pan, 0.25, rt.bus)
    if (!c) return
    playOn(g, c, buf, g.ctx.currentTime + 0.02, rnd(0.8, 1.15))
    setTimeout(() => {
      try {
        c.input.disconnect()
        c.pan?.disconnect()
        c.send.disconnect()
      } catch {
        /* ignore */
      }
    }, 4000)
  } else {
    const c = acquire(g, 0.3, rnd(-0.8, 0.8), 0.35, rt.far)
    if (!c) return
    playOn(g, c, buf, g.ctx.currentTime + 0.02, rnd(0.7, 1))
    setTimeout(() => {
      try {
        c.input.disconnect()
        c.pan?.disconnect()
        c.send.disconnect()
      } catch {
        /* ignore */
      }
    }, 4000)
  }
}

function event(kind: AmbientEvent, at?: { x: number; z: number }) {
  const g = getGraph()
  if (!g || !ensureRuntime() || !rt) return
  const pseudo: AmbientSource | null = at ? { id: '_ev', kind: 'creak', x: at.x, z: at.z, radius: getHearing() } : null
  switch (kind) {
    case 'owl':
      return owl(pseudo ?? nearest('owl'))
    case 'creak':
      return creak(pseudo ?? nearest('creak'))
    case 'bells':
      return ringBells(3)
    case 'chimes':
      return chimes(pseudo ?? nearest('chimes'), 4)
    case 'gust':
      nextAt.gust = 0
      return gustTick(performance.now())
    case 'sleigh': {
      const { o, ok } = outAt(g, pseudo, 0.25)
      if (!ok) return
      const t = g.ctx.currentTime
      for (let i = 0; i < 6; i++) sleighShake(o, t + i * 0.32 + rnd(0, 0.04), 0.3, 5, 0.08)
      return
    }
    case 'snowslide': {
      const { o, ok } = outAt(g, pseudo, 0.3)
      if (!ok) return
      const t = g.ctx.currentTime
      noise(o, t, 0.5, 0.4, { type: 'lowpass', freq: 1400, freqTo: 300, attack: 0.08 })
      noise(o, t + 0.35, 0.18, 0.5, { type: 'lowpass', freq: 500, q: 1 })
      return
    }
  }
}

// ───────────────────────────── tick ─────────────────────────────

function tick() {
  if (!wanted()) return stopAll()
  if (!isUnlocked() || !ensureRuntime() || !rt) return
  const now = performance.now()
  if (!audible()) {
    // nothing to hear: release every loop (CPU) but keep the wish list
    stopWind()
    for (const l of Array.from(state.sources.values())) if (l.loop) stopLive(l)
    return
  }
  rt.bus.gain.setTargetAtTime(0.85 * state.level, rt.g.ctx.currentTime, 0.3)
  // wind bed follows the theme
  if (state.theme) {
    startWind()
    gustTick(now)
  } else stopWind()
  for (const l of Array.from(state.sources.values())) if (l.src.kind === 'fire') updateFire(l, now)

  const thin = reducedData() ? 2 : 1
  const due = (k: string, lo: number, hi: number) => {
    if (nextAt[k] === undefined) nextAt[k] = now + rnd(lo, hi) * 0.5
    if (now < nextAt[k]) return false
    nextAt[k] = now + rnd(lo, hi) * thin
    return true
  }
  if (state.theme === 'spooky') {
    if (due('owl', 14000, 32000)) owl(Math.random() < 0.7 ? nearest('owl') : null)
    if (due('creak', 9000, 22000)) creak(Math.random() < 0.6 ? nearest('creak') : null)
  } else if (state.theme === 'cosy') {
    if (due('sleigh', 70000, 160000)) event('sleigh')
    if (due('creak', 25000, 60000) && nearest('creak')) creak(nearest('creak'))
  }
  if (state.theme && due('snow', 30000, 75000)) event('snowslide')
  // chimes also tinkle lightly on their own now and then
  if (due('chimes', 8000, 20000)) {
    const c = nearest('chimes')
    if (c) chimes(c, 1 + Math.floor(gust * 3))
  }
  // church bells on the real hour
  if (state.theme) {
    const d = new Date()
    if (d.getMinutes() === 0 && d.getHours() !== lastHourRung) {
      lastHourRung = d.getHours()
      ringBells(d.getHours() % 12 || 12)
    } else if (d.getMinutes() !== 0) lastHourRung = -1
  }
}

function stopAll() {
  if (ticker) {
    clearInterval(ticker)
    ticker = null
  }
  if (!rt) return
  stopWind()
  for (const l of Array.from(state.sources.values())) stopLive(l)
}

function kick() {
  if (typeof window === 'undefined') return
  if (!unlockHooked) {
    unlockHooked = true
    installGestureUnlock()
    onUnlock(() => kick())
  }
  if (!wanted()) return stopAll()
  if (!isUnlocked()) return // onUnlock() kicks us again; nothing runs before the first gesture
  if (!ticker) ticker = setInterval(tick, 250)
  tick()
}

// ───────────────────────────── public API ─────────────────────────────

export const ambient = {
  /** 'cosy' | 'spooky' (also accepts 'light' | 'dark'); null = no theme bed (positional sources still play). */
  setTheme(theme: AmbientTheme | null) {
    const m = norm(theme)
    if (m === state.theme) return
    state.theme = m
    nextAt.gust = 0
    kick()
  },

  /** Listener position in world units (the local player). Cheap; call every frame if you like. */
  setListener(x: number, z: number) {
    setListener(x, z)
  },

  /** Distance (world units) at which positional one-shots fade out (default 28). */
  setHearing(radius: number) {
    setHearing(radius)
  },

  /** Replace the positional source list (diffed by id; unchanged sources keep playing seamlessly). */
  setSources(list: AmbientSource[]) {
    const seen = new Set<string>()
    for (const s of list ?? []) {
      if (!s || !s.id || !(s.kind in RADIUS)) continue
      seen.add(s.id)
      const l = state.sources.get(s.id)
      if (l) l.src = { ...s }
      else state.sources.set(s.id, { src: { ...s }, quietSince: 0, gain: 0 })
    }
    for (const [id, l] of Array.from(state.sources.entries())) {
      if (!seen.has(id)) {
        stopLive(l)
        state.sources.delete(id)
      }
    }
    kick()
  },

  /** Ambient level 0..1 on top of the Jingles slider (e.g. duck during a cut-scene). */
  setLevel(v: number) {
    state.level = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 1))
    if (rt) rt.bus.gain.setTargetAtTime(Math.max(0.0001, 0.85 * state.level * ambDuck), rt.g.ctx.currentTime, 0.4)
  },

  setEnabled(on: boolean) {
    state.enabled = !!on
    kick()
  },

  /** Trigger a one-off ambience moment (optionally at a world position). Throttled internally. */
  event(kind: AmbientEvent, at?: { x: number; z: number }) {
    const k = 'ev:' + kind
    const now = performance.now()
    if (now < (nextAt[k] ?? 0)) return
    nextAt[k] = now + (kind === 'bells' ? 8000 : 600)
    event(kind, at)
  },

  /** Ring the church bells now (peal + `count` hour strikes in cosy, a deep toll in spooky). */
  ringBells(count = 3) {
    const now = performance.now()
    if (now < (nextAt['ev:bells'] ?? 0)) return
    nextAt['ev:bells'] = now + 8000
    if (ensureRuntime()) ringBells(count)
  },

  /** Stop everything (theme + sources). */
  stop() {
    state.theme = null
    for (const l of Array.from(state.sources.values())) stopLive(l)
    state.sources.clear()
    stopAll()
  },
}
