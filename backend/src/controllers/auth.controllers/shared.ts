import * as R from '@/game/rooms'

/** 'finished' tells the client not to auto-enter the room: a finished tale is a chronicle, not a place to wait. */
export async function roomStatusOf(code: string | null): Promise<'lobby' | 'playing' | 'finished' | null> {
  return code ? ((await R.readRoom(code))?.state.status ?? null) : null
}
