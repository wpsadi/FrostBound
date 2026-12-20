/**
 * RoomState <-> Postgres rows. The structured parts (status, phase, day, meter, per-station state, pets, shared puzzle
 * state, keepsake) become real columns / rows; everything else stays in the `state` jsonb remainder. Pure functions.
 */
import type { RoomState } from '../game/rooms'
import type { ActivityState } from '../game/protocol'
import type { CompanionStored } from '../game/companionView'
import type { ActivityRow, RoomCompanionRow, RoomRow } from '../schema'

const STRUCTURED = ['status', 'pace', 'tricksterEnabled', 'day', 'phase', 'startedAt', 'dayUnlocksAt', 'meter', 'tokens', 'result', 'activities', 'shared', 'keepsake', 'companions'] as const

export type RoomParts = {
  room: Pick<RoomRow, 'status' | 'phase' | 'day' | 'pace' | 'trickster_enabled' | 'started_at' | 'day_unlocks_at' | 'meter' | 'tokens' | 'result' | 'shared' | 'keepsake' | 'state'>
  activities: Omit<ActivityRow, 'room_code'>[]
  companions: Omit<RoomCompanionRow, 'room_code'>[]
}

export function splitState(s: RoomState): RoomParts {
  const rest: Record<string, unknown> = { ...(s as unknown as Record<string, unknown>) }
  for (const k of STRUCTURED) delete rest[k]
  return {
    room: {
      status: s.status, phase: s.phase, day: s.day, pace: s.pace, trickster_enabled: s.tricksterEnabled,
      started_at: s.startedAt ?? null, day_unlocks_at: s.dayUnlocksAt ?? null, meter: s.meter, tokens: s.tokens,
      result: s.result ?? null, shared: s.shared ?? {}, keepsake: s.keepsake ?? null, state: rest,
    },
    activities: Object.entries(s.activities).map(([activity_id, a]) => ({
      activity_id, status: a.status, attempts: a.attempts, score: a.score, solved_by: a.by ?? [],
      submitter: a.submitter ?? null, solved_at: a.at ?? null, day: a.day ?? null, phase: a.phase ?? null,
    })),
    companions: Object.entries(s.companions ?? {}).map(([owner, c]) => ({
      owner, pair_id: c.pairId, kind: c.kind, name: c.name, paused: !!c.paused, can_vote: !!c.canVote, expires_at: c.expiresAt, data: c,
    })),
  }
}

export function joinState(row: RoomRow, acts: ActivityRow[], comps: RoomCompanionRow[]): RoomState {
  const activities: Record<string, ActivityState> = {}
  for (const a of acts) {
    const st: ActivityState = { status: a.status as ActivityState['status'], attempts: a.attempts, by: (a.solved_by as string[]) ?? [], score: a.score }
    if (a.solved_at != null) st.at = a.solved_at
    if (a.submitter != null) st.submitter = a.submitter
    if (a.day != null) st.day = a.day
    if (a.phase != null) st.phase = a.phase as ActivityState['phase']
    activities[a.activity_id] = st
  }
  const s = {
    ...(row.state as object),
    status: row.status, pace: row.pace, tricksterEnabled: row.trickster_enabled, day: row.day, phase: row.phase,
    startedAt: row.started_at, dayUnlocksAt: row.day_unlocks_at, meter: row.meter, tokens: row.tokens,
    result: row.result ?? null, activities, shared: (row.shared ?? {}) as RoomState['shared'],
  } as unknown as RoomState
  if (row.keepsake != null) s.keepsake = row.keepsake as RoomState['keepsake']
  if (comps.length) s.companions = Object.fromEntries(comps.map((c) => [c.owner, c.data as CompanionStored]))
  return s
}
