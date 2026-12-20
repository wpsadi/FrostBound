'use client'
/**
 * Live collaboration beats (server msgs npc:say / npc:pinned / help, see backend/src/game/collab.ts).
 * One-shot events, kept outside React state: the world engine and the minimap read them per frame.
 */
import type { ServerMsg } from './game/protocol'
import { useGame } from './store'
import { sfx } from './audio/sfx'
import { tNow } from '@/lib/i18n/client'

export type HelpCall = { u: string; activityId: string; title: string; at: number }
export type Overheard = { seq: number; npcId: string; u: string; text: string; at: number }

/** a call for help glows on the station + minimap this long */
export const HELP_SHOW_MS = 25_000
/** friends within this many tiles (world units) of a villager overhear their reply */
export const OVERHEAR_R = 6

export const collab = {
  /** activityId -> the latest call for help there (received time) */
  help: new Map<string, HelpCall>(),
  /** recent overheard villager lines, newest last (the engine consumes by seq) */
  says: [] as Overheard[],
  seq: 0,
}

export function helpActive(activityId: string, now = Date.now()): HelpCall | null {
  const h = collab.help.get(activityId)
  return h && now - h.at < HELP_SHOW_MS ? h : null
}

/** true when handled (net.ts calls this before its own switch) */
export function handleCollab(m: ServerMsg): boolean {
  const g = useGame.getState()
  const meName = g.user?.username
  switch (m.t) {
    case 'npc:say':
      collab.says.push({ seq: ++collab.seq, npcId: m.npcId, u: m.u, text: m.text, at: Date.now() })
      if (collab.says.length > 12) collab.says.splice(0, collab.says.length - 12)
      return true
    case 'npc:pinned':
      if (m.u === meName) g.toast(tNow('toast.collab.pinnedMe'), 'good')
      else g.toast(tNow('toast.collab.pinnedBy', { name: m.u, npc: m.npcName }), 'info')
      sfx.paper('flip', { volume: m.u === meName ? 0.6 : 0.4 })
      return true
    case 'help':
      collab.help.set(m.activityId, { u: m.u, activityId: m.activityId, title: m.title, at: Date.now() })
      if (m.u === meName) g.toast(tNow('toast.collab.bellMe'), 'good')
      else if (!g.presence[m.activityId]?.includes(meName ?? '')) g.toast(tNow('toast.collab.bellHelp', { name: m.u, title: m.title }), 'magic')
      return true
  }
  return false
}
