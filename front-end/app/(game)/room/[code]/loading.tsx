import { FullscreenLoader } from '@/components/ui/Loader'

/**
 * Route fallback while the room's payload streams in. Same night-sky screen as the room's own
 * "connecting" state (GameClient → LoadingSnow), so the hand-off is seamless. The globe + words only
 * fade in after 200 ms (CSS delay): quick hops show just the backdrop, never a strobing loader.
 */
export default function Loading() {
  return (
    <>
      <FullscreenLoader title="Following the lantern light to your friends…" delay={200} />
    </>
  )
}
