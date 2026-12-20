'use client'
/**
 * Emoji everywhere, even on machines without an emoji font: the root layout self-hosts
 * Noto Color Emoji (next/font, split by unicode-range so only used glyphs download) and
 * exposes it as `--font-emoji`. CSS stacks pick it up via globals.css; <canvas> text needs
 * the concrete family name + an explicit load before drawing, which these helpers provide.
 */

let cached = ''
/** The emoji font-family list (e.g. `'__Noto_Color_Emoji_x', '__Noto_Color_Emoji_Fallback_x'`). */
export function emojiFamily(): string {
  if (cached || typeof document === 'undefined') return cached
  cached = getComputedStyle(document.documentElement).getPropertyValue('--font-emoji').trim()
  return cached
}

/** Append the emoji font to a canvas font-family list (before generic families still works: per-glyph fallback). */
export function withEmoji(family: string): string {
  const e = emojiFamily()
  return e ? `${family}, ${e}` : family
}

const PICTO = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}]/u
export const hasEmoji = (text: string) => PICTO.test(text)

/**
 * Resolves once glyphs for `text` are available in `font` (a full canvas font string).
 * Returns null when nothing needs loading, so callers can skip a redraw.
 */
export function emojiReady(font: string, text: string): Promise<void> | null {
  if (typeof document === 'undefined' || !document.fonts || !hasEmoji(text) || !emojiFamily()) return null
  try {
    if (document.fonts.check(font, text)) return null
    return document.fonts.load(font, text).then(() => undefined, () => undefined)
  } catch {
    return null
  }
}
