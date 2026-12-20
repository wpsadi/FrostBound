import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

const PREVIEW_BOT = /facebookexternalhit|facebot|twitterbot|slackbot|discordbot|whatsapp|telegrambot|linkedinbot|skypeuripreview|applebot|redditbot|embedly|pinterest|vkshare|mastodon|bluesky|iframely|google-pagerenderer|googlebot|bingbot/i
const ROOM_LINK = /^\/room\/[A-Za-z0-9]{5}$/

/** Where a signed-in visitor of "/" belongs: a shared room link wins, then a lobby deep link, else the lobby. */
function signedInTarget(next: string | null): string {
  if (next && (ROOM_LINK.test(next) || next.startsWith('/lobby'))) return next
  return '/lobby'
}

/**
 * Route gate that decides auth BEFORE the first byte of HTML, so no page ever paints logged-out and then flips:
 *  - "/" with a session → 307 to the lobby (or the shared room link in ?next)
 *  - /lobby, /room/* without one → 307 to "/?next=…"
 *  - "/?signout=1" (sent by a server page that found the token stale) → clears the cookies and shows the form
 * `ff_session` is the client's marker cookie (mirrors the token in localStorage; the backend is a separate origin and sets
 * no cookies). The backend still enforces real auth; this only routes.
 * /room/CODE requests also get an `x-fb-room` request header so the root layout can paint the tale's theme.
 */
export function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl
  const marker = request.cookies.has('ff_session')
  const bot = PREVIEW_BOT.test(request.headers.get('user-agent') ?? '')

  if (pathname === '/') {
    if (searchParams.get('signout') === '1') {
      const res = NextResponse.next()
      res.cookies.set('ff_session', '', { path: '/', maxAge: 0 })
      return res
    }
    if (!bot && marker) {
      const url = new URL(signedInTarget(searchParams.get('next')), request.url)
      return NextResponse.redirect(url)
    }
    return NextResponse.next()
  }

  const roomCode = /^\/room\/([A-Za-z0-9]{5})(?:\/|$)/.exec(pathname)?.[1]?.toUpperCase()
  const pass = () => {
    if (!roomCode) return NextResponse.next()
    const headers = new Headers(request.headers)
    headers.set('x-fb-room', roomCode)
    return NextResponse.next({ request: { headers } })
  }
  // a finished tale's storybook is a public keepsake page (data comes from the backend's public /storybook endpoint)
  if (/^\/room\/[A-Za-z0-9]{5}\/chronicle\/?$/.test(pathname)) return pass()
  // link previews: generated share images are public, and chat-app crawlers (which never carry a cookie)
  // may read a room page's <head> — the page itself only renders client-side and the API stays JWT-gated
  if (/\/(opengraph|twitter)-image/.test(pathname) || bot) return pass()
  if (!marker && (pathname.startsWith('/lobby') || pathname.startsWith('/room'))) {
    const url = new URL('/', request.url)
    url.searchParams.set('next', pathname)
    return NextResponse.redirect(url)
  }
  return pass()
}

export const config = { matcher: ['/', '/lobby/:path*', '/room/:path*'] }
