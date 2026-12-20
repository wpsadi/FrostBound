/**
 * Keepsake ornaments: 2–3 named baubles per friend, awarded from what they ACTUALLY did.
 * Pure + client-side: computed from the room snapshot (activities[].by/at, log, clues, votes, guesses,
 * members) plus the locally-observed deed tally (snowballs / chat / emotes, see deeds.ts).
 * Every rule degrades gracefully: missing facts simply mean that ornament is not awarded, and every
 * player is guaranteed at least two through warm fallbacks (their role's bauble, the host's crown, …).
 */
import type { ActivityState, AvatarLook, CompanionPublic, LogEntry, MemberState, PlayerStats } from '@/lib/game/protocol'
import type { ClientWay } from '@/lib/store'
import { safeColor } from '@/components/game/hud/story/cast'
import type { Deeds } from './deeds'
import { MOMENTS, momentKey } from './moments'
import { tNow } from '@/lib/i18n/client'
import type { TFn } from '@/lib/i18n/dict'

export type OrnamentIcon =
  | 'key' | 'quill' | 'mitten' | 'bell' | 'brush' | 'boots' | 'star' | 'moon' | 'lantern' | 'rings' | 'snowball'
  | 'heart' | 'bubble' | 'crystal' | 'snowflake' | 'cocoa' | 'pin' | 'flame' | 'eye' | 'mask' | 'crown' | 'compass' | 'gift'

export type OrnamentShape = 'round' | 'drop' | 'onion' | 'bell'

export type Ornament = {
  id: string
  /** "Cipher Whisperer" */
  title: string
  /** short engraving: what they did, with numbers ("3 ciphers & riddles cracked") */
  line: string
  /** completes "Thank you, {name}, for …" */
  thanks: string
  icon: OrnamentIcon
  shape: OrnamentShape
  /** bauble glass = player's body colour, band + medallion = accent */
  primary: string
  secondary: string
}

export type PlayerKeepsake = {
  username: string
  avatar: AvatarLook
  roleName: string | null
  roleEmoji: string | null
  isHost: boolean
  ornaments: Ornament[]
  /** "Thank you, Mira, for … and …." */
  thankYou: string
  solves: number
}

/** The minimal slice of a room we need (works for the live store room AND a fetched snapshot). */
export type AwardRoom = {
  way: ClientWay
  members: MemberState[]
  activities: Record<string, ActivityState>
  log: LogEntry[]
  clues?: { day: number; text: string; fake?: boolean; by?: string }[]
  votes?: Record<string, Record<string, string>>
  voteResults?: Record<string, { optionId: string; outcome: string }>
  tricksterGuesses?: Record<string, string>
  result?: null | { win: boolean; text: string; tricksterWas: string | null }
  /** authoritative server tallies; when present they replace the local deeds + log scraping */
  stats?: Record<string, PlayerStats>
  /** pets (AI companions) — feeds the "Pet's Pal" moment; older servers omit it */
  companions?: CompanionPublic[]
}

const CIPHERISH = new Set(['cipher', 'riddle', 'fib'])
const WITS = new Set(['quiz', 'sort', 'count', 'mix'])
const NIMBLE = new Set(['catch', 'hidden', 'match', 'dig', 'route', 'maze'])
const MUSIC = new Set(['sequence', 'rhythm'])
const ART = new Set(['sketch', 'pitch'])
const NIGHT_AMBIENCE = new Set(['night', 'dusk', 'aurora'])

const ABILITY_ICON: Record<string, OrnamentIcon> = { reveal: 'crystal', chatter: 'bubble', restore: 'cocoa', snapshot: 'pin', double: 'bell', scout: 'compass' }
const ABILITY_THANKS: Record<string, string> = {
  reveal: 'lighting the way when a puzzle went dark',
  chatter: 'getting the whole village talking',
  restore: 'the cocoa that warmed us all',
  snapshot: 'pinning down the moments that mattered',
  double: 'doubling the magic when it counted',
  scout: 'spotting what the rest of us walked right past',
}

type Rule = {
  id: string
  title: string
  icon: OrnamentIcon
  /** charm / rarity: higher shows first when a friend earned more than three */
  weight: number
  /** 'top' = whoever has the most (ties share it); 'all' = everyone with metric >= min */
  mode: 'top' | 'all'
  min?: number
  metric: (u: string) => number
  line: (n: number) => string
  thanks: string
}

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
const SHAPES: OrnamentShape[] = ['round', 'drop', 'onion', 'bell']

/** Compute everyone's keepsakes. Uses room.stats when the server sent them; else `deeds` (local tallies) + the log. */
export function computeKeepsakes(room: AwardRoom, deeds?: Deeds | null, tr?: TFn): PlayerKeepsake[] {
  const t: TFn = tr ?? tNow
  const way = room.way
  const members = room.members ?? []
  const names = members.map((m) => m.username)
  const acts = room.activities ?? {}
  const log = room.log ?? []
  const stats = room.stats && Object.keys(room.stats).length ? room.stats : null
  const stat = (u: string, k: keyof PlayerStats) => Number(stats?.[u]?.[k] ?? 0) || 0

  // activity id -> its day / kind
  const meta = new Map<string, { day: number; kind: string; ambience: string }>()
  for (const d of way?.days ?? []) for (const a of d.activities ?? []) meta.set(a.id, { day: d.day, kind: a.kind, ambience: d.ambience })

  const solved = Object.entries(acts)
    .filter(([, s]) => s?.status === 'done' && Array.isArray(s.by) && s.by.length)
    .map(([id, s]) => {
      const m = meta.get(id) ?? { day: Number(/^d(\d)/.exec(id)?.[1] ?? 0), kind: '', ambience: '' }
      // the server now stamps the game day (and phase) at solve time — trust it over the static lookup
      const day = typeof s.day === 'number' && s.day > 0 ? s.day : m.day
      const ambience = way?.days?.find((d) => d.day === day)?.ambience ?? m.ambience
      return { id, by: s.by, at: s.at ?? 0, kind: m.kind, day, ambience, phase: s.phase }
    })
  const daysWithSolves = new Set(solved.map((s) => s.day).filter(Boolean))

  const count = (u: string, pred: (s: (typeof solved)[number]) => boolean) => solved.filter((s) => s.by.includes(u) && pred(s)).length
  const logCount = (u: string, kind: LogEntry['kind'], re?: RegExp) => log.filter((l) => l.kind === kind && (l.by === u || (!l.by && l.text.startsWith(u + ' '))) && (!re || re.test(l.text))).length

  const timed = solved.filter((s) => s.at > 0).sort((a, b) => a.at - b.at)
  const firstDay1 = timed.find((s) => s.day === 1) ?? timed[0]
  const lastSolve = timed.length > 1 ? timed[timed.length - 1] : undefined
  const isLateHour = (t: number) => { if (!t) return false; const h = new Date(t).getHours(); return h >= 21 || h < 5 }

  const tricksterWas = room.result?.tricksterWas ?? null
  const guesses = room.tricksterGuesses ?? {}
  const votes = room.votes ?? {}
  const voteResults = room.voteResults ?? {}

  const rules: Rule[] = [
    { id: 'cipher', title: 'Cipher Whisperer', icon: 'key', weight: 9, mode: 'top', metric: (u) => count(u, (s) => CIPHERISH.has(s.kind)),
      line: (n) => `${plural(n, 'cipher & riddle', 'ciphers & riddles')} cracked`, thanks: 'reading the secrets hidden in plain sight' },
    { id: 'wits', title: 'Clever Clogs', icon: 'quill', weight: 6, mode: 'top', metric: (u) => count(u, (s) => WITS.has(s.kind)),
      line: (n) => `${plural(n, 'brain-teaser')} untangled`, thanks: 'keeping a clear head when the puzzles piled up' },
    { id: 'nimble', title: 'Nimble Mittens', icon: 'mitten', weight: 6, mode: 'top', metric: (u) => count(u, (s) => NIMBLE.has(s.kind)),
      line: (n) => `${plural(n, 'quick-fingered feat')}`, thanks: 'the quickest mittens in the whole village' },
    { id: 'music', title: 'Carol Keeper', icon: 'bell', weight: 7, mode: 'top', metric: (u) => count(u, (s) => MUSIC.has(s.kind)),
      line: (n) => `${plural(n, 'tune')} kept in time`, thanks: 'keeping every bell in tune' },
    { id: 'art', title: 'Frost Painter', icon: 'brush', weight: 7, mode: 'top', metric: (u) => count(u, (s) => ART.has(s.kind)),
      line: (n) => `${plural(n, 'sketch or speech', 'sketches & speeches')} that charmed the judges`, thanks: 'painting and pitching with a full heart' },
    { id: 'first', title: 'First Footprints', icon: 'boots', weight: 8, mode: 'all', min: 1, metric: (u) => (firstDay1?.by.includes(u) ? 1 : 0),
      line: () => `first station lit${firstDay1?.day ? ` on day ${firstDay1.day}` : ''}`, thanks: 'leaving the first footprints in fresh snow' },
    { id: 'last', title: 'Final Flourish', icon: 'star', weight: 7, mode: 'all', min: 1, metric: (u) => (lastSolve?.by.includes(u) ? 1 : 0),
      line: () => `lit the very last station${lastSolve?.day ? ` on day ${lastSolve.day}` : ''}`, thanks: 'lighting the very last lantern of the tale' },
    { id: 'owl', title: 'Night Owl', icon: 'moon', weight: 8, mode: 'top', metric: (u) => count(u, (s) => NIGHT_AMBIENCE.has(s.ambience) || s.phase === 'twist' || s.phase === 'finale' || isLateHour(s.at)),
      line: (n) => `${plural(n, 'station')} solved after dark`, thanks: 'braving the dark when the lanterns ran low' },
    { id: 'steady', title: 'Steady Lantern', icon: 'lantern', weight: 8, mode: 'all', min: Math.max(2, daysWithSolves.size),
      metric: (u) => new Set(solved.filter((s) => s.by.includes(u)).map((s) => s.day)).size,
      line: (n) => `there on all ${n} days`, thanks: 'showing up every single day' },
    { id: 'kindred', title: 'Kindred Spirit', icon: 'rings', weight: 6, mode: 'top', min: 2,
      metric: (u) => new Set(solved.filter((s) => s.by.includes(u)).flatMap((s) => s.by).filter((x) => x !== u)).size,
      line: (n) => `solved side by side with ${plural(n, 'friend')}`, thanks: 'never letting anyone solve alone' },
    { id: 'snow', title: 'Snowball Champion', icon: 'snowball', weight: 9, mode: 'top', min: 3, metric: (u) => (stats ? stat(u, 'snowballs') : deeds?.snow[u] ?? 0),
      line: (n) => `${plural(n, 'snowball')} flung with love`, thanks: 'the snowball fights we will talk about for years' },
    // server-only: snowballs that actually landed on a friend
    { id: 'aim', title: 'Frosty Bullseye', icon: 'star', weight: 8, mode: 'top', min: 3, metric: (u) => stat(u, 'hits'),
      line: (n) => `${plural(n, 'snowball')} landed square on a friend`, thanks: 'the perfect aim (our scarves are still damp)' },
    { id: 'heart', title: 'Heart of the Group', icon: 'heart', weight: 10, mode: 'top', min: 3, metric: (u) => (stats ? stat(u, 'chats') + stat(u, 'emotes') : (deeds?.chat[u] ?? 0) + (deeds?.emote[u] ?? 0)),
      line: (n) => `${plural(n, 'cheer, wave & warm word', 'cheers, waves & warm words')}`, thanks: 'every cheer, wave and warm word' },
    { id: 'gossip', title: 'Friend of the Village', icon: 'bubble', weight: 6, mode: 'top', min: 2, metric: (u) => (stats ? stat(u, 'npcChats') : logCount(u, 'ai', /chatted with/i)),
      line: (n) => `${plural(n, 'cosy chat')} with the villagers`, thanks: 'charming the villagers into telling their stories' },
    { id: 'oracle', title: 'Oracle’s Favourite', icon: 'crystal', weight: 4, mode: 'top', metric: (u) => (stats ? stat(u, 'oracleUses') : logCount(u, 'ai', /Snow Oracle/i)),
      line: (n) => `consulted the Snow Oracle ${n === 1 ? 'once' : `${n} times`}`, thanks: 'asking the Snow Oracle when we were stuck' },
    { id: 'grit', title: 'Never-Melt Heart', icon: 'snowflake', weight: 7, mode: 'top', min: 2, metric: (u) => (count(u, () => true) ? (stats ? stat(u, 'fails') : logCount(u, 'fail')) : 0),
      line: (n) => `${plural(n, 'brave retry', 'brave retries')}`, thanks: 'trying again, and again, until it worked' },
    { id: 'clue', title: 'Clue Keeper', icon: 'pin', weight: 6, mode: 'top', metric: (u) => (room.clues ?? []).filter((c) => c.by === u && !c.fake).length,
      line: (n) => `${plural(n, 'clue')} pinned to the board`, thanks: 'pinning the clues that pointed the way' },
    { id: 'voice', title: 'Voice of the Bonfire', icon: 'flame', weight: 5, mode: 'top', min: 2,
      metric: (u) => Object.entries(votes).filter(([day, byUser]) => byUser?.[u] && byUser[u] === voteResults[day]?.optionId).length,
      line: (n) => `swayed ${plural(n, 'bonfire vote')}`, thanks: 'speaking up at every bonfire' },
    { id: 'eyes', title: 'Sharp Eyes', icon: 'eye', weight: 9, mode: 'all', min: 1, metric: (u) => (tricksterWas && guesses[u] === tricksterWas && u !== tricksterWas ? 1 : 0),
      line: () => `saw through ${tricksterWas ?? 'the trickster'}’s mischief`, thanks: 'seeing through the mischief' },
    { id: 'joker', title: 'Merry Mischief-Maker', icon: 'mask', weight: 10, mode: 'all', min: 1, metric: (u) => (tricksterWas === u ? 1 : 0),
      line: () => `secretly ${way?.trickster?.name ?? 'the trickster'}`, thanks: 'all the mischief (we forgive you!)' },
    // small named deeds (moments.ts): every friend who did them earns them; i18n'd
    ...MOMENTS.map((m): Rule => ({
      id: 'm-' + m.id, title: t(momentKey(m.id, 'title')), icon: m.icon, weight: m.weight, mode: 'all', min: 1,
      metric: (u) => m.count(room, u), line: (n) => t(momentKey(m.id, 'line'), { n }), thanks: t(momentKey(m.id, 'thanks')),
    })),
  ]

  const earned = new Map<string, { rule: Rule; n: number }[]>(names.map((u) => [u, []]))
  for (const r of rules) {
    const scores = names.map((u) => ({ u, n: r.metric(u) }))
    const min = r.min ?? 1
    if (r.mode === 'all') {
      for (const s of scores) if (s.n >= min && s.n > 0) earned.get(s.u)!.push({ rule: r, n: s.n })
    } else {
      const best = Math.max(0, ...scores.map((s) => s.n))
      if (best < min || best <= 0) continue
      const winners = scores.filter((s) => s.n === best)
      // a "most X" shared by everyone in a 3+ group isn't special — skip it
      if (names.length >= 3 && winners.length === names.length) continue
      for (const s of winners) earned.get(s.u)!.push({ rule: r, n: s.n })
    }
  }

  // the tree has 18 hooks: 3 baubles each, 4 for small groups
  const perPlayer = names.length <= 4 ? 4 : 3
  return members.map((m) => {
    const role = way?.roles?.find((r) => r.id === m.roleId) ?? null
    const primary = safeColor(m.avatar?.body, '#3f6f8f')
    const secondary = safeColor(m.avatar?.accent, '#e5b454')
    const mine = earned.get(m.username)!.sort((a, b) => b.rule.weight - a.rule.weight || b.n - a.n).slice(0, perPlayer)
    const make = (id: string, title: string, line: string, thanks: string, icon: OrnamentIcon): Ornament => ({
      id, title, line, thanks, icon, primary, secondary, shape: SHAPES[hash(m.username + id) % SHAPES.length]!,
    })
    const orns = mine.map(({ rule, n }) => make(rule.id, rule.title, rule.line(n), rule.thanks, rule.icon))

    // warm fallbacks so nobody leaves with fewer than two
    const usedAbility = m.abilityUsedDay > 0 || stat(m.username, 'abilityUses') > 0 || log.some((l) => l.kind === 'ability' && l.by === m.username)
    const fallbacks: Ornament[] = []
    if (role) {
      const k = role.abilityKind
      fallbacks.push(make('role', role.name.replace(/^the\s+/i, 'The '), usedAbility ? `gift of the ${role.name.replace(/^the\s+/i, '')} put to use` : `${role.name} of the tale`,
        usedAbility ? ABILITY_THANKS[k] ?? 'sharing your gift with us' : `being our ${role.name.replace(/^the\s+/i, '')}`, ABILITY_ICON[k] ?? 'gift'))
    }
    if (m.isHost) fallbacks.push(make('host', 'Lantern Bearer', 'gathered the friends & led the way', 'gathering us all together', 'crown'))
    const solves = solved.filter((s) => s.by.includes(m.username)).length
    if (solves) fallbacks.push(make('helper', 'Helping Hands', `${plural(solves, 'station')} solved together`, 'every station you helped light', 'gift'))
    fallbacks.push(make('here', 'Snowflake of the Tale', 'one of a kind, like every flake', 'being part of this tale', 'snowflake'))
    for (const f of fallbacks) {
      if (orns.length >= 2) break
      if (!orns.some((o) => o.id === f.id)) orns.push(f)
    }

    const parts = orns.map((o) => o.thanks)
    const list = parts.length <= 1 ? parts[0] ?? 'being here' : `${parts.slice(0, -1).join(', for ')} and for ${parts[parts.length - 1]}`
    return {
      username: m.username,
      avatar: m.avatar,
      roleName: role?.name ?? null,
      roleEmoji: role?.emoji ?? null,
      isHost: m.isHost,
      ornaments: orns,
      thankYou: `Thank you, ${m.username}, for ${list}.`,
      solves,
    }
  })
}

/** Round-robin order (everyone's first ornament, then everyone's second…) — the tree fills as a group. */
export function hangingOrder(ks: PlayerKeepsake[]): { player: number; orn: Ornament; username: string }[] {
  const out: { player: number; orn: Ornament; username: string }[] = []
  const max = Math.max(0, ...ks.map((k) => k.ornaments.length))
  for (let i = 0; i < max; i++) ks.forEach((k, p) => { const o = k.ornaments[i]; if (o) out.push({ player: p, orn: o, username: k.username }) })
  return out
}
