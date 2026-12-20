'use client'
/**
 * The time between days, and coming back to it.
 *   <DailyLayer/> = <PreviouslyRecap/> (the "Previously, in <tale>…" page on return)
 *                 + <UntilTomorrow/>   (the evening chip + card: advent candle countdown, today in brief,
 *                                       who's still about, notes for tomorrow, a nudge to go exploring)
 *                 + <WelcomeGarland/> (a friend joined mid-tale: the village says hello)
 * Mount once inside the game, after <EveningCeremony /> (it waits for the ceremony and the keepsake).
 * <BonfireBell/> is NOT part of the layer: the HUD mounts it in its actions zone.
 */
import { PreviouslyRecap } from './PreviouslyRecap'
import { UntilTomorrow } from './UntilTomorrow'
import { WelcomeGarland } from './WelcomeGarland'

export function DailyLayer() {
  return (
    <>
      <UntilTomorrow />
      <PreviouslyRecap />
      <WelcomeGarland />
    </>
  )
}

export { PreviouslyRecap, UntilTomorrow, WelcomeGarland }
export { BonfireBell } from './BonfireBell'
export { AdventCandle } from './AdventCandle'
export { useNotes, parseNote, type Note } from './notes'
