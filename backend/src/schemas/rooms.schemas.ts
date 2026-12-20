import { z } from '@hono/zod-openapi'

export { errorResponse, ErrorSchema, OkSchema } from '@/schemas/common.schemas'

/**
 * `:code` in a path. Deliberately lenient (no length limits, unlike RoomCodeParamSchema): the old routes answered any
 * unknown code with 403/404, never 400.
 */
export const RoomCodeAnyParamSchema = z.object({ code: z.string().openapi({ param: { name: 'code', in: 'path' }, example: 'ABCDE' }) })
export const RoomHintParamSchema = RoomCodeAnyParamSchema.extend({ activityId: z.string().openapi({ param: { name: 'activityId', in: 'path' } }) })
export const RoomNpcParamSchema = RoomCodeAnyParamSchema.extend({ npcId: z.string().openapi({ param: { name: 'npcId', in: 'path' } }) })
export const JobIdParamSchema = z.object({ id: z.string().openapi({ param: { name: 'id', in: 'path' } }) })

/** Large game snapshots are not re-modelled: anything the frontend reads must pass through untouched. */
export const AnyObjectSchema = z.object({}).passthrough()

export const OpenRoomsSchema = z.array(z.any())
export const RoomSnapshotSchema = AnyObjectSchema
export const ChronicleSchema = AnyObjectSchema

export const CreatedRoomSchema = z
  .object({ code: z.string(), wayId: z.number(), title: z.string(), tagline: z.string(), theme: z.string(), setting: z.string() })
  .passthrough()
export const JobStartedSchema = z.object({ jobId: z.string() }).passthrough()
export const CreateRoomResultSchema = z.union([CreatedRoomSchema, JobStartedSchema])
export const JobStatusSchema = z.object({ status: z.string() }).passthrough()
export const JoinedSchema = z.object({ code: z.string() }).passthrough()
export const AgainSchema = z.object({ code: z.string(), created: z.boolean().optional() }).merge(CreatedRoomSchema.partial()).passthrough()
export const HintSchema = z.object({ hint: z.any() }).passthrough()
export const InviteCardSchema = z
  .object({ code: z.string(), title: z.string(), tagline: z.string(), theme: z.string(), host: z.string().nullable(), members: z.number(), status: z.string(), seatsLeft: z.number() })
  .passthrough()

/** Invite by email: ONLY recipients come from the client; subject, body, link and sender are built by the server. Extra fields are stripped. */
export const InviteEmailBodySchema = z.object({
  emails: z.array(z.string().trim().toLowerCase().pipe(z.email())).min(1, 'Add at least one email address').max(5, 'At most 5 email addresses at a time'),
})
