// Two-client latency E2E against THROWAWAY backends (random port, temp DB; never touches :4000).
//   bun scripts/latency-e2e.ts [voice|chat|all]      (default all)
// voice: join-call time, 200-frame relay p50/p95 (2 clients), vnote delivery (2 clients), 26-client fan-out
//        (5 rooms of 6/6/6/6/2, everybody sending 50 frames/s + one vnote each). AI off, never needs a key.
// chat : live translation en<->hi<->hinglish with the real model (needs OPENAI_* in backend/.env; skipped otherwise):
//        send->chat:tr latency, cache-hit latency, ordering, per-user rate limit, then an "AI down" instance
//        (key set, base URL dead) where only originals must arrive and nothing may crash.
// Keys are never printed. Exit 1 when a hard check fails.
import { rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { pickPort, testDb, aiOffEnv } from './testenv'

const MODE = process.argv[2] ?? 'all'
const fails: string[] = []
const ok = (c: boolean, what: string) => { console.log(c ? '  ok  ' : '  FAIL', what); if (!c) fails.push(what) }
const pct = (a: number[], p: number) => { if (!a.length) return NaN; const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]! }
const stat = (a: number[]) => `n=${a.length} p50=${pct(a, 50).toFixed(1)}ms p95=${pct(a, 95).toFixed(1)}ms max=${pct(a, 100).toFixed(1)}ms`
let ipSeq = 1
const sfx = Math.random().toString(36).slice(2, 5)

type Srv = { B: string; stop(): void; logs: string[]; pid: number }
async function boot(tag: string, env: Record<string, string>, envFile: boolean): Promise<Srv> {
  const port = pickPort(), db = await testDb(tag)
  const p = Bun.spawn(['bun', ...(envFile ? [] : ['--no-env-file']), 'src/index.ts'], { cwd: join(import.meta.dir, '..'), env: { ...env, PORT: String(port), DATABASE_URL: db, BETTER_AUTH_SECRET: randomBytes(24).toString("hex") }, stdout: 'pipe', stderr: 'pipe' })
  const logs: string[] = []
  for (const s of [p.stdout, p.stderr]) (async () => { for await (const c of s as ReadableStream<Uint8Array>) logs.push(new TextDecoder().decode(c)) })()
  const B = `http://127.0.0.1:${port}`
  const stop = () => { p.kill();}
  process.on('exit', stop)
  for (let i = 0; i < 80; i++) { if (await fetch(B + '/api/health').then((r) => r.ok, () => false)) return { B, stop, logs, pid: p.pid }; await Bun.sleep(200) }
  stop(); throw new Error('backend did not start: ' + logs.join('').slice(-300))
}
const sensitive = (s: string) => s.replace(/sk-[\w-]+/g, 'sk-***')

async function api(S: Srv, t: string | null, path: string, body?: unknown, method?: string) {
  const r = await fetch(`${S.B}/api${path}`, { method: method ?? (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.88.0.${ipSeq++ % 250}`, ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
  return r.json() as Promise<any>
}
async function player(S: Srv, name: string, lang?: string) {
  const token = (await api(S, null, '/auth/login', { username: name, password: 'secret1' })).token as string
  if (lang) await api(S, token, '/me', { lang }, 'PATCH')
  return { name, token }
}
async function makeRoom(S: Srv, names: string[], langs: string[] = []) {
  const ps = []
  for (let i = 0; i < names.length; i++) ps.push(await player(S, names[i]!, langs[i]))
  const { code } = await api(S, ps[0]!.token, '/rooms', { name: 'lat', trickster: false })
  for (const p of ps.slice(1)) await api(S, p.token, `/rooms/${code}/join`, {})
  return { code: code as string, ps }
}
const wsUrl = (S: Srv, path: string, token: string, code: string, extra = '') => `${S.B.replace('http', 'ws')}${path}?token=${token}&room=${code}${extra}`

// ------------------------------------------------------------------ voice
class V {
  ws!: WebSocket; roster: any = null; lat: number[] = []; got = 0; seq = 0; joined: string[] = []
  constructor(public idx: number, public p: { name: string; token: string }, public S: Srv, public code: string) {}
  open(): Promise<number> {
    const t0 = performance.now()
    const ws = (this.ws = new WebSocket(wsUrl(this.S, '/voice', this.p.token, this.code)))
    ws.binaryType = 'arraybuffer'
    ws.onmessage = (e) => {
      if (typeof e.data === 'string') { const m = JSON.parse(e.data); if (m.t === 'roster') this.roster ??= m; else if (m.t === 'joined') this.joined.push(m.user); return }
      const dv = new DataView(e.data as ArrayBuffer)
      this.lat.push(performance.now() - dv.getFloat64(8)); this.got++
    }
    return new Promise((res) => { const i = setInterval(() => { if (this.roster) { clearInterval(i); res(performance.now() - t0) } }, 1) })
  }
  frame() { const b = new Uint8Array(7 + 200); const dv = new DataView(b.buffer); b[0] = 1; dv.setUint16(1, this.seq++ & 0xffff); dv.setFloat64(7, performance.now()); return b }
}
class W { // /ws socket collecting vnotes
  ws!: WebSocket; notes: { id: string; at: number }[] = []; sent = new Map<string, number>()
  constructor(public p: { name: string; token: string }, public S: Srv, public code: string) {}
  open() { return new Promise<void>((res) => { const ws = (this.ws = new WebSocket(wsUrl(this.S, '/ws', this.p.token, this.code))); ws.onmessage = (e) => { const m = JSON.parse(String(e.data)); if (m.t === 'vnote') this.notes.push({ id: m.id, at: performance.now(), ...{ u: m.u } } as any) }; ws.onopen = () => res() }) }
}
const VNOTE = Buffer.alloc(24_000, 7).toString('base64') // ~1.5 s of mu-law 16k, ~32 kB on the wire

async function voice() {
  console.log('\n== voice ==')
  const S = await boot('lat-voice', aiOffEnv(), false)
  try {
    // --- 2 clients
    const { code, ps } = await makeRoom(S, [`va${sfx}`, `vb${sfx}`])
    const a = new V(0, ps[0]!, S, code), b = new V(1, ps[1]!, S, code)
    const joinA = await a.open(), joinB = await b.open()
    await Bun.sleep(100)
    ok(a.joined.includes(ps[1]!.name), 'A hears "joined" for B')
    console.log(`join-call (connect -> roster): A ${joinA.toFixed(1)}ms, B ${joinB.toFixed(1)}ms`)
    for (let i = 0; i < 200; i++) { a.ws.send(a.frame()); await Bun.sleep(20) } // 50 frames/s, like the real client
    await Bun.sleep(200)
    console.log(`frame relay A->B (200 frames @50/s): ${stat(b.lat)}  received ${b.got}/200`)
    ok(b.got === 200, 'all 200 frames relayed'); ok(pct(b.lat, 95) < 100, 'relay p95 < 100 ms')
    // vnote
    const wa = new W(ps[0]!, S, code), wb = new W(ps[1]!, S, code)
    await wa.open(); await wb.open(); await Bun.sleep(200)
    const vl: number[] = []
    for (let i = 0; i < 2; i++) { // limit is 0.15/s burst 2
      const before = wb.notes.length, t0 = performance.now()
      wa.ws.send(JSON.stringify({ t: 'vnote', mime: 'audio/x-ulaw16k', ms: 1500, data: VNOTE, wave: [10, 40, 80] }))
      while (wb.notes.length === before && performance.now() - t0 < 3000) await Bun.sleep(1)
      if (wb.notes.length > before) vl.push(wb.notes.at(-1)!.at - t0)
    }
    console.log(`vnote (32 kB) A->B: ${vl.map((x) => x.toFixed(1)).join(', ')} ms`)
    ok(vl.length === 2, 'both voice notes delivered'); ok(Math.max(...vl) < 100, 'vnote < 100 ms')
    ;[a, b].forEach((v) => v.ws.close()); wa.ws.close(); wb.ws.close()

    // --- 26 clients: 5 rooms (6,6,6,6,2), all sending
    const sizes = [6, 6, 6, 6, 2], all: V[] = [], allW: W[] = []
    let idx = 0
    for (let r = 0; r < sizes.length; r++) {
      const rm = await makeRoom(S, Array.from({ length: sizes[r]! }, (_, i) => `f${r}x${i}${sfx}`))
      for (const p of rm.ps) { all.push(new V(idx++, p, S, rm.code)); allW.push(new W(p, S, rm.code)) }
    }
    const joins = await Promise.all(all.map((v) => v.open()))
    await Promise.all(allW.map((w) => w.open()))
    console.log(`26 clients: join-call ${stat(joins)}`)
    const cpu0 = cpuTicks(S.pid), t0 = performance.now()
    await new Promise<void>((res) => { let n = 0; const iv = setInterval(() => { for (const v of all) v.ws.send(v.frame()); if (++n >= 200) { clearInterval(iv); res() } }, 20) })
    await Bun.sleep(300)
    const wall = (performance.now() - t0) / 1000
    const lat = all.flatMap((v) => v.lat), expect = sizes.reduce((s, n) => s + n * 200 * (n - 1), 0)
    console.log(`26-client frame fan-out (200 frames each, ${expect} deliveries): ${stat(lat)}  delivered ${lat.length}/${expect}  backend CPU ${(((cpuTicks(S.pid) - cpu0) / 100) / wall * 100).toFixed(0)}%`)
    ok(lat.length === expect, 'every fan-out frame delivered'); ok(pct(lat, 95) < 100, '26-client relay p95 < 100 ms')
    // vnotes: one per client at once (the worst case: every room member records at the same moment)
    const sendT = performance.now()
    const base = allW.map((w) => w.notes.length)
    allW.forEach((w) => w.ws.send(JSON.stringify({ t: 'vnote', mime: 'audio/x-ulaw16k', ms: 1500, data: VNOTE })))
    await Bun.sleep(1500)
    const vn = allW.flatMap((w, i) => w.notes.slice(base[i]).map((n) => n.at - sendT))
    const vexp = sizes.reduce((s, n) => s + n * n, 0)
    console.log(`26-client vnote burst (26 x 32 kB, ${vexp} deliveries incl. sender): ${stat(vn)}`)
    ok(vn.length === vexp, 'every vnote delivered to the whole room'); ok(pct(vn, 95) < 100, '26-client vnote p95 < 100 ms')
    all.forEach((v) => v.ws.close()); allW.forEach((w) => w.ws.close())
  } finally { S.stop() }
}
function cpuTicks(pid: number) { const s = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1]!.split(' '); return Number(s[11]) + Number(s[12]) }

// ------------------------------------------------------------------ chat translation
type Got = { chats: { id: string; u: string; text: string; at: number }[]; tr: { id: string; lang: string; text: string; at: number }[] }
async function chatClient(S: Srv, p: { name: string; token: string }, code: string) {
  const g: Got & { ws: WebSocket; errors: string[] } = { chats: [], tr: [], errors: [], ws: null as any }
  await new Promise<void>((res) => {
    const ws = (g.ws = new WebSocket(wsUrl(S, '/ws', p.token, code)))
    ws.onmessage = (e) => { const m = JSON.parse(String(e.data)); const at = performance.now(); if (m.t === 'chat') g.chats.push({ id: m.id, u: m.u, text: m.text, at }); else if (m.t === 'chat:tr') g.tr.push({ id: m.id, lang: m.lang, text: m.text, at }); else if (m.t === 'error') g.errors.push(m.message) }
    ws.onopen = () => res()
  })
  await Bun.sleep(200)
  g.chats.length = 0 // drop the replay
  return g
}
const waitFor = async (c: () => boolean, ms: number) => { const e = performance.now() + ms; while (performance.now() < e && !c()) await Bun.sleep(10); return c() }
const hasKey = () => { try { return /^OPENAI_API_KEY=.+/m.test(readFileSync(join(import.meta.dir, '..', '.env'), 'utf8')) } catch { return false } }

async function pair(S: Srv, from: string, to: string, lines: string[], gapMs: number) {
  const { code, ps } = await makeRoom(S, [`s${from}${sfx}`, `r${to}${sfx}`], [from, to])
  const tx = await chatClient(S, ps[0]!, code), rx = await chatClient(S, ps[1]!, code)
  const res: { text: string; ms: number | null; tr?: string }[] = []
  const sentAt: number[] = []
  for (const text of lines) {
    const t0 = performance.now(); sentAt.push(t0)
    const n = rx.tr.length
    tx.ws.send(JSON.stringify({ t: 'chat', text }))
    const got = await waitFor(() => rx.tr.length > n, gapMs)
    res.push({ text, ms: got ? rx.tr.at(-1)!.at - t0 : null, tr: got ? rx.tr.at(-1)!.text : undefined })
  }
  return { code, ps, tx, rx, res, sentAt }
}

async function chat() {
  console.log('\n== chat translation ==')
  if (!hasKey()) console.log('  (no OPENAI_API_KEY in backend/.env: skipping the live-model part)')
  else {
    const S = await boot('lat-chat', { ...process.env as Record<string, string> }, true)
    try {
      const h = await fetch(S.B + '/api/health').then((r) => r.json() as any)
      ok(!!h.ai, 'test backend has AI on')
      // en -> hi, 18 distinct lines at ~1.15 s (ws chat limit is 1/s): shows latency + the per-user translation bucket (8 burst, 12/min)
      const lines = ['The lanterns by the frozen lake look wonderful tonight', 'Can you bring the hot cocoa to the bonfire?', 'I think the clue is hidden under the old bridge', 'Let us build a snowman before it gets dark', 'The bells are ringing in the village square', 'Please wait for me near the cabin door', 'Look, there are tiny footprints in the snow', 'We should light the candles one by one', 'That was the best snowball fight ever', 'Shall we sing a carol together now?', ...Array.from({ length: 8 }, (_, i) => `Extra line ${i + 1}: the ${['star', 'sled', 'mitten', 'candle', 'wreath', 'scarf', 'cookie', 'bell'][i]} is waiting by the tree`)]
      const t = await pair(S, 'en', 'hi', lines.slice(0, 1), 8000)
      for (let i = 1; i < lines.length; i++) { // keep the same two sockets
        const t0 = performance.now(); t.sentAt.push(t0); const n = t.rx.tr.length
        t.tx.ws.send(JSON.stringify({ t: 'chat', text: lines[i] }))
        const got = await waitFor(() => t.rx.tr.length > n, 1150)
        t.res.push({ text: lines[i]!, ms: got ? t.rx.tr.at(-1)!.at - t0 : null, tr: got ? t.rx.tr.at(-1)!.text : undefined })
        await Bun.sleep(Math.max(0, 1150 - (performance.now() - t0)))
      }
      await Bun.sleep(3000) // late translations
      const lat = t.rx.tr.map((x) => { const c = t.rx.chats.find((c) => c.id === x.id)!; return x.at - t.sentAt[lines.indexOf(c.text)]! })
      const byId = new Map(t.rx.tr.map((x) => [x.id, x])); const ids = t.rx.chats.map((c) => c.id)
      const late = ids.filter((id) => byId.has(id)).length
      console.log(`en->hi send->chat:tr (${lines.length} lines, 1 call each): ${stat(lat)}; translated ${late}/${ids.length}`)
      console.log(`  original delivery order == send order: ${JSON.stringify(t.rx.chats.map((c) => c.text)) === JSON.stringify(lines)}`)
      console.log('  sample:', t.res[0]!.text, '=>', t.res[0]!.tr)
      ok(JSON.stringify(t.rx.chats.map((c) => c.text)) === JSON.stringify(lines), 'originals arrive in send order')
      ok(t.rx.tr.every((x) => { const c = t.rx.chats.find((c) => c.id === x.id); return !!c && c.at <= x.at }), 'every chat:tr arrives after its original')
      const arrivalIds = t.rx.tr.map((x) => x.id), sortedIds = [...arrivalIds].sort((a, b) => Number(a) - Number(b))
      console.log(`  chat:tr arrival order == send order: ${JSON.stringify(arrivalIds) === JSON.stringify(sortedIds)}`)
      console.log(`  per-user rate limit: ${late}/${lines.length} lines at ~0.9 line/s translated (bucket 8 burst + 12/min => ~12 expected); the rest show the original only`)
      ok(late >= 8 && late < lines.length, 'rate limit kicks in: some lines fall back to the original')
      ok(t.tx.ws.readyState === WebSocket.OPEN && t.rx.errors.length === 0, 'sockets alive, no errors to the receiver')
      // cache: resend two earlier lines (even with the bucket empty a cached line is free and fast)
      const hit: number[] = []
      for (const line of [lines[0]!, lines[1]!, lines[2]!]) {
        const n = t.rx.tr.length, t0 = performance.now()
        t.tx.ws.send(JSON.stringify({ t: 'chat', text: line }))
        if (await waitFor(() => t.rx.tr.length > n, 3000)) hit.push(t.rx.tr.at(-1)!.at - t0)
        await Bun.sleep(1100)
      }
      console.log(`cache-hit resend (same text, same room): ${hit.map((x) => x.toFixed(1)).join(', ')} ms  (vs miss p50 ${pct(lat, 50).toFixed(0)} ms)`)
      ok(hit.length === 3 && pct(hit, 100) < 100, 'cached lines translate in < 100 ms with no model call')
      // other direction pairs
      for (const [f, to, ls] of [['hi', 'hinglish', ['बर्फ गिर रही है, चलो अलाव के पास चलें', 'मैं गरम चॉकलेट लेकर आता हूँ', 'घंटियाँ बज रही हैं 🔔']], ['hinglish', 'en', ['yaar ye puzzle bahut mushkil hai', 'chalo snowball fight karte hain', 'main abhi aa raha hoon, ruko']]] as const) {
        const p = await pair(S, f, to, [...ls], 8000)
        const l = p.res.map((r) => r.ms).filter((x): x is number => x !== null)
        console.log(`${f}->${to}: ${stat(l)}   e.g. "${p.res[0]!.text}" => "${p.res[0]!.tr}"`)
        ok(l.length === ls.length, `${f}->${to} all lines translated`)
        p.tx.ws.close(); p.rx.ws.close()
      }
      t.tx.ws.close(); t.rx.ws.close()
    } finally { S.stop() }
  }

  // --- AI down: key present, endpoint dead
  console.log('AI-down instance (OPENAI_BASE_URL -> dead port):')
  const S = await boot('lat-chatdown', aiOffEnv({ OPENAI_API_KEY: 'sk-test-not-real', OPENAI_BASE_URL: 'http://127.0.0.1:9/v1' }), false)
  try {
    const t = await pair(S, 'en', 'hi', [], 1000)
    const lines = ['Hello friend, the fire is warm', 'Meet me by the frozen lake', 'Bring the cocoa please']
    const lat: number[] = []
    for (const text of lines) {
      const n = t.rx.chats.length, t0 = performance.now()
      t.tx.ws.send(JSON.stringify({ t: 'chat', text }))
      if (await waitFor(() => t.rx.chats.length > n, 3000)) lat.push(t.rx.chats.at(-1)!.at - t0)
      await Bun.sleep(1100)
    }
    await Bun.sleep(1500)
    console.log(`original delivery with AI down: ${stat(lat)}; chat:tr received: ${t.rx.tr.length}`)
    ok(lat.length === lines.length && pct(lat, 95) < 100, 'originals delivered fast even when the model is unreachable')
    ok(t.rx.tr.length === 0, 'no chat:tr, so clients show the original')
    t.tx.ws.send(JSON.stringify({ t: 'ping' }))
    const h = await fetch(S.B + '/api/health').then((r) => r.ok, () => false)
    const logs = sensitive(S.logs.join(''))
    ok(h && t.tx.ws.readyState === WebSocket.OPEN && t.rx.ws.readyState === WebSocket.OPEN, 'backend and sockets still healthy')
    ok(!/unhandled|TypeError|crash/i.test(logs), 'no unhandled errors in the server log')
    t.tx.ws.close(); t.rx.ws.close()
  } finally { S.stop() }
}

if (MODE === 'voice' || MODE === 'all') await voice()
if (MODE === 'chat' || MODE === 'all') await chat()
console.log(fails.length ? `\nFAIL (${fails.length}):\n - ${fails.join('\n - ')}` : '\nPASS latency e2e')
process.exit(fails.length ? 1 : 0)
