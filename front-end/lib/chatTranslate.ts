'use client'
/**
 * Live chat translation — client side. The server always sends the ORIGINAL line first (`chat`, with id + src),
 * then `chat:tr {id, lang, text}` for players who read another language (net.ts merges it into the line's `tr`).
 * Display rule: chatText(line, myLang, showOriginal).
 */
import { create } from 'zustand'
import type { Lang } from './i18n/lang'

export type TranslatableLine = { text: string; src?: Lang; tr?: Partial<Record<Lang, string>> }

/** The translation for `myLang` when there is one (and it differs from the original), else null. */
export function translationOf(line: TranslatableLine, myLang: Lang): string | null {
  if (!line.tr || line.src === myLang) return null
  const t = line.tr[myLang]
  return t && t !== line.text ? t : null
}

/** What to show for a chat line: the translation into my language, unless I asked to see originals. */
export function chatText(line: TranslatableLine, myLang: Lang, showOriginal = false): string {
  if (showOriginal) return line.text
  return translationOf(line, myLang) ?? line.text
}

/** Language names, as each reader would say them ("translated from …"). */
export const LANG_LABEL: Record<Lang, Record<Lang, string>> = {
  en: { en: 'English', hi: 'Hindi', hinglish: 'Hinglish' },
  hi: { en: 'अंग्रेज़ी', hi: 'हिन्दी', hinglish: 'हिंग्लिश' },
  hinglish: { en: 'English', hi: 'Hindi', hinglish: 'Hinglish' },
}

// ---------------- "Show original messages" (per player, localStorage) ----------------
const KEY = 'fb.chat.showOriginal'
function load(): boolean {
  try { return typeof window !== 'undefined' && window.localStorage.getItem(KEY) === '1' } catch { return false }
}
export const useChatTrPrefs = create<{ showOriginal: boolean; setShowOriginal(v: boolean): void }>((set) => ({
  showOriginal: load(),
  setShowOriginal: (v) => {
    try { window.localStorage.setItem(KEY, v ? '1' : '0') } catch { /* private mode: session only */ }
    set({ showOriginal: v })
  },
}))
export const useShowOriginal = () => useChatTrPrefs((s) => s.showOriginal)
export const showOriginalNow = () => useChatTrPrefs.getState().showOriginal

// ---------------- translations arriving (for things outside the chat store, e.g. pet speech bubbles) ----------------
type TrListener = (m: { id: string; lang: Lang; text: string }) => void
const trListeners = new Set<TrListener>()
export function onChatTr(fn: TrListener): () => void { trListeners.add(fn); return () => { trListeners.delete(fn) } }
export function emitChatTr(m: { id: string; lang: Lang; text: string }) {
  for (const fn of trListeners) { try { fn(m) } catch (e) { console.error('[chat:tr] listener failed', e) } }
}
