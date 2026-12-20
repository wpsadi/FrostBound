# world2d/characters

Procedural, animated chibi characters for the 2D village (PixiJS v8). No image assets: everything is drawn with `GraphicsContext`, cached per look + theme, and shared between instances.

## API (`index.ts`)

```ts
createAvatar({ body, accent, hat, scarf }, theme): CharacterView
createNpc({ kind, primary, secondary, accessory }, theme): CharacterView

interface CharacterView {
  root: Container                 // origin = feet; sort by root.y
  setDir('down'|'up'|'left'|'right')
  setAnim('idle'|'walk'|'run'|'dance')
  setName(name, { me?, subtitle? }) // wood (light) / iron+violet (dark) pill; '' hides it
  setEmote(emoji | null)          // pops, wobbles, floats, clears itself after 3.5 s
  setBubble(text | null)          // parchment bubble, max 180 px, wraps, clears itself after 7 s
  gesture('hop'|'stretch'|'sip'|'look'|'laugh'|'flinch') // one-shot body gesture over idle/walk (ignored while dancing)
  update(dtSeconds)               // call every frame; allocation-free
  destroy()
}

previewSheet(theme): Container               // static grid (all hats, kinds, dirs, anims)
previewSheetAnimated(theme): { root, update(dt), destroy() }
clearCharacterCache()                          // only when no views are alive
HAT_KINDS, NPC_KINDS                           // handy for pickers
```

- Colours accept any CSS colour string (`'#c0392b'`, `'crimson'`). Bad input falls back to a default colour.
- Avatar hats: `beanie | santa | antlers | top-hat | earmuffs | crown | none`.
- NPC kinds: `human | elf | animal | snowman | spirit | automaton`.
- NPC accessories: `scarf | beanie | top-hat | crown | apron | glasses | hood | antlers | none`. Elves with `none` get a belled elf cap. Snowmen always wear a scarf (`primary`, striped with `secondary`) and get a top hat unless the accessory is `none`.
- Size: about 48 px from feet to hat at zoom 1. The overlay (name, bubble, emote) sits above the head in `root` space and is never mirrored.
- Life details: breathing, blinks, head tilts, breath puffs in the cold, snow kicked up when running, a fluttering scarf, a wagging critter tail, a ticking wind-up key, and a flickering glow on spirits (additive blend in dark theme).
- Dark theme: cooler, desaturated tints, a faint blue rim light, glowing spirit and automaton eyes.

## Notes for the world engine

- `import` this module only on the client, for example inside the Pixi bootstrap that you load with `dynamic(..., { ssr: false })`.
- For depth sorting, set `view.root.zIndex = view.root.y` and turn on `sortableChildren` on the actor layer, or sort it yourself.
- Pass `dt` in seconds. It is clamped to 0.1 s.
- `setAnim('dance')` spins through all four directions on its own. `setDir` while dancing is remembered and applied when the dance ends.
