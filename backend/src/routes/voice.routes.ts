import { OpenAPIHono } from '@hono/zod-openapi'
import { requireAuth } from '@/auth'
import { transcribeAudioHandler, transcribeAudioRoute } from '@/controllers/voice.controllers/transcribeAudio'
import { defaultHook } from '@/utils/default-hook'
import type { AppEnv } from '@/utils/app-context'

// Mounted at /api/voice in app.ts. Signed-in players only (Bearer token).
const voiceRouter = new OpenAPIHono<AppEnv>({ defaultHook })

voiceRouter.use('*', requireAuth as never) // TODO(assemble): swap for the shared requireUser middleware if the auth agent adds one

voiceRouter.openapi(transcribeAudioRoute, transcribeAudioHandler as never)

export { voiceRouter }
