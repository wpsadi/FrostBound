import type { Container, GraphicsContext } from 'pixi.js'
import type { Theme } from './palette'

export type Dir = 'down' | 'up' | 'left' | 'right'
export type CharAnim = 'idle' | 'walk' | 'run' | 'dance'
/** One-shot body gestures layered over idle/walk (ignored while dancing). */
export type Gesture = 'hop' | 'stretch' | 'sip' | 'look' | 'laugh' | 'flinch'
export type { Theme }

export interface CharacterView {
  root: Container
  setDir(d: Dir): void
  setAnim(a: CharAnim): void
  setName(name: string, opts?: { me?: boolean; subtitle?: string }): void
  setEmote(emoji: string | null): void
  setBubble(text: string | null): void
  /** Play a one-shot gesture (hop, stretch, sip cocoa, look around, laugh, flinch). */
  gesture(g: Gesture): void
  update(dtSeconds: number): void
  destroy(): void
}

export type HatKind = 'beanie' | 'santa' | 'antlers' | 'top-hat' | 'earmuffs' | 'crown' | 'none'
export const HAT_KINDS: readonly HatKind[] = ['beanie', 'santa', 'antlers', 'top-hat', 'earmuffs', 'crown', 'none']

/** Internal superset of hats (NPC-only extras). */
export type HatShape = HatKind | 'elfcap'

export interface AvatarLook {
  body: string
  accent: string
  hat: string
  scarf: boolean
}

export type NpcKind = 'human' | 'elf' | 'animal' | 'snowman' | 'spirit' | 'automaton'
export const NPC_KINDS: readonly NpcKind[] = ['human', 'elf', 'animal', 'snowman', 'spirit', 'automaton']
export type NpcAccessory = 'scarf' | 'beanie' | 'top-hat' | 'crown' | 'apron' | 'glasses' | 'hood' | 'antlers' | 'none'

export interface NpcLook {
  kind: NpcKind
  primary: string
  secondary: string
  accessory: string
}

/** Drawing facings. 'left' is 'side' mirrored. */
export type Facing = 'down' | 'up' | 'side'

export interface FacingParts {
  torso: GraphicsContext
  head: GraphicsContext
  /** closed-eye overlay drawn on top of head, null = never blinks */
  blink: GraphicsContext | null
  hat: GraphicsContext | null
  legL: GraphicsContext | null
  legR: GraphicsContext | null
  /** screen-left arm (for 'side': the far arm, drawn behind torso) */
  armL: GraphicsContext | null
  armR: GraphicsContext | null
  tail1: GraphicsContext | null
  tail2: GraphicsContext | null
  extra: GraphicsContext | null
}

export interface Anchor {
  x: number
  y: number
  behind: boolean
  rot: number
}

export type Gait = 'biped' | 'waddle' | 'stiff' | 'float'
export type PuffKind = 'breath' | 'steam' | 'sparkle' | 'snowflake'
export type TailStyle = 'scarf' | 'wag' | 'wisp'

export interface RigSpec {
  parts: Record<Facing, FacingParts>
  gait: Gait
  neckY: number
  hipY: number
  shoulderY: number
  legSpread: number
  /** shoulder x offset for down/up facings */
  armSpread: number
  /** resting outward rotation of arms in down/up facings */
  armBase: number
  tail: Record<Facing, Anchor> | null
  tailLen: number
  tailStyle: TailStyle
  extra: Record<Facing, Anchor> | null
  glow: GraphicsContext | null
  glowAdd: boolean
  shadowScale: number
  hover: number
  puff: PuffKind
  puffTint: number
  /** puff spawn point (root coords, before mirroring) */
  mouth: Record<Facing, { x: number; y: number }>
  alpha: number
  /** y of the top of the head + hat, used to stack name tag / bubble */
  topY: number
  theme: Theme
}
