'use client'
import type { PlayerKeepsake } from './awards'

export type ShareInput = {
  title: string
  win: boolean | null
  meterName?: string
  meter?: number
  tokenName?: string
  tokens?: number
  keepsakes: PlayerKeepsake[]
  /** a line from the epilogue / ending */
  quote?: string | null
}

const firstSentence = (s: string) => (s.replace(/\s+/g, ' ').trim().match(/^.{20,180}?[.!?…](?=\s|$)/)?.[0] ?? s.replace(/\s+/g, ' ').trim().slice(0, 160))

/** A short, emoji-garnished text summary for pasting in a group chat. */
export function shareText(i: ShareInput): string {
  const lines: string[] = []
  lines.push(`🎄 Frostbound · “${i.title}”`)
  const verdict = i.win === null ? '📖 Still being written' : i.win ? '✨ Christmas saved, together' : '🌨️ Fashionably late, but singing anyway'
  const stats = [i.meterName && i.meter !== undefined ? `${i.meterName} ${i.meter}` : '', i.tokenName && i.tokens !== undefined ? `${i.tokens} ${i.tokenName}` : ''].filter(Boolean).join(' · ')
  lines.push(stats ? `${verdict} · ${stats}` : verdict)
  lines.push('')
  for (const k of i.keepsakes) lines.push(`🎐 ${k.username}: ${k.ornaments.map((o) => o.title).join(', ')}`)
  if (i.quote) { lines.push(''); lines.push(`“${firstSentence(i.quote)}”`) }
  if (typeof location !== 'undefined') { lines.push(''); lines.push(location.origin) }
  return lines.join('\n')
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.setAttribute('readonly', '')
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      ta.remove()
      return ok
    } catch {
      return false
    }
  }
}
