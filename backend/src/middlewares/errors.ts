import type { ErrorHandler, NotFoundHandler } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { AppEnv } from '@/utils/app-context'

// `error` stays a human-readable sentence: the frontend (lib/api.ts) shows `.error` to players as-is. `code` is the machine code.

export const notFoundHandler: NotFoundHandler<AppEnv> = (c) =>
  c.json({ error: 'Not found', code: 'NOT_FOUND', message: 'Not found', requestId: c.get('requestId') }, 404)

export const errorHandler: ErrorHandler<AppEnv> = (err, c) => {
  const requestId = c.get('requestId')
  // deliberate errors (HTTPException) keep their status and message
  if (err instanceof HTTPException) return c.json({ error: err.message, message: err.message, requestId }, err.status)
  // anything else is a bug: log the detail, never leak it to the client
  console.error(`[${requestId}] ${c.req.method} ${c.req.path}`, err)
  return c.json({ error: 'Something went wrong in the snow', code: 'INTERNAL_ERROR', message: 'Internal server error', requestId }, 500)
}
