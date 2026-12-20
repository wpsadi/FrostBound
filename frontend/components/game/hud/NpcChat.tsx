'use client'
import { useEffect, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
import { apiStream } from '@/lib/api'
import { send } from '@/lib/net'
import { sfx, type VoiceMood } from '@/lib/audio/sfx'
import { Modal } from '@/components/ui/Panel'
import { Button, WaxSealButton } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { IconQuill } from '@/components/ui/icons'
import { prefersReducedMotion, scrollBehavior } from '@/components/ui/a11y'
import { DelayedLoader } from '@/components/ui/Loader'
import { BusyFace } from '@/components/ui/BusyButton'
import { useT } from '@/lib/i18n/client'
import { stripStage } from '@/lib/stage'

/**
 * Talking to a villager: letters on parchment, typed out in the villager's own babble voice.
 *
 * Wire format of POST /rooms/:code/npc/:id/chat (text/plain stream):
 *   <reply text, streamed>  \u001e  {"suggest": string[], "canned": boolean}
 * `suggest` are 2–3 tappable follow-ups written by the villager's model together with the reply.
 */
type Line = { role: 'user' | 'assistant'; content: string; rid?: string; pinned?: boolean } // rid: X-Reply-Id (pin it to the clue board)
type Meta = { suggest: string[]; canned?: boolean }
const SEP = '\u001e'

// survive closing/reopening the letter within a session (keyed `${roomCode}:${npcId}` so rooms never share letters)
const npcHistory = new Map<string, Line[]>()
const npcSuggest = new Map<string, string[]>()
/** a letter closed mid-reply leaves an empty "is writing" line behind — never keep it */
const dropPending = (l: Line[]) => (l.length && l[l.length - 1]!.role === 'assistant' && !l[l.length - 1]!.content ? l.slice(0, -1) : l)
const NPC_GLYPH: Record<string, string> = { animal: '🐾', spirit: '👻', snowman: '☃️', automaton: '⚙️' }

/** Babble mood from the tail of what the NPC is writing: emoji first, then punctuation. */
function moodFor(text: string, kind?: string): VoiceMood {
  const tail = text.slice(-80)
  if (/[👻🕯🦇🕸💀🌑]/u.test(tail)) return 'spooky'
  if (/[😢😞😔💔🥺😭]/u.test(tail)) return 'sad'
  if (/[🎉🤩✨🥳‼]|!{2,}/u.test(tail)) return 'excited'
  if (/[😊😄😃🙂❤♥🎄⭐☺😁🤗]/u.test(tail)) return 'happy'
  const last = tail.replace(/[\s"”’').…*]+$/u, '').slice(-1)
  if (last === '?') return 'curious'
  if (last === '!') return 'excited'
  if (/\.\.\.|…/.test(tail.slice(-6))) return kind === 'spirit' ? 'spooky' : 'sad'
  return kind === 'spirit' ? 'spooky' : 'neutral'
}

const CPS = 46 // letters per second while typing out
const PAUSE: Record<string, number> = { '.': 240, '!': 240, '?': 260, '…': 320, ',': 90, ';': 120, ':': 120, '—': 140 }

export function NpcChat({ id, onClose }: { id: string; onClose: () => void }) {
  const tr = useT()
  const room = useGame((s) => s.room)!
  const npc = room.way.npcs.find((n) => n.id === id)
  const memo = `${room.code}:${id}`
  const [lines, setLines] = useState<Line[]>(() => dropPending(npcHistory.get(memo) ?? []))
  const [suggest, setSuggest] = useState<string[]>(() => npcSuggest.get(memo) ?? [])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [left, setLeft] = useState<string | null>(null)
  /** how many characters of the newest letter are visible (null = all of it) */
  const [typed, setTyped] = useState<number | null>(null)
  // screen readers hear the finished reply once (never letter by letter)
  const [said, setSaid] = useState<{ n: number; text: string } | null>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => { npcHistory.set(memo, dropPending(lines)) }, [lines, memo])
  useEffect(() => { npcSuggest.set(memo, suggest) }, [suggest, memo])
  // closing mid-reply: cancel the stream so the villager's busy slot on the server frees up
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => { abort.current?.abort(); abort.current = null }, [])
  useEffect(() => { list.current?.scrollTo({ top: 1e6, behavior: scrollBehavior() }) }, [lines.length, typed === null, Math.floor((typed ?? 0) / 40)])

  const seed = npc?.name ?? id
  const species = npc?.look.species
  const npcKind = npc?.look.kind

  // ---- typewriter: reveals the streamed reply at a speaking pace, babbling each syllable in the villager's voice ----
  const tw = useRef({ target: '', n: 0, done: true, acc: 0, wait: 0, last: 0, raf: 0, dead: false })
  const tick = (now: number) => {
    const t = tw.current
    if (t.dead) return
    const dt = Math.min(100, now - (t.last || now)); t.last = now
    if (t.n < t.target.length) {
      if (t.wait > 0) t.wait -= dt
      else {
        const behind = t.target.length - t.n
        t.acc += (dt * CPS * (behind > 160 ? 2.2 : behind > 80 ? 1.5 : 1)) / 1000
        let spoke = false
        while (t.acc >= 1 && t.n < t.target.length) {
          t.n++; t.acc--
          const ch = t.target[t.n - 1]!
          if (/[\p{L}\p{N}]/u.test(ch)) spoke = true
          if (PAUSE[ch]) { t.wait = PAUSE[ch]!; t.acc = 0; break }
        }
        if (spoke) sfx.blip(seed, species, { mood: moodFor(t.target.slice(0, t.n), npcKind) })
      }
      setTyped(t.n)
    } else if (t.done) {
      setTyped(null); t.raf = 0
      return
    }
    t.raf = requestAnimationFrame(tick)
  }
  const typeTo = (full: string, done: boolean) => {
    const t = tw.current
    t.target = full; t.done = done
    if (prefersReducedMotion()) {
      // no letter-by-letter animation: show it, and let a short murmur carry the voice
      if (full.length > t.n) sfx.blip(seed, species, { mood: moodFor(full, npcKind) })
      t.n = full.length
      setTyped(done ? null : full.length)
      return
    }
    if (!t.raf) { t.last = 0; t.raf = requestAnimationFrame(tick) }
  }
  const skipTyping = () => { const t = tw.current; if (t.n < t.target.length) { t.n = t.target.length; t.wait = 0 } }
  useEffect(() => {
    const t = tw.current
    t.dead = false
    return () => { t.dead = true; if (t.raf) cancelAnimationFrame(t.raf); t.raf = 0; sfx.voiceStop(seed) }
  }, [seed])

  if (!npc) return null
  const typing = typed !== null

  async function ask(msg: string) {
    if (!msg.trim() || busy) return
    setBusy(true); setText(''); setSuggest([]); sfx.play('pop')
    const history = lines.slice(-8)
    setLines([...lines, { role: 'user', content: msg }, { role: 'assistant', content: '' }])
    const t = tw.current
    t.target = ''; t.n = 0; t.acc = 0; t.wait = 0; t.done = false
    setTyped(0)
    let reply = ''
    let meta: Meta | null = null
    const show = (full: string, done: boolean) => {
      const cut = full.indexOf(SEP)
      // only the words: stage directions / tone labels are dropped (an unfinished one is held back while streaming)
      reply = stripStage((cut >= 0 ? full.slice(0, cut) : full).trim(), { partial: !done })
      if (cut >= 0 && done) { try { meta = JSON.parse(full.slice(cut + 1)) as Meta } catch { meta = null } }
      setLines((l) => { const c = l.slice(); c[c.length - 1] = { role: 'assistant', content: reply }; return c })
      typeTo(reply, done)
    }
    const ctl = new AbortController()
    abort.current = ctl
    try {
      const { text: full, headers } = await apiStream(`/rooms/${room.code}/npc/${id}/chat`, { message: msg, history }, (f) => show(f, false), ctl.signal)
      show(full, true)
      const rid = headers.get('X-Reply-Id')
      if (rid) setLines((l) => { const c = l.slice(); c[c.length - 1] = { ...c[c.length - 1]!, rid }; return c })
      setLeft(headers.get('X-Questions-Left'))
      // an extra question granted by my role: credit the perk (passive perks otherwise fire silently)
      const perk = headers.get('X-Perk')
      if (perk) { let who = perk; try { who = decodeURIComponent(perk) } catch { /* keep raw */ } useGame.getState().toast(tr('npc.perkToast', { who, name: npc!.name }), 'magic') }
    } catch (e) {
      if (ctl.signal.aborted) return // the letter was closed; nothing to show
      // the server's refusals are already in character ("Biscuit yawns: …")
      show((e as Error).message, true)
    } finally {
      if (abort.current === ctl) abort.current = null
      setBusy(false)
      const m = meta as Meta | null
      if (m?.suggest?.length) setSuggest(m.suggest.slice(0, 3))
      if (reply) setSaid((p) => ({ n: (p?.n ?? 0) + 1, text: `${npc!.name}: ${reply.replace(/\*/g, '')}` }))
    }
  }

  const myRole = room.way.roles.find((r) => r.id === room.you.roleId)
  const chatterRole = myRole?.abilityKind === 'chatter' ? myRole : null
  const glyph = NPC_GLYPH[npc.look.kind] ?? '🧑‍🎄'
  const loc = room.way.days[room.day - 1]?.locationName
  const starters = [
    tr('npc.starter.tips'),
    tr('npc.starter.odd'),
    loc ? tr('npc.starter.hiding', { place: loc }) : tr('npc.starter.next'),
  ]
  const chips = suggest.length ? suggest : lines.length ? [] : starters
  const lastIdx = lines.length - 1
  // the villager hasn't put pen to paper yet (AI wait before the first streamed token)
  const waitingFirst = busy && lines[lastIdx]?.role === 'assistant' && !lines[lastIdx]?.content
  const inkLines = {
    cosy: ([1, 2, 3, 4] as const).map((n) => tr(`npc.ink.cosy.${n}`, { name: npc.name })),
    spooky: ([1, 2, 3, 4] as const).map((n) => tr(`npc.ink.spooky.${n}`, { name: npc.name })),
  }
  return (
    <Modal onClose={onClose} icon={glyph} title={npc.name} subtitle={npc.title}>
      <p className="mb-3 font-display text-[15px] text-frame-text/85 italic phone-l:mb-1.5 phone-l:line-clamp-1 phone-l:text-[13px]">“{npc.personality}”</p>
      {/* phones held sideways: two columns — the letters on the left, questions + quill on the right */}
      <div className="phone-l:grid phone-l:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] phone-l:items-start phone-l:gap-3">
      <div ref={list} role="log" aria-live="off" aria-label={tr('npc.lettersAria', { name: npc.name })} tabIndex={0} onClick={skipTyping}
        className="paper letter scroll-thin max-h-[45vh] min-h-36 [@media(max-height:700px)]:max-h-[30vh] [@media(max-height:700px)]:min-h-24 space-y-3 overflow-y-auto px-4 py-3 phone-l:h-[calc(100dvh-8.5rem)] phone-l:max-h-none phone-l:min-h-0">
        {lines.map((l, i) => {
          if (l.role === 'user') return (
            <div key={i} className="flex animate-rise justify-end">
              <div className="max-w-[85%] rotate-[0.6deg] rounded-[4px_10px_6px_12px] bg-[var(--sheet)] px-3 py-1.5 text-sm leading-relaxed shadow-[0_0_0_1px_var(--paper-edge),0_6px_12px_-8px_rgba(0,0,0,.6)]">
                <span className="mr-1 text-[10px] font-bold tracking-wider uppercase opacity-80">{tr('npc.you')}</span>{l.content}
              </div>
            </div>
          )
          const live = i === lastIdx && typing
          const shown = live ? l.content.slice(0, typed ?? undefined) : l.content
          return (
            <div key={i} className="flex animate-rise gap-2.5 pl-4">
              <span aria-hidden className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-[var(--paper-2)] text-lg shadow-[0_0_0_1.5px_var(--paper-edge)] ${live && shown ? 'motion-safe:animate-bounce' : ''}`}>{glyph}</span>
              <div className="min-w-0 flex-1 font-display text-[16px] leading-[26px]">
                {shown
                  ? <>{shown}{live && <span aria-hidden className="ml-0.5 inline-block w-[2px] animate-pulse bg-current align-middle opacity-60" style={{ height: '1em' }} />}</>
                  : <DelayedLoader busy={busy} srLabel={tr('npc.writing', { name: npc.name })} lines={inkLines} className="font-sans" />}
                {shown && !live && <div className="mt-0.5 flex items-center justify-end gap-2 text-xs italic">
                  {l.rid && room.status === 'playing' && <button type="button" disabled={l.pinned} aria-label={l.pinned ? tr('npc.pinnedAria') : tr('npc.pinAria', { name: npc.name })}
                    onClick={() => { send({ t: 'npc:pin', replyId: l.rid! }); sfx.play('pop'); setLines((ls) => ls.map((x, j) => (j === i ? { ...x, pinned: true } : x))) }}
                    className="rounded-full px-2 py-0.5 font-sans font-bold not-italic shadow-[0_0_0_1px_var(--paper-edge)] transition hover:-translate-y-px hover:bg-[var(--paper-2)] disabled:opacity-60 disabled:hover:translate-y-0">
                    📌 {l.pinned ? tr('npc.pinned') : tr('npc.pin')}</button>}
                  <span className="opacity-75">— {npc.name}</span>
                </div>}
              </div>
            </div>
          )
        })}
        {!lines.length && <p className="pl-4 font-display text-[16px] leading-[26px] italic opacity-75">{tr('npc.empty', { name: npc.name })}</p>}
      </div>
      <div>
      <div className="mt-3 flex min-h-8 flex-wrap gap-1.5 phone-l:mt-0" role="group" aria-label={tr('npc.thingsAria', { name: npc.name })}>
        {!busy && !typing && chips.map((s, i) => (
          <Button key={s} variant="secondary" size="sm" sound={null} onClick={() => ask(s)}
            className="animate-rise whitespace-normal! text-left" style={{ animationDelay: `${i * 90}ms` }}>
            {suggest.length ? <span aria-hidden className="mr-1 opacity-60">❝</span> : null}{s}
          </Button>
        ))}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); ask(text) }} className="sticky bottom-0 z-10 mt-3 flex items-center gap-2 bg-[var(--frame-bot,transparent)] pt-1 pb-1">
        <Field autoFocus value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder={tr('npc.writeTo', { name: npc.name })} aria-label={tr('npc.askAria', { name: npc.name })} className="flex-1" lead={<IconQuill size={15} />} />
        <WaxSealButton type="submit" label={busy ? tr('npc.writingBack', { name: npc.name }) : tr('npc.ask')} size={44} sound={null} disabled={busy || !text.trim()} aria-busy={busy || undefined}>
          <BusyFace busy={waitingFirst}><span className="font-display text-lg leading-none">{npc.name[0]?.toUpperCase()}</span></BusyFace>
        </WaxSealButton>
      </form>
      <div className="sr-only" aria-live="polite">{said && <span key={said.n}>{said.text}</span>}</div>
      {left !== null && <p className="mt-2 text-xs text-frame-text/80">{chatterRole ? tr('npc.leftChatter', { n: left, role: chatterRole.name }) : tr('npc.left', { n: left })}</p>}
      </div>
      </div>
    </Modal>
  )
}
