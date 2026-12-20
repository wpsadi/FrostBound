/**
 * Hook for words that reach a companion from outside the chat box: the owner SPEAKING to their pet in the call
 * (docs/VOICE.md "Talk to your pet by voice"). It reuses the chat inbox in companion.ts (`routeChat`) instead of duplicating it,
 * so rate limits, instant commands ("come", "follow"), read receipts ('heard') and the `owner_message` event all behave
 * exactly like a typed "@Name …" line from the owner.
 */
import { UsersRepo } from '../repo'
import * as R from './rooms'
import * as Companion from './companion'

export type OwnerMessageSource = 'voice'
export type OwnerDelivery = { ok: true; pet: { id: string; name: string }; id: string } | { ok: false; reason: 'no_room' | 'no_pet' | 'busy' }

/** Put `text` (already transcribed, plain) in the inbox of `username`'s own companion. Never reaches anyone else's pet. */
export async function deliverOwnerMessageToPet(username: string, text: string, _source: OwnerMessageSource): Promise<OwnerDelivery> {
  const user = await UsersRepo.byName(username)
  if (!user?.room_code) return { ok: false, reason: 'no_room' }
  return (await R.withRoom(user.room_code, (room) => deliver(room, user, text))) ?? { ok: false, reason: 'no_room' }
}
function deliver(room: R.Room, user: NonNullable<Awaited<ReturnType<typeof UsersRepo.byName>>>, text: string): OwnerDelivery {
  const username = user.username
  const pet = room.state.companions?.[username]
  if (!pet || pet.expiresAt <= Date.now()) return { ok: false, reason: 'no_pet' }
  const id = `voice_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  const hit = Companion.routeChat(room, user, `@${pet.name} ${text}`, id)
  return hit ? { ok: true, pet: hit, id } : { ok: false, reason: 'busy' }
}
