// Speech-to-text route test (docs/VOICE.md "Transcription"). Boots THROWAWAY backends on free random ports with temp DBs and a MOCK
// upstream (a local Bun server standing in for {OPENAI_BASE_URL}/audio/transcriptions), never :4000 and never the real model.
// Checks: auth, room membership, container sniffing, size / duration caps, per-user rate limit + one-in-flight, empty text,
// upstream 429 / 5xx / 4xx / timeout / garbage JSON, AI off, delivery to the owner's own pet inbox (for=pet), and that the key
// never appears in a response or the server log.
//
//   cd backend && bun scripts/transcribe-e2e.ts
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { pickPort, testDb } from './testenv'

const KEY = 'mock-' + randomBytes(9).toString('hex')
let failures = 0, passes = 0
const check = (cond: unknown, label: string, extra?: unknown) => {
  if (cond) { passes++; console.log(`  ✓ ${label}`) } else { failures++; console.log(`  ✗ ${label}`, extra === undefined ? '' : JSON.stringify(extra).slice(0, 300)) }
}

// ---------------- mock upstream ----------------
type Mode = { kind: 'ok'; text: string } | { kind: 'status'; status: number; retryAfter?: number } | { kind: 'slow'; ms: number; text: string } | { kind: 'garbage' }
let mode: Mode = { kind: 'ok', text: 'hello biscuit' }
const seen: { model?: string; file?: string; type?: string; size?: number; language?: string | null; prompt?: string | null; auth: boolean; path: string }[] = []
const MOCK = pickPort()
const mock = Bun.serve({
  port: MOCK, hostname: '127.0.0.1',
  async fetch(req) {
    const url = new URL(req.url)
    const form = await req.formData().catch(() => null)
    const f = form?.get('file')
    seen.push({
      path: url.pathname, auth: req.headers.get('authorization') === `Bearer ${KEY}`, model: String(form?.get('model') ?? ''),
      file: f instanceof File ? f.name : undefined, type: f instanceof File ? f.type : undefined, size: f instanceof File ? f.size : undefined,
      language: (form?.get('language') as string | null) ?? null, prompt: (form?.get('prompt') as string | null) ?? null,
    })
    const m = mode
    if (m.kind === 'ok') return Response.json({ text: m.text })
    if (m.kind === 'status') return new Response('{"error":"x"}', { status: m.status, headers: m.retryAfter ? { 'retry-after': String(m.retryAfter) } : {} })
    if (m.kind === 'slow') { await Bun.sleep(m.ms); return Response.json({ text: m.text }) }
    return new Response('not json', { status: 200 })
  },
})

// ---------------- backends ----------------
type Boot = { B: string; kill(): void; log: string[] }
async function boot(tag: string, extra: Record<string, string>, withKey = true): Promise<Boot> {
  const port = pickPort()
  const db = await testDb(tag)
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^OPENAI_/.test(k)) env[k] = v
  Object.assign(env, { PORT: String(port), DATABASE_URL: db, BETTER_AUTH_SECRET: randomBytes(24).toString("hex") }, withKey ? { OPENAI_API_KEY: KEY, OPENAI_BASE_URL: `http://127.0.0.1:${MOCK}` } : {}, extra)
  const p = Bun.spawn(['bun', '--no-env-file', 'src/index.ts'], { cwd: join(import.meta.dir, '..'), env, stdout: 'pipe', stderr: 'pipe' })
  const log: string[] = []
  for (const stream of [p.stdout, p.stderr]) (async () => { const dec = new TextDecoder(); let buf = ''; for await (const ch of stream as ReadableStream<Uint8Array>) { buf += dec.decode(ch); const ls = buf.split('\n'); buf = ls.pop()!; for (const l of ls) if (l.trim()) log.push(l) } })()
  const B = `http://127.0.0.1:${port}`
  let up = false
  for (let i = 0; i < 80 && !up; i++) { up = await fetch(`${B}/api/health`).then((r) => r.ok, () => false); if (!up) await Bun.sleep(200) }
  if (!up) { console.error('backend did not come up', log.join('\n')); process.exit(2) }
  const kill = () => { p.kill();}
  process.on('exit', kill)
  return { B, kill, log }
}
process.on('SIGINT', () => process.exit(130))

// ---------------- audio fixtures ----------------
const webm = (n: number) => { const b = new Uint8Array(n); b.set([0x1a, 0x45, 0xdf, 0xa3], 0); b.fill(7, 8); return b }
function wav(seconds: number, rate = 16000): Uint8Array {
  const data = Math.round(seconds * rate * 2)
  const b = new Uint8Array(44 + data), dv = new DataView(b.buffer)
  const tag = (o: number, s: string) => [...s].forEach((ch, i) => (b[o + i] = ch.charCodeAt(0)))
  tag(0, 'RIFF'); dv.setUint32(4, 36 + data, true); tag(8, 'WAVE'); tag(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true)
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); tag(36, 'data'); dv.setUint32(40, data, true)
  for (let i = 0; i < data / 2; i++) dv.setInt16(44 + i * 2, Math.round(Math.sin((i / rate) * 2 * Math.PI * 440) * 8000), true)
  return b
}

let ip = 1
const login = async (B: string, u: string) => (await (await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.66.0.${ip++}` }, body: JSON.stringify({ username: u, password: 'secret1' }) })).json()).token as string
const post = (B: string, token: string | null, body: Uint8Array | null, qs = '', type = 'audio/webm') =>
  fetch(`${B}/api/voice/transcribe${qs}`, { method: 'POST', headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': type }, body: body as BodyInit | null })
const sfx = Math.random().toString(36).slice(2, 6)

// ================= main backend (small gaps so the suite is quick) =================
const S = await boot('tr1', { TRANSCRIBE_GAP_MS: '250', TRANSCRIBE_PER_MIN: '100', TRANSCRIBE_TIMEOUT_MS: '900' })
const { B } = S
console.log(`transcribe e2e — backend ${B}, mock upstream :${MOCK}`)
const A = `tr_a_${sfx}`
const ta = await login(B, A)
const mk = async (name: string) => { const t = await login(B, name); await fetch(`${B}/api/rooms/${code}/join`, { method: 'POST', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: '{}' }); return t }
const code = (await (await fetch(`${B}/api/rooms`, { method: 'POST', headers: { authorization: `Bearer ${ta}`, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'tr' }) })).json()).code as string
const gap = () => Bun.sleep(300)

console.log('\n— auth and membership')
check((await post(B, null, webm(2000))).status === 401, 'no token → 401')
const lone = await login(B, `tr_lone_${sfx}`)
const r403 = await post(B, lone, webm(2000))
check(r403.status === 403 && (await r403.json()).error === 'not_member', 'a player with no room → 403 not_member')

console.log('\n— the happy path')
mode = { kind: 'ok', text: '  hello   biscuit  ' }
let r = await post(B, ta, webm(6000), '?lang=en')
let j: any = await r.json()
check(r.status === 200 && j.ok === true && j.text === 'hello biscuit', 'webm clip → 200 with whitespace-normalised text', j)
const s0 = seen.at(-1)!
check(s0.path === '/audio/transcriptions' && s0.model === 'gpt-transcribe' && s0.auth === true && s0.file === 'clip.webm' && s0.size === 6000 && s0.language === 'en', 'upstream got model=gpt-transcribe, the clip, the key (as a header) and language=en', s0)
await gap()
r = await post(B, ta, wav(2), '?lang=hi', 'audio/wav'); j = await r.json()
check(r.status === 200 && seen.at(-1)!.file === 'clip.wav' && seen.at(-1)!.language === 'hi', 'wav clip OK, language=hi passed on', j)
await gap()
r = await post(B, ta, webm(5000), '?lang=hinglish')
check(r.status === 200 && seen.at(-1)!.language === null && /Roman/.test(seen.at(-1)!.prompt ?? ''), 'hinglish → no language, a Roman-letters prompt hint', seen.at(-1))
await gap()
r = await post(B, ta, webm(5000), '?lang=klingon')
check(r.status === 200 && seen.at(-1)!.language === null && seen.at(-1)!.prompt === null, 'unknown lang hint is ignored')

console.log('\n— size, type and duration caps')
await gap()
r = await post(B, ta, new Uint8Array(0)); check(r.status === 400 && (await r.json()).error === 'bad_audio', 'empty body → 400 bad_audio')
r = await post(B, ta, randomBytes(3000)); check(r.status === 415 && (await r.json()).error === 'unsupported', 'random bytes (not audio) → 415 even with an audio content-type')
r = await post(B, ta, webm(1_600_000)); check(r.status === 413 && (await r.json()).error === 'too_large', 'over 1.5 MB → 413 too_large')
r = await post(B, ta, webm(400_000)); check(r.status === 422 && (await r.json()).error === 'too_long', 'a compressed clip bigger than 20 s allows → 422 too_long')
r = await post(B, ta, webm(5000), '?ms=25000'); check(r.status === 422, 'declared 25 s → 422')
r = await post(B, ta, wav(25), '', 'audio/wav'); check(r.status === 422 && (await r.json()).error === 'too_long', 'a 25 s wav (read from its header) → 422 too_long')
await gap()
r = await post(B, ta, wav(19.5), '', 'audio/wav'); check(r.status === 200, 'a 19.5 s wav is fine')
// a lying Content-Length can't make the server read a lot: stream a big body without a length
await gap()
{
  const big = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(webm(1_000_000)); c.enqueue(webm(1_000_000)); c.close() } })
  const rr = await fetch(`${B}/api/voice/transcribe`, { method: 'POST', headers: { authorization: `Bearer ${ta}`, 'content-type': 'audio/webm' }, body: big, duplex: 'half' } as RequestInit)
  check(rr.status === 413, 'a chunked body that grows past the cap → 413 (no Content-Length to trust)', rr.status)
}

console.log('\n— empty text')
await gap(); mode = { kind: 'ok', text: '' }
r = await post(B, ta, webm(5000)); j = await r.json()
check(r.status === 200 && j.text === '' && j.empty === true, 'upstream returned nothing → 200 {text:"", empty:true}', j)
await gap(); mode = { kind: 'ok', text: ' … ! ' }
r = await post(B, ta, webm(5000)); j = await r.json()
check(r.status === 200 && j.empty === true, 'punctuation only counts as empty', j)

console.log('\n— rate limit and one in flight')
const tb = await mk(`tr_b_${sfx}`)
mode = { kind: 'ok', text: 'one' }
const r1 = await post(B, tb, webm(5000))
const r2 = await post(B, tb, webm(5000))
j = await r2.json()
check(r1.status === 200 && r2.status === 429 && j.error === 'too_fast' && Number(r2.headers.get('retry-after')) >= 1 && j.retryAfter >= 1, 'second clip right away → 429 too_fast with Retry-After', j)
const tc = await mk(`tr_c_${sfx}`)
mode = { kind: 'slow', ms: 700, text: 'slow' }
const slow = post(B, tc, webm(5000))
await Bun.sleep(100)
r = await post(B, tc, webm(5000)); j = await r.json()
check(r.status === 429 && j.error === 'busy', 'a second clip while one is in flight → 429 busy', j)
check((await slow).status === 200, 'the first one still completes')

console.log('\n— upstream trouble')
const td = await mk(`tr_d_${sfx}`)
const tryMode = async (m: Mode) => { await gap(); mode = m; const x = await post(B, td, webm(5000)); return { status: x.status, retry: x.headers.get('retry-after'), j: await x.json() as any } }
let t = await tryMode({ kind: 'status', status: 429, retryAfter: 7 })
check(t.status === 429 && t.j.error === 'upstream_busy' && t.j.retryAfter === 7 && t.retry === '7', 'upstream 429 (Retry-After 7) → 429 upstream_busy, retryAfter 7', t)
t = await tryMode({ kind: 'status', status: 500 }); check(t.status === 503 && t.j.error === 'ai_unavailable' && t.j.retryAfter > 0, 'upstream 500 → 503 ai_unavailable', t)
t = await tryMode({ kind: 'status', status: 503 }); check(t.status === 503 && t.j.error === 'ai_unavailable', 'upstream 503 → 503 ai_unavailable', t)
t = await tryMode({ kind: 'status', status: 400 }); check(t.status === 422 && t.j.error === 'unreadable', 'upstream 400 (bad audio) → 422 unreadable', t)
t = await tryMode({ kind: 'status', status: 401 }); check(t.status === 503, 'upstream 401 (our key is wrong) → 503, nothing about it leaks', t)
t = await tryMode({ kind: 'garbage' }); check(t.status === 503, 'upstream sent garbage → 503', t)
t = await tryMode({ kind: 'slow', ms: 3000, text: 'late' }); check(t.status === 503 && t.j.error === 'ai_unavailable', 'upstream too slow (timeout 0.9 s) → 503', t)
check(await fetch(`${B}/api/health`).then((x) => x.ok), 'the server is still healthy')

console.log('\n— delivery to the owner\'s own pet (for=pet)')
const to = await mk(`tr_own_${sfx}`)
const tf = await mk(`tr_fri_${sfx}`)
await gap(); mode = { kind: 'ok', text: 'come here please' }
r = await post(B, to, webm(5000), '?for=pet'); j = await r.json()
check(r.status === 200 && j.pet === null && j.petError === 'no_pet' && j.text === 'come here please', 'no companion → the text comes back, pet:null, petError:no_pet', j)
const pr = await fetch(`${B}/api/companion/pair`, { method: 'POST', headers: { authorization: `Bearer ${to}`, 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'claude', name: 'Biscuit' }) })
check(pr.status === 200, 'owner paired a companion')
const acts: any[] = []
const ws = new WebSocket(`${B.replace('http', 'ws')}/ws?token=${tf}&room=${code}`)
ws.onmessage = (e) => { try { const m = JSON.parse(String(e.data)); if (m.t === 'companion:act') acts.push(m) } catch { /* ignore */ } }
await new Promise((res) => (ws.onopen = () => res(null)))
await gap(); mode = { kind: 'ok', text: 'what a lovely tree' }
r = await post(B, to, webm(5000), '?for=pet&lang=en'); j = await r.json()
check(r.status === 200 && j.pet?.name === 'Biscuit' && j.pet?.heard === true && j.text === 'what a lovely tree', 'owner clip for=pet → delivered to Biscuit', j)
await Bun.sleep(200)
check(acts.some((a) => a.action === 'inbox' && a.owner === `tr_own_${sfx}` && a.data.from === `tr_own_${sfx}`), 'room sees companion:act inbox "Message from <owner>" (same as a typed @Biscuit line)', acts.map((a) => a.action))
await gap()
r = await post(B, tf, webm(5000), '?for=pet'); j = await r.json()
check(r.status === 200 && j.pet === null && j.petError === 'no_pet', 'a friend can only address their OWN pet (they have none): the owner\'s pet gets nothing', j)
check(!acts.some((a) => a.action === 'inbox' && a.data.from === `tr_fri_${sfx}`), 'no inbox act from the friend')
ws.close()

console.log('\n— secrets')
const logs = S.log.join('\n')
check(!logs.includes(KEY), 'the key is not in the server log')
for (const x of [await post(B, ta, webm(5000)), await post(B, ta, randomBytes(100))]) check(!(await x.text()).includes(KEY), 'response has no key')
check(seen.every((x) => x.auth), 'every upstream call carried the key as a bearer header only')
S.kill()

console.log('\n— per-minute allowance (own backend: 3 clips a minute, no gap)')
const S3 = await boot('tr3', { TRANSCRIBE_GAP_MS: '0', TRANSCRIBE_PER_MIN: '3' })
{
  mode = { kind: 'ok', text: 'hi' }
  const t3 = await login(S3.B, `tr_m_${sfx}`), t4 = await login(S3.B, `tr_n_${sfx}`)
  const c3 = (await (await fetch(`${S3.B}/api/rooms`, { method: 'POST', headers: { authorization: `Bearer ${t3}`, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'm' }) })).json()).code
  await fetch(`${S3.B}/api/rooms/${c3}/join`, { method: 'POST', headers: { authorization: `Bearer ${t4}`, 'content-type': 'application/json' }, body: '{}' })
  const codes: number[] = []
  for (let i = 0; i < 5; i++) codes.push((await post(S3.B, t3, webm(5000))).status)
  check(codes.join() === '200,200,200,429,429', 'only 3 clips a minute for one player', codes)
  const x = await post(S3.B, t3, webm(5000)); const xj: any = await x.json()
  check(xj.error === 'too_many' && xj.retryAfter >= 1 && xj.retryAfter <= 60 && Number(x.headers.get('retry-after')) === xj.retryAfter, 'too_many carries a sensible Retry-After', xj)
  check((await post(S3.B, t4, webm(5000))).status === 200, 'another player is not affected')
}
S3.kill()

console.log('\n— AI off (no key)')
const S2 = await boot('tr2', {}, false)
const tx = await login(S2.B, `tr_off_${sfx}`)
const c2 = (await (await fetch(`${S2.B}/api/rooms`, { method: 'POST', headers: { authorization: `Bearer ${tx}`, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'off' }) })).json()).code
r = await post(S2.B, tx, webm(5000)); j = await r.json()
check(c2 && r.status === 503 && j.error === 'ai_off' && Number(r.headers.get('retry-after')) > 0, 'no key configured → 503 ai_off with Retry-After', j)
check(await fetch(`${S2.B}/api/health`).then((x) => x.ok), 'server fine')
S2.kill()
mock.stop(true)

console.log(`\n${failures ? '✗' : '✓'} ${passes} passed, ${failures} failed`)
if (failures) console.log(S.log.slice(-15).join('\n'))
process.exit(failures ? 1 : 0)
