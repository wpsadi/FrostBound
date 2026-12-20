'use client'
import { useEffect, useRef } from 'react'
import { Loader } from '@/components/ui/Loader'
import { useDialog } from '@/components/ui/a11y'
import { useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'

/**
 * Waiting on the Story Spirits (AI custom-tale generation, ~30–90s):
 *  - <TaleDreamOverlay>: a snow globe slowly filling while the tale is written, each finished step
 *    ticked off with a gold star and the current one "being written" with a tiny globe.
 *  - <TaleDreamPill>: the minimised form (bottom pill) while the player keeps browsing.
 * Both are drop-in replacements for LobbyScreen's DreamOverlay and its "writing…" pill.
 */

const DREAM_LINES: { cosy: DictKey[]; spooky: DictKey[] } = {
  cosy: ['loader.dream.cosy.1', 'loader.dream.cosy.2', 'loader.dream.cosy.3', 'loader.dream.cosy.4', 'loader.dream.cosy.5', 'loader.dream.cosy.6'],
  spooky: ['loader.dream.spooky.1', 'loader.dream.spooky.2', 'loader.dream.spooky.3', 'loader.dream.spooky.4', 'loader.dream.spooky.5', 'loader.dream.spooky.6'],
}

export function TaleDreamOverlay({ progress, elapsed, onHide }: { progress: string[]; elapsed: number; onHide: () => void }) {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  useDialog(box, onHide)
  const list = useRef<HTMLOListElement>(null)
  useEffect(() => { list.current?.scrollTo({ top: 1e6 }) }, [progress.length])
  const secs = Math.round(elapsed / 1000)
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#05060f]/75 p-4 phone-l:p-2">
      <div ref={box} role="dialog" aria-modal="true" aria-label={t('lobby.dream.writingLabel')} tabIndex={-1}
        className="frame animate-pop w-full max-w-md p-6 text-center outline-none phone-l:flex phone-l:max-w-2xl phone-l:items-center phone-l:gap-5 phone-l:p-4 phone-l:text-left">
        <div className="flex justify-center phone-l:shrink-0">
          <Loader size="fullscreen" title={t('lobby.dream.writing')} lines={{ cosy: DREAM_LINES.cosy.map((k) => t(k)), spooky: DREAM_LINES.spooky.map((k) => t(k)) }} srLabel={t('lobby.dream.writingSr')} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="mt-2 text-sm opacity-75 phone-l:mt-0">
            {t('lobby.dream.progress')} · <span className="tabular-nums">{secs}s</span>
          </p>
          <ol ref={list} className="paper scroll-thin mt-4 max-h-44 space-y-1.5 overflow-y-auto p-3 text-left text-sm phone-l:mt-2 phone-l:max-h-[38svh]" aria-live="polite">
            {progress.map((p, i) => {
              const current = i === progress.length - 1
              return (
                <li key={`${i}-${p}`} className="flex animate-rise items-center gap-2">
                  <span aria-hidden className="grid w-5 shrink-0 place-items-center">{current ? <Loader size="button" /> : <span className="text-[color:var(--rim)]">✦</span>}</span>
                  <span className={current ? 'font-semibold' : 'opacity-75'}>{p}</span>
                </li>
              )
            })}
          </ol>
          <button onClick={onHide} className="chip mt-4 px-4 py-2 text-sm font-bold phone-l:mt-2">{t('lobby.dream.hide')}</button>
        </div>
      </div>
    </div>
  )
}

export function TaleDreamPill({ elapsed, onShow }: { elapsed: number; onShow: () => void }) {
  const t = useT()
  return (
    <button onClick={onShow} aria-label={t('lobby.dream.showProgress')}
      className="chip fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 animate-rise items-center gap-2 px-4 py-2 text-sm font-bold">
      <Loader size="button" /> {t('lobby.dream.writing')} <span className="tabular-nums">{Math.round(elapsed / 1000)}s</span>
    </button>
  )
}
