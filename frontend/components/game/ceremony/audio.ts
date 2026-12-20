/**
 * Ceremony sounds — built from the shared synth primitives (lib/audio/synth.ts), routed through the sfx bus,
 * so they follow the "Jingles" slider and global mute. Every call is a silent no-op until audio is unlocked.
 *
 *   lanternLit(i)     a glass pluck climbing a pentatonic ladder as each friend's lantern catches
 *   emberLand(i)      the tick when a voter's spark lands on a ballot (rises with the running tally)
 *   heartbeat()       two low thumps: the hush before the embers decide
 *   hush()            a soft inward breath of air (fire drawing in)
 *   warmChord(spooky) the flare: low pad + piano arpeggio + a bell crown (cosy: Cmaj9; spooky: Am9 → A major)
 *   dawnTurn()        page-turn into the next day: a rising celesta sparkle
 */
import { getGraph } from '@/lib/audio/context'
import { celesta, fmBell, glassPluck, mtof, noise, piano, sleighShake, softPad, tom, tone, type Out } from '@/lib/audio/synth'

const PENTA = [0, 2, 4, 7, 9]

function voice(tail: number): { o: Out; t: number } | null {
  const g = getGraph()
  if (!g || g.ctx.state !== 'running') return null
  const gain = g.ctx.createGain()
  gain.gain.value = 1
  gain.connect(g.sfxBus)
  setTimeout(() => { try { gain.disconnect() } catch { /* already */ } }, (tail + 1.2) * 1000)
  return { o: { ctx: g.ctx, dest: gain, send: g.reverbSend, noise: g.noise }, t: g.ctx.currentTime + 0.01 }
}

const pent = (base: number, i: number) => base + PENTA[((i % 5) + 5) % 5]! + 12 * Math.floor(i / 5)

export const ceremonySfx = {
  lanternLit(i: number) {
    const v = voice(1.4)
    if (!v) return
    const f = mtof(pent(76, i))
    glassPluck(v.o, v.t, f, 0.9, 0.16)
    celesta(v.o, v.t + 0.06, f * 2, 0.5, 0.05, 0.6)
  },
  emberLand(i: number) {
    const v = voice(1)
    if (!v) return
    const f = mtof(pent(69, i))
    glassPluck(v.o, v.t, f, 0.6, 0.14)
    noise(v.o, v.t, 0.08, 0.05, { type: 'highpass', freq: 5000 })
  },
  heartbeat() {
    const v = voice(1)
    if (!v) return
    tom(v.o, v.t, 46, 0.32, 0.55)
    tom(v.o, v.t + 0.2, 42, 0.4, 0.42)
  },
  hush() {
    const v = voice(1.6)
    if (!v) return
    noise(v.o, v.t, 1.1, 0.08, { type: 'bandpass', freq: 600, freqTo: 2400, q: 0.6, attack: 0.5, reverb: 0.3 })
  },
  warmChord(spooky = false) {
    const v = voice(5)
    if (!v) return
    const { o, t } = v
    // spooky tales get a minor-ninth shiver that resolves warm (a Picardy third) — delicious, never cold
    const pad = spooky ? [45, 52, 57, 60, 71] : [48, 55, 59, 62, 64]
    const arp = spooky ? [57, 60, 64, 67, 71, 73] : [60, 64, 67, 71, 74, 76]
    tone(o, t, mtof(pad[0]! - 12), 2.6, 0.22, { type: 'triangle', attack: 0.04 })
    for (const m of pad) softPad(o, t, mtof(m), 2.2, 0.05, 1500)
    arp.forEach((m, i) => piano(o, t + 0.05 + i * 0.085, mtof(m), 1.8, 0.13))
    if (spooky) softPad(o, t + 1.1, mtof(61), 1.6, 0.05, 1800) // C# — the warm turn
    fmBell(o, t + 0.55, mtof(spooky ? 81 : 84), 2.4, 0.09, { ratio: 3.5, index: 1.4, reverb: 0.6 })
    fmBell(o, t + 0.62, mtof(spooky ? 88 : 91), 2, 0.05, { ratio: 3.5, index: 1.2, reverb: 0.6 })
    sleighShake(o, t + 0.5, 0.12, 6, 0.2)
    // the fire whooshes up
    noise(o, t, 0.9, 0.12, { type: 'lowpass', freq: 400, freqTo: 2600, attack: 0.05, reverb: 0.2 })
  },
  dawnTurn() {
    const v = voice(2.5)
    if (!v) return
    const { o, t } = v
    noise(o, t, 0.35, 0.06, { type: 'bandpass', freq: 2200, freqTo: 900, q: 0.8 })
    ;[72, 76, 79, 84, 88].forEach((m, i) => celesta(o, t + 0.25 + i * 0.07, mtof(m), 1.1, 0.07, 0.6))
    softPad(o, t + 0.2, mtof(60), 1.4, 0.04, 1800)
  },
}
