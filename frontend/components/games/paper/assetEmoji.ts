import type { AssetKey } from '@/lib/game/schema'

/** an emoji stand-in for each 3D item model, for the paper (2D) stations */
const ASSET_EMOJI: Record<AssetKey, string> = {
  present: '🎁', candycane: '🍬', bell: '🔔', ornament: '🔴', mitten: '🧤', stocking: '🧦', star: '⭐', lantern: '🏮', cookie: '🍪', mug: '☕',
  key: '🗝️', book: '📕', scarf: '🧣', pinecone: '🌲', snowglobe: '🔮', candle: '🕯️', teddy: '🧸', train: '🚂', nutcracker: '💂', gingerbread: '🍪',
  wreath: '🎄', hat: '🎩', letter: '✉️', note: '📝', clock: '🕰️', ribbon: '🎀', compass: '🧭', map: '🗺️', feather: '🪶', crystal: '💎',
  gear: '⚙️', mask: '🎭', acorn: '🌰', berry: '🍒', boot: '🥾', snowflake: '❄️', 'toy-soldier': '💂', drum: '🥁', horn: '📯', carrot: '🥕',
  ember: '🔥', rune: '🔣', shard: '🔷', potion: '🧪', scroll: '📜', pawprint: '🐾', mirror: '🪞', locket: '📿', button: '🔘', tag: '🏷️',
}
export const assetEmoji = (k: string): string => ASSET_EMOJI[k as AssetKey] ?? '⭐'
