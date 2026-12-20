/**
 * SERVER-SIDE VERIFICATION of the hands-on ("client") stations: sequence rhythm hidden match catch dig route maze.
 *
 * The browser never gets to say "I won". A solve is accepted only when the room's own shared puzzle state for that
 * station (the collaborative state every engine already keeps, `room.state.shared[activityId]`) proves the real win
 * condition, replayed against the board the server regenerates from the activity id, AND the server's own clock
 * says the station was open long enough for that win to be humanly possible. Details per kind: docs/SOLVE-INTEGRITY.md.
 *
 * Shared-state writes are themselves policed (rooms.patchShared → sanitizePatch): keys carrying a username can only
 * be written by that user, credit values (`found:x`, `pair:…`, `cell:… {by}`) can only name the writer, counters can't
 * jump faster than a person can play, and `_srv` (opened-at, walked distance) is server-only.
 */
import type { Activity } from '../schema'
import { makeRng } from './rng'
import { cleanStroke, glyphMatches, spellFor } from './runes'
import { generateDig, generateMaze, generateRoute, routeConnected } from './boards'

export const HANDS_ON_KINDS = ['sequence', 'rhythm', 'hidden', 'match', 'catch', 'dig', 'route', 'maze', 'spell'] as const
export type HandsOnKind = (typeof HANDS_ON_KINDS)[number]
export const isHandsOn = (k: string): k is HandsOnKind => (HANDS_ON_KINDS as readonly string[]).includes(k)

/** Multiplier on every minimum play time (tests use a tiny value; production = 1). */
export const playScale = () => { const v = Number(process.env.FB_PLAY_SCALE); return Number.isFinite(v) && v >= 0 ? v : 1 }

export type Shared = Record<string, unknown>
export type Srv = { opened?: number; enter?: Record<string, number>; walk?: Record<string, number>; at?: Record<string, { v: number; t: number }> }
export const srvOf = (shared: Shared): Srv => (shared._srv && typeof shared._srv === 'object' ? (shared._srv as Srv) : {})

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d)
const isUser = (v: unknown, members: string[]): v is string => typeof v === 'string' && members.includes(v)

/** A spell station tolerates this many fizzled casts per incantation; the third collapses it and a fresh one (new runes) must be lit. */
export const SPELL_FIZZLES = 3

export type Verdict = { ok: true; score: number } | { ok: false; why: string }
const no = (why: string): Verdict => ({ ok: false, why })

/** Fastest believable time (seconds) from "station opened" to a genuine win: ~40% of a comfortable run, so a skilled (or lucky) human is never refused. Numbers: docs/SOLVE-INTEGRITY.md. */
export function minSeconds(a: Activity): number {
  switch (a.kind) {
    case 'hidden': return Math.max(2.5, a.data.required * 0.5)
    case 'route': return 1.5
    case 'dig': return 1.5
    case 'match': return Math.max(2.5, a.data.pairs.length * 0.5)
    case 'catch': return Math.max(3, a.data.target * 0.1)
    case 'maze': return 3 // + distance, see verify
    case 'spell': return Math.max(4, a.data.length * 1.2) // a drawn rune + the statue's answering glow takes a person ≥ ~0.8 s
    case 'rhythm': { const beat = 60 / a.data.bpm; return (4 + (a.data.beats - 1) * 0.5) * beat * 0.9 }
    case 'sequence': { const presses = a.data.rounds * a.data.startLength + (a.data.rounds * (a.data.rounds - 1)) / 2; return Math.max(5, presses * 0.35) }
    default: return 0
  }
}

/**
 * Does the shared state prove a win for `a`? `user` = who is submitting, `members` = usernames in the room,
 * Time is measured by the server (when the station was first opened, or when the submitter entered for solo runs);
 * the maze also needs the walking distance the server itself measured. Never reads anything the payload said.
 */
export function verifyWin(a: Activity, shared: Shared, user: string, members: string[], now = Date.now()): Verdict {
  const srv = srvOf(shared)
  const since = a.kind === 'rhythm' || a.kind === 'maze' ? srv.enter?.[user] : srv.opened // solo runs are timed from the player's own entry
  if (!since) return no('Open the station and play it first.')
  const elapsedMs = now - since
  let need = minSeconds(a)
  const finish = (score: number): Verdict => {
    const left = need * playScale() - elapsedMs / 1000
    return left > 0 ? no(`Wow, that was quick! The village needs about ${Math.max(1, Math.ceil(left))} more second${left > 1 ? 's' : ''} to see it — your board is safe, just check again in a moment.`) : { ok: true, score }
  }
  switch (a.kind) {
    case 'hidden': {
      const found = a.data.items.filter((it) => isUser(shared[`found:${it.name}`], members)).length
      if (a.data.required < 1 || found < a.data.required) return no(`Only ${found} of ${a.data.required} hidden things have been found.`)
      return finish(found * 100)
    }
    case 'route': {
      const b = generateRoute(a.data.gridSize, a.id)
      const rot = b.base.map((_, i) => { const v = shared[`rot:${i}`]; return typeof v === 'number' && Number.isFinite(v) ? ((Math.trunc(v) % 4) + 4) % 4 : b.initialRot[i]! })
      if (!routeConnected(b.n, b.base, rot, b.fromRow, b.toRow)) return no('The ice path is not connected yet.')
      const moved = rot.some((r, i) => r !== b.initialRot[i])
      if (!moved) return no('The ice path is not connected yet.')
      return finish(500)
    }
    case 'dig': {
      const attempt = num(shared['dig:attempt'])
      const adj = [0, -1, 1]
      const dug = (i: number) => { const v = shared[`cell:${i}`] as { by?: unknown; a?: unknown } | undefined; return !!v && isUser(v.by, members) && num(v.a) === attempt }
      for (const d of adj) {
        const b = generateDig(a.data.gridSize, Math.max(2, a.data.hazards + d), attempt ? `${a.id}:${attempt}` : a.id)
        if (!dug(b.treasure)) continue
        let collapses = 0
        for (let i = 0; i < b.n * b.n; i++) if (b.hazard[i] && dug(i)) collapses++
        if (collapses < 3) return finish(Math.max(50, 500 - collapses * 120))
      }
      return no('The treasure has not been dug up yet.')
    }
    case 'match': {
      const attempt = num(shared['match:attempt'])
      const k = a.data.pairs.length
      for (let i = 0; i < k; i++) if (!isUser(shared[`pair:${attempt}:${i}`], members)) return no('Not every pair has been matched yet.')
      let moves = 0
      for (const [key, v] of Object.entries(shared)) if (key.startsWith(`moves:${attempt}:`)) moves += Math.max(0, num(v))
      if (moves < k) return no('Not every pair has been matched yet.')
      if (moves > Math.round(k * 3) + 3) return no('Too many moves for a win — start a fresh round.')
      return finish(Math.max(10, (k * 3 - moves) * 50 + k * 100))
    }
    case 'catch': {
      let team = 0
      for (const u of members) team += Math.max(0, num(shared[`catch:${u}`]))
      if (a.data.target < 1 || team < a.data.target) return no(`Only ${team} of ${a.data.target} caught.`)
      return finish(team * 10)
    }
    case 'rhythm': {
      const mine = shared[`rhythm:${user}`] as { hits?: unknown; score?: unknown } | undefined
      const hits = num(mine?.hits)
      if (a.data.required < 1 || hits < a.data.required || hits > a.data.beats) return no(`Only ${hits} of ${a.data.required} rings landed.`)
      return finish(Math.max(0, Math.min(1000, num(mine?.score))))
    }
    case 'sequence': {
      const attempt = num(shared['seq:attempt'])
      if (attempt <= 0) return no('Press Start and play the melody first.')
      const rosterRaw = shared['seq:roster']
      const roster = Array.isArray(rosterRaw) ? rosterRaw.filter((x): x is string => typeof x === 'string') : []
      const { rounds, startLength } = a.data
      const pc = Math.max(1, members.length)
      const lo = 4 + (startLength >= 4 || pc >= 4 ? 1 : 0) + (pc >= 6 ? 1 : 0)
      for (const pads of new Set([lo, 4, 5, 6])) {
        const rng = makeRng(`${a.id}:seq:${attempt}`)
        const melody: number[] = []
        for (let i = 0; i < startLength + rounds; i++) {
          let n = rng.int(pads)
          if (i > 0 && n === melody[i - 1] && rng.chance(0.6)) n = (n + 1 + rng.int(pads - 1)) % pads
          melody.push(n)
        }
        let g = 0, good = true
        outer: for (let r = 0; r < rounds; r++) for (let i = 0; i < startLength + r; i++, g++) {
          const e = shared[`seq:p:${attempt}:${r}:${i}`] as { n?: unknown; by?: unknown } | undefined
          if (!e || e.n !== melody[i] || !isUser(e.by, members)) { good = false; break outer }
          if (roster.length >= 3 && e.by !== roster[g % roster.length]) { good = false; break outer } // turn-taking tables: every note by its holder
        }
        if (good) return finish(rounds * 100 + 50)
      }
      return no('The melody is not complete (or a note was off).')
    }
    case 'maze': {
      const p = shared[`pos:${user}`] as { x?: unknown; z?: unknown } | undefined
      if (!p || typeof p.x !== 'number' || typeof p.z !== 'number') return no('Walk through the maze first.')
      const walked = num(srv.walk?.[user])
      for (const adj of [0, -1, 1]) {
        const m = generateMaze(Math.max(5, Math.min(16, a.data.size + adj)), a.id)
        const near = Math.hypot(p.x - (m.goal.x + 0.5), p.z - (m.goal.y + 0.5)) <= 2.0
        const len = m.dist[m.goal.y * m.dim + m.goal.x] ?? 0
        if (!near || walked < len * 0.5) continue
        need = Math.max(need, len / 12)
        return finish(Math.max(50, Math.round(1200 - (elapsedMs / 1000) * 6)))
      }
      return no('The goal has not been reached yet.')
    }
    case 'spell': {
      const attempt = num(shared['spell:attempt'])
      if (attempt <= 0) return no('Light the first rune and cast the spell first.')
      const spell = spellFor(a.id, attempt, num(srv.opened), a.data.length)
      let fizz = 0
      for (const [k, v] of Object.entries(shared)) if (k.startsWith(`spell:fz:${attempt}:`)) fizz += Math.max(0, num(v))
      if (fizz >= SPELL_FIZZLES) return no('The spell collapsed. Light a fresh incantation and begin again.')
      for (let i = 0; i < spell.length; i++) {
        const e = shared[`spell:c:${attempt}:${i}`] as { n?: unknown; by?: unknown; g?: unknown } | undefined
        if (!e || e.n !== spell[i] || !isUser(e.by, members)) return no('The incantation is not complete yet.')
        if (e.g !== undefined) { const st = cleanStroke(e.g); if (!st || !glyphMatches(st, spell[i]!)) return no('A rune was not drawn true.') }
      }
      return finish(Math.max(50, spell.length * 100 + 50 - fizz * 40))
    }
    default: return no('Not a hands-on station.')
  }
}

const routeCache = new Map<string, ReturnType<typeof generateRoute>>()
const routeOf = (a: Extract<Activity, { kind: 'route' }>) => { let b = routeCache.get(a.id); if (!b) { b = generateRoute(a.data.gridSize, a.id); if (routeCache.size > 200) routeCache.clear(); routeCache.set(a.id, b) } return b }
const OWN_KEY = /^(pos|catch|rhythm|rmoves|peek|vote|moves):/

/**
 * Ownership + sanity rules for one shared-state patch; returns what may be applied. Applies to every station (the
 * generic rules) and, for the hands-on kinds, the game-specific ones that make the state trustworthy evidence:
 * counters move one step at human speed, a board turns one quarter at a time, melody notes are append-only, and so on.
 */
export function sanitizePatch(a: Activity, patch: Record<string, unknown>, user: string, members: string[], cur: Shared, now = Date.now()): { patch: Record<string, unknown>; dropped: string[] } {
  const out: Record<string, unknown> = {}
  const dropped: string[] = []
  const canon = new Map<string, unknown>() // values rewritten to their canonical shape (no smuggled extra fields)
  const others = members.filter((m) => m !== user)
  const attemptOf = (key: string) => num(patch[key] ?? cur[key])
  for (const [k, v] of Object.entries(patch)) {
    let bad = k.startsWith('_') || k.length > 80
    if (!bad && OWN_KEY.test(k) && others.includes(k.slice(k.lastIndexOf(':') + 1))) bad = true // only that player writes pos:<u>, catch:<u>, rhythm:<u> …
    if (!bad && /^(found:|flag:|pair:|rotby:)/.test(k) && v !== null && v !== user) bad = true // credit names the writer
    if (!bad && v && typeof v === 'object' && !Array.isArray(v) && 'by' in v && (v as { by: unknown }).by !== user) bad = true
    if (!bad && v === null && a.kind === 'spell' && k.startsWith('spell:')) bad = true // casts, fizzles and the attempt are never erased
    if (!bad && v !== null) {
      const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x)
      const stepOk = (key: string) => isInt(v) && v >= 0 && v <= num(cur[key]) + 1 // attempt counters: one fresh attempt at a time
      switch (a.kind) {
        case 'catch':
          if (k.startsWith('catch:')) {
            const n = num(v), prev = srvOf(cur).at?.[k], old = num(cur[k])
            if (!isInt(v) || n < 0 || n > 300 || n > old + 2 + (prev ? ((now - prev.t) / 1000) * 8 : 0)) bad = true // ≤ 8 catches a second
          }
          break
        case 'rhythm':
          if (k.startsWith('rhythm:')) { const h = num((v as { hits?: unknown })?.hits); if (!v || typeof v !== 'object' || h < 0 || h > a.data.beats) bad = true }
          break
        case 'hidden':
          if (k.startsWith('found:') && !a.data.items.some((it) => `found:${it.name}` === k)) bad = true
          break
        case 'match':
          if (k === 'match:attempt') bad = !stepOk(k)
          else if (k.startsWith('pair:')) { const m = /^pair:(\d+):(\d+)$/.exec(k); bad = !m || Number(m[1]) !== attemptOf('match:attempt') || Number(m[2]) >= a.data.pairs.length }
          else if (k.startsWith('moves:')) { const m = /^moves:(\d+):/.exec(k); bad = !m || Number(m[1]) !== attemptOf('match:attempt') || !isInt(v) || v < 0 || v > num(cur[k]) + 1 }
          break
        case 'dig':
          if (k === 'dig:attempt') bad = !stepOk(k)
          else if (k.startsWith('cell:')) { const i = Number(k.slice(5)), cv = v as { a?: unknown }; bad = !Number.isInteger(i) || i < 0 || i >= 100 || num(cv.a) !== attemptOf('dig:attempt') }
          break
        case 'sequence':
          if (k === 'seq:attempt') bad = !stepOk(k)
          else if (k.startsWith('seq:p:')) {
            const m = /^seq:p:(\d+):(\d+):(\d+)$/.exec(k)
            const e = v as { n?: unknown }
            if (!m) bad = true
            else {
              const [at, r, i] = [Number(m[1]), Number(m[2]), Number(m[3])]
              const prevKey = i > 0 ? `seq:p:${at}:${r}:${i - 1}` : r > 0 ? `seq:p:${at}:${r - 1}:${a.data.startLength + r - 2}` : null
              bad = at !== attemptOf('seq:attempt') || r >= a.data.rounds || i >= a.data.startLength + r || !isInt(e?.n) || e.n < 0 || e.n > 5
                || k in cur /* append-only */ || (prevKey !== null && !(prevKey in cur))
            }
          }
          else if (k === 'seq:roster') bad = !Array.isArray(v) || v.length > 12 || v.some((x) => typeof x !== 'string')
          break
        case 'route':
          if (k.startsWith('rot:')) {
            const i = Number(k.slice(4)), b = routeOf(a)
            bad = !Number.isInteger(i) || i < 0 || i >= b.n * b.n || !isInt(v) || v < 0 || v > 3
            if (!bad) { const old = typeof cur[k] === 'number' ? (cur[k] as number) : b.initialRot[i]!; bad = v !== old && v !== (old + 1) % 4 } // a tile turns one quarter at a time
          } else if (k.startsWith('rmoves:')) bad = !isInt(v) || v < 0 || v > num(cur[k]) + 1
          break
        case 'spell':
          if (k === 'spell:attempt') bad = !stepOk(k)
          else if (k.startsWith('spell:fz:')) {
            const m = /^spell:fz:(\d+):(.+)$/.exec(k)
            bad = !m || Number(m[1]) !== attemptOf('spell:attempt') || m[2] !== user || !isInt(v) || v < 0 || v > num(cur[k]) + 1 || v > SPELL_FIZZLES
          } else if (k.startsWith('spell:c:')) {
            const m = /^spell:c:(\d+):(\d+)$/.exec(k)
            const e = v as { n?: unknown; g?: unknown }
            const at = attemptOf('spell:attempt')
            if (!m || !v || typeof v !== 'object' || Array.isArray(v)) bad = true
            else {
              const [ka, i] = [Number(m[1]), Number(m[2])]
              const spell = spellFor(a.id, at, num(srvOf(cur).opened), a.data.length)
              const prevKey = `spell:c:${ka}:${i - 1}`
              let fizz = 0
              for (const [ck, cv] of Object.entries(cur)) if (ck.startsWith(`spell:fz:${at}:`)) fizz += Math.max(0, num(cv))
              bad = at <= 0 || ka !== at || i >= spell.length || e.n !== spell[i] || k in cur /* append-only */ || fizz >= SPELL_FIZZLES
                || (i > 0 && !(prevKey in cur))
                || (i > 0 && now - (srvOf(cur).at?.[prevKey]?.t ?? 0) < 450 * playScale()) // a person needs ~half a second per rune
              if (!bad && e.g !== undefined) { const st = cleanStroke(e.g); bad = !st || !glyphMatches(st, spell[i]!) } // a drawn rune must read as the right rune
              if (!bad) canon.set(k, e.g === undefined ? { n: e.n, by: user } : { n: e.n, by: user, g: e.g })
            }
          }
          break
        case 'maze':
          if (k.startsWith('pos:')) { const p = v as { x?: unknown; z?: unknown }; bad = !p || typeof p.x !== 'number' || typeof p.z !== 'number' || !Number.isFinite(p.x) || !Number.isFinite(p.z) || p.x < 0 || p.z < 0 || p.x > 60 || p.z > 60 }
          break
      }
    }
    if (bad) dropped.push(k); else out[k] = canon.has(k) ? canon.get(k) : v
  }
  return { patch: out, dropped }
}
