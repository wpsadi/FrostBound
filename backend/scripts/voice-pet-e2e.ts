// Pet-in-the-call test (docs/VOICE.md "Companion pets in the call"). Boots its OWN backend on a free random port with a
// throwaway DB (AI off: --no-env-file, OPENAI_* stripped; never :4000) and checks that a paired companion appears in the
// /voice roster as kind:'pet' exactly while its OWNER is in the call: owner joins → pet shows, owner leaves / disconnects →
// pet gone, a late joiner sees it, pairing / unpairing / renaming while the owner is in the call updates every roster,
// a listen-only owner has no pet in the call, pets never take an audio slot and can't be host-muted.
//
//   cd backend && bun scripts/voice-pet-e2e.ts        (free random port + DB under /tmp/frostbound-qa; VOICE_PORT=… to override)
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { pickPort, testDb } from './testenv'
import { VOICE_PET_SLOT_BASE, type VoiceRosterSlot } from '../src/game/protocol'

const PORT = pickPort(process.env.VOICE_PORT)
const B = `http://127.0.0.1:${PORT}`
const dbFile = await testDb('voicepet')
const env: Record<string, string> = {}
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^OPENAI_/.test(k)) env[k] = v
Object.assign(env, { FB_TEST_JUDGE: '1', FB_PLAY_SCALE: '0.02', RATE_LIMIT_SCALE: '1000', AUTH_LOGIN_RATE_MAX: '100000', PORT: String(PORT), DATABASE_URL: dbFile, BETTER_AUTH_SECRET: randomBytes(24).toString("hex") })
if (await fetch(`${B}/api/health`).then(() => true, () => false)) { console.error(`port ${PORT} is busy — set VOICE_PORT`); process.exit(2) }
const server = Bun.spawn(['bun', '--no-env-file', 'src/index.ts'], { cwd: join(import.meta.dir, '..'), env, stdout: 'pipe', stderr: 'pipe' })
const serverLines: string[] = []
for (const stream of [server.stdout, server.stderr]) {
  ;(async () => {
    const dec = new TextDecoder(); let buf = ''
    for await (const chunk of stream as ReadableStream<Uint8Array>) {
      buf += dec.decode(chunk); const lines = buf.split('\n'); buf = lines.pop()!
      for (const l of lines) if (l.trim()) serverLines.push(l)
    }
  })()
}
function cleanup() { server.kill();}
process.on('exit', cleanup)
process.on('SIGINT', () => process.exit(130))
let up = false
for (let i = 0; i < 80 && !up; i++) { up = await fetch(`${B}/api/health`).then((r) => r.ok, () => false); if (!up) await Bun.sleep(200) }
if (!up) { console.error('backend did not come up'); console.error(serverLines.join('\n')); process.exit(2) }

let failures = 0, passes = 0
const check = (cond: unknown, label: string, extra?: unknown) => {
  if (cond) { passes++; console.log(`  ✓ ${label}`) } else { failures++; console.log(`  ✗ ${label}`, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)) }
}
async function until(cond: () => boolean, ms = 3000) { const end = Date.now() + ms; while (Date.now() < end) { if (cond()) return true; await Bun.sleep(15) } return cond() }
const suffix = Math.random().toString(36).slice(2, 6)
let ip = 1
const login = async (u: string) => (await (await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.88.0.${ip++}` }, body: JSON.stringify({ username: u, password: 'secret1' }) })).json()).token as string
const api = (t: string, path: string, body?: unknown, method?: string) => fetch(`${B}/api${path}`, { method: method ?? (body ? 'POST' : 'GET'), headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })

type Roster = { t: 'roster'; host: string | null; slots: VoiceRosterSlot[] }
class V {
  ws!: WebSocket
  roster: Roster | null = null
  texts: any[] = []
  rosters = 0
  constructor(public name: string, public token: string, public code: string) {}
  pets() { return (this.roster?.slots ?? []).filter((s) => s.kind === 'pet') as Extract<VoiceRosterSlot, { kind: 'pet' }>[] }
  people() { return (this.roster?.slots ?? []).filter((s) => s.kind !== 'pet') }
  async open(listen: boolean) {
    this.roster = null
    const ws = new WebSocket(`${B.replace('http', 'ws')}/voice?token=${this.token}&room=${this.code}${listen ? '&listen=1' : ''}`)
    ws.binaryType = 'arraybuffer'
    this.ws = ws
    ws.onmessage = (e) => { if (typeof e.data !== 'string') return; const m = JSON.parse(e.data); if (m.t === 'roster') { this.roster = m; this.rosters++ } else this.texts.push(m) }
    return until(() => !!this.roster)
  }
  state(inCall: boolean) { this.ws.send(JSON.stringify({ t: 'state', mic: true, muted: false, deaf: false, inCall })) }
  close() { this.ws.close() }
}

const A = `own_${suffix}`, Bn = `fri_${suffix}`, C = `late_${suffix}`
const [ta, tb, tc] = await Promise.all([login(A), login(Bn), login(C)])
const code = (await (await api(ta, '/rooms', { name: 'pet call' })).json()).code as string
await api(tb, `/rooms/${code}/join`, {})
console.log(`voice-pet e2e — backend :${PORT}, room ${code}`)

console.log('\n— a pet paired while its owner is NOT in the call stays out of it')
const a = new V(A, ta, code), b = new V(Bn, tb, code)
await a.open(true); await b.open(true)
const pr = await api(ta, '/companion/pair', { kind: 'claude', name: 'Biscuit' })
check(pr.status === 200, 'owner paired a companion')
await Bun.sleep(150)
check(a.pets().length === 0 && b.pets().length === 0, 'listen-only owner: no pet in the call roster')
check(VOICE_PET_SLOT_BASE === 6, 'pet slots start after the 6 audio slots')

console.log('\n— owner joins the call → the pet joins with them')
const petId = ((await (await api(ta, '/companion')).json()) as any).id as string
a.state(true)
check(await until(() => b.pets().length === 1 && a.pets().length === 1), 'both rosters list exactly one pet')
const p = b.pets()[0]!
check(p.kind === 'pet' && p.owner === A && p.name === 'Biscuit' && p.petKind === 'claude' && p.user === petId, 'pet entry: kind, owner, name, petKind, id', p)
check(p.slot >= VOICE_PET_SLOT_BASE && p.inCall === true && p.mic === false && p.speaking === false, 'pet slot is outside the audio slots, in call, no mic', p)
check(!b.people().some((s) => s.user === petId) && b.people().every((s) => s.slot < VOICE_PET_SLOT_BASE), 'people keep audio slots 0..5 and the pet is not a person')
check(b.people().length === 2, 'roster still lists the two humans')

console.log('\n— a late joiner sees the pet at once')
await api(tc, `/rooms/${code}/join`, {})
const c = new V(C, tc, code)
await c.open(true)
check(c.pets().length === 1 && c.pets()[0]!.name === 'Biscuit', 'late listen-only joiner: first roster already has the pet', c.roster)
c.state(true)
await until(() => c.people().some((s) => s.user === C && s.inCall))
check(c.pets().length === 1, 'late joiner who joins the call still sees one pet (not duplicated)')

console.log('\n— the pet is not a voice socket')
b.ws.send(JSON.stringify({ t: 'hostmute', user: petId, value: true }))
await Bun.sleep(150)
check(b.texts.some((m) => m.t === 'error'), 'host-muting a pet is refused (no such friend)')

console.log('\n— owner leaves the call → the pet leaves')
a.state(false)
check(await until(() => b.pets().length === 0 && c.pets().length === 0 && a.pets().length === 0), 'pet gone from every roster')
a.state(true)
check(await until(() => b.pets().length === 1), 'owner rejoins: the pet is back')
a.close()
check(await until(() => b.pets().length === 0 && c.pets().length === 0), 'owner disconnects: pet gone')
await a.open(false)
check(await until(() => b.pets().length === 1 && a.pets().length === 1), 'owner reconnects straight into the call: pet back')

console.log('\n— pairing changes while the owner is in the call')
const del = await api(ta, '/companion/pair', undefined, 'DELETE')
check(del.status === 200 && await until(() => b.pets().length === 0 && a.pets().length === 0), 'unpaired: pet leaves every roster')
await api(ta, '/companion/pair', { kind: 'chatgpt', name: 'Nimbus' })
check(await until(() => b.pets().length === 1 && b.pets()[0]!.petKind === 'chatgpt' && b.pets()[0]!.name === 'Nimbus'), 'paired a cat while in the call: it appears')
const id2 = b.pets()[0]!.user
await api(ta, '/companion/pair', { kind: 'claude', name: 'Rex' })
check(await until(() => b.pets().length === 1 && b.pets()[0]!.name === 'Rex' && b.pets()[0]!.user !== id2), 're-pairing replaces the pet in place (one pet per owner)')

console.log('\n— a friend without a pet, and a non-member')
check(c.pets().every((s) => s.owner === A), 'only the owner has a pet entry')
const outsider = new V(`out_${suffix}`, await login(`out_${suffix}`), code)
check(!(await outsider.open(true)), 'a non-member still gets no roster')

console.log('\n— owner leaves the room → pet and voice are cut')
await api(ta, '/rooms/leave', {})
check(await until(() => b.pets().length === 0), 'pet gone after the owner left the room')

for (const v of [a, b, c]) try { v.close() } catch { /* closed */ }
console.log(`\n${failures ? '✗' : '✓'} ${passes} passed, ${failures} failed`)
if (failures) console.log(serverLines.slice(-20).join('\n'))
process.exit(failures ? 1 : 0)
