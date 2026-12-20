/**
 * Wick's lesson plan — pure logic, no React.
 *
 * Five little lessons, each taught only when it is relevant and finished by actually doing it:
 *   move      → walk a few paces (keyboard, joystick or tap-to-walk; we watch `me.p`)
 *   station   → open today's nearest unfinished station (panel kind 'activity')
 *   villager  → talk to a villager you're standing next to (panel kind 'npc')
 *   snowball  → throw a snowball (Space / right-click / the ❄️ bauble; or our own echo in `snowballs`)
 *   bonfire   → the bonfire vote: open it or cast a vote (panel kind 'vote' / room.votes)
 *
 * Progress is per *user* (not per room), so a player is guided exactly once, ever.
 */
export type StepId = 'move' | 'station' | 'villager' | 'snowball' | 'bonfire'
export const STEPS: readonly StepId[] = ['move', 'station', 'villager', 'snowball', 'bonfire']

export type GuideSave = { done: StepId[]; skipped: boolean; bye: boolean }
const EMPTY: GuideSave = { done: [], skipped: false, bye: false }

const keyOf = (uid: number) => `fb.guide.v1.${uid}`

export function loadSave(uid: number): GuideSave {
  try {
    const raw = window.localStorage.getItem(keyOf(uid))
    if (!raw) return EMPTY
    const v = JSON.parse(raw) as Partial<GuideSave>
    return {
      done: Array.isArray(v.done) ? v.done.filter((d): d is StepId => (STEPS as readonly string[]).includes(d)) : [],
      skipped: !!v.skipped,
      bye: !!v.bye,
    }
  } catch {
    return EMPTY
  }
}

export function writeSave(uid: number, s: GuideSave) {
  try {
    window.localStorage.setItem(keyOf(uid), JSON.stringify(s))
  } catch {
    /* private mode — Wick simply forgets, which is very on-brand for a candle */
  }
}

/**
 * Has today's DayIntro card been dismissed? Mirrors DayIntroGate in GameClient.tsx
 * (`fb.dayintro.${code}:${day}`). If storage is unavailable we assume yes rather than wait forever.
 */
export function dayIntroSeen(code: string, day: number, phase: string): boolean {
  if (phase === 'intro' || phase === 'finale' || phase === 'done') return true
  try {
    return window.localStorage.getItem(`fb.dayintro.${code}:${day}`) === '1'
  } catch {
    return true
  }
}

/** Priority among the lessons that are relevant right now. `move` always comes first. */
export function chooseStep(done: ReadonlySet<StepId>, rel: Record<StepId, boolean>): StepId | null {
  if (!done.has('move')) return 'move'
  for (const id of ['bonfire', 'villager', 'station', 'snowball'] as const) if (!done.has(id) && rel[id]) return id
  return null
}

export const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)]!
