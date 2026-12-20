import { generateText, Output } from 'ai'
import { z } from 'zod'
import { model, aiEnabled, SAFETY, withTimeout, deadline, clip, mentions, pick, storyBrief, langDirective, type StoryContext } from './core'
import { stripStage } from './stage'
import { ingest, groupDigest, chatDigest, npcTalkDigest, snowballDigest, leastMentioned, recordMentions, joinNames, type AiMemory } from './memory'

const npcNames = (ctx: StoryContext) => Object.fromEntries(ctx.way.npcs.map((n) => [n.id, n.name]))

function votesLine(ctx: StoryContext, day: number) {
  const v = ctx.votes?.[String(day)]
  if (!v || !Object.keys(v).length) return ''
  const by = new Map<string, string[]>()
  for (const [u, label] of Object.entries(v)) by.set(label, [...(by.get(label) ?? []), u])
  return [...by.entries()].map(([label, us]) => `${joinNames(us)} voted “${clip(label, 60)}”`).join('; ')
}

/** Everything concrete the narrator can use for one day. */
function dayMaterial(ctx: StoryContext, mem: AiMemory, day: number) {
  const parts = [
    `WHAT THE FRIENDS DID TODAY: ${groupDigest(mem, { onlyDay: day, maxChars: 700 }) || 'they bravely muddled through'}`,
  ]
  const votes = votesLine(ctx, day)
  if (votes) parts.push(`HOW EACH FRIEND VOTED: ${votes}`)
  const talks = npcTalkDigest(mem, npcNames(ctx), day, 3)
  if (talks) parts.push(`CONVERSATIONS WITH VILLAGERS: ${talks}`)
  const chat = chatDigest(mem, 3, day)
  if (chat) parts.push(`THINGS THE FRIENDS SAID (quote at most one, briefly): ${chat}`)
  const sb = snowballDigest(mem, 2)
  if (sb) parts.push(`SNOWBALL FIGHT SO FAR: ${sb}`)
  return parts.join('\n')
}

// ---------------- Chronicle ----------------
const Chapter = z.object({
  chapter: z.string().describe('the storybook chapter, 110–160 words, plain prose'),
  storySoFar: z.string().describe('updated running memory of the whole adventure so far, max 70 words, naming who did what'),
})

function fallbackChapter(ctx: StoryContext, mem: AiMemory, extra: { clue: string; twist: string; voteOutcome: string; final?: string }) {
  const d = ctx.way.days[ctx.day - 1]!
  const solves = mem.moments.filter((m) => m.k === 'solve' && m.d === ctx.day)
  const solveLine = solves.length ? solves.map((m) => `${joinNames(m.who ?? [])} cracked “${m.t}”`).join(', ') + '.' : ''
  const sb = snowballDigest(mem, 1)
  if (extra.final) return `And so it ended. ${solveLine} ${clip(extra.final, 400)}`.replace(/\s+/g, ' ').trim()
  return `Day ${ctx.day} — ${d.title}. ${clip(d.event, 260)} ${solveLine} ${sb ? `(Somewhere in between, ${sb}.)` : ''} ${extra.clue} ${extra.voteOutcome} ${extra.twist}`.replace(/\s+/g, ' ').trim()
}

/** Ensure every member gets named at least once across the chapters: patch the last ones if needed. */
function patchMissing(ctx: StoryContext, mem: AiMemory, text: string, mustInclude: string[], isLast: boolean) {
  if (!isLast) return text
  const missing = mustInclude.filter((m) => !mentions(text, m))
  if (!missing.length) return text
  const tails = [
    `And let it be written that ${joinNames(missing)} ${missing.length > 1 ? 'were' : 'was'} there for every step, mittens and all.`,
    `The storybook would be incomplete without ${joinNames(missing)}, whose quiet courage kept the lanterns lit.`,
  ]
  return `${text} ${pick(tails, ctx.way.title + missing.join())}`
}

export async function chronicle(ctx: StoryContext, extra: { clue: string; twist: string; voteOutcome: string; final?: string }): Promise<string> {
  const mem = ingest(ctx)
  const isLast = Boolean(extra.final) || ctx.day >= 5
  const unnamed = leastMentioned(mem, ctx.members)
  // small groups: everyone, every chapter; bigger groups: whoever hasn't had their moment yet (all of them in the last chapters)
  const mustName = ctx.members.length <= 4 ? ctx.members : isLast ? unnamed.length ? unnamed : ctx.members.slice(0, 3) : unnamed.slice(0, 3)
  const fb = fallbackChapter(ctx, mem, extra)
  const finish = (text: string, story?: string) => {
    const out = patchMissing(ctx, mem, text, isLast ? ctx.members.filter((m) => !(mem.mentioned[m] ?? 0)) : [], isLast)
    recordMentions(mem, ctx.members, out)
    if (story) mem.story = clip(story, 600)
    else mem.story = clip(`${mem.story} Day ${ctx.day}: ${groupDigest(mem, { onlyDay: ctx.day, maxChars: 200 })}`, 600)
    return out
  }
  if (!aiEnabled()) return finish(fb)

  const d = ctx.way.days[ctx.day - 1]!
  const r = generateText({
    model: model(),
    output: Output.object({ schema: Chapter }),
    system: `${SAFETY} You are the storybook narrator of a five-day Christmas adventure among friends. Write ${extra.final ? 'the closing chapter' : `the chapter for Day ${ctx.day}`} in warm, witty, cinematic prose (110–160 words) like a cosy children's novel for grown-ups${ctx.way.theme === 'dark' ? ', with a delicious shiver of gentle spookiness' : ''}.
- Name the friends and credit what they really did. Pick the 2–3 most vivid real moments (who solved which station, a split vote, a chat line, the snowball fight) and dramatise them — do NOT recite every event like a list. Concrete beats generic. Never invent achievements.
- Hard limit: 160 words.
- Weave in one callback to an earlier day from STORY SO FAR when there is one.
- Use they/them for friends when a pronoun is needed.
- ${extra.final ? 'End on a warm, glowing final image.' : 'End with a single-line cliffhanger built from the twist.'}
- No headings, no lists.
Also return storySoFar: the updated running memory of the whole adventure (max 70 words, names + concrete deeds).`,
    prompt: `${storyBrief(ctx, { compact: true })}
TODAY'S SCENE: ${clip(d.event, 300)}
STORY SO FAR (earlier chapters): ${mem.story || '(this is the first chapter)'}
${dayMaterial(ctx, mem, ctx.day)}
CLUE REVEALED: ${clip(extra.clue, 240)}
${extra.voteOutcome ? `GROUP VOTE OUTCOME: ${clip(extra.voteOutcome, 240)}` : ''}
${extra.twist ? `TWIST: ${clip(extra.twist, 260)}` : ''}
${extra.final ? `FINALE: ${clip(extra.final, 500)}` : ''}
MUST NAME IN THIS CHAPTER: ${mustName.join(', ') || 'the friends'}`,
    maxOutputTokens: 1400,
    maxRetries: 1,
    abortSignal: deadline(35_000),
  }).then((x) => {
    const o = Chapter.safeParse(x.output)
    if (!o.success || o.data.chapter.trim().length < 40) return null
    return o.data
  })
  const res = await withTimeout(r, 36_000, null)
  return res ? finish(stripStage(res.chapter.trim()), res.storySoFar) : finish(fb)
}

// ---------------- Reactive quips ----------------
/** Short reactive narrator line for the room feed (e.g. after a success). */
export async function narratorQuip(ctx: StoryContext, event: string): Promise<string | null> {
  if (!aiEnabled()) return null
  const mem = ingest(ctx)
  const callback = groupDigest(mem, { maxChars: 350 })
  const sb = snowballDigest(mem, 1)
  const r = generateText({
    model: model(),
    system: `${SAFETY} You are a playful omniscient narrator whispering ONE short line (max 22 words) reacting to what just happened, in the mood of the story. Name the player(s) involved. If it fits, make a tiny callback to something they did earlier (an earlier solve, the snowball fight). No quotes around it, no hashtags.${langDirective(ctx.lang)}`,
    prompt: `${storyBrief(ctx, { compact: true })}
EARLIER: ${callback || 'nothing yet'}${sb ? `\nSNOWBALLS: ${sb}` : ''}
JUST HAPPENED: ${clip(event, 300)}`,
    maxOutputTokens: 300,
    maxRetries: 0,
    abortSignal: deadline(10_000),
  }).then((x) => clip(stripStage(x.text).replace(/^["“]|["”]$/g, ''), 200) || null)
  return withTimeout(r, 10_500, null)
}

// ---------------- Cutscenes (new; rooms.ts may call these) ----------------
/**
 * Personalised narration for a cutscene, built on the authored `base` text.
 * kind: 'dawn' (day intro), 'twist' (after the vote), 'finale'. Falls back to `base` (never throws).
 */
export async function narrateCutscene(ctx: StoryContext, kind: 'dawn' | 'twist' | 'finale', base: string, timeoutMs = 7_000): Promise<string> {
  if (!aiEnabled()) return base
  const mem = ingest(ctx)
  const history = groupDigest(mem, { maxChars: 500 })
  if (!history && !mem.story && kind === 'dawn') return base // nothing personal to add yet
  const unnamed = leastMentioned(mem, ctx.members).slice(0, 2)
  const r = generateText({
    model: model(),
    system: `${SAFETY} You are the narrator of a cosy five-day Christmas adventure. Rewrite the cutscene text below so it feels personal to THIS group: keep every story fact, place and clue from it, and add ONE concrete callback naming a friend and something they really did (from the events). ${unnamed.length ? `Prefer naming ${joinNames(unnamed)}.` : ''} 2–4 sentences, max 80 words, plain prose, no headings.${langDirective(ctx.lang)}`,
    prompt: `${storyBrief(ctx, { compact: true })}
STORY SO FAR: ${mem.story || '(start)'}
REAL EVENTS: ${history || 'none yet'}
${kind === 'dawn' ? 'DAY INTRO' : kind === 'twist' ? 'TWIST SCENE' : 'FINALE SCENE'} TEXT TO PERSONALISE:
${clip(base, 700)}`,
    maxOutputTokens: 500,
    maxRetries: 0,
    abortSignal: deadline(timeoutMs),
  }).then((x) => {
    // authored sound words in the base text (*whuff*) are story, not stage directions: keep those, strip the rest
    const keep = base.match(/\*[^*\n]{1,20}\*/g) ?? []
    let t = x.text.trim()
    keep.forEach((k, i) => { t = t.split(k).join(`\u0001${i}\u0001`) })
    t = stripStage(t).replace(/\u0001(\d+)\u0001/g, (_, i) => keep[Number(i)]!)
    return t.length >= 30 ? t : base
  })
  return withTimeout(r, timeoutMs + 300, base)
}
