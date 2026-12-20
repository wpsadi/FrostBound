'use client'
/**
 * Tiny shared flag for first-time help, so the coach marks and Wick the guide never talk at once.
 *  - `useCoach.getState().active` is true while the controls tour is on screen (also mirrored as
 *    <html data-coach="on">). Wick already steps aside for it (the tour is a role="dialog"), and can read
 *    this flag to wait before starting a lesson.
 *  - `replayCoachMarks()` restarts the tour (Menu › Help › "Replay controls tour").
 */
import { create } from 'zustand'

type Coach = { active: boolean; run: number; forced: boolean }
export const useCoach = create<Coach>(() => ({ active: false, run: 0, forced: false }))

export function setCoachActive(active: boolean) {
  useCoach.setState({ active })
  try { if (active) document.documentElement.dataset.coach = 'on'; else delete document.documentElement.dataset.coach } catch { /* no DOM */ }
}
export const coachActive = () => useCoach.getState().active

/** Play the controls tour again from the first mark (works even after it was finished or skipped). */
export function replayCoachMarks() { useCoach.setState((s) => ({ run: s.run + 1, forced: true })) }

const keyOf = (uid: number, mode: 'touch' | 'keys') => `fb.coach.v1.${uid}.${mode}`
export function coachSeen(uid: number, mode: 'touch' | 'keys'): boolean {
  try { return window.localStorage.getItem(keyOf(uid, mode)) === '1' } catch { return false }
}
export function markCoachSeen(uid: number, mode: 'touch' | 'keys') {
  try { window.localStorage.setItem(keyOf(uid, mode), '1') } catch { /* private mode / blocked storage */ }
}
