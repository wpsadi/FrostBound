import { ImageResponse } from "next/og"
import { InviteCard, OG_SIZE } from "@/app/_invite/card"
import { fetchInvite, inviteLine } from "@/app/_invite/invite"

export const alt = "An invitation to a Frostbound Christmas tale"
export const size = OG_SIZE
export const contentType = "image/png"

export default async function Image({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const inv = await fetchInvite(code)
  if (!inv) {
    return new ImageResponse(
      <InviteCard mood="cosy" seed={code} kicker="Frostbound · a Christmas adventure" title="A door in the snow"
        tagline="This invite has drifted under the snow — but a new tale is always waiting by the fire."
        cta="Gather your friends" />,
      { ...size },
    )
  }
  const spooky = inv.theme === "dark"
  const note = inv.status === "finished" ? "This tale has been told"
    : inv.seatsLeft <= 0 ? "Six friends by the fire"
    : inv.status === "playing" ? `Under way · ${inv.seatsLeft} ${inv.seatsLeft === 1 ? "seat" : "seats"} left`
    : `${inv.seatsLeft} ${inv.seatsLeft === 1 ? "seat" : "seats"} left ${spooky ? "by the candle" : "by the fire"}`
  return new ImageResponse(
    <InviteCard
      mood={spooky ? "spooky" : "cosy"}
      seed={inv.code}
      kicker={spooky ? "Frostbound · a moonlit winter tale" : "Frostbound · a cosy Christmas tale"}
      title={inv.title}
      tagline={inv.tagline}
      cta={inviteLine(inv)}
      note={note}
    />,
    { ...size },
  )
}
