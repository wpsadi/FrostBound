'use client'
/**
 * <KeyHints /> — the "how to get about" list for Menu › Help (it replaced the old floating card).
 * Keys on desktop, the on-screen controls on touch (auto-detected; pass `touch` to force one).
 * Each row: a clear symbol, the key(s) or control, and 2–4 words on what it does.
 */
import type { ReactNode } from 'react'
import { Kbd } from '@/components/ui/Field'
import { useTouch } from '../mobile/media'
import { IconHand, IconMic, IconMove, IconSmile, IconSnowball } from '../mobile/ControlIcons'
import { useT } from '@/lib/i18n/client'

type Row = { icon: ReactNode; keys: ReactNode; what: string }

const KEYS: Row[] = [
  { icon: <IconMove size={16} />, keys: <><Kbd>W</Kbd><Kbd>A</Kbd><Kbd>S</Kbd><Kbd>D</Kbd></>, what: 'Walk (or click the ground)' },
  { icon: <span className="text-sm">💨</span>, keys: <Kbd>Shift</Kbd>, what: 'Run' },
  { icon: <IconHand size={16} />, keys: <Kbd>E</Kbd>, what: 'Talk to villagers · use' },
  { icon: <IconSnowball size={16} />, keys: <Kbd>Space</Kbd>, what: 'Throw a snowball' },
  { icon: <IconSmile size={16} />, keys: <><Kbd>1</Kbd>–<Kbd>6</Kbd> <Kbd>Z</Kbd></>, what: 'Emotes · dance' },
  { icon: <span className="text-sm">💬</span>, keys: <Kbd>Enter</Kbd>, what: 'Chat with friends' },
  { icon: <span className="text-sm">🧭</span>, keys: <Kbd>M</Kbd>, what: 'Village map' },
  { icon: <IconMic size={16} />, keys: <Kbd>V</Kbd>, what: 'Hold to talk (in a call)' },
  { icon: <span className="text-sm">📷</span>, keys: <Kbd>P</Kbd>, what: 'Photo mode' },
  { icon: <span className="text-sm">🔍</span>, keys: <span className="text-[11px] font-bold">wheel</span>, what: 'Zoom' },
]
const TOUCH: Row[] = [
  { icon: <IconMove size={16} />, keys: <b>Left stick</b>, what: 'Drag to walk · rim to run' },
  { icon: <IconHand size={16} />, keys: <b>Talk·Use</b>, what: 'Talk to villagers · use' },
  { icon: <IconSnowball size={16} />, keys: <b>Throw</b>, what: 'Throw a snowball' },
  { icon: <IconSmile size={16} />, keys: <b>Emote</b>, what: 'Wave, cheer, dance' },
  { icon: <IconMic size={16} />, keys: <b>Talk</b>, what: 'Tap: join call · hold: talk' },
  { icon: <span className="text-sm">👆</span>, keys: <b>Tap ground</b>, what: 'Walk there' },
  { icon: <span className="text-sm">🤏</span>, keys: <b>Pinch</b>, what: 'Zoom' },
  { icon: <span className="text-sm">✋</span>, keys: <b>Hold a button</b>, what: 'See what it does' },
]

export function KeyHints({ touch, className = '' }: { touch?: boolean; className?: string }) {
  const tr = useT()
  const coarse = useTouch()
  const rows = (touch ?? coarse) ? TOUCH : KEYS
  return (
    <ul aria-label={tr('a11y.controls')} className={`grid gap-1 py-0.5 text-[11.5px] leading-tight ${className}`}>
      {rows.map((r) => (
        <li key={r.what} className="grid grid-cols-[1.25rem_auto_1fr] items-center gap-x-2">
          <span aria-hidden className="grid place-items-center text-candle">{r.icon}</span>
          <span className="flex items-center gap-0.5 whitespace-nowrap">{r.keys}</span>
          <span className="min-w-0 opacity-90">{r.what}</span>
        </li>
      ))}
    </ul>
  )
}
