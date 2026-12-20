/**
 * The villager buddy: solo play without the empty chairs (wave-7 review #12).
 *
 * One of the tale's friendliest villagers (a non-suspect who knows things early, with the warmest personality)
 * befriends a solo player on Day 1. It walks at a polite distance (front end: world2d/life.ts BuddyWalk),
 * says one short line at stations, cheers solves, and at the bonfire lights its own lantern with a one-line
 * reason. Its ballot lives in votes[day][buddyKey(name)] and weighs BUDDY_VOTE_WEIGHT: it breaks a tie at most,
 * never outvotes a human. It appears in the storybook as a friend.
 *
 * Steps aside (and says goodbye) when the player pairs an AI pet, or a friend joins: then the chair is filled.
 * Comes back if the pet leaves and the player is alone again.
 *
 * Pure helpers only (no runtime imports of rooms.ts): rooms.ts owns the state, the bus and the hooks.
 */
import type { Way, Npc } from './schema'
import type { BuddyPublic, VoteVoice } from './protocol'
import { hashStr } from './rng'

export type BuddyStored = {
  npcId: string
  name: string
  title: string
  on: boolean
  why: 'pet' | 'friends' | null
  /** the Day-1 (or late) hello was said */
  greeted: boolean
  /** days it walked with the player (for the storybook) */
  days: number[]
  /** last line (ms), last AI line (ms), AI lines today */
  last: number
  lastAi: number
  ai: { day: number; n: number }
  /** station comments already made ("day:activityId") */
  seen: string[]
  /** last encouragement after a miss (ms) */
  lastChin: number
}

export const BUDDY_SUFFIX = ' (village friend)'
export const buddyKey = (name: string) => `${name}${BUDDY_SUFFIX}`
export const isBuddyKey = (k: string) => k.endsWith(BUDDY_SUFFIX)
/** a buddy ballot counts this much: below the host's 0.5 tie-break, far below one human */
export const BUDDY_VOTE_WEIGHT = 0.25
/** quiet time between two lines; AI lines: one per AI_GAP_MS, AI_PER_DAY a day */
export const SAY_GAP_MS = 6_000
const AI_GAP_MS = 150_000
const AI_PER_DAY = 4

const WARM = /\b(warm|kind|gentle|cheer|friendly|cosy|cozy|sweet|generous|motherly|fatherly|grandmotherly|helpful|loyal|chatty|jolly|merry|bubbly|caring|sunny|soft[- ]hearted|good[- ]natured|affectionate|eager|loves? (company|visitors|people))/gi
const COLD = /\b(grump|gruff|stern|suspicious|cold|sly|secretive|aloof|prickly|haughty|sour|curt|brooding|nervous)/gi

/** The tale's warmest villager: never a suspect; knows things early; personality words decide the rest. */
export function pickBuddy(way: Way): Npc | null {
  const pool = way.npcs.filter((n) => !n.isSuspect)
  const list = pool.length ? pool : way.npcs
  let best: Npc | null = null, bs = -Infinity
  for (const n of list) {
    const text = `${n.personality} ${n.speechStyle} ${n.bio ?? ''}`
    const score = (text.match(WARM)?.length ?? 0) * 2 - (text.match(COLD)?.length ?? 0) * 2 - n.knowsFromDay * 1.5
      + (n.look.kind === 'animal' ? -8 : 0) // a talking villager, not a critter: never confused with an AI pet + (hashStr(way.title + n.id) % 100) / 1000
    if (score > bs) { bs = score; best = n }
  }
  return best
}

export function newBuddy(npc: Npc, on: boolean, why: BuddyStored['why']): BuddyStored {
  return { npcId: npc.id, name: npc.name, title: npc.title, on, why, greeted: false, days: [], last: 0, lastAi: 0, ai: { day: 0, n: 0 }, seen: [], lastChin: 0 }
}

/** What the buddy should be doing with this many humans and pets around. */
export function wantBuddy(humans: number, pets: number): { on: boolean; why: BuddyStored['why'] } {
  if (humans > 1) return { on: false, why: 'friends' }
  if (pets > 0) return { on: false, why: 'pet' }
  return { on: true, why: null }
}

export function buddyView(b: BuddyStored | undefined): BuddyPublic | null {
  if (!b) return null
  return { npcId: b.npcId, name: b.name, title: b.title, key: buddyKey(b.name), with: b.on, why: b.why, days: b.days }
}

// ---------------------------------------------------------------- lines (terse, British, warm)
const pickS = <T>(arr: readonly T[], seed: string): T => arr[hashStr(seed) % arr.length]!

const STATION: Record<string, string[]> = {
  cipher: ['Ooh, a cipher. I’m rubbish at these — you go first.', 'Secret letters! Count the short words first, that’s my trick.'],
  riddle: ['A riddle! Read it out loud, I think better that way.', 'Riddles. My gran loved these. I never got one.'],
  quiz: ['A quiz? I’ll cheer, you answer.', 'Questions! Go with your gut, it’s usually right.'],
  fib: ['Someone’s fibbing. Watch the details, not the smiles.', 'One of them’s telling porkies. Ooh, exciting.'],
  count: ['Count twice. I always lose track at seven.', 'Counting! Mind the decoys, they’re sneaky.'],
  sort: ['Putting things in order. My kitchen drawer weeps.', 'First things first — literally, I suppose.'],
  mix: ['Mixing! Don’t let me near the salt.', 'Ooh, a recipe. Smells like Christmas already.'],
  sketch: ['Drawing? I’ll hold the lantern steady.', 'Draw it big and bold. Nobody’s marking.'],
  pitch: ['Speech time. Chin up, you’ll be smashing.', 'Say it like you mean it. You always do.'],
  sequence: ['Patterns. I’ll hum along, quietly.', 'Watch closely — I’ll try not to blink either.'],
  rhythm: ['Ooh, music. I’ll tap my foot, badly.', 'Feel the beat. I’ll clap off-time for luck.'],
  hidden: ['Hide and seek! Check under things — always under.', 'Look in the corners. Things love corners.'],
  match: ['Pairs! My memory’s a sieve, so over to you.', 'Matching. I’d pair the socks, you do this.'],
  catch: ['Quick hands! I’ll stand well back.', 'Catch the good ones. Dodge the rest, love.'],
  dig: ['Dig carefully — mind the frosty bits.', 'Treasure? Gently does it.'],
  route: ['Which way? I always get lost past the bakery.', 'A route! Plan it before you step, I say.'],
  maze: ['A maze. Left hand on the wall, my gran said.', 'Twisty! I’ll wait at the exit with cocoa.'],
  spell: ['A statue that wants waking! Draw slow and true, dear.', 'Runes, eh? Steady hand now. I’ll hum.'],
}
const STATION_ANY = ['Ooh, look at this one. You first.', 'Right then. I’ll be just here, cheering.']

export const buddyLines = {
  hello: (b: BuddyStored, u: string, dark: boolean) => pickS(dark
    ? [`Hello, ${u}. ${b.name}. Mind if I walk with you? It’s less creaky with two.`, `Oh, ${u}! I’m ${b.name}. Shall we brave it together?`]
    : [`Hello, ${u}! I’m ${b.name}. Mind if I tag along?`, `${u}! It’s ${b.name}. Fancy some company? I’ll be quiet. Mostly.`], b.npcId + u),
  morning: (b: BuddyStored, u: string, day: number) => pickS([`Morning, ${u}! Day ${day}. I’ve saved you a biscuit.`, `Up and at ’em, ${u}. Same again?`, `Day ${day}! Kettle’s on in my head. Let’s go.`], `${b.npcId}${day}`),
  station: (b: BuddyStored, kind: string, seed: string) => pickS(STATION[kind] ?? STATION_ANY, b.npcId + seed),
  cheer: (b: BuddyStored, u: string, seed: string) => pickS([`Brilliant, ${u}! Knew you had it.`, 'Get in! That’s the one.', `Oh, well done you, ${u}!`, 'Ha! I’m telling everyone at the bakery.', 'Lovely stuff. Onwards!'], b.npcId + seed),
  chin: (b: BuddyStored, seed: string) => pickS(['So close. Have another go.', 'Ooh, nearly. Deep breath.', 'Not quite — you’ll crack it.'], b.npcId + seed),
  vote: (label: string, reason: string) => `I’d pick “${label}”. ${reason} Your call, mind.`,
  react: (b: BuddyStored, same: boolean, seed: string) => same
    ? pickS(['Great minds!', 'Same lantern! Lovely.', 'Knew we’d agree.'], b.npcId + seed)
    : pickS(['Fair enough — your call. I’ll come round.', 'Ooh, bold. I’m with you anyway.', 'Right you are. I trust you.'], b.npcId + seed),
  bye: (b: BuddyStored, why: 'pet' | 'friends', petKind?: string) => why === 'pet'
    ? `Oh, a ${petKind === 'chatgpt' ? 'cat' : petKind === 'claude' ? 'dog' : 'new friend'}! I’ll leave you two to it. Shout if you need me.`
    : 'Your friends are here! I’ll pop home. Have fun, you lot.',
  back: (b: BuddyStored, u: string) => `Back again, ${u}? Lovely. I’ll tag along.`,
  finale: (b: BuddyStored, u: string, win: boolean) => win
    ? pickS([`We did it, ${u}! Best Christmas in years.`, `Oh, ${u}. Look at it all. We did that.`], b.npcId + 'w')
    : pickS([`Late, but lovely. I’d do it all again, ${u}.`, `Not perfect, ${u}. Still my favourite Christmas.`], b.npcId + 'l'),
}

/** One-line lantern reason when the tale has no voice for the buddy (≤ 60 chars). */
const REASON = {
  best: ['Warmest choice, I reckon.', 'Feels kindest to me.', 'It’s what my gran would do.'],
  mid: ['Sensible. Bit dull, but sensible.', 'Safe and sound, that one.'],
  low: ['Risky, but I’m curious.', 'Bit daft, but fun?'],
}

/**
 * The buddy's ballot: its own villager voice when the tale gave it one for this vote, otherwise
 * (mostly) the option that helps the village most, with a short reason. Deterministic per tale + day.
 */
export function chooseVote(way: Way, day: number, b: BuddyStored, voices: VoteVoice[] = []): { optionId: string; reason: string } | null {
  const d = way.days[day - 1]
  if (!d?.vote.options.length) return null
  const mine = voices.find((v) => v.npcId === b.npcId && d.vote.options.some((o) => o.id === v.optionId))
  if (mine) return { optionId: mine.optionId, reason: clip60(mine.line) }
  const seed = hashStr(`${way.title}|${day}|${b.npcId}`)
  const ranked = [...d.vote.options].sort((x, y) => y.meterDelta - x.meterDelta)
  const o = seed % 10 < 7 || ranked.length < 2 ? ranked[0]! : ranked[1]!
  const tier = o.meterDelta === ranked[0]!.meterDelta ? 'best' : o.meterDelta >= 0 ? 'mid' : 'low'
  return { optionId: o.id, reason: REASON[tier][seed % REASON[tier].length]! }
}

/** "Mara, the baker," reads well mid-sentence; a capitalised title ("Market-stall cat") does not, so just the name. */
export const buddyWho = (b: { name: string; title: string }) => (/^(the |a |an )/.test(b.title) ? `${b.name}, ${b.title},` : b.name)

/** Storybook lines: the chapter credits the buddy as a friend if the narrator forgot to. */
export function chapterCredit(b: BuddyStored, u: string, label?: string, final = false): string {
  const who = buddyWho(b)
  if (final) return `And thank you, ${who} for walking every step of it beside ${u}.`.replace(`${b.name} for`, `${b.name}, for`)
  return label
    ? `${who} kept ${u} company all day, and lit a lantern for “${label}” by the fire.`
    : `${who} kept ${u} company all day, lantern in hand.`
}

/** May the buddy use the model for this line? (mutates the counters when yes) */
export function takeAiLine(b: BuddyStored, day: number, now = Date.now()): boolean {
  if (b.ai.day !== day) b.ai = { day, n: 0 }
  if (b.ai.n >= AI_PER_DAY || now - b.lastAi < AI_GAP_MS) return false
  b.ai.n += 1; b.lastAi = now
  return true
}

/** The model's reply cut to one short sentence (or null when unusable). */
export function oneLine(text: string, max = 110): string | null {
  const t = String(text ?? '').replace(/\s+/g, ' ').replace(/^["“]|["”]$/g, '').trim()
  if (!t) return null
  const m = t.match(/^.+?[.!?…](?=\s|$)/)
  const s = (m ? m[0] : t).trim()
  return s.length >= 4 && s.length <= max ? s : null
}

function clip60(s: string) {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length <= 60 ? t : `${t.slice(0, 57).replace(/\s+\S*$/, '')}…`
}
