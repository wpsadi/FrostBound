/** Produces the client-visible Way (answers removed) — shapes must match front-end/lib/game/public.ts */
import type { Way, Activity } from './schema'
import { hashStr, mulberry32, shuffled } from './rng'

const SYMBOLS = ['❄', '★', '☃', '♪', '✦', '❅', '♥', '☾', '✧', '⚘', '♣', '♦', '☀', '✿', '⌘', '☂', '✪', '❖', '♠', '✺', '☘', '⚑', '✵', '♫', '❆', '✶']

export function encipher(a: Extract<Activity, { kind: 'cipher' }>) {
  const plain = a.data.plaintext.toUpperCase().replace(/[^A-Z ]/g, '').replace(/\s+/g, ' ').trim()
  const rnd = mulberry32(hashStr(a.id + plain))
  const words = plain.split(' ')
  const wordLengths = words.map((w) => w.length)
  let ciphertext = ''
  let legend: Record<string, string> | undefined
  const letters = [...new Set(plain.replace(/ /g, '').split(''))]
  switch (a.data.cipherType) {
    case 'caesar': {
      const shift = 3 // generated hints consistently describe a shift of 3
      const enc = (ch: string) => String.fromCharCode(((ch.charCodeAt(0) - 65 + shift) % 26) + 65)
      ciphertext = words.map((w) => w.split('').map(enc).join('')).join(' ')
      const sample = letters[0]!
      legend = { [enc(sample)]: sample }
      break
    }
    case 'atbash': {
      const enc = (ch: string) => String.fromCharCode(90 - (ch.charCodeAt(0) - 65))
      ciphertext = words.map((w) => w.split('').map(enc).join('')).join(' ')
      legend = { [enc('A')]: 'A', [enc('M')]: 'M' }
      break
    }
    case 'reverse':
      ciphertext = words.map((w) => w.split('').reverse().join('')).join(' ')
      break
    case 'anagram':
      ciphertext = words.map((w) => {
        if (w.length < 2) return w
        for (let i = 0; i < 6; i++) { const s = shuffled(w.split(''), rnd).join(''); if (s !== w) return s }
        return w.split('').reverse().join('')
      }).join(' ')
      break
    case 'symbols': {
      const syms = shuffled(SYMBOLS, rnd)
      const map: Record<string, string> = {}
      letters.forEach((l, i) => { map[l] = syms[i % syms.length]! + (i >= syms.length ? "'" : '') })
      ciphertext = words.map((w) => w.split('').map((ch) => map[ch]).join(' ')).join('   ')
      legend = {}
      const shown = shuffled(letters, rnd).slice(0, Math.max(1, Math.ceil(letters.length * 0.6)))
      for (const l of shown) legend[map[l]!] = l
      break
    }
  }
  return { cipherType: a.data.cipherType, ciphertext, hint: a.data.hint, wordLengths, legend }
}

export function publicActivity(a: Activity) {
  const base = { id: a.id, title: a.title, kind: a.kind, story: a.story, instructions: a.instructions, winText: a.winText, scale2: a.scale2, scale6: a.scale6, meterReward: a.meterReward }
  const rnd = mulberry32(hashStr(a.id + a.title))
  switch (a.kind) {
    case 'cipher': return { ...base, data: encipher(a) }
    case 'riddle': return { ...base, data: { riddle: a.data.riddle, hint: a.data.hint } }
    case 'quiz': return { ...base, data: { questions: a.data.questions.map((x) => ({ q: x.q, options: x.options })), passRatio: a.data.passRatio } }
    case 'fib': return { ...base, data: { suspects: a.data.suspects.map((s) => ({ name: s.name, statement: s.statement })) } }
    case 'sort': {
      let items = shuffled(a.data.items, rnd)
      if (items.every((x, i) => x === a.data.items[i])) items = items.slice().reverse()
      return { ...base, data: { prompt: a.data.prompt, items } }
    }
    case 'mix': return { ...base, data: { prompt: a.data.prompt, clue: a.data.clue, ingredients: shuffled(a.data.ingredients.map((x) => ({ name: x.name, asset: x.asset })), rnd) } }
    default: return { ...base, data: a.data }
  }
}

/** Remove secrets (NPC secrets/knowledge, answers) before sending to clients. */
export function stripWay(w: Way) {
  return {
    ...w,
    npcs: w.npcs.map(({ knowledge: _k, secret: _s, ...n }) => n),
    days: w.days.map((d) => ({
      ...d,
      clue: undefined, twist: undefined, // revealed through room state as the game progresses
      vote: { question: d.vote.question, options: d.vote.options.map((o) => ({ id: o.id, label: o.label })) },
      activities: d.activities.map(publicActivity),
    })),
    finale: undefined,
  }
}
