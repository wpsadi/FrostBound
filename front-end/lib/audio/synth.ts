// Procedural instrument primitives shared by sfx.ts and the music fallback.
// Every function schedules a short-lived node chain that disconnects itself when done.

export const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12)

export interface Out {
  ctx: AudioContext
  dest: AudioNode
  /** optional reverb send */
  send?: AudioNode
  noise: AudioBuffer
}

function env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
  const p = g.gain
  p.setValueAtTime(0.0001, t)
  p.linearRampToValueAtTime(Math.max(0.0002, peak), t + attack)
  p.exponentialRampToValueAtTime(0.0001, t + attack + decay)
}

function outGain(o: Out, vol: number, reverb = 0): GainNode {
  const g = o.ctx.createGain()
  g.gain.value = vol
  g.connect(o.dest)
  if (reverb > 0 && o.send) {
    const s = o.ctx.createGain()
    s.gain.value = reverb
    g.connect(s)
    s.connect(o.send)
  }
  return g
}

function cleanup(src: AudioScheduledSourceNode, nodes: AudioNode[]) {
  src.onended = () => {
    for (const n of nodes) {
      try {
        n.disconnect()
      } catch {
        /* already */
      }
    }
  }
}

/** Plain enveloped oscillator. */
export function tone(
  o: Out,
  t: number,
  freq: number,
  dur: number,
  vol: number,
  opts: { type?: OscillatorType; attack?: number; glideTo?: number; reverb?: number; detune?: number } = {},
) {
  const { ctx } = o
  const osc = ctx.createOscillator()
  osc.type = opts.type ?? 'sine'
  osc.frequency.setValueAtTime(freq, t)
  if (opts.glideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.glideTo), t + dur)
  if (opts.detune) osc.detune.value = opts.detune
  const g = ctx.createGain()
  env(g, t, 1, opts.attack ?? 0.005, dur)
  const out = outGain(o, vol, opts.reverb ?? 0)
  osc.connect(g)
  g.connect(out)
  osc.start(t)
  osc.stop(t + (opts.attack ?? 0.005) + dur + 0.05)
  cleanup(osc, [osc, g, out])
}

/** Filtered noise burst. */
export function noise(
  o: Out,
  t: number,
  dur: number,
  vol: number,
  opts: {
    type?: BiquadFilterType
    freq?: number
    freqTo?: number
    q?: number
    attack?: number
    reverb?: number
    rate?: number
  } = {},
) {
  const { ctx } = o
  const src = ctx.createBufferSource()
  src.buffer = o.noise
  src.playbackRate.value = opts.rate ?? 1
  const f = ctx.createBiquadFilter()
  f.type = opts.type ?? 'bandpass'
  f.frequency.setValueAtTime(opts.freq ?? 1000, t)
  if (opts.freqTo) f.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqTo), t + dur)
  f.Q.value = opts.q ?? 1
  const g = ctx.createGain()
  env(g, t, 1, opts.attack ?? 0.003, dur)
  const out = outGain(o, vol, opts.reverb ?? 0)
  src.connect(f)
  f.connect(g)
  g.connect(out)
  const offset = Math.random() * 1.5
  src.start(t, offset)
  src.stop(t + (opts.attack ?? 0.003) + dur + 0.05)
  cleanup(src, [src, f, g, out])
}

/** FM bell (DX-style inharmonic ratio, decaying modulation index). */
export function fmBell(o: Out, t: number, freq: number, dur: number, vol: number, opts: { ratio?: number; index?: number; reverb?: number } = {}) {
  const { ctx } = o
  const ratio = opts.ratio ?? 3.5
  const index = opts.index ?? 2.2
  const car = ctx.createOscillator()
  car.frequency.value = freq
  const mod = ctx.createOscillator()
  mod.frequency.value = freq * ratio
  const mg = ctx.createGain()
  mg.gain.setValueAtTime(freq * index, t)
  mg.gain.exponentialRampToValueAtTime(Math.max(1, freq * 0.05), t + dur * 0.8)
  mod.connect(mg)
  mg.connect(car.frequency)
  const g = ctx.createGain()
  env(g, t, 1, 0.002, dur)
  const out = outGain(o, vol, opts.reverb ?? 0.35)
  car.connect(g)
  g.connect(out)
  car.start(t)
  mod.start(t)
  car.stop(t + dur + 0.05)
  mod.stop(t + dur + 0.05)
  cleanup(car, [car, mod, mg, g, out])
}

/** Sine partial stack with long decay (crystal chime / tubular). */
export function chimePartials(o: Out, t: number, freq: number, dur: number, vol: number, reverb = 0.5) {
  const partials: Array<[number, number, number]> = [
    [1, 1, 1],
    [2.76, 0.45, 0.6],
    [5.4, 0.22, 0.35],
    [8.93, 0.1, 0.2],
  ]
  for (const [r, a, d] of partials) {
    const f = freq * r
    if (f > 16000) continue
    tone(o, t, f, dur * d, vol * a, { attack: 0.002, reverb })
  }
}

/** Music-box / celesta voice: fundamental + bright quickly-decaying overtone. */
export function celesta(o: Out, t: number, freq: number, dur: number, vol: number, reverb = 0.4) {
  tone(o, t, freq, dur, vol, { attack: 0.003, reverb })
  tone(o, t, freq * 4, dur * 0.25, vol * 0.18, { attack: 0.001, reverb })
  tone(o, t, freq * 2, dur * 0.5, vol * 0.12, { attack: 0.002, type: 'triangle' })
}

/** Glassy pluck (ornament). */
export function glassPluck(o: Out, t: number, freq: number, dur: number, vol: number) {
  tone(o, t, freq, dur, vol, { attack: 0.001, reverb: 0.45 })
  tone(o, t, freq * 2.01, dur * 0.6, vol * 0.35, { attack: 0.001, type: 'triangle', reverb: 0.3 })
  tone(o, t, freq * 4.2, dur * 0.18, vol * 0.2, { attack: 0.001, reverb: 0.3 })
}

/** Soft pad (candles): detuned saws through a lowpass, slow attack. */
export function softPad(o: Out, t: number, freq: number, dur: number, vol: number, cutoff = 1400) {
  const { ctx } = o
  const f = ctx.createBiquadFilter()
  f.type = 'lowpass'
  f.frequency.value = cutoff
  f.Q.value = 0.4
  const g = ctx.createGain()
  const att = Math.min(0.25, dur * 0.4)
  g.gain.setValueAtTime(0.0001, t)
  g.gain.linearRampToValueAtTime(1, t + att)
  g.gain.setTargetAtTime(0.0001, t + Math.max(att, dur * 0.7), dur * 0.25 + 0.05)
  const out = outGain(o, vol, 0.4)
  f.connect(g)
  g.connect(out)
  const end = t + dur * 1.6 + 0.3
  const oscs: OscillatorNode[] = []
  for (const det of [-7, 7]) {
    const osc = ctx.createOscillator()
    osc.type = 'sawtooth'
    osc.frequency.value = freq
    osc.detune.value = det
    osc.connect(f)
    osc.start(t)
    osc.stop(end)
    oscs.push(osc)
  }
  cleanup(oscs[0], [...oscs, f, g, out])
}

/** Membrane / tom. */
export function tom(o: Out, t: number, freq: number, dur: number, vol: number) {
  tone(o, t, freq * 1.7, dur, vol, { glideTo: freq, attack: 0.002 })
  tone(o, t, freq * 2.6, dur * 0.4, vol * 0.25, { glideTo: freq * 1.6, attack: 0.001 })
  noise(o, t, 0.05, vol * 0.35, { type: 'lowpass', freq: 2500 })
}

/** Simple additive piano-ish tone. */
export function piano(o: Out, t: number, freq: number, dur: number, vol: number) {
  for (let n = 1; n <= 5; n++) {
    const f = freq * n * (1 + 0.0008 * n * n)
    tone(o, t, f, dur / Math.sqrt(n), vol / Math.pow(n, 1.5), { attack: 0.003, reverb: 0.25, type: n === 1 ? 'triangle' : 'sine' })
  }
}

/** One sleigh-bell shake: cluster of tiny metallic noise ticks + high partials. */
export function sleighShake(o: Out, t: number, vol: number, count = 5, spread = 0.07) {
  for (let i = 0; i < count; i++) {
    const tt = t + Math.random() * spread
    const v = vol * (0.5 + Math.random() * 0.5)
    noise(o, tt, 0.05 + Math.random() * 0.05, v * 0.7, { type: 'highpass', freq: 6500 + Math.random() * 2500, q: 0.7 })
    if (i % 2 === 0) tone(o, tt, 4200 + Math.random() * 1800, 0.08, v * 0.18, { attack: 0.001 })
  }
}

/** Bass voice: lowpassed triangle. */
export function bass(o: Out, t: number, freq: number, dur: number, vol: number) {
  tone(o, t, freq, dur, vol, { type: 'triangle', attack: 0.01 })
  tone(o, t, freq * 2, dur * 0.5, vol * 0.15, { attack: 0.01 })
}
