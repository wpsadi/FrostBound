/**
 * All AI for Frostbound (Vercel AI SDK, Responses API). Implementation lives in ./ai/*:
 *  core.ts     – model, safety preamble, timeouts, StoryContext
 *  memory.ts   – per-room memory of what THIS group did (solves, votes, chat, snowballs, NPC talks)
 *  npc.ts      – in-character NPC chat (streaming, gated knowledge/secrets, canned fallbacks)
 *  narrator.ts – chronicle chapters, quips, personalised cutscenes
 *  judges.ts   – hints, riddle/sketch/pitch judges
 */
export { model, aiEnabled, type StoryContext } from './ai/core'
export { emptyMemory, noteChat, noteHit, type AiMemory } from './ai/memory'
export { npcChat, knowledgeFor, secretDay, cannedNpcLine, fallbackSuggestions, openStations, forbiddenAnswers, NPC_META_SEP, type NpcReply, type NpcMeta } from './ai/npc'
export { chronicle, narratorQuip, narrateCutscene } from './ai/narrator'
export { activityHint, judgeRiddle, judgeTranslatedAnswer, judgeSketch, judgePitch, type Verdict } from './ai/judges'
