'use client'
/**
 * Earn-toasts: when the room snapshot shows I've just earned a keepsake moment (moments.ts), a cosy
 * 'magic' toast pops up. Remembered per room in localStorage so reconnects/reloads never repeat it.
 */
import { useEffect } from 'react'
import { useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { tNow } from '@/lib/i18n/client'
import { earnedMoments, momentKey } from './moments'

const key = (code: string) => `fb:orn:${code.toUpperCase()}`
function load(code: string): Set<string> {
  try { const a = JSON.parse(localStorage.getItem(key(code)) ?? '[]'); return new Set(Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []) } catch { return new Set() }
}
function save(code: string, s: Set<string>) { try { localStorage.setItem(key(code), JSON.stringify([...s])) } catch { /* private mode */ } }

export function useOrnamentToasts() {
  useEffect(() => {
    let code = ''
    let seen = new Set<string>()
    let queue = 0
    let last: unknown = null
    const check = () => {
      const room = useGame.getState().room
      const me = room?.you?.username
      if (!room || !me || room.status === 'lobby' || !room.way) return
      if (room === last) return
      last = room
      if (room.code !== code) { code = room.code; seen = load(code) }
      const fresh = earnedMoments({ ...room, log: room.log ?? [] }, me).filter((e) => !seen.has(e.moment.id))
      for (const { moment, n } of fresh) {
        seen.add(moment.id)
        const delay = queue++ * 1600
        setTimeout(() => {
          queue = Math.max(0, queue - 1)
          const g = useGame.getState()
          g.toast(tNow('keepsake.toast', { title: tNow(momentKey(moment.id, 'title')), line: tNow(momentKey(moment.id, 'line'), { n }) }), 'magic')
          try { sfx.play('pop', { volume: 0.6 }) } catch { /* audio blocked */ }
        }, delay)
      }
      if (fresh.length) save(code, seen)
    }
    check()
    return useGame.subscribe(check)
  }, [])
}
