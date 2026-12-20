'use client'
/**
 * WebMCP tools for the login screen ("/"). Mount: <LoginTools /> (renders nothing).
 * sign_in takes the same route as the form in LoginScreen.tsx: POST /api/auth/login → setToken → navigate.
 * The password goes ONLY into that request body: it is never logged, echoed or stored.
 */
import { useRouter } from 'next/navigation'
import { z } from 'zod'
import { adoptAccountLang } from '@/lib/i18n/lang'
import { setToken, ApiError, type LoginResponse } from '@/lib/api'
import { apiWithin } from '@/components/app/scene/util'
import { defineTool, ToolError, useWebMcpTools, type AnyTool } from '@/lib/webmcp'

const ROOM_LINK = /^\/room\/([A-Za-z0-9]{5})$/

/** same destination rules as LoginScreen's nextTarget (an invite link wins, then your current room, then the lobby) */
function destination(roomCode: string | null): string {
  let next: string | null = null
  try { next = new URLSearchParams(location.search).get('next') } catch { /* no location */ }
  if (next && ROOM_LINK.test(next)) return next
  if (roomCode) return `/room/${roomCode}`
  if (next && next.startsWith('/lobby')) return next
  return '/lobby'
}

export function loginTools(nav: { push: (href: string) => void }): AnyTool[] {
  return [
    defineTool({
      name: 'sign_in',
      title: 'Sign in',
      description: 'Sign in to Frostbound with a username and password. Unknown usernames get a new account automatically. On success the page moves on to the lobby (or the room the player was invited to / is already in).',
      input: z.object({
        username: z.string().trim().min(1).max(20).describe('Player name (1-20 characters)'),
        password: z.string().min(1).max(200).describe('Password. Sent only to this site\'s login endpoint; never echoed back.'),
      }),
      annotations: { consequentialHint: true },
      async execute({ username, password }) {
        try {
          const r = await apiWithin<LoginResponse>('/auth/login', { username, password }, 10000)
          setToken(r.token); adoptAccountLang(r.user.lang)
          const to = destination(r.roomCode)
          nav.push(to)
          return { signedInAs: r.user.username, newAccount: r.created, goingTo: to }
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) throw new ToolError('That password does not match this username. (New players: pick a different username.)')
          throw new ToolError((e as Error).message)
        }
      },
    }),
  ]
}

export function LoginTools() {
  const router = useRouter()
  useWebMcpTools(loginTools(router))
  return null
}
