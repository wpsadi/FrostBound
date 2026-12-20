import type { Metadata } from "next"
import { GameClient } from "@/components/game/GameClient"
import { RoomLobbyTools, GameTools } from "@/components/webmcp/Lazy"
import { RoomTheme } from "@/components/app/scene/RoomTheme"
import { fetchInvite, inviteDescription, siteOrigin } from "@/app/_invite/invite"

export async function generateMetadata({ params }: PageProps<"/room/[code]">): Promise<Metadata> {
  const { code } = await params
  const CODE = code.toUpperCase()
  const [inv, origin] = await Promise.all([fetchInvite(CODE), siteOrigin()])
  if (!inv) return { title: `Room ${CODE}`, metadataBase: origin, robots: { index: false } }
  const title = inv.host ? `${inv.title} — join ${inv.host}` : inv.title
  const description = inviteDescription(inv)
  return {
    title,
    description,
    metadataBase: origin,
    robots: { index: false }, // private friend groups: previewable, not indexable
    openGraph: { type: "website", siteName: "Frostbound", title: `${inv.title} · Frostbound`, description, url: `/room/${CODE}` },
    twitter: { card: "summary_large_image", title: `${inv.title} · Frostbound`, description },
  }
}

export default async function RoomPage({ params }: PageProps<"/room/[code]">) {
  const { code } = await params
  const CODE = code.toUpperCase()
  // same (cached) invite fetch as the metadata + root layout: the tale's mood before the room's first paint
  const inv = await fetchInvite(CODE)
  return (
    <>
      <RoomTheme theme={inv ? (inv.theme === "dark" ? "spooky" : "cosy") : null} />
      <GameClient code={CODE} />
      <RoomLobbyTools />
      <GameTools />
    </>
  )
}
