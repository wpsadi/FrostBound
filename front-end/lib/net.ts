'use client'
import type { ClientMsg, ServerMsg } from './game/protocol'
import { getToken, wsUrls } from './api'
import { useGame, players, nextId, companionBus, liveScenes, type ClientWay, type ChatMsg } from './store'
import type { CompanionPublic, CompanionServerMsg, CompanionControl } from '@/components/world2d/companion/types'
import { sfx } from './audio/sfx'
import { stripStage } from './stage'
import { addNote } from './voice/notes'
import { handleCollab } from './collab'
import { handleBuddy } from './buddy'
import { handleFrolic } from './frolic'
import { chatText, emitChatTr, showOriginalNow } from './chatTranslate'
import { currentLang, tNow } from './i18n/client'
import type { DictKey } from './i18n/dict'

let ws: WebSocket | null = null
let roomCode: string | null = null
let retry = 0
let retryTimer: ReturnType<typeof setTimeout> | null = null
let pingTimer: ReturnType<typeof setInterval> | null = null
let closedByUs = false
let cand = 0 // which candidate endpoint we're trying
let goodUrl: string | null = null // first endpoint that delivered a room — stick to it

export function send(msg: ClientMsg) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg))
}

export function connect(code: string) {
  disconnect()
  closedByUs = false
  roomCode = code
  retry = 0
  useGame.setState({ net: { state: 'connecting', attempt: 0 } })
  open()
}

/** Manual "try again" from the UI: reconnect immediately. */
export function retryNow() {
  if (!roomCode) return
  const code = roomCode
  connect(code)
}

const CLOSE_REASON: Record<number, DictKey> = {
  1006: 'toast.net.dropped',
  1011: 'toast.net.unreachable',
  4000: 'toast.net.otherTab',
  4001: 'toast.net.noLongerMember',
  4003: 'toast.net.notMember',
}

function scheduleRetry(reason: string) {
  retry = Math.min(retry + 1, 8)
  useGame.setState({ net: { state: 'reconnecting', attempt: retry, reason } })
  console.warn(`[net] ${reason} — retry #${retry}`)
  if (retryTimer) clearTimeout(retryTimer)
  retryTimer = setTimeout(open, Math.min(8000, 400 * 2 ** retry))
}

function open() {
  const token = getToken()
  if (!token || !roomCode) return
  let sock: WebSocket
  const urls = wsUrls(token, roomCode)
  const url = goodUrl && urls.includes(goodUrl) ? goodUrl : urls[cand % urls.length]!
  try { sock = new WebSocket(url) } catch (e) { cand++; scheduleRetry(tNow('toast.net.wsFailed', { message: (e as Error).message })); return }
  ws = sock
  let myPing: ReturnType<typeof setInterval> | null = null
  let gotSnapshot = false
  // an open socket that never delivers the room is as bad as no socket → recycle it
  const stall = setTimeout(() => { if (ws === sock && !gotSnapshot) { console.warn('[net] no snapshot within 6s'); sock.close() } }, 6000)
  sock.onopen = () => {
    // the server replays chat + who-is-inside-which-station on every (re)connect, so start those fresh
    useGame.setState({ connected: true, chat: [], presence: {} })
    myPing = setInterval(() => { if (sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify({ t: 'ping' })) }, 25000)
    pingTimer = myPing
  }
  sock.onmessage = (e) => {
    try {
      const m = JSON.parse(String(e.data)) as ServerMsg
      if (m.t === 'snapshot' && !gotSnapshot) { gotSnapshot = true; retry = 0; goodUrl = url; useGame.setState({ net: { state: 'open', attempt: 0 } }) }
      handle(m)
    } catch (err) { console.error(err) }
  }
  sock.onerror = () => console.warn('[net] websocket error')
  sock.onclose = (ev) => {
    clearTimeout(stall)
    if (myPing) clearInterval(myPing)
    if (ws !== sock) return
    useGame.setState({ connected: false })
    if (closedByUs) return
    const rk = CLOSE_REASON[ev.code]
    const reason = rk ? tNow(rk) : ev.reason ? tNow('toast.net.closedWithReason', { code: ev.code, reason: ev.reason }) : tNow('toast.net.closed', { code: ev.code })
    if (ev.code === 4001 || ev.code === 4003) { useGame.setState({ net: { state: 'kicked', attempt: retry, reason } }); return }
    if (ev.code === 4000) { useGame.setState({ net: { state: 'replaced', attempt: retry, reason } }); return }
    if (!gotSnapshot && !goodUrl) { cand++; console.warn(`[net] ${url.split('?')[0]} failed (${reason}) — trying next endpoint`) }
    scheduleRetry(reason)
  }
}

export function disconnect() {
  closedByUs = true
  if (retryTimer) clearTimeout(retryTimer)
  if (pingTimer) clearInterval(pingTimer)
  ws?.close()
  ws = null
  players.map.clear()
  players.version++
}

/** Pause / resume / unpair my AI companion, or let it vote. */
export function companionControl(action: CompanionControl['action'], value?: boolean) {
  send({ t: 'companion:control', action, ...(value === undefined ? {} : { value }) } as unknown as ClientMsg)
}

/** Room snapshots / patches may carry the full companion list. */
function syncCompanions(list: unknown) {
  if (!Array.isArray(list)) return
  const next: Record<string, CompanionPublic> = {}
  for (const c of list as CompanionPublic[]) if (c && typeof c.id === 'string') next[c.id] = c
  useGame.setState({ companions: next })
}

/** companion:update / companion:gone / companion:act — true when handled. */
function handleCompanion(m: CompanionServerMsg): boolean {
  switch (m.t) {
    case 'companion:update': {
      const c = m.companion
      if (!c?.id) return true
      useGame.setState({ companions: { ...useGame.getState().companions, [c.id]: c } })
      return true
    }
    case 'companion:gone': {
      const cur = useGame.getState().companions
      if (!cur[m.id]) return true
      const next = { ...cur }
      delete next[m.id]
      useGame.setState({ companions: next })
      return true
    }
    case 'companion:act': {
      companionBus.emit(m)
      // a pet's own line shows up in the room chat (with its name and a paw badge); chat:tr {id} translates it like any other line
      const text = m.action === 'chat' && typeof m.data?.text === 'string' ? m.data.text : ''
      const pet = text ? useGame.getState().companions[m.id] : undefined
      if (text) {
        const g = useGame.getState()
        const id = m.data.id != null ? String(m.data.id) : undefined
        if (!(id && g.chat.some((c) => c.id === id)))
          useGame.setState({ chat: [...g.chat.slice(-80), { u: `${pet?.name ?? 'Companion'} (${(pet?.owner ?? m.owner)}'s companion)`, text, at: Date.now(), id, src: m.data.src as ChatMsg['src'], pet: true }] })
      }
      return true
    }
  }
  return false
}

function handle(m: ServerMsg) {
  const g = useGame.getState()
  if (typeof m.t === 'string' && m.t.startsWith('companion:') && handleCompanion(m as unknown as CompanionServerMsg)) return
  if (handleCollab(m)) return // overheard villagers, clue-board pins, calls for help (lib/collab.ts)
  if (handleBuddy(m)) return // the solo player's villager friend (lib/buddy.ts)
  switch (m.t) {
    case 'snapshot':
      useGame.setState({ room: { ...m.room, way: m.room.way as ClientWay } })
      syncCompanions((m.room as { companions?: unknown }).companions)
      break
    case 'patch': {
      const cur = g.room
      if (!cur) return
      useGame.setState({ room: { ...cur, ...m.room, way: cur.way } })
      if ('companions' in m.room) syncCompanions((m.room as { companions?: unknown }).companions)
      break
    }
    case 'presence':
      players.map.clear()
      for (const p of m.players) players.map.set(p.u, { ...p, target: p.p, lastAt: performance.now() })
      players.version++
      break
    case 'joined':
      players.map.set(m.player.u, { ...m.player, target: m.player.p, lastAt: performance.now() })
      players.version++
      if (m.player.u !== g.user?.username) { g.toast(tNow('toast.arrived', { name: m.player.u }), 'info'); sfx.play('chime') }
      break
    case 'left':
      players.map.delete(m.u)
      players.version++
      break
    case 'moved': {
      const p = players.map.get(m.u)
      if (p) { p.target = m.p; p.r = m.r; p.anim = m.anim; p.lastAt = performance.now() }
      break
    }
    case 'vnote': addNote(m); break
    case 'chat': {
      const line = { u: m.u, text: m.text, at: m.at, id: m.id, src: m.src, tr: m.tr, ...(m.toPet ? { toPet: m.toPet } : {}) }
      useGame.setState({
        chat: [...g.chat.slice(-80), line],
        bubbles: Date.now() - m.at < 10000 ? { ...g.bubbles, [m.u]: { text: chatText(line, currentLang(), showOriginalNow()), at: Date.now(), id: m.id } } : g.bubbles,
      })
      if (m.u !== g.user?.username && Date.now() - m.at < 3000) sfx.play('pop', { volume: 0.4 })
      break
    }
    case 'chat:tr': {
      // merge the translation into its line (and the speaker's bubble, if it is still that line)
      emitChatTr(m)
      let i = g.chat.length - 1
      while (i >= 0 && g.chat[i]!.id !== m.id) i--
      if (i < 0) break
      // the line object keeps its identity on purpose (UI code spots NEW lines by identity: unread counts, peeks,
      // shouts); only its tr is swapped and the array is new, so lists still re-render
      const old = g.chat[i]!
      old.tr = { ...old.tr, [m.lang]: m.text }
      const chat = g.chat.slice()
      const b = g.bubbles[old.u]
      const reb = b && b.id === m.id && m.lang === currentLang() && !showOriginalNow()
      useGame.setState({ chat, ...(reb ? { bubbles: { ...g.bubbles, [old.u]: { ...b, text: m.text } } } : {}) })
      break
    }
    case 'emote':
      useGame.setState({ emotes: { ...g.emotes, [m.u]: { emoji: m.emoji, at: Date.now() } } })
      break
    case 'snowball':
      useGame.setState({ snowballs: [...g.snowballs.slice(-12), { id: nextId(), u: m.u, from: m.from, dir: m.dir, t0: Date.now() }] })
      sfx.play('whoosh', { volume: 0.5 })
      break
    case 'hit':
      if (m.target === g.user?.username) { useGame.setState({ hitFx: Date.now() }); g.toast(tNow('toast.snowballHit', { name: m.u }), 'info') }
      sfx.play('splat', { volume: 0.6 })
      break
    case 'act:presence':
      useGame.setState({ presence: { ...g.presence, [m.activityId]: m.users } })
      break
    case 'act:shared':
      useGame.setState({ shared: { ...g.shared, [m.activityId]: m.state } })
      break
    case 'act:result':
      useGame.setState({ results: { ...g.results, [m.activityId]: { ok: m.ok, message: m.message, feedback: m.feedback ? stripStage(m.feedback) : m.feedback, by: m.by, meterDelta: m.meterDelta, at: Date.now() } } })
      if (m.ok) {
        sfx.play('success')
        // friends' solves already get a FriendRibbon; the toast is for solves you were part of
        const meName = g.user?.username
        const mine = !!meName && (m.by === meName || !!g.room?.activities[m.activityId]?.by?.includes(meName) || !!g.presence[m.activityId]?.includes(meName))
        if (mine) g.toast(m.by === meName ? tNow('toast.crackedYou', { message: m.message, delta: m.meterDelta }) : tNow('toast.cracked', { name: m.by, message: m.message, delta: m.meterDelta }), 'good')
      }
      else if (m.by === g.user?.username) sfx.play('fail')
      break
    case 'toast':
      g.toast(stripStage(m.text), m.tone)
      if (m.tone === 'magic') sfx.play('magic')
      break
    case 'cutscene':
      if (m.id) liveScenes.add(m.id)
      useGame.setState({ cutscenes: [...g.cutscenes, { id: nextId(), title: m.title, text: m.text, ambience: m.ambience, sid: m.id, headAt: g.cutscenes.length ? undefined : Date.now() }] })
      sfx.play('open')
      break
    case 'cutscene:update': {
      // swap in the narrator's personalised text: always for a queued page, for the visible one only while it is still typing
      const i = g.cutscenes.findIndex((c) => c.sid && c.sid === m.id)
      const cur = g.cutscenes[i]
      if (!cur || !m.text) break
      const typing = i > 0 || Date.now() - (cur.headAt ?? 0) < (cur.text.length / 2) * 22 + 150
      if (!typing) break
      useGame.setState({ cutscenes: g.cutscenes.map((c, j) => (j === i ? { ...c, text: stripStage(m.text) } : c)) })
      break
    }
    case 'prank':
      useGame.setState({ prankFx: { prank: m.prank, at: Date.now() } })
      g.toast(tNow('toast.mischief', { prank: m.prank }), 'magic')
      break
    case 'decor:placed': {
      // show it right away; the room patch with the authoritative box follows a tick later
      const cur = g.room
      const dec = cur?.decor
      if (cur && dec && !dec.placed.some((p) => p.id === m.d.id)) {
        const inv = { ...dec.inv }
        const left = (inv[m.d.kind] ?? 0) - 1
        if (left > 0) inv[m.d.kind] = left
        else delete inv[m.d.kind]
        useGame.setState({ room: { ...cur, decor: { ...dec, inv, placed: [...dec.placed, m.d] } } })
      }
      useGame.setState({ decorFx: { d: m.d, at: Date.now() }, ...(m.d.by === g.user?.username ? { decorMode: null } : {}) })
      break
    }
    case 'decor:gift':
      useGame.setState({ decorGift: { kinds: m.kinds, by: m.by, at: Date.now() } })
      break
    case 'frolic:state':
    case 'frolic:end':
      handleFrolic(m)
      break
    case 'bell':
      useGame.setState({ bellFx: { u: m.u, n: m.n, need: m.need, at: Date.now() } })
      sfx.play('bell', { volume: m.u === g.user?.username ? 0.8 : 0.45 })
      break
    case 'welcome':
      if (m.u !== g.user?.username) useGame.setState({ welcome: { u: m.u, day: m.day, at: Date.now() } })
      break
    case 'error':
      g.toast(m.message, 'bad')
      useGame.setState({ errorSeq: g.errorSeq + 1 }) // nudge overlays out of busy state
      break
  }
}
