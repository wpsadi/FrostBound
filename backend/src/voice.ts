// Realtime voice relay ("the room is the call"). The wire contract is in docs/VOICE.md, so keep the two in sync.
// Audio frames are forwarded as-is and never decoded, recorded, stored or logged. Only counts are kept.
// Voice sockets share Bun's single websocket handler with /ws: ws.ts sends anything with data.voice here.
import type { ServerWebSocket } from 'bun'
import { UsersRepo } from './repo'
import type { CompanionStored } from './game/companionView'
import * as R from './game/rooms'
import { VOICE_PET_SLOT_BASE, type VoiceRosterPet, type VoiceRosterSlot } from './game/protocol'
import type { WsData } from './ws'

type WS = ServerWebSocket<WsData>
export type VoiceData = {
  slot: number
  inCall: boolean
  mic: boolean
  muted: boolean
  deaf: boolean
  speaking: boolean
  buckets: Record<string, { n: number; t: number }>
  errAt: number
  dead?: boolean
}

/** `host` / `comps` are relay metadata re-read from the database on open + every sweep (never authoritative game state). */
type VRoom = { code: string; socks: Map<string, WS>; hostMuted: Set<string>; host: string | null; petSig: string; comps?: Record<string, CompanionStored> }

const MAX_SLOTS = 6
const MAX_FRAME = 1200
const IN_HDR = 7, OUT_HDR = 8
const BACKPRESSURE = 64 * 1024
const SWEEP_MS = 2000

const rooms = new Map<string, VRoom>() // room code → voice room
const byUser = new Map<number, WS>() // user id → their one voice socket (across rooms)
/** Counters only (exposed via voiceStats for tests / health). */
export const stats = { framesIn: 0, framesOut: 0, dropped: 0, backpressured: 0, opened: 0, revoked: 0 }

function sendJson(ws: WS, msg: unknown) { try { ws.send(JSON.stringify(msg)) } catch { /* closed */ } }

function bucket(v: VoiceData, key: string, perSec: number, burst: number, now: number) {
  const b = (v.buckets[key] ??= { n: burst, t: now })
  b.n = Math.min(burst, b.n + ((now - b.t) / 1000) * perSec); b.t = now
  if (b.n < 1) return false
  b.n -= 1
  return true
}

const canTalk = (vr: VRoom, username: string, v: VoiceData) => v.inCall && v.mic && !v.muted && !vr.hostMuted.has(username)

/** the room's host name + pets, read fresh from the database (null = no such room) */
async function roomMeta(code: string): Promise<{ host: string | null; comps?: Record<string, CompanionStored> } | null> {
  const room = await R.readRoom(code)
  return room ? { host: room.users.get(room.hostId)?.username ?? null, comps: room.state.companions } : null
}

/**
 * Companion pets in the call: one per owner who is IN the call right now (a listen-only owner has no pet in it), so a pet
 * joins and leaves the roster together with its owner. Pets carry no audio; they take slots VOICE_PET_SLOT_BASE + n.
 */
function petSlots(vr: VRoom): VoiceRosterPet[] {
  const comps = vr.comps
  if (!comps) return []
  const t = Date.now()
  const out: VoiceRosterPet[] = []
  const owners = [...vr.socks.entries()].filter(([, ws]) => ws.data.voice!.inCall).sort((a, b) => a[1].data.voice!.slot - b[1].data.voice!.slot)
  for (const [owner] of owners) {
    const c = comps[owner]
    if (!c || c.expiresAt <= t) continue
    out.push({ slot: VOICE_PET_SLOT_BASE + out.length, user: c.id, kind: 'pet', owner, name: c.name, petKind: c.kind, inCall: true, mic: false, muted: false, deaf: false, hostMuted: false, speaking: false })
  }
  return out
}
const petSig = (pets: VoiceRosterPet[]) => pets.map((p) => `${p.user}|${p.owner}|${p.name}|${p.petKind}`).join(',')

function roster(vr: VRoom) {
  const people: VoiceRosterSlot[] = [...vr.socks.entries()].map(([user, ws]) => {
    const v = ws.data.voice!
    return { slot: v.slot, user, inCall: v.inCall, mic: v.mic, muted: v.muted, deaf: v.deaf, hostMuted: vr.hostMuted.has(user), speaking: v.speaking }
  }).sort((a, b) => a.slot - b.slot)
  const pets = petSlots(vr)
  vr.petSig = petSig(pets)
  return JSON.stringify({ t: 'roster', host: vr.host, slots: [...people, ...pets] })
}
function broadcast(vr: VRoom, json: string, except?: WS) {
  for (const ws of vr.socks.values()) if (ws !== except) { try { ws.send(json) } catch { /* closed */ } }
}
const pushRoster = (vr: VRoom) => broadcast(vr, roster(vr))

function setSpeaking(vr: VRoom, username: string, v: VoiceData, value: boolean) {
  if (v.speaking === value) return
  v.speaking = value
  broadcast(vr, JSON.stringify({ t: 'speaking', slot: v.slot, user: username, value }))
}

/** Upgrade data for /voice (index.ts). The membership check happens again in open() and is enforced afterwards. */
export function voiceUpgradeData(user: { id: number; username: string }, code: string, listen: boolean): WsData {
  return {
    userId: user.id, username: user.username, code,
    voice: { slot: -1, inCall: !listen, mic: true, muted: false, deaf: false, speaking: false, buckets: {}, errAt: 0 },
  }
}

export async function voiceOpen(ws: WS) {
  const { userId, username, code } = ws.data
  const v = ws.data.voice!
  const [user, meta] = await Promise.all([UsersRepo.byId(userId), roomMeta(code)])
  if (v.dead) return // closed while the database was being read
  if (!user || user.room_code !== code || !meta) { v.dead = true; sendJson(ws, { t: 'error', message: 'Join the room first' }); ws.close(4003, 'not a member'); return }
  let vr = rooms.get(code)
  if (!vr) rooms.set(code, (vr = { code, socks: new Map(), hostMuted: new Set(), host: meta.host, petSig: '', comps: meta.comps }))
  else { vr.host = meta.host; vr.comps = meta.comps }
  // one voice socket per user: the newcomer takes over the old socket's slot
  const prev = byUser.get(userId)
  if (prev && prev !== ws) {
    const pv = prev.data.voice!
    const sameRoom = prev.data.code === code && rooms.get(code)?.socks.get(username) === prev
    if (sameRoom) { v.slot = pv.slot; vr.socks.delete(username) }
    else detach(prev)
    pv.dead = true
    try { prev.close(4000, 'replaced') } catch { /* closed */ }
    // the old socket was in the call and this one isn't: the others hear them leave
    if (sameRoom && pv.inCall && !v.inCall) broadcast(vr, JSON.stringify({ t: 'left', user: username, slot: v.slot }))
    if (sameRoom && !pv.inCall && v.inCall) broadcast(vr, JSON.stringify({ t: 'joined', user: username, slot: v.slot }))
    if (sameRoom && pv.speaking) broadcast(vr, JSON.stringify({ t: 'speaking', slot: v.slot, user: username, value: false }))
  } else if (vr.socks.has(username)) {
    // a stale entry with no byUser link: free it
    vr.socks.get(username)!.data.voice!.dead = true
    vr.socks.delete(username)
  }
  if (v.slot < 0) {
    const used = new Set([...vr.socks.values()].map((s) => s.data.voice!.slot))
    for (let i = 0; i < MAX_SLOTS; i++) if (!used.has(i)) { v.slot = i; break }
  }
  if (v.slot < 0) { v.dead = true; sendJson(ws, { t: 'error', message: 'The call is full' }); ws.close(4009, 'call full'); if (!vr.socks.size) rooms.delete(code); return }
  const fresh = !prev || prev.data.code !== code
  vr.socks.set(username, ws)
  byUser.set(userId, ws)
  stats.opened++
  if (fresh && v.inCall) broadcast(vr, JSON.stringify({ t: 'joined', user: username, slot: v.slot }), ws)
  pushRoster(vr)
  ensureSweep()
}

/** Drop a socket from its voice room (close or revoke). Returns true if it was the active socket. */
function detach(ws: WS, announce = true): boolean {
  const { code, username, userId } = ws.data
  const v = ws.data.voice!
  if (byUser.get(userId) === ws) byUser.delete(userId)
  const vr = rooms.get(code)
  if (!vr || vr.socks.get(username) !== ws) return false
  vr.socks.delete(username)
  if (!vr.socks.size) { rooms.delete(code); return true }
  if (announce) {
    if (v.speaking) broadcast(vr, JSON.stringify({ t: 'speaking', slot: v.slot, user: username, value: false }))
    if (v.inCall) broadcast(vr, JSON.stringify({ t: 'left', user: username, slot: v.slot }))
    pushRoster(vr)
  }
  return true
}

export function voiceClose(ws: WS) {
  const v = ws.data.voice!
  v.dead = true
  detach(ws)
}

/** A companion was paired, replaced, renamed or unpaired / expired in `code`: refresh the roster only if the pets in the call changed. */
export async function voicePetsChanged(code: string) {
  const vr = rooms.get(code)
  if (!vr) return
  const meta = await roomMeta(code).catch(() => null)
  if (!meta || !rooms.has(code)) return
  vr.comps = meta.comps
  if (meta.host !== vr.host) { vr.host = meta.host; pushRoster(vr); return }
  if (petSig(petSlots(vr)) !== vr.petSig) pushRoster(vr)
}

/** A member stopped belonging to `code` (left, moved to another room, kicked): cut their voice at once. */
export function voiceRevoke(code: string, username: string) {
  const ws = rooms.get(code)?.socks.get(username)
  if (!ws) return
  stats.revoked++
  ws.data.voice!.dead = true
  detach(ws)
  sendJson(ws, { t: 'error', message: 'You are no longer in this room' })
  try { ws.close(4001, 'left') } catch { /* closed */ }
}

function relay(ws: WS, buf: Uint8Array) {
  const { code, username } = ws.data
  const v = ws.data.voice!
  const vr = rooms.get(code)
  const now = performance.now()
  if (!vr || v.dead || vr.socks.get(username) !== ws) return
  // the rate cap applies to every frame the socket sends, valid or not
  if (!bucket(v, 'audio', 60, 20, now)) { stats.dropped++; return }
  const len = buf.byteLength
  if (len <= IN_HDR || len > MAX_FRAME || (buf[0] !== 1 && buf[0] !== 2) || !canTalk(vr, username, v)) { stats.dropped++; return }
  stats.framesIn++
  if (vr.socks.size < 2) return
  const out = new Uint8Array(len + 1)
  out[0] = buf[0]!; out[1] = v.slot
  out.set(buf.subarray(1), 2) // seq, timestamp and payload are forwarded untouched
  for (const [name, l] of vr.socks) {
    if (l === ws) continue
    const lv = l.data.voice!
    if (!lv.inCall || lv.deaf || lv.dead || name === username) continue
    if (l.getBufferedAmount() > BACKPRESSURE) { stats.backpressured++; continue }
    try { l.send(out); stats.framesOut++ } catch { /* closed */ }
  }
}

// text limits, following the /ws pattern: [per second, burst]
const LIMITS: Record<string, [number, number]> = { state: [5, 10], hostmute: [2, 6], speaking: [5, 5], ping: [2, 5] }
const bool = (x: unknown): x is boolean => typeof x === 'boolean'

function fail(ws: WS, message: string) {
  const v = ws.data.voice!
  const now = Date.now()
  if (now - v.errAt < 1000) return
  v.errAt = now
  sendJson(ws, { t: 'error', message })
}

function onText(ws: WS, raw: string) {
  const { code, username, userId } = ws.data
  const v = ws.data.voice!
  const vr = rooms.get(code)
  if (!vr || v.dead || vr.socks.get(username) !== ws) return
  if (raw.length > 512) return
  let m: Record<string, unknown>
  try { m = JSON.parse(raw) } catch { return }
  if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.t !== 'string' || !(m.t in LIMITS)) return
  const now = performance.now()
  const lim = LIMITS[m.t]!
  if (!bucket(v, '*', 20, 40, now) || !bucket(v, m.t, lim[0], lim[1], now)) { if (m.t !== 'speaking') fail(ws, 'Easy there — the snow needs a moment to settle!'); return }
  switch (m.t) {
    case 'ping': {
      if (typeof m.at !== 'number' || !Number.isFinite(m.at)) return
      sendJson(ws, { t: 'pong', at: m.at, serverAt: Date.now() })
      break
    }
    case 'state': {
      if (!bool(m.mic) || !bool(m.muted) || !bool(m.deaf) || (m.inCall !== undefined && !bool(m.inCall))) return
      const wasIn = v.inCall
      const inCall = m.inCall === undefined ? v.inCall : m.inCall
      if (v.mic === m.mic && v.muted === m.muted && v.deaf === m.deaf && v.inCall === inCall) return
      v.mic = m.mic; v.muted = m.muted; v.deaf = m.deaf; v.inCall = inCall
      if (!canTalk(vr, username, v)) setSpeaking(vr, username, v, false)
      if (wasIn !== inCall) broadcast(vr, JSON.stringify({ t: inCall ? 'joined' : 'left', user: username, slot: v.slot }), ws)
      pushRoster(vr)
      break
    }
    case 'speaking': {
      if (!bool(m.value)) return
      setSpeaking(vr, username, v, m.value && canTalk(vr, username, v))
      break
    }
    case 'hostmute': {
      if (typeof m.user !== 'string' || m.user.length > 40 || !bool(m.value)) return
      const targetName = m.user, muteOn = m.value
      void (async () => {
        const [room, me, target] = await Promise.all([R.readRoom(code), UsersRepo.byId(userId), UsersRepo.byName(targetName)])
        if (!room || !me || room.hostId !== userId || me.room_code !== code) { fail(ws, 'Only the host can mute friends'); return }
        if (!target || target.room_code !== code) { fail(ws, 'No such friend in this room'); return }
        vr.host = me.username
        if (vr.hostMuted.has(targetName) === muteOn) return
        if (muteOn) vr.hostMuted.add(targetName); else vr.hostMuted.delete(targetName)
        const tws = vr.socks.get(targetName)
        if (tws && muteOn) setSpeaking(vr, targetName, tws.data.voice!, false)
        pushRoster(vr)
      })().catch(() => {})
      break
    }
  }
}

export function voiceMessage(ws: WS, raw: string | Buffer) {
  if (typeof raw === 'string') onText(ws, raw)
  else relay(ws, raw)
}

// Safety net: membership and host changes made by any path (including future ones such as a kick) take
// effect within SWEEP_MS. The left / moved paths in rooms.ts call voiceRevoke immediately.
let sweepTimer: ReturnType<typeof setInterval> | null = null
function ensureSweep() {
  if (sweepTimer) return
  let busy = false
  sweepTimer = setInterval(() => {
    if (!rooms.size) { clearInterval(sweepTimer!); sweepTimer = null; return }
    if (busy) return
    busy = true
    void (async () => {
      for (const vr of [...rooms.values()]) {
        for (const [name, ws] of [...vr.socks]) {
          const u = await UsersRepo.byId(ws.data.userId)
          if (!u || u.room_code !== vr.code) voiceRevoke(vr.code, name)
        }
        if (rooms.has(vr.code)) await voicePetsChanged(vr.code)
      }
    })().catch(() => {}).finally(() => { busy = false })
  }, SWEEP_MS)
}

R.onMemberGone(voiceRevoke)

export function voiceStats() {
  let sockets = 0
  for (const vr of rooms.values()) sockets += vr.socks.size
  return { rooms: rooms.size, sockets, ...stats }
}
