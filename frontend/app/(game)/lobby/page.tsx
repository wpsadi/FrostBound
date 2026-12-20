import type { Metadata } from "next"
import { LobbyScreen } from "@/components/app/LobbyScreen"
import { LobbyTools } from "@/components/webmcp/Lazy"

export const metadata: Metadata = { title: "Lobby" }

/**
 * The backend is a separate origin and the session token lives in the browser, so who's here is resolved by the client
 * (GET /api/auth/me from LobbyScreen) — the route gate in proxy.ts only checks the ff_session marker.
 */
export default function LobbyPage() {
  return (
    <>
      <LobbyScreen />
      <LobbyTools />
    </>
  )
}
