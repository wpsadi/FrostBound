"use client"
import { Button } from "@/components/ui/Button"
import { IconWreath } from "@/components/ui/icons"

export default function RoomError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex h-svh flex-col items-center justify-center p-6">
      <div role="alert" className="frame w-full max-w-md animate-pop px-6 pt-8 pb-6 text-center">
        <div className="medallion mx-auto size-20 text-5xl">🧊</div>
        <h2 className="gilded mt-3 font-display text-3xl">The ice cracked!</h2>
        <p className="paper mt-4 px-4 py-3 text-sm">{error.message}</p>
        <div className="mt-5 flex justify-center gap-2">
          <Button onClick={reset} sparkle icon={<IconWreath size={16} />}>Try again</Button>
          <a href="/lobby" className="chip inline-flex items-center px-4 py-2 text-sm font-bold">Back to the lobby</a>
        </div>
      </div>
    </div>
  )
}
