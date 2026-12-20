import type { Dict, DictKey } from './en'
import type { Lang } from './lang'

export type { Dict, DictKey } from './en'
export type Vars = Record<string, string | number>

/** "Hello {name}" + {name:'Ivy'} → "Hello Ivy". Unknown placeholders stay visible so they're easy to spot. */
export function format(template: string, vars?: Vars): string {
  if (!vars) return template
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m))
}

export type TFn = (key: DictKey, vars?: Vars) => string
export const makeT = (dict: Dict): TFn => (key, vars) => format(dict[key] ?? key, vars)

/** Lazy per-language chunks: a page only ships the dictionary it renders (the server hands it over in the RSC payload). */
export function loadDict(lang: Lang): Promise<Dict> {
  switch (lang) {
    case 'hi': return import('./hi').then((m) => m.hi)
    case 'hinglish': return import('./hinglish').then((m) => m.hinglish)
    default: return import('./en').then((m) => m.en)
  }
}
