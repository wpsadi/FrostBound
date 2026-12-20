/**
 * SHARED CONTRACT — UI language. Mirrored in backend/src/i18n/lang.ts.
 *  en       English
 *  hi       Hindi, Devanagari script
 *  hinglish Hindi in Roman script, casual ("Chalo, pehle clue board check karte hain!") — recommended for Hindi speakers
 * Persisted per user (PATCH /api/me {lang}) and in the readable cookie `ff_lang`, which the root layout reads before first paint.
 */
export type Lang = 'en' | 'hi' | 'hinglish'
export const LANGS: readonly Lang[] = ['en', 'hi', 'hinglish']
export const DEFAULT_LANG: Lang = 'en'
export const LANG_COOKIE = 'ff_lang'
export const isLang = (v: unknown): v is Lang => typeof v === 'string' && (LANGS as readonly string[]).includes(v)
export const toLang = (v: unknown): Lang => (isLang(v) ? v : DEFAULT_LANG)

/** Value for <html lang>. Hinglish is Hindi in Latin script (BCP 47 `hi-Latn`), so it keeps the Latin font stack. */
export const htmlLang = (l: Lang) => (l === 'hinglish' ? 'hi-Latn' : l)

/** Each option named in its own language/script, so anyone can find theirs. */
export const LANG_NAME: Record<Lang, string> = { en: 'English', hi: 'हिन्दी', hinglish: 'Hinglish' }

/** Does this browser speak Hindi? (drives the one-time "try Hinglish" chip; never an auto-switch) */
export const prefersHindi = (navLang: string | undefined | null) => !!navLang && navLang.toLowerCase().startsWith('hi')

/** After login: adopt the account's saved language as the readable `ff_lang` cookie (the backend lives on another origin, so it cannot set it). */
export function adoptAccountLang(lang: string | null | undefined) {
  if (!isLang(lang) || typeof document === 'undefined') return
  document.cookie = `${LANG_COOKIE}=${lang}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`
}
