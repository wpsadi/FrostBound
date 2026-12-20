/**
 * Public storybook payload builder (GET /api/rooms/:code/storybook, no auth; handler in controllers/storybook.controllers/getStorybook.ts).
 * The shareable keepsake of a FINISHED tale — shape mirrors `PublicStorybook` in
 * frontend/components/game/chronicle/model.ts. Only the tale's own text, the narrator's chapters,
 * usernames/avatars/roles and numeric tallies leave the server. Never: the chat log, NPC chats, hints,
 * fake clues, user ids, ready flags, the decor map, AI memory, pass hashes or anything from env.
 */
import * as R from '@/game/rooms'
import type { ActivityState, PlayerStats } from '@/game/protocol'
import type { UserRow } from '@/schema'
import { storybookCredits } from '@/game/companion'

const STAT_KEYS: (keyof PlayerStats)[] = ['snowballs', 'hits', 'chats', 'emotes', 'npcChats', 'oracleUses', 'fails', 'solves', 'abilityUses', 'pranks']
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

function parseAvatar(raw: string) {
  try {
    const a = JSON.parse(raw) as Record<string, unknown>
    return { body: String(a.body ?? '#c9473f'), accent: String(a.accent ?? '#ffffff'), hat: String(a.hat ?? 'beanie'), scarf: !!a.scarf }
  } catch {
    return { body: '#c9473f', accent: '#ffffff', hat: 'beanie', scarf: true }
  }
}

/** Pure: room (+ its member rows) → the public payload. Returns null unless the tale is finished. */
export function buildStorybook(room: R.Room, rows: UserRow[] = R.members(room)) {
  const s = room.state
  const w = room.way
  if (s.status !== 'finished') return null

  const activities: Record<string, ActivityState> = {}
  for (const [id, a] of Object.entries(s.activities ?? {})) {
    if (!a) continue
    activities[id] = {
      status: a.status, attempts: num(a.attempts), by: Array.isArray(a.by) ? a.by.map(String) : [], score: num(a.score),
      ...(a.at != null ? { at: num(a.at) } : {}), ...(a.submitter ? { submitter: String(a.submitter) } : {}),
      ...(a.day != null ? { day: num(a.day) } : {}), ...(a.phase ? { phase: a.phase } : {}),
    }
  }

  const stats: Record<string, PlayerStats> = {}
  for (const [u, st] of Object.entries(s.stats ?? {})) {
    const o = {} as PlayerStats
    for (const k of STAT_KEYS) o[k] = num(st?.[k]) // finished → the trickster's pranks are revealed
    stats[u] = o
  }

  const decorBy: Record<string, number> = {}
  for (const p of s.decor?.placed ?? []) if (p?.by) decorBy[p.by] = (decorBy[p.by] ?? 0) + 1

  return {
    code: room.code,
    createdAt: room.createdAt ?? null,
    title: w.title,
    tagline: w.tagline,
    theme: w.theme === 'dark' ? 'dark' : 'light',
    palette: { sky: w.palette.sky, accent: w.palette.accent, glow: w.palette.glow },
    hook: w.hook,
    setting: { name: w.setting.name, description: w.setting.description },
    premise: w.premise ? `${w.premise.who} ${w.premise.stakes} ${w.premise.goal}` : null,
    meterName: w.meter.name, meter: num(s.meter), tokenName: w.tokenName, tokens: num(s.tokens),
    rewards: s.result?.win ? [...w.rewards] : [],
    tricksterName: w.trickster?.name ?? null,
    roles: w.roles.map((r) => ({ id: r.id, name: r.name, emoji: r.emoji, abilityKind: r.abilityKind })),
    members: rows.map((m) => ({
      username: m.username, avatar: parseAvatar(m.avatar), roleId: s.roles[m.username] ?? null,
      isHost: m.id === room.hostId, abilityUsedDay: num(s.abilityUsed?.[m.username]),
    })),
    days: w.days.map((d) => ({
      day: d.day, title: d.title, locationName: d.locationName, zone: d.zone, ambience: d.ambience,
      clue: d.clue ?? null,
      activities: d.activities.map((a) => ({ id: a.id, title: a.title, kind: a.kind })),
      vote: d.vote ? { question: d.vote.question, options: d.vote.options.map((o) => ({ id: o.id, label: o.label })) } : null,
    })),
    activities,
    clues: (s.clues ?? []).filter((c) => !c.fake).map((c) => ({ day: c.day, text: c.text, ...(c.by ? { by: c.by } : {}) })),
    votes: s.votes ?? {},
    voteResults: Object.fromEntries(Object.entries(s.voteResults ?? {}).map(([k, v]) => [k, { optionId: v.optionId, outcome: v.outcome }])),
    tricksterGuesses: s.tricksterGuesses ?? {},
    result: s.result ? { win: !!s.result.win, text: s.result.text, tricksterWas: s.result.tricksterWas ?? null } : null,
    chronicle: (s.chronicle ?? []).map((e) => ({ day: e.day, text: e.text })),
    stats,
    decorBy,
    /** AI companions that solved stations: credit = "with help from Biscuit the Claude dog" (see docs/COMPANION.md) */
    companions: storybookCredits(room),
  }
}

