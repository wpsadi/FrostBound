/**
 * Story audit: mechanical editorial checks over all 100 ways (player-visible text).
 * Run: cd backend && bun scripts/story-audit.ts [--verbose] [--way N]
 *
 * Classes:
 *   names     capitalised name-like tokens used mid-sentence in visible text that are not an NPC, cast member,
 *             place, role/meter/token/trickster name, or an ordinary word (lowercase use elsewhere in the corpus)
 *   openings  NPC bios sharing the same opening words (after the NPC's own name) or stock phrases
 *   secrets   NPC bio/wants/title sharing distinctive words with that NPC's hidden secret
 *   banned    dies/dead/kill/blood/Santa/North Pole (+ death-adjacent words) in visible or hidden text
 *   afterlife ghosts / séances / widows / orphans: wording that implies someone died (allowlist: ghost stories, "like a polite ghost")
 *   spelling  American spellings (house style is British: colour, neighbour, centre, grey, cosy, towards, -ise)
 *   placeholders  trickster names that still read like generator notes ("Optional …")
 *   puzzles   mechanical solvability checks: Caesar hints stating a shift other than 3, cipher/riddle giveaways,
 *             count text naming a different number, mix/hidden/rhythm text numbers that disagree with the data,
 *             thin sort prompts, all/none-of-the-above quiz options
 * Exit code is always 0: this is a report, not a gate.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const DIR = join(import.meta.dir, '..', 'data', 'ways')
const pad = (n: number) => String(n).padStart(3, '0')
const args = process.argv.slice(2)
const verbose = args.includes('--verbose')
const onlyWay = args.includes('--way') ? Number(args[args.indexOf('--way') + 1]) : 0

const HIDDEN = new Set(['knowledge', 'secret', 'speechStyle'])
const NON_PROSE = new Set([
  'id', 'kind', 'zone', 'ambience', 'theme', 'asset', 'catchItem', 'avoidItem', 'treasure', 'goalAsset', 'decoy',
  'primary', 'secondary', 'accessory', 'species', 'cipherType', 'instrument', 'sky', 'accent', 'glow', 'abilityKind', 'emoji',
])

type Str = { path: string; text: string }
function strings(v: any, path = '', out: Str[] = [], publicOnly = true): Str[] {
  const key = path.split('.').pop()!.replace(/\[\d+\]$/, '')
  if (publicOnly && HIDDEN.has(key)) return out
  if (typeof v === 'string') { if (!NON_PROSE.has(key)) out.push({ path, text: v }); return out }
  if (Array.isArray(v)) v.forEach((x, i) => strings(x, `${path}[${i}]`, out, publicOnly))
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) strings(x, path ? `${path}.${k}` : k, out, publicOnly)
  return out
}

const ways: any[] = []
for (let n = 1; n <= 100; n++) ways.push(JSON.parse(readFileSync(join(DIR, `way-${pad(n)}.json`), 'utf8')))

// ---------- corpus-wide lowercase frequency (to tell "Lantern" the word from "Lantern" the name) ----------
const lowerFreq = new Map<string, number>()
for (const w of ways) for (const s of strings(w, '', [], false))
  for (const m of s.text.matchAll(/\b[a-z][a-z'’-]+\b/g)) lowerFreq.set(m[0], (lowerFreq.get(m[0]) ?? 0) + 1)

const NAME_TOKEN = /[A-Z][a-z]+(?:[-'’][A-Za-z]+)*/g
const stripPoss = (t: string) => t.replace(/['’]s$/, '').replace(/['’]$/, '')
const tokens = (s: string) => (s.match(NAME_TOKEN) ?? []).map(stripPoss)
const COMMON = new Set([
  'Christmas', 'Eve', 'Day', 'Days', 'December', 'Winter', 'New', 'Year', 'You', 'Your', 'The', 'And', 'But', 'Or', 'If',
  'When', 'Then', 'Clue', 'Clues', 'Card', 'Cards', 'Token', 'Tokens', 'Collect', 'Add', 'Gain', 'Final', 'Previously',
  'Trickster', 'Mr', 'Mrs', 'Ms', 'Miss', 'Dr', 'English', 'French', 'Latin', 'Victorian', 'Advent', 'Boxing',
])
const HONORIFIC = /\b(?:Mr|Mrs|Ms|Miss|Dr|Aunt|Auntie|Uncle|Grandma|Grandpa|Granny|Gran|Nana|Nan|Papa|Old|Captain|Sister|Brother|Mother|Father|Mayor|Baker|Professor|Madame|Lady|Lord|Great-Aunt|Great-Uncle)\.?\s+([A-Z][a-z]+(?:[-'’][A-Za-z]+)*)/g

function isTitleCase(s: string) {
  const ws = s.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w) && w.length > 3)
  if (ws.length < 2) return ws.length === 1 && s.split(/\s+/).length <= 3
  return ws.filter((w) => /^[A-Z]/.test(w)).length / ws.length >= 0.6
}

type Finding = { way: number; cls: string; where: string; msg: string }
const findings: Finding[] = []
const add = (way: number, cls: string, where: string, msg: string) => findings.push({ way, cls, where, msg })

const STOP = new Set(('the a an and or but of to in on at for with from by as is are was were be been being has have had his her their ' +
  'its it they them she he him this that these those into over under about after before during because while when where which who whom ' +
  'what than then there here not no nor so very just only also even still once each every some any all more most other such own same ' +
  'will would could should can may might must shall do does did done make made keep kept been being from into onto upon wants want hopes ' +
  'christmas friends friend everyone something someone nobody anyone little tiny secretly secret quietly never always really thinks think ' +
  'because years year last first one two three village town manor market house hall tower forest lake cottage').split(' '))
const content = (s: string) => new Set((s.toLowerCase().match(/[a-z][a-z'-]{3,}/g) ?? []).map((t) => t.replace(/'s$/, '')).filter((t) => !STOP.has(t)))

// document frequency of words across all bios+wants (to ignore generic words when matching secrets)
const bioDf = new Map<string, number>()
for (const w of ways) for (const p of w.npcs) for (const t of content(`${p.bio ?? ''} ${p.wants ?? ''}`)) bioDf.set(t, (bioDf.get(t) ?? 0) + 1)

const BANNED = /\b(dies|died|dead|death|deaths|dying|kill(?:s|ed|ing|er)?|blood\w*|gor(?:e|y)|corpse\w*|murder\w*|funeral\w*|grave(?:s|yard)?|tomb\w*|passed away|late (?:mentor|husband|wife|father|mother|grand\w+|friend|uncle|aunt|owner|master|brother|sister|keeper)|santa|north pole)\b/gi
/** Harmless idioms the banned regex also matches: reported separately as "idioms", not as problems. */
const IDIOM = /^(dead[- ]ends?|dead(?=[- ](?:bulbs?|wire|square lamp|lamp|battery|batteries|leaves|branch))|grave(?= (?:focus|dignity|concentration|warnings?|voice|expression|nod|face)))/i

/** Implied-death wording ("nobody dies"): flagged for a human to read. */
const AFTERLIFE = /\b(ghosts?|ghostly|s[ée]ances?|widow\w*|orphan\w*|in (?:loving )?memory of|rest in peace|afterlife|cemetery|the late \w+)\b/gi
const AFTERLIFE_OK = /ghost[- ](?:stor(?:y|ies)|voice)|like (?:a |friendly )?(?:very )?(?:polite )?ghosts?\b|ghost of (?:cinnamon|smoke)|never ghosts|no(?:t a)? ghost|the late (?:night|watchers|evening|afternoon|hour|shift)|ghost key|ghostly (?:blue|teal|glow|green)|The Velvet Ghost|spare wicks for a ghost|ghost impression/i
/** American spellings; house style is British. Keys of the normaliser word list (tools: /tmp/frostbound-qa/sa2/bin/brit.ts). */
const AMERICAN = /\b(colors?|colored|coloring|colorful|colorless|favorites?|favored|neighbors?|neighborhood|neighboring|neighborly|parlors?|rumors?|flavors?|flavored|harbors?|humor|honors?|honored|savory|armor|behavior|odor|vapor|centers?|centered|centerpiece|fibers?|theater|somber|gray|grayish|traveled|traveling|travelers?|labeled|labeling|mislabeled|relabeled|relabeling|unlabeled|fueled|canceled|canceling|cozy|cozies|cozier|coziest|cozily|mustaches?|catalog|skeptic(?:al|s)?|practicing|practiced|defenses?|offense|toward|pajamas|jewelry|aluminum|(?:apolog|organ|real|recogn|memor|synchron|stabil|alphabet|local|neutral|priorit|emphas|harmon|mesmer|summar|visual|final|sympath|critic|categor|symbol|energ)iz(?:e|es|ed|ing|er|ers|ation))\b/g

const NUMS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, dozen: 12 }
const numVal = (t: string) => /^\d+$/.test(t) ? Number(t) : NUMS[t.toLowerCase()] ?? -1
const NUM_ALT = `\\d+|${Object.keys(NUMS).join('|')}`
/** "shift of 2", "two places", "4 letters back" — a stated Caesar shift. */
const NUM_UNIT = new RegExp(`\\b(${NUM_ALT})(?:[- ]letters?|[- ]places?|[- ]steps?|[- ]spaces?|[- ]positions?)\\b|\\bshift(?:ed)?(?: of| by)? (${NUM_ALT})\\b`, 'gi')
/** a standalone number (count puzzles) */
const NUM_WORD = new RegExp(`(?<!\\b(?:at|with|for|earn|size)[- ])\\b(${NUM_ALT})\\b(?![-– ]players?|-[a-z])`, 'gi')

const bioOpen = new Map<string, string[]>()
const stockCount = new Map<string, string[]>()
const STOCK = [
  /you['’]ll (?:find|meet) (?:her|him|them|this|it)\b/i, /you can (?:find|meet|talk)\b/i, /\byou meet (?:her|him|them|it)\b/i,
  /\byou find (?:her|him|them|it|his|her)\b/i, /\byou come across\b/i, /\bknows the friends (?:through|from)\b/i,
  /\bthe friends know (?:her|him|them)\b/i, /\byou know (?:her|him|them|pip)\b/i, /\bis (?:a|one of the) familiar\b/i,
]
const TAG_FIVE = /\bfive friends\b/i

for (const w of ways) {
  if (onlyWay && w.id !== onlyWay) continue
  const vis = strings(w)
  const known = new Set<string>()
  const addAll = (s?: string) => { if (s) for (const t of tokens(s)) known.add(t) }
  for (const p of w.npcs) { addAll(p.name); addAll(p.title) }
  for (const c of w.cast ?? []) addAll(c.name)
  addAll(w.title); addAll(w.setting.name); addAll(w.trickster.name); addAll(w.meter.name); addAll(w.tokenName)
  for (const r of w.roles) addAll(r.name)
  for (const d of w.days) { addAll(d.locationName); addAll(d.title); for (const a of d.activities) addAll(a.title) }
  const fibNames = new Set(w.days.flatMap((d: any) => d.activities.flatMap((a: any) => a.kind === 'fib' ? a.data.suspects.map((s: any) => s.name) : [])))

  // ---- names ----
  const stat = new Map<string, { mid: number; snippet: string; where: string }>()
  for (const { path, text } of vis) {
    if (/^rewards|\.bestFor$/.test(path)) continue
    if (/\.(title|name|locationName)$/.test(path) || /^title$|^setting\.name$|^trickster\.name$/.test(path)) continue
    if (isTitleCase(text) && !fibNames.has(text)) continue
    for (const m of text.matchAll(NAME_TOKEN)) {
      const tok = stripPoss(m[0])
      if (tok.length < 3) continue
      const before = text.slice(0, m.index).replace(/[\s"“”‘'(\[*_]+$/, '')
      const initial = before === '' || /[.!?:;—–\-…]$/.test(before)
      if (initial && !fibNames.has(text)) {
        // sentence-initial: only name-like if never used lowercase anywhere AND it looks like a person (possessive, or "Name Surname")
        const after = text.slice(m.index! + m[0].length)
        const personish = /['’]s\b/.test(m[0]) || /^ [A-Z][a-z]+/.test(after) || /^,? (?:says|said|asks|insists|admits|whispers|laughs|nods|grins)\b/.test(after)
        if ((lowerFreq.get(tok.toLowerCase()) ?? 0) > 0 || !personish) continue
      }
      const st = stat.get(tok) ?? { mid: 0, snippet: '', where: path }
      st.mid++
      if (!st.snippet) st.snippet = text.slice(Math.max(0, m.index! - 40), m.index! + m[0].length + 40).replace(/\s+/g, ' ')
      stat.set(tok, st)
    }
    for (const m of text.matchAll(HONORIFIC)) {
      const tok = stripPoss(m[1])
      if (!known.has(tok) && !COMMON.has(tok) && (lowerFreq.get(tok.toLowerCase()) ?? 0) < 3)
        add(w.id, 'names', path, `honorific name "${m[0]}" not an NPC/cast`)
    }
  }
  for (const [tok, st] of stat) {
    if (known.has(tok) || COMMON.has(tok)) continue
    if ((lowerFreq.get(tok.toLowerCase()) ?? 0) >= 2) continue // an ordinary word used capitalised
    add(w.id, 'names', st.where, `"${tok}" ×${st.mid}: …${st.snippet}…`)
  }

  // ---- bio openings + stock phrasing ----
  const wayStock = new Map<string, string[]>()
  const ANY_STOCK = /you['’]ll (?:find|meet)|you can (?:find|meet|talk)|\byou (?:meet|find|know|come across)\b|\b(?:knows|know) the friends|the friends (?:know|can find|can count)/i
  const stocky = w.npcs.filter((p: any) => ANY_STOCK.test(p.bio ?? '')).map((p: any) => p.id)
  for (const p of w.npcs) {
    const bio: string = p.bio ?? ''
    const rest = bio.replace(p.name, '§').replace(/^[^§]*§/, '').trim()
    const open = rest.split(/\s+/).slice(0, 3).join(' ').toLowerCase().replace(/[,;:]/g, '')
    if (open) bioOpen.set(open, [...(bioOpen.get(open) ?? []), `${w.id}:${p.id}`])
    for (const re of STOCK) {
      const m = bio.match(re)
      if (m) { const k = m[0].toLowerCase().replace(/’/g, "'"); stockCount.set(k, [...(stockCount.get(k) ?? []), `${w.id}:${p.id}`]) }
    }
    for (const re of STOCK) if (re.test(bio)) wayStock.set(re.source, [...(wayStock.get(re.source) ?? []), p.id])
    // ---- secrets leaking into public npc text ----
    const sec = content(p.secret ?? '')
    const pub = content(`${p.title} ${p.bio ?? ''} ${p.wants ?? ''}`)
    const hits = [...sec].filter((t) => pub.has(t) && (bioDf.get(t) ?? 0) <= 6 && !content(p.name).has(t))
    if (hits.length >= 2 || hits.some((t) => (bioDf.get(t) ?? 0) <= 2))
      add(w.id, 'secrets', `npcs.${p.id}`, `shares [${hits.join(', ')}] with secret: "${p.secret}"`)
  }

  for (const [re, ids] of wayStock) if (ids.length >= 2) add(w.id, 'repetition', 'npcs[].bio', `${ids.length} bios share /${re}/: ${ids.join(', ')}`)
  if (stocky.length >= 4) add(w.id, 'repetition', 'npcs[].bio', `${stocky.length}/${w.npcs.length} bios use a "you'll find / you know / knows the friends" locator: ${stocky.join(', ')}`)

  // ---- banned words ----
  for (const s of strings(w, '', [], false)) {
    for (const m of s.text.matchAll(BANNED)) {
      if (/^northern\b/i.test(s.text.slice(m.index!))) continue
      const hidden = /\.(knowledge|secret|speechStyle)$/.test(s.path)
      if (IDIOM.test(s.text.slice(m.index!))) { add(w.id, 'idioms', s.path, m[0]); continue }
      add(w.id, 'banned', s.path, `${hidden ? '(hidden) ' : ''}"${m[0]}": …${s.text.slice(Math.max(0, m.index! - 40), m.index! + 40)}…`)
    }
  }

  // ---- implied deaths + spelling ----
  for (const s of strings(w, '', [], false)) {
    for (const m of s.text.matchAll(AFTERLIFE)) {
      const ctx = s.text.slice(Math.max(0, m.index! - 25), m.index! + m[0].length + 25)
      if (AFTERLIFE_OK.test(ctx)) continue
      add(w.id, 'afterlife', s.path, `"${m[0]}": …${ctx}…`)
    }
    if (!/\.accept\[\d+\]$/.test(s.path)) for (const m of s.text.matchAll(AMERICAN)) add(w.id, 'spelling', s.path, m[0])
  }

  // ---- placeholders / misc ----
  if (/optional|secret trickster|one of the friends|prankster:/i.test(w.trickster.name)) add(w.id, 'placeholders', 'trickster.name', `"${w.trickster.name}"`)
  if (TAG_FIVE.test(w.tagline)) add(w.id, 'misc', 'tagline', `"five friends" but groups are 2–6: ${w.tagline}`)
  for (const { path, text } of vis) if (/\bundefined\b|\bTODO\b|\[\w+\]|\{\w+\}/.test(text)) add(w.id, 'placeholders', path, text.slice(0, 100))
  for (const d of w.days) if (d.day > 1 && !d.recap) add(w.id, 'misc', `days[${d.day - 1}].recap`, 'missing recap')

  // ---- puzzles: mechanical solvability checks (a human still has to read the flagged text) ----
  w.days.forEach((d: any, di: number) => d.activities.forEach((a: any, ai: number) => {
    const at = `days[${di}].activities[${ai}]`
    const pz = (msg: string) => add(w.id, 'puzzles', at, `${a.kind}: ${msg}`)
    const shown = [a.story, a.instructions, a.winText, a.why ?? ''].join(' ')
    const x = a.data
    if (a.kind === 'cipher') {
      const plain: string = x.plaintext
      if (x.cipherType === 'caesar') {
        for (const m of `${x.hint} ${shown}`.matchAll(NUM_UNIT)) if (numVal((m[1] ?? m[2])!) !== 3) pz(`caesar shift is always 3, text says "${m[0]}"`)
        if (/\bforward\b/i.test(x.hint) && !/\bback(?:ward)?s?\b/i.test(x.hint)) pz(`caesar hint says "forward" — decoding steps BACK 3: ${x.hint}`)
      }
      const leak = plain.split(' ').filter((t) => t.length >= 4 && new RegExp(`\\b${t}\\b`, 'i').test(`${x.hint} ${a.instructions}`))
      if (leak.length >= Math.max(1, Math.ceil(plain.split(' ').length / 2))) pz(`hint/instructions give away plaintext words [${leak.join(', ')}]`)
    }
    if (a.kind === 'riddle') {
      const ans = String(x.answer).toLowerCase().replace(/^(the|a|an) /, '')
      const re = new RegExp(`\\b${ans.replace(/[^a-z ]/g, '')}s?\\b`, 'i')
      const where = Object.entries({ riddle: x.riddle, hint: x.hint, instructions: a.instructions, winText: a.winText, story: a.story, why: a.why ?? '' }).filter(([, t]) => re.test(String(t))).map(([k]) => k)
      if (ans.length >= 4 && where.length) pz(`answer "${x.answer}" appears in ${where.join('+')}`)
      if (x.accept.length < 3) pz(`only ${x.accept.length} accept variants for "${x.answer}"`)
    }
    if (a.kind === 'count') {
      for (const m of `${x.question} ${shown}`.matchAll(NUM_WORD)) {
        const v = numVal(m[1]!)
        if (v >= 5 && v <= 30 && v !== x.answer) pz(`text mentions ${m[0].trim()} but answer is ${x.answer}`)
        if (v === x.answer) pz(`visible text gives away the answer ${x.answer}`)
      }
    }
    if (a.kind === 'mix') {
      const ok = x.ingredients.filter((i: any) => i.correct).length
      for (const m of `${x.prompt} ${x.clue} ${shown}`.matchAll(/\b(two|three|four|five|[2-5])\s+(?:\w+\s+)?(?:ingredients?|things|items|parts)\b/gi))
        if (numVal(m[1]!) !== ok) pz(`text says "${m[0]}" but ${ok} ingredients are correct`)
    }
    if (a.kind === 'hidden') {
      for (const m of shown.matchAll(/\bat least (\w+)\b(?: of(?: the)? (\w+))?/gi)) {
        if (numVal(m[1]!) > 0 && numVal(m[1]!) !== x.required) pz(`text says "${m[0]}" but required=${x.required}`)
        if (m[2] && numVal(m[2]) > 0 && numVal(m[2]) !== x.items.length) pz(`text says "${m[0]}" but there are ${x.items.length} items`)
      }
    }
    if (a.kind === 'rhythm') {
      for (const m of shown.matchAll(/\b(\w+) of (?:the |all )?(\w+) beats\b/gi))
        if (numVal(m[1]!) > 0 && (numVal(m[1]!) !== x.required || numVal(m[2]!) !== x.beats) && !/two players|six players/i.test(shown.slice(Math.max(0, m.index! - 60), m.index!))) pz(`text says "${m[0]}" but required=${x.required}/${x.beats}`)
    }
    if (a.kind === 'cipher' && x.plaintext.split(' ').length >= 2 && new RegExp(`\\b${x.plaintext.replace(/ /g, '\\W+')}\\b`, 'i').test(shown)) pz(`story/instructions/winText state the plaintext "${x.plaintext}"`)
    if (a.kind === 'fib') {
      const liar = x.suspects.find((s: any) => s.isLie)
      const first = liar && String(liar.name).split(/\s+/).find((t: string) => !/^(the|a|an|old|young|little|mr|mrs|ms|miss|dr)\.?$/i.test(t))
      if (first && first.length >= 3 && !/^the\s/i.test(liar.name) && new RegExp(`\\b${first}\\b`, 'i').test(`${a.winText} ${a.instructions}`)
        && !x.suspects.some((s: any) => !s.isLie && String(s.name).split(/\s+/)[0] === first)) pz(`winText/instructions name the liar "${liar.name}"`)
    }
    if (a.kind === 'sort') {
      const pos = x.items.map((it: string) => a.winText.toLowerCase().indexOf(it.toLowerCase()))
      if (pos.filter((p: number) => p >= 0).length >= 3 && pos.every((p: number, i: number) => i === 0 || p < 0 || pos[i - 1] < 0 || p > pos[i - 1])) pz('winText spells out the sort order')
    }
    if (a.kind === 'sort' && String(x.prompt).length < 40) pz(`sort prompt too thin to justify a unique order: "${x.prompt}"`)
    if (a.kind === 'quiz') x.questions.forEach((q: any, qi: number) => {
      if (q.options.some((o: string) => /^(all|both|none) of (the )?(above|these)/i.test(o))) pz(`Q${qi} uses all/none-of-the-above`)
    })
  }))
}

for (const [open, who] of bioOpen) if (who.length >= 4) add(0, 'openings', 'bio', `${who.length} bios continue "<name> ${open}…" (${who.slice(0, 8).join(' ')}${who.length > 8 ? ' …' : ''})`)
for (const [k, who] of stockCount) if (who.length >= 3) add(0, 'openings', 'bio', `${who.length} bios use stock phrase "${k}" (${who.slice(0, 8).join(' ')}${who.length > 8 ? ' …' : ''})`)

// ---------- report ----------
const by = new Map<string, Finding[]>()
for (const f of findings) by.set(f.cls, [...(by.get(f.cls) ?? []), f])
for (const cls of ['puzzles', 'names', 'secrets', 'banned', 'afterlife', 'spelling', 'placeholders', 'repetition', 'openings', 'misc', 'idioms']) {
  const fs = by.get(cls) ?? []
  console.log(`\n=== ${cls}: ${fs.length}`)
  if (cls === 'idioms' && !verbose) { console.log('  (dead end / dead bulb / grave focus … — harmless; --verbose to list)'); continue }
  for (const f of verbose ? fs : fs.slice(0, 60)) console.log(`  ${f.way ? 'way-' + pad(f.way) : '*'} ${f.where}: ${f.msg}`)
  if (!verbose && fs.length > 60) console.log(`  … ${fs.length - 60} more (--verbose)`)
}
console.log('\nSummary:', [...by].map(([c, f]) => `${c}=${f.length}`).join(' '))
