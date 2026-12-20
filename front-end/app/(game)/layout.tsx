import { SceneHost } from "@/components/app/scene/SceneHost"

/**
 * Shared by "/" (login), "/lobby" and "/room/[code]". The papercut village backdrop is mounted
 * here once so it persists across login → lobby without a remount (it hides itself in rooms).
 */
export default function GameLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative min-h-svh bg-night">
      <SceneHost />
      {children}
    </div>
  )
}
