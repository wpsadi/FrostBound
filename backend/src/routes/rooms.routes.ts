import { OpenAPIHono } from '@hono/zod-openapi'

import { createRoomHandler, createRoomRoute } from '@/controllers/rooms.controllers/createRoom'
import { getChronicleHandler, getChronicleRoute } from '@/controllers/rooms.controllers/getChronicle'
import { getHintHandler, getHintRoute } from '@/controllers/rooms.controllers/getHint'
import { getRoomHandler, getRoomRoute } from '@/controllers/rooms.controllers/getRoom'
import { inviteByEmailHandler, inviteByEmailRoute } from '@/controllers/rooms.controllers/inviteByEmail'
import { joinRoomHandler, joinRoomRoute } from '@/controllers/rooms.controllers/joinRoom'
import { leaveRoomHandler, leaveRoomRoute } from '@/controllers/rooms.controllers/leaveRoom'
import { listOpenRoomsHandler, listOpenRoomsRoute } from '@/controllers/rooms.controllers/listOpenRooms'
import { npcChatHandler, npcChatRoute } from '@/controllers/rooms.controllers/npcChat'
import { playAgainHandler, playAgainRoute } from '@/controllers/rooms.controllers/playAgain'
import { policies, rateLimit } from '@/middlewares/rateLimit'
import { requireUser } from '@/middlewares/userAuth'
import type { AppEnv } from '@/utils/app-context'
import { defaultHook } from '@/utils/default-hook'

// Mounted at /api/rooms in app.ts, AFTER publicRoomsRouter (the public invite card must not hit requireUser).
// /open and /leave are registered before the /{code} routes.
const roomsRouter = new OpenAPIHono<AppEnv>({ defaultHook })

roomsRouter.use('*', requireUser, rateLimit(policies.default))
// per-route abuse limits (after requireUser: keyed by the signed-in user). invite-email consumes its own emailInvite policy in the controller.
roomsRouter.post('/', rateLimit(policies.roomCreate))
roomsRouter.post('/:code/join', rateLimit(policies.roomJoin))
roomsRouter.post('/:code/again', rateLimit(policies.roomJoin))
roomsRouter.post('/:code/hint/:activityId', rateLimit(policies.activity))
roomsRouter.post('/:code/npc/:npcId/chat', rateLimit(policies.chat))

roomsRouter.openapi(listOpenRoomsRoute, listOpenRoomsHandler)
roomsRouter.openapi(createRoomRoute, createRoomHandler)
roomsRouter.openapi(leaveRoomRoute, leaveRoomHandler)
roomsRouter.openapi(joinRoomRoute, joinRoomHandler)
roomsRouter.openapi(inviteByEmailRoute, inviteByEmailHandler)
roomsRouter.openapi(playAgainRoute, playAgainHandler)
roomsRouter.openapi(getRoomRoute, getRoomHandler)
roomsRouter.openapi(getChronicleRoute, getChronicleHandler)
roomsRouter.openapi(getHintRoute, getHintHandler)
roomsRouter.openapi(npcChatRoute, npcChatHandler)

export { roomsRouter }
