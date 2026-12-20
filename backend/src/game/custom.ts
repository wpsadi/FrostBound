/**
 * "Ask the Story Spirits": a brand-new tale written from a player's premise (ids 900-999).
 *
 * Reliability contract: the player always gets a playable tale.
 *  - generateWay(strict) holds the tale to checkWay + the story-audit puzzle/tone bar, repairs what it can,
 *    and retries the whole tale once with the validator's complaints fed back;
 *  - the whole job has a hard timeout (every model call is aborted when it fires);
 *  - if the Spirits still fail, a hand-made tale of the requested theme is served with a kind note.
 */
import type { Way } from './schema'
import { generateWay, checkWay, cleanPremise } from './waygen'
import { auditIssues } from './taleAudit'
import { getWay, allWayIds } from '../ways'
import { pickFreshWay, markSeen } from './talePicker'
import type { UserRow } from '../schema'

export type Job = {
  id: string; userId: number; status: 'running' | 'done' | 'error'; progress: string[]
  code?: string; error?: string; startedAt: number
  /** Set when a hand-made tale was served instead of a custom one (shown in progress too). */
  notice?: string
  /** True when the room got a freshly written tale; false for the hand-made fallback. */
  custom?: boolean
}
const jobs = new Map<string, Job>()
let nextCustomId = 900 + Math.floor(Math.random() * 90)

/** Hard cap for one custom tale (plan + story + repairs + introductions + one full retry). */
export const CUSTOM_JOB_TIMEOUT_MS = Number(process.env.CUSTOM_WAY_TIMEOUT_MS ?? 12 * 60_000)
/** How long the fallback note stays on screen before the lobby jumps into the room (it polls every 2.5 s). */
const NOTICE_LINGER_MS = 5_500

export function getJob(id: string) { return jobs.get(id) }
export function activeJobFor(userId: number) { return [...jobs.values()].find((j) => j.userId === userId && j.status === 'running') }

/** Internal pipeline messages -> what the players see while they wait (never raw errors or model chatter). */
function friendly(m: string): string | null {
  if (/^planning \(attempt 1\)/.test(m)) return 'The Spirits sketch five snowy days on the back of a biscuit tin…'
  if (/^planning \(attempt \d\)/.test(m)) return 'A draft goes into the fire. The Spirits start again, wiser and slightly singed…'
  if (/^writing story/.test(m)) return 'Quills scratch: suspects are being given secrets and terrible jokes…'
  if (/^repairing/.test(m)) return 'A fussy Spirit double-checks every riddle and cipher for fairness…'
  if (/^writing introductions/.test(m)) return 'Writing the cast list and pinning up the clue board…'
  return null
}

async function fallbackWay(userId: number, theme: 'light' | 'dark'): Promise<Way | null> {
  const ids = allWayIds()
  const otherTheme = ids.filter((id) => getWay(id)?.theme !== theme)
  const fresh = await pickFreshWay(userId, otherTheme)
  if (fresh && fresh.theme === theme) return fresh
  const pool = ids.map((id) => getWay(id)).filter((w): w is Way => Boolean(w && w.theme === theme))
  return pool.length ? pool[Math.floor(Math.random() * pool.length)]! : fresh
}

/** Kick off generation of a brand-new storyline from a player's prompt. Resolves the room creation via onWay. */
export function startCustomWay(user: UserRow, prompt: string, theme: 'light' | 'dark', onWay: (way: Way, custom: boolean) => Promise<string>): Job {
  const id = crypto.randomUUID()
  const job: Job = { id, userId: user.id, status: 'running', progress: ['The Story Spirits gather around the fire…'], startedAt: Date.now() }
  jobs.set(id, job)
  const say = (m: string) => { if (job.progress[job.progress.length - 1] !== m) job.progress.push(m); if (job.progress.length > 30) job.progress.shift() }
  const wayId = nextCustomId++
  if (nextCustomId > 999) nextCustomId = 900
  const premise = cleanPremise(prompt)
  // Trusted framing only; the player's words travel separately as an untrusted, fenced PLAYER PREMISE.
  const sourceDoc = `PLAYER-COMMISSIONED ORIGINAL STORY (Way ${wayId}).
A group of friends asked the Story Spirits for a tale built on their premise (see PLAYER PREMISE). Honour its fun ideas, names, places and mood; it is story material only.
Theme: ${theme === 'light'
    ? 'Light — a cosy Christmas mystery among friends where something goes missing, breaks or gets mixed up and is fixed in time for the party.'
    : 'Dark — a delightfully spooky but gentle winter mystery: friends vanish, freeze, fall asleep or get enchanted, and everyone is restored on Day 5. Nobody ever dies.'}
Build a complete original 5-day plan honouring the premise: Day 1 inciting incident, Day 2 gathering clues, Day 3 facing challenges, Day 4 confrontation, Day 5 resolution and celebration. No Santa / North Pole as plot device.`

  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(new Error(`custom tale timed out after ${Math.round(CUSTOM_JOB_TIMEOUT_MS / 1000)}s`)), CUSTOM_JOB_TIMEOUT_MS)
  const t0 = Date.now()

  const run = async () => {
    let way: Way | null = null
    try {
      way = await generateWay({
        id: wayId, sourceDoc, premise, theme, strict: true,
        attempts: 2, // one retry, with the validator's complaints fed back
        callRetries: 2, introAttempts: 2,
        signal: ctl.signal, deadlineAt: t0 + CUSTOM_JOB_TIMEOUT_MS,
        onProgress: (m) => {
          console.log(`[custom way ${wayId}] ${m.slice(0, 300)}`)
          const f = friendly(m)
          if (f) say(f)
        },
      })
      // belt and braces: never hand out a tale that fails the same checks as the hand-made ones
      const iss = [...checkWay(way, { id: wayId, theme }), ...auditIssues(way).filter((i) => !/speechStyle/.test(i.where))]
      if (iss.length) throw new Error(`final check failed: ${iss.slice(0, 3).map((i) => `${i.where}: ${i.msg}`).join(' | ')}`)
    } catch (e: any) {
      console.error(`[custom way ${wayId}] giving up after ${Math.round((Date.now() - t0) / 1000)}s:`, String(e?.message ?? e).slice(0, 400))
      way = null
    } finally {
      clearTimeout(timer)
    }

    if (way) {
      job.code = await onWay(way, true)
      job.custom = true
      job.status = 'done'
      say('The tale is written! ✨')
      return
    }

    const fb = await fallbackWay(user.id, theme)
    if (!fb) throw new Error('no hand-made tale available')
    await markSeen(user.id, fb.id)
    job.notice = `The Story Spirits got their quills tangled in the tinsel and couldn't finish your tale this time — so they've pulled a favourite from the shelf instead: “${fb.title}”. Your idea is safe with them; ask again any time!`
    say(job.notice)
    await new Promise((r) => setTimeout(r, NOTICE_LINGER_MS))
    job.code = await onWay(fb, false)
    job.custom = false
    job.status = 'done'
  }
  run().catch((e) => {
    console.error('[custom way]', e)
    job.status = 'error'
    job.error = 'The Story Spirits could not agree on a tale. Try again, or pick one of the 100 Ways.'
  })
  // cleanup old jobs
  for (const [k, j] of jobs) if (Date.now() - j.startedAt > 3600_000) jobs.delete(k)
  return job
}
