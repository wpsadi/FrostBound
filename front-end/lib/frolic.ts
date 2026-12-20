/** Snowball Frolic client state (server: backend/src/game/frolic.ts). Separate from the main store on purpose. */
import { create } from 'zustand'
import type { FrolicPublic, FrolicResult, ServerMsg } from './game/protocol'
import { sfx } from './audio/sfx'
import { tNow } from './i18n/client'
import { useGame } from './store'

type FrolicStore = { f: FrolicPublic | null; result: FrolicResult | null; myPop: number; closeResult: () => void }
export const useFrolic = create<FrolicStore>((set) => ({ f: null, result: null, myPop: 0, closeResult: () => set({ result: null }) }))

/** Called from net.ts for frolic:* messages. */
export function handleFrolic(m: ServerMsg) {
  const me = useGame.getState().user?.username
  if (m.t === 'frolic:state') {
    const prev = useFrolic.getState().f
    if (m.f && !prev) {
      sfx.play('bell', { volume: 0.5 })
      useGame.getState().toast(tNow('frolic.started', { name: m.f.startedBy }), 'magic')
      useFrolic.setState({ f: m.f, result: null })
      return
    }
    // my own score going up: a little pop
    const gained = !!(me && m.f && prev && prev.id === m.f.id && (m.f.per[me] ?? 0) > (prev.per[me] ?? 0))
    if (gained) sfx.play('pop', { volume: 0.55 })
    useFrolic.setState({ f: m.f, ...(gained ? { myPop: Date.now() } : {}) })
  } else if (m.t === 'frolic:end') {
    useFrolic.setState({ f: null, result: m.result })
    sfx.cheer('small', { volume: 0.8 })
  }
}
