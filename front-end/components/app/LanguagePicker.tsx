'use client'
import { useEffect, useState } from 'react'
import { useLang, useT } from '@/lib/i18n/client'
import { LANG_NAME, prefersHindi, type Lang } from '@/lib/i18n/lang'
import { Popover } from '@/components/ui/Popover'
import { cn } from '@/components/ui/cn'
import { sfx } from '@/lib/audio/lazy'

const SUGGESTED_KEY = 'fb.lang.suggested'
/** A tiny taste of each language, written in itself, so you recognise yours before reading any label. */
const SAMPLE: Record<Lang, string> = {
  en: '“Let’s light the lanterns!”',
  hi: '“चलो, लालटेन जलाते हैं!”',
  hinglish: '“Chalo, lantern jalaate hain!”',
}
const FLAG: Record<Lang, string> = { en: 'Aa', hi: 'अ', hinglish: 'Aa+' }

function remember() { try { localStorage.setItem(SUGGESTED_KEY, '1') } catch { /* private mode */ } }

/** The three options as a radio list. Used inside the compact popover and directly in Menu › Settings. */
function Options({ onPicked }: { onPicked?: () => void }) {
  const t = useT()
  const { lang, setLang, switching } = useLang()
  const pick = (l: Lang) => {
    remember()
    if (l !== lang) { sfx.play('chime'); void setLang(l) } else sfx.play('tick')
    onPicked?.()
  }
  const items: { id: Lang; name: string; hint: string; rec?: boolean }[] = [
    { id: 'en', name: LANG_NAME.en, hint: t('lang.en.hint') },
    { id: 'hi', name: LANG_NAME.hi, hint: t('lang.hi.hint') },
    { id: 'hinglish', name: t('lang.hinglish.name'), hint: t('lang.hinglish.hint'), rec: true },
  ]
  return (
    <div role="radiogroup" aria-label={t('lang.choose')} aria-busy={switching} className="flex flex-col gap-1.5">
      {items.map((it) => {
        const on = it.id === lang
        return (
          <button key={it.id} type="button" role="radio" aria-checked={on} onClick={() => pick(it.id)}
            className={cn('group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-[background,box-shadow,translate] duration-150 hover:-translate-y-px',
              on ? 'bg-[color:var(--glow)]/18 shadow-[inset_0_0_0_2px_var(--rim)]' : 'hover:bg-black/5 shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,currentColor_14%,transparent)]')}>
            <span aria-hidden className={cn('grid size-9 shrink-0 place-items-center rounded-full text-sm font-extrabold transition-transform group-hover:rotate-[-6deg]',
              on ? 'bg-[color:var(--rim)] text-[color:var(--frame-edge)]' : 'bg-black/8', it.id === 'hi' && 'font-deva text-lg')}>{FLAG[it.id]}</span>
            <span className="min-w-0 flex-1">
              <span className={cn('block font-extrabold leading-tight', it.id === 'hi' && 'font-deva text-[1.08em]')} lang={it.id === 'hi' ? 'hi' : it.id === 'hinglish' ? 'hi-Latn' : 'en'}>{it.name}</span>
              <span className={cn('block text-xs opacity-75 italic', it.id === 'hi' && 'font-deva not-italic')} lang={it.id === 'hi' ? 'hi' : undefined}>{SAMPLE[it.id]}</span>
              <span className="block text-[11px] opacity-60">{it.hint}</span>
              {it.rec && <span className="mt-1 inline-block rounded-full bg-[color:var(--holly,#b8323f)] px-2 py-0.5 text-[10px] font-extrabold tracking-wide text-white uppercase shadow-sm">★ {t('lang.recommended')}</span>}
            </span>
            <span aria-hidden className={cn('text-lg transition-opacity', on ? 'opacity-100' : 'opacity-0')}>✓</span>
          </button>
        )
      })}
    </div>
  )
}

/**
 * <LanguagePicker/> — English · हिन्दी · Hinglish.
 *  variant="compact" (default): a globe chip that opens a parchment popover — login + lobby corners.
 *  variant="inline": the radio list itself — Menu › Settings.
 * Also shows a gentle one-time "try Hinglish" chip when the browser speaks Hindi (never auto-switches).
 */
export function LanguagePicker({ variant = 'compact', className, side = 'bottom', align = 'end' }: {
  variant?: 'compact' | 'inline'
  className?: string
  side?: 'top' | 'bottom'
  align?: 'start' | 'center' | 'end'
}) {
  const t = useT()
  const { lang, setLang } = useLang()
  const [open, setOpen] = useState(false)
  const [suggest, setSuggest] = useState(false)

  useEffect(() => {
    if (lang === 'hinglish') return
    let seen = false
    try { seen = localStorage.getItem(SUGGESTED_KEY) === '1' } catch { /* private mode */ }
    if (seen || !prefersHindi(navigator.language)) return
    const id = window.setTimeout(() => setSuggest(true), 900) // let the page settle first: a gentle arrival
    return () => window.clearTimeout(id)
  }, [lang])

  const chip = suggest && lang !== 'hinglish' && (
    <div role="status" className="chip absolute top-full right-0 z-40 mt-2 flex w-max max-w-[calc(100vw-32px)] flex-wrap items-center gap-2 px-3 py-1.5 text-xs font-bold motion-safe:animate-[fb-lang-pop_.5s_cubic-bezier(.3,1.6,.5,1)]">
      <span aria-hidden>🪔</span>
      <span>{t('lang.suggest')}</span>
      <button type="button" className="rounded-full bg-white/20 px-2 py-0.5 font-extrabold hover:bg-white/30"
        onClick={() => { remember(); setSuggest(false); sfx.play('chime'); void setLang('hinglish') }}>{t('lang.suggest.yes')}</button>
      <button type="button" aria-label={t('lang.suggest.no')} className="opacity-70 hover:opacity-100" onClick={() => { remember(); setSuggest(false); sfx.play('tick') }}>✕</button>
    </div>
  )

  if (variant === 'inline') return <div className={cn('relative pb-1', className)}><Options />{suggest && lang !== 'hinglish' && <div className="h-10" />}{chip}</div>

  return (
    <div className={cn('relative', className)}>
      <Popover open={open} onClose={() => setOpen(false)} label={t('lang.choose')} side={side} align={align}
        cardClassName="w-[min(300px,calc(100vw-32px))] p-3"
        trigger={
          <button type="button" aria-expanded={open} aria-haspopup="dialog" onClick={() => { setOpen((v) => !v); sfx.play('tick') }}
            className="chip flex max-w-[44vw] items-center gap-1.5 px-3 py-1.5 text-sm font-bold" title={t('lang.label')}>
            <span aria-hidden className="motion-safe:transition-transform motion-safe:hover:rotate-12">🌐</span>
            <span className={cn("min-w-0 truncate", lang === "hi" && "font-deva")}>{LANG_NAME[lang]}</span>
            <span aria-hidden className={cn('text-[10px] transition-transform', open && 'rotate-180')}>▾</span>
          </button>
        }>
        <p className="mb-2 px-1 font-display text-lg leading-tight">{t('lang.choose')}</p>
        <Options onPicked={() => setOpen(false)} />
      </Popover>
      {chip}
    </div>
  )
}
