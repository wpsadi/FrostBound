/**
 * The ONE place the browser (and Next's server code) learns where the backend lives.
 *
 * NEXT_PUBLIC_API_URL is the backend's public origin (e.g. https://api.example.com), inlined at BUILD time.
 * Every HTTP call, the game WebSocket (/ws), the voice WebSocket (/voice), the companion SSE stream, voice transcribe
 * and the MCP URL shown to AI companions are derived from it. There is no same-origin proxy, no port guessing and no
 * silent fallback: if it is missing, `next build` fails and any use at runtime throws.
 */
// NOTE: must be the literal `process.env.NEXT_PUBLIC_API_URL` so Next inlines it into the client bundle.
const RAW = process.env.NEXT_PUBLIC_API_URL

export function apiBase(): string {
  const v = (RAW ?? '').trim().replace(/\/+$/, '')
  if (!v) throw new Error('NEXT_PUBLIC_API_URL is not set. Set it (at build time) to the backend public URL, e.g. https://api.example.com — see front-end/.env.example')
  if (!/^https?:\/\//i.test(v)) throw new Error(`NEXT_PUBLIC_API_URL must start with http:// or https:// (got "${v}")`)
  return v
}

/** Absolute backend URL for a path such as `/api/auth/login` or `/mcp`. */
export const apiUrl = (path: string) => apiBase() + (path.startsWith('/') ? path : '/' + path)

/** ws(s):// URL of a backend socket path (`/ws`, `/voice`), derived from the API URL (http→ws, https→wss). */
export const wsUrl = (path: string) => apiBase().replace(/^http/i, 'ws') + path
