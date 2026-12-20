'use client'
import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useState, useTransition, type ReactNode } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { getToken } from '@/lib/api'
import { loadDict, makeT, type Dict, type DictKey, type TFn, type Vars } from './dict'
import { htmlLang, isLang, LANG_COOKIE, type Lang } from './lang'
import { apiUrl } from '@/lib/endpoint'

type Ctx = { lang: Lang; dict: Dict; t: TFn; setLang: (l: Lang) => Promise<void>; switching: boolean }
const I18nCtx = createContext<Ctx | null>(null)

/*
 * Out-of-tree fallback (separate React roots, zustand actions, toasts fired from plain functions): the provider mirrors
 * its dictionary here on the client. Never written on the server — module state there is shared between requests.
 */
let current: { lang: Lang; dict: Dict } | null = null
const listeners = new Set<() => void>()
const publish = (lang: Lang, dict: Dict) => { current = { lang, dict }; listeners.forEach((f) => f()) }

/** Translate outside React (client only). Falls back to the key until the provider has mounted. */
export function tNow(key: DictKey, vars?: Vars): string {
  return current ? makeT(current.dict)(key, vars) : key
}
export const currentLang = (): Lang => current?.lang ?? 'en'
export function onLangChange(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn) } }

function applyHtml(lang: Lang) {
  const el = document.documentElement
  el.lang = htmlLang(lang)
  el.dataset.lang = lang
}
function writeCookie(lang: Lang) {
  document.cookie = `${LANG_COOKIE}=${lang}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`
}

/**
 * Mounted once by app/layout.tsx with the language + dictionary the server already chose from the `ff_lang` cookie,
 * so the first paint is in the right language (no flicker, no second fetch).
 */
export function I18nProvider({ lang: initialLang, dict: initialDict, children }: { lang: Lang; dict: Dict; children: ReactNode }) {
  const router = useRouter()
  const [state, setState] = useState({ lang: initialLang, dict: initialDict })
  const [switching, startTransition] = useTransition()
  if (typeof window !== 'undefined' && current?.dict !== state.dict) current = { lang: state.lang, dict: state.dict }

  // the server re-rendered with a different cookie (e.g. login restored the saved language): adopt it
  const [seen, setSeen] = useState(initialLang)
  if (initialLang !== seen) { setSeen(initialLang); setState({ lang: initialLang, dict: initialDict }) }

  useEffect(() => { publish(state.lang, state.dict) }, [state])

  // Root layouts don't re-render on soft navigation: when the cookie changed underneath us (login restores the account's
  // saved language via Set-Cookie, another tab switched), adopt it on the next route change.
  const pathname = usePathname()
  useEffect(() => {
    const c = /(?:^|; )ff_lang=([^;]+)/.exec(document.cookie)?.[1]
    if (!isLang(c) || c === state.lang) return
    let live = true
    void loadDict(c).then((dict) => {
      if (!live) return
      applyHtml(c)
      setState({ lang: c, dict })
      startTransition(() => router.refresh())
    })
    return () => { live = false }
  }, [pathname, state.lang, router])

  const setLang = useCallback(async (lang: Lang) => {
    const dict = await loadDict(lang)
    writeCookie(lang)
    applyHtml(lang)
    setState({ lang, dict })
    // remember it on the account too (cookie alone would be lost on another device); fire-and-forget
    if (getToken()) {
      void fetch(apiUrl('/api/me'), { method: 'PATCH', headers: { 'content-type': 'application/json', authorization: `Bearer ${getToken()}` }, body: JSON.stringify({ lang }) }).catch(() => {})
    }
    startTransition(() => router.refresh()) // server components re-render with the new cookie
  }, [router])

  const value = useMemo<Ctx>(() => ({ ...state, t: makeT(state.dict), setLang, switching }), [state, setLang, switching])
  return <I18nCtx.Provider value={value}>{children}</I18nCtx.Provider>
}

function fallbackCtx(): Ctx {
  const dict = current?.dict ?? ({} as Dict)
  return { lang: current?.lang ?? 'en', dict, t: makeT(dict), setLang: async () => {}, switching: false }
}

/** `const t = useT(); t('login.title')` — keys are typed from en.ts. */
export function useT(): TFn {
  const ctx = useContext(I18nCtx)
  return ctx ? ctx.t : fallbackCtx().t
}

/** Current language + switcher (used by <LanguagePicker/>). */
export function useLang() {
  const ctx = useContext(I18nCtx)
  const c = ctx ?? fallbackCtx()
  return { lang: c.lang, setLang: c.setLang, switching: c.switching }
}

/**
 * Sentences with styled parts stay ONE key so translators can reorder words:
 * `rich(t('invite.banner.invited'), { host: <b>{h}</b>, title: <i>{x}</i> })`. Call t() without vars for the rich slots.
 */
export function rich(template: string, parts: Record<string, ReactNode>): ReactNode {
  return template.split(/(\{\w+\})/).map((p, i) => {
    const k = /^\{(\w+)\}$/.exec(p)?.[1]
    return k && k in parts ? <Fragment key={i}>{parts[k]}</Fragment> : p
  })
}
