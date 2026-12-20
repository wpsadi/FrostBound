/**
 * Generates backend/data/ways/way-001.json … way-100.json + index.json from docs/raw.
 * Run from backend/:  bun scripts/gen-ways.ts [--only 1,2,3] [--force] [--concurrency 12] [--index-only]
 * Resumable: existing files that pass checks are skipped. Pipeline lives in src/game/waygen.ts.
 */
import { readdirSync, readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { generateWay, checkWay } from '../src/game/waygen.ts'

const ROOT = join(import.meta.dir, '..', '..')
const RAW = join(ROOT, 'docs', 'raw')
const OUT = join(ROOT, 'backend', 'data', 'ways')
mkdirSync(OUT, { recursive: true })

const args = process.argv.slice(2)
const argVal = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined }
const FORCE = args.includes('--force')
const CONC = Number(argVal('--concurrency') ?? 12)
const ONLY = argVal('--only')?.split(',').map(Number)

const pad = (n: number) => String(n).padStart(3, '0')
const outFile = (n: number) => join(OUT, `way-${pad(n)}.json`)
const themeOf = (n: number) => (n <= 50 ? 'light' : 'dark') as 'light' | 'dark'

const rawFiles = readdirSync(RAW)
const readRaw = (prefix: string) => readFileSync(join(RAW, rawFiles.find((f) => f.startsWith(prefix))!), 'utf8')
const ideaBank = readRaw('Christmas_Game_Ideas') + '\n' + readRaw('Christmas_Game_Master_Plan').slice(0, 2500)
function wayDoc(n: number): string {
  const f = rawFiles.find((x) => x.startsWith(`Way_${n}__`))
  if (!f) throw new Error(`no doc for way ${n}`)
  return readFileSync(join(RAW, f), 'utf8').replace(/^kind=.*\nprops=.*\n/m, '')
}

async function genOne(n: number) {
  const file = outFile(n)
  if (!FORCE && existsSync(file)) {
    try {
      const iss = checkWay(JSON.parse(readFileSync(file, 'utf8')), { id: n, theme: themeOf(n) })
      if (!iss.length) return
      console.log(`~ way ${pad(n)} exists but invalid (${iss[0].where}: ${iss[0].msg}), regenerating`)
    } catch { /* regenerate */ }
  }
  const t0 = Date.now()
  const way = await generateWay({
    id: n, theme: themeOf(n), sourceDoc: wayDoc(n), detailed: n <= 10, ideaBank: n > 10 ? ideaBank : undefined,
    onProgress: (m) => { if (!/^(planning|writing)/.test(m)) console.log(`  · ${pad(n)} ${m}`) },
  })
  writeFileSync(file, JSON.stringify(way, null, 2) + '\n')
  console.log(`+ way ${pad(n)} "${way.title}" (${((Date.now() - t0) / 1000).toFixed(0)}s)`)
}

function writeIndex() {
  const idx = []
  for (let n = 1; n <= 100; n++) {
    if (!existsSync(outFile(n))) continue
    const w = JSON.parse(readFileSync(outFile(n), 'utf8'))
    idx.push({ id: w.id, title: w.title, theme: w.theme, tagline: w.tagline, setting: w.setting.name, palette: w.palette })
  }
  writeFileSync(join(OUT, 'index.json'), JSON.stringify(idx, null, 2) + '\n')
  console.log(`index.json: ${idx.length} ways`)
}

if (!args.includes('--index-only')) {
  const queue = (ONLY ?? Array.from({ length: 100 }, (_, i) => i + 1)).slice()
  const failed: number[] = []
  await Promise.all(Array.from({ length: CONC }, async () => {
    while (queue.length) {
      const n = queue.shift()!
      try { await genOne(n) } catch (e: any) { failed.push(n); console.log(`!! way ${n} FAILED: ${String(e?.message ?? e).slice(0, 300)}`) }
    }
  }))
  if (failed.length) console.log(`FAILED: ${failed.sort((a, b) => a - b).join(',')}`)
}
writeIndex()
console.log('done')
