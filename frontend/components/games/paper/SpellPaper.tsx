'use client'
/** Spell, paper edition: same engine and shared keys as action/SpellGame, with big rune buttons instead of a drawing glass (keyboard / no-canvas fallback). */
import type { EngineProps } from '../types'
import { SpellEngine } from '../action/SpellGame'

export function SpellPaper(props: EngineProps<'spell'>) {
  return <SpellEngine {...props} variant="paper" />
}
