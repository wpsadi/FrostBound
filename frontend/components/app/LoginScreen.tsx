'use client'
import { LanguagePicker } from './LanguagePicker'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { adoptAccountLang } from '@/lib/i18n/lang'
import { getToken, setToken, ApiError, type LoginResponse } from '@/lib/api'
import { sfx, useMusic } from '@/lib/audio/lazy'
import { HowItWorks } from './HowItWorks'
import u from './scene/ui.module.css'
import k from './login/card.module.css'
import { GlobeCard, rattle, flare } from './login/GlobeCard'
import { burst } from '@/components/ui/burst'
import { apiWithin, setTaleTheme } from './scene/util'
import { InviteBanner, inviteJoinable } from './InviteBanner'
import { BusyButton } from '@/components/ui/BusyButton'
import { useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'

const TITLE = 'Frostbound'

const ROOM_LINK = /^\/room\/([A-Za-z0-9]{5})$/

// backend login() error texts -> dictionary keys
const SERVER_ERR: Record<string, DictKey> = {
  'Username must be 3–20 letters, numbers, _ or -': 'login.err.badUsername',
  'Password must be at least 4 characters': 'login.err.shortPassword',
  'Wrong password for this username': 'login.err.wrongPasswordServer',
}

/**
 * Where to go after signing in. A shared room link wins (the room auto-joins, or offers to switch groups
 * when you're already in another one) unless the invite is known to be dead (full / finished / unknown);
 * then your own room, a lobby deep-link, or the lobby.
 */
function nextTarget(next: string | null, roomCode: string | null, deadInvite = false, roomStatus?: string | null) {
  if (next && ROOM_LINK.test(next) && !deadInvite) return next
  // a finished tale is a keepsake, not a place to wait: the lobby offers its storybook and a new tale
  if (roomCode && roomStatus !== 'finished') return `/room/${roomCode}`
  if (next && next.startsWith('/lobby')) return next
  return '/lobby'
}

export function LoginScreen() {
  const router = useRouter()
  const t = useT()
  const params = useSearchParams()
  const next = params.get('next')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [errKey, setErrKey] = useState(0)
  const [busy, setBusy] = useState(false)
  const inviteCode = next ? ROOM_LINK.exec(next)?.[1]?.toUpperCase() ?? null : null
  const [deadInvite, setDeadInvite] = useState(false)
  useMusic('login')
  const dome = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setTaleTheme('cosy')
    // prefetch only with a session cookie: a cookie-less prefetch caches the proxy's redirect back to "/"
    const tok = getToken()
    if (!tok) return
    setToken(tok) // refresh the ff_session marker cookie (it may have expired while the token is still in storage)
    router.prefetch('/lobby')
    apiWithin<{ roomCode: string | null; roomStatus?: string | null }>('/auth/me', undefined, 6000)
      .then((r) => router.replace(nextTarget(next, r.roomCode, false, r.roomStatus)))
      .catch(() => {}) // stale token or offline — the form is already there
  }, [router, next])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const name = username.trim()
    if (!name || !password) { setError(!name ? t('login.err.noName') : t('login.err.noPassword')); setErrKey((n) => n + 1); rattle(dome.current); sfx.play('fail'); return }
    setBusy(true); setError(null); sfx.unlock(); sfx.play('click')
    try {
      const r = await apiWithin<LoginResponse>('/auth/login', { username: name, password }, 10000)
      setToken(r.token); adoptAccountLang(r.user.lang)
      flare(dome.current); burst(btn.current, { count: 14, spread: 70 })
      sfx.play(r.created ? 'magic' : 'unlock')
      router.push(nextTarget(next, r.roomCode, deadInvite, r.roomStatus))
    } catch (err) {
      const raw = (err as Error).message
      const msg = err instanceof ApiError && err.status === 401 ? t('login.err.wrongPassword') : SERVER_ERR[raw] ? t(SERVER_ERR[raw]) : raw
      setError(msg); setErrKey((n) => n + 1); rattle(dome.current); sfx.play('fail')
      setBusy(false)
    }
  }

  return (
    <main className="relative z-10 flex min-h-svh w-full flex-col items-center justify-center gap-6 px-4 py-10 lg:flex-row lg:justify-between lg:px-[8vw] phone-l:flex-row phone-l:items-start phone-l:justify-between phone-l:gap-5 phone-l:px-[max(16px,env(safe-area-inset-left))] phone-l:py-4">
      <LanguagePicker className="fixed top-3 right-3 z-40 sm:top-4 sm:right-4" />
      <header className="text-center lg:max-w-xl lg:text-left phone-l:max-w-[44%] phone-l:self-center phone-l:text-left">
        <p className="mb-3 text-xs font-bold tracking-[0.4em] text-frost/75 uppercase phone-l:mb-1.5 phone-l:text-[10px] phone-l:tracking-[0.25em]">{t('login.tagline')}</p>
        <h1 className={`${u.letters} gilded font-display text-6xl leading-none font-normal sm:text-8xl phone-l:text-5xl`} aria-label={TITLE}>
          {TITLE.split('').map((ch, i) => <span key={i} aria-hidden style={{ animationDelay: `${0.05 * i + 0.1}s` }}>{ch}</span>)}
        </h1>
        <p className="mt-4 hidden max-w-md font-display text-xl text-frost/85 italic sm:block lg:text-2xl phone-l:hidden">
          {t('login.blurb')}
        </p>
        {/* short landscape phones: the sign fills the height, so the three beats sit here instead of dangling under it */}
        <HowItWorks variant="inline" />
      </header>

      <div className="relative mt-4 w-full max-w-md lg:mt-0 phone-l:mt-0 phone-l:max-w-[min(420px,54%)]">
        <GlobeCard domeRef={dome} after={<HowItWorks />}>
        <form onSubmit={submit} className="w-full" noValidate>
          {inviteCode && <InviteBanner code={inviteCode} onResolved={(inv) => setDeadInvite(!inviteJoinable(inv))} />}
          <h2 className="text-center font-display text-3xl leading-tight font-normal phone-l:text-2xl">{t('login.knock')}</h2>
          <p className="mt-1 text-center text-sm opacity-90 phone-l:hidden">{t('login.newHere')}</p>

          <label htmlFor="fb-user" className="mt-5 phone-l:mt-2 block text-sm font-bold tracking-wide">{t('login.username')}</label>
          <div className={k.breath}><input id="fb-user" autoFocus value={username} onChange={(e) => setUsername(e.target.value)} maxLength={20} autoComplete="username"
            autoCapitalize="none" spellCheck={false} enterKeyHint="next"
            className="field mt-1.5 w-full px-4 py-3.5 text-lg phone-l:py-2" placeholder={t('login.usernamePlaceholder')} /></div>

          <label htmlFor="fb-pass" className="mt-4 phone-l:mt-2 block text-sm font-bold tracking-wide">{t('login.password')}</label>
          <div className={`${k.breath} relative mt-1.5`}>
            <input id="fb-pass" type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" enterKeyHint="go"
              className="field w-full py-3.5 pr-24 pl-4 text-lg phone-l:py-2" placeholder={t('login.passwordPlaceholder')} />
            <button type="button" onClick={() => { setShow((v) => !v); sfx.play('tick') }} aria-pressed={show}
              className={`${k.reveal} absolute top-1/2 right-2 z-[4] -translate-y-1/2 rounded-full px-3 py-1.5 text-sm font-bold text-[color:var(--paper-ink)]/80 hover:text-[color:var(--paper-ink)]`}>
              {show ? t('login.hide') : t('login.show')}
            </button>
          </div>

          {error && (
            <p key={errKey} role="alert" className={`${u.wobble} paper mt-4 flex items-start gap-2 px-3 py-2.5 text-sm font-semibold`}>
              <span aria-hidden>🧊</span><span>{error}</span>
            </p>
          )}

          <div ref={btn} className="mt-6 phone-l:mt-3"><BusyButton type="submit" busy={busy} busyLabel={t('login.busy')} className={`${k.squish} ${k.cta} btn-primary flex w-full items-center justify-center gap-2 px-4 py-3 text-lg phone-l:py-2`}>
            {t('login.submit')} <span aria-hidden>❄️</span>
          </BusyButton></div>
        </form>
        </GlobeCard>
      </div>
    </main>
  )
}
