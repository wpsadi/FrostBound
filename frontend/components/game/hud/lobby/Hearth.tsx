'use client'
import { openInviteEmail } from '../../invite/store'
import { RoomCall } from '../../voice/RoomCall'
import { memo, useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { useGame, type ChatMsg } from '@/lib/store'
import { send } from '@/lib/net'
import { sfx, ambient } from '@/lib/audio/sfx'
import type { MemberState } from '@/lib/game/protocol'
import { AvatarPreview } from '@/components/app/AvatarPreview'
import { burst } from '@/components/ui/burst'
import { prefersReducedMotion } from '@/components/ui/a11y'
import { copyText } from '@/components/app/scene/util'
import { sendWave } from '@/components/game/hud/social/shouts'
import { BusyFace } from '@/components/ui/BusyButton'
import { chatText, useShowOriginal } from '@/lib/chatTranslate'
import { useLang, useT } from '@/lib/i18n/client'
import { TranslatedTag } from '@/components/game/hud/chat/ChatTranslation'
import h from './hearth.module.css'

export const MAX_SEATS = 6
const EMOTES = ['👋', '😂', '❤️', '☕', '🎄', '❄️'] as const
const LOG = '🪵'
const EMOTE_MS = 3200
const BUBBLE_MS = 6000
const EMPTY_CHAT: ChatMsg[] = []

const hash = (s: string) => { let x = 2166136261; for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619); return x >>> 0 }
/** seat order: the middle of the rug first, then outward — friends gather close to the fire */
const SEAT_ORDER = [2, 3, 1, 4, 0, 5]

/** send an emote and show it on my own chibi (the server doesn't echo emotes back to the sender) */
function emoteLocally(emoji: string) {
  send({ t: 'emote', emoji })
  const g = useGame.getState()
  const me = g.room?.you.username
  if (me) useGame.setState({ emotes: { ...g.emotes, [me]: { emoji, at: Date.now() } } })
}

function crackle(n = 3) {
  for (let i = 0; i < n; i++) setTimeout(() => sfx.play('tick', { volume: 0.25 + Math.random() * 0.2, pitch: 0.45 + Math.random() * 0.3 }), 80 + i * (90 + Math.random() * 140))
}

/**
 * The fireside waiting room: every friend in the room is a chibi on a cushion around a crackling hearth.
 * Sitting = waiting (sipping cocoa, humming, toasting a marshmallow, or dozing under a blanket if away);
 * lighting your lantern makes your chibi stand up and stretch. New arrivals come in from the snow through
 * the door (jingle + gust). Anyone can toss a log on the fire (an emote everyone sees) and the flames grow;
 * when every lantern is lit, the hearth roars.
 */
export function Hearth({ members, ready, me, mood, errorSeq }: {
  members: MemberState[]; ready: Record<string, boolean>; me: string; mood: 'light' | 'dark'; errorSeq: number
}) {
  const t = useT()
  // ── my lantern (optimistic) ──
  const serverMine = !!ready[me]
  const [pending, setPending] = useState<boolean | null>(null)
  const mine = pending ?? serverMine
  useEffect(() => { if (pending !== null && pending === serverMine) setPending(null) }, [serverMine, pending])
  useEffect(() => { setPending(null) }, [errorSeq])
  useEffect(() => {
    if (pending === null) return
    const t = setTimeout(() => setPending(null), 5000)
    return () => clearTimeout(t)
  }, [pending])
  const toggle = () => {
    const next = !mine
    setPending(next) // optimistic: the lantern lights instantly
    sfx.play(next ? 'chime' : 'close', { volume: 0.7 })
    send({ t: 'ready', ready: next })
  }
  const isLit = (m: MemberState) => (m.username === me ? mine : !!ready[m.username])
  const litCount = members.filter(isLit).length
  const allLit = members.length > 0 && litCount === members.length

  // ── arrivals: new friends (or friends back online) come in from the snow ──
  const seen = useRef<Map<string, boolean> | null>(null)
  const [arrivals, setArrivals] = useState<Record<string, number>>({})
  const [doorAt, setDoorAt] = useState(0)
  useEffect(() => {
    const prev = seen.current
    seen.current = new Map(members.map((m) => [m.username, m.online]))
    if (!prev) return
    const fresh = members.filter((m) => m.online && m.username !== me && prev.get(m.username) !== true)
    if (!fresh.length) return
    const now = Date.now()
    setArrivals((a) => { const n = { ...a }; for (const m of fresh) n[m.username] = now; return n })
    setDoorAt(now)
    // the door's sleigh bells, then a gust of winter air
    sfx.play('bell', { volume: 0.32, pitch: 2.3 })
    setTimeout(() => sfx.play('bell', { volume: 0.24, pitch: 2.8 }), 130)
    setTimeout(() => sfx.play('bell', { volume: 0.18, pitch: 2.5 }), 260)
    ambient.event('gust')
  }, [members, me])
  useEffect(() => {
    if (!doorAt) return
    const t = setTimeout(() => setArrivals({}), 2600)
    return () => clearTimeout(t)
  }, [doorAt])

  // ── the fire: lanterns lit + logs tossed by anyone ──
  const [logs, setLogs] = useState(0)
  const [logBy, setLogBy] = useState<string | null>(null)
  const emotes = useGame((st) => st.emotes)
  const logSeen = useRef(Date.now())
  const fireRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let newest = logSeen.current, n = 0, by: string | null = null
    for (const [u, e] of Object.entries(emotes)) if (e.emoji === LOG && e.at > logSeen.current) { n++; by = u; newest = Math.max(newest, e.at) }
    if (!n) return
    logSeen.current = newest
    setLogs((l) => Math.min(4, l + n))
    setLogBy(by)
    sfx.play('whoosh', { volume: 0.3, pitch: 0.6 }); crackle(4)
    burst(fireRef.current, { glyphs: ['✦', '•', '✧'], count: 10, spread: 50, size: 11 })
  }, [emotes])
  useEffect(() => {
    if (!logs) return
    const t = setTimeout(() => setLogs((l) => Math.max(0, l - 1)), 9000)
    return () => clearTimeout(t)
  }, [logs])
  useEffect(() => {
    if (!logBy) return
    const t = setTimeout(() => setLogBy(null), 3500)
    return () => clearTimeout(t)
  }, [logBy])

  // everyone ready → roar (once per transition)
  const wasAll = useRef(allLit)
  useEffect(() => {
    if (allLit && !wasAll.current && members.length > 1) {
      sfx.play('whoosh', { volume: 0.55, pitch: 0.5 }); crackle(6)
      setTimeout(() => sfx.cheer('small', { volume: 0.5 }), 250)
      burst(fireRef.current, { glyphs: ['✦', '❄', '✧', '★'], count: 16, spread: 90, size: 15 })
    }
    wasAll.current = allLit
  }, [allLit, members.length])

  // gentle crackle every so often while the room waits
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>
    const loop = () => { t = setTimeout(() => { if (!document.hidden) crackle(1 + Math.floor(Math.random() * 2)); loop() }, 3500 + Math.random() * 5000) }
    loop()
    return () => clearTimeout(t)
  }, [])

  const heat = Math.min(1.7, (allLit ? 1.25 : 0.45 + 0.6 * (members.length ? litCount / members.length : 0)) + logs * 0.13)
  // members fill the middle seats first: member k sits in visual column SEAT_ORDER[k]
  const byCol: (MemberState | undefined)[] = Array.from({ length: MAX_SEATS }, () => undefined)
  members.slice(0, MAX_SEATS).forEach((m, k) => { byCol[SEAT_ORDER[k]!] = m })

  const invite = async () => {
    const ok = await copyText(`${location.origin}/room/${useGame.getState().room?.code ?? ''}`)
    sfx.play(ok ? 'coin' : 'fail')
    if (ok) useGame.getState().toast(t('room.inviteToast'), 'good')
    openInviteEmail(useGame.getState().room?.code, ok)
  }

  return (
    <section className="frame flex flex-col gap-3 p-4 sm:p-5 lg:col-start-2 lg:row-span-2 lg:row-start-1 phone-l:col-start-3 phone-l:row-span-2 phone-l:row-start-1 phone-l:min-h-0 phone-l:overflow-hidden phone-l:gap-1.5 phone-l:p-2">
      <div className="flex flex-wrap items-end justify-between gap-3 phone-l:flex-nowrap phone-l:items-center phone-l:gap-1.5 phone-l:pr-9">
        <div className="min-w-0">
          <h2 className="font-display text-3xl font-normal phone-l:truncate phone-l:text-[1.1rem] phone-l:leading-tight">{t('room.byHearth')}</h2>
          <p className="text-sm opacity-75 phone-l:truncate phone-l:text-[10px]">{t('room.lightWhenReady', { lit: litCount, total: members.length })}</p>
        </div>
        <button onClick={toggle} aria-pressed={mine} className={`${mine ? 'chip' : 'btn-primary'} px-5 py-2.5 text-base font-bold phone-l:min-h-10 phone-l:shrink-0 phone-l:px-2.5 phone-l:py-1.5 phone-l:text-xs phone-l:leading-tight`}>
          {/* optimistic: the face flips instantly; the little globe only shows if the server is slow to agree */}
          <BusyFace busy={pending !== null}>{mine ? <span>{t('room.lanternLit')}<span className="phone-l:hidden"> {t('room.tapToSnuff')}</span></span> : t('room.lightMyLantern')}</BusyFace>
        </button>
      </div>
      <RoomCall className="rounded-xl bg-black/10 p-2 phone-l:p-1.5" />

      <div className={h.scene} data-mood={mood} data-roar={allLit && members.length > 1} style={{ '--heat': heat } as CSSProperties}>
        <div className={h.wall} aria-hidden />
        <div className={h.light} aria-hidden />
        <Door at={doorAt} />
        <div className={h.window} aria-hidden><span className={h.snowfall} /><span className={h.frost} /></div>
        <div className={h.hearth} aria-hidden>
          <div className={h.arch}>
            <div className={h.firebox} ref={fireRef}>
              <div className={h.flames}>
                {[[10, 36, 62, 1.1], [30, 40, 92, 0.8], [52, 38, 74, 0.95], [68, 26, 52, 1.3], [40, 22, 46, 0.7]].map(([x, w, ht, d], i) => (
                  <span key={i} className={h.flame} style={{ '--x': x, '--w': w, '--h': ht, '--d': d, '--i': i } as CSSProperties} />
                ))}
              </div>
              <div className={h.logs}>
                <span className={h.log} /><span className={h.log} />
                {Array.from({ length: logs }, (_, k) => <span key={k} className={h.log} style={{ '--k': k + 1 } as CSSProperties} />)}
              </div>
              {Array.from({ length: 9 }, (_, i) => (
                <span key={i} className={h.spark} style={{ '--x': 20 + ((i * 37) % 60), '--d': 1.6 + (i % 3) * 0.5, '--i': i, '--dx': ((i * 53) % 40) - 20 } as CSSProperties} />
              ))}
            </div>
          </div>
          <div className={h.mantel}>
            <span className={h.garland} />
            <div className={h.stockings}>
              {byCol.map((m, col) => m
                ? <span key={col} className={h.stocking} style={{ '--sock': m.avatar.accent, animationDelay: `${-col * 0.6}s` } as CSSProperties} title={t('room.stockingOf', { name: m.username })}><i>{m.username.slice(0, 1).toUpperCase()}</i></span>
                : <span key={col} className={h.hook} />)}
            </div>
          </div>
        </div>
        <div className={h.rug} aria-hidden />
        {allLit && members.length > 1 && <p className={h.roarBanner} role="status">{t('room.hearthRoars')}</p>}
        {logBy && !allLit && <p className={h.roarBanner} role="status">{logBy === me ? t('room.youTossedLog', { log: LOG }) : t('room.nameTossedLog', { name: logBy, log: LOG })}</p>}
        <ul className={h.seats} aria-label={t('room.friendsByFire')}>
          {byCol.map((m, col) => {
            const off = Math.abs(col - 2.5) - 0.5
            return m ? (
              <Seat key={m.username} m={m} col={col} off={off} lit={isLit(m)} isMe={m.username === me}
                arrivedAt={arrivals[m.username]} onToggle={toggle} />
            ) : (
              <li key={`empty-${col}`} className="contents">
                <button onClick={() => void invite()} className={`${h.seat} ${h.empty}`} style={{ '--off': off } as CSSProperties} title={t('room.copyInviteTitle')} aria-label={t('room.emptyCushion')}>
                  <span className={h.figure} aria-hidden><EmptyCushion /></span>
                  <span className={h.name}>{t('room.aFriend')}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>

      <Fireside me={me} />
    </section>
  )
}

/** an empty seat: a plump cushion with a dotted, gently breathing chibi outline and a "+" badge (inline SVG,
 *  so it never depends on a font having the glyph — the old fullwidth ＋ rendered as tofu) */
function EmptyCushion() {
  return (
    <svg className={h.ghost} viewBox="0 0 64 72" fill="none" aria-hidden focusable="false">
      <ellipse cx="32" cy="64" rx="26" ry="6.5" className={h.ghostCushion} />
      <ellipse cx="32" cy="62" rx="20" ry="3" className={h.ghostCushionHi} />
      <g className={h.ghostBody} strokeWidth="2.2" strokeDasharray="3.2 3.4" strokeLinecap="round">
        <circle cx="32" cy="24" r="13" />
        <path d="M15 60 C15 44 21 39 32 39 C43 39 49 44 49 60" />
      </g>
      <g className={h.ghostBadge}>
        <circle cx="50" cy="13" r="8.5" />
        <path d="M50 8.6 V17.4 M45.6 13 H54.4" strokeWidth="2.4" strokeLinecap="round" />
      </g>
    </svg>
  )
}

function Door({ at }: { at: number }) {
  return (
    <>
      <div key={at} className={`${h.door} ${at ? h.doorOpen : ''}`} aria-hidden>
        <span className={h.leaf}><span className={h.bells}>🔔</span></span>
      </div>
      {at > 0 && !prefersReducedMotion() && (
        <div key={`g${at}`} className={h.gust} aria-hidden>
          {Array.from({ length: 10 }, (_, i) => (
            <i key={i} style={{ '--i': i, '--y': (i * 17) % 60, '--dx': 50 + ((i * 41) % 90), '--dy': -10 + ((i * 23) % 40) } as CSSProperties}>{i % 2 ? '❄' : '•'}</i>
          ))}
        </div>
      )}
    </>
  )
}

const PROPS = ['cocoa', 'hum', 'toast'] as const

const Seat = memo(function Seat({ m, col, off, lit, isMe, arrivedAt, onToggle }: {
  m: MemberState; col: number; off: number; lit: boolean; isMe: boolean; arrivedAt?: number; onToggle: () => void
}) {
  const t = useT()
  const emote = useGame((st) => st.emotes[m.username])
  const bubble = useGame((st) => st.bubbles[m.username])
  const ref = useRef<HTMLButtonElement>(null)
  const seed = hash(m.username)
  const prop = PROPS[seed % PROPS.length]!

  // emote over the head (fresh ones only)
  const [emo, setEmo] = useState<{ emoji: string; at: number } | null>(null)
  useEffect(() => {
    if (!emote || Date.now() - emote.at > 4000) return
    setEmo(emote)
    if (!isMe) sfx.play('pop', { volume: 0.35, pitch: 1.25 })
    const t = setTimeout(() => setEmo(null), EMOTE_MS)
    return () => clearTimeout(t)
  }, [emote, isMe])
  // chat line as a speech bubble
  const [say, setSay] = useState<string | null>(null)
  useEffect(() => {
    if (!bubble || Date.now() - bubble.at > BUBBLE_MS) return
    setSay(bubble.text)
    const t = setTimeout(() => setSay(null), BUBBLE_MS)
    return () => clearTimeout(t)
  }, [bubble])

  // lighting the lantern → stand up and stretch
  const [stretchKey, setStretchKey] = useState(0)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    if (!lit) return
    setStretchKey((k) => k + 1)
    if (!isMe) sfx.play('chime', { volume: 0.3, pitch: 1.15 })
    burst(ref.current?.querySelector(`.${h.lamp}`), { glyphs: ['✦', '✧', '•'], count: 7, spread: 30, size: 11 })
  }, [lit, isMe])

  const [hop, setHop] = useState<number | undefined>(undefined)
  const poke = () => {
    if (isMe) { onToggle(); return }
    setHop(Date.now())
    sfx.play('pop', { volume: 0.5, pitch: 1.4 })
    sendWave(m.username)
  }

  const status = !m.online ? t('room.status.away') : lit ? t('room.status.ready') : isMe ? t('room.status.tapToLight') : t('room.status.warming')
  const label = isMe
    ? (lit ? t('room.seat.meLit') : t('room.seat.me'))
    : t(lit ? (m.online ? 'room.seat.ready' : 'room.seat.readyAway') : (m.online ? 'room.seat.notReady' : 'room.seat.notReadyAway'), { name: m.isHost ? t('room.seat.hostName', { name: m.username }) : m.username })
  const style = { '--off': off, '--trim': m.avatar.accent, '--side': col < 3 ? 1 : -1, '--seed': (seed % 40) / 10, '--from': col < 3 ? -60 - col * 30 : -150 - col * 30 } as CSSProperties
  const cls = `${h.seat} ${col === 0 ? h.edgeL : col === MAX_SEATS - 1 ? h.edgeR : ''} ${lit ? h.lit : ''} ${!m.online ? h.away : ''} ${isMe ? h.me : ''}`

  return (
    <li className="contents">
      <button ref={ref} onClick={poke} className={cls} style={style} aria-pressed={isMe ? lit : undefined} aria-label={label} data-fb-tag={m.username}>
        <span className={`${h.figure} ${arrivedAt ? h.arrive : ''}`} key={arrivedAt ?? 0}>
          {say && <span className={h.bubble} aria-hidden>{say}</span>}
          {emo && !say && <span key={emo.at} className={h.emote} aria-hidden>{emo.emoji}</span>}
          <span className={h.cushion} aria-hidden />
          <span className={`${h.pose} ${lit ? h.stand : h.sit}`} aria-hidden>
            <span key={stretchKey} className={`${h.idle} ${stretchKey ? h.stretch : ''}`} style={{ display: 'block' }}>
              <AvatarPreview look={m.avatar} size={74} hopKey={hop} />
            </span>
            {!m.online
              ? <><span className={h.blanket} /><span className={`${h.prop} ${h.zzz}`}><i>z</i><i>Z</i></span></>
              : <span className={`${h.prop} ${h[prop]}`}>{prop === 'cocoa' ? '☕' : prop === 'hum' ? <><i>♪</i><i>♫</i></> : null}</span>}
          </span>
          <span className={h.lamp} aria-hidden />
          {arrivedAt && (
            <span className={h.shake} aria-hidden>
              {[20, 45, 70].map((x, i) => <i key={i} style={{ '--x': x, '--dx': (i - 1) * 14 } as CSSProperties}>❄</i>)}
            </span>
          )}
        </span>
        <span className={h.name}>{m.isHost && <span aria-hidden>👑 </span>}{isMe ? t('room.you') : m.username}</span>
        <span className={`${h.status} ${!lit && m.online && !isMe ? h.pip : ''}`} aria-hidden>{status}</span>
      </button>
    </li>
  )
})

/** quick emotes, a log for the fire, the last few lines of chat and a little input */
function Fireside({ me }: { me: string }) {
  const t = useT()
  const chat = useGame((st) => st.chat) ?? EMPTY_CHAT
  const { lang } = useLang()
  const showOriginal = useShowOriginal()
  const [text, setText] = useState('')
  const last = useRef(0)
  const throttled = () => {
    const now = Date.now()
    if (now - last.current < 450) return true
    last.current = now
    return false
  }
  const emote = (emoji: string, el: HTMLElement) => {
    if (throttled()) return
    sfx.play('pop', { volume: 0.6 })
    burst(el, { glyphs: [emoji, '✦'], count: 6, spread: 30, size: 14 })
    emoteLocally(emoji)
  }
  const tossLog = (el: HTMLElement) => {
    if (throttled()) return
    burst(el, { glyphs: ['✦', '•'], count: 6, spread: 26, size: 10 })
    emoteLocally(LOG) // the Hearth hears it in the store and flares the fire (for everyone)
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const line = text.trim()
    if (!line) return
    send({ t: 'chat', text: line })
    sfx.play('pop', { volume: 0.6 })
    setText('')
  }
  const lines = chat.slice(-3)

  return (
    <div className="flex flex-col gap-2 phone-l:gap-1">
      <div className="flex flex-wrap items-center gap-1.5 phone-l:flex-nowrap phone-l:gap-1" role="group" aria-label={t('room.quickEmotes')}>
        {EMOTES.map((e) => (
          <button key={e} type="button" className={h.emoteBtn} onClick={(ev) => emote(e, ev.currentTarget)} aria-label={t('room.emoteAria', { emoji: e })} title={t('room.emoteTitle')}>{e}</button>
        ))}
        <button type="button" onClick={(ev) => tossLog(ev.currentTarget)} className="chip ml-auto px-3 py-1.5 text-sm font-bold phone-l:ml-0 phone-l:min-h-8 phone-l:min-w-0 phone-l:flex-1 phone-l:truncate phone-l:px-2 phone-l:py-1 phone-l:text-[11px]" title={t('room.tossLogTitle')}>
          {LOG} {t('room.tossLog')}
        </button>
      </div>
      {lines.length > 0 && (
        <ol className="flex flex-col gap-0.5 text-sm phone-l:hidden" aria-label={t('room.hearthChat')} aria-live="polite">
          {lines.map((l) => (
            <li key={`${l.at}-${l.u}`} className={h.chatLine}><b className={l.u === me ? 'text-glow' : ''}>{l.u === me ? t('room.you') : l.u}:</b> <span className="opacity-85">{chatText(l, lang, showOriginal)}</span><TranslatedTag line={l} /></li>
          ))}
        </ol>
      )}
      <form onSubmit={submit} className="flex gap-1.5">
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={280} className={h.chatInput}
          placeholder={t('room.chatPlaceholder')} aria-label={t('room.chatAria')} enterKeyHint="send" autoComplete="off" />
        <button type="submit" disabled={!text.trim()} className="btn-primary px-4 text-sm phone-l:min-h-[34px] phone-l:px-3 phone-l:text-xs">{t('room.say')}</button>
      </form>
    </div>
  )
}
