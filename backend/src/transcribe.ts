// Compat shim: the logic moved to utils/transcribe.ts, the handler to controllers/voice.controllers/transcribeAudio.ts.
export { TRANSCRIBE_MODEL, MAX_BYTES, MAX_MS } from '@/utils/transcribe'
export { transcribeAudioHandler as transcribeRoute } from '@/controllers/voice.controllers/transcribeAudio'
