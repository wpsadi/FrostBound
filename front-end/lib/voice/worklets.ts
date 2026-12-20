/**
 * AudioWorklet processors for voice, shipped as source strings → Blob URLs (no public/ file to keep in sync).
 *
 *  fb-voice-capture  mic → (linear resample + anti-alias) → 20 ms frames at `targetRate`, posted with RMS.
 *                    Also posts {onset} when a sound starts after ≥150 ms of quiet (QA latency probe).
 *  fb-voice-player   per-speaker adaptive jitter buffer (40–80 ms target) at the context rate:
 *                    buffering → playing; underrun ⇒ concealment (repeat the last 20 ms, fading) then silence
 *                    and re-buffer; backlog ⇒ resync down to the target. Posts output RMS ~25×/s and {onset}.
 */
const CAPTURE = /* js */ `
class Capture extends AudioWorkletProcessor {
  constructor(o) {
    super()
    this.target = (o.processorOptions && o.processorOptions.targetRate) || 48000
    this.step = sampleRate / this.target
    this.pos = 0
    this.prev = 0
    this.lp1 = 0; this.lp2 = 0
    // one-pole pair as a gentle anti-alias filter when decimating (e.g. 48 k → 16 k)
    const fc = Math.min(0.45 * this.target, 0.45 * sampleRate)
    this.a = this.step > 1.01 ? 1 - Math.exp(-2 * Math.PI * fc / sampleRate) : 1
    this.n = Math.round(this.target * 0.02)
    this.buf = new Float32Array(this.n)
    this.fill = 0
    this.quiet = 0
    this.on = false
    this.port.onmessage = (e) => { if (e.data && e.data.targetRate) { this.target = e.data.targetRate; this.step = sampleRate / this.target; this.n = Math.round(this.target * 0.02); this.buf = new Float32Array(this.n); this.fill = 0 } }
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0]
    if (!ch) return true
    let e = 0
    for (let i = 0; i < ch.length; i++) e += ch[i] * ch[i]
    const blk = Math.sqrt(e / ch.length)
    if (blk < 0.01) { this.quiet += ch.length; this.on = false }
    else if (blk > 0.05) { if (!this.on && this.quiet > sampleRate * 0.15) this.port.postMessage({ onset: currentTime }); this.on = true; this.quiet = 0 }
    for (let i = 0; i < ch.length; i++) {
      this.lp1 += this.a * (ch[i] - this.lp1)
      this.lp2 += this.a * (this.lp1 - this.lp2)
      const x = this.lp2
      // emit every output sample that falls between prev and x
      while (this.pos <= 1) {
        this.buf[this.fill++] = this.prev + (x - this.prev) * this.pos
        this.pos += this.step
        if (this.fill === this.n) {
          let s = 0
          for (let k = 0; k < this.n; k++) s += this.buf[k] * this.buf[k]
          const f = this.buf
          this.port.postMessage({ frame: f, rms: Math.sqrt(s / this.n) }, [f.buffer])
          this.buf = new Float32Array(this.n)
          this.fill = 0
        }
      }
      this.pos -= 1
      this.prev = x
    }
    return true
  }
}
registerProcessor('fb-voice-capture', Capture)
`

const PLAYER = /* js */ `
class Player extends AudioWorkletProcessor {
  constructor() {
    super()
    this.cap = sampleRate * 2 | 0
    this.ring = new Float32Array(this.cap)
    this.r = 0; this.w = 0; this.size = 0
    this.target = Math.round(sampleRate * 0.06)
    this.state = 0 // 0 buffering, 1 playing
    this.frameLen = Math.round(sampleRate * 0.02)
    this.last = new Float32Array(this.frameLen)
    this.lastFill = 0
    this.conceal = 0      // samples of concealment emitted in this underrun
    this.concealPos = 0
    this.fade = 1
    this.rsPos = 0; this.rsPrev = 0; this.rsRate = 0
    this.acc = 0; this.accN = 0; this.blocks = 0
    this.postEvery = Math.max(1, Math.round(sampleRate * 0.04 / 128))
    this.quiet = 0; this.on = false
    this.underruns = 0; this.concealed = 0; this.dropped = 0
    this.port.onmessage = (e) => {
      const d = e.data
      if (d.frame) this.push(d.frame, d.rate)
      else if (d.target) this.target = Math.round(sampleRate * d.target / 1000)
      else if (d.conceal) this.addConceal(d.conceal)
      else if (d.reset) { this.r = this.w = this.size = 0; this.state = 0 }
    }
  }
  write(x) {
    if (this.size >= this.cap) { this.r = (this.r + 1) % this.cap; this.size--; this.dropped++ }
    this.ring[this.w] = x; this.w = (this.w + 1) % this.cap; this.size++
  }
  push(f, rate) {
    if (rate === sampleRate) { for (let i = 0; i < f.length; i++) this.write(f[i]) }
    else {
      if (rate !== this.rsRate) { this.rsRate = rate; this.rsPos = 0; this.rsPrev = 0 }
      const step = rate / sampleRate
      let prev = this.rsPrev
      for (let i = 0; i < f.length; i++) {
        const x = f[i]
        while (this.rsPos <= 1) { this.write(prev + (x - prev) * this.rsPos); this.rsPos += step }
        this.rsPos -= 1
        prev = x
      }
      this.rsPrev = prev
    }
    // a big backlog (bursty network, tab was throttled): resync to the target instead of lagging forever
    const max = this.target + Math.round(sampleRate * 0.12)
    if (this.state === 1 && this.size > max) {
      const drop = this.size - this.target
      this.r = (this.r + drop) % this.cap; this.size -= drop; this.dropped += drop
    }
  }
  addConceal(frames) {
    // known-lost packets in the middle of a talk spurt: patch the hole with faded repeats of the last frame
    if (this.state !== 1 || this.lastFill < this.frameLen) return
    let g = 0.7
    for (let k = 0; k < frames; k++, g *= 0.6) for (let i = 0; i < this.frameLen; i++) this.write(this.last[(this.lastFill + i) % this.frameLen] * g)
    this.concealed += frames
  }
  process(_in, outputs) {
    const out = outputs[0][0]
    const n = out.length
    if (this.state === 0 && this.size >= this.target) { this.state = 1; this.conceal = 0; this.fade = 0 }
    let e = 0
    for (let i = 0; i < n; i++) {
      let x = 0
      if (this.state === 1 && this.size > 0) {
        x = this.ring[this.r]; this.r = (this.r + 1) % this.cap; this.size--
        if (this.conceal > 0) { this.conceal = 0; this.fade = 0 }
        if (this.fade < 1) { this.fade = Math.min(1, this.fade + 1 / 240); x *= this.fade }
        this.last[this.lastFill % this.frameLen] = x; this.lastFill++
      } else if (this.state === 1) {
        // underrun: repeat the last 20 ms with a fade (≈ 80 ms), then fall silent and re-buffer
        if (this.conceal === 0) this.underruns++
        const lim = this.frameLen * 4
        if (this.conceal < lim && this.lastFill >= this.frameLen) {
          const g = Math.pow(0.5, this.conceal / this.frameLen) * (1 - this.conceal / lim)
          x = this.last[(this.lastFill + this.conceal) % this.frameLen] * g
          this.conceal++
        } else { this.state = 0; this.conceal = 0; this.lastFill = 0 }
      }
      out[i] = x
      e += x * x
    }
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(out)
    const blk = Math.sqrt(e / n)
    if (blk < 0.01) { this.quiet += n; this.on = false }
    else if (blk > 0.05) { if (!this.on && this.quiet > sampleRate * 0.15) this.port.postMessage({ onset: currentTime }); this.on = true; this.quiet = 0 }
    this.acc += e; this.accN += n
    if (++this.blocks >= this.postEvery) {
      this.port.postMessage({ rms: Math.sqrt(this.acc / this.accN), buffered: this.size / sampleRate * 1000, underruns: this.underruns, concealed: this.concealed, dropped: this.dropped })
      this.blocks = 0; this.acc = 0; this.accN = 0
    }
    return true
  }
}
registerProcessor('fb-voice-player', Player)
`

const loaded = new WeakMap<BaseAudioContext, Promise<void>>()

export function loadVoiceWorklets(ctx: AudioContext): Promise<void> {
  let p = loaded.get(ctx)
  if (!p) {
    const url = URL.createObjectURL(new Blob([CAPTURE, PLAYER], { type: 'application/javascript' }))
    p = ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url))
    loaded.set(ctx, p)
  }
  return p
}
