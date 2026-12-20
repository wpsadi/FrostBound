// bun scripts/email-e2e.ts — SMTP sink only, never sends real email.
process.env.DATABASE_URL ||= 'postgres://unused:unused@127.0.0.1:1/unused'
import { startSink } from './lib/smtpsink'
const { Email, EmailNotConfiguredError, EmailSendError, maskEmail } = await import('../src/utils/email')
const { buildInviteEmail } = await import('../src/utils/inviteEmail')

let fails = 0
const out = console.log.bind(console)
const ok = (c: unknown, m: string) => { if (c) out('  ok  ' + m); else { fails++; out('FAIL  ' + m) } }
const base = { from: 'Frostbound <no-reply@example.com>', host: '127.0.0.1' }
const PASS = 'S3cretPassw0rd!'
const ADDR = 'alice.longname@example.com'
const link = 'https://play.example.com/?room=ABC123&x=1'
const evil = `<script>alert("x")</script> & 'q'\r\nBcc: x@evil.com`
const room = { code: 'ABC123', title: evil, tagline: '<img src=x onerror=1> "quoted"', theme: 'dark' as const, members: 3, maxMembers: 6, status: 'playing', day: 2 }

// capture logs
const logs: string[] = []
const oc = { log: console.log, err: console.error }
const cap = (...a: any[]) => logs.push(a.join(' '))

// 0 unconfigured
Email.override = { host: '', from: '' }
ok(Email.configured === false, 'unconfigured -> configured=false')
try { await Email.send({ to: ADDR, subject: 's', text: 't' }); ok(false, 'should reject') } catch (e) { ok(e instanceof EmailNotConfiguredError, 'unconfigured -> EmailNotConfiguredError') }

// maskEmail
ok(maskEmail('alice@example.com') === 'a***@example.com', 'maskEmail')

// builder
const m = buildInviteEmail({ inviter: 'Bob<b>"&\r\nBcc: y', room, link })
ok(!/[\r\n]/.test(m.subject), 'subject has no CR/LF')
ok(!m.html.includes('<script') && !m.html.includes('<img'), 'html: tags escaped')
ok(m.html.includes('&lt;script&gt;') && m.html.includes('&quot;') && m.html.includes('&amp;'), 'html: entities present')
ok(m.html.includes('href="https://play.example.com/?room=ABC123&amp;x=1"'), 'html: link escaped in attribute')
ok(m.text.includes(link), 'text: exact link')
for (const bad of ['javascript:alert(1)', '/relative', 'ftp://x.y/']) {
  try { buildInviteEmail({ inviter: 'a', room, link: bad }); ok(false, 'bad link accepted ' + bad) } catch { ok(true, 'rejects link ' + bad) }
}

// delivery plain AUTH
for (const secure of [false]) {
  const sink = await startSink({ user: 'mailer', pass: PASS })
  Email.override = { ...base, port: sink.port, secure, user: 'mailer', pass: PASS }
  console.log = cap; console.error = cap
  let err: any
  try { await Email.send({ to: ADDR, ...m }) } catch (e) { err = e }
  console.log = oc.log; console.error = oc.err
  ok(!err, 'delivered via AUTH (plain, no TLS)' + (err ? ' ' + err.message : ''))
  ok(sink.messages.length === 1, 'sink got exactly 1 message')
  const g = sink.messages[0]
  ok(g?.rcpt.length === 1 && g.rcpt[0]!.includes(ADDR), 'one RCPT only')
  ok(g?.authUser === 'mailer' && g?.authPass === PASS, 'AUTH credentials reached sink')
  const d = g?.data ?? ''
  ok(/content-type: text\/plain/i.test(d) && /content-type: text\/html/i.test(d), 'text + html parts')
  const head = d.split(/\r\n\r\n/)[0] ?? ''
  ok(!/^bcc:/im.test(head), 'no injected Bcc header')
  ok(!/x@evil\.com/.test(head), 'no evil address in headers')
  const qp = (x: string) => x.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
  const htmlPart = qp(d.slice(d.search(/content-type: text\/html/i)))
  ok(!htmlPart.includes('<script') && htmlPart.includes('&lt;script&gt;'), 'html part: no raw <script>, escaped form present')
  ok(d.includes('Subject:'), 'subject header present')
  ok(!logs.some((l) => l.includes(ADDR) || l.includes(PASS) || l.includes('mailer')), 'logs hold no full address / password')
  ok(logs.some((l) => l.includes('a***@example.com')), 'logs contain masked address')
  sink.stop()
}

// clean decoded content check
{
  const sink = await startSink()
  Email.override = { ...base, port: sink.port, secure: false, user: '', pass: '' }
  const m2 = buildInviteEmail({ inviter: 'Zed', room: { ...room, title: 'Cosy Cabin', tagline: 'Hot cocoa' }, link })
  await Email.send({ to: 'bob@example.com', ...m2 })
  const d = sink.messages[0]!.data
  const dec = d.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
  ok(dec.includes('Zed invited you to Cosy Cabin on Frostbound'), 'subject: inviter + room title')
  ok(dec.includes(link), 'exact link in message')
  ok(dec.includes('3 of 6 friends are already in'), 'members line')
  ok(dec.includes('ABC123') && dec.includes('Join the room'), 'room code + button')
  ok(dec.includes("If you don't know them, ignore this email."), 'footer')
  // two sends -> separate envelopes
  await Email.send({ to: 'carol@example.com', ...m2 })
  ok(sink.messages.length === 2 && sink.messages.every((x) => x.rcpt.length === 1), 'one recipient per message')
  sink.stop()
}

// bad credentials
{
  const sink = await startSink({ user: 'u', pass: 'right' })
  Email.override = { ...base, port: sink.port, secure: false, user: 'u', pass: 'wrong-pass-xyz' }
  console.log = cap; console.error = cap; logs.length = 0
  try { await Email.send({ to: ADDR, ...m }); ok(false, 'should fail') } catch (e) { ok(e instanceof EmailSendError, 'bad auth -> EmailSendError') }
  console.log = oc.log; console.error = oc.err
  ok(!logs.some((l) => l.includes('wrong-pass-xyz') || l.includes(ADDR)), 'failure logs hold no secrets')
  sink.stop()
}

// SMTP_SECURE=true against a plain sink must fail cleanly (handshake error), not hang
{
  const sink = await startSink()
  Email.override = { ...base, port: sink.port, secure: true, user: '', pass: '' }
  console.error = cap
  const t0 = Date.now()
  try { await Email.send({ to: ADDR, ...m }); ok(false, 'secure on plain should fail') } catch (e) { ok(e instanceof EmailSendError, 'secure=true handled (TLS handshake fails -> EmailSendError)') }
  console.error = oc.err
  ok(Date.now() - t0 < 12_000, 'secure failure within timeout')
  sink.stop()
}

// timeout: server accepts but never greets
{
  const sink = await startSink({ mode: 'hang' })
  Email.override = { ...base, port: sink.port, secure: false, user: '', pass: '' }
  console.error = cap
  const t0 = Date.now()
  try { await Email.send({ to: ADDR, ...m }); ok(false, 'hang should fail') } catch (e) { ok(e instanceof EmailSendError, 'hang -> EmailSendError') }
  console.error = oc.err
  const dt = Date.now() - t0
  ok(dt >= 8_000 && dt < 13_000, `timeout ~10s (${dt}ms)`)
  sink.stop()
}

console.log(fails ? `\n${fails} FAILED` : '\nALL OK')
process.exit(fails ? 1 : 0)
