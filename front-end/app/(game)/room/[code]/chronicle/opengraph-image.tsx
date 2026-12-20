import { ImageResponse } from "next/og"
import { CoverCard, COVER_SIZE } from "@/components/game/chronicle/CoverCard"
import { fetchCover } from "@/components/game/chronicle/server"

export const alt = "The storybook cover of a Frostbound Christmas tale"
export const size = COVER_SIZE
export const contentType = "image/png"

/** The storybook's cover as a link preview: title, the friends, "5 days · N stations · M snowballs". */
export default async function Image({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const c = (await fetchCover(code)) ?? {
    code: code.toUpperCase().slice(0, 5) || "SNOW", mood: "cosy" as const, title: "A storybook in the snow",
    tagline: "Five days, a handful of friends, and a Christmas worth writing down.",
    friends: [], colors: [], stats: null, win: null, finished: false,
  }
  return new ImageResponse(<CoverCard c={c} />, { ...size })
}
