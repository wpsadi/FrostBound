/**
 * Port of components/game/Interactables.tsx registry logic (no three.js): fills the shared
 * interactables registry that `nearest()` reads, and derives station status / icons.
 */
import { npcPositions, PLAZA, stationPositions, ZONE_LIST, type Vec3 } from '@/components/three/world/layout'
import { registry, type Interactable } from '@/components/game/interactables'
import type { AssetKey, Zone } from '@/lib/game/schema'
import type { PublicActivity } from '@/lib/game/public'
import type { ClientNpc, useGame } from '@/lib/store'

type GameState = ReturnType<typeof useGame.getState>
type Room = NonNullable<GameState['room']>

export type StationInfo = { a: PublicActivity; pos: Vec3; index: number }
export type NpcInfo = { n: ClientNpc; pos: Vec3 }
export type StationStatus = 'open' | 'done' | 'failed' | 'locked'

export function currentDay(room: Room | null) {
  return room ? room.way.days[(room.day ?? 1) - 1] ?? null : null
}

export function stationsOf(room: Room | null): StationInfo[] {
  const day = currentDay(room)
  if (!day) return []
  const pos = stationPositions(day.zone)
  return day.activities.map((a, i) => ({ a, pos: pos[i] ?? pos[0]!, index: i }))
}

export function npcsOf(room: Room | null): NpcInfo[] {
  const way = room?.way
  if (!way) return []
  const byZone = new Map<Zone, ClientNpc[]>()
  for (const n of way.npcs) byZone.set(n.zone, [...(byZone.get(n.zone) ?? []), n])
  const out: NpcInfo[] = []
  for (const z of ZONE_LIST) {
    const list = byZone.get(z) ?? []
    const ps = npcPositions(z, list.length)
    list.forEach((n, i) => out.push({ n, pos: ps[i]! }))
  }
  return out
}

export function stationStatus(room: Room, id: string): StationStatus {
  const playing = room.status === 'playing'
  const phase = room.phase
  const s = room.activities[id]
  return !playing || phase === 'intro' ? 'locked' : s?.status === 'done' ? 'done' : s?.status === 'failed' ? 'failed' : phase === 'activities' ? 'open' : 'locked'
}

export function rebuildRegistry(room: Room | null) {
  const list: Interactable[] = []
  if (room) {
    const phase = room.phase
    const playing = room.status === 'playing'
    if (playing && phase === 'activities') for (const s of stationsOf(room)) list.push({ kind: 'activity', id: s.a.id, label: s.a.title, pos: s.pos, radius: 2.6 })
    for (const { n, pos } of npcsOf(room)) list.push({ kind: 'npc', id: n.id, label: `Talk to ${n.name}`, pos, radius: 2.4 })
    list.push({ kind: 'vote', id: 'vote', label: phase === 'vote' ? 'Cast your vote at the bonfire' : phase === 'finale' ? 'Unmask the Trickster' : 'The bonfire circle', pos: PLAZA.voteCircle, radius: 3.6 })
    list.push({ kind: 'clues', id: 'clues', label: 'Read the clue board', pos: PLAZA.clueBoard, radius: 3 })
    list.push({ kind: 'book', id: 'book', label: 'Open the storybook', pos: PLAZA.storyBook, radius: 3 })
  }
  registry.list = list
}

const ASSET_EMOJI: Partial<Record<AssetKey, string>> = {
  present: '🎁', candycane: '🍬', bell: '🔔', ornament: '🔴', mitten: '🧤', stocking: '🧦', star: '⭐', lantern: '🏮', cookie: '🍪', mug: '☕',
  key: '🗝️', book: '📕', scarf: '🧣', pinecone: '🌲', snowglobe: '🔮', candle: '🕯️', teddy: '🧸', train: '🚂', nutcracker: '💂', gingerbread: '🍪',
  wreath: '🎄', hat: '🎩', letter: '✉️', note: '📝', clock: '🕰️', ribbon: '🎀', compass: '🧭', map: '🗺️', feather: '🪶', crystal: '💎',
  gear: '⚙️', mask: '🎭', acorn: '🌰', berry: '🍒', boot: '🥾', snowflake: '❄️', 'toy-soldier': '💂', drum: '🥁', horn: '📯', carrot: '🥕',
  ember: '🔥', rune: '🔣', shard: '🔷', potion: '🧪', scroll: '📜', pawprint: '🐾', mirror: '🪞', locket: '📿', button: '🔘', tag: '🏷️',
}

/** Same asset choice as Interactables.iconFor, as an emoji. */
export function stationEmoji(a: PublicActivity): string {
  const d = a.data as Record<string, unknown>
  let key: AssetKey | null = null
  for (const k of ['treasure', 'goalAsset', 'catchItem', 'asset']) if (typeof d[k] === 'string') { key = d[k] as AssetKey; break }
  if (!key && (a.kind === 'hidden' || a.kind === 'mix')) {
    const list = (d.items ?? d.ingredients) as { asset: AssetKey }[] | undefined
    if (list?.[0]) key = list[0].asset
  }
  if (!key) {
    const byKind: Record<string, AssetKey> = { cipher: 'rune', riddle: 'scroll', sequence: 'bell', rhythm: 'drum', match: 'mitten', sort: 'present', route: 'compass', quiz: 'book', fib: 'mask', sketch: 'feather', pitch: 'mug', count: 'ornament' }
    key = byKind[a.kind] ?? 'star'
  }
  return ASSET_EMOJI[key] ?? '⭐'
}
