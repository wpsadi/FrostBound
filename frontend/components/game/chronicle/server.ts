/**
 * Server-side data for the storybook's link preview (opengraph-image + generateMetadata).
 * Prefers the PROPOSED public GET /api/rooms/:code/storybook (finished rooms only); until the backend has it,
 * falls back to the existing public invite card (title, theme, host, headcount) — never a member endpoint.
 */
import { fetchInvite } from '@/app/_invite/invite'
import { apiBase } from "@/lib/endpoint"
import { buildBook, coverStatsLine, type Mood, type PublicStorybook } from './model'



export type CoverInfo = {
  code: string
  mood: Mood
  title: string
  tagline: string
  friends: string[]
  /** avatar body colours, one bauble per friend on the card's tree */
  colors: string[]
  /** "5 days · 12 stations · 48 snowballs" when the public storybook is available */
  stats: string | null
  win: boolean | null
  finished: boolean
}

async function fetchStorybook(code: string): Promise<PublicStorybook | null> {
  try {
    const res = await fetch(`${apiBase()}/api/rooms/${code}/storybook`, { next: { revalidate: 60 }, signal: AbortSignal.timeout(2500) })
    if (!res.ok) return null
    const p = (await res.json()) as PublicStorybook
    return p && Array.isArray(p.members) && Array.isArray(p.days) ? p : null
  } catch {
    return null
  }
}

export async function fetchCover(code: string): Promise<CoverInfo | null> {
  const CODE = code.toUpperCase()
  if (!/^[A-Z0-9]{5}$/.test(CODE)) return null
  const p = await fetchStorybook(CODE)
  if (p) {
    const b = buildBook(p)
    return {
      code: CODE, mood: b.mood, title: b.title, tagline: b.tagline || b.hook,
      friends: b.members.map((m) => m.username), colors: b.members.map((m) => m.avatar?.body ?? '#c9473f'),
      stats: coverStatsLine(b.totals), win: b.result ? b.result.win : null, finished: !!b.result,
    }
  }
  const inv = await fetchInvite(CODE)
  if (!inv) return null
  return {
    code: CODE, mood: inv.theme === 'dark' ? 'spooky' : 'cosy', title: inv.title, tagline: inv.tagline,
    friends: inv.host ? [inv.host] : [], colors: [], stats: null, win: null, finished: inv.status === 'finished',
  }
}

/** "Mira, Tom & Juno" — or "Mira & friends" while only the host is known (invite fallback). */
export function coverFriendsLine(c: CoverInfo): string {
  const n = c.friends
  if (!n.length) return 'a band of friends'
  if (n.length === 1) return c.stats ? n[0]! : `${n[0]} & friends`
  return `${n.slice(0, -1).join(', ')} & ${n[n.length - 1]}`
}
