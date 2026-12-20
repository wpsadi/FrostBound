// REAL-upstream check of POST /api/voice/transcribe (model gpt-transcribe). Boots a throwaway backend (random port, temp DB) with the
// key / base URL read from backend/.env (never printed), then sends: a synthetic tone (proves the 200 + empty-text path) and every
// clip found in SPEECH_DIR (default /tmp/frostbound-qa/speech): en*.wav|webm, hi*.wav|webm, hinglish*.wav|webm (the prefix is the lang hint).
// Make clips with e.g.  espeak-ng -v en -w en.wav "Biscuit, come here and look at the tree"   /  espeak-ng -v hi -w hi.wav "..."
// Prints the transcripts and the latency per clip.   cd backend && bun scripts/transcribe-real.ts
import { readFileSync, readdirSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { pickPort, testDb } from './testenv'

const envFile = join(import.meta.dir, '..', '.env')
const up: Record<string, string> = {}
if (existsSync(envFile)) for (const l of readFileSync(envFile, 'utf8').split('\n')) { const m = /^(OPENAI_API_KEY|OPENAI_BASE_URL)=(.*)$/.exec(l.trim()); if (m) up[m[1]!] = m[2]!.replace(/^["']|["']$/g, '') }
if (!up.OPENAI_API_KEY) { console.error('no OPENAI_API_KEY in backend/.env'); process.exit(2) }
const port = pickPort(), db = await testDb('trreal'), B = `http://127.0.0.1:${port}`
const env: Record<string, string> = {}
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^OPENAI_/.test(k)) env[k] = v
Object.assign(env, up, { PORT: String(port), DATABASE_URL: db, BETTER_AUTH_SECRET: randomBytes(24).toString("hex"), TRANSCRIBE_GAP_MS: '0', TRANSCRIBE_PER_MIN: '100' })
const p = Bun.spawn(['bun', '--no-env-file', 'src/index.ts'], { cwd: join(import.meta.dir, '..'), env, stdout: 'ignore', stderr: 'ignore' })
const bye = () => { p.kill();}
process.on('exit', bye)
for (let i = 0; i < 80 && !(await fetch(`${B}/api/health`).then((r) => r.ok, () => false)); i++) await Bun.sleep(200)
const token = (await (await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'real_' + Math.random().toString(36).slice(2, 6), password: 'secret1' }) })).json()).token as string
await fetch(`${B}/api/rooms`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'real stt' }) })

function tone(seconds: number, rate = 16000): Uint8Array {
  const data = Math.round(seconds * rate * 2), b = new Uint8Array(44 + data), dv = new DataView(b.buffer)
  const tag = (o: number, s: string) => [...s].forEach((c, i) => (b[o + i] = c.charCodeAt(0)))
  tag(0, 'RIFF'); dv.setUint32(4, 36 + data, true); tag(8, 'WAVE'); tag(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true)
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); tag(36, 'data'); dv.setUint32(40, data, true)
  for (let i = 0; i < data / 2; i++) dv.setInt16(44 + i * 2, Math.round(Math.sin((i / rate) * 2 * Math.PI * 440) * 9000), true)
  return b
}
async function send(label: string, body: Uint8Array, type: string, lang: string) {
  const t0 = performance.now()
  const r = await fetch(`${B}/api/voice/transcribe?lang=${lang}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': type }, body: body as BodyInit })
  const j = await r.json().catch(() => ({})) as Record<string, unknown>
  console.log(`${label.padEnd(24)} HTTP ${r.status}  ${Math.round(performance.now() - t0)} ms  ${JSON.stringify(j.text !== undefined ? { text: j.text, empty: j.empty ?? false } : { error: j.error, message: j.message })}`)
}
await send('tone 1.5 s (en hint)', tone(1.5), 'audio/wav', 'en')
const silence = tone(1); silence.fill(0, 44)
await send('silence 1 s', silence, 'audio/wav', 'en')
const dir = process.env.SPEECH_DIR ?? '/tmp/frostbound-qa/speech'
if (existsSync(dir)) {
  for (const f of readdirSync(dir).sort()) {
    const m = /^(en|hi|hinglish)[^.]*\.(wav|webm|ogg|m4a)$/.exec(f)
    if (!m) continue
    const type = m[2] === 'wav' ? 'audio/wav' : m[2] === 'm4a' ? 'audio/mp4' : `audio/${m[2]}`
    await send(f, new Uint8Array(readFileSync(join(dir, f))), type, m[1]!)
  }
} else console.log(`(no ${dir}: no speech clips were available to test with)`)
process.exit(0)
