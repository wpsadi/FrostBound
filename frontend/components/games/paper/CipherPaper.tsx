'use client'
/**
 * Cipher, paper edition: the ice tablet becomes a row of ivory tiles pinned to a parchment board.
 * Same shared keys as the 3D CipherGame (draft/draftBy, shift, flip, hint, ping) and the same
 * `submit({ answer })`, so a paper player and a 3D player can decode the same tablet together.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { EngineProps } from '@/components/games/types'
import { sfx } from '@/lib/audio/sfx'
import { BigButton, PlayerDot, PresenceRow, ResultBanner } from '../ui/PuzzleKit'
import { graphemes, initials, playerColor, useSharedText, useVerdict } from '../ui/puzzleUtils'
import { celebrate, good, oops } from '../ui/juice'
import { cssVars } from '../ui/Materials'
import { PaperStage } from './PaperKit'
import { useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'

const TYPE_INFO: Record<string, { icon: string }> = {
  caesar: { icon: '🎡' },
  reverse: { icon: '🪞' },
  atbash: { icon: '🔁' },
  symbols: { icon: '🪨' },
  anagram: { icon: '🎲' },
}

type Ping = { i: number; by: string; t: number }

const isLetter = (c: string) => /^[A-Za-z]$/.test(c)
function shiftLetter(c: string, s: number) {
  if (!isLetter(c)) return c
  const code = c.toUpperCase().charCodeAt(0) - 65
  return String.fromCharCode(((code - s + 26 * 4) % 26) + 65)
}

export function CipherPaper(props: EngineProps<'cipher'>) {
  const t = useT()
  const { activity, playerCount, me, present, shared, patchShared, submit, busy, lastResult, theme, accent } = props
  const d = activity.data
  const typeKey = d.cipherType in TYPE_INFO ? d.cipherType : 'symbols'
  const info = TYPE_INFO[typeKey]
  const { win, fail, solved } = useVerdict(lastResult, busy)

  const chars = useMemo(() => graphemes(d.ciphertext), [d.ciphertext])
  const totalLetters = d.wordLengths.reduce((a, b) => a + b, 0)
  const draft = useSharedText(shared, patchShared, 'draft', me)
  const letters = draft.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, totalLetters)

  const shift = typeof shared.shift === 'number' ? (shared.shift as number) : 0
  const flip = shared.flip === true
  const hintShown = shared.hint === true
  const ping = (shared.ping ?? null) as Ping | null
  const [shuffleSeed, setShuffleSeed] = useState(0)

  const split = playerCount >= 5 && present.length >= 2 && present.includes(me)

  // words in display order (same rules as the 3D tablet: mirror, tumble, rune spacing)
  const words = useMemo(() => {
    let order = chars.map((_, i) => i)
    if (d.cipherType === 'reverse' && flip) order = order.slice().reverse()
    if (d.cipherType === 'anagram' && shuffleSeed) {
      const groups: number[][] = [[]]
      order.forEach((i) => (chars[i] === ' ' ? groups.push([]) : groups[groups.length - 1].push(i)))
      let s = shuffleSeed
      const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280)
      groups.forEach((g) => g.sort(() => rnd() - 0.5))
      order = groups.flatMap((g, gi) => (gi < groups.length - 1 ? [...g, -1] : g))
    }
    const out: number[][] = [[]]
    const sym = d.cipherType === 'symbols'
    order.forEach((i) => {
      if (i >= 0 && chars[i] === ' ' && sym && chars[i - 1] !== ' ' && chars[i + 1] !== ' ') return
      if (i < 0 || chars[i] === ' ') out.push([])
      else out[out.length - 1].push(i)
    })
    return out.filter((w) => w.length)
  }, [chars, d.cipherType, flip, shuffleSeed])

  const owners = useMemo(() => {
    const m = new Map<number, string>()
    let k = 0
    chars.forEach((c, i) => {
      if (c === ' ') return
      m.set(i, present[k % Math.max(1, present.length)] ?? me)
      k++
    })
    return m
  }, [chars, present, me])

  const subFor = (c: string): string | undefined => {
    if (d.cipherType === 'symbols') return d.legend?.[c] ?? '?'
    if (d.cipherType === 'caesar' && shift) return shiftLetter(c, shift)
    return undefined
  }

  const pick = (i: number, el: HTMLElement) => {
    const c = chars[i]
    if (split && owners.get(i) !== me) {
      sfx.play('tick')
      patchShared({ ping: { i, by: me, t: Date.now() } })
      return
    }
    if (d.cipherType === 'anagram' && isLetter(c) && letters.length < totalLetters) {
      sfx.play('type')
      good(el, { sound: null, count: 4, spread: 22, size: 10 })
      draft.set(letters + c.toUpperCase())
    } else sfx.play('chime')
    patchShared({ ping: { i, by: me, t: Date.now() } })
  }

  const answer = (() => {
    const out: string[] = []
    let k = 0
    for (const n of d.wordLengths) {
      out.push(letters.slice(k, k + n))
      k += n
    }
    return out.join(' ')
  })()
  const full = letters.length === totalLetters
  const slotsRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const prevLen = useRef(letters.length)
  useEffect(() => {
    const prev = prevLen.current
    prevLen.current = letters.length
    if (letters.length <= prev || solved) return
    const el = slotsRef.current?.querySelector<HTMLElement>(`[data-slot="${letters.length - 1}"]`)
    if (letters.length === totalLetters) good(slotsRef.current, { sound: 'chime', volume: 0.55, count: 12, spread: 70, bounce: 0.25 })
    else good(el, { sound: null, count: 5, spread: 26, size: 11 })
  }, [letters.length, totalLetters, solved])
  useEffect(() => { if (fail) oops(slotsRef.current, { sound: null, amount: 1.4 }) }, [fail])
  useEffect(() => { if (win) return celebrate(slotsRef.current, undefined, { sound: null }) }, [win])

  const doSubmit = () => {
    if (!full) {
      if (!busy && !solved) oops(slotsRef.current)
      return
    }
    if (busy) return
    sfx.play('whoosh')
    if (window.matchMedia?.('(pointer: coarse)').matches) inputRef.current?.blur()
    submit({ answer })
  }

  const turn = (delta: number, el: HTMLElement) => {
    sfx.play('tick')
    good(el, { sound: null, count: 4, spread: 20 })
    patchShared({ shift: (shift + delta) % 26 })
  }

  let tileN = 0
  return (
    <PaperStage theme={theme} accent={accent} win={win} fail={fail}>
      <div className="pp-scroll absolute inset-0 flex flex-col gap-2 overflow-y-auto px-3 pt-12 pb-[13%] sm:px-5 phone-l:grid phone-l:grid-cols-[minmax(0,40%)_1fr] phone-l:gap-2 phone-l:px-2 phone-l:pt-9 phone-l:pb-2" style={cssVars({ '--glow': accent })}>
        {/* the cipher card + tools */}
        <div className="flex flex-wrap items-start justify-center gap-2 phone-l:row-span-2 phone-l:flex-col phone-l:flex-nowrap phone-l:justify-start">
          <div className="pp-card fb-tag max-w-sm px-3.5 py-2.5 phone-l:w-full phone-l:px-2.5 phone-l:py-1.5">
            <div className="flex items-center gap-2">
              <span className="text-2xl phone-l:text-lg">{info.icon}</span>
              <h3 className="font-display text-xl leading-tight phone-l:text-base">{t(`game.cipher.${typeKey}.name` as DictKey)}</h3>
            </div>
            <p className="mt-0.5 text-sm leading-snug opacity-80 phone-l:text-xs">{t(`game.cipher.${typeKey}.blurbS` as DictKey)}</p>
            {split && <p className="fb-ink mt-1.5 px-2 py-1 text-xs font-bold">{t('game.cipher.splitShort')}</p>}
            <div className="mt-1.5">
              {hintShown ? (
                <p className="fb-ink animate-pop px-2 py-1 text-sm font-semibold phone-l:text-xs">💡 {d.hint}</p>
              ) : (
                <button className="chip min-h-11 px-3 py-1.5 text-xs font-bold" onClick={(e) => { good(e.currentTarget, { sound: 'magic', glyphs: ['💡', '✦', '✧'], count: 8 }); patchShared({ hint: true }) }}>
                  💡 Hint for all
                </button>
              )}
            </div>
          </div>
          <div className="pp-card flex flex-col gap-2 px-3 py-2 phone-l:w-full phone-l:gap-1.5 phone-l:px-2 phone-l:py-1.5">
            <PresenceRow present={present} me={me} label={t('game.cipher.decoding')} />
            {d.cipherType === 'caesar' && (
              <div className="flex items-center gap-2 text-sm font-bold">
                <span className="font-display text-[15px] font-normal">{t('game.cipher.wheel')}</span>
                <button aria-label={t('game.cipher.wheelBack')} className="chip size-11 text-sm" onClick={(e) => turn(25, e.currentTarget)}>◀</button>
                <span className="pp-dash w-14 py-0.5 text-center font-mono text-base">{shift ? `−${shift}` : t('game.cipher.off')}</span>
                <button aria-label={t('game.cipher.wheelFwd')} className="chip size-11 text-sm" onClick={(e) => turn(1, e.currentTarget)}>▶</button>
              </div>
            )}
            {d.cipherType === 'reverse' && (
              <button className="chip min-h-11 px-3 py-1.5 text-sm font-bold" onClick={(e) => { good(e.currentTarget, { sound: 'whoosh', glyphs: ['✦', '✧', '❄'], count: 6 }); patchShared({ flip: !flip }) }}>
                🪞 {flip ? t('game.cipher.unmirror') : t('game.cipher.mirror')}
              </button>
            )}
            {d.cipherType === 'anagram' && (
              <button className="chip min-h-11 px-3 py-1.5 text-sm font-bold" onClick={(e) => { good(e.currentTarget, { sound: 'pop', glyphs: ['🎲', '✦'], count: 6 }); setShuffleSeed((s) => s + 7) }}>
                🎲 Tumble
              </button>
            )}
            {d.cipherType === 'atbash' && (
              <div className="pp-dash px-2 py-1 font-mono text-[11px] leading-tight">
                <div>ABCDEFGHIJKLM</div>
                <div className="font-black" style={{ color: theme === 'dark' ? undefined : '#8a3a12' }}>ZYXWVUTSRQPON</div>
              </div>
            )}
            {d.cipherType === 'symbols' && d.legend && (
              <div className="flex max-w-64 flex-wrap gap-1 phone-l:max-w-none">
                {Object.entries(d.legend).map(([k, v]) => (
                  <span key={k} className="pp-dash px-2 py-0.5 text-sm font-bold">{k}=<b>{v}</b></span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* the tablet: ivory tiles pinned to the board */}
        <div className="flex flex-1 items-center justify-center phone-l:min-h-0">
          <div className="pp-card flex max-w-3xl flex-wrap items-center justify-center gap-x-5 gap-y-3 px-4 py-4 phone-l:gap-x-3 phone-l:gap-y-2 phone-l:px-2.5 phone-l:py-2" style={{ rotate: '-0.4deg' }}>
            {words.map((w, wi) => (
              <div key={wi} className="flex flex-wrap justify-center gap-1.5 phone-l:gap-1">
                {w.map((i) => {
                  const c = chars[i]
                  const hidden = split && owners.get(i) !== me
                  const sub = hidden ? undefined : subFor(c)
                  const owner = owners.get(i)
                  const n = tileN++
                  const pinged = ping && ping.i === i
                  return (
                    <button
                      key={i}
                      type="button"
                      aria-label={hidden ? `Frosted tile, kept by ${owner}` : `Tile ${d.cipherType === 'symbols' ? c : c.toUpperCase()}${sub ? `, reads ${sub}` : ''}`}
                      className={`pp-tile h-14 w-11 flex-col text-2xl leading-none sm:h-16 sm:w-12 phone-l:h-11 phone-l:w-9 phone-l:text-lg ${win ? 'pp-flip' : ''}`}
                      data-frost={hidden || undefined}
                      style={{ rotate: `${((n * 37) % 7) - 3}deg`, animationDelay: win ? `${n * 60}ms` : undefined }}
                      onClick={(e) => pick(i, e.currentTarget)}
                    >
                      {hidden ? (
                        <>
                          <span className="text-lg">❄</span>
                          {owner && <span className="mt-0.5 rounded-full px-1 text-[9px] font-black text-black/80" style={{ background: playerColor(owner) }}>{initials(owner)}</span>}
                        </>
                      ) : (
                        <>
                          <span>{d.cipherType === 'symbols' ? c : c.toUpperCase()}</span>
                          {sub && <span className="mt-0.5 text-xs font-black text-[#8a3a12]">{sub}</span>}
                        </>
                      )}
                      {pinged && <span key={ping.t} aria-hidden className="pp-ping" style={cssVars({ '--c': playerColor(ping.by) })} />}
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
        </div>

        {/* the answer slots */}
        <div className="flex flex-col items-center gap-2 phone-l:gap-1">
          <ResultBanner result={lastResult} theme={theme} accent={accent} busy={busy} className="max-w-xl" />
          <div className="pp-card w-full max-w-3xl px-4 py-3 phone-l:px-2 phone-l:py-1.5">
            <div ref={slotsRef} className="relative flex flex-wrap items-center justify-center gap-x-5 gap-y-2 phone-l:gap-x-3 phone-l:gap-y-1" onClick={() => inputRef.current?.focus()}>
              {(() => {
                let k = 0
                return d.wordLengths.map((n, wi) => (
                  <div key={wi} className="flex gap-1">
                    {Array.from({ length: n }, () => {
                      const idx = k++
                      const ch = letters[idx]
                      const caret = idx === letters.length
                      return (
                        <span
                          key={idx}
                          data-slot={idx}
                          className={`flex size-9 items-center justify-center text-xl font-black sm:size-10 phone-l:size-7 phone-l:text-base ${ch ? 'pp-tile pp-pop' : 'pp-dash'}`}
                          style={{ outline: caret ? `2px solid ${accent}` : undefined, outlineOffset: caret ? 2 : undefined, boxShadow: solved && ch ? `0 0 16px ${accent}` : undefined }}
                        >
                          {ch ?? ''}
                        </span>
                      )
                    })}
                  </div>
                ))
              })()}
              <input
                ref={inputRef}
                aria-label={t('game.cipher.aria')}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="characters"
                enterKeyHint="go"
                spellCheck={false}
                className="absolute inset-0 cursor-text text-base opacity-0"
                value={letters}
                disabled={solved}
                onChange={(e) => {
                  const raw = e.target.value.toUpperCase()
                  const v = raw.replace(/[^A-Z]/g, '').slice(0, totalLetters)
                  if (v.length > letters.length) sfx.play('type')
                  else if (raw.length > letters.length && v.length === letters.length) oops(slotsRef.current, { amount: 0.6 })
                  draft.set(v)
                }}
                onKeyDown={(e) => { if (e.key === 'Enter') doSubmit() }}
              />
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 phone-l:mt-1 phone-l:flex-nowrap">
              <div className="flex items-center gap-2 text-xs font-semibold opacity-80 phone-l:min-w-0 phone-l:text-[11px]">
                {draft.by ? (<><PlayerDot name={draft.by} size="sm" /> {draft.by} is writing…</>) : <span>{letters.length}/{totalLetters} · one shared answer</span>}
              </div>
              <div className="flex gap-2">
                <BigButton accent={accent} variant="ghost" onClick={() => { sfx.play('close', { volume: 0.5 }); draft.set('') }} disabled={!letters || solved}>{t('game.cipher.clear')}</BigButton>
                <BigButton accent={accent} busy={busy} disabled={solved} aria-disabled={!full} className={!full ? 'opacity-70' : ''} onClick={doSubmit}>
                  {solved ? t('game.cipher.done') : t('game.cipher.submitS')}
                </BigButton>
              </div>
            </div>
          </div>
        </div>
      </div>
    </PaperStage>
  )
}
