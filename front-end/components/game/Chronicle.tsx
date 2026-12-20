'use client'
/**
 * The keepsake storybook: a printable, shareable little book of the friends' five days.
 *   cover (title, the decorated tree, the friends, "5 days · N stations · M snowballs")
 *   → prologue → one illustrated page per day (narrator's chapter, who lit which station, the bonfire vote,
 *     the clue, funny margin notes) → epilogue → the tally (numbers + superlatives) → the ornaments
 *   → the cast you met → the narrator's closing line & "The End".
 * Data: members get the chronicle + snapshot; anyone else falls back to the (proposed) public
 * /api/rooms/:code/storybook — see chronicle/model.ts. "Save as PDF" prints an A5 booklet (ChronicleStyles).
 */
import { useEffect, useMemo, useState } from 'react'
import { api, ApiError } from '@/lib/api'
import { apiUrl } from '@/lib/endpoint'
import { sfx } from '@/lib/audio/sfx'
import { GarlandRule } from '@/components/ui/Panel'
import { IconBook } from '@/components/ui/icons'
import { Portrait } from '@/components/game/hud/story/Portrait'
import { NameLink } from '@/components/game/hud/story/NameCards'
import { StoryStyles } from '@/components/game/hud/story/StoryStyles'
import { buildCast, playerLook } from '@/components/game/hud/story/cast'
import { computeKeepsakes, hangingOrder, type PlayerKeepsake } from '@/components/game/keepsakes/awards'
import { loadDeeds } from '@/components/game/keepsakes/deeds'
import { KeepsakeTree, SLOTS, type HangItem } from '@/components/game/keepsakes/KeepsakeTree'
import { KeepsakeStyles } from '@/components/game/keepsakes/KeepsakeStyles'
import { OrnamentBauble } from '@/components/game/keepsakes/Ornament'
import { copyText, shareText } from '@/components/game/keepsakes/share'
import { ChronicleStyles } from '@/components/game/chronicle/ChronicleStyles'
import { useT } from '@/lib/i18n/client'
import type { DictKey, TFn } from '@/lib/i18n/dict'
import { Plate } from '@/components/game/chronicle/Plate'
import { ShareButton } from '@/components/game/chronicle/ShareButton'
import {
  awardRoomFrom, buildBook, closingLine, coverStatsLine, dayWord, memberToStorybook, nameList, nthTry,
  type Book, type BookDay, type ChronicleData, type PublicStorybook, type Snap,
} from '@/components/game/chronicle/model'

type Loaded = { kind: 'member'; p: PublicStorybook; snap: Snap | null } | { kind: 'public'; p: PublicStorybook }

const AMBIENCES = new Set(['morning', 'afternoon', 'dusk', 'night', 'blizzard', 'aurora', 'fog'])
const ZONES = new Set(['cottage', 'market', 'forest', 'lake', 'tower', 'hall'])
const ambienceCaption = (t: TFn, a: string) => (AMBIENCES.has(a) ? t(`chronicle.ambience.${a}` as DictKey) : '')
const zoneName = (t: TFn, z: string) => (ZONES.has(z) ? t(`chronicle.zone.${z}` as DictKey) : '')

async function fetchPublic(code: string): Promise<PublicStorybook | null> {
  try {
    const res = await fetch(apiUrl(`/api/rooms/${code}/storybook`), { credentials: 'omit' })
    if (!res.ok) return null
    const p = (await res.json()) as PublicStorybook
    return p && Array.isArray(p.members) && Array.isArray(p.days) ? p : null
  } catch {
    return null
  }
}

export function Chronicle({ code }: { code: string }) {
  const [data, setData] = useState<Loaded | null>(null)
  const [err, setErr] = useState<{ msg: string; locked: boolean } | null>(null)
  const [copied, setCopied] = useState<'idle' | 'ok' | 'fail'>('idle')
  const t = useT()

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const [d, snap] = await Promise.all([
          api<ChronicleData>(`/rooms/${code}/chronicle`),
          api<Snap>(`/rooms/${code}`).catch(() => null), // optional: deeds, votes, stations
        ])
        if (alive) setData({ kind: 'member', p: memberToStorybook(code, d, snap), snap })
      } catch (e) {
        const status = e instanceof ApiError ? e.status : 0
        if (status === 401 || status === 403) {
          const p = await fetchPublic(code)
          if (!alive) return
          if (p) { setData({ kind: 'public', p }); return }
          setErr({ msg: '', locked: true })
          return
        }
        if (alive) setErr({ msg: e instanceof Error ? e.message : '', locked: false })
      }
    })()
    return () => { alive = false }
  }, [code])

  const book = useMemo<Book | null>(() => (data ? buildBook(data.p, t) : null), [data, t])
  const snap = data?.kind === 'member' ? data.snap : null

  // dress the page in the tale's theme (cosy / spooky) while it is open
  const mood = book?.mood
  useEffect(() => {
    if (!mood) return
    const el = document.documentElement
    const prev = el.dataset.theme
    el.dataset.theme = mood
    return () => { if (prev) el.dataset.theme = prev; else delete el.dataset.theme }
  }, [mood])

  const keepsakes = useMemo<PlayerKeepsake[]>(() => {
    if (!data) return []
    if (data.kind === 'member') return data.snap?.way ? computeKeepsakes(data.snap, loadDeeds(code), t) : []
    return computeKeepsakes(awardRoomFrom(data.p, t), null, t)
  }, [data, code, t])
  const treeItems = useMemo(
    () => hangingOrder(keepsakes).slice(0, SLOTS.length).map((h, i) => ({ key: `${h.username}:${h.orn.id}:${i}`, orn: h.orn, username: h.username, player: h.player })),
    [keepsakes],
  )
  const cast = useMemo(() => (snap?.way ? buildCast(snap.way, snap.members, snap.you) : null), [snap])

  if (err) return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center">
      <div className="medallion size-20 text-4xl">{err.locked ? '🔒' : '🌨️'}</div>
      <p className="paper max-w-md px-5 py-4 font-display text-lg">
        {err.msg || t(err.locked ? 'chronicle.lockedMsg' : 'chronicle.openFailed')}
        {err.locked && <span className="mt-2 block text-base opacity-75">{t('chronicle.signInHint')}</span>}
      </p>
      <a href={err.locked ? `/?next=${encodeURIComponent(`/room/${code}/chronicle`)}` : `/room/${code}`} className="chip px-4 py-2 text-sm font-bold">
        {err.locked ? t('chronicle.signIn') : t('chronicle.backToVillage')}
      </a>
    </main>
  )
  if (!book || !data) return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-3 p-10 text-center">
      <span className="animate-float text-candle"><IconBook size={44} /></span>
      <p className="font-display text-xl text-frame-text/80 italic">{t('chronicle.dusting')}</p>
    </main>
  )

  const isMember = data.kind === 'member'
  const me = snap?.you?.username ?? null
  const names = book.members.map((m) => m.username)
  const spooky = book.mood === 'spooky'
  const dateStr = new Date(book.createdAt ?? Date.now()).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
  const statsLine = coverStatsLine(book.totals, t)

  const onCopy = async () => {
    const text = shareText({
      title: book.title, win: book.result ? book.result.win : null, meterName: book.meterName, meter: book.meter, tokenName: book.tokenName, tokens: book.tokens,
      keepsakes, quote: book.epilogue ?? book.result?.text ?? book.hook,
    })
    const ok = await copyText(keepsakes.length ? text : `${text}\n${nameList(names)}`)
    setCopied(ok ? 'ok' : 'fail')
    sfx.play(ok ? 'success' : 'fail')
    setTimeout(() => setCopied('idle'), 2400)
  }

  return (
    <main
      className="cb-root relative min-h-svh overflow-x-clip px-3 py-5 sm:px-4 sm:py-10 phone-l:py-3"
      data-mood={book.mood}
      style={{ background: `radial-gradient(circle at 50% 0%, ${book.palette.sky}66, ${spooky ? '#05060d' : '#170c10'} 72%)` }}
    >
      <KeepsakeStyles />
      <StoryStyles />
      {/* last, so its print rules (tinted A5 paper, folios) win over the keepsake defaults */}
      <ChronicleStyles />
      <Snowfall spooky={spooky} />

      {/* toolbar */}
      <nav className="cb-toolbar cb-noprint mx-auto mb-5 flex max-w-3xl flex-wrap items-center justify-center gap-2 phone-l:mb-3" aria-label={t('chronicle.actions')}>
        {isMember && <a href={`/room/${code}`} onClick={() => sfx.play('close')} className="chip px-3 py-1.5 text-sm font-bold">{t('chronicle.village')}</a>}
        <button type="button" onClick={() => { sfx.play('paper'); window.print() }} className="chip px-3 py-1.5 text-sm font-bold">{t('chronicle.print')}</button>
        {isMember && (
          <button type="button" onClick={onCopy} className="chip px-3 py-1.5 text-sm font-bold" aria-live="polite">
            {copied === 'ok' ? t('chronicle.copied') : copied === 'fail' ? t('chronicle.copyFail') : t('chronicle.copyCard')}
          </button>
        )}
        <ShareButton
          mood={book.mood}
          title={t('chronicle.shareTitle', { title: book.title })}
          text={t('chronicle.shareText', { title: book.title, names: nameList(names), stats: statsLine })}
        />
      </nav>

      <article className="cb-book relative z-10 mx-auto max-w-3xl px-5 sm:px-14 phone-l:px-8">
        <Cover book={book} treeItems={treeItems} dateStr={dateStr} statsLine={statsLine} me={me} />

        {book.prologue && (
          <section className="cb-page cb-rise">
            <Flourish />
            <h2 className="cb-h2 mt-2">{t('chronicle.prologue')}</h2>
            <p className="cb-prose mx-auto mt-5 max-w-xl">{book.prologue}</p>
            <p className="mt-6 text-center font-display text-base italic opacity-75">{book.hook}</p>
          </section>
        )}

        {book.days.map((d) => <DayPage key={d.day} d={d} mood={book.mood} />)}
        {!book.days.length && <p className="cb-page text-center font-display text-lg italic opacity-70">{t('chronicle.noChapters')}</p>}

        {book.epilogue && (
          <section className="cb-page">
            <Flourish />
            <h2 className="cb-h2 mt-2">{t('chronicle.epilogue')}</h2>
            <p className="cb-prose mx-auto mt-5 max-w-xl">{book.epilogue}</p>
          </section>
        )}

        <TallyPage book={book} />

        {keepsakes.length > 0 && (
          <section className="cb-page">
            <Flourish />
            <h2 className="cb-h2 mt-2">{t('chronicle.ornaments')}</h2>
            <p className="mt-1 text-center font-display italic opacity-70">{t('chronicle.ornamentsSub')}</p>
            <div className="mt-6 grid gap-4 sm:grid-cols-2 phone-l:grid-cols-2">
              {keepsakes.map((k) => (
                <div key={k.username} className="cb-orn-card" data-me={k.username === me}>
                  <div className="flex items-center gap-2.5">
                    <Portrait look={playerLook(k.username, k.avatar)} size={40} ring={false} />
                    <div className="min-w-0">
                      <p className="truncate font-display text-xl leading-tight">{k.username}{k.username === me ? <span className="text-sm opacity-60"> {t('social.youParen')}</span> : ''}</p>
                      {k.roleName && <p className="truncate text-xs opacity-65">{k.roleEmoji} {k.roleName}</p>}
                    </div>
                  </div>
                  <ul className="mt-3 flex flex-col gap-2">
                    {k.ornaments.map((o) => (
                      <li key={o.id} className="flex items-center gap-3">
                        <OrnamentBauble orn={o} size={40} className="ks-swing shrink-0" />
                        <span className="min-w-0">
                          <b className="block font-display text-[17px] leading-tight">{o.title}</b>
                          <span className="block text-xs opacity-70">{o.line}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 border-t border-dashed border-current/20 pt-2 font-display text-[15px] italic opacity-85">{k.thankYou}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {cast && (cast.npcs.length > 0 || cast.minor.length > 0) && (
          <section className="cb-page">
            <Flourish />
            <h2 className="cb-h2 mt-2">{t('chronicle.castYouMet')}</h2>
            <ul className="mt-6 grid gap-x-6 gap-y-4 sm:grid-cols-2 phone-l:grid-cols-2">
              {[...cast.npcs, ...cast.minor].map((e) => (
                <li key={e.key} className="flex items-start gap-3 break-inside-avoid">
                  <Portrait look={e.look} size={54} />
                  <div className="min-w-0 pt-0.5">
                    <NameLink entry={e} className="fbs-name font-display text-lg leading-tight">{e.name}</NameLink>
                    <p className="text-xs font-bold opacity-60">{e.kind === 'npc' ? [e.title, e.place].filter(Boolean).join(' · ') : t('story.mentionedInTale')}</p>
                    <p className="mt-0.5 text-sm leading-snug opacity-85">{e.kind === 'npc' ? e.bio ?? e.wants ?? '' : e.who}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <Closing book={book} names={names} dateStr={dateStr} />

        <div className="cb-noprint flex flex-wrap justify-center gap-3 pb-10">
          {isMember
            ? <a href={`/room/${code}`} className="btn-primary inline-flex items-center gap-2 px-6 py-2.5 font-bold">{t('chronicle.backToVillageBtn')}</a>
            : <a href="/" className="btn-primary inline-flex items-center gap-2 px-6 py-2.5 font-bold">{t('chronicle.writeOwn')}</a>}
        </div>
      </article>
    </main>
  )
}

function Flourish() {
  return <div className="cb-flourish" aria-hidden>❦</div>
}

function Snowfall({ spooky }: { spooky: boolean }) {
  // a few slow flakes behind the book (screen only)
  const flakes = useMemo(() => Array.from({ length: 16 }, (_, i) => ({ left: (i * 61) % 100, dur: 14 + ((i * 7) % 11), delay: -((i * 3.7) % 18), size: 8 + ((i * 5) % 9), drift: ((i % 5) - 2) * 18 })), [])
  return (
    <div className="cb-noprint pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden>
      {flakes.map((f, i) => (
        <span key={i} className="ks-flake cb-anim" style={{ left: `${f.left}%`, fontSize: f.size, animationDuration: `${f.dur}s`, animationDelay: `${f.delay}s`, ['--drift' as string]: `${f.drift}px` }}>
          {spooky && i % 4 === 0 ? '✦' : '❄'}
        </span>
      ))}
    </div>
  )
}

function Cover({ book, treeItems, dateStr, statsLine, me }: { book: Book; treeItems: HangItem[]; dateStr: string; statsLine: string; me: string | null }) {
  const finished = !!book.result
  const t = useT()
  return (
    <header className="cb-page cb-cover pt-8">
      <div className="cb-cover-frame">
        <p className="cb-kicker">{book.settingName}</p>
        <h1 className="cb-title mt-3">{book.title}</h1>
        {book.tagline && <p className="mx-auto mt-3 max-w-xl font-display text-lg italic opacity-85">{book.tagline}</p>}
        <div className="phone-l:grid phone-l:grid-cols-[14rem_1fr] phone-l:items-center phone-l:gap-6">
          {treeItems.length > 0 ? (
            <KeepsakeTree items={treeItems} placed={treeItems.length} starLit={finished} instant className="mx-auto mt-6 h-64 sm:h-80 phone-l:h-52" />
          ) : (
            <div className="mx-auto mt-6 flex justify-center"><div className="cb-seal" aria-hidden>{book.mood === 'spooky' ? '☾' : '❄'}</div></div>
          )}
          <div>
            <p className="mt-6 cb-kicker">{book.mood === 'spooky' ? t('chronicle.wintersTaleBy') : t('chronicle.christmasKeptBy')}</p>
            <ul className="mt-3 flex flex-wrap justify-center gap-x-5 gap-y-3">
              {book.members.map((m) => (
                <li key={m.username} className="cb-friend">
                  <Portrait look={playerLook(m.username, m.avatar)} size={52} label={m.username} />
                  <span className="font-display text-lg leading-none">{m.username}{m.username === me ? <span className="text-xs opacity-60"> {t('social.youParen')}</span> : null}</span>
                  {m.role && <span className="text-[11px] opacity-60">{m.roleEmoji} {m.role}</span>}
                </li>
              ))}
            </ul>
            <p className="mt-6"><span className="cb-stats-ribbon">{statsLine}</span></p>
          </div>
        </div>
        <div className="mt-6 flex items-center justify-center gap-4">
          {finished && <div className="cb-seal" title={book.result!.win ? t('chronicle.taleWon') : t('chronicle.taleTold')} aria-hidden>{book.result!.win ? '★' : '❄'}</div>}
          <p className="font-display text-sm italic opacity-65">{dateStr}</p>
        </div>
      </div>
    </header>
  )
}

function DayPage({ d, mood }: { d: BookDay; mood: Book['mood'] }) {
  const done = d.stations.filter((s) => s.status === 'done')
  const failed = d.stations.filter((s) => s.status === 'failed')
  const t = useT()
  const place = d.location || zoneName(t, d.zone)
  const side = d.vote || d.notes.length > 0
  return (
    <section className="cb-page" id={`day-${d.day}`}>
      <div className="cb-dayhead">
        <div>
          <div className="cb-plate"><Plate day={d.day} zone={d.zone} ambience={d.ambience} mood={mood} /></div>
          <p className="cb-plate-cap">{place ? `${place}, ` : ''}{ambienceCaption(t, d.ambience)}</p>
        </div>
        <div className="mt-4 text-center phone-l:mt-0">
          <p className="cb-kicker">{t('story.dayN', { n: dayWord(t, d.day) })}</p>
          <h2 className="cb-h2 mt-1">{d.title}</h2>
        </div>
      </div>

      {d.text
        ? <p className="cb-prose mx-auto mt-6 max-w-xl">{d.text}</p>
        : <p className="mt-6 text-center font-display text-lg italic opacity-60">{t('chronicle.blankPage')}</p>}

      <div className={`mt-7 grid gap-6 ${side ? 'sm:grid-cols-[1fr_15rem] phone-l:grid-cols-[1fr_15rem]' : ''}`}>
        <div>
          {(done.length > 0 || failed.length > 0) && (
            <>
              <h3 className="cb-kicker">{t('chronicle.stationsLit')}</h3>
              <ul className="mt-2 space-y-2 text-[15px]">
                {done.map((s) => (
                  <li key={s.id} className="cb-station" data-status="done">
                    <span className="cb-mark" aria-hidden>✦</span>
                    <span>
                      <b className="font-display text-base">{s.title}</b>
                      <span className="opacity-75"> {t('chronicle.litBy', { names: nameList(s.by) })}{s.attempts > 1 ? t('chronicle.onThe', { try: nthTry(t, s.attempts) }) : ''}</span>
                      {s.submitter && s.by.length > 1 && <span className="block text-xs italic opacity-60">{t('chronicle.finalKey', { name: s.submitter })}</span>}
                    </span>
                  </li>
                ))}
                {failed.map((s) => (
                  <li key={s.id} className="cb-station" data-status="failed">
                    <span className="cb-mark" aria-hidden>❄</span>
                    <span><b className="font-display text-base">{s.title}</b> <span className="opacity-75">{t('chronicle.slippedAway')}</span></span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {d.clue && (
            <p className="pin-note relative mt-5 max-w-lg rotate-[-0.8deg] px-4 pt-4 pb-3 text-sm" style={{ ['--slip' as string]: mood === 'spooky' ? '#efeaff' : '#fff8e3' }}>
              <span className="pin" aria-hidden />🔎 {d.clue}
            </p>
          )}
        </div>
        {side && (
          <aside className="space-y-3">
            {d.vote && (
              <div className="cb-ballot">
                <p className="cb-kicker">{mood === 'spooky' ? t('chronicle.candleVote') : t('chronicle.atBonfire')}</p>
                <p className="mt-1 font-display text-[15px] leading-snug">{d.vote.question}</p>
                <ul className="mt-2 space-y-1.5">
                  {d.vote.tally.map((x) => (
                    <li key={x.label} className="text-xs">
                      <span className={x.chosen ? 'font-bold' : 'opacity-70'}>{x.chosen ? '✓ ' : ''}{x.label}{d.vote!.voters ? ` · ${x.count}` : ''}</span>
                      {d.vote!.voters > 0 && <div className="cb-bar mt-0.5" data-chosen={x.chosen}><i style={{ width: `${(x.count / d.vote!.voters) * 100}%` }} /></div>}
                    </li>
                  ))}
                </ul>
                {d.vote.outcome && <p className="mt-2 font-display text-sm italic opacity-80">{d.vote.outcome}</p>}
              </div>
            )}
            {d.notes.length > 0 && <div className="space-y-2">{d.notes.map((n) => <p key={n} className="cb-note">{n}</p>)}</div>}
          </aside>
        )}
      </div>
    </section>
  )
}

function TallyPage({ book }: { book: Book }) {
  const t = useT()
  const n = book.totals
  const tiles: { n: number | string; label: string; show: boolean }[] = [
    { n: n.stationsTotal ? `${n.stations}/${n.stationsTotal}` : n.stations, label: t('chronicle.tally.stations'), show: true },
    { n: n.snowballs, label: t('chronicle.tally.snowballs'), show: n.snowballs > 0 },
    { n: n.hits, label: t('chronicle.tally.hits'), show: n.hits > 0 },
    { n: n.words, label: t('chronicle.tally.words'), show: n.words > 0 },
    { n: n.npcChats, label: t('chronicle.tally.npcChats'), show: n.npcChats > 0 },
    { n: n.oracle, label: t('chronicle.tally.oracle'), show: n.oracle > 0 },
    { n: n.retries, label: t('chronicle.tally.retries'), show: n.retries > 0 },
    { n: n.decor, label: t('chronicle.tally.decor'), show: n.decor > 0 },
    { n: book.meter, label: book.meterName, show: true },
    { n: book.tokens, label: book.tokenName, show: book.tokens > 0 },
  ]
  return (
    <section className="cb-page">
      <Flourish />
      <h2 className="cb-h2 mt-2">{t('chronicle.theTally')}</h2>
      <p className="mt-1 text-center font-display italic opacity-70">{book.mood === 'spooky' ? t('chronicle.tallySpooky') : t('chronicle.tallyCosy')}</p>
      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4 phone-l:grid-cols-5">
        {tiles.filter((x) => x.show).map((x) => (
          <div key={x.label} className="cb-tile">
            <div className="cb-num">{x.n}</div>
            <div className="mt-1 text-xs font-bold opacity-70">{x.label}</div>
          </div>
        ))}
      </div>
      {book.superlatives.length > 0 && (
        <>
          <h3 className="cb-kicker mt-8 text-center">{t('chronicle.awards')}</h3>
          <ul className="mx-auto mt-2 max-w-xl">
            {book.superlatives.map((s) => (
              <li key={s.label} className="cb-award">
                <span className="cb-award-icon" aria-hidden>{s.icon}</span>
                <span>
                  <b className="font-display text-lg leading-tight">{s.label}</b>{' '}
                  <span className="font-display text-lg leading-tight cb-gild">· {nameList(s.who)}</span>
                  <span className="block text-sm opacity-70">{s.detail}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

function Closing({ book, names, dateStr }: { book: Book; names: string[]; dateStr: string }) {
  const r = book.result
  const t = useT()
  const verdict = !r ? t('chronicle.toBeContinued') : r.win ? (book.mood === 'spooky' ? t('chronicle.nightKept') : t('chronicle.christmasKept')) : (book.mood === 'spooky' ? t('chronicle.loseSpooky') : t('chronicle.loseCosy'))
  return (
    <section className="cb-page text-center">
      <Flourish />
      <div className="mx-auto mt-4 flex justify-center"><div className="cb-seal" aria-hidden>{!r ? '✎' : r.win ? '★' : '❄'}</div></div>
      <h2 className="cb-h2 mt-4">{verdict}</h2>
      {r && !book.epilogue && <p className="cb-prose mx-auto mt-4 max-w-xl text-left">{r.text}</p>}
      {r?.tricksterWas && <p className="mt-3 font-display italic opacity-80">{book.tricksterName ? t('chronicle.mischiefWasAs', { name: r.tricksterWas, role: book.tricksterName }) : t('chronicle.mischiefWas', { name: r.tricksterWas })}</p>}
      {book.rewards.length > 0 && (
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {book.rewards.map((x) => <span key={x} className="tag py-1 pr-3 pl-5 text-xs font-bold">🎁 {x}</span>)}
        </div>
      )}
      <p className="mt-8 text-[11px] font-bold tracking-[0.3em] uppercase opacity-55">{t('chronicle.narratorCloses')}</p>
      <blockquote className="cb-closing mx-auto mt-3 max-w-xl">{closingLine(book, t)}</blockquote>
      <p className="cb-the-end mt-8">{t('chronicle.theEnd')}</p>
      <GarlandRule className="mx-auto mt-6 max-w-xs" />
      <p className="mt-4 font-display text-sm italic opacity-70">{t('chronicle.boundBy', { names: nameList(names), date: dateStr })}</p>
    </section>
  )
}
