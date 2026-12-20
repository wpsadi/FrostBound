'use client'
import { LanguagePicker } from './LanguagePicker'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { api, ApiError } from '@/lib/api'
import type { PublicUser, RoomSummary, AvatarLook, RoomSnapshot } from '@/lib/game/protocol'
import { sfx, useMusic } from '@/lib/audio/lazy'
import { AvatarPreview } from './AvatarPreview'
import { ContinueCard, TaleCard, type Resume, type WayInfo } from './LobbyCards'
import { Wardrobe } from './Wardrobe'
import { TaleDreamOverlay, TaleDreamPill } from './DreamLoader'
import { BusyButton } from '@/components/ui/BusyButton'
import { signOut } from '@/lib/signout'
import { SnowGlobeReveal, type RevealedTale } from './scene/SnowGlobeReveal'
import u from './scene/ui.module.css'
import { useT, rich } from '@/lib/i18n/client'
import { apiWithin, extractCode, setTaleTheme } from './scene/util'

type Opts = { name: string; pace: 'marathon' | 'daily'; trickster: boolean }
type Load = 'loading' | 'ok' | 'error'
type Job = { progress: string[]; elapsed: number; hidden: boolean }

/** A 409 "you're already in room X" → the room to send them to. */
function conflictRoom(e: unknown): string | null {
  if (!(e instanceof ApiError) || e.status !== 409) return null
  const c = e.data?.code
  return typeof c === 'string' ? c : null
}

type IdleWin = Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }
const onIdle = (fn: () => void, timeout: number) => {
  const w = window as IdleWin
  if (w.requestIdleCallback) w.requestIdleCallback(fn, { timeout }); else setTimeout(fn, Math.min(timeout, 800))
}
/** after the next two frames have painted (i.e. whatever we just showed is on screen) */
const afterPaint = (fn: () => void) => requestAnimationFrame(() => requestAnimationFrame(() => fn()))

let warmed = false
/** a Start / Join is under way: only the HUD matters now (see warmGame) */
let leaving = false
/**
 * Fetch + evaluate the room chunks (HUD, then the village + PixiJS) so "Start" / "Join" never wait
 * on JS. Each step is its own idle task: module evaluation is main-thread work and must not land
 * inside a click. Called from idle time in the lobby, or right after the snow globe is on screen.
 * Once the player is on the way to a room, the village + PixiJS steps are skipped: World2D waits
 * for the story book to close anyway, and evaluating Pixi (~0.5–1 s of main thread on slow
 * machines) during the globe or the book only delays both. The room loads them itself, later.
 */
const warmGame = () => {
  if (warmed) return
  warmed = true
  import('@/components/game/GameClient')
    .then(() => new Promise<void>((r) => onIdle(r, 2000)))
    .then(() => (leaving ? undefined : import('@/components/world2d/World2D')))
    .then(() => new Promise<void>((r) => onIdle(r, 3000)))
    .then(() => (leaving ? undefined : import('@/components/world2d/engine')))
    .catch(() => { warmed = false })
}
/** warm while the player browses the lobby (only once the page has settled) */
const warmWhenIdle = () => onIdle(warmGame, 4000)
/** inside a gesture: never import now; let the reaction paint first, then warm the HUD in idle time */
const warmSoon = () => { leaving = true; if (!warmed) afterPaint(() => onIdle(warmGame, 1500)) }

/** tale catalogue (taglines + mood colours for the room cards): fetched once per page load, in idle time */
let waysCache: Promise<Map<number, WayInfo>> | null = null
const loadWays = () => (waysCache ??= apiWithin<WayInfo[]>('/ways', undefined, 10000)
  .then((ws) => new Map(ws.map((w) => [w.id, w])))
  .catch((e) => { waysCache = null; throw e }))

/** resolved server-side by app/(game)/lobby/page.tsx (absent when only localStorage holds the token) */
export type LobbyInitial = { user: PublicUser; roomCode: string | null }

export function LobbyScreen({ initial }: { initial?: LobbyInitial } = {}) {
  const router = useRouter()
  const t = useT()
  const [me, setMe] = useState<PublicUser | null>(initial?.user ?? null)
  const [meState, setMeState] = useState<Load>(initial ? 'ok' : 'loading')
  const [meError, setMeError] = useState('')
  const [resume, setResume] = useState<Resume | null>(initial?.roomCode ? { code: initial.roomCode } : null)
  const [going, setGoing] = useState(false)
  const [ways, setWays] = useState<Map<number, WayInfo>>(new Map())
  const [rooms, setRooms] = useState<RoomSummary[]>([])
  const [roomsState, setRoomsState] = useState<Load>('loading')
  const [roomsError, setRoomsError] = useState('')
  const [view, setView] = useState<'village' | 'look'>('village')
  const [opts, setOpts] = useState<Opts>({ name: '', pace: 'marathon', trickster: true })
  const [reveal, setReveal] = useState<{ tale: RevealedTale | null; error: string | null } | null>(null)
  const [code, setCode] = useState('')
  const [joining, setJoining] = useState<string | null>(null)
  const [joinError, setJoinError] = useState<{ text: string; k: number } | null>(null)
  const [dreamOpen, setDreamOpen] = useState(false)
  const [aiPrompt, setAiPrompt] = useState('')
  const [dreamBusy, setDreamBusy] = useState(false)
  const [dreamError, setDreamError] = useState<string | null>(null)
  const [job, setJob] = useState<Job | null>(null)
  const [banner, setBanner] = useState<string | null>(null)
  const alive = useRef(true)
  useMusic('lobby', 'fire')

  useEffect(() => {
    alive.current = true
    setTaleTheme('cosy')
    return () => { alive.current = false }
  }, [])

  // ---------- already in a room: a "Continue your tale" card instead of a surprise redirect ----------
  const showResume = useCallback((code: string) => {
    setResume((cur) => (cur?.code === code ? cur : { code }))
    router.prefetch(`/room/${code}`)
    warmWhenIdle()
    apiWithin<RoomSnapshot>(`/rooms/${code}`, undefined, 8000)
      .then((snap) => {
        if (!alive.current) return
        const way = (snap.way ?? {}) as { title?: string; tagline?: string; theme?: 'light' | 'dark' }
        setResume({ code, name: snap.name, title: way.title, tagline: way.tagline, theme: way.theme, status: snap.status, day: snap.day, phase: snap.phase, members: snap.members, nextRoom: snap.nextRoom ?? null })
      })
      .catch(() => {}) // the bare card (just the code) still gets them back in
  }, [router])

  // ---------- who am I ----------
  const loadMe = useCallback(() => {
    setMeState((s) => (s === 'ok' ? s : 'loading')) // known from the server → confirm silently, no skeleton
    apiWithin<{ user: PublicUser; roomCode: string | null }>('/auth/me', undefined, 8000)
      .then((r) => {
        if (!alive.current) return
        setMe(r.user); setMeState('ok')
        if (r.roomCode) showResume(r.roomCode)
      })
      .catch((e) => {
        if (!alive.current) return
        if (e instanceof ApiError && e.status === 401) { router.replace('/'); return }
        setMeError((e as Error).message); setMeState((s) => (s === 'ok' ? s : 'error'))
      })
  }, [router, showResume])
  useEffect(() => { loadMe() }, [loadMe])

  function continueTale() {
    if (!resume || going) return
    sfx.unlock(); sfx.play('unlock')
    setGoing(true)
    router.push(`/room/${resume.code}`)
  }

  useEffect(() => {
    onIdle(() => { loadWays().then((m) => { if (alive.current) setWays(m) }).catch(() => {}) }, 3000)
  }, [])

  // ---------- open rooms (polled while the tab is visible) ----------
  const loadRooms = useCallback(async (manual = false) => {
    if (manual) { setRoomsState('loading'); sfx.play('click') }
    try {
      const r = await apiWithin<RoomSummary[]>('/rooms/open', undefined, 8000)
      if (!alive.current) return
      setRooms(r); setRoomsState('ok')
    } catch (e) {
      if (!alive.current) return
      setRoomsError((e as Error).message); setRoomsState('error')
    }
  }, [])
  useEffect(() => { warmWhenIdle() }, [])
  useEffect(() => {
    void loadRooms()
    const t = setInterval(() => { if (!document.hidden) void loadRooms() }, 8000)
    const onVis = () => { if (!document.hidden) void loadRooms() }
    document.addEventListener('visibilitychange', onVis)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis) }
  }, [loadRooms])

  // ---------- start: the snow globe picks ----------
  async function start(again = false) {
    if (reveal && !again) return
    setReveal({ tale: null, error: null }) // globe first: the CSS shake starts on the very next frame
    sfx.unlock() // must stay inside the gesture (autoplay policy); a no-op after the first tap
    afterPaint(() => sfx.play('click'))
    warmSoon()
    try {
      const body: Record<string, unknown> = { pace: opts.pace, trickster: opts.trickster }
      if (opts.name.trim()) body.name = opts.name.trim()
      const r = await apiWithin<RevealedTale>('/rooms', body, 12000)
      router.prefetch(`/room/${r.code}`)
      try { sessionStorage.setItem('fb:fresh-room', r.code) } catch { /* private mode */ }
      if (alive.current) setReveal({ tale: r, error: null })
    } catch (e) {
      const there = conflictRoom(e)
      if (there) { if (alive.current) setReveal({ tale: null, error: (e as Error).message }); setBanner((e as Error).message); return }
      if (alive.current) setReveal({ tale: null, error: (e as Error).message })
    }
  }

  // ---------- join ----------
  async function join(raw: string) {
    if (joining) return
    const c = extractCode(raw)
    if (c.length !== 5) { setJoinError({ text: t('lobby.err.codeLength'), k: Date.now() }); sfx.play('fail'); return }
    sfx.unlock(); sfx.play('click')
    setJoining(c); setJoinError(null)
    warmSoon()
    try {
      const r = await apiWithin<{ code: string }>(`/rooms/${c}/join`, {}, 9000)
      sfx.play('unlock')
      router.push(`/room/${r.code}`)
    } catch (e) {
      const there = conflictRoom(e)
      if (there) { router.push(`/room/${there}`); return }
      if (!alive.current) return
      setJoinError({ text: (e as Error).message, k: Date.now() }); sfx.play('fail'); setJoining(null)
    }
  }

  // ---------- dream a tale (AI, secondary) ----------
  async function dream(e: FormEvent) {
    e.preventDefault()
    if (dreamBusy || aiPrompt.trim().length < 8) return
    sfx.unlock(); sfx.play('magic')
    setDreamBusy(true); setDreamError(null)
    try {
      const theme = Math.random() < 0.5 ? 'light' : 'dark'
      const body: Record<string, unknown> = { wayId: 'ai', prompt: aiPrompt.trim(), theme, pace: opts.pace, trickster: opts.trickster }
      if (opts.name.trim()) body.name = opts.name.trim()
      const r = await apiWithin<{ jobId?: string; code?: string }>('/rooms', body, 15000)
      if (r.code) { router.push(`/room/${r.code}`); return }
      if (!r.jobId) throw new Error(t('lobby.dream.err.noAnswer'))
      setJob({ progress: [t('lobby.dream.gather')], elapsed: 0, hidden: false })
      warmSoon()
      let misses = 0
      while (alive.current) {
        await new Promise((res) => setTimeout(res, 2500))
        if (!alive.current) return
        try {
          const j = await apiWithin<{ status: string; progress: string[]; code?: string; error?: string; elapsed: number }>(`/jobs/${r.jobId}`, undefined, 8000)
          misses = 0
          setJob((cur) => ({ progress: j.progress, elapsed: j.elapsed, hidden: cur?.hidden ?? false }))
          if (j.status === 'done' && j.code) { sfx.play('unlock'); router.push(`/room/${j.code}`); return }
          if (j.status === 'error') throw new ApiError(500, j.error ?? t('lobby.dream.err.disagree'))
        } catch (err) {
          if (err instanceof ApiError || ++misses >= 5) throw err
        }
      }
    } catch (err) {
      const there = conflictRoom(err)
      if (there) { router.push(`/room/${there}`); return }
      if (!alive.current) return
      setJob(null); setDreamError((err as Error).message); sfx.play('fail')
    } finally {
      if (alive.current) setDreamBusy(false)
    }
  }

  // ---------- look ----------
  async function saveLook(look: AvatarLook) {
    if (!me) return
    const prev = me.avatar
    setMe({ ...me, avatar: look }) // optimistic
    try {
      const r = await apiWithin<{ avatar: AvatarLook }>('/auth/avatar', look, 8000)
      if (alive.current) setMe((m) => (m ? { ...m, avatar: r.avatar } : m))
    } catch (e) {
      if (!alive.current) return
      setMe((m) => (m ? { ...m, avatar: prev } : m)); setBanner(t('lobby.err.lookFailed', { error: (e as Error).message })); sfx.play('fail')
    }
  }

  function logout() {
    sfx.play('close')
    void signOut(router)
  }

  return (
    <main className="relative z-10 min-h-svh w-full">
      {reveal && (
        <SnowGlobeReveal tale={reveal.tale} error={reveal.error}
          onFinish={(c) => router.push(`/room/${c}`)}
          onRetry={() => void start(true)}
          onClose={() => { setReveal(null); setTaleTheme('cosy'); leaving = false }} />
      )}
      {job && !job.hidden && <TaleDreamOverlay progress={job.progress} elapsed={job.elapsed} onHide={() => setJob((j) => (j ? { ...j, hidden: true } : j))} />}
      {job?.hidden && <TaleDreamPill elapsed={job.elapsed} onShow={() => setJob((j) => (j ? { ...j, hidden: false } : j))} />}

      <div className="mx-auto flex min-h-svh max-w-6xl flex-col px-4 py-5 sm:py-8 phone-l:px-[max(16px,env(safe-area-inset-left))] phone-l:py-3">
        {/* header */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="gilded font-display text-4xl leading-none font-normal sm:text-5xl phone-l:text-3xl">Frostbound</h1>
            <p className="mt-1.5 text-sm text-frost/80 sm:text-base">
              {meState === 'ok' && me ? <>{rich(t('lobby.welcome'), { name: <b className="text-ember">{me.username}</b> })}</>
                : meState === 'loading' ? <span className={`${u.skeleton} inline-block h-4 w-56 align-middle`} />
                : t('lobby.quiet')}
            </p>
          </div>
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
            {me && (
              <button onClick={() => { setView(view === 'look' ? 'village' : 'look'); sfx.play('open') }} aria-pressed={view === 'look'}
                className="chip flex min-w-0 max-w-[60vw] items-center gap-2 py-1 pr-4 pl-1.5 text-left text-sm leading-tight font-bold" title={t('lobby.lookTitle')}>
                <span className="grid size-10 place-items-center overflow-hidden rounded-full bg-[#fbeedb]/90"><AvatarPreview look={me.avatar} headOnly size={34} /></span>
                {view === 'look' ? t('lobby.backToVillage') : t('lobby.yourLook')}
              </button>
            )}
            <LanguagePicker />
            <button onClick={logout} className="chip px-4 py-2.5 text-sm leading-tight font-bold">{t('lobby.signOut')}</button>
          </div>
        </header>

        {resume && view === 'village' && <ContinueCard resume={resume} going={going} onGo={continueTale} />}
        {meState === 'error' && (
          <Notice icon="🦉" text={t('lobby.err.me', { error: meError })} action={{ label: t('common.retry'), onClick: () => { sfx.play('click'); loadMe() } }} />
        )}
        {banner && <Notice icon="🧊" text={banner} action={{ label: t('lobby.dismiss'), onClick: () => setBanner(null) }} />}

        {view === 'look' && me ? (
          <Wardrobe me={me} onSave={saveLook} onBack={() => { setView('village'); sfx.play('close') }} />
        ) : (
          <section className={`${u.stagger} mt-8 grid items-start gap-7 lg:grid-cols-[1.2fr_1fr] phone-l:mt-4 phone-l:grid-cols-2 phone-l:gap-4`}>
            {/* START */}
            <div className="frame p-6 sm:p-8 phone-l:p-4">
              <p className="text-xs font-bold tracking-[0.3em] uppercase opacity-70">{t('lobby.start')}</p>
              <h2 className="mt-1 font-display text-4xl leading-tight font-normal sm:text-5xl phone-l:text-2xl">{t('lobby.start.title')}</h2>
              <p className="mt-3 max-w-prose text-base opacity-85 phone-l:mt-1.5 phone-l:text-sm">
                {t('lobby.start.desc')}
              </p>
              <button onClick={() => void start()} disabled={!!reveal} aria-busy={!!reveal}
                className="btn-primary mt-6 flex w-full items-center justify-center gap-3 py-4 text-xl sm:w-auto sm:px-10 phone-l:mt-3 phone-l:py-2.5 phone-l:text-lg">
                {reveal ? <><span className={u.spin} aria-hidden>❄</span> {t('lobby.shaking')}</> : <><span aria-hidden>🔮</span> {t('lobby.start')}</>}
              </button>

              <details className="group mt-6">
                <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-bold opacity-80 hover:opacity-100">
                  <span className="transition group-open:rotate-90" aria-hidden>▸</span> {t('lobby.options')}
                </summary>
                <RoomOptions opts={opts} setOpts={setOpts} />
              </details>

              <div className="mt-6 border-t border-white/10 pt-4">
                {!dreamOpen ? (
                  <button onClick={() => { setDreamOpen(true); sfx.play('open') }} className="text-sm font-semibold opacity-75 underline-offset-4 hover:underline hover:opacity-100">
                    {t('lobby.dream.open')}
                  </button>
                ) : (
                  <form onSubmit={dream} className="paper animate-rise p-4">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-display text-2xl font-normal">{t('lobby.dream.title')}</h3>
                      <button type="button" onClick={() => setDreamOpen(false)} className="rounded-full px-2 text-lg opacity-60 hover:opacity-100" aria-label={t('common.close')}>×</button>
                    </div>
                    <p className="text-sm opacity-80">{t('lobby.dream.desc')}</p>
                    <label htmlFor="fb-dream" className="sr-only">{t('lobby.dream.label')}</label>
                    <textarea id="fb-dream" value={aiPrompt} onChange={(e) => setAiPrompt(e.target.value)} rows={3} maxLength={400}
                      placeholder={t('lobby.dream.placeholder')}
                      className="field mt-3 w-full resize-none p-3 text-base" />
                    {dreamError && <p role="alert" className="mt-2 text-sm font-semibold text-holly">{dreamError}</p>}
                    <BusyButton type="submit" busy={dreamBusy} busyLabel={t('lobby.dream.busy')} disabled={aiPrompt.trim().length < 8} className="chip mt-3 px-5 py-2.5 font-bold">
                      {t('lobby.dream.submit')}
                    </BusyButton>
                  </form>
                )}
              </div>
            </div>

            {/* JOIN */}
            <div className="frame p-6 sm:p-8 phone-l:p-4">
              <p className="text-xs font-bold tracking-[0.3em] uppercase opacity-70">{t('lobby.join.eyebrow')}</p>
              <h2 className="mt-1 font-display text-3xl font-normal sm:text-4xl phone-l:text-2xl">{t('lobby.join.title')}</h2>
              <form onSubmit={(e) => { e.preventDefault(); void join(code) }} className="mt-4">
                <label htmlFor="fb-code" className="block text-sm font-bold">{t('lobby.join.label')}</label>
                <div className="mt-1.5 flex gap-2">
                  <input id="fb-code" value={code} onChange={(e) => { setCode(extractCode(e.target.value)); setJoinError(null) }}
                    onPaste={(e) => { const t = e.clipboardData.getData('text'); if (t.length > 5) { e.preventDefault(); setCode(extractCode(t)) } }}
                    maxLength={60} placeholder="FROST" autoCapitalize="characters" autoComplete="off" spellCheck={false} enterKeyHint="go"
                    className="field min-w-0 flex-1 px-3 py-3 text-center font-mono text-3xl tracking-[0.4em] uppercase phone-l:py-1.5 phone-l:text-2xl" />
                  <button disabled={!!joining || code.length !== 5} aria-busy={!!joining && joining === code} className="btn-primary shrink-0 px-6 text-lg">
                    {joining && joining === code ? <span className={u.spin} aria-hidden>❄</span> : t('lobby.join.button')}
                  </button>
                </div>
                {joinError && <p key={joinError.k} role="alert" className={`${u.wobble} mt-2 text-sm font-semibold text-ember`}>{joinError.text}</p>}
                <p className="mt-2 text-xs opacity-65">{t('lobby.join.note')}</p>
              </form>

              <div className="mt-6 flex items-center justify-between">
                <h3 className="font-display text-2xl font-normal">{t('lobby.rooms.title')}</h3>
                {roomsState === 'ok' && <span className="text-xs opacity-60">{t('lobby.rooms.live')}</span>}
              </div>
              <div className="scroll-thin mt-3 grid max-h-[46vh] gap-3 overflow-y-auto p-1 phone-l:max-h-[60svh]">
                {roomsState === 'loading' && !rooms.length && [0, 1, 2].map((i) => <div key={i} className={`${u.skeleton} h-[88px]`} />)}
                {roomsState === 'error' && (
                  <div className="paper flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                    <span><b>{t('lobby.rooms.err')}</b> <span className="opacity-75">{roomsError}</span></span>
                    <button onClick={() => void loadRooms(true)} className="chip px-3 py-1.5 font-bold">{t('lobby.retry')}</button>
                  </div>
                )}
                {rooms.filter((r) => r.code !== resume?.code).map((r) => <TaleCard key={r.code} room={r} way={ways.get(r.wayId)} joining={joining} onJoin={(c) => void join(c)} />)}
                {roomsState !== 'loading' && roomsState !== 'error' && !rooms.length && (
                  <p className="paper p-4 text-sm">{t('lobby.rooms.empty')}</p>
                )}
              </div>
            </div>
          </section>
        )}
      </div>
    </main>
  )
}

function Notice({ icon, text, action }: { icon: string; text: string; action?: { label: string; onClick: () => void } }) {
  return (
    <div role="status" className="paper animate-rise mt-5 flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <span className="flex min-w-0 items-center gap-2 font-semibold [overflow-wrap:anywhere]"><span aria-hidden className="shrink-0 text-xl">{icon}</span>{text}</span>
      {action && <button onClick={action.onClick} className="chip px-4 py-1.5 text-sm font-bold">{action.label}</button>}
    </div>
  )
}

function RoomOptions({ opts, setOpts }: { opts: Opts; setOpts: (o: Opts) => void }) {
  const t = useT()
  return (
    <div className="mt-3 space-y-3 text-sm">
      <label htmlFor="fb-roomname" className="block font-bold">{t('lobby.opts.name')} <span className="font-normal opacity-60">{t('lobby.opts.optional')}</span></label>
      <input id="fb-roomname" value={opts.name} onChange={(e) => setOpts({ ...opts, name: e.target.value })} maxLength={40} placeholder={t('lobby.opts.namePlaceholder')}
        className="field w-full px-3 py-2.5 text-base" />
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t('lobby.opts.pace')}>
        {([['marathon', t('lobby.opts.marathon'), t('lobby.opts.marathonHint')], ['daily', t('lobby.opts.daily'), t('lobby.opts.dailyHint')]] as const).map(([k, label, hint]) => (
          <button key={k} type="button" role="radio" aria-checked={opts.pace === k} onClick={() => { setOpts({ ...opts, pace: k }); sfx.play('tick') }}
            className={`chip min-w-0 px-3 py-2 text-left [overflow-wrap:anywhere] ${opts.pace === k ? 'ring-2 ring-[color:var(--rim)]' : 'opacity-75'}`}>
            <span className="block font-bold">{label}</span><span className="block text-xs opacity-80">{hint}</span>
          </button>
        ))}
      </div>
      <label className="flex cursor-pointer items-center gap-3">
        <input type="checkbox" checked={opts.trickster} onChange={(e) => { setOpts({ ...opts, trickster: e.target.checked }); sfx.play('tick') }} className="size-5 accent-[#e5b454]" />
        <span>{t('lobby.opts.trickster')} <span className="opacity-70">{t('lobby.opts.tricksterHint')}</span></span>
      </label>
    </div>
  )
}
