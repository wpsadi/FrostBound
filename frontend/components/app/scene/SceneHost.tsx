'use client'
import { usePathname } from 'next/navigation'
import { useGame } from '@/lib/store'
import { WinterScene } from './WinterScene'

/**
 * Lives in the (game) layout so the village does NOT remount between "/" (login) and "/lobby":
 * the snow keeps falling and the parallax keeps its place as you walk from the gate to the hall.
 * Inside a room the scene also backs the room lobby (the mantel cards); once the tale begins the
 * game's own village takes over and the scene steps aside.
 */
export function SceneHost() {
  const path = usePathname()
  const inLobbyRoom = useGame((s) => s.room?.status === 'lobby')
  if (path !== '/' && !path.startsWith('/lobby') && !(path.startsWith('/room/') && inLobbyRoom)) return null
  return <WinterScene />
}
