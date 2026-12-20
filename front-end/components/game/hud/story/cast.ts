'use client'
/**
 * Story cast index: who is who in the current tale (NPCs, minor named cast, players),
 * plus the alias matcher used by <StoryText> to turn names into little name-card buttons.
 *
 * Every "new" field (premise, cast, bio, wants, storyRole, recap, goal, why) is optional
 * and may be missing or empty — everything here degrades gracefully.
 */
import { useMemo } from 'react'
import { useGame, type ClientWay, type ClientNpc } from '@/lib/store'
import type { Role } from '@/lib/game/schema'
import type { AvatarLook, MemberState } from '@/lib/game/protocol'

export type RoomState = NonNullable<ReturnType<typeof useGame.getState>['room']>
export type YouState = RoomState['you']

export type PortraitKind = 'human' | 'elf' | 'animal' | 'snowman' | 'spirit' | 'automaton' | 'stranger'
export type PortraitAccessory =
  | 'scarf' | 'beanie' | 'top-hat' | 'crown' | 'apron' | 'glasses' | 'hood' | 'antlers' | 'none'
  | 'santa' | 'earmuffs'
export type PortraitLook = {
  kind: PortraitKind
  primary: string
  secondary: string
  accessory: PortraitAccessory
  /** extra scarf (players can wear a scarf + a hat) */
  scarf?: boolean
  /** deterministic variation (hair, ears, blink timing…) */
  seed: string
  /** monogram for 'stranger' portraits */
  initial?: string
  /** animal NPCs: which creature to draw (missing → generic critter) */
  species?: NonNullable<ClientNpc['look']>['species']
}

export type NpcEntry = {
  kind: 'npc'
  key: string
  name: string
  title: string
  bio?: string
  wants?: string
  personality?: string
  zone: string
  /** in-world place name where you can find them (first day set in their zone) */
  place: string
  look: PortraitLook
}
export type MinorEntry = { kind: 'cast'; key: string; name: string; who: string; look: PortraitLook }
export type PlayerEntry = {
  kind: 'player'
  key: string
  name: string
  role: Role | null
  isYou: boolean
  online: boolean
  isHost: boolean
  look: PortraitLook
}
export type CastEntry = NpcEntry | MinorEntry | PlayerEntry

export type CastIndex = {
  npcs: NpcEntry[]
  minor: MinorEntry[]
  players: PlayerEntry[]
  byKey: Map<string, CastEntry>
  /** alias text -> entry key */
  aliases: Map<string, string>
  /** global unicode matcher over all aliases (longest first), or null when there is nothing to match */
  pattern: RegExp | null
  myRole: Role | null
}

// ───────────────────────── small text helpers ─────────────────────────

/** trimmed non-empty string or undefined */
export function txt(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined
}

export const ZONE_LABEL: Record<string, string> = {
  cottage: 'the Cottage',
  market: 'the Market Square',
  forest: 'the Snowy Forest',
  lake: 'the Frozen Lake',
  tower: 'the Old Tower',
  hall: 'the Great Hall',
}

export function placeFor(way: ClientWay | undefined, zone: string): string {
  const d = way?.days?.find((x) => x.zone === zone)
  return txt(d?.locationName) ?? ZONE_LABEL[zone] ?? zone
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i
export function safeColor(c: unknown, fallback: string): string {
  return typeof c === 'string' && HEX.test(c.trim()) ? c.trim() : fallback
}

export function hashStr(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

const HAT_MAP: Record<AvatarLook['hat'], PortraitAccessory> = {
  beanie: 'beanie', santa: 'santa', antlers: 'antlers', 'top-hat': 'top-hat', earmuffs: 'earmuffs', crown: 'crown', none: 'none',
}

export function npcLook(n: Pick<ClientNpc, 'name' | 'look'>): PortraitLook {
  const l = n.look
  return {
    kind: l?.kind ?? 'human',
    primary: safeColor(l?.primary, '#8c4b42'),
    secondary: safeColor(l?.secondary, '#e5c98a'),
    accessory: l?.accessory ?? 'none',
    species: l?.species,
    seed: n.name,
  }
}

export function playerLook(username: string, avatar: AvatarLook | undefined): PortraitLook {
  return {
    kind: 'human',
    primary: safeColor(avatar?.body, '#3f6f8f'),
    secondary: safeColor(avatar?.accent, '#e5b454'),
    accessory: avatar ? HAT_MAP[avatar.hat] ?? 'none' : 'none',
    scarf: avatar?.scarf ?? false,
    seed: username,
  }
}

const STRANGER_TINTS = ['#7a4e7e', '#4e6f7e', '#7e5e4e', '#4e7e5c', '#7e4e55', '#5c5a86']
export function strangerLook(name: string): PortraitLook {
  const h = hashStr(name)
  return {
    kind: 'stranger',
    primary: STRANGER_TINTS[h % STRANGER_TINTS.length]!,
    secondary: '#f2e3c2',
    accessory: 'none',
    seed: name,
    initial: (name.replace(/^(the|old|mrs?\.?|ms\.?|dr\.?)\s+/i, '').trim()[0] ?? '?').toUpperCase(),
  }
}

// ───────────────────────── abilities in plain words ─────────────────────────

export type AbilityKindName = Role['abilityKind']
export const ABILITY_INFO: Record<AbilityKindName, { label: string; cadence: string; icon: string; plain: (meter: string) => string }> = {
  reveal: { label: 'Reveal', cadence: 'Once a day', icon: '🔍', plain: () => 'One free hint a day, on any station. No penalty.' },
  chatter: { label: 'Chatter', cadence: 'Every day', icon: '💬', plain: () => 'Three extra villager questions a day. Dig deeper.' },
  restore: { label: 'Restore', cadence: 'Once a day', icon: '☕', plain: (m) => `A cocoa break once a day: ${m} +10.` },
  snapshot: { label: 'Snapshot', cadence: 'Any time', icon: '📸', plain: () => 'Pin your own notes to the shared clue board.' },
  double: { label: 'Double', cadence: 'Always on', icon: '✨', plain: (m) => `Double ${m} from sequence, rhythm and catch stations.` },
  scout: { label: 'Scout', cadence: 'Always on', icon: '🧭', plain: () => '20% more time on timed stations, and a hidden item glows for you.' },
}

export function abilityPlain(role: Pick<Role, 'abilityKind'>, way: Pick<ClientWay, 'meter'> | undefined): string {
  const info = ABILITY_INFO[role.abilityKind]
  return info ? info.plain(txt(way?.meter?.name) ?? 'the village glow') : ''
}

/** The planner's flavour quote, made honest: names the tale's meter and drops cadence claims that contradict the real ability kind. */
export function abilityFlavour(role: Pick<Role, 'abilityKind' | 'ability'>, way: Pick<ClientWay, 'meter'> | undefined): string {
  let q = txt(role.ability) ?? ''
  if (!q) return ''
  const always = role.abilityKind === 'double' || role.abilityKind === 'scout' || role.abilityKind === 'snapshot'
  const daily = role.abilityKind === 'reveal' || role.abilityKind === 'restore'
  if (always && /\b(once|one time|one)\b[^.]{0,12}\b(per|a|each|every)\b[^.]{0,6}\b(day|dawn|morning)\b|\bdaily\b|\bonce a day\b/i.test(q)) return ''
  if (daily && /\b(always|unlimited|any ?time|every (station|round|activity))\b/i.test(q)) return ''
  q = q.replace(/\b(group |village |shared )?meters?\b/gi, txt(way?.meter?.name) ?? 'the village glow')
  return q
}

// ───────────────────────── building the index ─────────────────────────

const HONORIFICS = new Set([
  'mr', 'mrs', 'ms', 'miss', 'mx', 'dr', 'sir', 'lady', 'lord', 'dame', 'madam', 'madame', 'mister', 'the', 'old', 'young', 'little', 'big',
  'auntie', 'aunt', 'uncle', 'granny', 'grandma', 'grandpa', 'nana', 'gran', 'captain', 'professor', 'father', 'mother', 'sister', 'brother',
  'saint', 'st', 'mayor', 'baker', 'master', 'mistress', 'widow', 'farmer', 'doctor', 'nurse', 'officer', 'constable', 'reverend', 'mama', 'papa',
])

function shortAliases(name: string): string[] {
  const words = name.split(/\s+/).filter(Boolean)
  if (words.length < 2) return []
  const norm = (w: string) => w.replace(/[.'’,]/g, '').toLowerCase()
  const out: string[] = []
  const first = words[0]!
  const last = words[words.length - 1]!
  if (!HONORIFICS.has(norm(first)) && first.replace(NON_LETTER, '').length >= 3) out.push(first.replace(/[,]$/, ''))
  else if (!HONORIFICS.has(norm(last)) && last.replace(NON_LETTER, '').length >= 3) out.push(last)
  return out
}

const NON_LETTER = new RegExp('[^\\p{L}]', 'gu')
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function buildCast(way: ClientWay | undefined, members: MemberState[] | undefined, you: YouState | undefined): CastIndex {
  const npcs: NpcEntry[] = (way?.npcs ?? []).filter((n) => txt(n?.name)).map((n): NpcEntry => ({
    kind: 'npc',
    key: `npc:${n.id}`,
    name: n.name.trim(),
    title: txt(n.title) ?? '',
    bio: txt(n.bio),
    wants: txt(n.wants),
    personality: txt(n.personality),
    zone: n.zone,
    place: placeFor(way, n.zone),
    look: npcLook(n),
  }))
  const npcNames = new Set(npcs.map((n) => n.name.toLowerCase()))
  const minor: MinorEntry[] = (way?.cast ?? [])
    .filter((c) => txt(c?.name) && !npcNames.has(c.name.trim().toLowerCase()))
    .map((c, i): MinorEntry => ({ kind: 'cast', key: `cast:${i}`, name: c.name.trim(), who: txt(c.who) ?? '', look: strangerLook(c.name.trim()) }))
  const roles = way?.roles ?? []
  const players: PlayerEntry[] = (members ?? []).map((m): PlayerEntry => ({
    kind: 'player',
    key: `player:${m.username}`,
    name: m.username,
    role: roles.find((r) => r.id === m.roleId) ?? null,
    isYou: m.username === you?.username,
    online: m.online,
    isHost: m.isHost,
    look: playerLook(m.username, m.avatar),
  }))

  const byKey = new Map<string, CastEntry>()
  for (const e of [...npcs, ...minor, ...players]) byKey.set(e.key, e)

  // alias -> {key, priority}; equal-priority clashes become ambiguous and are dropped
  const table = new Map<string, { key: string; pri: number } | null>()
  const add = (alias: string, key: string, pri: number) => {
    const a = alias.trim()
    if (a.length < 2) return
    const cur = table.get(a)
    if (cur === undefined) table.set(a, { key, pri })
    else if (cur === null) return
    else if (cur.key === key) cur.pri = Math.max(cur.pri, pri)
    else if (pri > cur.pri) table.set(a, { key, pri })
    else if (pri === cur.pri) table.set(a, null)
  }
  for (const e of [...npcs, ...minor]) add(e.name, e.key, 3)
  for (const p of players) {
    add(p.name, p.key, 3)
    if (!p.name) continue
    const cap = p.name[0]!.toUpperCase() + p.name.slice(1)
    if (cap !== p.name) add(cap, p.key, 2)
  }
  for (const e of [...npcs, ...minor]) for (const a of shortAliases(e.name)) add(a, e.key, 1)

  const aliases = new Map<string, string>()
  for (const [a, v] of table) if (v) aliases.set(a, v.key)

  let pattern: RegExp | null = null
  if (aliases.size) {
    const alt = [...aliases.keys()].sort((a, b) => b.length - a.length).map(escapeRe).join('|')
    try {
      // built from a string so TS never down-levels / rejects the lookbehind for older targets
      pattern = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${alt})(?![\\p{L}\\p{N}_])`, 'gu')
    } catch {
      pattern = new RegExp(`\\b(?:${alt})\\b`, 'g')
    }
  }
  const myRole = roles.find((r) => r.id === you?.roleId) ?? null
  return { npcs, minor, players, byKey, aliases, pattern, myRole }
}

/** Cast index for the current room (memoised; safe outside a room — returns an empty index). */
export function useCast(): CastIndex {
  const way = useGame((s) => s.room?.way)
  const members = useGame((s) => s.room?.members)
  const you = useGame((s) => s.room?.you)
  return useMemo(() => buildCast(way, members, you), [way, members, you])
}

export type TextPart = string | { text: string; entry: CastEntry }

/** Split a string into plain text and name hits. `firstOnly` links only the first mention of each entity. */
export function splitNames(text: string, cast: CastIndex, opts?: { firstOnly?: boolean; exclude?: readonly string[]; players?: boolean }): TextPart[] {
  if (!text || !cast.pattern) return [text]
  const re = new RegExp(cast.pattern.source, cast.pattern.flags)
  const seen = new Set<string>(opts?.exclude ?? [])
  const parts: TextPart[] = []
  let last = 0
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const key = cast.aliases.get(m[0])
    const entry = key ? cast.byKey.get(key) : undefined
    if (!entry || seen.has(entry.key) || (opts?.players === false && entry.kind === 'player')) continue
    if (opts?.firstOnly !== false) seen.add(entry.key)
    if (m.index > last) parts.push(text.slice(last, m.index))
    parts.push({ text: m[0], entry })
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return parts
}

/** First sentence of a paragraph (for compact fallbacks). */
export function firstSentence(s: string | undefined): string | undefined {
  const t = txt(s)
  if (!t) return undefined
  const m = t.match(/^.+?[.!?…](?=\s|$)/)
  return (m ? m[0] : t).trim()
}

/** Way activity's optional `why` (PublicActivity does not declare it yet). */
export function activityWhy(a: unknown): string | undefined {
  return a && typeof a === 'object' && 'why' in a ? txt((a as { why?: unknown }).why) : undefined
}
