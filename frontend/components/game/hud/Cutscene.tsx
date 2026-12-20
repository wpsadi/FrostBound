'use client'
import { useEffect, useState } from 'react'
import { useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { IconChevron, IconQuill } from '@/components/ui/icons'
import { StoryText } from './story'
import { useCutsceneHeld } from '../ceremony/store'
import { useT } from '@/lib/i18n/client'

/** Cinematic storybook letterbox: velvet bars with gold filigree, a parchment page, an illuminated drop cap and a typewriter reveal. */
export function Cutscene() {
  const cs = useGame((s) => s.cutscenes[0])
  const tr = useT()
  // the evening ceremony (vote reveal / page turn) owns the screen for a moment: the page waits, untyped
  const held = useCutsceneHeld()
  const [shown, setShown] = useState(0)
  useEffect(() => {
    if (!cs || held) return
    setShown(0)
    let i = 0
    const t = setInterval(() => {
      i += 2
      setShown((p) => Math.max(p, i))
      if (i % 8 === 0) sfx.play('type', { volume: 0.15 })
      if (i >= cs.text.length) clearInterval(t)
    }, 22)
    return () => clearInterval(t)
  }, [cs, held])
  if (!cs || held) return null
  const done = shown >= cs.text.length
  const close = () => { if (!done) setShown(cs.text.length); else { sfx.play('close'); useGame.getState().popCutscene() } }
  return (
    // phones held sideways: hairline velvet bars, a smaller gilded title and a wide, short page that uses the full width
    <div className="absolute inset-0 z-50 flex cursor-pointer flex-col justify-between bg-[radial-gradient(ellipse_at_center,rgba(5,8,20,0.9),rgba(5,8,20,0.97))]" onClick={close}>
      <div className="relative flex h-[11vh] min-h-12 animate-rise items-end justify-center bg-[linear-gradient(180deg,var(--velvet-2),var(--velvet-1))] pb-2 shadow-[0_2px_0_var(--rim),0_6px_24px_rgba(0,0,0,.6)] phone-l:h-[calc(var(--fb-st)+1.1rem)] phone-l:min-h-0 phone-l:pb-0.5">
        <span aria-hidden className="font-display text-lg tracking-[0.6em] text-rim opacity-80 phone-l:text-[11px] phone-l:leading-none">❦ ✦ ❦</span>
      </div>
      <div className="mx-auto w-[min(760px,calc(100%-1.5rem))] animate-pop phone-l:w-[min(880px,calc(100%-var(--fb-sl)-var(--fb-sr)-2.5rem))]">
        <h2 className="gilded mb-4 text-center font-display text-4xl leading-tight sm:text-5xl phone-l:mb-1.5 phone-l:truncate phone-l:text-[1.75rem] phone-l:leading-tight">{cs.title}</h2>
        <div className="paper paper-bordered max-h-[52vh] overflow-y-auto px-6 py-6 sm:px-9 sm:py-7 phone-l:max-h-[calc(100dvh-var(--fb-st)-var(--fb-sb)-7.25rem)] phone-l:px-7 phone-l:py-3.5 phone-l:[scrollbar-width:thin]">
          {/* the full text is laid out invisibly so the page keeps its final height while it types */}
          <div className="grid">
            <p aria-hidden className="illuminated invisible col-start-1 row-start-1 font-display text-lg leading-relaxed whitespace-pre-line sm:text-xl phone-l:text-[16px] phone-l:leading-[1.55]"><StoryText text={cs.text} /></p>
            <p aria-live="polite" className="illuminated col-start-1 row-start-1 font-display text-lg leading-relaxed whitespace-pre-line sm:text-xl phone-l:text-[16px] phone-l:leading-[1.55]">
              {done ? <StoryText text={cs.text} /> : cs.text.slice(0, shown)}
              {!done && <span aria-hidden className="ml-0.5 inline-block translate-y-0.5 animate-pulse text-[color:var(--ribbon)]"><IconQuill size={18} /></span>}
            </p>
          </div>
        </div>
      </div>
      <div className="relative flex h-[11vh] min-h-12 items-center justify-center bg-[linear-gradient(0deg,var(--velvet-2),var(--velvet-1))] shadow-[0_-2px_0_var(--rim),0_-6px_24px_rgba(0,0,0,.6)] phone-l:h-auto phone-l:min-h-0 phone-l:pb-[var(--fb-sb)]">
        <button
          type="button"
          className="flex items-center gap-2 rounded-full px-4 py-1.5 font-display text-base text-frame-text opacity-85 hover:text-glow hover:opacity-100 phone-l:min-h-10 phone-l:py-1 phone-l:text-[15px]"
          aria-label={done ? tr('cutscene.continue') : tr('cutscene.skipAria')}
        >
          {done ? <>{tr('cutscene.turnPage')} <span className="animate-bob"><IconChevron size={16} dir="right" /></span></> : <><span className="phone-l:hidden">{tr('cutscene.clickToSkip')}</span><span className="hidden phone-l:inline">{tr('cutscene.tapToSkip')}</span> <span aria-hidden className="opacity-60">✦</span></>}
        </button>
      </div>
    </div>
  )
}
