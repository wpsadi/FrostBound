'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
import { send } from '@/lib/net'
import { sfx } from '@/lib/audio/sfx'
import { RibbonTabs } from '@/components/ui/RibbonTabs'
import { IconButton, WaxSealButton } from '@/components/ui/Button'
import { IconChevron, IconQuill } from '@/components/ui/icons'
import { burst } from '@/components/ui/burst'
import type { LogEntry } from '@/lib/game/protocol'
import { usePhoneLandscape } from '../mobile/media'
import { parseShout } from './social/shouts'
import { useHudUi } from './hudUi'
import { chatText, useShowOriginal } from '@/lib/chatTranslate'
import { useLang, useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'
import { VoiceNoteButton, VoiceNoteBubble, useVoiceNotes } from '../voice/VoiceNotes'
import type { VNote } from '@/lib/voice/notes'
import { TranslatedTag } from './chat/ChatTranslation'
import type { ChatMsg } from '@/lib/store'
import { COMPANION_LOG, formatCompanionAct, useCompanionFeed } from '../companion'
import { ChatWho, PetReceipt, petLineClass } from '../companion/ChatBits'
function useCT() { const { lang } = useLang(); const so = useShowOriginal(); return (m: ChatMsg) => chatText(m, lang, so) }

/** Friends' lines since the chat was last open (the badge on the Chat button). */
export function useChatUnread() {
  const seen = useHudUi((s) => s.chatSeen)
  return useGame((s) => { const me = s.room?.you.username; let n = 0; for (let i = seen; i < s.chat.length; i++) if (s.chat[i]!.u !== me) n++; return n })
}

const NO_LOG: LogEntry[] = []

/** The happenings log with the live pet actions ("Biscuit solved …") merged in by time. */
type HappeningKind = LogEntry['kind'] | 'companion'
type Happening = { t: number; kind: HappeningKind; text: string }
function useHappenings(): Happening[] {
  const log = useGame((s) => s.room?.log ?? NO_LOG)
  const pets = useCompanionFeed()
  const { lang } = useLang()
  return useMemo(() => {
    if (!pets.length) return log
    const st = useGame.getState()
    const merged: Happening[] = [...log, ...pets.map((a): Happening => ({ kind: 'companion', text: formatCompanionAct(a, st), t: a.at }))]
    return merged.sort((a, b) => a.t - b.t)
  }, [log, pets, lang])
}
const NO_MEMBERS: never[] = []
const REACTIONS = [
  { e: '👋', label: 'chat.react.wave', orn: '#4f9fd6' },
  { e: '🎄', label: 'chat.react.tree', orn: '#3f8a52' },
  { e: '😂', label: 'chat.react.laugh', orn: '#e5b454' },
  { e: '❤️', label: 'chat.react.love', orn: '#d23a46' },
  { e: '⭐', label: 'chat.react.star', orn: '#8a5cd6' },
] as const satisfies readonly { e: string; label: DictKey; orn: string }[]
/** festive name inks, readable on the dark well */
const INKS = ['#ffd68a', '#ffb3b8', '#a8e6b8', '#a9d8ff', '#e6c2ff', '#ffc99a', '#b8f0e6']
const hashInk = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return INKS[Math.abs(h) % INKS.length]! }
const CHEER_EMOJI = new Set(['❤️', '❤', '⭐'])
const isCheer = (t: string) => CHEER_EMOJI.has(t.trim())
const CHAT_BLIP_GAP = 220 // ms between friend-message blips, so a burst of messages stays a murmur
const TABS = [
  { id: 'chat' as const, label: 'chat.tab.chat' as DictKey, icon: '💬' },
  { id: 'story' as const, label: 'chat.tab.story' as DictKey, icon: '📜' },
]

type Line = { k: 'c'; m: ChatMsg; at: number } | { k: 'v'; n: VNote; at: number }
/** text lines and voice notes in the order they happened */
function useLines(chat: ChatMsg[]): Line[] {
  const notes = useVoiceNotes()
  return useMemo(() => {
    const a: Line[] = chat.map((m) => ({ k: 'c', m, at: m.at }))
    for (const n of notes) a.push({ k: 'v', n, at: n.at })
    return a.sort((x, y) => x.at - y.at)
  }, [chat, notes])
}

export function ChatBox() {
  const t = useT()
  const ct = useCT()
  const chat = useGame((s) => s.chat)
  const log = useHappenings()
  const members = useGame((s) => s.room?.members ?? NO_MEMBERS)
  const myName = useGame((s) => s.room?.you.username ?? '')
  const lines = useLines(chat)
  const [text, setText] = useState('')
  const [tab, setTab] = useState<'chat' | 'story'>('chat')
  const phone = usePhoneLandscape()
  // closed by default (one "Chat" button in the bottom-left zone; on phones it lives in the Actions bar)
  const open = useHudUi((s) => s.chatOpen)
  const setOpen = useHudUi((s) => s.setChat)
  const chatLen = useGame((s) => s.chat.length)
  useEffect(() => { if (open) useHudUi.setState({ chatSeen: chatLen }) }, [open, chatLen])
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const inks = useMemo(() => {
    const m = new Map<string, string>()
    for (const mem of members) m.set(mem.username, `color-mix(in srgb, ${mem.avatar.body} 45%, ${hashInk(mem.username)})`)
    return m
  }, [members])
  useEffect(() => { if (!phone) list.current?.scrollTo({ top: 1e6 }) }, [chat, log, tab, phone])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // photo mode owns Enter (snap) and the chat is hidden; someone else already handled this key
      if (e.defaultPrevented || document.documentElement.dataset.photo) return
      if (e.key === 'Enter' && document.activeElement !== input.current && !useGame.getState().panel) {
        const el = document.activeElement as HTMLElement | null
        // keyboard players press Enter to activate a focused HUD control — only steal it from the world
        if (el && el !== document.body && el.matches('input, textarea, select, button, a[href], summary, [role="button"], [role="tab"], [role="switch"], [role="link"], [contenteditable]:not([contenteditable="false"])')) return
        e.preventDefault(); useHudUi.getState().setChat(true); setTab('chat'); setTimeout(() => input.current?.focus(), 0)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  // a friend's line arrives: one soft babble syllable in their own voice (never for our own lines);
  // a friend's ❤️/⭐ reaction gets a tiny cheer instead
  const lastChatAt = useGame((s) => s.chat.length ? s.chat[s.chat.length - 1]!.at : 0)
  const seenAt = useRef(lastChatAt)
  const blipAt = useRef(0)
  useEffect(() => {
    if (lastChatAt <= seenAt.current) { seenAt.current = lastChatAt; return }
    seenAt.current = lastChatAt
    const m = useGame.getState().chat.at(-1)
    if (!m || m.u === myName) return
    const now = performance.now()
    if (now - blipAt.current < CHAT_BLIP_GAP) return
    if (parseShout(m.text)) return // cheers / waves for a friend: the social layer plays that moment (hearts + crowd)
    blipAt.current = now
    if (isCheer(m.text)) sfx.cheer('small', { volume: 0.55 })
    else sfx.blip(m.u, null, { mood: /!/.test(m.text) ? 'excited' : /\?\s*$/.test(m.text) ? 'curious' : 'happy', volume: 0.55 })
  }, [lastChatAt, myName])
  const kindColor: Record<string, string> = { success: 'text-[color:var(--log-success)]', fail: 'text-[color:var(--log-fail)]', ai: 'text-[color:var(--log-ai)] italic', vote: 'text-[color:var(--log-vote)]', prank: 'text-[color:var(--log-prank)]', ability: 'text-[color:var(--log-ability)]', system: 'text-frame-text/75', chat: '', companion: COMPANION_LOG.color }
  const kindGlyph: Record<string, string> = { success: '✦', fail: '❄', ai: '✒', vote: '🔥', prank: '🎭', ability: '✧', system: '·', chat: '', companion: COMPANION_LOG.glyph }

  const react = (emoji: string, el: HTMLElement) => {
    sfx.play('pop')
    if (isCheer(emoji)) sfx.cheer('small', { volume: 0.7 })
    burst(el, { glyphs: [emoji, '✦', emoji, '❄'], count: 8, spread: 42, size: 16 })
    send({ t: 'emote', emoji })
    send({ t: 'chat', text: emoji })
  }
  if (phone) return <><ChatDrawer open={open} setOpen={setOpen} tab={tab} setTab={setTab} text={text} setText={setText} input={input} list={list} inks={inks} react={react} submit={() => submit()} kindColor={kindColor} kindGlyph={kindGlyph} /><ChatAnnouncer myName={myName} /></>
  function submit() {
    if (text.trim()) { send({ t: 'chat', text }); sfx.play('pop', { volume: 0.6 }) }
    setText(''); input.current?.blur()
  }

  if (!open) return (
    <div className="hud-z-chat pointer-events-none">
      <ChatOpenButton onOpen={() => { sfx.play('open', { volume: 0.45 }); setOpen(true); setTimeout(() => input.current?.focus(), 0) }} />
      <ChatAnnouncer myName={myName} />
    </div>
  )
  return (
    <section aria-label={t('chat.label')} className="hud-z-chat frame flex flex-col items-stretch!">
      <div className="flex items-center gap-1 px-2 pt-2.5">
        <RibbonTabs
          label={t('chat.tabsLabel')}
          idBase="hudchat"
          tabs={TABS.map((x) => ({ ...x, label: t(x.label) }))}
          value={tab}
          onChange={(v) => setTab(v)}
        />
        <IconButton
          label={t('chat.close')}
          size={28}
          className="ml-auto"
          sound="tick"
          onClick={() => setOpen(false)}
          aria-expanded
        >
          <IconChevron size={14} dir="down" />
        </IconButton>
      </div>
      {(
        <div
          ref={list}
          id="hudchat-panel"
          role="tabpanel"
          aria-labelledby={`hudchat-tab-${tab}`}
          tabIndex={0}
          className="well scroll-thin mx-2 mt-2 h-24 space-y-1 sm:h-32 overflow-y-auto px-3 py-2 text-sm leading-snug"
        >
          {(tab === 'chat' ? lines.length > 0 : log.length > 0) && (
            <ul className="space-y-1">
              {tab === 'chat'
                ? lines.map((ln, i) => {
                    if (ln.k === 'v') return <li key={ln.n.id} className="animate-rise"><VoiceNoteBubble note={ln.n} ink={inks.get(ln.n.u) ?? hashInk(ln.n.u)} /></li>
                    const m = ln.m
                    const mine = m.u === myName
                    return (
                      <li key={i} className={`animate-rise ${petLineClass(m) || (mine ? 'rounded-lg bg-white/[0.06] px-1.5 py-0.5 -mx-1.5' : '')}`}>
                        <ChatWho m={m} ink={inks.get(m.u) ?? hashInk(m.u)} />
                        <span aria-hidden className="text-frame-text/40"> · </span>
                        <><ChatText text={ct(m)} /><TranslatedTag line={m} /><PetReceipt m={m} /></>
                      </li>
                    )
                  })
                : log.map((l, i) => (
                    <li key={i} className={`flex gap-1.5 ${kindColor[l.kind] ?? ''}`}>
                      {kindGlyph[l.kind] && <span aria-hidden className="shrink-0 opacity-80">{kindGlyph[l.kind]}</span>}
                      <span>{l.text}</span>
                    </li>
                  ))}
            </ul>
          )}
          {tab === 'chat' && !lines.length && <div className="py-2 text-center font-display text-[15px] text-frame-text/75 italic">{t('chat.empty')}</div>}
        </div>
      )}
      {tab === 'chat' && (
        <div className="flex items-center gap-1.5 px-3 pt-2.5" role="group" aria-label={t('chat.quickReactions')}>
          {REACTIONS.map((r) => (
            <button key={r.e} type="button" aria-label={t(r.label)} title={t(r.label)} className="ornament-btn" style={{ ['--orn' as string]: r.orn }} onClick={(e) => react(r.e, e.currentTarget)}>
              <span className="drop-shadow-[0_1px_1px_rgba(0,0,0,.5)]">{r.e}</span>
            </button>
          ))}
        </div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); submit() }} className="relative flex items-center gap-2 p-2">
        <input
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={280}
          placeholder={t('chat.placeholderEnter')}
          aria-label={t('chat.messageAria')}
          onKeyDown={(e) => { if (e.key === 'Escape' || (e.key === 'Enter' && !text.trim())) { e.preventDefault(); setText(''); input.current?.blur(); if (e.key === 'Escape') setOpen(false) } }}
          className="field min-w-0 flex-1 py-2 pr-3 pl-3 text-sm"
        />
        <WaxSealButton type="submit" label={t('chat.send')} size={38} sound={null} disabled={!text.trim()}>
          <IconQuill size={16} />
        </WaxSealButton>
        <VoiceNoteButton size={38} />
      </form>
      <ChatAnnouncer myName={myName} />
    </section>
  )
}

/** The closed chat: one labelled button with the unread count and the latest friend's line peeking out. */
function ChatOpenButton({ onOpen }: { onOpen: () => void }) {
  const t = useT()
  const ct = useCT()
  const unread = useChatUnread()
  const last = useGame((s) => { const me = s.room?.you.username; for (let i = s.chat.length - 1; i >= 0; i--) if (s.chat[i]!.u !== me) return s.chat[i]!; return null })
  return (
    <button type="button" onClick={onOpen} aria-expanded={false} aria-label={unread ? t('hud.bar.chatNew', { n: unread }) : t('chat.openAria')}
      className="chip pointer-events-auto relative flex max-w-full items-center gap-1.5 px-3 py-1.5 text-sm font-bold">
      <span aria-hidden>💬</span> {t('chat.label')}
      {unread > 0 && last ? <span className="min-w-0 truncate text-xs font-normal opacity-85">· <b>{last.u}</b>: {ct(last)}</span> : <span className="text-[11px] font-normal opacity-70">{t('chat.enterHint')}</span>}
      {unread > 0 && <span className="badge" aria-hidden>{unread > 9 ? '9+' : unread}</span>}
    </button>
  )
}

/** a chat line; cheer / wave shouts for a friend glow warm gold so they stand out from the chatter */
function ChatText({ text }: { text: string }) {
  if (parseShout(text)) return <span className="font-semibold text-candle italic [text-shadow:0_0_8px_color-mix(in_srgb,var(--glow)_55%,transparent)]">{text}</span>
  return <span className="text-frame-text/95">{text}</span>
}

/** Screen readers: a friend's new line is read once, politely ("Mira says: …"). Our own lines stay quiet. */
function ChatAnnouncer({ myName }: { myName: string }) {
  const t = useT()
  const ct = useCT()
  const last = useGame((s) => (s.chat.length ? s.chat[s.chat.length - 1]! : null))
  return (
    <div className="sr-only" aria-live="polite">
      {last && last.u !== myName && <span key={`${last.at}:${last.u}`}>{t('chat.says', { name: last.u, text: ct(last) })}</span>}
    </div>
  )
}

type DrawerProps = {
  open: boolean; setOpen: (v: boolean) => void
  tab: 'chat' | 'story'; setTab: (t: 'chat' | 'story') => void
  text: string; setText: (t: string) => void
  input: React.RefObject<HTMLInputElement | null>; list: React.RefObject<HTMLDivElement | null>
  inks: Map<string, string>
  react: (emoji: string, el: HTMLElement) => void
  submit: () => void
  kindColor: Record<string, string>; kindGlyph: Record<string, string>
}

/**
 * Phones held sideways: chat slides in from the right edge (the joystick on the left stays usable, so you can
 * keep walking while you read). A ribbon pull-tab with an unread count sticks out when it's closed, and a
 * new message from a friend peeks out beside it for a few seconds.
 * The input sits at the top and the newest lines come first, so the on-screen keyboard never hides the conversation.
 */
function ChatDrawer({ open, setOpen, tab, setTab, text, setText, input, list, inks, react, submit, kindColor, kindGlyph }: DrawerProps) {
  const t = useT()
  const ct = useCT()
  const chat = useGame((s) => s.chat)
  const lines = useLines(chat)
  const log = useHappenings()
  const myName = useGame((s) => s.room?.you.username ?? '')
  const [unread, setUnread] = useState(0)
  const [peek, setPeek] = useState<{ u: string; text: string; n: number } | null>(null)
  const last = useRef(chat[chat.length - 1])
  const swipe = useRef<{ x: number; id: number } | null>(null)

  useEffect(() => {
    const m = chat[chat.length - 1]
    if (!m || m === last.current) return
    last.current = m
    if (open || m.u === myName) return
    setUnread((n) => n + 1)
    setPeek((p) => ({ u: m.u, text: ct(m), n: (p?.n ?? 0) + 1 }))
  }, [chat, open, myName])
  useEffect(() => { if (!peek) return; const t = setTimeout(() => setPeek(null), 4200); return () => clearTimeout(t) }, [peek])
  useEffect(() => { if (open) { setUnread(0); setPeek(null) } }, [open])
  useEffect(() => { list.current?.scrollTo({ top: 0 }) }, [chat, log, tab, open, list])

  const toggle = (v = !open) => { sfx.play(v ? 'open' : 'close', { volume: 0.45 }); setOpen(v); if (!v) input.current?.blur() }
  const shown = tab === 'chat' ? lines : log

  return (
    <div
      className="pointer-events-none absolute top-[var(--fb-st)] right-[var(--fb-sr)] bottom-[var(--fb-sb)] z-[35] w-[min(21rem,46vw)] transition-[translate] duration-300 ease-[cubic-bezier(.3,1.25,.5,1)]"
      style={{ translate: open ? '0 0' : 'calc(100% + var(--fb-sr) + 6px) 0' }}
    >
      {!open && peek && (
        <button
          key={peek.n}
          type="button"
          onClick={() => toggle(true)}
          className="fb-chat-peek note pointer-events-auto absolute top-[45%] right-[calc(100%+0.5rem)] w-max max-w-[14rem] px-2.5 py-1 text-left text-xs"
        >
          <b style={{ color: 'color-mix(in srgb, ' + (inks.get(peek.u) ?? hashInk(peek.u)) + ' 55%, var(--paper-ink))' }}>{peek.u}</b> · <span className="line-clamp-2">{peek.text}</span>
        </button>
      )}
      <section
        id="hudchat-drawer"
        aria-label={t('chat.label')}
        inert={!open}
        className="frame pointer-events-auto flex h-full flex-col"
        onPointerDown={(e) => { swipe.current = { x: e.clientX, id: e.pointerId } }}
        onPointerUp={(e) => { const s0 = swipe.current; swipe.current = null; if (s0 && s0.id === e.pointerId && e.clientX - s0.x > 60) toggle(false) }}
      >
        <div className="flex items-center gap-1 px-2 pt-2">
          <RibbonTabs label={t('chat.tabsLabel')} idBase="hudchat" tabs={TABS.map((x) => ({ ...x, label: t(x.label) }))} value={tab} onChange={(v) => setTab(v)} />
          <IconButton label={t('chat.close')} size={28} className="ml-auto" sound={null} onClick={() => toggle(false)}>
            <IconChevron size={14} dir="right" />
          </IconButton>
        </div>
        {tab === 'chat' && (
          <>
            <form onSubmit={(e) => { e.preventDefault(); submit() }} className="flex items-center gap-1.5 px-2 pt-2">
              <input
                ref={input}
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={280}
                placeholder={t('chat.placeholderShort')}
                aria-label={t('chat.messageAria')}
                enterKeyHint="send"
                onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setText(''); input.current?.blur() } }}
                className="field min-w-0 flex-1 py-1.5 pr-2 pl-2.5 text-sm"
              />
              <WaxSealButton type="submit" label={t('chat.send')} size={34} sound={null} disabled={!text.trim()}>
                <IconQuill size={14} />
              </WaxSealButton>
              <VoiceNoteButton size={34} />
            </form>
            <div className="flex items-center justify-between gap-1 px-3 pt-2" role="group" aria-label={t('chat.quickReactions')}>
              {REACTIONS.map((r) => (
                <button key={r.e} type="button" aria-label={t(r.label)} className="ornament-btn" style={{ ['--orn' as string]: r.orn }} onClick={(e) => react(r.e, e.currentTarget)}>
                  <span className="drop-shadow-[0_1px_1px_rgba(0,0,0,.5)]">{r.e}</span>
                </button>
              ))}
            </div>
          </>
        )}
        <div ref={list} id="hudchat-panel" role="tabpanel" aria-labelledby={`hudchat-tab-${tab}`} tabIndex={0} className="well scroll-thin m-2 min-h-0 flex-1 space-y-1 overflow-y-auto px-2.5 py-1.5 text-[13px] leading-snug">
          {/* newest first, right under the input */}
          {shown.length > 0 && (
            <ul className="space-y-1">
              {tab === 'chat'
                ? lines.slice().reverse().map((ln, i) => ln.k === 'v'
                  ? <li key={ln.n.id} className={i === 0 ? 'animate-rise' : ''}><VoiceNoteBubble note={ln.n} ink={inks.get(ln.n.u) ?? hashInk(ln.n.u)} /></li>
                  : (
                    <li key={lines.length - i} className={`${i === 0 ? 'animate-rise' : ''} ${petLineClass(ln.m)}`}>
                      <ChatWho m={ln.m} ink={inks.get(ln.m.u) ?? hashInk(ln.m.u)} />
                      <span aria-hidden className="text-frame-text/40"> · </span>
                      <><ChatText text={ct(ln.m)} /><TranslatedTag line={ln.m} /><PetReceipt m={ln.m} /></>
                    </li>
                  ))
                : log.slice().reverse().map((l, i) => (
                    <li key={log.length - i} className={`flex gap-1.5 ${kindColor[l.kind] ?? ''}`}>
                      {kindGlyph[l.kind] && <span aria-hidden className="shrink-0 opacity-80">{kindGlyph[l.kind]}</span>}
                      <span>{l.text}</span>
                    </li>
                  ))}
            </ul>
          )}
          {!shown.length && <div className="py-2 text-center font-display text-[14px] text-frame-text/75 italic">{tab === 'chat' ? t('chat.emptyShort') : t('chat.emptyLog')}</div>}
        </div>
      </section>
    </div>
  )
}
