'use client'
/**
 * Everything that makes friends feel present and celebrated, in one mount:
 * the moment watcher, the friend-solve ribbon, the group-progress garland, the friend card,
 * and a polite live region so screen-reader players hear the moments too.
 * Mounted by <Members/> (Hud.tsx), next to the gift tags it animates.
 */
import { useGame } from '@/lib/store'
import { useFriendMoments } from './useFriendMoments'
import { FriendRibbon } from './FriendRibbon'
import { GarlandBanner } from './GarlandBanner'
import { MemberCard } from './MemberCard'
import { useSocial } from './socialStore'

export function SocialLayer() {
  useFriendMoments()
  const playing = useGame((s) => s.room?.status === 'playing')
  const said = useSocial((s) => s.said)
  const solve = useSocial((s) => s.solve)
  return (
    <>
      {playing && <FriendRibbon />}
      {playing && <GarlandBanner />}
      <MemberCard />
      <div className="sr-only" role="status" aria-live="polite">
        {solve && <span key={`s${solve.id}`}>{solve.names.join(' and ')} solved {solve.title}! Press Cheer to celebrate them.</span>}
        {said && <span key={`a${said.id}`}>{said.text}</span>}
      </div>
    </>
  )
}
