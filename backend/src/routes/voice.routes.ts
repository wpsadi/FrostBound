import { OpenAPIHono } from '@hono/zod-openapi'
import { transcribeAudioHandler, transcribeAudioRoute } from '@/controllers/voice.controllers/transcribeAudio'
import { policies, rateLimit } from '@/middlewares/rateLimit'
import { requireUser } from '@/middlewares/userAuth'
import { defaultHook } from '@/utils/default-hook'
import type { AppEnv } from '@/utils/app-context'

// Mounted at /api/voice in app.ts. Signed-in players only (Bearer token).
const voiceRouter = new OpenAPIHono<AppEnv>({ defaultHook })

voiceRouter.use('*', requireUser, rateLimit(policies.default))
voiceRouter.use('/transcribe', rateLimit(policies.voiceTranscribe))

voiceRouter.openapi(transcribeAudioRoute, transcribeAudioHandler as never)

export { voiceRouter }
