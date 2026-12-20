import { z } from '@hono/zod-openapi'

/** Standard error body: { error: "SOME_CODE", message } (the frontend reads `error` for display and `message` as detail). */
export const ErrorSchema = z.object({ error: z.string(), message: z.string().optional() }).passthrough()

/** `errorResponse("Not found")` for the `responses` map of a createRoute. */
export const errorResponse = (description: string) => ({ content: { 'application/json': { schema: ErrorSchema } }, description })

export const OkSchema = z.object({ ok: z.boolean() }).passthrough()

/** A 5-char room code in a path. */
export const RoomCodeParamSchema = z.object({ code: z.string().min(3).max(12).openapi({ param: { name: 'code', in: 'path' } }) })
