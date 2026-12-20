'use client'
import { create } from 'zustand'

/** "Invite by email" popup state. `copied` = the link was just copied by the share action that opened it. */
export const useInviteEmailUi = create<{ code: string | null; copied: boolean }>(() => ({ code: null, copied: false }))

/** Open the optional "Invite by email" dialog for a room (needs <InviteEmailLayer/> mounted). No code → no-op. */
export function openInviteEmail(code: string | null | undefined, copied = true) {
  if (!code) return
  useInviteEmailUi.setState({ code, copied })
}
export const closeInviteEmail = () => useInviteEmailUi.setState({ code: null })
