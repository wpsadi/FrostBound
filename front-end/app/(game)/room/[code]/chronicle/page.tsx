import type { Metadata } from "next"
import { Chronicle } from "@/components/game/Chronicle"
import { siteOrigin } from "@/app/_invite/invite"
import { coverFriendsLine, fetchCover } from "@/components/game/chronicle/server"
import { getT } from "@/lib/i18n/server"

// No explicit openGraph.images: the sibling opengraph-image.tsx supplies the cover (an explicit list would override it).
export async function generateMetadata({ params }: PageProps<"/room/[code]/chronicle">): Promise<Metadata> {
  const { code } = await params
  const CODE = code.toUpperCase()
  const [c, origin, { t }] = await Promise.all([fetchCover(CODE), siteOrigin(), getT()])
  if (!c) return { title: t("chronicle.meta.title"), metadataBase: origin, robots: { index: false } }
  const title = t("chronicle.meta.titleOf", { title: c.title })
  const description = `${c.tagline ? `${c.tagline} ` : ""}${t("chronicle.meta.description", { friends: coverFriendsLine(c) })}${c.stats ? ` · ${c.stats}` : ""}.`
  return {
    title,
    description,
    metadataBase: origin,
    robots: { index: false }, // friends' keepsake: previewable, not indexable
    openGraph: { type: "article", siteName: "Frostbound", title: t("chronicle.shareTitle", { title: c.title }), description, url: `/room/${CODE}/chronicle` },
    twitter: { card: "summary_large_image", title: t("chronicle.shareTitle", { title: c.title }), description },
  }
}

export default async function ChroniclePage({ params }: PageProps<"/room/[code]/chronicle">) {
  const { code } = await params
  return <Chronicle code={code.toUpperCase()} />
}
