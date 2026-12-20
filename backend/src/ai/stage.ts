/**
 * Stage-direction stripper. The models love to decorate speech with "*leans in, voice low*", "(muffled voice)" or
 * "[whispering]". The game shows only the words people say, so every AI text channel (NPC chat, hints, judges,
 * narrator, villager voices) goes through `stripStage`. Mirrored by front-end/lib/stage.ts — keep both in sync.
 *
 * Conservative on purpose: `*...*` and `[...]` (short, with letters) are always directions; `(...)` only when it
 * reads like an action or tone ("(softly)", "(in a muffled voice)", "(धीमी आवाज़ में)"). Parentheses carrying digits or
 * ordinary information — "(5 letters)", "(daily limit reached)" — are left alone. Text with nothing to strip is
 * returned byte-for-byte unchanged.
 */

/** English tone/action vocabulary (stems) that marks a parenthetical as a stage direction. */
const EN_CUE = /\b(?:voice|tone|whisper\w*|mutter\w*|muffled|murmur\w*|sigh\w*|laugh\w*|chuckl\w*|giggl\w*|grin\w*|smil\w*|nod\w*|wink\w*|shrug\w*|pause\w*|yawn\w*|gasp\w*|cough\w*|sniff\w*|snort\w*|blink\w*|ruffl\w*|stomp\w*|sheepish\w*|quiet\w*|soft\w*|loud\w*|cheerful\w*|nervous\w*|excited\w*|gentl\w*|sadly|happily|slowly|dramatic\w*|mischievous\w*|winks?|bows?|curtsies|tail|ears|paws?|whiskers|wag\w*|flick\w*|whirr\w*|aside|beat)\b/i
const EN_LEAD = /^(?:in an? [\w -]{0,30}(?:voice|tone|whisper)|[a-z]+ing\b|(?:very |a bit |a little |quite )?(?:softly|quietly|loudly|slowly|gently|warmly|sadly|happily|nervously|excitedly|cheerfully|sheepishly|proudly|slyly|sternly|dryly|playfully|solemnly|mysteriously|dramatically|shyly|eagerly|drowsily|wistfully))/i
/** Hindi (Devanagari) and Hinglish cues: voice, whisper, softly, laugh, smile, nod, tail, ears, sigh. */
const HI_CUE = /आवाज|स्वर|फुसफुस|बुदबुद|धीमे|धीरे|हँस|हंस|मुस्कु|मुस्कर|सिर हिला|पूँछ|पूंछ|कान |साँस|सांस|आँख मार|ठहर/
const HG_CUE = /\b(?:awaa?z|swar|phusphus\w*|budbud\w*|dheem\w*|dheer\w*|hans\w*|muskur\w*|muskaa\w*|sir hila\w*|poonch|saans|aankh mar\w*)\b/i

const UNICODE_LETTER = /\p{L}/u
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length

/** Is this parenthetical a stage direction (short, no digits, tone/action-like)? */
function parenIsDirection(inner: string): boolean {
  const s = inner.trim()
  if (!s || s.length > 70 || words(s) > 9 || /\d/.test(s) || !UNICODE_LETTER.test(s)) return false
  return EN_LEAD.test(s) || EN_CUE.test(s) || HI_CUE.test(s) || HG_CUE.test(s)
}

const BOLD = /\*\*([^*\n]+)\*\*/g
// *action* — opener not glued to a word, closer not glued to a word, short, one line
const STARS = /(?<![\p{L}\p{N}*])\*(?=[^\s*])[^*\n]{1,100}?(?<=\S)\*(?![\p{L}\p{N}*])/gu
const TAIL_STAR = /(?<![\p{L}\p{N}*])\*(?=[^\s*])[^*\n]{0,70}$/u
const BRACKETS = /\[([^\[\]\n]{1,80})\]/g
const PARENS = /\(([^()\n]{1,80})\)/g
/** (…) with Devanagari full-width/CJK-style or ASCII brackets alike are handled by PARENS; this one is the "（…）" form. */
const WIDE_PARENS = /（([^（）\n]{1,80})）/g

/** Remove stage directions. `raw` keeps edge whitespace (stream chunks); `partial` also hides a still-unclosed trailing `*…` / `(…` / `[…` (text mid-stream). */
export function stripStage(text: string, opts: { partial?: boolean; raw?: boolean } = {}): string {
  if (!text) return text
  let t = text
  if (t.includes('*')) {
    t = t.replace(BOLD, '$1').replace(STARS, '')
    if (!opts.partial && t.includes('*')) t = t.replace(TAIL_STAR, '')
  }
  if (t.includes('[')) t = t.replace(BRACKETS, (m, inner: string) => (UNICODE_LETTER.test(inner) && words(inner) <= 12 ? '' : m))
  if (t.includes('(')) t = t.replace(PARENS, (m, inner: string) => (parenIsDirection(inner) ? '' : m))
  if (t.includes('（')) t = t.replace(WIDE_PARENS, (m, inner: string) => (parenIsDirection(inner) ? '' : m))
  if (opts.partial) {
    const cut = openSpan(t)
    if (cut >= 0) t = t.slice(0, cut)
  }
  if (t === text) return text
  t = t.replace(/[ \t]+([,.!?;:…])/g, '$1').replace(/[ \t]{2,}/g, ' ')
  if (opts.raw) return t // a mid-stream chunk: keep the edges, the caller joins the pieces
  return t.replace(/^[\s,;:—–-]+/, '').replace(/ *\n */g, '\n').trim()
}

/** Index where an unclosed `*`, `(` or `[` begins near the end of `t` (a direction still being typed), else -1. */
export function openSpan(t: string, window = 100): number {
  const from = Math.max(0, t.length - window)
  let at = -1
  const stars = [...t.matchAll(/\*+/g)].filter((m) => m[0].length === 1)
  if (stars.length % 2 === 1 && stars.at(-1)!.index! >= from) at = stars.at(-1)!.index!
  for (const [o, c] of [['(', ')'], ['[', ']']] as const) {
    const i = t.lastIndexOf(o)
    if (i >= from && i > t.lastIndexOf(c)) at = at < 0 ? i : Math.min(at, i)
  }
  return at
}
