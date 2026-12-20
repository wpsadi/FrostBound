import Link from "next/link"

export default function NotFound() {
  return (
    <div className="flex h-svh flex-col items-center justify-center p-6">
      <div className="frame w-full max-w-md animate-pop px-6 pt-9 pb-7 text-center">
        <div className="medallion mx-auto size-24 animate-float text-6xl">☃️</div>
        <h2 className="gilded mt-4 font-display text-4xl">Lost in the snow</h2>
        <p className="paper mx-auto mt-4 max-w-xs rotate-[-0.6deg] px-4 py-3 font-display text-[16px] italic">This path is buried under a drift. Even the snowman doesn&apos;t know the way.</p>
        <Link href="/" className="btn-primary mt-6 inline-flex items-center gap-2 px-5 py-2.5 font-bold">🏡 Back to the village</Link>
      </div>
    </div>
  )
}
