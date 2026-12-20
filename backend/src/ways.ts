import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { DATA_DIR } from './env'
import { Way } from './game/schema'

const WAYS_DIR = join(DATA_DIR, 'ways')
const cache = new Map<number, Way>()

export function loadWays() {
  cache.clear()
  if (!existsSync(WAYS_DIR)) return
  for (const f of readdirSync(WAYS_DIR)) {
    if (!/^way-\d+\.json$/.test(f)) continue
    try {
      const parsed = Way.safeParse(JSON.parse(readFileSync(join(WAYS_DIR, f), 'utf8')))
      if (parsed.success) cache.set(parsed.data.id, parsed.data)
      else console.warn('[ways] invalid', f, parsed.error.issues.slice(0, 2))
    } catch (e) { console.warn('[ways] failed', f, e) }
  }
  console.log(`[ways] loaded ${cache.size} storylines`)
}

export function getWay(id: number): Way | undefined {
  if (cache.size === 0) loadWays() // (an unknown id must not trigger a full re-read of every file)
  return cache.get(id)
}

let lastCheck = 0
function maybeReload() {
  if (Date.now() - lastCheck < 30_000) return
  lastCheck = Date.now()
  try {
    const n = readdirSync(WAYS_DIR).filter((f) => /^way-\d+\.json$/.test(f)).length
    if (n !== cache.size) loadWays()
  } catch { /* ignore */ }
}

export function allWayIds() { maybeReload(); if (cache.size === 0) loadWays(); return [...cache.keys()] }
