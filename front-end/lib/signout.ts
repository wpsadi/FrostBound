'use client'
/**
 * The ONE way to sign out (lobby header "Sign out", in-room Menu "Sign out"). Order matters:
 *  1. POST /api/auth/logout and WAIT for it: ff_token is HttpOnly, so only the server's Set-Cookie
 *     (Max-Age=0, same attributes as at login) can remove it — firing and forgetting let the navigation
 *     below race it, and the proxy still saw a session.
 *  2. clear the client side too: the localStorage token and the ff_session marker cookie (setToken(null)),
 *     plus an expiring ff_session written with the exact attributes setToken uses. ff_lang stays (it is a
 *     device preference, not tied to the account).
 *  3. drop live state: the game WebSocket, any voice call, the zustand stores.
 *  4. router.replace('/') + router.refresh() so no prefetched/cached signed-in RSC payload is reused.
 */
import { getToken, setToken } from './api'
import { apiUrl } from './endpoint'
import { disconnect } from './net'
import { useGame } from './store'
import { useHudUi } from '@/components/game/hud/hudUi'

type Nav = { replace(href: string): void; refresh(): void }

let pending: Promise<void> | null = null

export function signOut(router: Nav): Promise<void> {
  if (pending) return pending
  pending = (async () => {
    const t = getToken()
    try {
      await fetch(apiUrl('/api/auth/logout'), {
        method: 'POST', cache: 'no-store', keepalive: true,
        headers: { 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t}` } : {}) },
        body: '{}',
        signal: AbortSignal.timeout(5000),
      })
    } catch { /* offline: the client-side clear below still signs this device out of the routes */ }
    setToken(null)
    try { document.cookie = 'ff_session=; path=/; max-age=0; samesite=lax' } catch { /* no document */ }
    disconnect()
    import('./voice/client').then((v) => { if (v.inCall()) v.leaveCall() }).catch(() => {})
    useGame.setState(useGame.getInitialState(), true)
    useHudUi.setState(useHudUi.getInitialState(), true)
    router.replace('/')
    router.refresh()
  })().finally(() => { pending = null })
  return pending
}
