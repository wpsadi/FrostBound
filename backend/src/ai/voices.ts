/**
 * "Voices at the bonfire": villagers' opinions on each evening-vote option, plus the sentence that opens the
 * next morning for each choice. ONE model call per tale (all five votes at once), cached on disk by
 * game/consequences.ts — this module only talks to the model and validates what comes back.
 */
import { generateText, Output } from 'ai'
import { z } from 'zod'
import type { Way } from '../game/schema'
import { model, aiEnabled, SAFETY, withTimeout, deadline, clip } from './core'

const Raw = z.object({
  days: z.array(z.object({
    day: z.number(),
    options: z.array(z.object({
      optionId: z.string(),
      voices: z.array(z.object({ npcId: z.string(), line: z.string() })),
      morrow: z.string(),
    })),
  })),
})

export type AiVoiceDay = { day: number; options: { optionId: string; voices: { npcId: string; line: string }[]; morrow: string }[] }

/** effect kind per option id, so the "morrow" sentence matches what really happens next morning */
export type EffectHint = Record<string, string>

export async function villagerVoices(way: Way, effects: Record<number, EffectHint>): Promise<AiVoiceDay[] | null> {
  if (!aiEnabled()) return null
  const npcs = way.npcs.map((n) => `- ${n.id}: ${n.name}, ${n.title}${n.look.kind === 'animal' ? ` (an animal${n.look.species ? `, ${n.look.species}` : ''}: speaks in a few plain in-character words, never narrated actions)` : ''}. ${clip(n.personality, 110)} Speaks: ${clip(n.speechStyle, 110)} Met from day ${n.knowsFromDay}.`).join('\n')
  const votes = way.days.map((d) => `DAY ${d.day} (${d.locationName}) — "${clip(d.vote.question, 160)}"\n${d.vote.options.map((o) => `  [${o.id}] ${clip(o.label, 120)} → what happens: ${clip(o.outcome, 200)} (value ${o.meterDelta > 0 ? '+' : ''}${o.meterDelta}; next morning: ${effects[d.day]?.[o.id] ?? 'nothing special'})`).join('\n')}`).join('\n\n')
  const r = generateText({
    model: model(),
    output: Output.object({ schema: Raw }),
    system: `${SAFETY} You write tiny in-character villager opinions for a cosy co-op story game. Each evening the friends vote; before voting, each option shows what 1–2 villagers think of it.
Rules for each voice line:
- 6–18 words, in the villager's own voice and speech style. Never write stage directions, tone labels or actions in brackets or asterisks: only the words they say.
- Use villagers who would plausibly care (prefer anyone named in the option; otherwise someone met by that day). Vary speakers across options.
- HINT, never tell: the highest-value option gets a grounded, practical reason; weaker options get charm or enthusiasm with one small, noticeable worry; negative-value options sound fun but a little reckless. Never mention numbers, points, meters, "best", "wrong" or "correct", and never quote the outcome.
- Never spoil secrets or puzzle answers.
For each option also write "morrow": ONE sentence (max 26 words) describing how the NEXT morning begins differently because of that choice, consistent with the outcome and its "next morning" effect. Write it as narration continuing "Because you chose …, " (do not repeat that phrase; start lowercase).`,
    prompt: `TALE: "${way.title}" (${way.theme === 'dark' ? 'delicious-spooky, never gory' : 'cosy'}) in ${way.setting.name}.
VILLAGERS (use these exact ids):
${npcs}

VOTES:
${votes}

Return every day and every option id.`,
    maxOutputTokens: 4000,
    maxRetries: 1,
    abortSignal: deadline(60_000),
  }).then((x) => {
    const o = Raw.safeParse(x.output)
    return o.success ? o.data.days : null
  })
  return withTimeout(r, 61_000, null)
}
