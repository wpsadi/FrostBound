import { headers } from "next/headers"
import { apiBase } from "@/lib/endpoint"

/** Mirrors the backend's public GET /api/rooms/:code/invite (backend/src/index.ts). */
export type Invite = {
  code: string
  title: string
  tagline: string
  theme: "light" | "dark"
  host: string | null
  members: number
  status: "lobby" | "playing" | "finished"
  seatsLeft: number
}



/** Server-side fetch of a room's public invite card. Never throws: unknown code / backend down → null. */
export async function fetchInvite(code: string): Promise<Invite | null> {
  if (!/^[A-Za-z0-9]{5}$/.test(code)) return null
  try {
    const res = await fetch(`${apiBase()}/api/rooms/${code.toUpperCase()}/invite`, {
      next: { revalidate: 30 },
      signal: AbortSignal.timeout(2500),
    })
    if (!res.ok) return null
    return (await res.json()) as Invite
  } catch {
    return null
  }
}

/** Room code from a login `?next=/room/CODE` deep link, if any. */
export function roomFromNext(next: string | string[] | undefined): string | null {
  const m = typeof next === "string" ? /^\/room\/([A-Za-z0-9]{5})(?:\/chronicle\/?)?$/.exec(next) : null
  return m ? m[1]!.toUpperCase() : null
}

/**
 * Absolute origin for link-preview URLs (og:image must be absolute).
 * The gateway forwards x-forwarded-proto as "http" even when TLS is terminated in front of it,
 * so any public host (no port, not localhost/IP) is assumed to be https. SITE_URL overrides.
 */
export async function siteOrigin(): Promise<URL | undefined> {
  if (process.env.SITE_URL) {
    try { return new URL(process.env.SITE_URL) } catch { /* fall through */ }
  }
  const h = await headers()
  const host = (h.get("x-forwarded-host") ?? h.get("host"))?.split(",")[0]?.trim()
  if (!host) return undefined
  const local = /^(localhost|127\.|\[?::1|10\.|192\.168\.)/.test(host) || /:\d+$/.test(host)
  const proto = local ? (h.get("x-forwarded-proto")?.split(",")[0]?.trim() || "http") : "https"
  try { return new URL(`${proto}://${host}`) } catch { return undefined }
}

/** Human line for a room's door: who's waiting and whether there's still a seat. */
export function inviteLine(inv: Invite): string {
  const host = inv.host ?? "friends"
  if (inv.status === "finished") return `${host} & friends finished this tale`
  if (inv.seatsLeft <= 0) return `${host} & friends — the hall is full`
  return `Join ${host} & friends`
}

export function inviteDescription(inv: Invite): string {
  const seats = inv.seatsLeft === 1 ? "1 seat left" : `${inv.seatsLeft} seats left`
  const state = inv.status === "finished" ? "This tale has been told." : inv.seatsLeft <= 0 ? "The hall is full." : inv.status === "playing" ? `The adventure is under way — ${seats}.` : `${seats} by the fire.`
  return `${inv.tagline} ${inv.host ?? "A friend"} invited you to a five-day Christmas adventure in Frostbound. ${state}`
}

/**
 * URL of the room's generated opengraph-image. Next suffixes metadata routes that live in a route group
 * with a djb2 hash of the parent path ("/(game)/room/[code]" → "opengraph-image-t3p2ul"); same algorithm
 * as next/dist/lib/metadata/get-metadata-route.js. If the room folder moves, update `parent`.
 */
export function roomOgPath(code: string): string {
  const parent = "/(game)/room/[code]"
  let h = 5381
  for (let i = 0; i < parent.length; i++) h = ((h << 5) + h + parent.charCodeAt(i)) & 0xffffffff
  return `/room/${code}/opengraph-image-${(h >>> 0).toString(36).slice(0, 6)}`
}
