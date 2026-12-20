'use client'
/**
 * Two-way pet chat in the room chat box: the pet's own lines (name + paw badge), the owner → pet lines (distinct style)
 * and the "📨 Biscuit heard you" read receipt. Used by both chat renderers (desktop panel and phone drawer).
 */
import type { ChatMsg } from '@/lib/store'
import { useT } from '@/lib/i18n/client'
import { useCompanionUi } from './store'

const PET_NAME = /^(.*) \((.+)'s companion\)$/u
/** a companion's line: live (pet flag) or a reconnect replay (credited name "Biscuit (ann's companion)") */
export const petOf = (m: ChatMsg): { name: string; owner: string } | null => {
  const x = PET_NAME.exec(m.u)
  return x ? { name: x[1]!, owner: x[2]! } : m.pet ? { name: m.u, owner: '' } : null
}
export const PET_INK = 'var(--log-companion, #fdc99a)'

/** extra classes for the line's <li>: pet replies glow warm, owner → pet lines get a candle edge */
export function petLineClass(m: ChatMsg): string {
  if (petOf(m)) return 'rounded-lg border-l-2 border-[color:var(--log-companion,#fdc99a)] bg-[color-mix(in_srgb,var(--log-companion,#fdc99a)_12%,transparent)] px-1.5 py-0.5 -mx-1.5'
  if (m.toPet) return 'rounded-lg border-l-2 border-candle bg-[color-mix(in_srgb,var(--candle,#ffd68a)_10%,transparent)] px-1.5 py-0.5 -mx-1.5'
  return ''
}

/** the speaker: normal name, or paw + pet name + owner tooltip; for owner → pet lines a little "→ 🐾 Biscuit" tag follows */
export function ChatWho({ m, ink }: { m: ChatMsg; ink: string }) {
  const tr = useT()
  const pet = petOf(m)
  if (pet) {
    return (
      <b style={{ color: PET_INK }} title={pet.owner ? `${pet.name} · ${pet.owner}` : pet.name}>
        <span aria-hidden>🐾 </span><span className="sr-only">{tr('companion.chat.paw')}: </span>{pet.name}
      </b>
    )
  }
  return (
    <>
      <b style={{ color: ink }}>{m.u}</b>
      {m.toPet && <span className="ml-1 rounded-full bg-black/20 px-1.5 text-[10px] font-bold text-candle" title={tr('companion.chat.toPet', { name: m.toPet.name })}><span aria-hidden>→ 🐾 </span>{m.toPet.name}</span>}
    </>
  )
}

/** "📨 Biscuit heard you" once the agent has read the line (queued → heard) */
export function PetReceipt({ m }: { m: ChatMsg }) {
  const tr = useT()
  const st = useCompanionUi((s) => (m.id ? s.msgState[m.id] : undefined))
  if (!m.toPet) return null
  const name = m.toPet.name
  if (st?.s === 'heard') return <span className="ml-1.5 text-[11px] font-bold text-[color:var(--log-success)]" aria-live="polite">📨✓ {tr('companion.chat.heard', { name })}</span>
  return <span className="ml-1.5 text-[11px] opacity-70">📨 {tr('companion.chat.sent', { name })}</span>
}
