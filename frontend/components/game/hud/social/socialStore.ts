'use client'
import { create } from 'zustand'

/** A friend just solved a station → a ribbon with their portrait and a Cheer! button. */
export type FriendSolve = { id: number; names: string[]; title: string; emoji: string }
/** The group meter crossed a quarter mark of its win target → the garland banner. */
export type Milestone = { id: number; frac: 0.25 | 0.5 | 0.75; text: string }
/** Which friend's card is open, anchored to the tag that was clicked (viewport px). */
export type CardAnchor = { u: string; left: number; top: number; right: number; bottom: number }

type SocialState = {
  card: CardAnchor | null
  solve: FriendSolve | null
  milestone: Milestone | null
  /** the latest moment, for the polite live region */
  said: { id: number; text: string } | null
}

export const useSocial = create<SocialState>(() => ({ card: null, solve: null, milestone: null, said: null }))

let sid = 1
export const socialId = () => sid++

export function openCard(u: string, el: HTMLElement) {
  const r = el.getBoundingClientRect()
  const cur = useSocial.getState().card
  useSocial.setState({ card: cur?.u === u ? null : { u, left: r.left, top: r.top, right: r.right, bottom: r.bottom } })
}
export const closeCard = () => useSocial.setState({ card: null })
export const announce = (text: string) => useSocial.setState({ said: { id: socialId(), text } })
