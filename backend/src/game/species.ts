/**
 * Animal NPC species classifier (shared by scripts/set-species.ts and the waygen post-process).
 * Picks the species word that appears EARLIEST in the title, then bio, personality, name.
 * "Mabel's Beagle" → dog, "Young Walrus" → seal, "Pine Marten" → marten, "marmot" → rodent.
 */
export const SPECIES = ['cat', 'dog', 'fox', 'bird', 'owl', 'penguin', 'deer', 'rodent', 'rabbit', 'bear', 'seal', 'hoofed', 'marten'] as const
export type Species = (typeof SPECIES)[number]

const WORDS: Record<Species, string[]> = {
  cat: ['cat', 'cats', 'kitten', 'kittens', 'kitty', 'tomcat', 'mouser', 'feline'],
  dog: ['dog', 'dogs', 'puppy', 'puppies', 'pup', 'hound', 'hounds', 'beagle', 'terrier', 'collie', 'spaniel', 'sheepdog', 'husky', 'retriever', 'dachshund', 'poodle', 'corgi', 'labrador'],
  fox: ['fox', 'foxes', 'vixen', 'kit fox'],
  bird: ['bird', 'birds', 'magpie', 'magpies', 'raven', 'ravens', 'crow', 'crows', 'robin', 'pigeon', 'pigeons', 'gull', 'gulls', 'seagull', 'goose', 'geese', 'sparrow', 'wren', 'finch', 'bullfinch', 'chickadee', 'jackdaw', 'starling', 'swan', 'puffin', 'dove', 'hen', 'chicken', 'rooster', 'blackbird', 'parrot', 'duck', 'woodpecker', 'jay'],
  owl: ['owl', 'owls', 'owlet'],
  penguin: ['penguin', 'penguins'],
  deer: ['deer', 'reindeer', 'stag', 'fawn', 'elk', 'moose', 'caribou'],
  rodent: ['mouse', 'mice', 'squirrel', 'squirrels', 'marmot', 'hamster', 'rat', 'vole', 'dormouse', 'chipmunk', 'beaver', 'lemming', 'shrew', 'hedgehog'],
  rabbit: ['rabbit', 'rabbits', 'bunny', 'hare', 'hares'],
  bear: ['bear', 'bears', 'polar bear', 'bear cub'],
  seal: ['seal', 'seals', 'walrus', 'sea lion', 'sea-lion'],
  hoofed: ['pony', 'ponies', 'horse', 'horses', 'goat', 'goats', 'donkey', 'mule', 'sheep', 'lamb', 'yak', 'cow', 'foal', 'mare', 'colt', 'alpaca', 'llama'],
  marten: ['marten', 'martens', 'pine martin', 'pine-martin', 'stoat', 'ermine', 'weasel', 'otter', 'ferret', 'mink', 'badger'],
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[ -]/g, '[\\s-]')
const MATCHERS: [Species, RegExp][] = SPECIES.flatMap((sp) => WORDS[sp].map((w) => [sp, new RegExp(`\\b${escape(w)}\\b`, 'i')] as [Species, RegExp]))

/** Species whose word appears earliest in `text` (longest word wins ties), or undefined. */
export function speciesIn(text: string | undefined | null): Species | undefined {
  if (!text) return undefined
  let best: { sp: Species; at: number; len: number } | undefined
  for (const [sp, re] of MATCHERS) {
    const m = re.exec(text)
    if (!m) continue
    if (!best || m.index < best.at || (m.index === best.at && m[0].length > best.len)) best = { sp, at: m.index, len: m[0].length }
  }
  return best?.sp
}

export type SpeciesSource = { name?: string; title?: string; bio?: string; personality?: string }

/** title → bio → personality → name; undefined if nothing matches (→ generic critter). */
export function classifySpecies(n: SpeciesSource): Species | undefined {
  return speciesIn(n.title) ?? speciesIn(n.bio) ?? speciesIn(n.personality) ?? speciesIn(n.name)
}

export const isSpecies = (s: unknown): s is Species => typeof s === 'string' && (SPECIES as readonly string[]).includes(s)
