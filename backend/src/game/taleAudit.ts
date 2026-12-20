/**
 * Editorial + puzzle-fairness checks for a finished Way, and the deterministic polish that fixes the easy ones.
 * Mirrors the mechanical rules of scripts/story-audit.ts ("puzzles", "banned", "afterlife", "spelling") so that
 * AI-written tales (Story Spirits, id 900+) are held to the same bar as the 100 hand-made ones.
 *
 * Issue `where` format (consumed by waygen's repair loop):
 *   d<day>a<n>        an activity problem — fixed by regenerating that activity
 *   text:<path>       one prose string (e.g. text:npcs[2].speechStyle) — fixed by a line edit
 *   why:d<day>a<n>    the intro-layer "why" line of an activity — fixed by the intro pass or dropped
 */
import type { Way } from './schema'
import type { Issue } from './waygen'

// ---------------------------------------------------------------------------------------------
// shared regexes (kept in step with scripts/story-audit.ts)
// ---------------------------------------------------------------------------------------------
const NUMS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, dozen: 12 }
const WORD_OF = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen']
const numVal = (t: string) => /^\d+$/.test(t) ? Number(t) : NUMS[t.toLowerCase()] ?? -1
const NUM_ALT = `\\d+|${Object.keys(NUMS).join('|')}`
const NUM_UNIT = () => new RegExp(`\\b(${NUM_ALT})(?:[- ]letters?|[- ]places?|[- ]steps?|[- ]spaces?|[- ]positions?)\\b|\\bshift(?:ed)?(?: of| by)? (${NUM_ALT})\\b`, 'gi')
const NUM_WORD = () => new RegExp(`(?<!\\b(?:at|with|for|earn|size)[- ])\\b(${NUM_ALT})\\b(?![-– ]players?|-[a-z])`, 'gi')

const BANNED = /\b(dies|died|dead|death|deaths|dying|kill(?:s|ed|ing|er)?|blood\w*|gor(?:e|y)|corpse\w*|murder\w*|funeral\w*|grave(?:s|yard)?|tomb\w*|passed away|late (?:mentor|husband|wife|father|mother|grand\w+|friend|uncle|aunt|owner|master|brother|sister|keeper)|santa|north pole)\b/gi
const IDIOM = /^(dead[- ]ends?|dead(?=[- ](?:bulbs?|wire|square lamp|lamp|battery|batteries|leaves|branch))|grave(?= (?:focus|dignity|concentration|warnings?|voice|expression|nod|face)))/i
/** Wording that implies someone died. ("ghost" alone is fine in a spooky tale; these are not.) */
const AFTERLIFE = /\b(widow\w*|orphan\w*|in (?:loving )?memory of|rest in peace|afterlife|cemetery|the late \w+)\b/gi
const AFTERLIFE_OK = /the late (?:night|watchers|evening|afternoon|hour|shift)/i

const NON_PROSE = new Set([
  'id', 'kind', 'zone', 'ambience', 'theme', 'asset', 'catchItem', 'avoidItem', 'treasure', 'goalAsset', 'decoy',
  'primary', 'secondary', 'accessory', 'species', 'cipherType', 'instrument', 'sky', 'accent', 'glow', 'abilityKind', 'emoji',
])

type Str = { path: string; key: string; text: string }
function strings(v: unknown, path = '', out: Str[] = []): Str[] {
  const key = path.split('.').pop()!.replace(/\[\d+\]$/, '')
  if (typeof v === 'string') { if (!NON_PROSE.has(key)) out.push({ path, key, text: v }); return out }
  if (Array.isArray(v)) v.forEach((x, i) => strings(x, `${path}[${i}]`, out))
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) strings(x, path ? `${path}.${k}` : k, out)
  return out
}
const actWhere = (path: string) => {
  const m = path.match(/^days\[(\d)\]\.activities\[(\d)\]\.(.+)$/)
  if (!m) return null
  const id = `d${Number(m[1]) + 1}a${Number(m[2]) + 1}`
  return m[3] === 'why' ? `why:${id}` : id
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// ---------------------------------------------------------------------------------------------
// puzzles: the story-audit rules, plus a few stricter ones for generated tales
// ---------------------------------------------------------------------------------------------
export function puzzleIssues(w: Way): Issue[] {
  const out: Issue[] = []
  w.days.forEach((d, di) => d.activities.forEach((a, ai) => {
    const id = `d${di + 1}a${ai + 1}`
    const pz = (msg: string, where = id) => out.push({ where, msg: `${a.kind}: ${msg}` })
    const why = a.why ?? ''
    const shown = [a.story, a.instructions, a.winText, why].join(' ')
    const shownNoWhy = [a.story, a.instructions, a.winText].join(' ')
    // A leak found only in the intro "why" line is the intro pass's fault, not the activity's.
    const whereOf = (withWhy: boolean, withoutWhy: boolean) => (withWhy && !withoutWhy ? `why:${id}` : id)
    switch (a.kind) {
      case 'cipher': {
        const x = a.data
        const plain = x.plaintext
        if (x.cipherType === 'caesar') {
          for (const m of `${x.hint} ${shown}`.matchAll(NUM_UNIT())) if (numVal((m[1] ?? m[2])!) !== 3) pz(`caesar shift is always 3, but the text says "${m[0]}"`)
          if (/\bforward\b/i.test(x.hint) && !/\bback(?:ward)?s?\b/i.test(x.hint)) pz(`caesar hint says "forward" — decoding steps BACK 3: ${x.hint}`)
          if (!/\b(3|three)\b/i.test(x.hint)) pz('caesar hint must say the shift is three (e.g. "every letter stepped three places along — step back three")')
        }
        const words = plain.split(' ')
        const leak = words.filter((t) => t.length >= 4 && new RegExp(`\\b${t}\\b`, 'i').test(`${x.hint} ${a.instructions}`))
        if (leak.length >= Math.max(1, Math.ceil(words.length / 2))) pz(`hint/instructions give away plaintext words [${leak.join(', ')}]`)
        if (words.length >= 2) {
          const re = new RegExp(`\\b${plain.replace(/ /g, '\\W+')}\\b`, 'i')
          if (re.test(shown)) pz(`story/instructions/winText state the plaintext "${plain}"`, whereOf(re.test(why), re.test(shownNoWhy)))
        }
        break
      }
      case 'riddle': {
        const x = a.data
        const ans = String(x.answer).toLowerCase().replace(/^(the|a|an) /, '')
        const re = new RegExp(`\\b${ans.replace(/[^a-z ]/g, '')}s?\\b`, 'i')
        const where = Object.entries({ riddle: x.riddle, hint: x.hint, instructions: a.instructions, winText: a.winText, story: a.story, why }).filter(([, t]) => re.test(String(t))).map(([k]) => k)
        if (ans.length >= 4 && where.length) pz(`answer "${x.answer}" appears in ${where.join('+')} — never state the answer`, where.every((k) => k === 'why') ? `why:${id}` : id)
        if (x.accept.length < 3) pz(`only ${x.accept.length} accept variants for "${x.answer}" (need 3+)`)
        break
      }
      case 'count': {
        const x = a.data
        for (const m of `${x.question} ${shown}`.matchAll(NUM_WORD())) {
          const v = numVal(m[1]!)
          const inWhy = new RegExp(`\\b${esc(m[1]!)}\\b`, 'i')
          const wh = whereOf(inWhy.test(why), inWhy.test(`${x.question} ${shownNoWhy}`))
          if (v >= 5 && v <= 30 && v !== x.answer) pz(`text mentions "${m[0].trim()}" but the answer is ${x.answer} — no numbers 5-30 in count text`, wh)
          if (v === x.answer) pz(`visible text gives away the answer ${x.answer}`, wh)
        }
        break
      }
      case 'mix': {
        const x = a.data
        const ok = x.ingredients.filter((i) => i.correct).length
        for (const m of `${x.prompt} ${x.clue} ${shown}`.matchAll(/\b(two|three|four|five|[2-5])\s+(?:\w+\s+)?(?:ingredients?|things|items|parts)\b/gi))
          if (numVal(m[1]!) !== ok) pz(`text says "${m[0]}" but ${ok} ingredients are correct`)
        const named = x.ingredients.filter((i) => i.correct && new RegExp(`\\b${esc(i.name)}\\b`, 'i').test(a.winText))
        if (named.length >= 2) pz(`winText lists the correct ingredients (${named.map((i) => i.name).join(', ')}) — never state the answer`)
        break
      }
      case 'hidden': {
        const x = a.data
        for (const m of shown.matchAll(/\bat least (\w+)\b(?: of(?: the)? (\w+))?/gi)) {
          if (numVal(m[1]!) > 0 && numVal(m[1]!) !== x.required) pz(`text says "${m[0]}" but required=${x.required}`)
          if (m[2] && numVal(m[2]) > 0 && numVal(m[2]) !== x.items.length) pz(`text says "${m[0]}" but there are ${x.items.length} items`)
        }
        break
      }
      case 'rhythm': {
        const x = a.data
        for (const m of shown.matchAll(/\b(\w+) of (?:the |all )?(\w+) beats\b/gi))
          if (numVal(m[1]!) > 0 && (numVal(m[1]!) !== x.required || numVal(m[2]!) !== x.beats) && !/two players|six players/i.test(shown.slice(Math.max(0, m.index! - 60), m.index!)))
            pz(`text says "${m[0]}" but required=${x.required}/${x.beats}`)
        break
      }
      case 'fib': {
        const x = a.data
        const liar = x.suspects.find((s) => s.isLie)
        const first = liar && String(liar.name).split(/\s+/).find((t) => !/^(the|a|an|old|young|little|mr|mrs|ms|miss|dr)\.?$/i.test(t))
        if (first && first.length >= 3 && !/^the\s/i.test(liar!.name) && new RegExp(`\\b${esc(first)}\\b`, 'i').test(`${a.winText} ${a.instructions}`)
          && !x.suspects.some((s) => !s.isLie && String(s.name).split(/\s+/)[0] === first)) pz(`winText/instructions name the liar "${liar!.name}" — never state the answer`)
        break
      }
      case 'sort': {
        const x = a.data
        const pos = x.items.map((it) => a.winText.toLowerCase().indexOf(it.toLowerCase()))
        if (pos.filter((p) => p >= 0).length >= 3 && pos.every((p, i) => i === 0 || p < 0 || pos[i - 1]! < 0 || p > pos[i - 1]!)) pz('winText spells out the sort order — never state the answer')
        if (String(x.prompt).length < 40) pz(`sort prompt too thin to justify a unique order: "${x.prompt}" — state the ordering rule and the facts that decide it`)
        break
      }
      case 'quiz':
        a.data.questions.forEach((q, qi) => {
          if (q.options.some((o) => /^(all|both|none) of (the )?(above|these)/i.test(o))) pz(`Q${qi + 1} uses all/none-of-the-above`)
        })
        break
    }
  }))
  return out
}

// ---------------------------------------------------------------------------------------------
// tone: nobody dies, no gore, no Santa — in visible AND hidden text
// ---------------------------------------------------------------------------------------------
export function toneIssues(w: Way): Issue[] {
  const out: Issue[] = []
  for (const s of strings(w)) {
    const where = actWhere(s.path) ?? `text:${s.path}`
    for (const m of s.text.matchAll(BANNED)) {
      if (/^northern\b/i.test(s.text.slice(m.index!))) continue
      if (IDIOM.test(s.text.slice(m.index!))) continue
      out.push({ where, msg: `banned word "${m[0]}" (nobody dies, no gore, no Santa/North Pole): …${s.text.slice(Math.max(0, m.index! - 40), m.index! + 40)}…` })
    }
    for (const m of s.text.matchAll(AFTERLIFE)) {
      const ctx = s.text.slice(Math.max(0, m.index! - 25), m.index! + m[0].length + 25)
      if (AFTERLIFE_OK.test(ctx)) continue
      out.push({ where, msg: `"${m[0]}" implies someone died (nobody dies in Frostbound): …${ctx}…` })
    }
  }
  return out
}

// ---------------------------------------------------------------------------------------------
// characters: distinct, specific voices
// ---------------------------------------------------------------------------------------------
export function voiceIssues(w: Way): Issue[] {
  const out: Issue[] = []
  const openings = new Map<string, number>()
  w.npcs.forEach((n, i) => {
    const where = `text:npcs[${i}].speechStyle`
    if (n.speechStyle.trim().length < 40) out.push({ where, msg: `speechStyle of ${n.name} is too thin — give a distinct rhythm, verbal tic and a sample line in quotes` })
    else if (!/["“”']/.test(n.speechStyle)) out.push({ where, msg: `speechStyle of ${n.name} needs a sample line or catchphrase in quotes` })
    const open = n.speechStyle.toLowerCase().split(/\s+/).slice(0, 3).join(' ')
    if (openings.has(open)) out.push({ where, msg: `speechStyle of ${n.name} starts like another npc's ("${open}…") — every voice must be different` })
    openings.set(open, i)
  })
  return out
}

/** Everything a generated tale must pass beyond checkWay. */
export function auditIssues(w: Way): Issue[] {
  return [...puzzleIssues(w), ...toneIssues(w), ...voiceIssues(w)]
}

// ---------------------------------------------------------------------------------------------
// deterministic polish
// ---------------------------------------------------------------------------------------------
const BRIT: Record<string, string> = {
  color: 'colour', colors: 'colours', colored: 'coloured', coloring: 'colouring', colorful: 'colourful', colorless: 'colourless', multicolored: 'multicoloured',
  favorite: 'favourite', favorites: 'favourites', favor: 'favour', favors: 'favours', favored: 'favoured',
  neighbor: 'neighbour', neighbors: 'neighbours', neighborhood: 'neighbourhood', neighboring: 'neighbouring', neighborly: 'neighbourly',
  parlor: 'parlour', parlors: 'parlours', rumor: 'rumour', rumors: 'rumours', flavor: 'flavour', flavors: 'flavours', flavored: 'flavoured',
  harbor: 'harbour', harbors: 'harbours', humor: 'humour', honor: 'honour', honors: 'honours', honored: 'honoured', savory: 'savoury', armor: 'armour', behavior: 'behaviour', odor: 'odour', vapor: 'vapour',
  center: 'centre', centers: 'centres', centered: 'centred', centerpiece: 'centrepiece', fiber: 'fibre', fibers: 'fibres', theater: 'theatre', somber: 'sombre',
  gray: 'grey', grays: 'greys', grayish: 'greyish',
  traveled: 'travelled', traveling: 'travelling', traveler: 'traveller', travelers: 'travellers',
  labeled: 'labelled', labeling: 'labelling', mislabeled: 'mislabelled', relabeled: 'relabelled', relabeling: 'relabelling', unlabeled: 'unlabelled',
  fueled: 'fuelled', canceled: 'cancelled', canceling: 'cancelling', marveled: 'marvelled', leveled: 'levelled', signaled: 'signalled', signaling: 'signalling', tunneled: 'tunnelled', quarreled: 'quarrelled',
  cozy: 'cosy', cozies: 'cosies', cozier: 'cosier', coziest: 'cosiest', cozily: 'cosily', coziness: 'cosiness',
  mustache: 'moustache', mustaches: 'moustaches', catalog: 'catalogue', skeptic: 'sceptic', skeptical: 'sceptical', skeptics: 'sceptics',
  practicing: 'practising', practiced: 'practised', defense: 'defence', defenses: 'defences', offense: 'offence',
  toward: 'towards', pajamas: 'pyjamas', plow: 'plough', jewelry: 'jewellery', aluminum: 'aluminium',
}
for (const stem of ['apolog', 'organ', 'real', 'recogn', 'memor', 'synchron', 'stabil', 'alphabet', 'local', 'neutral', 'priorit', 'emphas', 'harmon', 'mesmer', 'summar', 'visual', 'final', 'crystall', 'sympath', 'critic', 'categor', 'character', 'symbol', 'tantal', 'agon', 'energ', 'personal', 'custom', 'util', 'minim', 'maxim', 'patron', 'author', 'theor', 'scrutin', 'glamor'])
  for (const [a, b] of [['ize', 'ise'], ['izes', 'ises'], ['ized', 'ised'], ['izing', 'ising'], ['izer', 'iser'], ['izers', 'isers'], ['ization', 'isation']]) BRIT[stem + a] = stem + b
const BRIT_RE = new RegExp(`\\b(${Object.keys(BRIT).sort((a, b) => b.length - a.length).join('|')})\\b`, 'gi')
export function britishSpelling(s: string): string {
  return s.replace(BRIT_RE, (m) => {
    let r = BRIT[m.toLowerCase()]
    if (!r) return m
    if (m.length > 1 && m === m.toUpperCase()) r = r.toUpperCase()
    else if (m[0] === m[0]!.toUpperCase()) r = r[0]!.toUpperCase() + r.slice(1)
    return r
  })
}

function deepMapStrings(v: any, fn: (s: string, key: string) => string, key = ''): any {
  if (typeof v === 'string') return NON_PROSE.has(key) ? v : fn(v, key)
  if (Array.isArray(v)) return v.map((x) => deepMapStrings(x, fn, key))
  if (v && typeof v === 'object') { const o: any = {}; for (const [k, x] of Object.entries(v)) o[k] = deepMapStrings(x, fn, k); return o }
  return v
}

/** Generic, answer-free win lines: the last resort when a generated winText keeps leaking the answer. */
export const SAFE_WIN: Partial<Record<string, string>> = {
  cipher: 'Read the hidden message aloud together and the frozen runes thaw.',
  riddle: 'Whisper the right answer and the riddle gives up its secret.',
  count: 'Agree on the exact number and the scene settles.',
  sort: 'Line everything up in the one true order and it clicks into place.',
  fib: 'Point to the one whose story does not add up.',
  mix: 'Choose exactly the right ingredients — no more, no fewer.',
}

/**
 * Deterministic fixes for a generated (pre-intro) Way. Returns a new object; does not validate.
 * - British spelling everywhere (riddle accept keeps the American variants too).
 * - Caesar: wrong shift numbers become "three"; a hint that never names the shift gets a gentle line added.
 * - mix / hidden / rhythm text numbers rewritten to match the data.
 * - `lastResort`: winTexts that state the answer are replaced by a safe generic line.
 */
export function polishWay<T extends Way>(way: T, opts: { lastResort?: boolean } = {}): T {
  const w: T = deepMapStrings(way, (s, key) => key === 'plaintext' ? s : britishSpelling(s))
  // keep spelling variants a player might type
  w.days.forEach((d, di) => d.activities.forEach((a, ai) => {
    const orig = way.days[di]!.activities[ai]!
    if (a.kind === 'riddle' && orig.kind === 'riddle') {
      const acc = new Set([...a.data.accept, ...orig.data.accept, orig.data.answer.toLowerCase().trim(), a.data.answer.toLowerCase().trim()].map((x) => x.toLowerCase().trim()).filter(Boolean))
      a.data.accept = [...acc]
    }
  }))
  for (const d of w.days) for (const a of d.activities) {
    if (a.kind === 'cipher' && a.data.cipherType === 'caesar') {
      const fixNums = (s: string) => s.replace(NUM_UNIT(), (m, n1, n2) => {
        const n = (n1 ?? n2) as string
        return numVal(n) === 3 ? m : m.replace(new RegExp(`\\b${n}\\b`), /^\d+$/.test(n) ? '3' : n[0] === n[0]!.toUpperCase() ? 'Three' : 'three')
      })
      a.data.hint = fixNums(a.data.hint); a.story = fixNums(a.story); a.instructions = fixNums(a.instructions); a.winText = fixNums(a.winText)
      if (/\bforward\b/i.test(a.data.hint) && !/\bback(?:ward)?s?\b/i.test(a.data.hint)) a.data.hint = `${a.data.hint.trim()} To read it, step each letter back three.`
      if (!/\b(3|three)\b/i.test(a.data.hint)) a.data.hint = `${a.data.hint.trim().replace(/([^.!?…])$/, '$1.')} Every letter was nudged three places along the alphabet — step each one back three.`
    }
    if (a.kind === 'mix') {
      const ok = a.data.ingredients.filter((i) => i.correct).length
      const fix = (s: string) => s.replace(/\b(two|three|four|five|[2-5])(\s+(?:\w+\s+)?(?:ingredients?|things|items|parts)\b)/gi, (m, n: string, rest: string) => {
        if (numVal(n) === ok) return m
        const word = /^\d$/.test(n) ? String(ok) : WORD_OF[ok]!
        return (n[0] === n[0]!.toUpperCase() && !/^\d/.test(n) ? word[0]!.toUpperCase() + word.slice(1) : word) + rest
      })
      a.data.prompt = fix(a.data.prompt); a.data.clue = fix(a.data.clue); a.story = fix(a.story); a.instructions = fix(a.instructions); a.winText = fix(a.winText)
    }
    if (a.kind === 'hidden') {
      const { required, items } = a.data
      const fix = (s: string) => s.replace(/\bat least (\w+)\b(?: of(?: the)? (\w+))?/gi, (m, n1: string, n2?: string) => {
        let r = m
        if (numVal(n1) > 0 && numVal(n1) !== required) r = r.replace(new RegExp(`\\b${n1}\\b`), /^\d+$/.test(n1) ? String(required) : WORD_OF[required] ?? String(required))
        if (n2 && numVal(n2) > 0 && numVal(n2) !== items.length) r = r.replace(new RegExp(`\\b${n2}\\b(?!.*\\b${n2}\\b)`), /^\d+$/.test(n2) ? String(items.length) : WORD_OF[items.length] ?? String(items.length))
        return r
      })
      a.story = fix(a.story); a.instructions = fix(a.instructions); a.winText = fix(a.winText)
    }
    if (a.kind === 'rhythm') {
      const { required, beats } = a.data
      const fix = (s: string) => s.replace(/\b(\w+) of (the |all )?(\w+) beats\b/gi, (m, n1: string, mid: string | undefined, n2: string) => {
        if (numVal(n1) <= 0 || (numVal(n1) === required && numVal(n2) === beats)) return m
        if (/two players|six players/i.test(s.slice(0, s.indexOf(m)).slice(-60))) return m
        return `${required} of ${mid ?? ''}${beats} beats`
      })
      a.story = fix(a.story); a.instructions = fix(a.instructions); a.winText = fix(a.winText)
    }
  }
  if (opts.lastResort) {
    const leaks = puzzleIssues(w).filter((i) => /winText|never state the answer/.test(i.msg) && /^d\da\d$/.test(i.where))
    for (const i of leaks) {
      const a = w.days[Number(i.where[1]) - 1]!.activities[Number(i.where[3]) - 1]!
      const safe = SAFE_WIN[a.kind]
      if (safe) a.winText = safe
    }
  }
  return w
}

/** Remove intro "why" lines that leak an answer (the station still works without them). */
export function dropLeakyWhys<T extends Way>(w: T): T {
  const bad = new Set(puzzleIssues(w).filter((i) => i.where.startsWith('why:')).map((i) => i.where.slice(4)))
  if (!bad.size) return w
  const out = structuredClone(w)
  out.days.forEach((d, di) => d.activities.forEach((a, ai) => { if (bad.has(`d${di + 1}a${ai + 1}`)) delete a.why }))
  return out
}

// ---------------------------------------------------------------------------------------------
// path helpers for line edits ("npcs[2].speechStyle")
// ---------------------------------------------------------------------------------------------
const PATH_TOKEN = /([^.[\]]+)|\[(\d+)\]/g
export function getPath(obj: any, path: string): unknown {
  let cur = obj
  for (const m of path.matchAll(PATH_TOKEN)) { if (cur == null) return undefined; cur = cur[m[1] ?? Number(m[2])] }
  return cur
}
export function setPath(obj: any, path: string, value: unknown): boolean {
  const keys = [...path.matchAll(PATH_TOKEN)].map((m) => m[1] ?? Number(m[2]))
  let cur = obj
  for (const k of keys.slice(0, -1)) { if (cur == null || typeof cur !== 'object') return false; cur = cur[k as any] }
  const last = keys[keys.length - 1]
  if (cur == null || typeof cur !== 'object' || typeof cur[last as any] !== 'string') return false
  cur[last as any] = value
  return true
}
