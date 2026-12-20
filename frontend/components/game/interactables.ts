import type { Vec3 } from '@/lib/game/protocol'

export type Interactable = { kind: 'activity' | 'npc' | 'vote' | 'clues' | 'book'; id: string; label: string; pos: Vec3; radius: number }

/** Module-level registry rebuilt by <Interactables/> whenever the room/day changes; read by the local player each frame. */
export const registry: { list: Interactable[] } = { list: [] }

export function nearest(x: number, z: number): Interactable | null {
  let best: Interactable | null = null
  let bestD = Infinity
  for (const it of registry.list) {
    const d = Math.hypot(it.pos[0] - x, it.pos[2] - z)
    if (d < it.radius && d < bestD) { best = it; bestD = d }
  }
  return best
}
