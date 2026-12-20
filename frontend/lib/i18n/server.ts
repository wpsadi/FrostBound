import { cookies } from 'next/headers'
import { en } from './en'
import { hi } from './hi'
import { hinglish } from './hinglish'
import { makeT, type Dict } from './dict'
import { LANG_COOKIE, toLang, type Lang } from './lang'

const DICTS: Record<Lang, Dict> = { en, hi, hinglish }

/** Server components / layouts: the visitor's language from the `ff_lang` cookie (set by PATCH /api/me, login, or the picker). */
export async function getLang(): Promise<Lang> {
  return toLang((await cookies()).get(LANG_COOKIE)?.value)
}
export const dictFor = (lang: Lang): Dict => DICTS[lang]
export async function getT() {
  const lang = await getLang()
  return { lang, t: makeT(DICTS[lang]) }
}
