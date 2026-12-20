import { env } from '@/env'

/** Where MCP clients reach this backend: PUBLIC_URL, else (dev) the origin the request came in on. */
export function backendOrigin(c: { req: { header: (k: string) => string | undefined; url: string } }) {
  if (env.publicUrl) return env.publicUrl
  const host = c.req.header('x-forwarded-host') ?? c.req.header('host')
  if (host && /^[a-z0-9.:-]+$/i.test(host)) return `${c.req.header('x-forwarded-proto') === 'https' ? 'https' : 'http'}://${host}`
  return new URL(c.req.url).origin
}

/** `{ api, web }` handed to Companion.pair: this backend and the first allowed frontend origin. */
export const pairOrigins = (c: Parameters<typeof backendOrigin>[0]) => ({ api: backendOrigin(c), web: env.frontendOrigins[0]! })
