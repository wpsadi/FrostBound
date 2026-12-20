import { createRoute } from '@hono/zod-openapi'

import { env } from '@/env'
import * as R from '@/game/rooms'
import { limitedBody, consumePolicy, policies, userSubject } from '@/middlewares/rateLimit'
import { errorResponse, InviteEmailBodySchema, OkSchema, RoomCodeAnyParamSchema } from '@/schemas/rooms.schemas'
import type { AppContext } from '@/utils/app-context'
import { Email, maskEmail } from '@/utils/email'
import { isBlockedDomain, normaliseEmails } from '@/utils/emailPolicy'
import { buildInviteEmail } from '@/utils/inviteEmail'

export const inviteByEmailRoute = createRoute({
  method: 'post',
  path: '/{code}/invite-email',
  tags: ['Rooms'],
  summary: 'Invite friends by email',
  description:
    'Room members only. Body: { emails } (1-5). Subject, text, link and sender are built by the server from the room; the client controls only the recipients. ' +
    'Per-address delivery results are never revealed (always a generic ok). Limits: 1/min and 10/hour per user, 20/day per room.',
  request: {
    params: RoomCodeAnyParamSchema,
    body: { required: true, content: { 'application/json': { schema: InviteEmailBodySchema } } },
  },
  responses: {
    200: { content: { 'application/json': { schema: OkSchema } }, description: 'Accepted (generic: says nothing about individual addresses)' },
    400: errorResponse('Invalid input'),
    401: errorResponse('Unauthorized'),
    403: errorResponse('Not a member of this room'),
    404: errorResponse('No such room'),
    429: errorResponse('Rate limited (Retry-After header)'),
    502: errorResponse('The mail server could not be reached'),
    500: errorResponse('Internal server error'),
    503: errorResponse('Email not configured / rate limiter unavailable'),
  },
})

/** nodemailer/our wrapper: only the codes that say "the message itself was refused" do not count as a transport failure */
const isTransportFailure = (e: unknown) => !/\((EENVELOPE|EMESSAGE)\)|invalid recipient/.test(String((e as Error)?.message ?? ''))

export const inviteByEmailHandler = async (c: AppContext) => {
  try {
    const user = c.get('user')
    const code = (c.req.param('code') as string).trim().toUpperCase()
    const room = await R.readRoom(code)
    if (!room) return c.json({ error: 'NOT_FOUND', message: 'No room with that code' }, 404)
    if (user.room_code !== room.code) return c.json({ error: 'FORBIDDEN', message: 'Only members of this room can invite' }, 403)
    if (room.state.status === 'finished') return c.json({ error: 'INVALID_INPUT', message: 'This adventure has already finished' }, 400)
    // not configured: answer BEFORE touching the quota
    if (!Email.configured) return c.json({ error: 'EMAIL_NOT_CONFIGURED', message: "Email isn't set up yet" }, 503)

    const { emails } = c.req.valid('json' as never) as { emails: string[] }
    const list = normaliseEmails(emails)
    if (list.length < 1 || list.length > 5) return c.json({ error: 'INVALID_INPUT', message: 'Provide 1 to 5 distinct email addresses' }, 400)

    const v = await consumePolicy(policies.emailInvite, userSubject(user.id), { room: room.code })
    if (!v.ok) {
      c.header('Retry-After', String(v.retryAfterSeconds))
      return c.json(limitedBody(v), v.unavailable ? 503 : 429)
    }

    const ms = R.members(room)
    const msg = buildInviteEmail({
      inviter: user.username,
      room: {
        code: room.code, title: room.way.title, tagline: room.way.tagline, theme: room.way.theme === 'dark' ? 'dark' : 'light',
        members: ms.length, maxMembers: R.MAX_MEMBERS, status: room.state.status === 'lobby' ? 'lobby' : room.state.status,
        day: room.state.status === 'playing' ? room.state.day : null,
      },
      link: `${env.frontendOrigins[0]}/room/${room.code}`,
    })

    let attempted = 0, failed = 0, transportFailed = 0, skipped = 0
    for (const to of list) {
      if (isBlockedDomain(to)) { skipped++; console.log(`[invite-email] room ${room.code}: skipped ${maskEmail(to)} (blocked domain)`); continue }
      attempted++
      try { await Email.send({ to, ...msg }) } catch (e) {
        failed++
        if (isTransportFailure(e)) transportFailed++
      }
    }
    console.log(`[invite-email] room ${room.code} by user ${user.id}: ${list.length} recipient(s), ${attempted} attempted, ${failed} failed, ${skipped} skipped`)
    if (attempted > 0 && transportFailed === attempted) {
      return c.json({ error: 'EMAIL_SEND_FAILED', message: "We couldn't reach the mail server. Please try again in a moment." }, 502)
    }
    return c.json({ ok: true }, 200)
  } catch (error) {
    console.error('Error inviting by email:', (error as Error).message)
    return c.json({ error: 'INVITE_EMAIL_ERROR', message: 'Failed to send invitations' }, 500)
  }
}
