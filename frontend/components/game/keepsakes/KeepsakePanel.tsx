'use client'
/** "My ornaments": every keepsake moment — earned ones glow, the rest whisper how to earn them. Plus the friends' tally. */
import { useMemo } from 'react'
import { useGame } from '@/lib/store'
import { Modal } from '@/components/ui/Panel'
import { useT } from '@/lib/i18n/client'
import { safeColor } from '@/components/game/hud/story/cast'
import { MOMENTS, earnedMoments, momentKey } from './moments'
import { OrnamentBauble } from './Ornament'
import { KeepsakeStyles } from './KeepsakeStyles'
import type { Ornament, OrnamentShape } from './awards'

const SHAPES: OrnamentShape[] = ['round', 'drop', 'onion', 'bell']

export function KeepsakePanel({ onClose }: { onClose: () => void }) {
  const t = useT()
  const room = useGame((s) => s.room)!
  const me = room.you.username
  const mine = useMemo(() => new Map(earnedMoments(room, me).map((e) => [e.moment.id, e.n])), [room, me])
  const meM = room.members.find((m) => m.username === me)
  const primary = safeColor(meM?.avatar?.body, '#3f6f8f')
  const secondary = safeColor(meM?.avatar?.accent, '#e5b454')
  const friends = room.members.map((m) => ({ u: m.username, n: earnedMoments(room, m.username).length }))
  return (
    <Modal onClose={onClose} icon="🎄" title={t('keepsake.panel.title')} subtitle={t('keepsake.panel.subtitle', { n: mine.size, total: MOMENTS.length })}>
      <KeepsakeStyles />
      <ul className="grid gap-3 sm:grid-cols-2">
        {MOMENTS.map((m, i) => {
          const n = mine.get(m.id) ?? 0
          const orn: Ornament = { id: m.id, title: t(momentKey(m.id, 'title')), line: n ? t(momentKey(m.id, 'line'), { n }) : t(momentKey(m.id, 'hint')), thanks: '', icon: m.icon, shape: SHAPES[i % SHAPES.length]!, primary: n ? primary : '#8a93a0', secondary: n ? secondary : '#b8bec7' }
          return (
            <li key={m.id} data-earned={n > 0} className="flex items-center gap-3 rounded-xl border border-current/15 p-2.5 data-[earned=false]:opacity-60">
              <OrnamentBauble orn={orn} size={46} className={n ? 'ks-swing shrink-0' : 'shrink-0 grayscale'} label="" />
              <span className="min-w-0">
                <b className="block font-display text-[17px] leading-tight">{orn.title}</b>
                <span className="block text-xs opacity-80">{orn.line}</span>
              </span>
            </li>
          )
        })}
      </ul>
      <p className="mt-4 text-center text-xs italic opacity-75">{t('keepsake.panel.tree')}</p>
      <ul className="mt-2 flex flex-wrap justify-center gap-2" aria-label={t('keepsake.panel.friends')}>
        {friends.map((f) => <li key={f.u} className="chip px-2.5 py-1 text-xs font-bold">{f.u} · {f.n} ✦</li>)}
      </ul>
    </Modal>
  )
}
