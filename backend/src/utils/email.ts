// NOTE: '../env' is a relative import for the current flat layout; after a move to the
// vdogen-style layout change it to '@/env' (the only import that needs updating).
import nodemailer from 'nodemailer'
import { env } from '../env'

export class EmailNotConfiguredError extends Error {
  constructor() { super('Email is not configured (set SMTP_HOST and EMAIL_FROM)'); this.name = 'EmailNotConfiguredError' }
}
export class EmailSendError extends Error {
  constructor(message: string) { super(message); this.name = 'EmailSendError' }
}

export type EmailMessage = { to: string; subject: string; text: string; html?: string }
const TIMEOUT_MS = 10_000

/** 'alice@example.com' -> 'a***@example.com' (safe for logs). */
export function maskEmail(addr: string): string {
  const s = String(addr ?? '')
  const at = s.lastIndexOf('@')
  if (at < 1) return '***'
  return `${s[0]}***${s.slice(at)}`
}

/** Strip CR/LF and other control chars (header-injection safe), collapse whitespace. */
export function cleanHeader(v: string): string {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim()
}

const ADDR_RE = /^[^\s@<>(),;:"\\\[\]]+@[^\s@<>(),;:"\\\[\]]+\.[^\s@<>(),;:"\\\[\]]+$/
export function isValidAddress(a: string): boolean {
  return typeof a === 'string' && a.length <= 254 && ADDR_RE.test(a)
}

export class Email {
  /** Test seam: overrides env.smtp (so tests need no env mutation). */
  static override: Partial<typeof env.smtp> | null = null
  private static cfg() { return { ...env.smtp, ...(Email.override ?? {}) } }
  /** One clear boot warning when SMTP is half-configured (call once at startup). */
  static warnIfPartial(): void {
    const c = Email.cfg()
    if (c.host && !c.from) console.warn('[email] EMAIL_FROM missing: invite emails are disabled until it is set (no sender is guessed)')
  }
  static get configured(): boolean { const c = Email.cfg(); return !!c.host && !!c.from }

  /** Send ONE message to ONE recipient. Rejects with EmailNotConfiguredError / EmailSendError. */
  static async send(m: EmailMessage): Promise<void> {
    const c = Email.cfg()
    if (!c.host || !c.from) throw new EmailNotConfiguredError()
    const to = cleanHeader(m.to)
    if (!isValidAddress(to)) throw new EmailSendError('invalid recipient address')
    const subject = cleanHeader(m.subject).slice(0, 200)
    const transport = nodemailer.createTransport({
      host: c.host, port: c.port, secure: c.secure,
      // port 587 = STARTTLS: never downgrade to plaintext (loopback test sinks are the only exception)
      requireTLS: !c.secure && !/^(localhost|127\.0\.0\.1|\[?::1\]?)$/i.test(c.host),
      auth: c.user ? { user: c.user, pass: c.pass } : undefined,
      connectionTimeout: TIMEOUT_MS, greetingTimeout: TIMEOUT_MS, socketTimeout: TIMEOUT_MS,
      dnsTimeout: TIMEOUT_MS,
      disableFileAccess: true, disableUrlAccess: true,
    })
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const sending = transport.sendMail({
        from: cleanHeader(c.from), to, subject, text: m.text, html: m.html,
        envelope: { from: extractAddress(c.from), to: [to] },
      })
      const timeout = new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error('timed out')), TIMEOUT_MS) })
      await Promise.race([sending, timeout])
      console.log(`[email] sent to ${maskEmail(to)}`)
    } catch (e: any) {
      const code = typeof e?.code === 'string' ? e.code : (e?.message === 'timed out' ? 'ETIMEDOUT' : 'ESEND')
      console.error(`[email] send to ${maskEmail(to)} failed (${code})`)
      throw new EmailSendError(`email delivery failed (${code})`)
    } finally {
      if (timer) clearTimeout(timer)
      try { transport.close() } catch {}
    }
  }
}

function extractAddress(from: string): string {
  const m = /<([^<>]+)>\s*$/.exec(from)
  return cleanHeader(m ? m[1]! : from)
}
