/**
 * Who has ever been part of which room. `users.room_code` is the user's *current* group (one username,
 * one group at a time); room_members remembers past groups too, so a finished tale keeps its cast (and its
 * chronicle stays readable) after the friends move on to their next tale. Rows are never deleted for
 * finished rooms — only a player leaving a room that never finished is forgotten.
 * (storage: repo/members.ts)
 */
import type { UserRow } from '../schema'
import { RoomMembersRepo } from '../repo/members'

export function rememberMember(code: string, userId: number, write = true) { try { RoomMembersRepo.add(code, userId, write) } catch { /* bookkeeping only */ } }
export function forgetMember(code: string, userId: number) { try { RoomMembersRepo.remove(code, userId) } catch { /* bookkeeping only */ } }
export function wasMember(code: string, userId: number) { return RoomMembersRepo.was(code, userId) }
/** current members plus everyone who ever belonged (used for finished rooms) */
export function castOf(code: string): UserRow[] { return RoomMembersRepo.cast(code) }
/** this user's rooms, newest first */
export function roomsOf(userId: number): string[] { return RoomMembersRepo.roomsOf(userId) }
/** a user joins a room: users.room_code + room_members in ONE transaction */
export function joinMember(user: UserRow, code: string) { RoomMembersRepo.join(user, code) }
