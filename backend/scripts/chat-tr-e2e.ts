// Live chat translation E2E (AI ON): three players reading en / hi / hinglish share one room; each sends two lines in
// their own language. Every player must get every other player's line + a chat:tr in their own language (none for
// same-language lines), names + emoji must survive, Hinglish must stay Roman-only. Prints send→tr latency p50/p95.
// Boots its OWN backend (inherits backend/.env for the model; nothing from it is printed) on a spare port with a throwaway Postgres DB.
//   bun scripts/chat-tr-e2e.ts          (PORT_E2E overridable)
import { join } from 'node:path'
import { testDb } from './testenv'

const PORT = Number(process.env.PORT_E2E ?? 4171)
const dbUrl = await testDb('chattr') // throwaway PostgreSQL database, dropped on exit
const server = Bun.spawn(['bun', 'src/index.ts'], { cwd: join(import.meta.dir, '..'), env: { ...process.env, PORT: String(PORT), DATABASE_URL: dbUrl }, stdout: 'ignore', stderr: 'ignore' })
process.on('exit', () => { server.kill() })
process.on('SIGINT', () => process.exit(130))
const B = `http://127.0.0.1:${PORT}`
let health: { ai?: boolean } = {}
for (let i = 0; i < 60; i++) {
  health = await fetch(`${B}/api/health`).then((r) => r.json(), () => ({}))
  if ('ai' in health) break
  await Bun.sleep(250)
}
if (!health.ai) { console.log('AI is not enabled on the test backend — nothing to test'); process.exit(1) }

type Lang = 'en' | 'hi' | 'hinglish'
const sfx = Math.random().toString(36).slice(2, 5)
const P: { name: string; lang: Lang }[] = [{ name: `Mira${sfx}`, lang: 'en' }, { name: `Arjun${sfx}`, lang: 'hi' }, { name: `Priya${sfx}`, lang: 'hinglish' }]
const [M, A, Pr] = P.map((p) => p.name) as [string, string, string]
const LINES: Record<string, string[]> = {
  [M]: [`Hey ${A}, I found a clue near the bonfire! 🎄`, `${Pr}, meet me at the lantern station in five minutes ❄️`],
  [A]: [`${M}, बहुत बढ़िया! मैं अभी आ रहा हूँ 🔥`, `${Pr}, क्या तुमने लालटेन के पास वाला सुराग देखा? 🏮`],
  [Pr]: [`${A} yaar, ye puzzle bahut mushkil hai 😅`, `${M} chalo saath mein snowball fight karte hain ⛄`],
}

const api = (t: string, path: string, body?: unknown, method?: string) => fetch(`${B}/api${path}`, { method: method ?? (body ? 'POST' : 'GET'), headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
const tokens: Record<string, string> = {}
for (const p of P) {
  const r = await (await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: p.name, password: 'secret1' }) })).json() as { token: string }
  tokens[p.name] = r.token
  const me = await (await api(r.token, '/me', { lang: p.lang }, 'PATCH')).json() as { user?: { lang?: string } }
  if (me.user?.lang !== p.lang) throw new Error(`could not set lang for ${p.name}`)
}
const { code } = await (await api(tokens[M]!, '/rooms', { name: 'chat-tr', trickster: false })).json() as { code: string }
for (const p of P.slice(1)) await api(tokens[p.name]!, `/rooms/${code}/join`, {})

type Chat = { u: string; text: string; id: string; src?: string; at: number }
const got: Record<string, { chats: Map<string, Chat>; tr: Map<string, { lang: string; text: string; at: number }[]> }> = {}
const sentAt = new Map<string, number>() // text → send time
const errors: string[] = []
const socks: Record<string, WebSocket> = {}
await Promise.all(P.map((p) => new Promise<void>((res) => {
  const g = (got[p.name] = { chats: new Map(), tr: new Map() })
  const ws = new WebSocket(`${B.replace('http', 'ws')}/ws?token=${tokens[p.name]}&room=${code}`)
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data))
    if (m.t === 'chat') g.chats.set(m.id, { ...m, at: performance.now() })
    else if (m.t === 'chat:tr') { const a = g.tr.get(m.id) ?? []; a.push({ lang: m.lang, text: m.text, at: performance.now() }); g.tr.set(m.id, a) }
    else if (m.t === 'error') errors.push(`${p.name}: ${m.message}`)
  }
  ws.onopen = () => { socks[p.name] = ws; res() }
})))
await Bun.sleep(500)

// send: one line per player per round, round-robin
for (let round = 0; round < 2; round++) {
  for (const p of P) {
    const text = LINES[p.name]![round]!
    sentAt.set(text, performance.now())
    socks[p.name]!.send(JSON.stringify({ t: 'chat', text }))
    await Bun.sleep(350)
  }
}
// wait for translations (≤ 15 s)
const langOf = Object.fromEntries(P.map((p) => [p.name, p.lang])) as Record<string, Lang>
const expected = () => {
  let missing = 0
  for (const r of P) for (const c of got[r.name]!.chats.values()) {
    if (c.u === r.name || langOf[c.u] === r.lang) continue
    if (!got[r.name]!.tr.get(c.id)?.some((t) => t.lang === r.lang)) missing++
  }
  return missing
}
const t0 = performance.now()
while (performance.now() - t0 < 15000 && (expected() > 0 || [...Object.values(got)].some((g) => g.chats.size < 6))) await Bun.sleep(100)

// ---- assertions ----
const fails: string[] = []
const lat: number[] = []
const DEV = /[\u0900-\u097F]/
const EMOJI = /\p{Extended_Pictographic}/gu
const samples: string[] = []
const pairs = new Set<string>()
for (const r of P) {
  const g = got[r.name]!
  for (const sender of P) for (const text of LINES[sender.name]!) {
    const c = [...g.chats.values()].find((x) => x.u === sender.name && x.text === text)
    if (!c) { fails.push(`${r.name} never got "${text}"`); continue }
    if (!c.id) fails.push(`line without id: ${text}`)
    if (c.src !== sender.lang) fails.push(`src of "${text}" = ${c.src}, expected ${sender.lang}`)
    const trs = g.tr.get(c.id) ?? []
    if (sender.name === r.name || sender.lang === r.lang) { if (trs.length) fails.push(`${r.name} got an unneeded tr for "${text}"`); continue }
    const tr = trs.find((t) => t.lang === r.lang)
    if (trs.some((t) => t.lang !== r.lang)) fails.push(`${r.name} got a tr in a language they don't read`)
    if (!tr) { fails.push(`${r.name} (${r.lang}) missing tr for "${text}"`); continue }
    lat.push(tr.at - sentAt.get(text)!)
    pairs.add(`${c.id}|${r.lang}`)
    for (const n of P.map((p) => p.name)) if (text.includes(n) && !tr.text.includes(n)) fails.push(`name ${n} lost: "${tr.text}"`)
    const em = text.match(EMOJI) ?? []
    for (const e of em) if (!tr.text.includes(e)) fails.push(`emoji ${e} lost: "${tr.text}"`)
    if (r.lang === 'hinglish' && DEV.test(tr.text)) fails.push(`Devanagari in Hinglish: "${tr.text}"`)
    if (r.lang === 'hi' && !DEV.test(tr.text)) fails.push(`Hindi tr not in Devanagari: "${tr.text}"`)
    if (r.lang === 'en' && DEV.test(tr.text)) fails.push(`Devanagari in English: "${tr.text}"`)
    samples.push(`  [${sender.lang}→${r.lang}] ${text}\n      ⇒ ${tr.text}   (${Math.round(tr.at - sentAt.get(text)!)} ms)`)
  }
}
// ---- reconnect replay carries tr ----
const replay = await new Promise<Chat[] & { tr?: unknown }[]>((res) => {
  const lines: any[] = []
  const ws = new WebSocket(`${B.replace('http', 'ws')}/ws?token=${tokens[A]}&room=${code}`)
  ws.onmessage = (e) => { const m = JSON.parse(String(e.data)); if (m.t === 'chat') lines.push(m) }
  setTimeout(() => { ws.close(); res(lines) }, 1200)
})
const replayTr = replay.filter((l: any) => l.u !== A && langOf[l.u] !== 'hi')
if (!replayTr.length || !replayTr.every((l: any) => typeof l.tr?.hi === 'string' && l.id)) fails.push(`replay lines lack tr.hi: ${JSON.stringify(replayTr.slice(0, 2))}`)

lat.sort((a, b) => a - b)
const pct = (p: number) => Math.round(lat[Math.min(lat.length - 1, Math.floor((lat.length - 1) * p))] ?? NaN)
console.log('sample translations:\n' + samples.join('\n'))
console.log(`latency send→chat:tr  n=${lat.length}  p50=${pct(0.5)}ms  p95=${pct(0.95)}ms  max=${Math.round(lat.at(-1) ?? NaN)}ms`)
console.log(`model calls (distinct line×language translations) = ${pairs.size}`)
console.log(`replay: ${replayTr.length} lines carried tr.hi`)
if (errors.length) console.log('server errors:', errors)
if (fails.length) { console.log('FAIL\n - ' + fails.join('\n - ')); process.exit(1) }
console.log('PASS chat translation e2e')
process.exit(0)
