// usage: bun tools/i18n-diff.ts  — diffs keys of en/hi/hinglish dictionaries
import { en } from '../front-end/lib/i18n/en'
import { hi } from '../front-end/lib/i18n/hi'
import { hinglish } from '../front-end/lib/i18n/hinglish'
const base = Object.keys(en)
let bad = 0
for (const [n, d] of [['hi', hi], ['hinglish', hinglish]] as const) {
  const ks = new Set(Object.keys(d))
  const missing = base.filter((k) => !ks.has(k)), extra = [...ks].filter((k) => !(k in en))
  const empty = Object.entries(d).filter(([, v]) => !String(v).trim()).map(([k]) => k)
  if (missing.length || extra.length || empty.length) bad++
  console.log(n, { missing, extra, empty })
}
console.log(`en keys: ${base.length}`)
process.exit(bad ? 1 : 0)
