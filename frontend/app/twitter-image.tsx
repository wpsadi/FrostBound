import { ImageResponse } from "next/og"
import { InviteCard, OG_SIZE } from "./_invite/card"

export const alt = "Frostbound — a five-day Christmas adventure for friends, in a cosy snowy village at night"
export const size = OG_SIZE
export const contentType = "image/png"

export default function Image() {
  return new ImageResponse(
    <InviteCard
      mood="cosy"
      seed="frostbound"
      kicker="A five-day Christmas adventure"
      title="Frostbound"
      tagline="The snow globe picks a tale. Your friends bring the lanterns. Five nights to set things right."
      cta="Gather your friends"
      note="AI characters · puzzles · mischief"
    />,
    { ...size },
  )
}
