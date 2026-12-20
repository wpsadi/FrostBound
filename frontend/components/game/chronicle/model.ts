/**
 * The storybook's data model.
 *
 * Two sources feed the same page:
 *  - members (logged in): GET /api/rooms/:code/chronicle + GET /api/rooms/:code (full snapshot)
 *  - anyone with the link (PROPOSED, not yet on the backend): GET /api/rooms/:code/storybook
 *    → a `PublicStorybook`, only for finished rooms, carrying usernames + the story + counts, never chat/log text.
 * Both are normalised into a `PublicStorybook` and then into a `Book` view model, so the public endpoint
 * just plugs in when it exists. Pure: no React, no DOM — safe to import from server code (opengraph-image).
 */
import type { ActivityState, AvatarLook, PlayerStats, RoomSnapshot } from '@/lib/game/protocol'
import type { ClientWay } from '@/lib/store'
import type { AwardRoom } from '@/components/game/keepsakes/awards'
import { en } from '@/lib/i18n/en'
import { makeT, type DictKey, type TFn } from '@/lib/i18n/dict'

/** English fallback for callers without a translator (server code, link previews). */
const enT: TFn = makeT(en)

/** Response of the member-only GET /api/rooms/:code/chronicle (backend/src/index.ts). */
export type ChronicleData = {
  title: string; theme: string; palette: { sky: string; accent: string; glow: string }; hook: string; setting: { name: string; description: string }
  entries: { day: number; text: string }[]; result: { win: boolean; text: string } | null
  meter: number; meterName: string; tokens: number; tokenName: string
  members: { username: string; avatar: AvatarLook; role: string | null }[]
  rewards: string[]; days: { day: number; title: string; revealed: string | null }[]
}
export type Snap = Omit<RoomSnapshot, 'way'> & { way: ClientWay }

/**
 * PROPOSED public payload (GET /api/rooms/:code/storybook, no auth, 404 unless status === 'finished').
 * Only usernames, avatars, roles, the tale's own text, the narrator's chapters and numeric tallies.
 * Deliberately absent: log (chat lines), NPC chats, hints, fake clues, user ids, ready flags, the decor map.
 */
export type PublicStorybook = {
  code: string
  createdAt: number | null
  title: string
  tagline: string
  theme: 'light' | 'dark'
  palette: { sky: string; accent: string; glow: string }
  hook: string
  setting: { name: string; description: string }
  premise: string | null
  meterName: string; meter: number; tokenName: string; tokens: number
  rewards: string[]
  tricksterName: string | null
  roles: { id: string; name: string; emoji: string; abilityKind: string }[]
  members: { username: string; avatar: AvatarLook; roleId: string | null; isHost: boolean; abilityUsedDay: number }[]
  days: {
    day: number; title: string; locationName: string; zone: string; ambience: string
    clue: string | null
    activities: { id: string; title: string; kind: string }[]
    vote: { question: string; options: { id: string; label: string }[] } | null
  }[]
  activities: Record<string, ActivityState>
  clues: { day: number; text: string; by?: string }[]
  votes: Record<string, Record<string, string>>
  voteResults: Record<string, { optionId: string; outcome: string }>
  tricksterGuesses: Record<string, string>
  result: { win: boolean; text: string; tricksterWas: string | null } | null
  chronicle: { day: number; text: string }[]
  stats: Record<string, PlayerStats>
  /** decorations hung per friend (counts only) */
  decorBy: Record<string, number>
}

export type Mood = 'cosy' | 'spooky'

export type BookStation = { id: string; title: string; kind: string; status: 'open' | 'done' | 'failed'; by: string[]; submitter: string | null; attempts: number; at: number }
export type BookVote = { question: string; chosen: string | null; outcome: string | null; tally: { label: string; count: number; chosen: boolean }[]; voters: number }
export type BookDay = {
  day: number; title: string; location: string; zone: string; ambience: string
  text: string | null; clue: string | null
  stations: BookStation[]; vote: BookVote | null
  /** margin notes: funny little facts about this day */
  notes: string[]
}
export type Superlative = { icon: string; label: string; who: string[]; detail: string }
export type Totals = { days: number; stations: number; stationsTotal: number; snowballs: number; hits: number; words: number; oracle: number; retries: number; pranks: number; decor: number; npcChats: number }

export type Book = {
  code: string
  title: string; tagline: string; hook: string; mood: Mood
  palette: { sky: string; accent: string; glow: string }
  settingName: string; prologue: string | null
  createdAt: number | null
  members: { username: string; avatar: AvatarLook; role: string | null; roleEmoji: string | null; isHost: boolean }[]
  days: BookDay[]
  epilogue: string | null
  result: { win: boolean; text: string; tricksterWas: string | null } | null
  tricksterName: string | null
  meter: number; meterName: string; tokens: number; tokenName: string; rewards: string[]
  totals: Totals
  superlatives: Superlative[]
  hasStats: boolean
}

/** "Day One" … "Day Five" (falls back to the digit past five) */
export const dayWord = (t: TFn, day: number) => (day >= 1 && day <= 5 ? t(`chronicle.dayWord.${day}` as DictKey) : String(day))
/** "second try" … "tenth try", then "11th try" */
export const nthTry = (t: TFn, n: number) => (n >= 1 && n <= 10 ? t(`chronicle.try.${n}` as DictKey) : t('chronicle.tryNth', { n }))

export function nameList(names: string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`
}
type Noun = 'day' | 'station' | 'snowball' | 'message' | 'waveCheer' | 'chat' | 'retry' | 'decoration' | 'prank'
const plural = (t: TFn, n: number, noun: Noun) => t(`chronicle.n.${noun}.${n === 1 ? 'one' : 'other'}` as DictKey, { n })
const tryWord = (t: TFn, n: number) => (n >= 1 && n <= 10 ? t(`chronicle.try.${n}` as DictKey) : t('chronicle.tryNumber', { n }))

/** Member data (chronicle + optional snapshot) → the public shape, so one renderer serves both. */
export function memberToStorybook(code: string, d: ChronicleData, snap: Snap | null): PublicStorybook {
  const way = snap?.way
  const revealed = new Map(d.days.map((x) => [x.day, x.revealed]))
  const memberRoles = new Map((snap?.members ?? []).map((m) => [m.username, m]))
  const decorBy: Record<string, number> = {}
  for (const p of snap?.decor?.placed ?? []) decorBy[p.by] = (decorBy[p.by] ?? 0) + 1
  const srcDays: { day: number; title: string; full: ClientWay['days'][number] | null }[] = way?.days?.length
    ? way.days.map((w) => ({ day: w.day, title: w.title, full: w }))
    : d.days.map((x) => ({ day: x.day, title: x.title, full: null }))
  return {
    code,
    createdAt: snap?.createdAt ?? null,
    title: d.title,
    tagline: way?.tagline ?? '',
    theme: d.theme === 'dark' ? 'dark' : 'light',
    palette: d.palette,
    hook: d.hook,
    setting: d.setting,
    premise: way?.premise ? `${way.premise.who} ${way.premise.stakes} ${way.premise.goal}` : null,
    meterName: d.meterName, meter: d.meter, tokenName: d.tokenName, tokens: d.tokens,
    rewards: d.rewards,
    tricksterName: way?.trickster?.name ?? null,
    roles: (way?.roles ?? []).map((r) => ({ id: r.id, name: r.name, emoji: r.emoji, abilityKind: r.abilityKind })),
    members: d.members.map((m) => {
      const sm = memberRoles.get(m.username)
      const roleId = sm?.roleId ?? way?.roles?.find((r) => r.name === m.role)?.id ?? null
      return { username: m.username, avatar: m.avatar, roleId, isHost: !!sm?.isHost, abilityUsedDay: sm?.abilityUsedDay ?? 0 }
    }),
    days: srcDays.map((wd) => {
      const full = wd.full
      return {
        day: wd.day,
        title: d.days.find((x) => x.day === wd.day)?.title ?? wd.title,
        locationName: full?.locationName ?? '',
        zone: full?.zone ?? 'cottage',
        ambience: full?.ambience ?? 'dusk',
        clue: revealed.get(wd.day) ?? null,
        activities: (full?.activities ?? []).map((a) => ({ id: a.id, title: a.title, kind: a.kind })),
        vote: full?.vote ? { question: full.vote.question, options: full.vote.options.map((o) => ({ id: o.id, label: o.label })) } : null,
      }
    }),
    activities: snap?.activities ?? {},
    clues: (snap?.clues ?? []).filter((c) => !c.fake),
    votes: snap?.votes ?? {},
    voteResults: snap?.voteResults ?? {},
    tricksterGuesses: snap?.tricksterGuesses ?? {},
    result: snap?.result ?? (d.result ? { ...d.result, tricksterWas: null } : null),
    chronicle: d.entries,
    stats: snap?.stats ?? {},
    decorBy,
  }
}

/** The slice computeKeepsakes() needs, built from the public shape (no log: chat never leaves the room). */
export function awardRoomFrom(p: PublicStorybook, t: TFn = enT): AwardRoom {
  const way = {
    title: p.title, theme: p.theme, roles: p.roles, trickster: { name: p.tricksterName ?? t('chronicle.theTrickster'), pranks: [] },
    days: p.days.map((d) => ({ day: d.day, ambience: d.ambience, activities: d.activities })),
  } as unknown as ClientWay
  return {
    way,
    members: p.members.map((m, i) => ({ userId: -1 - i, username: m.username, avatar: m.avatar, roleId: m.roleId, online: false, isHost: m.isHost, abilityUsedDay: m.abilityUsedDay, npcQuestionsToday: 0 })),
    activities: p.activities, log: [], clues: p.clues, votes: p.votes, voteResults: p.voteResults,
    tricksterGuesses: p.tricksterGuesses, result: p.result, stats: p.stats,
  }
}

function dayNotes(day: BookDay, memberCount: number, mood: Mood, t: TFn): string[] {
  const notes: string[] = []
  const done = day.stations.filter((s) => s.status === 'done')
  // the stubborn one
  const stubborn = [...done].sort((a, b) => b.attempts - a.attempts)[0]
  if (stubborn && stubborn.attempts >= 3) notes.push(t('chronicle.note.stubborn', { title: stubborn.title, try: tryWord(t, stubborn.attempts) }))
  // day MVP
  const tally = new Map<string, number>()
  for (const s of done) for (const u of s.by) tally.set(u, (tally.get(u) ?? 0) + 1)
  const ranked = [...tally.entries()].sort((a, b) => b[1] - a[1])
  const mvp = ranked[0]
  if (mvp && mvp[1] >= 2 && (ranked[1]?.[1] ?? 0) < mvp[1]) notes.push(t('chronicle.note.mvp', { name: mvp[0], n: mvp[1], total: done.length }))
  // solo heroics / everyone squeezed in
  const solo = done.find((s) => s.by.length === 1 && memberCount > 1)
  if (solo) notes.push(t('chronicle.note.solo', { name: solo.by[0]!, title: solo.title }))
  const crowd = done.find((s) => s.by.length >= 3 && s.by.length === memberCount)
  if (crowd) notes.push(t('chronicle.note.crowd', { n: memberCount, title: crowd.title }))
  // past bedtime
  const late = done.find((s) => { if (!s.at) return false; const h = new Date(s.at).getHours(); return h >= 23 || h < 5 })
  if (late) {
    const time = new Date(late.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    notes.push(t(mood === 'spooky' ? 'chronicle.note.lateSpooky' : 'chronicle.note.lateCosy', { title: late.title, time }))
  }
  // the bonfire
  const v = day.vote
  if (v && v.voters >= 2) {
    const counts = v.tally.map((x) => x.count).filter((c) => c > 0).sort((a, b) => b - a)
    if (counts.length === 1) notes.push(t(mood === 'spooky' ? 'chronicle.note.unanimousSpooky' : 'chronicle.note.unanimousCosy'))
    else if (counts.length >= 2 && counts[0] === counts[1]) notes.push(t('chronicle.note.nailBiter', { counts: counts.join('–') }))
    else if (counts.length >= 2) notes.push(t('chronicle.note.split', { counts: counts.join('–') }))
  }
  const failed = day.stations.find((s) => s.status === 'failed')
  if (failed) notes.push(t('chronicle.note.failed', { title: failed.title }))
  return notes.slice(0, 3)
}

function superlatives(p: PublicStorybook, t: TFn): Superlative[] {
  const names = p.members.map((m) => m.username)
  const st = (u: string, k: keyof PlayerStats) => Number(p.stats[u]?.[k] ?? 0) || 0
  const out: Superlative[] = []
  const top = (metric: (u: string) => number, min: number) => {
    const scores = names.map((u) => ({ u, n: metric(u) }))
    const best = Math.max(0, ...scores.map((s) => s.n))
    if (best < min) return null
    const who = scores.filter((s) => s.n === best).map((s) => s.u)
    if (names.length >= 3 && who.length === names.length) return null
    return { who, n: best }
  }
  const snow = top((u) => st(u, 'snowballs'), 3)
  if (snow) out.push({ icon: '❄', label: t('chronicle.award.snow'), who: snow.who, detail: t('chronicle.award.snowDetail', { count: plural(t, snow.n, 'snowball') }) })
  // accuracy (min 5 throws)
  const acc = names.filter((u) => st(u, 'snowballs') >= 5).map((u) => ({ u, a: st(u, 'hits') / st(u, 'snowballs') }))
  const bestAcc = acc.sort((a, b) => b.a - a.a)[0]
  if (bestAcc && bestAcc.a > 0) out.push({ icon: '🎯', label: t('chronicle.award.aim'), who: [bestAcc.u], detail: t('chronicle.award.aimDetail', { hits: st(bestAcc.u, 'hits'), throws: st(bestAcc.u, 'snowballs'), pct: Math.round(bestAcc.a * 100) }) })
  const chat = top((u) => st(u, 'chats'), 5)
  if (chat) out.push({ icon: '💬', label: t('chronicle.award.chat'), who: chat.who, detail: t('chronicle.award.chatDetail', { count: plural(t, chat.n, 'message') }) })
  const emo = top((u) => st(u, 'emotes'), 3)
  if (emo) out.push({ icon: '👋', label: t('chronicle.award.emotes'), who: emo.who, detail: plural(t, emo.n, 'waveCheer') })
  const gossip = top((u) => st(u, 'npcChats'), 2)
  if (gossip) out.push({ icon: '☕', label: t('chronicle.award.gossip'), who: gossip.who, detail: t('chronicle.award.gossipDetail', { count: plural(t, gossip.n, 'chat') }) })
  const oracle = top((u) => st(u, 'oracleUses'), 2)
  if (oracle) out.push({ icon: '🔮', label: t('chronicle.award.oracle'), who: oracle.who, detail: t('chronicle.award.oracleDetail', { n: oracle.n }) })
  const fails = top((u) => st(u, 'fails'), 3)
  if (fails) out.push({ icon: '🧤', label: t('chronicle.award.neverGaveUp'), who: fails.who, detail: plural(t, fails.n, 'retry') })
  const decor = top((u) => p.decorBy[u] ?? 0, 2)
  if (decor) out.push({ icon: '🎀', label: t('chronicle.award.decor'), who: decor.who, detail: t('chronicle.award.decorDetail', { count: plural(t, decor.n, 'decoration') }) })
  const tw = p.result?.tricksterWas
  if (tw && names.includes(tw)) {
    const n = st(tw, 'pranks')
    out.push({ icon: '🎭', label: t('chronicle.award.mischief'), who: [tw], detail: n ? t('chronicle.award.mischiefDetail', { count: plural(t, n, 'prank') }) : t('chronicle.award.mischiefNone') })
  }
  return out
}

export function buildBook(p: PublicStorybook, t: TFn = enT): Book {
  const mood: Mood = p.theme === 'dark' ? 'spooky' : 'cosy'
  const finished = !!p.result
  const roleOf = new Map(p.roles.map((r) => [r.id, r]))
  const memberCount = p.members.length
  const lastWritten = Math.max(0, ...p.chronicle.filter((e) => e.day <= 5).map((e) => e.day))
  const lastPlayed = Math.max(0, ...Object.values(p.activities).map((a) => a?.day ?? 0), ...Object.keys(p.voteResults).map(Number))
  const lastDay = finished ? 5 : Math.max(lastWritten, lastPlayed)

  const days: BookDay[] = p.days.filter((d) => d.day <= lastDay).map((d) => {
    const stations: BookStation[] = d.activities.map((a) => {
      const s = p.activities[a.id]
      return { id: a.id, title: a.title, kind: a.kind, status: s?.status ?? 'open', by: s?.by ?? [], submitter: s?.submitter ?? null, attempts: s?.attempts ?? 0, at: s?.at ?? 0 }
    })
    const vr = p.voteResults[String(d.day)]
    const ballots = p.votes[String(d.day)] ?? {}
    const vote: BookVote | null = d.vote && (vr || Object.keys(ballots).length)
      ? {
          question: d.vote.question,
          chosen: vr ? d.vote.options.find((o) => o.id === vr.optionId)?.label ?? null : null,
          outcome: vr?.outcome ?? null,
          tally: d.vote.options.map((o) => ({ label: o.label, count: Object.values(ballots).filter((x) => x === o.id).length, chosen: vr?.optionId === o.id })),
          voters: Object.keys(ballots).length,
        }
      : null
    const day: BookDay = {
      day: d.day, title: d.title, location: d.locationName, zone: d.zone, ambience: d.ambience,
      text: p.chronicle.find((e) => e.day === d.day)?.text ?? null, clue: d.clue, stations, vote, notes: [],
    }
    day.notes = dayNotes(day, memberCount, mood, t)
    return day
  })

  const acts = Object.values(p.activities)
  const sum = (k: keyof PlayerStats) => Object.values(p.stats).reduce((n, s) => n + (Number(s?.[k] ?? 0) || 0), 0)
  const totals: Totals = {
    days: finished ? 5 : days.length,
    stations: acts.filter((a) => a?.status === 'done').length,
    stationsTotal: p.days.reduce((n, d) => n + d.activities.length, 0),
    snowballs: sum('snowballs'), hits: sum('hits'), words: sum('chats') + sum('emotes'), oracle: sum('oracleUses'),
    retries: sum('fails'), pranks: sum('pranks'), npcChats: sum('npcChats'),
    decor: Object.values(p.decorBy).reduce((a, b) => a + b, 0),
  }

  return {
    code: p.code,
    title: p.title, tagline: p.tagline, hook: p.hook, mood, palette: p.palette,
    settingName: p.setting.name, prologue: p.premise ?? (p.setting.description || null),
    createdAt: p.createdAt,
    members: p.members.map((m) => {
      const r = m.roleId ? roleOf.get(m.roleId) : undefined
      return { username: m.username, avatar: m.avatar, role: r?.name ?? null, roleEmoji: r?.emoji ?? null, isHost: m.isHost }
    }),
    days,
    epilogue: p.chronicle.find((e) => e.day === 6)?.text ?? null,
    result: p.result, tricksterName: p.tricksterName,
    meter: p.meter, meterName: p.meterName, tokens: p.tokens, tokenName: p.tokenName, rewards: p.rewards,
    totals, superlatives: superlatives(p, t), hasStats: Object.keys(p.stats).length > 0,
  }
}

/** "5 days · 12 stations · 48 snowballs" */
export function coverStatsLine(n: Pick<Totals, 'days' | 'stations' | 'snowballs'>, t: TFn = enT): string {
  return [plural(t, n.days, 'day'), plural(t, n.stations, 'station'), plural(t, n.snowballs, 'snowball')].join(' · ')
}

/** The narrator's last word: the first sentence or two of the epilogue / ending, for the closing page. */
export function closingLine(b: Pick<Book, 'epilogue' | 'result' | 'hook' | 'mood'>, t: TFn = enT): string {
  const src = (b.epilogue ?? b.result?.text ?? '').replace(/\s+/g, ' ').trim()
  const sentences = src.match(/[^.!?…]+[.!?…]+["”’]?/g) ?? []
  const last = sentences.slice(-2).join(' ').trim()
  if (last.length >= 30) return last.length > 260 ? sentences.slice(-1)[0]!.trim() : last
  return t(b.mood === 'spooky' ? 'chronicle.closingSpooky' : 'chronicle.closingCosy')
}
