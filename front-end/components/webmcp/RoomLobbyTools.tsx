'use client'
/**
 * WebMCP tools for the room lobby (the hearth before the tale begins). Mount: <RoomLobbyTools /> anywhere
 * under /room/[code]; it registers only while the room's status is 'lobby' and renders nothing.
 * Same socket messages as RoomLobby.tsx / Hearth.tsx: { t: 'ready' }, { t: 'reroll' }, { t: 'start' };
 * the invite link is copied with the same copyText() as the invite tag.
 */
import { z } from 'zod'
import { useGame } from '@/lib/store'
import { send } from '@/lib/net'
import { copyText } from '@/components/app/scene/util'
import { defineTool, ToolError, useWebMcpTools, waitFor, type AnyTool } from '@/lib/webmcp'

const sub = (fn: () => void) => useGame.subscribe(fn)

function lobbyRoom() {
  const g = useGame.getState()
  const room = g.room
  if (!room || !g.connected) throw new ToolError('Not connected to the room yet. Try again in a moment.')
  if (room.status !== 'lobby') throw new ToolError('The tale has already begun: this only works in the room lobby.')
  return room
}
const isHost = (room: NonNullable<ReturnType<typeof useGame.getState>['room']>) => room.you.userId === room.hostId

/** a server refusal arrives as { t: 'error' } → a toast + errorSeq bump; returns its text */
function lastErrorAfter(seq: number) {
  const g = useGame.getState()
  if (g.errorSeq === seq) return null
  return [...g.toasts].reverse().find((t) => t.tone === 'bad')?.text ?? 'The server said no.'
}

export function roomLobbyTools(): AnyTool[] {
  return [
    defineTool({
      name: 'light_lantern',
      title: 'Light my lantern',
      description: 'Mark yourself ready (light your lantern by the hearth) so the host knows you are set to begin. Pass lit=false to put it out again.',
      input: z.object({ lit: z.boolean().optional().describe('true (default) = ready, false = not ready') }),
      async execute({ lit = true }, { signal }) {
        const room = lobbyRoom()
        const me = room.you.username
        const seq = useGame.getState().errorSeq
        send({ t: 'ready', ready: lit })
        const ok = await waitFor(sub, () => !!useGame.getState().room?.ready?.[me] === lit || lastErrorAfter(seq) !== null, 5000, signal)
        const err = lastErrorAfter(seq)
        if (err) throw new ToolError(err)
        const r = useGame.getState().room!
        const litCount = r.members.filter((m) => r.ready?.[m.username]).length
        return { lit, confirmed: !!ok, lanternsLit: `${litCount} of ${r.members.length}` }
      },
    }),
    defineTool({
      name: 'reroll_tale',
      title: 'Shake the snow globe',
      description: 'Host only: swap tonight\'s tale for a different random story before the adventure begins.',
      input: z.object({}),
      async execute(_input, { signal }) {
        const room = lobbyRoom()
        if (!isHost(room)) throw new ToolError('Only the host can shake the snow globe for another tale.')
        const before = room.way.title
        const seq = useGame.getState().errorSeq
        send({ t: 'reroll' })
        await waitFor(sub, () => useGame.getState().room?.way.title !== before || lastErrorAfter(seq) !== null, 6000, signal)
        const err = lastErrorAfter(seq)
        if (err) throw new ToolError(err)
        const way = useGame.getState().room?.way
        if (!way || way.title === before) return { changed: false, note: 'The globe is still swirling; check get_game_state in a moment.' }
        return { changed: true, title: way.title, tagline: way.tagline, setting: way.setting.name, mood: way.theme === 'dark' ? 'gently spooky' : 'cosy' }
      },
    }),
    defineTool({
      name: 'begin_adventure',
      title: 'Begin the adventure',
      description: 'Host only: open the storybook and start day 1 for everyone in the room (friends can still join later).',
      input: z.object({}),
      annotations: { consequentialHint: true },
      async execute(_input, { signal }) {
        const room = lobbyRoom()
        if (!isHost(room)) throw new ToolError('Only the host can begin the adventure. Light your lantern (light_lantern) to show you are ready.')
        const seq = useGame.getState().errorSeq
        send({ t: 'start' })
        await waitFor(sub, () => useGame.getState().room?.status === 'playing' || lastErrorAfter(seq) !== null, 8000, signal)
        const err = lastErrorAfter(seq)
        if (err) throw new ToolError(err)
        const r = useGame.getState().room
        return { started: r?.status === 'playing', day: r?.day, phase: r?.phase, tale: r?.way.title }
      },
    }),
    defineTool({
      name: 'copy_invite_link',
      title: 'Copy the invite link',
      description: 'Copy this room\'s invite link to the clipboard (and return it) so friends can join.',
      input: z.object({}),
      async execute() {
        const room = useGame.getState().room
        if (!room) throw new ToolError('Not in a room yet.')
        const link = `${location.origin}/room/${room.code}`
        const title = room.way.title
        const copied = await copyText(title ? `Join me in Frostbound — ${title}: ${link}` : `Join me in Frostbound: ${link}`)
        return { link, code: room.code, copiedToClipboard: copied }
      },
    }),
  ]
}

export function RoomLobbyTools() {
  const inLobby = useGame((s) => s.room?.status === 'lobby')
  useWebMcpTools(roomLobbyTools(), inLobby)
  return null
}
