'use client'
import { JoinCallPrompt } from '@/components/game/voice'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useT, tNow } from '@/lib/i18n/client'
import { api, ApiError } from '@/lib/api'
import { connect, disconnect, retryNow } from '@/lib/net'
import { useGame } from '@/lib/store'
import { useMusic } from '@/lib/audio/useMusic'
import { ambient } from '@/lib/audio/sfx'
import type { PublicUser } from '@/lib/game/protocol'
import { TopBar, Members, QuestTracker, Toasts, HitSplat } from './hud/Hud'
import { ChatBox } from './hud/ChatBox'
import { PhaseBar } from './hud/PhaseBar'
import { Cutscene } from './hud/Cutscene'
import { StoryOpening, DayIntro } from './hud/story'
import { RoomLobby } from './hud/lobby/RoomLobby'
import { usePhonePortrait } from './mobile/media'
import { writeSave, dayIntroSeen } from './guide/steps'
import { CompanionLayer, CompanionNudge } from './companion'
import { InviteEmailLayer } from './invite/InviteEmailDialog'
import { useLandscapeMode } from './mobile/fullscreen'
import { joinProblem, JoinProblemCard, type JoinProblem } from '@/components/app/InviteBanner'
import { FullscreenLoader, Loader, useDelayedFlag } from '@/components/ui/Loader'

// not needed for the story book's first paint: loaded right after hydration
const Panels = dynamic(() => import('./hud/Panels').then((m) => m.Panels), { ssr: false })
const FinaleOverlay = dynamic(() => import('./hud/FinaleOverlay').then((m) => m.FinaleOverlay), { ssr: false })
const TouchControls = dynamic(() => import('./hud/Joystick').then((m) => m.TouchControls), { ssr: false })
const CoachMarks = dynamic(() => import('./coach/CoachMarks').then((m) => m.CoachMarks), { ssr: false })
const PhotoMode = dynamic(() => import('./hud/PhotoMode').then((m) => m.PhotoMode), { ssr: false })
const DecorDock = dynamic(() => import('./decor/DecorDock').then((m) => m.DecorDock), { ssr: false })
const DailyLayer = dynamic(() => import('./daily').then((m) => m.DailyLayer), { ssr: false })
const VillageGuide = dynamic(() => import('./guide/Guide').then((m) => m.VillageGuide), { ssr: false })
const RotateGate = dynamic(() => import('./mobile/RotateGate').then((m) => m.RotateGate), { ssr: false })
const EveningCeremony = dynamic(() => import('./ceremony').then((m) => m.EveningCeremony), { ssr: false })

const World2D = dynamic(() => import('@/components/world2d/World2D').then((m) => m.World2D), {
  ssr: false,
  loading: () => <LoadingSnow text={tNow('hud.game.building')} />,
})

export function LoadingSnow({ text }: { text: string }) {
  return <FullscreenLoader title={text} className="h-svh" />
}

export function GameClient({ code }: { code: string }) {
  const router = useRouter()
  const t = useT()
  const [error, setError] = useState<string | null>(null)
  // shared link that can't be joined as-is (in another group / full / finished / unknown) → a clear choice
  const [problem, setProblem] = useState<JoinProblem | null>(null)
  const [attempt, setAttempt] = useState(0)
  const room = useGame((s) => s.room)
  const user = useGame((s) => s.user)
  // Menu › Help › Replay Wick's tour: clear Wick's saved lessons and remount him from the first one
  const [guideRun, setGuideRun] = useState(0)
  useEffect(() => {
    const replay = () => {
      const uid = useGame.getState().user?.id
      if (uid) writeSave(uid, { done: [], skipped: false, bye: false })
      setGuideRun((n) => n + 1)
    }
    window.addEventListener('fb:guide-replay', replay)
    return () => window.removeEventListener('fb:guide-replay', replay)
  }, [])
  const status = room?.status
  const theme = room?.way.theme
  // phones: the game is played sideways (fullscreen + landscape lock where the browser allows it)
  useLandscapeMode(status)
  const portraitPhone = usePhonePortrait()
  useMusic(status === 'finished' ? 'finale' : !theme ? null : theme === 'dark' ? 'dark' : 'light', null)
  // the village's own breath (wind, crackle, distant chimes / owls and creaks) — ambient.ts owns the wind now
  useEffect(() => {
    if (!theme) return
    ambient.setTheme(theme === 'dark' ? 'spooky' : 'cosy')
    return () => { ambient.setTheme(null) }
  }, [theme])
  useEffect(() => () => ambient.stop(), [])
  // the whole UI's material system follows the tale: cosy (walnut, parchment, berry) vs spooky (iron, mist, ghost-teal)
  useEffect(() => {
    if (!theme) return
    document.documentElement.dataset.theme = theme === 'dark' ? 'spooky' : 'cosy'
    return () => { document.documentElement.dataset.theme = 'cosy' }
  }, [theme])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        // just created from the lobby: we are certainly a member, so open the socket alongside /auth/me
        let fresh = false
        try { fresh = sessionStorage.getItem('fb:fresh-room') === code; if (fresh) sessionStorage.removeItem('fb:fresh-room') } catch { /* private mode */ }
        if (fresh) connect(code)
        const meRes = await api<{ user: PublicUser; roomCode: string | null }>('/auth/me')
        if (cancelled) return
        useGame.getState().setUser(meRes.user)
        if (meRes.roomCode !== code) {
          // shared link: try to join this room
          try { await api(`/rooms/${code}/join`, {}) } catch (je) {
            const p = await joinProblem(je, code, meRes.roomCode)
            if (cancelled) return
            if (p) { setProblem(p); return }
            throw je
          }
        }
        if (!cancelled && !fresh) connect(code)
      } catch (e) {
        const err = e as ApiError
        if (err.status === 401) router.replace(`/?next=/room/${code}`)
        else setError(err.message)
      }
    })()
    return () => { cancelled = true; disconnect(); useGame.setState({ room: null, chat: [], shared: {}, presence: {}, results: {}, panel: null, cutscenes: [] }) }
  }, [code, router, attempt])

  if (problem) return <JoinProblemCard problem={problem} code={code} onJoined={() => { setProblem(null); setAttempt((a) => a + 1) }} />
  if (error) {
    return (
      <div className="flex h-svh flex-col items-center justify-center gap-4 p-6 text-center">
        <div className="text-6xl">🌨️</div>
        <p className="max-w-md text-lg">{error}</p>
        <button onClick={() => router.push('/lobby')} className="btn-ember rounded-xl px-5 py-2 font-bold">{t('hud.game.backToTheLobby')}</button>
      </div>
    )
  }
  if (!room || !user) return <Connecting />

  // upright phone + the tale has begun → the snow-globe "turn your phone" gate. The room lobby stays usable upright.
  // The game underneath stays mounted (socket, store, open station) — it's only hidden and made inert.
  const gate = portraitPhone && room.status !== 'lobby'
  return (
    <main data-hud={room.status} className="fb-game fb-arrive relative h-svh w-full touch-manipulation overflow-hidden select-none">
      <div className="contents" style={gate ? { visibility: 'hidden' } : undefined} inert={gate} aria-hidden={gate || undefined}>
      {/* the room lobby sits on the layout's night-sky village (SceneHost); the WebGL village boots when the tale begins */}
      {room.status !== 'lobby' && <div className="absolute inset-0"><World2D /></div>}
      <ReconnectBanner />
      <HitSplat />
      {!gate && <HudLayer>
        <TopBar />
        {room.status !== 'lobby' && <Members />}
        <QuestTracker />
        {room.status !== 'lobby' && <ChatBox />}
        <PhaseBar />
        <VillageGuide key={guideRun} />
        <JoinCallPrompt />
        <Day1Nudge />
        {room.status === 'playing' && <DecorDock />}
        {room.status === 'playing' && <TouchControls />}
        {room.status === 'playing' && <CoachMarks />}
      </HudLayer>}
      {!gate && room.status !== 'lobby' && <PhotoMode />}
      {room.status === 'lobby' && <RoomLobby />}
      <Toasts />
      <Panels />
      <CompanionLayer />
      <InviteEmailLayer />
      <Cutscene />
      <EveningCeremony />
      <DailyLayer />
      <DayIntroGate />
      <StoryOpening />
      <FinaleOverlay />
      </div>
      {gate && <RotateGate />}
    </main>
  )
}

/**
 * "Bring your AI agent" card on Day 1, only in a calm moment: tale playing on day 1, no cinematic, no open panel,
 * today's intro card dismissed, and the Today panel not underneath it. Waits ~25s of calm; the card itself
 * remembers a dismissal (once per player).
 */
function Day1Nudge() {
  const code = useGame((s) => s.room?.code)
  const day = useGame((s) => s.room?.day)
  const phase = useGame((s) => s.room?.phase)
  const playing = useGame((s) => s.room?.status === 'playing')
  const cinematic = useGame((s) => s.cutscenes.length > 0)
  const panel = useGame((s) => !!s.panel)
  const [ready, setReady] = useState(false)
  const calm = playing && day === 1 && !cinematic && !panel && !!code && dayIntroSeen(code, 1, phase ?? 'activities') && phase === 'activities'
  useEffect(() => {
    if (!calm) { setReady(false); return }
    let timer = 0
    const check = () => {
      const today = document.querySelector('.hud-z-today')?.getBoundingClientRect()
      // the card floats bottom-right (~11rem tall incl. the actions bar): wait until the Today panel is clear of it
      setReady(!today || today.bottom < window.innerHeight - 260)
    }
    const start = window.setTimeout(() => { check(); timer = window.setInterval(check, 3000) }, 25000)
    return () => { window.clearTimeout(start); window.clearInterval(timer) }
  }, [calm])
  return ready && calm ? <CompanionNudge where="day1" /> : null
}

/** The HUD steps aside (fades out) while a cinematic narration is on screen. */
function HudLayer({ children }: { children: React.ReactNode }) {
  const cinematic = useGame((s) => s.cutscenes.length > 0)
  return (
    // display:contents → no box of its own (never blocks clicks on the 3D world); fades its children instead
    <div aria-hidden={cinematic} className={`contents [&>*]:transition-opacity [&>*]:duration-500 ${cinematic ? '[&>*]:opacity-0' : ''}`}>
      {children}
    </div>
  )
}

/** Loading → (after 6s) a clear, actionable error. Never an endless spinner. */
function Connecting() {
  const router = useRouter()
  const t = useT()
  const net = useGame((s) => s.net)
  const [slow, setSlow] = useState(false)
  useEffect(() => { const t = setTimeout(() => setSlow(true), 6000); return () => clearTimeout(t) }, [])
  useEffect(() => {
    if (net.state === 'kicked') {
      useGame.getState().toast(t('hud.game.kickedToast', { reason: net.reason ?? t('hud.game.kickedFallback') }), 'bad')
      router.replace('/lobby')
    }
  }, [net.state, net.reason, router, t])
  if (net.state === 'replaced') {
    return (
      <ConnectCard title={t('hud.game.replacedTitle')} body={t('hud.game.replacedBody')}>
        <button onClick={() => retryNow()} className="btn-ember rounded-xl px-5 py-2.5 font-bold">{t('hud.game.playHere')}</button>
        <button onClick={() => router.push('/lobby')} className="rounded-xl bg-white/10 px-5 py-2.5 font-semibold hover:bg-white/20">{t('hud.game.backToLobby')}</button>
      </ConnectCard>
    )
  }
  if (!slow) return <LoadingSnow text={net.state === 'reconnecting' ? t('hud.game.knockingAgain', { n: net.attempt }) : t('hud.game.following')} />
  return (
    <ConnectCard
      title={t('hud.game.snowedTitle')}
      body={(() => { const status = net.state === 'reconnecting' ? t('hud.game.stillTrying', { n: net.attempt }) : t('hud.game.retryingAuto'); return net.reason ? t('hud.game.snowedBodyReason', { reason: net.reason.toLowerCase(), status }) : t('hud.game.snowedBody', { status }) })()}
    >
      <button onClick={() => { setSlow(false); retryNow(); setTimeout(() => setSlow(true), 6000) }} className="btn-ember rounded-xl px-5 py-2.5 font-bold">{t('hud.game.retryNow')}</button>
      <button onClick={() => router.push('/lobby')} className="rounded-xl bg-white/10 px-5 py-2.5 font-semibold hover:bg-white/20">{t('hud.game.backToLobby')}</button>
    </ConnectCard>
  )
}

function ConnectCard({ title, body, children }: { title: string; body: string; children: React.ReactNode }) {
  return (
    <div className="flex h-svh w-full items-center justify-center bg-gradient-to-b from-[#0b1530] to-[#070d1f] p-6">
      <div role="alert" className="w-full max-w-md rounded-3xl border border-white/10 bg-white/5 p-7 text-center animate-pop">
        <div className="text-5xl">🏔️</div>
        <h1 className="mt-3 font-display text-2xl font-bold">{title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-white/75">{body}</p>
        <div className="mt-5 flex justify-center gap-3">{children}</div>
      </div>
    </div>
  )
}

/** In-game: small banner while the socket is re-establishing. */
function ReconnectBanner() {
  const net = useGame((s) => s.net)
  const router = useRouter()
  const t = useT()
  useEffect(() => {
    if (net.state === 'kicked') { useGame.getState().toast(t('hud.game.kickedToast', { reason: net.reason ?? t('hud.game.kickedFallback') }), 'bad'); router.replace('/lobby') }
  }, [net.state, net.reason, router, t])
  // a blip that heals itself within ~½s never shows a banner; once shown it stays long enough to read
  const reconnecting = useDelayedFlag(net.state === 'reconnecting', { delay: 500, min: 900 })
  if (!reconnecting && net.state !== 'replaced') return null
  return (
    <div role="status" className="absolute top-20 left-1/2 z-50 phone-l:top-[calc(var(--fb-st)+3.4rem)] flex -translate-x-1/2 items-center gap-3 rounded-full bg-black/70 px-4 py-2 text-sm text-white shadow-lg">
      {net.state === 'replaced' ? <span className="size-2 rounded-full bg-amber-300" /> : <Loader size="button" className="text-base" />}
      {net.state === 'replaced' ? t('hud.game.openedElsewhere') : net.state === 'open' ? t('hud.game.backWithFriends') : t('hud.game.reconnecting', { n: net.attempt })}
      <button onClick={() => retryNow()} className="rounded-full bg-white/15 px-3 py-0.5 font-semibold hover:bg-white/25">{net.state === 'replaced' ? t('hud.game.playHere') : t('hud.game.retry')}</button>
    </div>
  )
}

/** After each day's opening cutscene: "Previously…" + today's goal + why each station matters (once per day). */
function DayIntroGate() {
  const code = useGame((s) => s.room?.code)
  const day = useGame((s) => s.room?.day ?? 0)
  const playing = useGame((s) => s.room?.status === 'playing')
  const phase = useGame((s) => s.room?.phase)
  const cinematic = useGame((s) => s.cutscenes.length > 0)
  const [shownFor, setShownFor] = useState<string | null>(null)
  const key = `${code}:${day}`
  const seen = (() => { try { return localStorage.getItem(`fb.dayintro.${key}`) === '1' } catch { return false } })()
  if (!playing || cinematic || phase === 'intro' || phase === 'finale' || phase === 'done' || seen || shownFor === key || !day) return null
  const done = () => { try { localStorage.setItem(`fb.dayintro.${key}`, '1') } catch { /* private mode */ } setShownFor(key) }
  return (
    <div className="absolute inset-0 z-[60] flex items-center justify-center bg-[radial-gradient(ellipse_at_50%_45%,rgba(20,10,4,.82),rgba(5,3,2,.94))] p-4 backdrop-blur-sm phone-l:pt-[var(--fb-st)] phone-l:pb-[var(--fb-sb)]" onClick={done}>
      {/* phones held sideways: the scroll is drawn a little smaller so it fits 390px with (almost) no scrolling */}
      <div onClick={(e) => e.stopPropagation()} className="max-h-[90svh] w-full max-w-xl overflow-x-hidden overflow-y-auto px-3 [scrollbar-width:thin] phone-l:max-h-full phone-l:max-w-3xl"><DayIntro onDone={done} /></div>
    </div>
  )
}
