'use client'
/**
 * WebMCP tools for the lobby ("/lobby"). Mount: <LobbyTools /> (renders nothing).
 * Same requests as LobbyScreen.tsx: POST /api/rooms, POST /api/rooms/:code/join, GET /api/rooms/open.
 */
import { useRouter } from 'next/navigation'
import { z } from 'zod'
import { ApiError } from '@/lib/api'
import type { RoomSummary } from '@/lib/game/protocol'
import { apiWithin, extractCode } from '@/components/app/scene/util'
import { defineTool, ToolError, useWebMcpTools, type AnyTool } from '@/lib/webmcp'

/** a 409 "you're already in room X" → X */
function conflictRoom(e: unknown): string | null {
  if (!(e instanceof ApiError) || e.status !== 409) return null
  const c = e.data?.code
  return typeof c === 'string' ? c : null
}

export function lobbyTools(nav: { push: (href: string) => void }): AnyTool[] {
  return [
    defineTool({
      name: 'start_adventure',
      title: 'Start a new adventure',
      description: 'Start a new five-day Christmas tale (the snow globe picks a random story) with the signed-in player as host, then open its room. If the player is already in a room, opens that room instead.',
      input: z.object({
        pace: z.enum(['marathon', 'daily']).optional().describe('"marathon" (default): next day whenever the group is ready. "daily": one day unlocks every 24 h.'),
        trickster: z.boolean().optional().describe('Secretly make one friend a mischievous Trickster (default true).'),
        name: z.string().trim().max(40).optional().describe('Optional name for the group/room.'),
      }),
      annotations: { consequentialHint: true },
      async execute({ pace, trickster, name }) {
        const body: Record<string, unknown> = { pace: pace ?? 'marathon', trickster: trickster ?? true }
        if (name) body.name = name
        try {
          const r = await apiWithin<{ code: string; title: string; tagline: string; theme: 'light' | 'dark'; setting: string }>('/rooms', body, 12000)
          try { sessionStorage.setItem('fb:fresh-room', r.code) } catch { /* private mode */ }
          nav.push(`/room/${r.code}`)
          return { code: r.code, title: r.title, tagline: r.tagline, mood: r.theme === 'dark' ? 'gently spooky' : 'cosy', setting: r.setting, inviteLink: `${location.origin}/room/${r.code}` }
        } catch (e) {
          const there = conflictRoom(e)
          if (there) { nav.push(`/room/${there}`); return { alreadyInRoom: there, note: (e as Error).message } }
          throw new ToolError((e as Error).message)
        }
      },
    }),
    defineTool({
      name: 'join_room',
      title: 'Join a room',
      description: 'Join a friend\'s adventure by its 5-character room code (an invite link also works) and open it.',
      input: z.object({ code: z.string().min(5).max(200).describe('Room code like "FROST", or an invite link …/room/FROST') }),
      annotations: { consequentialHint: true },
      async execute({ code }) {
        const c = extractCode(code)
        if (c.length !== 5) throw new ToolError('Room codes are 5 letters, like FROST.')
        try {
          const r = await apiWithin<{ code: string }>(`/rooms/${c}/join`, {}, 9000)
          nav.push(`/room/${r.code}`)
          return { joined: r.code }
        } catch (e) {
          const there = conflictRoom(e)
          if (there) { nav.push(`/room/${there}`); return { alreadyInRoom: there, note: (e as Error).message } }
          throw new ToolError((e as Error).message)
        }
      },
    }),
    defineTool({
      name: 'list_open_rooms',
      title: 'List open rooms',
      description: 'List adventures that can be joined right now (code, name, tale, host, players).',
      input: z.object({}),
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      async execute() {
        const rooms = await apiWithin<RoomSummary[]>('/rooms/open', undefined, 8000)
        return {
          count: rooms.length,
          rooms: rooms.map((r) => ({ code: r.code, name: r.name, tale: r.wayTitle, mood: r.theme === 'dark' ? 'gently spooky' : 'cosy', host: r.host, players: r.members, status: r.status })),
        }
      },
    }),
  ]
}

export function LobbyTools() {
  const router = useRouter()
  useWebMcpTools(lobbyTools(router))
  return null
}
