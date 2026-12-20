/**
 * The "Companion" line style for the chat / happenings log. ChatBox owns the rendering; this is the tiny
 * formatter it borrows. Integration in ChatBox:
 *
 *   kindColor.companion = COMPANION_LOG.color; kindGlyph.companion = COMPANION_LOG.glyph
 *   const pets = useCompanionFeed()   // notable live pet actions (stable array; from companion:act)
 *   // render each as a happenings line: { kind: 'companion', text: formatCompanionAct(a, useGame.getState()), t: a.at }
 */
import { PET, type CompanionAct, type CompanionKind } from './types'
import { tNow } from '@/lib/i18n/client'

export const COMPANION_LOG = {
  color: 'text-[color:var(--log-companion,#fdc99a)] italic',
  glyph: '🐾',
} as const

/** the bits of the game store the formatter can use to turn ids into names (all optional) */
type Lookup = {
  companions?: Record<string, { name: string; owner: string; kind: CompanionKind }>
  room?: { way: { npcs: { id: string; name: string }[]; days: { activities: { id: string; title: string }[] }[] } } | null
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

/**
 * "Biscuit (Ana's dog) solved The Frozen Bell!" — from a `companion:act` {id, action, data}.
 * Pass `withOwner: false` inside the pet's own card.
 */
export function formatCompanionAct(a: Pick<CompanionAct, 'id' | 'action' | 'data'>, look: Lookup = {}, opts: { withOwner?: boolean } = {}): string {
  const c = look.companions?.[a.id]
  const kind: CompanionKind = c?.kind ?? 'claude'
  const name = c?.name ?? PET[kind].defaultName
  const animal = tNow(PET[kind].animal === 'dog' ? 'companion.dog' : 'companion.cat')
  const who = opts.withOwner === false || !c ? name : tNow('companion.act.who', { name, owner: c.owner, animal })
  const d = a.data ?? {}
  const station = str(d.title) ?? (str(d.stationId) && look.room?.way.days.flatMap((x) => x.activities).find((x) => x.id === d.stationId)?.title)
  const npc = str(d.npcName) ?? (str(d.npcId) && look.room?.way.npcs.find((x) => x.id === d.npcId)?.name)
  switch (a.action) {
    case 'walk': return tNow('companion.act.walk', { who, place: station ?? npc ?? tNow('companion.act.somewhere') })
    case 'open': return tNow('companion.act.open', { who, station: station ?? tNow('companion.act.aStation') })
    case 'think': return tNow('companion.act.think', { who })
    case 'solve': return tNow('companion.act.solve', { who, station: station ?? tNow('companion.act.aStation') })
    case 'fail': return tNow('companion.act.fail', { who, station: station ?? tNow('companion.act.aStation') })
    case 'talk': return tNow('companion.act.talk', { who, npc: npc ?? tNow('companion.act.aVillager') })
    case 'clue': return str(d.text) ? tNow('companion.act.clueText', { who, text: str(d.text)! }) : tNow('companion.act.clue', { who })
    case 'chat': return tNow('companion.act.chat', { who, text: str(d.text) ?? '…' })
    case 'emote': return tNow('companion.act.emote', { who, name: str(d.name) ?? tNow('companion.act.wiggle') })
    case 'vote': return tNow('companion.act.vote', { who, label: str(d.label) ?? tNow('companion.act.anOption') })
    case 'read': return tNow('companion.act.read', { who })
    case 'try': return tNow('companion.act.try', { who, station: station ?? tNow('companion.act.aStation') })
    case 'oracle': return tNow('companion.act.oracle', { who, station: station ?? tNow('companion.act.aStation') })
    case 'bell': return tNow('companion.act.bell', { who, station: station ?? tNow('companion.act.aStation') })
    case 'nap': return tNow('companion.act.nap', { who })
    case 'wake': return tNow('companion.act.wake', { who })
    case 'inbox': return tNow('companion.act.inbox', { who })
    case 'heard': return tNow('companion.act.heard', { who })
    default: return `${who} ${a.action}`
  }
}

/** short relative time for the card ("just now", "2m") */
export function ago(at: number, now = Date.now()) {
  const s = Math.max(0, Math.round((now - at) / 1000))
  if (s < 20) return tNow('companion.ago.now')
  if (s < 60) return `${s}s`
  const m = Math.round(s / 60)
  return m < 60 ? `${m}m` : `${Math.round(m / 60)}h`
}
