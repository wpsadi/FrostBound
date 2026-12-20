/**
 * Keepsake "moments": small named ornaments earned from real deeds, derived ONLY from the room snapshot
 * (activities, stats, clues, votes, companions, log). Pure — used by the earn-toasts, the collection panel,
 * and (as extra rules) by computeKeepsakes so they hang on the finale tree and appear in the storybook.
 * Texts live in i18n: keepsake.m.<id>.{title,line,thanks,hint}.
 */
import type { PlayerStats } from '@/lib/game/protocol'
import type { DictKey } from '@/lib/i18n/en'
import type { AwardRoom, OrnamentIcon } from './awards'

export type MomentId = 'firstLantern' | 'handInHand' | 'snowStreak' | 'clueFound' | 'kindWord' | 'petPal' | 'bonfireBallot'

export type Moment = {
  id: MomentId
  icon: OrnamentIcon
  /** charm: higher shows first when more than the tree can hold */
  weight: number
  /** how many times the deed happened for `u` (0 = not earned) */
  count: (room: AwardRoom, u: string) => number
}

const KIND_RE = /\b(thank(s|you| you)?|thx|well done|nice one|great (job|work)|good (job|work)|love (it|you|this)|you rock|awesome|amazing|cheers|proud of|no worries|take your time|sorry|together|dhanyavaad|shukriya|shabash|badhiya)\b|धन्यवाद|शुक्रिया|शाबाश|<3|[❤💖💛🙏🎉👏🤗]/i

const stat = (room: AwardRoom, u: string, k: keyof PlayerStats) => Number(room.stats?.[u]?.[k] ?? 0) || 0

export const MOMENTS: Moment[] = [
  { id: 'firstLantern', icon: 'lantern', weight: 3,
    count: (r, u) => Math.max(stat(r, u, 'solves'), Object.values(r.activities ?? {}).some((a) => a?.status === 'done' && a.by?.includes(u)) ? 1 : 0) },
  { id: 'handInHand', icon: 'rings', weight: 6,
    count: (r, u) => Object.values(r.activities ?? {}).filter((a) => a?.status === 'done' && Array.isArray(a.by) && a.by.length > 1 && a.by.includes(u)).length },
  { id: 'snowStreak', icon: 'snowball', weight: 5, count: (r, u) => { const n = stat(r, u, 'snowballs'); return n >= 5 ? n : 0 } },
  { id: 'clueFound', icon: 'pin', weight: 4, count: (r, u) => (r.clues ?? []).filter((c) => c.by === u && !c.fake).length },
  { id: 'kindWord', icon: 'heart', weight: 7,
    count: (r, u) => Math.max(stat(r, u, 'kindWords'), (r.log ?? []).filter((l) => l.kind === 'chat' && l.by === u && KIND_RE.test(l.text)).length) },
  { id: 'petPal', icon: 'compass', weight: 7,
    count: (r, u) => {
      const pets = (r.companions ?? []).filter((c) => c.owner === u && c.lastAction && ['solve', 'clue', 'open', 'talk', 'vote'].includes(c.lastAction.type)).length
      const logged = (r.log ?? []).filter((l) => /companion\)/i.test(l.text) && l.text.includes(`${u}'s companion`) && (l.kind === 'success' || l.kind === 'ai')).length
      return Math.max(pets, logged)
    } },
  { id: 'bonfireBallot', icon: 'flame', weight: 5,
    count: (r, u) => Object.entries(r.votes ?? {}).filter(([day, byUser]) => byUser?.[u] && r.voteResults?.[day]).length },
]

export const momentKey = (id: MomentId, part: 'title' | 'line' | 'thanks' | 'hint') => `keepsake.m.${id}.${part}` as DictKey

/** which moments `u` has earned right now, with counts */
export function earnedMoments(room: AwardRoom, u: string): { moment: Moment; n: number }[] {
  const out: { moment: Moment; n: number }[] = []
  for (const m of MOMENTS) { const n = m.count(room, u); if (n > 0) out.push({ moment: m, n }) }
  return out
}
