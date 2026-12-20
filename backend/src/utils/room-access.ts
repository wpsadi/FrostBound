import * as R from '@/game/rooms'
import { wasMember } from '@/game/history'
import type { AppContext } from '@/utils/app-context'

/** The room in `:code` if the signed-in user may see it (current member, or past member of a finished tale), else null. */
export async function memberRoom(c: AppContext): Promise<R.Room | null> {
  const u = c.get('user')
  const room = await R.readRoom(c.req.param('code') as string)
  if (!room) return null
  // past members can still read a finished tale after moving on to their next one
  if (u.room_code !== room.code && !(room.state.status === 'finished' && (await wasMember(room.code, u.id)))) return null
  return room
}

/** member check + run `fn` on the freshly loaded room, persisting what it changed (see game/rooms.ts withRoom) */
export async function inRoom<T>(c: AppContext, fn: (room: R.Room) => T | Promise<T>): Promise<T | null> {
  const room = await memberRoom(c)
  return room ? R.withRoom(room.code, fn) : null
}
