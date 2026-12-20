export * from './auth'
export * from './users'
export * from './rooms'
export * from './chat'
export * from './taleSeen'
export * from './companions'
export * from './rateLimits'

import type { users } from './users'
import type { rooms, roomActivities, roomMembers } from './rooms'
import type { chat, chatTr, trCache } from './chat'
import type { taleSeen } from './taleSeen'
import type { companionPairs, roomCompanions } from './companions'

export type UserRow = typeof users.$inferSelect
export type NewUser = typeof users.$inferInsert
export type RoomRow = typeof rooms.$inferSelect
export type ActivityRow = typeof roomActivities.$inferSelect
export type RoomMemberRow = typeof roomMembers.$inferSelect
export type ChatRow = typeof chat.$inferSelect
export type ChatTrRow = typeof chatTr.$inferSelect
export type TrCacheRow = typeof trCache.$inferSelect
export type TaleSeenRow = typeof taleSeen.$inferSelect
export type PairRow = typeof companionPairs.$inferSelect
export type RoomCompanionRow = typeof roomCompanions.$inferSelect
