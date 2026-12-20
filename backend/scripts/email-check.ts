// Usage: bun scripts/email-check.ts you@example.com   (needs SMTP_* + EMAIL_FROM in backend/.env)
// DATABASE_URL is required by ../src/env; a dummy is fine here because nothing connects.
process.env.DATABASE_URL ||= 'postgres://unused:unused@127.0.0.1:1/unused'
const { Email, EmailNotConfiguredError, maskEmail } = await import('../src/utils/email')
const { buildInviteEmail } = await import('../src/utils/inviteEmail')

const to = process.argv[2]
if (!to || !to.includes('@')) { console.error('usage: bun scripts/email-check.ts you@example.com'); process.exit(2) }
if (!Email.configured) { console.error('FAIL: email not configured (set SMTP_HOST and EMAIL_FROM)'); process.exit(1) }
const m = buildInviteEmail({
  inviter: 'Test-Sender (email-check)',
  room: { code: 'TEST42', title: '[TEST] Frostbound email check', tagline: 'This is only a test of the invite email. Nothing to do.', theme: 'light', members: 2, maxMembers: 6, status: 'lobby' },
  link: 'http://localhost:3000/?room=TEST42',
})
try {
  await Email.send({ to, ...m, subject: '[TEST] ' + m.subject })
  console.log(`OK: test invite sent to ${maskEmail(to)}`)
} catch (e) {
  console.error(`FAIL: ${e instanceof EmailNotConfiguredError ? 'not configured' : (e as Error).message}`)
  process.exit(1)
}
