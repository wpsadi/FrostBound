/**
 * Game-term glossary for story / AI translation (keeps every translated tale using the same words).
 * If front-end/lib/i18n/GLOSSARY.md exists, its table rows are merged in (front-end UI strings win), so the
 * UI chrome and the story text say "Clue Card" the same way. See also LANG_STYLE below (tone guide per language).
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Lang } from './lang'

type Term = { en: string; hi: string; hinglish: string; note?: string }

/** Built-in defaults (backend-owned). Names of people / NPCs / places are NEVER translated — see LANG_STYLE. */
export const TERMS: Term[] = [
  { en: 'Snow Oracle', hi: 'हिम-ओरेकल', hinglish: 'Snow Oracle', note: 'the hint spirit' },
  { en: 'station', hi: 'स्टेशन', hinglish: 'station', note: 'a mini-game spot in the village' },
  { en: 'clue', hi: 'सुराग', hinglish: 'clue' },
  { en: 'Clue Cards', hi: 'सुराग कार्ड', hinglish: 'Clue Cards' },
  { en: 'clue board', hi: 'सुराग बोर्ड', hinglish: 'clue board' },
  { en: 'Trickster', hi: 'नटखट', hinglish: 'Trickster' },
  { en: 'prank', hi: 'शरारत', hinglish: 'prank / shararat' },
  { en: 'bonfire', hi: 'अलाव', hinglish: 'bonfire' },
  { en: 'evening vote', hi: 'शाम का वोट', hinglish: 'shaam ka vote' },
  { en: 'twist', hi: 'मोड़', hinglish: 'twist' },
  { en: 'finale', hi: 'अंतिम अध्याय', hinglish: 'finale' },
  { en: 'storybook', hi: 'कहानी की किताब', hinglish: 'storybook' },
  { en: 'chapter', hi: 'अध्याय', hinglish: 'chapter' },
  { en: 'Day', hi: 'दिन', hinglish: 'Din', note: '"Day 2" → "दिन 2" / "Din 2"' },
  { en: 'friends', hi: 'दोस्त', hinglish: 'dost / doston' },
  { en: 'villager', hi: 'गाँव वाले', hinglish: 'gaon waale' },
  { en: 'meter', hi: 'मीटर', hinglish: 'meter' },
  { en: 'cipher', hi: 'गुप्त संदेश', hinglish: 'cipher / secret code' },
  { en: 'riddle', hi: 'पहेली', hinglish: 'paheli' },
  { en: 'cocoa', hi: 'कोको', hinglish: 'cocoa' },
  { en: 'snowball', hi: 'बर्फ़ का गोला', hinglish: 'snowball' },
  { en: 'lantern', hi: 'लालटेन', hinglish: 'lantern' },
  { en: 'Christmas', hi: 'क्रिसमस', hinglish: 'Christmas' },
  { en: 'Winter Eve', hi: 'शीत संध्या', hinglish: 'Winter Eve' },
  { en: 'host', hi: 'मेज़बान', hinglish: 'host' },
  { en: 'role', hi: 'भूमिका', hinglish: 'role' },
]

/** Tone guide per language — used by the way translator AND every live AI prompt (npc / narrator / judges). */
export const LANG_STYLE: Record<Lang, string> = {
  en: 'English. Warm, witty, cosy.',
  hi: `Natural, warm, simple modern Hindi in Devanagari script (the Hindi a family uses at home, not stiff Sanskritised or legal Hindi). Common English loan words that Indians use every day (vote, meter, cocoa, Christmas) may be written in Devanagari (वोट, मीटर). Keep the story's magic and humour. Use "तुम" (friendly) for the players.`,
  hinglish: `Hinglish: casual, warm, everyday Hindi written ONLY in Roman (Latin) letters, freely mixing in common English words the way friends text in India ("Arre yaar, yeh clue toh ekdum mast hai!", "Chalo, bonfire pe milte hain"). NEVER use Devanagari characters. Readable phonetic spelling (hai, nahi, kya, bahut, thoda, chalo, dekho). Keep it playful, not formal.`,
}

/** Rules shared by every translation (way text, chapters, live lines). */
export const NAME_RULE = 'Keep every personal name, character name, player name, pet name and invented place name exactly as written in the original (Latin letters, same spelling) — never translate or transliterate names. Keep emojis, numbers, punctuation like “quotes” and *stage actions* in place (translate the words inside them).'

let fileTerms: Term[] | null = null
let fileMtime = 0
const GLOSSARY_MD = join(import.meta.dir, '..', '..', '..', 'front-end', 'lib', 'i18n', 'GLOSSARY.md')
/** Parses markdown table rows `| en | hi | hinglish | note? |` from the shared glossary, if present. */
function loadFileTerms(): Term[] {
  try {
    if (!existsSync(GLOSSARY_MD)) return []
    const m = statSync(GLOSSARY_MD).mtimeMs
    if (fileTerms && m === fileMtime) return fileTerms
    const out: Term[] = []
    for (const line of readFileSync(GLOSSARY_MD, 'utf8').split('\n')) {
      const cells = line.split('|').map((c) => c.trim())
      if (cells.length < 5) continue
      const [, en, hi, hinglish, note] = cells
      if (!en || !hi || !hinglish || /^-+$/.test(en.replace(/:/g, '')) || /^(en|english|term)$/i.test(en)) continue
      out.push({ en: en.replace(/[*`]/g, ''), hi: hi.replace(/[*`]/g, ''), hinglish: hinglish.replace(/[*`]/g, ''), note: note || undefined })
    }
    fileTerms = out; fileMtime = m
    return out
  } catch { return [] }
}

export function glossary(): Term[] {
  const fromFile = loadFileTerms()
  const seen = new Set(fromFile.map((t) => t.en.toLowerCase()))
  return [...fromFile, ...TERMS.filter((t) => !seen.has(t.en.toLowerCase()))]
}

/** Compact glossary block for a prompt. */
export function glossaryBlock(lang: Lang): string {
  if (lang === 'en') return ''
  return 'GLOSSARY (always use these renderings for game terms):\n' + glossary().map((t) => `${t.en} → ${t[lang]}`).join('; ')
}

/**
 * The line appended to every live player-facing AI prompt (NPC replies, narration, hints, judge feedback).
 * Empty for English so existing prompts stay byte-identical.
 */
export function langDirective(lang: Lang | undefined | null): string {
  if (!lang || lang === 'en') return ''
  return `\nLANGUAGE: Write your whole player-facing reply in ${lang === 'hi' ? 'Hindi (Devanagari script)' : 'Hinglish (Roman letters only)'}. Style: ${LANG_STYLE[lang]} ${NAME_RULE} ${glossaryBlock(lang)}`
}

export const DEVANAGARI = /[\u0900-\u097F]/
export const devanagariShare = (s: string) => {
  const letters = s.match(/\p{L}/gu) ?? []
  if (!letters.length) return 0
  return letters.filter((c) => DEVANAGARI.test(c)).length / letters.length
}
