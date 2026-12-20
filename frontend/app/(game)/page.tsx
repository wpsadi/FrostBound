import type { Metadata } from "next"
import { Suspense } from "react"
import { LoginScreen } from "@/components/app/LoginScreen"
import { LoginTools } from "@/components/webmcp/Lazy"
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE } from "@/lib/site"
import { fetchInvite, inviteDescription, roomFromNext, roomOgPath, siteOrigin } from "@/app/_invite/invite"

/**
 * Logged-out visitors (and link-preview crawlers, which never carry a session cookie) of /room/CODE are
 * redirected here as /?next=/room/CODE by proxy.ts — so the room's invite preview is served from here too.
 */
export async function generateMetadata({ searchParams }: PageProps<"/">): Promise<Metadata> {
  const code = roomFromNext((await searchParams).next)
  const origin = await siteOrigin()
  const inv = code ? await fetchInvite(code) : null
  if (!code || !inv) {
    return {
      metadataBase: origin,
      openGraph: { type: "website", siteName: SITE_NAME, title: SITE_TITLE, description: SITE_DESCRIPTION, url: "/" },
      twitter: { card: "summary_large_image", title: SITE_TITLE, description: SITE_DESCRIPTION },
      alternates: { canonical: "/" },
    }
  }
  const description = inviteDescription(inv)
  const title = `${inv.title} · Frostbound`
  const image = { url: roomOgPath(inv.code), width: 1200, height: 630, alt: `An invitation to ${inv.title}` }
  return {
    title: { absolute: inv.host ? `${inv.host} invited you to ${inv.title} · Frostbound` : title },
    description,
    metadataBase: origin,
    robots: { index: false },
    openGraph: { type: "website", siteName: "Frostbound", title, description, url: `/room/${inv.code}`, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  }
}

// Lives inside the (game) group so it shares the persistent winter-village layout with /lobby.
export default function Page() {
  return (
    <>
      <Suspense>
        <LoginScreen />
        <LoginTools />
      </Suspense>
    </>
  )
}
