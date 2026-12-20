// Recipient hygiene for invite emails: normalisation + a small built-in denylist of throwaway domains.

const DISPOSABLE = new Set([
  'mailinator.com', 'guerrillamail.com', 'guerrillamail.net', 'guerrillamail.org', 'sharklasers.com', 'grr.la', 'guerrillamailblock.com',
  '10minutemail.com', '10minutemail.net', 'tempmail.com', 'temp-mail.org', 'temp-mail.io', 'tempmailo.com', 'tempail.com',
  'throwawaymail.com', 'yopmail.com', 'yopmail.net', 'yopmail.fr', 'trashmail.com', 'trashmail.net', 'trashmail.de', 'getnada.com', 'nada.email',
  'maildrop.cc', 'dispostable.com', 'fakeinbox.com', 'mailnesia.com', 'mintemail.com', 'mohmal.com', 'emailondeck.com', 'spamgourmet.com',
  'discard.email', 'mytemp.email', 'moakt.com', 'burnermail.io', 'inboxkitten.com', 'mailcatch.com', 'spambox.us', 'tmail.ws', 'tmpmail.org',
  'tmpmail.net', 'dropmail.me', 'harakirimail.com', 'anonbox.net', 'mailpoof.com', 'emailfake.com', 'fakemail.net', 'tempinbox.com',
])
// never mail internal / non-routable targets
const BLOCKED = /(^|\.)(localhost|local|internal|invalid|test|example|onion|lan)$/i

/** trim + lowercase + dedupe (order kept). */
export function normaliseEmails(list: string[]): string[] {
  return [...new Set(list.map((e) => String(e ?? '').trim().toLowerCase()).filter(Boolean))]
}

export function isBlockedDomain(addr: string): boolean {
  const d = addr.slice(addr.lastIndexOf('@') + 1).toLowerCase().replace(/\.$/, '')
  if (!d || BLOCKED.test(d) || /^\d+\.\d+\.\d+\.\d+$/.test(d) || d.startsWith('[')) return true
  const parts = d.split('.')
  for (let i = 0; i < parts.length - 1; i++) if (DISPOSABLE.has(parts.slice(i).join('.'))) return true
  return false
}
