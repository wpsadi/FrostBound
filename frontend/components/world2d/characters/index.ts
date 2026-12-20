import { textRes } from '../textres'
import { Container, Graphics, GraphicsContext, Text } from 'pixi.js'
import { ANIMAL_SPECIES, buildAnimalSpec, buildAutomatonSpec, buildSnowmanSpec, buildSpeciesSpec, buildSpiritSpec, type AnimalSpecies, type CreatureLook } from './creatures'
import { toHatShape } from './hats'
import { buildHumanoidSpec, type HumanoidLook } from './humanoid'
import { HAIR_TONES, hashStr, inkFor, mix, parseColor, shade, SKIN_TONES, themed, type Theme } from './palette'
import { Rig } from './rig'
import {
  HAT_KINDS,
  NPC_KINDS,
  type CharacterView,
  type Dir,
  type HatShape,
  type NpcKind,
  type NpcLook,
  type RigSpec,
} from './types'

export type { CharacterView, CharAnim, Gesture, Dir, HatKind, NpcKind, NpcLook, AvatarLook, NpcAccessory } from './types'
export { HAT_KINDS, NPC_KINDS } from './types'
export { ANIMAL_SPECIES, type AnimalSpecies } from './creatures'

/* ------------------------------------------------------------------ spec cache */

const SPEC_CACHE = new Map<string, RigSpec>()

function cached(key: string, build: () => RigSpec): RigSpec {
  let s = SPEC_CACHE.get(key)
  if (!s) {
    s = build()
    SPEC_CACHE.set(key, s)
  }
  return s
}

/**
 * Frees every cached GraphicsContext. Only call when NO character views are alive
 * (e.g. when the whole world is torn down / theme switch after destroying all views).
 */
export function clearCharacterCache(): void {
  const seen = new Set<GraphicsContext>()
  for (const spec of SPEC_CACHE.values()) {
    if (spec.glow) seen.add(spec.glow)
    for (const f of [spec.parts.down, spec.parts.up, spec.parts.side]) {
      for (const c of [f.torso, f.head, f.blink, f.hat, f.legL, f.legR, f.armL, f.armR, f.tail1, f.tail2, f.extra]) {
        if (c) seen.add(c)
      }
    }
  }
  for (const c of seen) c.destroy()
  SPEC_CACHE.clear()
}

/* ------------------------------------------------------------------ factories */

function pick(arr: readonly number[], h: number): number {
  return arr[h % arr.length]
}

export function createAvatar(look: { body: string; accent: string; hat: string; scarf: boolean }, theme: 'light' | 'dark'): CharacterView {
  const key = `a|${look.body}|${look.accent}|${look.hat}|${look.scarf ? 1 : 0}|${theme}`
  const spec = cached(key, () => {
    const ink = inkFor(theme)
    const coat = themed(parseColor(look.body, 0x3a6ea5), theme)
    const accent = themed(parseColor(look.accent, 0xd8323c), theme)
    const h = hashStr(`${look.body}~${look.accent}~${look.hat}`)
    const o: HumanoidLook = {
      coat,
      trim: accent,
      skin: themed(pick(SKIN_TONES, h), theme),
      hair: themed(pick(HAIR_TONES, h >>> 7), theme),
      hat: toHatShape(look.hat),
      hatMain: accent,
      hatSecond: themed(0xfff7ec, theme),
      scarf: look.scarf,
      scarfColor: accent,
      scarfStripe: mix(accent, 0xffffff, 0.55),
      ears: 'round',
      apron: null,
      glasses: false,
      hoodTrim: accent,
    }
    return buildHumanoidSpec(o, ink, theme, false)
  })
  return new Rig(spec)
}

function hatFromAccessory(acc: string): HatShape {
  switch (acc) {
    case 'beanie':
    case 'top-hat':
    case 'crown':
    case 'antlers':
      return acc
    default:
      return 'none'
  }
}

export function createNpc(
  look: {
    kind: 'human' | 'elf' | 'animal' | 'snowman' | 'spirit' | 'automaton'
    primary: string
    secondary: string
    accessory: string
    /** animal only: which creature to draw; missing/unknown → generic critter */
    species?: string | null
  },
  theme: 'light' | 'dark',
): CharacterView {
  const kind: NpcKind = (NPC_KINDS as readonly string[]).includes(look.kind) ? look.kind : 'human'
  const acc = look.accessory
  const species: AnimalSpecies | null =
    kind === 'animal' && look.species && (ANIMAL_SPECIES as readonly string[]).includes(look.species) ? (look.species as AnimalSpecies) : null
  const key = `n|${kind}|${species ?? '-'}|${look.primary}|${look.secondary}|${acc}|${theme}`
  const spec = cached(key, () => {
    const ink = inkFor(theme)
    const h = hashStr(`${kind}~${look.primary}~${look.secondary}~${acc}`)
    const festiveRed = themed(0xcf3a3f, theme)
    switch (kind) {
      case 'human':
      case 'elf': {
        const elf = kind === 'elf'
        const primary = themed(parseColor(look.primary, elf ? 0x2f8a4e : 0x8a4b6e), theme)
        const secondary = themed(parseColor(look.secondary, elf ? 0xd8323c : 0xf2c14e), theme)
        let hat: HatShape | 'hood' = acc === 'hood' ? 'hood' : hatFromAccessory(acc)
        if (elf && hat === 'none') hat = 'elfcap'
        const o: HumanoidLook = {
          coat: primary,
          trim: secondary,
          skin: themed(pick(SKIN_TONES, h), theme),
          hair: themed(pick(HAIR_TONES, h >>> 9), theme),
          hat,
          hatMain: elf ? primary : secondary,
          hatSecond: elf ? secondary : themed(0xfff7ec, theme),
          scarf: acc === 'scarf',
          scarfColor: secondary,
          scarfStripe: mix(secondary, 0xffffff, 0.5),
          ears: elf ? 'pointy' : 'round',
          apron: acc === 'apron' ? themed(0xf6f0e2, theme) : null,
          glasses: acc === 'glasses',
          hoodTrim: themed(0xfff7ec, theme),
        }
        return buildHumanoidSpec(o, ink, theme, elf)
      }
      case 'animal': {
        const o: CreatureLook = {
          primary: themed(parseColor(look.primary, 0xd9773a), theme),
          secondary: themed(parseColor(look.secondary, 0xfff1e0), theme),
          hat: acc === 'hood' ? 'beanie' : hatFromAccessory(acc),
          hatMain: festiveRed,
          scarf: acc === 'scarf',
          apron: acc === 'apron',
          glasses: acc === 'glasses',
        }
        return species ? buildSpeciesSpec(o, species, ink, theme) : buildAnimalSpec(o, ink, theme)
      }
      case 'snowman': {
        const primary = themed(parseColor(look.primary, 0xd8323c), theme)
        const secondary = themed(parseColor(look.secondary, 0x2f8a4e), theme)
        let hat: HatShape = acc === 'hood' ? 'beanie' : hatFromAccessory(acc)
        if (hat === 'none' && acc !== 'none') hat = 'top-hat' // a snowman deserves a hat
        const o: CreatureLook = { primary, secondary, hat, hatMain: secondary, scarf: true, apron: false, glasses: false }
        return buildSnowmanSpec(o, ink, theme)
      }
      case 'spirit': {
        const o: CreatureLook = {
          primary: parseColor(look.primary, theme === 'dark' ? 0x9be7ff : 0xbfe9ff),
          secondary: parseColor(look.secondary, theme === 'dark' ? 0xb48cff : 0x7fd4ff),
          hat: hatFromAccessory(acc),
          hatMain: parseColor(look.secondary, 0xb48cff),
          scarf: false,
          apron: false,
          glasses: false,
        }
        return buildSpiritSpec(o, ink, theme)
      }
      case 'automaton': {
        const o: CreatureLook = {
          primary: themed(parseColor(look.primary, 0x2f6f8a), theme),
          secondary: parseColor(look.secondary, 0x8ff0ff),
          hat: hatFromAccessory(acc),
          hatMain: festiveRed,
          scarf: false,
          apron: false,
          glasses: false,
        }
        return buildAutomatonSpec(o, ink, theme)
      }
    }
  })
  return new Rig(spec)
}

/* ------------------------------------------------------------------ dev preview */

const PREVIEW_COATS = ['#3a6ea5', '#c0392b', '#2e8b57', '#8e44ad', '#e67e22', '#34495e', '#d35480']
const PREVIEW_ACCENTS = ['#f2c14e', '#ffffff', '#e74c3c', '#7fd4ff', '#2ecc71', '#ff9ff3', '#f39c12']
const PREVIEW_NPCS: (NpcLook & { species?: AnimalSpecies })[] = [
  { kind: 'human', primary: '#7a4b8a', secondary: '#f2c14e', accessory: 'glasses' },
  { kind: 'human', primary: '#b5523b', secondary: '#f6e7c8', accessory: 'apron' },
  { kind: 'human', primary: '#3d6b5a', secondary: '#e9d8a6', accessory: 'hood' },
  { kind: 'elf', primary: '#2f8a4e', secondary: '#d8323c', accessory: 'none' },
  { kind: 'elf', primary: '#a83b5a', secondary: '#f2c14e', accessory: 'scarf' },
  { kind: 'animal', primary: '#d9773a', secondary: '#fff1e0', accessory: 'scarf' },
  { kind: 'animal', primary: '#6d6a78', secondary: '#f4efe4', accessory: 'beanie' },
  { kind: 'animal', primary: '#c58c63', secondary: '#f0d9b6', accessory: 'none', species: 'cat' },
  { kind: 'animal', primary: '#b98a5a', secondary: '#f4e6cc', accessory: 'scarf', species: 'dog' },
  { kind: 'animal', primary: '#d9773a', secondary: '#fff1e0', accessory: 'none', species: 'fox' },
  { kind: 'animal', primary: '#22252e', secondary: '#f2f0ea', accessory: 'none', species: 'bird' },
  { kind: 'animal', primary: '#8a6a4a', secondary: '#f1dfbf', accessory: 'glasses', species: 'owl' },
  { kind: 'animal', primary: '#202b35', secondary: '#f2eee5', accessory: 'scarf', species: 'penguin' },
  { kind: 'animal', primary: '#9b765c', secondary: '#e7d4b6', accessory: 'scarf', species: 'deer' },
  { kind: 'animal', primary: '#9a8a7c', secondary: '#efe2d2', accessory: 'none', species: 'rodent' },
  { kind: 'animal', primary: '#d9cfc4', secondary: '#fbf4ec', accessory: 'apron', species: 'rabbit' },
  { kind: 'animal', primary: '#f1efe9', secondary: '#dcd2c2', accessory: 'scarf', species: 'bear' },
  { kind: 'animal', primary: '#7c8794', secondary: '#d9dde2', accessory: 'beanie', species: 'seal' },
  { kind: 'animal', primary: '#a0673c', secondary: '#f1e2c8', accessory: 'none', species: 'hoofed' },
  { kind: 'animal', primary: '#6b4127', secondary: '#f3d79a', accessory: 'none', species: 'marten' },
  { kind: 'snowman', primary: '#d8323c', secondary: '#2f8a4e', accessory: 'top-hat' },
  { kind: 'spirit', primary: '#bfe9ff', secondary: '#b48cff', accessory: 'none' },
  { kind: 'spirit', primary: '#c9ffe0', secondary: '#5cffb0', accessory: 'crown' },
  { kind: 'automaton', primary: '#2f6f8a', secondary: '#8ff0ff', accessory: 'none' },
  { kind: 'automaton', primary: '#8a2f3c', secondary: '#ffd36b', accessory: 'antlers' },
]
const DIRS: readonly Dir[] = ['down', 'right', 'up', 'left']

export interface PreviewHandle {
  root: Container
  update(dt: number): void
  destroy(): void
}

/** Animated preview grid: every hat x every dir (+ walk/run/dance), then every NPC kind x every dir. */
export function previewSheetAnimated(theme: Theme): PreviewHandle {
  const root = new Container()
  root.label = 'character-preview'
  const views: CharacterView[] = []
  const cellW = 60
  const cellH = 78
  const cols = DIRS.length + 3
  const rows = HAT_KINDS.length + PREVIEW_NPCS.length
  const bg = new Graphics()
  const bgCol = theme === 'dark' ? 0x1b1830 : 0xeef4fb
  bg.rect(0, 0, cols * cellW + 120, rows * cellH + 40).fill(bgCol)
  for (let r = 0; r < rows; r++) {
    if (r % 2) bg.rect(0, 20 + r * cellH, cols * cellW + 120, cellH).fill({ color: shade(bgCol, theme === 'dark' ? 0.05 : -0.03) })
  }
  root.addChild(bg)
  const labelStyle = { fontFamily: 'ui-monospace, monospace', fontSize: 9, fill: theme === 'dark' ? 0xb7a9e0 : 0x5a4a3a }
  const place = (v: CharacterView, c: number, r: number): void => {
    v.root.position.set(120 + c * cellW + cellW / 2, 20 + r * cellH + cellH - 10)
    root.addChild(v.root)
    views.push(v)
  }
  HAT_KINDS.forEach((hat, r) => {
    const lbl = new Text({ text: `avatar / ${hat}`, style: labelStyle, resolution: textRes() })
    lbl.position.set(6, 20 + r * cellH + cellH / 2)
    root.addChild(lbl)
    const look = { body: PREVIEW_COATS[r % PREVIEW_COATS.length], accent: PREVIEW_ACCENTS[r % PREVIEW_ACCENTS.length], hat, scarf: r % 2 === 0 }
    DIRS.forEach((d, c) => {
      const v = createAvatar(look, theme)
      v.setDir(d)
      place(v, c, r)
    })
    const anims = ['walk', 'run', 'dance'] as const
    anims.forEach((a, i) => {
      const v = createAvatar(look, theme)
      v.setDir(i === 1 ? 'right' : 'down')
      v.setAnim(a)
      if (r === 0 && i === 0) v.setName('You', { me: true, subtitle: 'cocoa courier' })
      if (r === 1 && i === 0) v.setName('Mira')
      if (r === 2 && i === 2) v.setEmote('🎉')
      if (r === 3 && i === 0) v.setBubble('The lanterns flicker when we sing together!')
      place(v, DIRS.length + i, r)
    })
  })
  PREVIEW_NPCS.forEach((npc, i) => {
    const r = HAT_KINDS.length + i
    const lbl = new Text({ text: `${npc.species ?? npc.kind} / ${npc.accessory}`, style: labelStyle, resolution: textRes() })
    lbl.position.set(6, 20 + r * cellH + cellH / 2)
    root.addChild(lbl)
    DIRS.forEach((d, c) => {
      const v = createNpc(npc, theme)
      v.setDir(d)
      place(v, c, r)
    })
    const anims = ['walk', 'idle', 'dance'] as const
    anims.forEach((a, k) => {
      const v = createNpc(npc, theme)
      v.setDir(k === 0 ? 'right' : 'down')
      v.setAnim(a)
      if (k === 1) v.setName(npc.kind === 'snowman' ? 'Mr. Flurry' : npc.kind, { subtitle: npc.accessory })
      place(v, DIRS.length + k, r)
    })
  })
  // pose everything a little into its animation so a static screenshot shows motion
  for (let i = 0; i < 12; i++) for (const v of views) v.update(1 / 30)
  return {
    root,
    update(dt: number) {
      for (let i = 0; i < views.length; i++) views[i].update(dt)
    },
    destroy() {
      for (const v of views) v.destroy()
      views.length = 0
      root.destroy({ children: true })
    },
  }
}

/** Static preview grid of all hats / kinds / dirs, for screenshot checks. */
export function previewSheet(theme: 'light' | 'dark'): Container {
  return previewSheetAnimated(theme).root
}
