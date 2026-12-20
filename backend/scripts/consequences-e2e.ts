// E2E for "votes with consequences" + "a fair Trickster" (wave7 #3 + #8). Three players, one fixed tale.
// Boots its OWN backend on :4101 with a throwaway Postgres database and the AI switched off (derived voices only).
//   bun scripts/consequences-e2e.ts [wayId=5]
// Checks: ballots carry villager voices; lantern reasons; the winning option's consequence is stored, applied at
// the next dawn (+1 token / snowman in the box) and opens the dawn page; forged clues carry consistent tells;
// the finale accusation tally stays hidden until everyone pointed; the unmask result carries a line + tells.
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { testDb } from './testenv'
const dir = process.env.E2E_DIR ?? tmpdir()
const dbUrl = await testDb('cq')
const voiceDir = join(dir, `voices-${process.pid}`)
let server: ReturnType<typeof Bun.spawn> | null = null
function cleanup() {
  server?.kill()
  rmSync(voiceDir, { recursive: true, force: true })
}
process.on('exit', cleanup)
process.on('SIGINT', () => process.exit(130))
const PORT = 4101
server = Bun.spawn(['bun', 'src/index.ts'], {
  cwd: join(import.meta.dir, '..'),
  // AI off: an empty key and an unreachable base URL (belt and braces), voice cache in the temp dir
  env: { ...process.env, PORT: String(PORT), DATABASE_URL: dbUrl, FB_TEST_JUDGE: '1', RATE_LIMIT_SCALE: '1000', FB_PLAY_SCALE: '0.02', OPENAI_API_KEY: '', OPENAI_BASE_URL: 'http://127.0.0.1:9', VOICE_CACHE_DIR: voiceDir },
  stdout: 'ignore', stderr: 'inherit',
})
const B = `http://127.0.0.1:${PORT}`
for (let i = 0; i < 60; i++) { if (await fetch(`${B}/api/health`).then((r) => r.ok, () => false)) break; await Bun.sleep(200) }

const wayId = Number(process.argv[2] ?? 5)
const sfx = Math.random().toString(36).slice(2, 7)
const names = ['ann_' + sfx, 'bob_' + sfx, 'cat_' + sfx]
async function login(u: string) {
  const r = await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: 'secret1' }) })
  return (await r.json()).token as string
}
const api = (t: string, path: string, body?: unknown) => fetch(`${B}/api${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
const tokens = await Promise.all(names.map(login))
const created = await (await api(tokens[0]!, '/rooms', { wayId, name: 'cq', trickster: true })).json() as { code: string }
const code = created.code
for (const t of tokens.slice(1)) await api(t, `/rooms/${code}/join`, {})
const way = JSON.parse(await Bun.file(join(import.meta.dir, '..', 'data', 'ways', `way-${String(wayId).padStart(3, '0')}.json`)).text())

type Client = { name: string; ws: WebSocket; state: any; msgs: any[] }
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
function connect(t: string, name: string) {
  return new Promise<Client>((res) => {
    const c: Client = { name, ws: new WebSocket(`${B.replace('http', 'ws')}/ws?token=${t}&room=${code}`), state: null, msgs: [] }
    c.ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data))
      if (m.t === 'snapshot') c.state = m.room; else if (m.t === 'patch') c.state = { ...c.state, ...m.room }
      c.msgs.push(m)
    }
    c.ws.onopen = () => res(c)
  })
}
const cs = await Promise.all(tokens.map((t, i) => connect(t, names[i]!)))
const [A] = cs as [Client, Client, Client]
const send = (c: Client, m: unknown) => c.ws.send(JSON.stringify(m))
let failures = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? '  ✓' : '  ✗'} ${what}`); if (!ok) failures++ }
await wait(400)
for (const c of cs) send(c, { t: 'ready', ready: true })
await wait(300)
send(A, { t: 'start' }); await wait(600)
const trick = cs.find((c) => c.state.you.isTrickster)
check(!!trick, `a trickster was chosen (${trick?.name})`)
const honest = cs.find((c) => !c.state.you.isTrickster)!

const ranked = (d: number) => [...way.days[d - 1].vote.options].sort((a: any, b: any) => b.meterDelta - a.meterDelta)
for (let d = 1; d <= 5; d++) {
  send(A, { t: 'advance' }); await wait(300) // intro -> activities
  check(A.state.day === d && A.state.phase === 'activities', `day ${d} activities`)
  if (d === 2 && trick) { send(trick, { t: 'prank', prank: way.trickster.pranks[0] }); await wait(300) }
  for (const a of way.days[d - 1].activities) {
    const p = a.kind === 'sketch' ? { answer: { image: 'x' } } : a.kind === 'quiz' ? { answer: a.data.questions.map((q: any) => (q.answer + 1) % 4) } : a.kind === 'fib' ? { answer: a.data.suspects.findIndex((s: any) => !s.isLie) } : a.kind === 'count' ? { answer: a.data.answer + 7 } : a.kind === 'sort' ? { answer: [...a.data.items].reverse() } : a.kind === 'mix' ? { answer: ['nope'] } : ['cipher', 'riddle', 'pitch'].includes(a.kind) ? { answer: 'nope' } : { success: false, score: 0 }
    if ('success' in p) { send(cs[1]!, { t: 'act:enter', activityId: a.id }); await wait(120) } // a hands-on round is only ever reported from inside the station
    send(cs[1]!, { t: 'act:submit', activityId: a.id, ...p }); await wait(a.kind === 'sketch' || a.kind === 'pitch' ? 1500 : 250)
  }
  await wait(300)
  const tokensBefore = A.state.tokens
  const snowBefore = A.state.decor?.inv?.snowman ?? 0
  send(A, { t: 'advance' }); await wait(400) // -> vote
  check(A.state.phase === 'vote', `day ${d} vote open`)
  const voices = A.state.voteVoices?.[String(d)] ?? []
  const opts = way.days[d - 1].vote.options
  check(opts.every((o: any) => voices.some((v: any) => v.optionId === o.id && v.line && v.name)), `day ${d}: every ballot has a villager voice (${voices.length})`)
  if (d === 1) console.log('    e.g.', voices.map((v: any) => `[${v.optionId}] ${v.name}: ${v.line}`).join(' | '))
  // day 1: the group picks the wisest option (→ +1 token); day 2: the silliest (→ a snowman); others: the first
  const pick = d === 1 ? ranked(d)[0].id : d === 2 ? ranked(d).at(-1).id : opts[0].id
  // a reason rides on a lantern while the circle is still deciding (the last vote closes the ballot)
  send(cs[1]!, { t: 'vote', optionId: pick }); await wait(120)
  send(cs[1]!, { t: 'vote:reason', text: 'I trust the goat' }); await wait(200)
  check(A.state.voteReasons?.[String(d)]?.[names[1]!] === 'I trust the goat', `day ${d}: lantern reason visible to friends`)
  send(cs[0]!, { t: 'vote', optionId: pick }); send(cs[2]!, { t: 'vote', optionId: pick })
  await wait(700)
  check(A.state.phase === 'twist', `day ${d} vote closed`)
  const cq = A.state.consequences?.[String(d)]
  if (d <= 4) {
    check(!!cq && cq.optionId === pick && !cq.applied, `day ${d}: consequence stored (${cq?.kind}: ${cq?.effect})`)
    if (d === 1) check(cq?.kind === 'clue', 'wisest option → +1 clue token tomorrow')
    if (d === 2) check(cq?.kind === 'decor', 'silliest option → a snowman tomorrow')
  } else check(!cq, 'day 5 has no tomorrow')
  // forged clues: one per day 1–4 (auto when the trickster skipped), all with the same tells
  if (trick && d <= 4) {
    const fakes = trick.state.clues.filter((c: any) => c.fake && c.day === d)
    check(fakes.length === 1, `day ${d}: one forged clue (${fakes[0]?.text})`)
    const honestView = honest.state.clues.filter((c: any) => c.day === d)
    check(honestView.every((c: any) => !('fake' in c)), `day ${d}: forgeries look real to the others`)
  }
  send(A, { t: 'advance' }); await wait(700) // twist -> next day / finale
  if (d <= 4) {
    const after = A.state.consequences?.[String(d)]
    check(!!after?.applied, `day ${d + 1} dawn: consequence applied`)
    const dawn = (A.state.scenes ?? []).find((s: any) => s.day === d + 1 && s.kind === 'dawn')
    check(!!dawn && dawn.text.startsWith('Because you chose'), `day ${d + 1} dawn page opens with the choice: "${dawn?.text.slice(0, 90)}…"`)
    if (d === 1) check(A.state.tokens === tokensBefore + 1, `+1 token at dawn (${tokensBefore} → ${A.state.tokens})`)
    if (d === 2) check((A.state.decor?.inv?.snowman ?? 0) === snowBefore + 1, `snowman in the box (${snowBefore} → ${A.state.decor?.inv?.snowman})`)
    check(A.state.log.some((l: any) => l.text.startsWith('🧭')), 'the log remembers the choice')
  }
}

// ---- the tells: consistent across every forgery, and they point at the trickster
if (trick) {
  const fakes = trick.state.clues.filter((c: any) => c.fake).map((c: any) => c.text as string)
  const sign = fakes[0]!.split(/(?<=[.!?”"])\s+/).at(-1)!
  check(fakes.length >= 4 && fakes.every((t) => t.endsWith(sign)), `every forgery signs off the same way ("${sign}")`)
  const role = way.roles.find((r: any) => r.id === trick.state.you.roleId)
  const late = trick.state.clues.filter((c: any) => c.fake && c.day >= 3)
  check(!!role && late.length >= 2 && late.every((c: any) => c.text.includes(role.emoji)), `day 3+ forgeries carry the role doodle ${role?.emoji}`)
  console.log('    forgeries:', fakes)
}

// ---- finale: tally hidden until everyone pointed
check(A.state.phase === 'finale', 'finale')
if (trick) {
  send(cs[0]!, { t: 'trickster-guess', username: trick.name }); send(cs[1]!, { t: 'trickster-guess', username: trick.name }); await wait(400)
  const v = cs[0]!.state
  check(v.tricksterTallyHidden === true && Object.keys(v.tricksterGuesses).length === 1 && v.tricksterGuessCount === 2, 'tally hidden: I only see my own finger (2 pointed)')
  send(cs[2]!, { t: 'trickster-guess', username: names[0] }); await wait(400)
  check(cs[0]!.state.tricksterTallyHidden === false && Object.keys(cs[0]!.state.tricksterGuesses).length === 3, 'everyone pointed: tally revealed')
}
send(A, { t: 'advance' }); await wait(800)
const r = A.state.result
check(A.state.status === 'finished', 'finished')
if (trick) {
  check(r?.tricksterWas === trick.name && r?.caught === true && !!r?.unmaskLine && r?.tells?.length === 3, `unmask: ${r?.unmaskLine}`)
  console.log('    tells:', r?.tells)
}
console.log(failures ? `FAILED (${failures})` : 'ALL OK')
process.exit(failures ? 1 : 0)
