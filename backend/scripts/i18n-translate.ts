/**
 * One-off: translate the front-end UI dictionary (front-end/lib/i18n/en.ts) into Hindi (Devanagari) and Hinglish (Roman script)
 * with the game's own AI core (src/ai/core.ts → gpt-6-luna via the Responses API).
 *
 * Run from backend/:  bun scripts/i18n-translate.ts [--out DIR] [--only hi|hinglish] [--force] [--batch 50]
 * Resumable: keys already translated (and whose English didn't change) are kept. Output: DIR/{hi,hinglish}.json (+ .src.json cache).
 * The result is a DRAFT: a human reviews every line before it lands in lib/i18n/{hi,hinglish}.ts.
 * Bun auto-loads backend/.env. Never prints secrets.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { generateText } from 'ai'
import { model, aiEnabled } from '../src/ai/core'
import type { Lang } from '../src/i18n/lang'

const args = process.argv.slice(2)
const argVal = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined }
const OUT = argVal('--out') ?? join(import.meta.dir, '..', '..', '..', 'qa', 'tmp', 'i18n')
const BATCH = Number(argVal('--batch') ?? 50)
const FORCE = args.includes('--force')
const ONLY = argVal('--only') as Lang | undefined

if (!aiEnabled()) { console.error('OPENAI_API_KEY is not set (expected in backend/.env)'); process.exit(1) }

const { en } = (await import('../../front-end/lib/i18n/en.ts')) as { en: Record<string, string> }
const glossary = readFileSync(join(import.meta.dir, '..', '..', 'front-end', 'lib', 'i18n', 'GLOSSARY.md'), 'utf8')

const STYLE: Record<'hi' | 'hinglish', string> = {
  hi: `Target: HINDI in DEVANAGARI script. Natural, warm, playful spoken Hindi as friends talk — not stiff textbook or government Hindi.
Address the player with "तुम" (never "आप"). Prefer everyday words; use common English loanwords in Devanagari when that's what people say (e.g. "पासवर्ड", "वोट").`,
  hinglish: `Target: HINGLISH = casual everyday Hindi written ONLY in Roman (English) letters, the way friends text on WhatsApp, freely mixing in
common English words. Example tone: "Chalo, pehle clue board check karte hain!". Address the player with "tum". NEVER output Devanagari.
Use simple, common spellings (hai, hain, karo, chalo, kya, nahi, pehle, abhi, yahan, dost). Keep game terms in English as the glossary says.`,
}

function prompt(lang: 'hi' | 'hinglish', chunk: Record<string, string>) {
  return `You localise the UI of "Frostbound", a cosy collaborative Christmas adventure game played by groups of friends (spooky stories stay gentle; nobody dies).
${STYLE[lang]}

GLOSSARY (follow it exactly for game terms):
${glossary}

Rules:
- Translate the VALUES of the JSON object below. Keep every key unchanged. Return ONLY a JSON object, no markdown fences, no commentary.
- Keep placeholders like {name}, {n}, {count} EXACTLY as-is (same braces, same English name inside).
- Keep emoji, symbols (★ ✦ ❄️ …), punctuation style and the ellipsis "…" where the source has them.
- Keep proper names (Frostbound, Wick, player/NPC names) untranslated.
- Keep it short: UI labels and buttons must stay about as short as the English (buttons are small). Same warmth and wordplay where possible, but natural over literal.
- Key names hint at where text appears (e.g. ".btn" = button, ".aria" = screen-reader label, ".placeholder" = input hint).

JSON:
${JSON.stringify(chunk, null, 1)}`
}

function parseJson(text: string): Record<string, string> {
  const s = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)
  return JSON.parse(s)
}

const PH = /\{\w+\}/g
const sameSlots = (a: string, b: string) => JSON.stringify((a.match(PH) ?? []).sort()) === JSON.stringify((b.match(PH) ?? []).sort())

async function run(lang: 'hi' | 'hinglish') {
  const file = join(OUT, `${lang}.json`), srcFile = join(OUT, `${lang}.src.json`)
  const done: Record<string, string> = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  const src: Record<string, string> = existsSync(srcFile) ? JSON.parse(readFileSync(srcFile, 'utf8')) : {}
  const todo = Object.keys(en).filter((k) => FORCE || !done[k] || src[k] !== en[k])
  console.log(`[${lang}] ${todo.length} of ${Object.keys(en).length} keys to translate`)
  const chunks: string[][] = []
  for (let i = 0; i < todo.length; i += BATCH) chunks.push(todo.slice(i, i + BATCH))
  let n = 0
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let c = chunks.shift(); c; c = chunks.shift()) {
      const chunk = Object.fromEntries(c.map((k) => [k, en[k]!]))
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const r = await generateText({ model: model(), prompt: prompt(lang, chunk), abortSignal: AbortSignal.timeout(180_000) })
          const out = parseJson(r.text)
          for (const k of c) {
            const v = out[k]
            if (typeof v !== 'string' || !v.trim()) { console.warn(`  [${lang}] missing ${k}`); continue }
            if (!sameSlots(en[k]!, v)) { console.warn(`  [${lang}] placeholder mismatch ${k}: ${v}`); continue }
            if (lang === 'hinglish' && /[\u0900-\u097F]/.test(v)) { console.warn(`  [${lang}] Devanagari in Hinglish ${k}`); continue }
            done[k] = v; src[k] = en[k]!
          }
          break
        } catch (e) {
          console.warn(`  [${lang}] batch failed (attempt ${attempt}): ${(e as Error).message.slice(0, 160)}`)
        }
      }
      n += c.length
      writeFileSync(file, JSON.stringify(done, null, 1)); writeFileSync(srcFile, JSON.stringify(src, null, 1))
      console.log(`  [${lang}] ${n}/${todo.length}`)
    }
  }))
  const missing = Object.keys(en).filter((k) => !done[k])
  console.log(`[${lang}] done; ${missing.length} still missing${missing.length ? ': ' + missing.slice(0, 20).join(', ') : ''}`)
}

for (const l of ['hi', 'hinglish'] as const) if (!ONLY || ONLY === l) await run(l)
