/**
 * SHARED CONTRACT — UI language. Mirrored in front-end/lib/i18n/lang.ts.
 *  en       English
 *  hi       Hindi, Devanagari script
 *  hinglish Hindi in Roman script, casual ("Chalo, pehle clue board check karte hain!")
 * Stored per user (users.lang), mirrored in the readable cookie `ff_lang` so the Next server renders the right dictionary before first paint.
 */
export type Lang = 'en' | 'hi' | 'hinglish'
export const LANGS: readonly Lang[] = ['en', 'hi', 'hinglish']
export const DEFAULT_LANG: Lang = 'en'
export const LANG_COOKIE = 'ff_lang'
export const isLang = (v: unknown): v is Lang => typeof v === 'string' && (LANGS as readonly string[]).includes(v)
/** AI prompt hint: which language/script a player-facing reply should use. */
export const LANG_PROMPT: Record<Lang, string> = {
  en: 'Reply in English.',
  hi: 'Reply in Hindi, written in Devanagari script. Keep it warm and simple.',
  hinglish: 'Reply in Hinglish: casual everyday Hindi written ONLY in Roman (English) letters, mixing in common English words, e.g. "Chalo, pehle clue board check karte hain!". Never use Devanagari.',
}
