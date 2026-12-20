'use client'
/**
 * Share the storybook: the native share sheet where there is one (phones), else copy the link.
 * A cancelled share sheet is not a failure. Feedback: a little burst of glyphs + a chime + a label swap.
 */
import { useRef, useState } from 'react'
import { sfx } from '@/lib/audio/sfx'
import { burst } from '@/components/ui/burst'
import { copyText } from '@/components/game/keepsakes/share'
import { useT } from '@/lib/i18n/client'

type State = 'idle' | 'shared' | 'copied' | 'fail'

export function ShareButton({ title, text, mood, className = '' }: { title: string; text: string; mood: 'cosy' | 'spooky'; className?: string }) {
  const [state, setState] = useState<State>('idle')
  const t = useT()
  const ref = useRef<HTMLButtonElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const done = (s: State) => {
    setState(s)
    if (s === 'fail') sfx.play('fail')
    else {
      sfx.play('success')
      burst(ref.current, { glyphs: mood === 'spooky' ? ['✦', '☾', '❄', '✧'] : ['✦', '❄', '🎄', '✧'], count: 12, spread: 70 })
    }
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setState('idle'), 2600)
  }

  const onShare = async () => {
    const url = window.location.href.split('#')[0]!
    const data = { title, text, url }
    if (typeof navigator.share === 'function' && (!navigator.canShare || navigator.canShare(data))) {
      try {
        await navigator.share(data)
        done('shared')
        return
      } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') return // they closed the sheet
      }
    }
    done((await copyText(url)) ? 'copied' : 'fail')
  }

  const label = state === 'shared' ? t('chronicle.share.sent') : state === 'copied' ? t('chronicle.share.copied') : state === 'fail' ? t('chronicle.share.fail') : t('chronicle.share.idle')
  return (
    <button ref={ref} type="button" onClick={onShare} className={`btn-primary px-4 py-1.5 text-sm font-bold ${className}`} aria-live="polite">
      {label}
    </button>
  )
}
