// E2E: two players, create room, join, start, solve day activities with real answers, vote, advance through all 5 days.
// By default it boots its OWN backend on a free random port with a throwaway SQLite file under /tmp/frostbound-qa
// (deleted on exit), AI off (--no-env-file, OPENAI_* stripped), so test users/rooms never leak into the real lobby.
// Set API=http://host:port to test an already-running server instead (E2E_PORT=… pins the spawned port).
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pickPort, testDb, aiOffEnv } from './testenv'
import { playToWin, HANDS_ON } from './lib/handson'
let server: ReturnType<typeof Bun.spawn> | null = null
const dbFile = await testDb('e2e')
function cleanup() {
  server?.kill()
}
process.on('exit', cleanup)
process.on('SIGINT', () => process.exit(130))
const PORT = pickPort(process.env.E2E_PORT)
if (!process.env.API) {
  server = Bun.spawn(['bun', '--no-env-file', 'src/index.ts'], { cwd: join(import.meta.dir, '..'), env: aiOffEnv({ PORT: String(PORT), DATABASE_URL: dbFile }), stdout: 'ignore', stderr: 'inherit' })
  let up = false
  for (let i = 0; i < 75; i++) {
    up = await fetch(`http://127.0.0.1:${PORT}/api/health`).then((r) => r.ok, () => false)
    if (up) break
    await Bun.sleep(200)
  }
  if (!up) { console.error(`e2e: backend did not come up on :${PORT}`); process.exit(2) }
}
const B = process.env.API ?? `http://127.0.0.1:${PORT}`
// optional argv[2] = way id (tests a specific tale); default = the server picks a random tale like the real lobby
const wantWay = process.argv[2] ? Number(process.argv[2]) : undefined
const suffix = Math.random().toString(36).slice(2, 7)
async function login(u: string) {
  const r = await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: 'secret1' }) })
  return (await r.json()).token as string
}
const api = (t: string, path: string, body?: unknown) => fetch(`${B}/api${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
// SOLO=1 → a single player plays all five days alone (the game must never require a second player)
const SOLO = !!process.env.SOLO
const tA = await login('ann_' + suffix), tB = SOLO ? '' : await login('bob_' + suffix)
const created = await (await api(tA, '/rooms', { ...(wantWay ? { wayId: wantWay } : {}), name: 'e2e', trickster: true })).json()
const { code, wayId } = created as { code: string; wayId: number; title: string }
console.log('tale', wayId, (created as { title: string }).title)
const loadWay = (id: number) => JSON.parse(readFileSync(new URL(`../data/ways/way-${String(id).padStart(3, '0')}.json`, import.meta.url), 'utf8'))
let way = loadWay(wayId)
console.log('room', code, SOLO ? '(solo)' : (await (await api(tB, `/rooms/${code}/join`, {})).json()))
let state: any = null
const msgs: any[] = []
function connect(t: string, name: string) {
  return new Promise<WebSocket>((res) => {
    const ws = new WebSocket(`${B.replace('http', 'ws')}/ws?token=${t}&room=${code}`)
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data))
      if (name === 'A') { if (m.t === 'snapshot') state = m.room; else if (m.t === 'patch') state = { ...state, ...m.room }; msgs.push(m) }
      if (m.t === 'error') console.log(name, 'ERROR', m.message)
      if (m.t === 'act:result' && name === 'A') console.log('  result', m.activityId, m.ok, m.message, m.feedback ?? '')
      if (m.t === 'cutscene' && name === 'A') console.log(' 🎬', m.title)
      if (m.t === 'toast' && name === 'A') console.log(' 🔔', m.text.slice(0, 100))
    }
    ws.onopen = () => res(ws)
  })
}
const A = await connect(tA, 'A'), Bw = SOLO ? A : await connect(tB, 'B')
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const send = (ws: WebSocket, m: unknown) => ws.send(JSON.stringify(m))
await wait(400)
// lobby: ready-up + (when no specific tale was requested) the host's reroll
send(Bw, { t: 'ready', ready: true }); await wait(300) // (solo: A readies up)
console.log('ready map', JSON.stringify(state.ready))
if (!wantWay) {
  send(A, { t: 'reroll' }); await wait(500)
  console.log('rerolled', wayId, '->', state.wayId)
  way = loadWay(state.wayId)
}
send(A, { t: 'start' }); await wait(400)
let stuck = false
// ---------- SOLO: the villager buddy (backend/src/game/villagerBuddy.ts) keeps the solo player company ----------
const buddyFail = (m: string) => { console.log('  !! buddy:', m); stuck = true }
function buddyBeforeVote(d: number) {
  const b = state.buddy
  if (!b?.with) return buddyFail(`no buddy walking with the solo player (${JSON.stringify(b)})`)
  const v = state.votes[String(d)] ?? {}
  if (!v[b.key]) return buddyFail(`day ${d}: the buddy did not light a lantern (${JSON.stringify(v)})`)
  if (!state.voteReasons?.[String(d)]?.[b.key]) return buddyFail(`day ${d}: the buddy gave no reason`)
  if (state.phase !== 'vote') return buddyFail(`day ${d}: the buddy's ballot closed the vote on its own`)
  console.log(`  🏮 ${b.key} votes ${v[b.key]} — “${state.voteReasons[String(d)][b.key]}”`)
}
function buddyAfterVote(d: number, opt: string) {
  const r = state.voteResults[String(d)]
  if (!r || state.phase !== 'twist') return buddyFail(`day ${d}: the vote did not close with one human (phase ${state.phase})`)
  if (r.optionId !== opt) return buddyFail(`day ${d}: the buddy overrode the player (${r.optionId} vs ${opt})`)
}
/** pairing an AI pet: the buddy says goodbye and steps aside; unpairing: it comes back */
async function petSwap() {
  const n0 = msgs.length
  const r = await api(tA, '/companion/pair', { kind: 'claude' })
  await wait(500)
  const bye = msgs.slice(n0).find((m) => m.t === 'buddy:say' && m.mood === 'bye')
  console.log(`  🐶 pet paired (${r.status}): buddy with=${state.buddy?.with} why=${state.buddy?.why} — “${bye?.text}”`)
  if (r.status !== 200 || state.buddy?.with !== false || state.buddy?.why !== 'pet' || !bye) buddyFail('did not step aside for the AI pet')
  const n1 = msgs.length
  await fetch(`${B}/api/companion/pair`, { method: 'DELETE', headers: { authorization: `Bearer ${tA}` } })
  await wait(500)
  const back = msgs.slice(n1).find((m) => m.t === 'buddy:say' && m.mood === 'back')
  console.log(`  🐶 pet gone: buddy with=${state.buddy?.with} — “${back?.text}”`)
  if (state.buddy?.with !== true || !back) buddyFail('did not come back after the pet left')
}
for (let d = 1; d <= 5; d++) {
  send(A, { t: 'advance' }); await wait(300) // intro -> activities
  console.log(`Day ${state.day} phase ${state.phase} meter ${state.meter}`)
  if (SOLO && d === 2) await petSwap()
  if (state.day !== d) { console.log(`  !! room is on day ${state.day}, expected ${d} — stopping`); stuck = true; break }
  for (const a of way.days[d - 1].activities) {
    let payload: any
    switch (a.kind) {
      case 'cipher': payload = { answer: a.data.plaintext }; break
      case 'riddle': payload = { answer: a.data.answer }; break
      case 'quiz': payload = { answer: a.data.questions.map((q: any) => q.answer) }; break
      case 'fib': payload = { answer: a.data.suspects.findIndex((s: any) => s.isLie) }; break
      case 'count': payload = { answer: a.data.answer }; break
      case 'sort': payload = { answer: a.data.items }; break
      case 'mix': payload = { answer: a.data.ingredients.filter((i: any) => i.correct).map((i: any) => i.name) }; break
      // a real-sized (but meaningless) drawing: judged by vision AI, passes on persistence if the AI says no
      case 'sketch': payload = { answer: { image: 'data:image/png;base64,iVBORw0KGgo' + 'A'.repeat(3000) } }; break
      case 'pitch': payload = { answer: 'I believe we should do this together because the clues, the footprints and the warm cocoa all point the same way, and every friend here has helped.' }; break
      default: payload = null // hands-on: really played below (shared game state → server verifies)
    }
    if (SOLO && d === 1 && a === way.days[0].activities[0]) { send(A, { t: 'act:enter', activityId: a.id }); await wait(6500) } // the buddy's aside (after its hello)
    // like a persistent player: try again (up to 5×) until the station is done
    if (!payload && (HANDS_ON as readonly string[]).includes(a.kind)) {
      const ws = d % 2 ? A : Bw, me = d % 2 || SOLO ? 'ann_' + suffix : 'bob_' + suffix
      await playToWin(a, { send: (m) => send(ws, m), wait, me, members: SOLO ? [me] : ['ann_' + suffix, 'bob_' + suffix] }, state?.shared?.[a.id] ?? {})
      await wait(900)
    }
    for (let tries = 0; payload && tries < 5 && state.activities[a.id].status !== 'done'; tries++) {
      send(d % 2 ? A : Bw, { t: 'act:submit', activityId: a.id, ...payload })
      await wait(a.kind === 'pitch' || a.kind === 'sketch' || a.kind === 'riddle' ? 9000 : 1200)
    }
  }
  await wait(500)
  console.log(`  after activities: tokens ${state.tokens} meter ${state.meter} statuses ${way.days[d - 1].activities.map((a: any) => state.activities[a.id].status)}`)
  if (d === 1) {
    // village decorations: day 1's stations filled the shared box; hang one, and the server refuses bad placements
    const inv = state.decor?.inv ?? {}
    console.log('  decor box', JSON.stringify(inv), 'earned', state.decor?.earned)
    const kind = Object.keys(inv).find((k) => k === 'lantern' || k === 'candles' || k === 'snowman')
    if (!kind) { console.log('  !! no ground decoration earned on day 1'); stuck = true }
    else {
      send(A, { t: 'move', p: [9, 0, 9], r: 0, anim: 'idle' }); await wait(150)
      const errs = () => msgs.filter((m) => m.t === 'error').length
      const e0 = errs()
      send(A, { t: 'decor:place', kind, x: 9.5, z: 9, spot: 'g:7' }); await wait(400)
      const placed = msgs.find((m) => m.t === 'decor:placed')
      console.log('  decor placed', JSON.stringify(placed?.d), 'now', state.decor?.placed?.length)
      send(A, { t: 'decor:place', kind, x: 9.5, z: 9, spot: 'g:7' }); await wait(400) // same spot (or none left)
      send(A, { t: 'decor:place', kind: 'wreath', x: 9.5, z: 9, spot: 'g:8' }); await wait(400) // wreath belongs on a door
      await wait(2200) // let the per-type rate limit refill so the next refusal is about distance
      send(A, { t: 'decor:place', kind, x: 30, z: -30, spot: 'g:9' }); await wait(400) // far from the player
      const farErr = msgs.filter((m) => m.t === 'error').at(-1)?.message ?? ''
      if (!placed || state.decor?.placed?.length !== 1 || errs() - e0 < 3 || !/closer/.test(farErr)) { console.log('  !! decoration checks failed', errs() - e0); stuck = true }
    }
  }
  send(A, { t: 'advance' }); await wait(400) // -> vote
  const opt = way.days[d - 1].vote.options[0].id
  if (SOLO) { buddyBeforeVote(d); await wait(2800) } // a moment to read the buddy's lantern
  send(A, { t: 'vote', optionId: opt }); if (!SOLO) send(Bw, { t: 'vote', optionId: opt }); await wait(800)
  console.log(`  phase ${state.phase} vote ${JSON.stringify(state.voteResults[String(d)])?.slice(0, 80)}`)
  if (SOLO) buddyAfterVote(d, opt)
  send(A, { t: 'advance' }); await wait(1100) // twist -> next day / finale
}
console.log('phase', state.phase)
if (state.tricksterEnabled) { send(A, { t: 'trickster-guess', username: 'ann_' + suffix }); send(Bw, { t: 'trickster-guess', username: 'ann_' + suffix }); await wait(200) }
send(A, { t: 'advance' }); await wait(600)
console.log('RESULT', state.status, JSON.stringify(state.result).slice(0, 200))
await wait(12000)
console.log('chronicle entries', state.chronicle.length, state.chronicle[0]?.text.slice(0, 200))
if (SOLO) {
  const says = msgs.filter((m) => m.t === 'buddy:say')
  const moods = [...new Set(says.map((m) => m.mood))]
  console.log('buddy lines', says.length, moods.join(','), '|', says.slice(0, 4).map((m) => m.text).join(' / '))
  for (const mood of ['hello', 'station', 'cheer', 'vote', 'react']) if (!moods.includes(mood)) buddyFail(`no "${mood}" line`)
  const name = state.buddy?.name ?? '?'
  const named = state.chronicle.filter((c: any) => c.text.includes(name)).length
  console.log(`  ${name} in ${named}/${state.chronicle.length} chapters; finale:`, state.chronicle.find((c: any) => c.day === 6)?.text.split('\n').at(-1))
  if (named < state.chronicle.length || !state.chronicle.length) buddyFail('the chronicle forgot the buddy')
}
console.log('decor at the end', state.decor?.placed?.length, 'placed,', state.decor?.earned, 'earned')
console.log('ai log lines', state.log.filter((l: any) => l.kind === 'ai').map((l: any) => l.text).slice(0, 3))

// ---------- "Another tale, same friends?": a finished tale no longer traps its players ----------
async function againChecks(): Promise<boolean> {
  const fail = (m: string) => { console.log('  !! again:', m); return false }
  if (state.status !== 'finished') return fail('room did not finish')
  const meBefore = await (await api(tA, '/auth/me')).json()
  if (meBefore.roomStatus !== 'finished') return fail(`roomStatus ${meBefore.roomStatus}`)
  const ra = await api(tA, `/rooms/${code}/again`, {})
  const again = await ra.json()
  console.log('again', ra.status, JSON.stringify(again))
  if (ra.status !== 200 || !again.code || again.code === code || !again.created) return fail('POST /again did not create a room')
  if (again.wayId === state.wayId) return fail('the new tale is the old tale')
  const ra2 = await (await api(tA, `/rooms/${code}/again`, {})).json()
  if (ra2.code !== again.code || ra2.created) return fail('second /again by the same player did not return the same room')
  if (!SOLO) {
    const rb = await (await api(tB, `/rooms/${code}/again`, {})).json()
    if (rb.code !== again.code || rb.created) return fail('friend /again did not join the same room')
  }
  // the old room stays readable for its (past) members, and points at the next tale
  const old = await api(tA, `/rooms/${code}`)
  const oldSnap = await old.json()
  if (old.status !== 200 || oldSnap.nextRoom?.code !== again.code) return fail(`old snapshot ${old.status} nextRoom ${JSON.stringify(oldSnap.nextRoom)}`)
  if (!oldSnap.members.some((m: any) => m.username === 'ann_' + suffix)) return fail('old room lost its cast')
  if ((await api(tA, `/rooms/${code}/chronicle`)).status !== 200) return fail('old chronicle unreadable')
  const me = await (await api(tA, '/auth/me')).json()
  if (me.roomCode !== again.code || me.roomStatus !== 'lobby' || !me.pastRooms?.some((r: any) => r.code === code)) return fail(`me ${JSON.stringify(me)}`)
  // now in a live room: one username, one group again
  if ((await api(tA, '/rooms', { name: 'x' })).status !== 409) return fail('POST /rooms while in a live lobby was not refused')
  const snap = await (await api(tA, `/rooms/${again.code}`)).json()
  console.log('new room', snap.code, snap.status, 'members', snap.members.length, 'keepsake', snap.keepsake?.ornaments?.length, 'from', snap.keepsake?.title)
  if (snap.status !== 'lobby' || snap.pace !== oldSnap.pace) return fail('new room not a lobby in the same pace')
  if (!snap.keepsake?.ornaments?.length) return fail('no keepsake ornaments carried over')
  if (snap.members.length !== (SOLO ? 1 : 2)) return fail('friends not in the new room')
  // and the new room actually plays
  const st = await new Promise<any>((res) => {
    let cur: any = null
    const ws = new WebSocket(`${B.replace('http', 'ws')}/ws?token=${tA}&room=${again.code}`)
    ws.onmessage = (e) => { const m = JSON.parse(String(e.data)); if (m.t === 'snapshot') cur = m.room; else if (m.t === 'patch') cur = { ...cur, ...m.room } }
    ws.onopen = async () => {
      await wait(300); ws.send(JSON.stringify({ t: 'start' })); await wait(500)
      ws.send(JSON.stringify({ t: 'advance' })); await wait(500)
      ws.close(); res(cur)
    }
    setTimeout(() => res(cur), 6000)
  })
  console.log('new room after start', st?.status, 'day', st?.day, 'phase', st?.phase)
  if (st?.status !== 'playing' || st?.day !== 1 || st?.phase !== 'activities') return fail('new room did not start')
  return true
}
if (state.status === 'finished' && !(await againChecks())) stuck = true
process.exit(state.status === 'finished' && !stuck ? 0 : 1)
