import { z } from '@hono/zod-openapi'
export { errorResponse, OkSchema } from '@/schemas/common.schemas'

const RoomStatus = z.enum(['lobby', 'playing', 'finished']).nullable()

export const LoginResponseSchema = z
  .object({
    token: z.string().openapi({ description: 'better-auth session token: send as Authorization: Bearer <token>' }),
    user: z.any(),
    created: z.boolean().openapi({ description: 'true when this login created the account' }),
    roomCode: z.string().nullable(),
    roomStatus: RoomStatus.openapi({ description: "'finished' tells the client not to auto-enter the room" }),
  })
  .passthrough()
  .openapi('LoginResponse')

export const MeResponseSchema = z
  .object({
    user: z.any(),
    roomCode: z.string().nullable(),
    roomStatus: RoomStatus,
    pastRooms: z.array(z.object({ code: z.string(), title: z.string(), theme: z.string(), win: z.boolean() })),
  })
  .passthrough()
  .openapi('Me')

export const AvatarResponseSchema = z
  .object({ avatar: z.object({ body: z.string(), accent: z.string(), hat: z.string(), scarf: z.boolean() }) })
  .openapi('AvatarResponse')
