import { streamText, type ModelMessage } from 'ai'
import type { Npc, Way } from '../game/schema'
import { model, aiEnabled, SAFETY, clip, userText, pick, hashStr, mentions, storyBrief, langDirective, type StoryContext } from './core'
import { stripStage, openSpan } from './stage'
import { allAnswerAlts } from '../i18n/ways'
import { ingest, groupDigest, solvesBy, npcThread, noteNpcExchange, snowballDigest, npcTalkDigest, joinNames, type AiMemory } from './memory'

// ---------------- persona ----------------
type Species = NonNullable<Npc['look']['species']>
const SPECIES: Record<Species, { voice: string; tics: string[]; closers: string[] }> = {
  cat: { voice: 'You are a CAT: aloof, superior, easily bored, secretly fond of the friends; you act as if every answer is a favour.', tics: ['*flicks tail lazily*', '*blinks slowly*', '*grooms a paw, unimpressed*'], closers: ['Now go away, a sunbeam needs me.', 'Bring a sardine next time.'] },
  dog: { voice: 'You are a DOG: eager, bouncy, easily distracted by smells and snacks, adores everyone, a bit of a goofball.', tics: ['*tail thumping*', '*bounces in a happy circle*', '*sniffs your mittens eagerly*'], closers: ['Can we play after? Please?', 'Good friends! Best friends!'] },
  fox: { voice: 'You are a FOX: sly, charming, loves riddles and half-truths, always looks a step ahead.', tics: ['*grins, ears swivelling*', '*circles once, sly as smoke*'], closers: ['Clever cubs find their own way.', 'Or did I say too much?'] },
  bird: { voice: 'You are a small BIRD: chirpy, gossipy, flits between topics, sees everything from the rooftops.', tics: ['*hops from foot to foot*', '*ruffles feathers*'], closers: ['Tweet that to nobody!', 'Must fly — busy, busy!'] },
  owl: { voice: 'You are an OWL: slow, wise, fond of long pauses and grand words, a touch pompous.', tics: ['*swivels head slowly*', '*hoo-hums thoughtfully*'], closers: ['Consider it… carefully.', 'Wisdom keeps; so will this.'] },
  penguin: { voice: 'You are a PENGUIN: formal, dignified, slightly clumsy, takes protocol very seriously.', tics: ['*waddles closer, very formal*', '*adjusts an invisible bow tie*'], closers: ['Proceed with decorum.', 'Do mind the ice.'] },
  deer: { voice: 'You are a DEER: gentle, shy, startles easily, notices quiet details in the forest.', tics: ['*ears flick nervously*', '*steps lightly closer*'], closers: ['Please… be gentle with the forest.', 'I should go. Maybe.'] },
  rodent: { voice: 'You are a small RODENT: twitchy, quick-talking, a hoarder of crumbs and secrets.', tics: ['*whiskers twitch*', '*clutches a crumb protectively*'], closers: ['Not a word to the owls!', 'Mine. The crumb, I mean.'] },
  rabbit: { voice: 'You are a RABBIT: jittery, fast-talking, worries a lot but is very brave in a pinch.', tics: ['*nose wiggles at top speed*', '*thumps a foot*'], closers: ['Hurry, hurry!', 'Oh, my whiskers.'] },
  bear: { voice: 'You are a BEAR: drowsy, slow, warm-hearted, thinks about honey and naps, surprisingly perceptive.', tics: ['*yawns enormously*', '*shuffles in the snow, slow and warm*'], closers: ['Now… a little nap.', 'Mmm. Honey would help.'] },
  seal: { voice: 'You are a SEAL: playful, splashy, loves applause and fish, irrepressibly cheerful.', tics: ['*flops happily*', '*barks a cheerful bark*'], closers: ['Arf! Applause, please!', 'Fish later? Fish later.'] },
  hoofed: { voice: 'You are a hoofed beast (goat/reindeer/pony kin): stubborn, steady, blunt, fond of a good stomp.', tics: ['*stamps a hoof*', '*snorts a cloud of breath*'], closers: ['Hmph. That is all.', 'Now, about those carrots…'] },
  marten: { voice: 'You are a MARTEN: quick, nosy, light-pawed, collects shiny things, can’t resist a mystery.', tics: ['*darts round your boots*', '*peeks out from behind a log*'], closers: ['Shiny things know secrets.', 'Catch me if you can!'] },
}
const KIND: Record<Exclude<Npc['look']['kind'], 'animal'>, { voice: string; tics: string[]; closers: string[] }> = {
  human: { voice: '', tics: ['*taps their chin*', '*leans in, voice low*', '*laughs into a mitten*'], closers: ['Stay warm out there.', 'Off you go, then!'] },
  elf: { voice: 'You are an elf: nimble, precise, proud of craftsmanship, a little mischievous.', tics: ['*jingles a tiny bell*', '*polishes a button busily*'], closers: ['Back to the workbench!', 'Tidy minds solve tidy mysteries.'] },
  snowman: { voice: 'You are a living snowman: cheerful, a bit anxious about warm weather, loves cold puns.', tics: ['*a little snow drifts off their brim*', '*creaks a frosty smile*'], closers: ['Stay frosty!', 'And keep the cocoa away from me.'] },
  spirit: { voice: 'You are a winter spirit: wistful, poetic, speaks in soft imagery, never quite answers directly.', tics: ['*flickers like a candle*', '*shimmers in the cold air*'], closers: ['The frost remembers.', 'Listen to the snow.'] },
  automaton: { voice: 'You are a clockwork automaton: precise, literal, occasionally glitches into ticks and whirrs, earnestly kind.', tics: ['*whirr… click*', '*gears tick politely*'], closers: ['End of transmission. Tick.', 'Calculations: hopeful.'] },
}
function persona(npc: Npc) {
  if (npc.look.kind === 'animal') return SPECIES[npc.look.species ?? 'fox'] ?? SPECIES.fox
  return KIND[npc.look.kind] ?? KIND.human
}

// ---------------- what they may say ----------------
const sentences = (s: string) => (s.match(/[^.!?]+[.!?]+["”’)]*|[^.!?]+$/g) ?? [s]).map((x) => x.trim()).filter(Boolean)

/** Knowledge unlocks a sentence at a time from `knowsFromDay` through day 5. */
export function knowledgeFor(npc: Npc, day: number): { known: string; withheld: boolean } {
  const parts = sentences(npc.knowledge)
  if (day < npc.knowsFromDay || !parts.length) return { known: '', withheld: parts.length > 0 }
  const span = Math.max(1, 6 - npc.knowsFromDay)
  const n = Math.min(parts.length, Math.ceil((parts.length * (day - npc.knowsFromDay + 1)) / span))
  return { known: parts.slice(0, n).join(' '), withheld: n < parts.length }
}

const HONORIFICS = /^(mr|mrs|ms|mx|dr|old|young|little|big|sir|dame|madam|master|miss|the|aunt|uncle|grandma|grandpa|granny|captain|professor|mayor)\.?$/i
const nameTokens = (name: string) => name.split(/[\s’']+/).map((t) => t.replace(/[^\p{L}\p{N}-]/gu, '')).filter((t) => t.length >= 3 && !HONORIFICS.test(t))

/** The day the story itself brings this NPC's secret into the open (first clue/twist naming them from day 3 on). */
export function secretDay(way: Way, npc: Npc): number {
  const toks = nameTokens(npc.name)
  for (const d of way.days) {
    if (d.day < Math.max(3, npc.knowsFromDay)) continue
    if (toks.some((t) => mentions(`${d.clue} ${d.twist}`, t))) return d.day
  }
  return npc.isSuspect ? 5 : 4
}
function secretOut(ctx: StoryContext, npc: Npc) {
  const sd = secretDay(ctx.way, npc)
  if (ctx.status === 'finished') return true
  return ctx.day > sd || (ctx.day === sd && ['twist', 'finale', 'done'].includes(ctx.phase ?? ''))
}

// ---------------- today's stations (public info only — never `data`, which holds answers) ----------------
type Activity = Way['days'][number]['activities'][number]
export type OpenStation = { id: string; title: string; kind: Activity['kind']; why: string; how: string }

/** Today's stations the group has NOT solved yet. Only public, player-facing text — station `data` (answers) never leaves here. */
export function openStations(ctx: StoryContext, mem?: AiMemory): OpenStation[] {
  const d = ctx.way.days[ctx.day - 1]
  if (!d || ctx.status === 'finished') return []
  const solvedTitles = new Set((mem?.moments ?? []).filter((m) => m.k === 'solve' && m.d === ctx.day).map((m) => m.t.replace(/ \(with the Oracle’s help\)$/, '')))
  return d.activities
    .filter((a) => (ctx.solved ? !ctx.solved.includes(a.id) : !solvedTitles.has(a.title)))
    .map((a) => ({ id: a.id, title: a.title, kind: a.kind, why: clip(a.why || a.story, 180), how: clip(a.instructions, 200) }))
}

/** Answer strings that must never appear in an NPC reply (riddle answers, cipher plaintexts of unsolved stations). */
export function forbiddenAnswers(way: Way, solved: string[] = []): string[] {
  const out = new Set<string>()
  for (const d of way.days) for (const a of d.activities) {
    if (solved.includes(a.id)) continue
    if (a.kind === 'riddle') { out.add(a.data.answer); for (const x of a.data.accept ?? []) out.add(x) }
    if (a.kind === 'cipher') out.add(a.data.plaintext)
  }
  return [...out].map((x) => x.trim()).filter((x) => x.replace(/[^\p{L}\p{N}]/gu, '').length >= 4)
}
const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
function redactor(answers: string[]) {
  if (!answers.length) return { re: null as RegExp | null, max: 0 }
  const alts = answers.sort((a, b) => b.length - a.length).map((a) => esc(a).replace(/\s+/g, '\\s+'))
  return { re: new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts.join('|')})(?![\\p{L}\\p{N}])`, 'giu'), max: Math.max(...answers.map((a) => a.length)) }
}
const HUSH = 'Mmph — not telling!'

/** Spoiler-free nudges per station kind (canned hints when the AI is off or slow). */
const KIND_TIP: Record<Activity['kind'], string> = {
  cipher: 'look at the shape of the scrambled words before their meaning — short words give the game away',
  riddle: 'say the riddle out loud together; the obvious answer is usually hiding in plain sight',
  sequence: 'one of you watches, one of you counts — then swap',
  rhythm: 'tap your foot first and only then the beat',
  hidden: 'split the room in halves and sweep it like a lighthouse',
  match: 'start with the strangest pair; the easy ones sort themselves out after',
  sort: 'find the very first and the very last first, the middle falls into place',
  catch: 'stay in the middle and let the good things come to you',
  dig: 'the numbers whisper how close trouble is — trust them',
  route: 'trace it backwards from the end',
  quiz: 'argue about it! Whoever explains best usually has it right',
  fib: 'listen for the one statement that is just a little too tidy',
  sketch: 'draw the big shapes first, then one detail nobody could miss',
  pitch: 'speak from the heart and mention what the story cares about',
  count: 'count in pairs and keep an eye out for the decoys',
  mix: 'think about what this story would want in the pot, not what tastes nice',
  maze: 'keep one paw on the same wall and never let go',
  spell: 'draw each rune slowly and truly, one at a time, and let the statue answer before the next',
}
const HINTY = /\b(hint|help|stuck|tip|tips|clue|how do|how to|what should|where should|station|puzzle|solve|advice|nudge)\b/i

// ---------------- canned fallbacks (persona + way file kept) ----------------
/** The NPC's sample line from the way file, when `speechStyle` is a quotation. */
const sampleLine = (npc: Npc) => {
  const m = npc.speechStyle.match(/^\s*[“"](.+?)[”"]\s*$/)
  return m ? m[1]! : ''
}

export function cannedNpcLine(ctx: StoryContext, npc: Npc, asker: string, message: string, mem?: AiMemory): string {
  const p = persona(npc)
  const seed = `${npc.id}|${asker}|${message}|${ctx.day}`
  const loc = ctx.way.days[ctx.day - 1]?.locationName ?? 'the village'
  const open = openStations(ctx, mem)
  const closer = pick(p.closers, seed + 'c')
  const sample = sampleLine(npc)
  if (HINTY.test(message) && open.length) {
    const st = pick(open, seed + 's')
    const lead = pick([`Stuck on “${st.title}”, ${asker}?`, `Ah, “${st.title}”. I watched someone fret over it this morning.`, `“${st.title}”, is it? Listen close, ${asker}.`], seed + 'h')
    return `${lead} My advice: ${KIND_TIP[st.kind]}. ${closer}`.replace(/\s+/g, ' ').trim()
  }
  const mine = mem ? solvesBy(mem, asker).at(-1) : undefined
  const anySolve = mem?.moments.filter((m) => m.k === 'solve').at(-1)
  const sb = mem ? snowballDigest(mem, 1) : ''
  const lines = [
    `Hmm, ${asker}… something about ${loc} has been nagging at me all day. Have you looked there properly?`,
    mine ? `You're the one who cracked "${mine.t}", aren't you, ${asker}? Then you already know where to look next.` : `Keep at it, ${asker} — you lot are closer than you think.`,
    anySolve ? `I heard ${joinNames(anySolve.who ?? [])} sorted out "${anySolve.t}". Splendid! Now, ${asker}, what did you notice there?` : `Shh, ${asker} — not here. Too many ears. Try ${loc}.`,
    sb ? `I saw that snowball fight — ${sb}! Focus, ${asker}: ${loc} won't search itself.` : `Not now, ${asker}, the snow is listening. Ask me again by ${loc}.`,
    npc.wants ? `Between us, ${asker}? ${clip(npc.wants, 140)} Silly, I know.` : `Ask me again in a moment, ${asker} — my thoughts have frozen solid.`,
  ]
  return `${sample && hashStr(seed) % 3 === 0 ? `“${sample}” ` : ''}${pick(lines, seed)} ${closer}`.replace(/\s+/g, ' ').trim()
}

/** 2–3 tappable things the player might say next (used when the model gives none). */
export function fallbackSuggestions(ctx: StoryContext, npc: Npc, asker: string, mem?: AiMemory, avoid: string[] = [], reply = ''): string[] {
  const seed = `${npc.id}|${asker}|${ctx.day}|${avoid.length}`
  const all = openStations(ctx, mem)
  const fresh = all.filter((s) => !reply.includes(s.title))
  const open = fresh.length ? fresh : all
  const loc = ctx.way.days[ctx.day - 1]?.locationName ?? 'the village'
  const other = ctx.way.npcs.filter((n) => n.id !== npc.id)
  const said = new Set(avoid.map((a) => a.toLowerCase()))
  const pool = [
    open.length ? `Any tips for “${pick(open, seed).title}”?` : `What happens next?`,
    `What do you know about ${loc}?`,
    other.length ? `What do you think of ${pick(other, seed + 'o').name}?` : 'Who should we talk to next?',
    mem && Object.keys(mem.hits).length ? 'Did you see our snowball fight?' : 'Have you noticed anything strange?',
    npc.wants ? 'What do you want for Christmas?' : 'What did you see last night?',
    'Are you hiding something?',
  ].filter((x) => !said.has(x.toLowerCase()))
  const first = pool.shift()!
  const rest = pool.sort((a, b) => hashStr(seed + a) - hashStr(seed + b))
  return [first, ...rest.slice(0, 2)]
}

function cleanSuggestions(raw: string): string[] {
  return raw.split(/\s*\|\s*|\n+/).map((x) => stripStage(x.replace(/^\s*(?:[-*•\d.)]+\s*)?/, '')).replace(/^["“']|["”']$/g, '').trim())
    .filter((x) => x.length >= 3 && x.length <= 70 && !/@@/.test(x)).slice(0, 3)
}

// ---------------- prompt ----------------
function voteDigest(ctx: StoryContext) {
  const out: string[] = []
  for (const [d, byUser] of Object.entries(ctx.votes ?? {})) {
    const byOpt = new Map<string, string[]>()
    for (const [u, o] of Object.entries(byUser)) byOpt.set(o, [...(byOpt.get(o) ?? []), u])
    if (byOpt.size) out.push(`day ${d}: ${[...byOpt].map(([o, us]) => `${joinNames(us)} voted “${clip(o, 50)}”`).join('; ')}`)
  }
  return out.slice(-3).join(' | ')
}

function npcSystem(ctx: StoryContext, npc: Npc, asker: string, mem: AiMemory) {
  const p = persona(npc)
  const { known, withheld } = knowledgeFor(npc, ctx.day)
  const out = secretOut(ctx, npc)
  const th = npcThread(mem, npc.id)
  const others = ctx.members.filter((m) => m !== asker)
  const mySolves = solvesBy(mem, asker).map((m) => `"${m.t}" (day ${m.d})`)
  const friendSolves = mem.moments.filter((m) => m.k === 'solve' && !m.who?.includes(asker)).slice(-4).map((m) => `${joinNames(m.who ?? [])}: "${m.t}"`)
  const earlier = th.recent.slice(-4).map((e) => `day ${e.d}, ${e.u} asked “${clip(e.q, 90)}” → you said “${clip(e.a, 110)}”`)
  const askBack = th.n % 3 === 1
  const role = ctx.roles?.[asker]
  const names = Object.fromEntries(ctx.way.npcs.filter((n) => n.id !== npc.id).map((n) => [n.id, n.name]))
  const overheard = npcTalkDigest({ ...mem, npc: Object.fromEntries(Object.entries(mem.npc).filter(([id]) => id !== npc.id)) }, names, undefined, 3)
  const votes = voteDigest(ctx)
  const open = openStations(ctx, mem)
  const sample = sampleLine(npc)
  return `${SAFETY}
You are ${npc.name}, ${npc.title}, a character in a collaborative Christmas mystery game. ${p.voice}
PERSONALITY: ${clip(npc.personality, 300)}
SPEECH STYLE: ${clip(npc.speechStyle, 200)}${sample ? ' (that is a real sample of how you talk — match its rhythm and word choice, do not repeat it verbatim)' : ''}
SPEAK ONLY THE WORDS: never write stage directions, tone labels or actions in brackets or asterisks (no *flicks tail*, no (softly), no [whispering]); let your word choice, rhythm and punctuation carry the personality.${npc.wants ? `\nWHAT YOU WANT THIS CHRISTMAS: ${clip(npc.wants, 160)}` : ''}
${storyBrief(ctx, { compact: true })}
WHAT YOU KNOW (share it a little at a time, wrapped in personality): ${known || 'Nothing specific yet — only village gossip and a feeling that something is off. Drop one vague, intriguing hint.'}${withheld ? '\n(You will remember more on later days; if pressed, say something like "ask me tomorrow" in character.)' : ''}
YOUR SECRET: ${clip(npc.secret, 260)}
SECRET RULE: ${out ? 'The story has brought this into the open — if asked, you may sheepishly admit it.' : 'NEVER state or confirm it. You may only betray it sideways (a nervous habit, a too-quick change of subject, a blush).'}
WHAT THIS GROUP HAS DONE (real events — reference one naturally when it fits; never invent other achievements):
${groupDigest(mem, { maxChars: 600 }) || 'They have only just arrived.'}${votes ? `\nHOW THEY VOTED: ${votes}` : ''}
${asker.toUpperCase()} (asking now${role ? `, ${role}` : ''}) solved: ${mySolves.join(', ') || 'nothing yet'}. Friends' recent solves: ${friendSolves.join('; ') || 'none yet'}.
OTHER FRIENDS IN THE ROOM: ${others.join(', ') || 'none — ' + asker + ' is on their own'}.
YOUR EARLIER TALKS WITH THIS GROUP: ${th.summary ? clip(th.summary, 400) + ' ' : ''}${earlier.join(' | ') || 'none — this is the first time they talk to you.'}${overheard ? `\nVILLAGE GOSSIP YOU OVERHEARD (other villagers talking with this group; you may tease about it): ${overheard}` : ''}
TODAY'S STATIONS STILL UNSOLVED: ${open.length ? open.map((s) => `“${s.title}” (${s.kind}) — ${s.why} How it works: ${s.how}`).join(' || ') : 'none — all solved today; congratulate them.'}
HINTS: If ${asker} asks for help, a hint or what to do, pick ONE unsolved station above and give a gentle, spoiler-free nudge about HOW to approach it (where to look, a way to split the work, what kind of thinking helps), in your own voice. You do not know any station's answer and must never guess or state one.
RULES: Stay fully in character. Reply in 1–3 short sentences (max 55 words). Playful and vivid; use ${asker}'s name. If someone asked you the same thing before, say so ("${others[0] ?? 'your friend'} already asked me that…"). Never spoil puzzle answers or future days; point toward today's place and clues. Off-topic? steer back to the mystery in character. At most one emoji. ${askBack ? `End with one short, curious question back to ${asker}.` : 'Do not end with a question this time.'}
FORMAT: After your reply write a new line starting with @@ followed by 3 short things ${asker} might say to you next, separated by " | " (each max 8 words, in ${asker}'s voice, plain text${ctx.lang && ctx.lang !== 'en' ? `, in the same language and script as your reply` : ''}). Make them specific to this conversation: one digs into what you just said, one asks for a hint about an unsolved station (if any), one is playful or about your personality. Example: @@What did the lantern look like? | Any tips for the sleigh puzzle? | Do you ever nap?${langDirective(ctx.lang)}${ctx.lang && ctx.lang !== 'en' ? `
You still play the same character with the same quirks — only the language changes.` : ''}`
}

// ---------------- streaming with timeouts + fallback ----------------
const FIRST_TOKEN_MS = 8_000
const IDLE_MS = 8_000
const TOTAL_MS = 22_000
const TIMEOUT = Symbol('timeout')
const raceTimeout = <T>(p: Promise<T>, ms: number) => {
  let t: ReturnType<typeof setTimeout> | undefined
  return Promise.race([p, new Promise<typeof TIMEOUT>((r) => { t = setTimeout(() => r(TIMEOUT), ms) })]).finally(() => clearTimeout(t))
}

/** Separates the spoken reply from the trailing metadata frame in the streamed body. */
export const NPC_META_SEP = '\u001e'
export type NpcMeta = { suggest: string[]; canned: boolean }

export type NpcReply = {
  /** Same shape index.ts already uses on a streamText result. */
  toTextStreamResponse(init?: ResponseInit): Response
  /** Resolves to the full reply (also when it was a canned fallback). */
  text: Promise<string>
}

/**
 * Streams an in-character reply. Never throws and never yields an empty body:
 * on error / slow first token (~8 s) / stall it finishes with a canned in-persona line.
 *
 * Body: the reply text (streamed), then `\u001e` + JSON `NpcMeta` ({ suggest: 2–3 tappable follow-ups }).
 * Answers of unsolved stations are redacted from the stream as a last line of defence.
 */
export function npcChat(ctx: StoryContext, npc: Npc, asker: string, message: string, history: ModelMessage[]): NpcReply {
  const mem = ingest(ctx)
  const msg = userText(message, 400)
  let resolveText!: (s: string) => void
  const text = new Promise<string>((r) => { resolveText = r })
  const enc = new TextEncoder()
  const ac = new AbortController()
  // translated / transliterated answers (Hindi, Hinglish) are spoilers too
  const { re, max } = redactor([...forbiddenAnswers(ctx.way, ctx.solved ?? []), ...(ctx.lang && ctx.lang !== 'en' ? allAnswerAlts(ctx.way, ctx.solved ?? []).filter((x) => x.replace(/[^\p{L}\p{N}]/gu, '').length >= 4) : [])])
  const redact = (s: string) => (re ? s.replace(re, HUSH) : s)
  const hold = Math.max(2, max + 1)

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let raw = '' // everything the model wrote
      let said = '' // what was actually sent (redacted)
      let consumed = 0 // chars of the visible part already handled
      let canned = false
      const push = (s: string) => { if (!s) return; said += s; try { controller.enqueue(enc.encode(s)) } catch { /* client went away */ } }
      /** drop stage directions from a piece of the reply; the pieces are joined with clean spacing */
      const clean = (chunk: string, final = false) => {
        let c = stripStage(chunk, { raw: true, partial: final })
        if (!said.trim()) c = c.replace(/^[\s,;:—–-]+/, '')
        else if (/\s$/.test(said)) c = c.trimStart()
        return c
      }
      const visible = () => { const i = raw.indexOf('@@'); return i >= 0 ? raw.slice(0, i) : raw }
      /** Send the safe part of the visible reply; with `final`, everything. Cuts at whitespace outside any answer match. */
      const flush = (final: boolean) => {
        const v = visible()
        const pending = v.slice(consumed)
        let cut = final ? pending.length : pending.length - hold
        if (cut <= 0) return
        if (!final) {
          const ws = pending.lastIndexOf(' ', cut)
          if (ws <= 0) return
          cut = ws
          const open = openSpan(pending.slice(0, cut)) // a *direction* still being written: wait for its closer
          if (open >= 0) { cut = open; if (cut <= 0) return }
          if (re) for (const m of pending.matchAll(re)) if (m.index! < cut && m.index! + m[0].length > cut) cut = m.index! + m[0].length
        }
        const chunk = pending.slice(0, cut)
        consumed += cut
        push(redact(clean(final ? chunk.trimEnd() : chunk, final)))
      }
      const total = setTimeout(() => ac.abort(), TOTAL_MS)
      try {
        if (aiEnabled()) {
          const hist = (history ?? []).slice(-6).map((m) => ({ role: m.role, content: typeof m.content === 'string' ? clip(m.content.split(NPC_META_SEP)[0], 300) : '' }) as ModelMessage).filter((m) => m.content)
          const result = streamText({
            model: model(),
            system: npcSystem(ctx, npc, asker, mem),
            messages: [...hist, { role: 'user', content: `${asker}: ${msg}` }],
            maxOutputTokens: 500,
            maxRetries: 1,
            abortSignal: ac.signal,
            onError: () => {},
          })
          const it = result.textStream[Symbol.asyncIterator]()
          while (true) {
            const next = await raceTimeout(it.next(), raw ? IDLE_MS : FIRST_TOKEN_MS)
            if (next === TIMEOUT) { ac.abort(); break }
            if (next.done) break
            raw += next.value
            flush(false)
          }
        }
      } catch { /* fall through to fallback */ }
      clearTimeout(total)
      flush(true)
      let reply = said.trimEnd()
      if (!reply.trim()) {
        canned = true
        reply = cannedNpcLine(ctx, npc, asker, msg, mem)
        push(reply)
      } else if (ac.signal.aborted && !/[.!?…”"*)]\s*$/.test(reply)) {
        push('…')
        reply += '…'
      }
      const tail = raw.includes('@@') ? raw.slice(raw.indexOf('@@') + 2) : ''
      const asked = [msg, ...npcThread(mem, npc.id).recent.map((e) => e.q)]
      let suggest = canned ? [] : cleanSuggestions(redact(tail)).filter((x) => !x.includes(HUSH))
      if (suggest.length < 2) suggest = fallbackSuggestions(ctx, npc, asker, mem, asked, reply)
      try { controller.enqueue(enc.encode(NPC_META_SEP + JSON.stringify({ suggest, canned } satisfies NpcMeta))) } catch { /* client went away */ }
      try { controller.close() } catch { /* client went away */ }
      try { noteNpcExchange(mem, npc.id, npc.name, { d: ctx.day, u: asker, q: msg, a: reply }) } catch { /* ignore */ }
      resolveText(reply)
    },
    cancel() { ac.abort() },
  })

  return {
    text,
    toTextStreamResponse(init?: ResponseInit) {
      const headers = new Headers(init?.headers)
      if (!headers.has('Content-Type')) headers.set('Content-Type', 'text/plain; charset=utf-8')
      return new Response(stream, { status: init?.status ?? 200, headers })
    },
  }
}
