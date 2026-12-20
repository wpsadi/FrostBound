import { createRoute } from '@hono/zod-openapi'
import * as ChatTr from '@/game/chatTr'
import { isLang } from '@/i18n/lang'
import { errorResponse, TranslateResponseSchema } from '@/schemas/translate.schemas'
import type { AppContext } from '@/utils/app-context'

export const translateTextRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['Translate'],
  summary: 'Translate a chat line',
  description: 'Body {text, to: "en"|"hi"|"hinglish", from?}. Errors: 400 bad lang / bad text, 429 slow down, 503 ai off.',
  responses: {
    200: { content: { 'application/json': { schema: TranslateResponseSchema } }, description: 'Translation' },
    400: errorResponse('Invalid input'),
    401: errorResponse('Unauthorized'),
    429: errorResponse('Slow down'),
    500: errorResponse('Internal server error'),
    503: errorResponse('AI off'),
  },
})

export const translateTextHandler = async (c: AppContext) => {
  try {
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    if (!isLang(b.to)) return c.json({ error: 'bad lang' }, 400)
    const r = await ChatTr.translateOnce(c.get('user').username, String(b.text ?? ''), b.to, isLang(b.from) ? b.from : undefined)
    if ('error' in r) return c.json({ error: r.error }, r.status as 400)
    return c.json(r, 200)
  } catch (error) {
    console.error('Error translating:', error)
    return c.json({ error: 'TRANSLATE_ERROR', message: 'Failed to translate' }, 500)
  }
}
