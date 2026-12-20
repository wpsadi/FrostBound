'use client'
/**
 * Chat translation UI bits (logic in lib/chatTranslate.ts):
 *  <TranslatedTag line/>        "translated from Hinglish ⓘ" — tap to peek at the other version inline
 *  <ChatTranslationSetting/>    Menu › Settings toggle "Show original messages"
 */
import { useId, useState } from 'react'
import { useLang } from '@/lib/i18n/client'
import type { Lang } from '@/lib/i18n/lang'
import { LANG_LABEL, translationOf, useChatTrPrefs, useShowOriginal, type TranslatableLine } from '@/lib/chatTranslate'
import { sfx } from '@/lib/audio/sfx'

const COPY: Record<Lang, { from: (l: string) => string; orig: (l: string) => string; showTr: string; setting: string; hint: string }> = {
  en: { from: (l) => `translated from ${l}`, orig: (l) => `original · ${l}`, showTr: 'tap for translation', setting: 'Show original messages', hint: "Friends' chat stays in the language they wrote it in" },
  hi: { from: (l) => `${l} से अनुवादित`, orig: (l) => `मूल · ${l}`, showTr: 'अनुवाद देखें', setting: 'मूल संदेश दिखाएँ', hint: 'दोस्तों की चैट उसी भाषा में रहेगी जिसमें लिखी गई' },
  hinglish: { from: (l) => `${l} se translate kiya`, orig: (l) => `original · ${l}`, showTr: 'translation dekho', setting: 'Original messages dikhao', hint: 'Dosto ki chat usi language mein rahegi jisme likhi thi' },
}

/** Renders nothing unless this line has a translation for me. Tap toggles the other version (original ⇄ translation). */
export function TranslatedTag({ line, className = '' }: { line: TranslatableLine; className?: string }) {
  const { lang } = useLang()
  const showOriginal = useShowOriginal()
  const [open, setOpen] = useState(false)
  const tr = translationOf(line, lang)
  if (!tr) return null
  const c = COPY[lang]
  const srcName = LANG_LABEL[lang][line.src ?? 'en']
  const label = showOriginal ? c.orig(srcName) : c.from(srcName)
  const other = showOriginal ? tr : line.text
  return (
    <span className={`inline ${className}`}>
      <button type="button" aria-expanded={open} title={showOriginal ? c.showTr : line.text}
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); sfx.play('tick', { volume: 0.3 }) }}
        className="ml-1 inline-flex items-center gap-0.5 rounded-full px-1 align-baseline text-[10px] italic leading-tight opacity-60 transition hover:opacity-100 focus-visible:opacity-100">
        {label} <span aria-hidden className="not-italic">ⓘ</span>
      </button>
      {open && <span className="ml-1 rounded bg-black/10 px-1 text-[0.92em] italic opacity-80" lang={showOriginal ? undefined : line.src === 'hi' ? 'hi' : line.src === 'hinglish' ? 'hi-Latn' : 'en'}>“{other}”</span>}
    </span>
  )
}

/** Menu › Settings: "Show original messages" (stored per browser). */
export function ChatTranslationSetting() {
  const { lang } = useLang()
  const on = useShowOriginal()
  const set = useChatTrPrefs((s) => s.setShowOriginal)
  const id = useId()
  const c = COPY[lang]
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 text-[13px] font-semibold phone-l:py-0.5 phone-l:text-xs" title={c.hint}>
      <span aria-hidden className="w-5 shrink-0 text-center">🌐</span>
      <span className="min-w-0 flex-1 truncate">{c.setting}</span>
      <input id={id} type="checkbox" role="switch" checked={on} onChange={(e) => { set(e.target.checked); sfx.play('tick', { volume: 0.4 }) }}
        className="h-4 w-4 accent-[var(--glow,#ffd68a)]" />
    </label>
  )
}
