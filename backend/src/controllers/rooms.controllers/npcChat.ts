import { createRoute, z } from '@hono/zod-openapi'
import type { ModelMessage } from 'ai'

import * as ai from '@/ai'
import * as R from '@/game/rooms'
import * as Collab from '@/game/collab'
import { errorResponse, RoomNpcParamSchema } from '@/schemas/rooms.schemas'
import { memberRoom } from '@/utils/room-access'
import type { AppContext } from '@/utils/app-context'

export const npcChatRoute = createRoute({
  method: 'post',
  path: '/{code}/npc/{npcId}/chat',
  tags: ['Rooms'],
  summary: 'Talk to a villager',
  description:
    'JSON body { message: string (max 400), history?: [{role: "user" | "assistant", content}] (last 8) }. Answers a text/plain STREAM of the reply; headers X-Reply-Id, X-Questions-Left, X-Perk. ' +
    'Limits: daily question allowance and one reply at a time, 6 a minute (429 { error }).',
  request: { params: RoomNpcParamSchema },
  responses: {
    200: { content: { 'text/plain': { schema: z.string() } }, description: 'Streamed reply (X-Reply-Id header)' },
    400: errorResponse('Empty message'),
    401: errorResponse('Unauthorized'),
    403: errorResponse('Not a member of this room'),
    404: errorResponse('No such villager'),
    429: errorResponse('Question limit reached'),
  },
})

// per-user burst limit on NPC chat (on top of the daily question allowance): one reply at a time, ≤ 6 a minute
const npcBurst = new Map<string, { hits: number[]; busy: number }>()
function npcBurstGate(userId: string): string | null {
  const now = Date.now()
  const b = npcBurst.get(userId) ?? { hits: [], busy: 0 }
  b.hits = b.hits.filter((t) => now - t < 60_000)
  if (b.busy && now - b.busy < 30_000) return 'is still answering your last question'
  if (b.hits.length >= 6) return 'holds up a mitten — "One question at a time, please! Catch your breath."'
  b.hits.push(now); b.busy = now; npcBurst.set(userId, b)
  if (npcBurst.size > 5000) npcBurst.clear()
  return null
}
const npcBurstDone = (userId: string) => { const b = npcBurst.get(userId); if (b) b.busy = 0 }

export const npcChatHandler = async (c: AppContext) => {
  const room = await memberRoom(c).catch((e) => { console.error('[npc]', e); return undefined })
  if (room === undefined) return c.json({ error: 'NPC_ERROR', message: 'Failed to talk to the villager' }, 500) as never
  if (!room) return c.json({ error: 'Not a member of this room' }, 403)
  const u = c.get('user')
  const npc = room.way.npcs.find((n) => n.id === c.req.param('npcId'))
  if (!npc) return c.json({ error: 'Nobody by that name here' }, 404)
  const raw: unknown = await c.req.json().catch(() => ({}))
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>
  const message = String(b.message ?? '').trim().slice(0, 400)
  if (!message) return c.json({ error: 'Say something!' }, 400)
  // parse history before spending the burst slot / question allowance: a malformed entry must never throw past them
  const history: ModelMessage[] = (Array.isArray(b.history) ? (b.history as unknown[]) : [])
    .slice(-8)
    .filter((m): m is { role: 'user' | 'assistant'; content: string } =>
      !!m && typeof m === 'object' && ((m as { role?: unknown }).role === 'user' || (m as { role?: unknown }).role === 'assistant') && typeof (m as { content?: unknown }).content === 'string')
    .map((m) => ({ role: m.role, content: m.content.slice(0, 600) }))
  const uid = String(u.id)
  const gate = await R.withRoom(room.code, (r) => {
    const allow = R.npcAllowance(r, u)
    if (!allow.ok) return { status: 429 as const, error: `${npc.name} yawns: "Come back tomorrow, I've talked myself hoarse!" (daily question limit reached)` }
    const burst = npcBurstGate(uid)
    if (burst) return { status: 429 as const, error: `${npc.name} ${burst}` }
    R.countNpcQuestion(r, u)
    R.bumpStat(r, u.username, 'npcChats')
    R.roomLog(r, 'ai', `${u.username} chatted with ${npc.name}.`, u.username)
    return { allow }
  })
  if (!gate) return c.json({ error: 'Not a member of this room' }, 403)
  if ('error' in gate) return c.json({ error: gate.error as string }, gate.status)
  const allow = gate.allow
  try {
    // works with AI off too: npcChat then answers with an in-character canned line from the way file
    const solved = Object.entries(room.state.activities ?? {}).filter(([, st]) => st?.status === 'done').map(([id]) => id)
    const result = ai.npcChat({ ...R.storyCtxFor(room, R.langOf(u)), solved }, npc, u.username, message, history) // replies in the asker's language
    void result.text.finally(() => npcBurstDone(uid))
    // friends near the villager overhear the first line; the asker may pin the reply (WS npc:pin with this id)
    const replyId = Collab.newReplyId()
    void result.text.then((t) => Collab.npcReplied(room.code, u.username, npc, replyId, t, room.state.day), () => {})
    // X-Perk: the role that granted this (extra) question, URI-encoded (headers must stay ASCII)
    return result.toTextStreamResponse({ headers: { 'X-Questions-Left': String(allow.left - 1), 'X-Reply-Id': replyId, ...(allow.perk ? { 'X-Perk': encodeURIComponent(allow.perk) } : {}), 'Cache-Control': 'no-cache' } }) as never
  } catch (e) {
    npcBurstDone(uid)
    console.error('[npc]', e)
    return c.text(`${npc.name} is lost in thought… try again in a moment.`, 200)
  }
}
