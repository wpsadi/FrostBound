'use client'
import { useState, type CSSProperties } from 'react'
import type { AvatarLook, PublicUser } from '@/lib/game/protocol'
import { sfx } from '@/lib/audio/lazy'
import { useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'
import { AvatarPreview, Hat } from './AvatarPreview'
import f from './scene/front.module.css'
import u from './scene/ui.module.css'

const COATS = ['#c8323e', '#2a9d8f', '#457b9d', '#f4a261', '#8e44ad', '#2f5d46', '#d35400', '#6d4c41', '#2c3e50', '#e84393', '#0984e3', '#f2c14e']
const TRIMS = ['#ffffff', '#ffd166', '#06d6a0', '#ef476f', '#118ab2', '#f1faee', '#ffb4a2', '#2d3436']
const HATS: { id: AvatarLook['hat']; label: DictKey }[] = [
  { id: 'beanie', label: 'wardrobe.hat.beanie' }, { id: 'santa', label: 'wardrobe.hat.santa' }, { id: 'antlers', label: 'wardrobe.hat.antlers' },
  { id: 'top-hat', label: 'wardrobe.hat.topHat' }, { id: 'earmuffs', label: 'wardrobe.hat.earmuffs' }, { id: 'crown', label: 'wardrobe.hat.crown' }, { id: 'none', label: 'wardrobe.hat.none' },
]
const pick = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)]!

/** A ball of yarn in colour `c`: wound strands, a highlight and a loose end. */
function YarnBall({ c }: { c: string }) {
  return (
    <svg viewBox="0 0 42 42" aria-hidden>
      <path d="M33 33 Q40 38 41 32" stroke={c} strokeWidth={2} strokeLinecap="round" fill="none" />
      <circle cx={20} cy={20} r={17} fill={c} stroke="rgba(0,0,0,0.28)" strokeWidth={1} />
      <g stroke="rgba(0,0,0,0.2)" strokeWidth={1.4} fill="none" strokeLinecap="round">
        <path d="M6 14 Q20 22 34 12" /><path d="M5 21 Q20 30 35 19" /><path d="M8 28 Q20 34 32 27" />
        <path d="M14 4 Q24 18 18 36" />
      </g>
      <g stroke="rgba(255,255,255,0.35)" strokeWidth={1.2} fill="none" strokeLinecap="round">
        <path d="M9 10 Q16 7 22 9" /><path d="M24 5 Q30 14 29 24" />
      </g>
    </svg>
  )
}

/** "Your look": a live chibi on the left, yarn-ball swatches, a hat stand, a knitted scarf switch and a dice. */
export function Wardrobe({ me, onSave, onBack }: { me: PublicUser; onSave: (l: AvatarLook) => Promise<void>; onBack: () => void }) {
  const t = useT()
  const look = me.avatar
  const [hop, setHop] = useState(0)
  const [puff, setPuff] = useState(0)
  const set = (patch: Partial<AvatarLook>) => { sfx.play('pop', { pitch: 0.9 + Math.random() * 0.3 }); setHop((h) => h + 1); void onSave({ ...look, ...patch }) }
  const randomise = () => {
    let next: AvatarLook
    do { next = { body: pick(COATS), accent: pick(TRIMS), hat: pick(HATS).id, scarf: Math.random() < 0.7 } }
    while (next.body === look.body && next.hat === look.hat)
    sfx.play('whoosh', { volume: 0.5 }); sfx.play('pop', { pitch: 1.3 })
    setPuff((p) => p + 1); setHop((h) => h + 1)
    void onSave(next)
  }
  return (
    <section className={`${u.stagger} mt-8 grid items-start gap-7 md:grid-cols-[1fr_1.15fr] phone-l:mt-4 phone-l:grid-cols-[minmax(0,0.8fr)_1.2fr] phone-l:gap-4`}>
      <div className="paper relative flex flex-col items-center px-6 pt-8 pb-6 md:sticky md:top-6 phone-l:sticky phone-l:top-3 phone-l:px-3 phone-l:pt-4 phone-l:pb-3">
        <div className="relative">
          {/* wrappers carry the visibility: the svg's own module class sets display and would beat Tailwind's layer */}
          <span className="block phone-l:hidden"><AvatarPreview look={look} name={me.username} size={200} hopKey={hop} /></span>
          <span className="hidden phone-l:block"><AvatarPreview look={look} name={me.username} size={120} hopKey={hop} /></span>
          {puff > 0 && (
            <span key={puff} className={f.puffWrap} aria-hidden>
              {Array.from({ length: 10 }, (_, i) => (
                <span key={i} className={f.puff} style={{ '--a': `${i * 36 + (i % 2) * 12}deg`, '--r': `${70 + (i % 3) * 18}px`, animationDelay: `${(i % 3) * 30}ms` } as CSSProperties} />
              ))}
            </span>
          )}
        </div>
        <p className="mt-3 font-display text-3xl phone-l:mt-1 phone-l:text-2xl">{me.username}</p>
        <p className="text-center text-sm opacity-70 phone-l:hidden">{t('wardrobe.hint')}</p>
        <button onClick={randomise} className={`${f.diceBtn} chip mt-4 flex items-center gap-2 px-4 py-2 text-sm font-bold phone-l:mt-2`}>
          <span className={f.dice} aria-hidden>🎲</span> {t('wardrobe.surprise')}
        </button>
      </div>

      <div className="frame space-y-5 p-6 sm:p-8 phone-l:space-y-3 phone-l:p-4">
        <h2 className="font-display text-4xl font-normal phone-l:text-2xl">{t('wardrobe.title')}</h2>
        <fieldset>
          <legend className="mb-2 text-sm font-bold">{t('wardrobe.coat')}</legend>
          <div className={f.yarnRow}>{COATS.map((c) => (
            <button key={c} onClick={() => set({ body: c })} aria-label={t('wardrobe.coatColour', { colour: c })} aria-pressed={look.body === c}
              className={`${f.yarn} ${look.body === c ? f.yarnOn : ''}`}><YarnBall c={c} /></button>
          ))}</div>
        </fieldset>
        <fieldset>
          <legend className="mb-2 text-sm font-bold">{t('wardrobe.trim')}</legend>
          <div className={f.yarnRow}>{TRIMS.map((c) => (
            <button key={c} onClick={() => set({ accent: c })} aria-label={t('wardrobe.trimColour', { colour: c })} aria-pressed={look.accent === c}
              className={`${f.yarn} ${look.accent === c ? f.yarnOn : ''}`}><YarnBall c={c} /></button>
          ))}</div>
        </fieldset>
        <fieldset>
          <legend className="mb-1 text-sm font-bold">{t('wardrobe.hatStand')}</legend>
          <div className={f.stand}>
            <div className={f.hats}>{HATS.map((h) => (
              <button key={h.id} onClick={() => set({ hat: h.id })} aria-pressed={look.hat === h.id} aria-label={t(h.label)}
                className={`${f.peg} ${look.hat === h.id ? f.pegOn : ''}`}>
                <svg viewBox="18 -4 84 64" aria-hidden>
                  {/* a wooden dummy head on a peg, wearing the hat in your colours */}
                  <rect x={57} y={50} width={6} height={12} fill="#6b4226" />
                  <path d="M31 56 A29 29 0 0 1 89 56 Z" fill="#c99a6b" />
                  <path d="M38 50 A22 22 0 0 1 56 36" stroke="rgba(255,255,255,0.3)" strokeWidth={3} fill="none" strokeLinecap="round" />
                  <Hat look={{ ...look, hat: h.id }} />
                </svg>
                <span className={f.pegLabel}>{t(h.label)}</span>
              </button>
            ))}</div>
          </div>
        </fieldset>
        <div className="flex items-center justify-between gap-3">
          <span id="fb-scarf" className="text-base font-semibold">{t('wardrobe.scarf')}</span>
          <button role="switch" aria-checked={look.scarf} aria-labelledby="fb-scarf" onClick={() => set({ scarf: !look.scarf })}
            className={f.knit} style={{ '--knit': look.accent } as CSSProperties}>
            <span className={f.knitDot} />
          </button>
        </div>
        <button onClick={onBack} className="btn-primary w-full py-3.5 text-lg phone-l:py-2.5">{t('wardrobe.done')}</button>
      </div>
    </section>
  )
}
