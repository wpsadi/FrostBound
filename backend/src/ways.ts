import { z } from 'zod'
import { Way } from './game/schema'
import { applyMuseumSpells } from './game/play/museum'
import { dataBase, dataLocation, fetchData, pool } from './dataSource'

/** Stock storylines: static content fetched once at boot from `<base>/data/ways/` (see dataSource.ts), then served from memory. */
const cache = new Map<number, Way>()
const Index = z.array(z.object({ id: z.number().int().positive() }).passthrough()).min(1)
const wayKey = (id: number) => `data/ways/way-${String(id).padStart(3, '0')}.json`

async function fetchWay(id: number): Promise<Way> {
  const raw = await fetchData(wayKey(id))
  const p = Way.safeParse(raw)
  if (!p.success) throw new Error(`static data: ${dataLocation(wayKey(id))} is not a valid Way: ${JSON.stringify(p.error.issues.slice(0, 2))}`)
  if (p.data.id !== id) throw new Error(`static data: ${dataLocation(wayKey(id))} has id ${p.data.id}, expected ${id}`)
  applyMuseumSpells(p.data) // museum stations become statue-waking spells (code-level skin; the stored JSON is untouched)
  cache.set(id, p.data)
  return p.data
}

/** Boot: index.json lists the ways; every one is fetched (8 in parallel) and validated. Any failure throws (never serves partial/empty data). */
export async function loadWays() {
  dataBase() // loud error when no source is configured
  const idx = Index.safeParse(await fetchData('data/ways/index.json'))
  if (!idx.success) throw new Error(`static data: ${dataLocation('data/ways/index.json')} is not a valid index`)
  const ids = [...new Set(idx.data.map((x) => x.id))].sort((a, b) => a - b)
  cache.clear()
  await pool(ids, 8, async (id) => { await fetchWay(id) })
  console.log(`[ways] loaded ${cache.size} storylines from ${dataBase().replace(/^(https?:\/\/[^/]+).*/, '$1')}`)
}

/** On-demand load of a way that is not in memory (e.g. published after boot). */
export async function ensureWay(id: number): Promise<Way | undefined> {
  return cache.get(id) ?? (await fetchData(wayKey(id), { optional: true }) ? fetchWay(id) : undefined)
}

export function getWay(id: number): Way | undefined { return cache.get(id) }
export function allWayIds() { return [...cache.keys()] }
