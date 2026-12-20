// Pure message builder: no I/O, no env. Every dynamic string is escaped / header-cleaned.

export type InviteRoom = {
  code: string; title: string; tagline: string
  theme: 'light' | 'dark'; members: number; maxMembers: number
  status: string; day?: number | null
}
export type InviteInput = { inviter: string; room: InviteRoom; link: string }

const esc = (s: string) => String(s ?? '').replace(/[&<>"'`]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' } as Record<string, string>)[c]!)
const oneLine = (s: string) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim()
const trunc = (s: string, n: number) => { const a = [...s]; return a.length <= n ? s : a.slice(0, n - 1).join('').trimEnd() + '…' }
const safeText = (s: string, n: number) => trunc(oneLine(s), n)

export function validateLink(link: string): string {
  let u: URL
  try { u = new URL(link) } catch { throw new Error('invite link must be an absolute http(s) URL') }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('invite link must be an absolute http(s) URL')
  if (/[\u0000-\u001f\u007f\s]/.test(link)) throw new Error('invite link contains illegal characters')
  return u.toString()
}

export function buildInviteEmail(inp: InviteInput): { subject: string; text: string; html: string } {
  const link = validateLink(inp.link)
  const inviter = safeText(inp.inviter, 40) || 'A friend'
  const r = inp.room
  const title = safeText(r.title, 60) || 'a Frostbound room'
  const tagline = safeText(r.tagline, 200)
  const code = safeText(r.code, 24)
  const max = Math.max(1, Math.floor(r.maxMembers) || 1)
  const members = Math.max(0, Math.min(max, Math.floor(r.members) || 0))
  const mood = r.theme === 'dark' ? 'gently spooky' : 'cosy'
  const day = r.day && r.day > 0 ? Math.floor(r.day) : 0
  const already = `${members} of ${max} friends are already in`
  const dayLine = day ? `The adventure has begun: they are on day ${day}.` : (r.status === 'lobby' || r.status === 'waiting' ? 'The adventure has not started yet - you can join from the start.' : '')
  const subject = `${trunc(inviter, 30)} invited you to ${trunc(title, 50)} on Frostbound`
  const footer = `You got this because ${inviter} invited you. If you don't know them, ignore this email.`

  const text = [
    `${inviter} invited you to join "${title}" on Frostbound.`,
    '',
    tagline,
    '',
    `Mood: ${mood}`,
    already + '.',
    dayLine,
    `Room code: ${code}`,
    '',
    'Join the room:',
    link,
    '',
    '--',
    footer,
  ].filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n').replace(/\n{3,}/g, '\n\n') + '\n'

  const L = esc(link)
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#e8f0f8;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(inviter)} saved you a seat by the fire.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#e8f0f8;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#fffdf9;border-radius:16px;border:1px solid #cfdceb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#26364a;">
<tr><td style="background:#1f3b5c;border-radius:15px 15px 0 0;padding:20px 28px;color:#fff6e0;font-size:20px;font-weight:700;letter-spacing:.5px;">&#10052; Frostbound</td></tr>
<tr><td style="padding:28px 28px 8px 28px;font-size:16px;line-height:1.5;">
<p style="margin:0 0 12px 0;"><strong style="color:#b4472f;">${esc(inviter)}</strong> invited you to join</p>
<h1 style="margin:0 0 8px 0;font-size:24px;line-height:1.25;color:#1f3b5c;">${esc(title)}</h1>
${tagline ? `<p style="margin:0 0 18px 0;color:#52667d;font-style:italic;">${esc(tagline)}</p>` : ''}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#f3ece0;border-radius:10px;"><tr><td style="padding:14px 16px;font-size:14px;line-height:1.7;">
<strong>Mood:</strong> ${mood}<br>
<strong>Friends:</strong> ${esc(already)}<br>
${dayLine ? `<strong>Story:</strong> ${esc(dayLine)}<br>` : ''}<strong>Room code:</strong> <span style="font-family:'SFMono-Regular',Consolas,Menlo,monospace;letter-spacing:2px;">${esc(code)}</span>
</td></tr></table>
</td></tr>
<tr><td align="center" style="padding:20px 28px 8px 28px;">
<a href="${L}" target="_blank" style="display:inline-block;background:#c8553d;color:#ffffff;text-decoration:none;font-weight:700;font-size:18px;padding:14px 36px;border-radius:999px;">Join the room</a>
</td></tr>
<tr><td style="padding:12px 28px 24px 28px;font-size:13px;line-height:1.5;color:#52667d;text-align:center;">Or paste this link into your browser:<br><a href="${L}" style="color:#1f5f99;word-break:break-all;">${L}</a></td></tr>
<tr><td style="border-top:1px solid #e3e9f1;padding:16px 28px 22px 28px;font-size:12px;line-height:1.5;color:#7a8a9c;">${esc(footer)}</td></tr>
</table></td></tr></table></body></html>`
  return { subject, text, html }
}
