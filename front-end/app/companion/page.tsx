import type { Metadata } from 'next'
import { CompanionPlay } from '@/components/game/companion/CompanionPlay'

/**
 * The AI companion's window onto the village (public: authenticated by the pairing code in ?pair=, which only the
 * client reads). Lightweight: no 3D, no game socket; see components/game/companion/CompanionPlay.tsx.
 */
export const metadata: Metadata = {
  title: 'Companion window',
  description: 'Your AI companion plays Frostbound alongside you from this window.',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

export default function CompanionPage() {
  return <CompanionPlay />
}
