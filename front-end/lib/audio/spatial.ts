// Shared plumbing for the new sound life: the listener position (world x/z, top-down), distance → gain/pan,
// a pool of reusable output chains (gain → stereo pan → bus, + reverb send), and a lazy per-context
// cache of pre-rendered AudioBuffer banks. No node or buffer is ever created before the AudioContext exists
// (which only happens on the first user gesture, see context.ts).
import type { AudioGraph } from './context'

// ───────────────────────────── listener ─────────────────────────────

const listener = { x: 0, z: 0, set: false }
let hearing = 28 // world units (≈ metres) at which a positional sound fades to silence

export function setListener(x: number, z: number) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return
  listener.x = x
  listener.z = z
  listener.set = true
}
export function getListener() {
  return listener
}
export function setHearing(radius: number) {
  if (Number.isFinite(radius) && radius > 1) hearing = radius
}
export function getHearing() {
  return hearing
}

/** Distance falloff + stereo pan for a top-down world (screen-x = world-x). Without a listener: centred, full. */
export function spatial(x: number, z: number, radius = hearing): { gain: number; pan: number; dist: number } {
  if (!listener.set || !Number.isFinite(x) || !Number.isFinite(z)) return { gain: 1, pan: 0, dist: 0 }
  const dx = x - listener.x
  const dz = z - listener.z
  const dist = Math.hypot(dx, dz)
  if (dist >= radius) return { gain: 0, pan: 0, dist }
  const n = dist / radius
  const ref = radius * 0.22
  const gain = (1 / (1 + (dist / ref) * (dist / ref))) * (1 - n * n * n * n)
  const pan = Math.max(-1, Math.min(1, dx / (radius * 0.4))) * 0.8 * Math.min(1, dist / 2.5)
  return { gain, pan, dist }
}

// ───────────────────────────── reduced data / environment ─────────────────────────────

type NavConn = Navigator & { connection?: { saveData?: boolean } }
let rdCache: { v: boolean; at: number } | null = null
/** prefers-reduced-data or Save-Data. All new sounds are synthesized (0 bytes), this only thins ambience. */
export function reducedData(): boolean {
  if (typeof window === 'undefined') return false
  const now = Date.now()
  if (rdCache && now - rdCache.at < 10_000) return rdCache.v
  let v = false
  try {
    v = !!(navigator as NavConn).connection?.saveData || !!window.matchMedia?.('(prefers-reduced-data: reduce)').matches
  } catch {
    v = false
  }
  rdCache = { v, at: now }
  return v
}

// ───────────────────────────── chain pool ─────────────────────────────

export interface Chain {
  input: GainNode
  pan: StereoPannerNode | null
  send: GainNode
  free: boolean
  refs: number
}

const pool: Chain[] = []
let poolCtx: BaseAudioContext | null = null
const MAX_CHAINS = 40

function setNow(p: AudioParam, v: number, t: number) {
  p.cancelScheduledValues(t)
  p.setValueAtTime(v, t)
}

/** Grab an idle output chain (or build one, up to MAX_CHAINS). Returns null when saturated → caller drops. */
export function acquire(g: AudioGraph, vol: number, pan = 0, reverb = 0, dest?: AudioNode): Chain | null {
  if (poolCtx !== g.ctx) {
    pool.length = 0
    poolCtx = g.ctx
  }
  // chains with a custom destination are not pooled (ambient owns those)
  let c: Chain | undefined = dest ? undefined : pool.find((x) => x.free)
  if (!c) {
    if (!dest && pool.length >= MAX_CHAINS) return null
    const input = g.ctx.createGain()
    const pn = typeof g.ctx.createStereoPanner === 'function' ? g.ctx.createStereoPanner() : null
    const send = g.ctx.createGain()
    const tail: AudioNode = pn ?? input
    if (pn) input.connect(pn)
    tail.connect(dest ?? g.sfxBus)
    tail.connect(send)
    send.connect(g.reverbSend)
    c = { input, pan: pn, send, free: false, refs: 0 }
    if (!dest) pool.push(c)
  }
  c.free = false
  c.refs = 0
  const t = g.ctx.currentTime
  setNow(c.input.gain, Math.max(0, vol), t)
  if (c.pan) setNow(c.pan.pan, Math.max(-1, Math.min(1, pan)), t)
  setNow(c.send.gain, Math.max(0, reverb), t)
  return c
}

export function release(c: Chain) {
  c.refs = 0
  c.free = true
}

/** Play a buffer through a chain; the chain is released when its last source ends. */
export function playOn(
  g: AudioGraph,
  c: Chain,
  buf: AudioBuffer,
  when: number,
  rate = 1,
  vol = 1,
  offset = 0,
): AudioBufferSourceNode {
  const src = g.ctx.createBufferSource()
  src.buffer = buf
  src.playbackRate.value = rate
  let node: AudioNode = src
  let vg: GainNode | null = null
  if (vol !== 1) {
    vg = g.ctx.createGain()
    vg.gain.value = vol
    src.connect(vg)
    node = vg
  }
  node.connect(c.input)
  c.refs++
  src.onended = () => {
    try {
      src.disconnect()
      vg?.disconnect()
    } catch {
      /* ignore */
    }
    if (--c.refs <= 0 && pool.includes(c)) release(c)
  }
  src.start(when, offset)
  return src
}

export interface ShotOpts {
  volume?: number
  rate?: number
  pan?: number
  reverb?: number
  /** world position → distance attenuation + pan from the listener */
  at?: { x: number; z: number }
  radius?: number
  delay?: number
}

/** Fire-and-forget buffer one-shot. Returns false if inaudible / saturated. */
export function oneShot(g: AudioGraph, buf: AudioBuffer, o: ShotOpts = {}): boolean {
  let vol = o.volume ?? 1
  let pan = o.pan ?? 0
  if (o.at) {
    const s = spatial(o.at.x, o.at.z, o.radius)
    vol *= s.gain
    pan = o.pan ?? s.pan
  }
  if (vol < 0.003) return false
  const c = acquire(g, vol, pan, o.reverb ?? 0)
  if (!c) return false
  playOn(g, c, buf, g.ctx.currentTime + 0.003 + (o.delay ?? 0), o.rate ?? 1)
  return true
}

// ───────────────────────────── buffer banks ─────────────────────────────

const banks = new Map<string, AudioBuffer[]>()
let bankCtx: BaseAudioContext | null = null

/** Lazily render (once per context) a bank of `n` variants. */
export function bank(ctx: BaseAudioContext, key: string, n: number, make: (i: number) => AudioBuffer): AudioBuffer[] {
  if (bankCtx !== ctx) {
    banks.clear()
    bankCtx = ctx
  }
  let b = banks.get(key)
  if (!b) {
    b = []
    for (let i = 0; i < n; i++) b.push(make(i))
    banks.set(key, b)
  }
  return b
}

export function hasBank(key: string) {
  return banks.has(key) || !!variantSets.get(key)?.complete
}

/**
 * A bank whose variants render one at a time, only when first needed (or in idle time via `fill`).
 * The hot path (a click, a page turn) then costs at most ONE small render instead of the whole bank.
 */
export interface Variants {
  readonly length: number
  readonly complete: boolean
  /** variant `i`, rendering it now if it isn't yet */
  at(i: number): AudioBuffer
  /** rendered already? */
  has(i: number): boolean
  /** render the next missing variant; false once every variant exists */
  fill(): boolean
}
const variantSets = new Map<string, Variants>()
let variantCtx: BaseAudioContext | null = null

export function variants(ctx: BaseAudioContext, key: string, n: number, make: (i: number) => AudioBuffer): Variants {
  if (variantCtx !== ctx) {
    variantSets.clear()
    variantCtx = ctx
  }
  let v = variantSets.get(key)
  if (!v) {
    const bufs: (AudioBuffer | undefined)[] = new Array(n)
    let count = 0
    const at = (i: number) => {
      const k = ((i % n) + n) % n
      let b = bufs[k]
      if (!b) {
        b = bufs[k] = make(k)
        count++
      }
      return b
    }
    v = {
      length: n,
      get complete() {
        return count >= n
      },
      at,
      has: (i) => !!bufs[((i % n) + n) % n],
      fill() {
        for (let i = 0; i < n; i++) if (!bufs[i]) return at(i), true
        return false
      },
    }
    variantSets.set(key, v)
  }
  return v
}

/** Run small jobs when the main thread is idle (falls back to setTimeout). */
export function idle(job: (deadline?: IdleDeadline) => void, timeout = 1500) {
  if (typeof window === 'undefined') return
  const w = window as Window & { requestIdleCallback?: (cb: (d: IdleDeadline) => void, o?: { timeout: number }) => number }
  if (w.requestIdleCallback) w.requestIdleCallback(job, { timeout })
  else setTimeout(() => job(), Math.min(timeout, 60))
}

/**
 * Run `step` (one small unit of work; returns false when there is nothing left) in idle slices that
 * have real slack. If the page never offers any (a busy renderer), every 3rd starved slot runs one
 * step anyway, so the work still completes, just never as a burst.
 */
export function trickle(step: () => boolean, startDelayMs = 0) {
  if (typeof window === 'undefined') return
  let starved = 0
  const next = (d?: IdleDeadline) => {
    // no slack, or the story book is unfolding (<html data-cinema="opening">): wait for a better slot
    const opening = document.documentElement.dataset.cinema === 'opening'
    if (((d && (d.didTimeout || d.timeRemaining() < 8)) || opening) && ++starved < 3) return idle(next, 3000)
    starved = 0
    let more = false
    try {
      more = step()
    } catch {
      /* ignore */
    }
    if (more) idle(next, 3000)
  }
  if (startDelayMs > 0) setTimeout(() => idle(next, 3000), startDelayMs)
  else idle(next, 3000)
}
