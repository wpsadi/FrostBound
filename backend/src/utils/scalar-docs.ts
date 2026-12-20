import { Scalar } from '@scalar/hono-api-reference'

// The better-auth schema is only listed when the endpoint exists: set AUTH_OPENAPI=1 once the plugin
// `openAPI()` is enabled in auth.ts (it serves /api/auth/open-api/generate-schema).
const sources = [
  { url: '/docs', title: 'General' },
  ...(process.env.AUTH_OPENAPI ? [{ url: '/api/auth/open-api/generate-schema', title: 'Auth' }] : []),
]

export const ScalarDocs = Scalar({ pageTitle: 'Frostbound API', sources })
