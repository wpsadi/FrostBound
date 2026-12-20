'use client'
/**
 * The villager buddy's lines (server msg `buddy:say`, see backend/src/game/villagerBuddy.ts).
 * One-shot events kept outside React state: the world engine (world2d/life.ts BuddyWalk) consumes them by seq
 * and shows a bubble + gesture over that villager. While a panel covers the village (a station, the bonfire),
 * the line also comes as a small toast so it is never lost.
 */
import type { BuddyMood, ServerMsg } from './game/protocol'
import { useGame } from './store'

export type BuddyLine = { seq: number; npcId: string; name: string; text: string; mood: BuddyMood; at: number }

export const buddyFx = {
  says: [] as BuddyLine[],
  seq: 0,
}

/** true when handled (net.ts calls this before its own switch) */
export function handleBuddy(m: ServerMsg): boolean {
  if (m.t !== 'buddy:say') return false
  buddyFx.says.push({ seq: ++buddyFx.seq, npcId: m.npcId, name: m.name, text: m.text, mood: m.mood, at: Date.now() })
  if (buddyFx.says.length > 8) buddyFx.says.splice(0, buddyFx.says.length - 8)
  const g = useGame.getState()
  const covered = g.panel && g.panel.kind !== 'npc'
  if (covered || m.mood === 'bye') g.toast(`🏮 ${m.name.split(' ')[0]}: ${m.text}`, m.mood === 'cheer' ? 'good' : 'info')
  return true
}
