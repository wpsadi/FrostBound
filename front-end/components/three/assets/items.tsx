'use client'
/**
 * Frostbound collectible items — one charming low-poly model per AssetKey.
 * Models live in ./items/{festive,curios,mystic}.tsx and share cached geometry/materials (./items/kit).
 *
 *   <ItemModel kind="bell" glow position={[0, 0, 2]} />
 *
 * Every model is ~1 unit tall, centred on x/z and resting on y=0.
 * `glow` = "this is interactive": warm halo, ground ring, sparkles, gentle bob + spin.
 */
import { useRef, type ComponentType } from 'react'
import * as THREE from 'three'
import { useFrame, type ThreeElements } from '@react-three/fiber'
import { Sparkles } from '@react-three/drei'
import type { AssetKey } from '@/lib/game/schema'
import { FESTIVE } from './items/festive'
import { CURIOS } from './items/curios'
import { MYSTIC } from './items/mystic'
import { G, M, T, usePhase } from './items/kit'

export type ItemModelProps = { kind: AssetKey; glow?: boolean } & ThreeElements['group']

/** Registry of every item model component, keyed by AssetKey. */
export const ITEM_MODELS: Record<AssetKey, ComponentType> = { ...FESTIVE, ...CURIOS, ...MYSTIC }

export const ITEM_LABELS: Record<AssetKey, string> = {
  present: '🎁 Present',
  candycane: '🍬 Candy Cane',
  bell: '🔔 Bell',
  ornament: '🔴 Ornament',
  mitten: '🧤 Mitten',
  stocking: '🧦 Stocking',
  star: '⭐ Star',
  lantern: '🏮 Lantern',
  cookie: '🍪 Cookie',
  mug: '☕ Cocoa Mug',
  key: '🗝️ Old Key',
  book: '📕 Storybook',
  scarf: '🧣 Scarf',
  pinecone: '🌲 Pinecone',
  snowglobe: '🔮 Snow Globe',
  candle: '🕯️ Candle',
  teddy: '🧸 Teddy Bear',
  train: '🚂 Toy Train',
  nutcracker: '💂 Nutcracker',
  gingerbread: '🍪 Gingerbread Friend',
  wreath: '🎄 Wreath',
  hat: '🧶 Bobble Hat',
  letter: '✉️ Letter',
  note: '📝 Note',
  clock: '🕰️ Mantel Clock',
  ribbon: '🎀 Ribbon',
  compass: '🧭 Compass',
  map: '🗺️ Map',
  feather: '🪶 Quill Feather',
  crystal: '💎 Ice Crystal',
  gear: '⚙️ Gear',
  mask: '🎭 Masquerade Mask',
  acorn: '🌰 Acorn',
  berry: '🍒 Holly Berries',
  boot: '🥾 Winter Boot',
  snowflake: '❄️ Snowflake',
  'toy-soldier': '🪖 Toy Soldier',
  drum: '🥁 Drum',
  horn: '📯 Post Horn',
  carrot: '🥕 Carrot',
  ember: '🔥 Ember',
  rune: '🪨 Rune Stone',
  shard: '🔷 Crystal Shard',
  potion: '🧪 Potion',
  scroll: '📜 Scroll',
  pawprint: '🐾 Pawprint',
  mirror: '🪞 Mirror',
  locket: '💛 Locket',
  button: '🔘 Button',
  tag: '🏷️ Gift Tag',
}

/** "Pick me!" treatment: bob + slow spin, halo sprite, pulsing ground ring, sparkles. */
function GlowShell({ children }: { children: React.ReactNode }) {
  const body = useRef<THREE.Group>(null)
  const ring = useRef<THREE.Mesh>(null)
  const halo = useRef<THREE.Sprite>(null)
  const phase = usePhase()
  const haloMat = useRef<THREE.SpriteMaterial>(null)
  const ringMat = useRef<THREE.MeshBasicMaterial>(null)
  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime + phase
    if (body.current) {
      body.current.position.y = 0.12 + Math.sin(t * 2) * 0.06
      body.current.rotation.y += dt * 0.55
    }
    const k = (t * 0.6) % 1
    if (ring.current) ring.current.scale.setScalar(0.6 + k * 0.7)
    if (ringMat.current) ringMat.current.opacity = 0.65 * (1 - k)
    if (halo.current) halo.current.scale.setScalar(1.9 + Math.sin(t * 3) * 0.15)
    if (haloMat.current) haloMat.current.opacity = 0.42 + Math.sin(t * 3) * 0.12
  })
  return (
    <>
      <group ref={body}>{children}</group>
      <sprite ref={halo} position={[0, 0.55, -0.05]} scale={1.9} renderOrder={-1}>
        <spriteMaterial ref={haloMat} map={T.radial('rgba(255,236,180,1)', 'rgba(255,190,90,0)')} transparent opacity={0.55} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
      </sprite>
      <mesh ref={ring} geometry={G.ring(0.42, 0.5, 48)} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <meshBasicMaterial ref={ringMat} color="#ffd77a" transparent opacity={0.6} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={G.circle(0.5, 32)} material={M.flame('#ffc860', 0.18)} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]} />
      <Sparkles count={14} scale={[1.1, 1.3, 1.1]} position={[0, 0.65, 0]} size={3.5} speed={0.45} color="#fff1b8" opacity={0.9} />
    </>
  )
}

/** Small collectible prop (~1 unit tall, centered at origin, sitting on y=0). */
export function ItemModel({ kind, glow, ...props }: ItemModelProps) {
  const Model = ITEM_MODELS[kind] ?? ITEM_MODELS.present
  return <group {...props}>{glow ? <GlowShell><Model /></GlowShell> : <Model />}</group>
}
