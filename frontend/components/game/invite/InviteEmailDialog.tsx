'use client'
/**
 * "Invite by email" (optional): opens right after the invite link is copied. Add up to 5 addresses as chips
 * (Enter / comma / blur), Send → POST /api/rooms/:code/invite-email {emails}. The server mails the link
 * with the inviter's name and room info. Every outcome is shown (sent / friendly error + retry).
 */
import { useEffect, useRef, useState } from 'react'
import { Modal } from '@/components/ui/Panel'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { Loader } from '@/components/ui/Loader'
import { Layer } from '../companion/bits'
import { api, ApiError } from '@/lib/api'
import { sfx } from '@/lib/audio/sfx'
import { useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'
import { closeInviteEmail, useInviteEmailUi } from './store'

const MAX = 5
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/
const isEmail = (s: string) => s.length <= 254 && EMAIL_RE.test(s)
const split = (s: string) => s.split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean)
const mask = (e: string) => { const [u = '', d = ''] = e.split('@'); return `${u.slice(0, 1)}***@${d}` }

export function InviteEmailLayer() {
  const code = useInviteEmailUi((s) => s.code)
  if (!code) return null
  return <Layer><DialogBody key={code} code={code} /></Layer>
}

type Phase = 'idle' | 'sending' | 'sent' | 'error'

function DialogBody({ code }: { code: string }) {
  const t = useT()
  const copied = useInviteEmailUi((s) => s.copied)
  const [emails, setEmails] = useState<string[]>([])
  const [draft, setDraft] = useState('')
  const [touched, setTouched] = useState(false)
  const [phase, setPhase] = useState<Phase>('idle')
  const [errKey, setErrKey] = useState<DictKey | null>(null)
  const [sentTo, setSentTo] = useState<string[]>([])
  const aborter = useRef<AbortController | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const close = () => { sfx.play('close'); closeInviteEmail() }

  useEffect(() => () => aborter.current?.abort(), [])
  useEffect(() => {
    if (phase !== 'sent') return
    const id = setTimeout(closeInviteEmail, 2500)
    return () => clearTimeout(id)
  }, [phase])

  const draftParts = split(draft)
  const draftBad = draftParts.some((p) => !isEmail(p))
  const showDraftErr = touched && draft.trim() !== '' && draftBad
  const dupOrFull = (list: string[], e: string) => list.includes(e) || list.length >= MAX
  const fullMsg = emails.length >= MAX

  /** moves valid parts of the draft into chips; returns the new list (invalid text stays in the box) */
  const commit = (): string[] => {
    let next = emails
    const keep: string[] = []
    for (const p of draftParts) {
      if (!isEmail(p)) keep.push(p)
      else if (!dupOrFull(next, p)) next = [...next, p]
      else if (!next.includes(p)) keep.push(p)
    }
    setEmails(next)
    setDraft(keep.join(', '))
    return next
  }
  const commitText = (v: string) => {
    let next = emails
    const keep: string[] = []
    for (const p of split(v)) { if (!isEmail(p)) keep.push(p); else if (!dupOrFull(next, p)) next = [...next, p] }
    setEmails(next); setDraft(keep.join(', '))
  }
  const remove = (e: string) => { setEmails((l) => l.filter((x) => x !== e)); input.current?.focus() }

  const pending = draftParts.filter(isEmail).filter((p) => !emails.includes(p)).slice(0, MAX - emails.length)
  const total = emails.length + pending.length
  const canSend = phase !== 'sending' && phase !== 'sent' && total > 0 && !draftBad

  const send = async () => {
    if (!canSend) { setTouched(true); return }
    const list = commit().concat(pending.filter((p) => !emails.includes(p))).filter((x, i, a) => a.indexOf(x) === i).slice(0, MAX)
    setEmails(list); setDraft(''); setErrKey(null); setPhase('sending')
    const ac = new AbortController(); aborter.current = ac
    const timer = setTimeout(() => ac.abort(), 10000)
    try {
      await api<{ ok: true }>(`/rooms/${encodeURIComponent(code)}/invite-email`, { emails: list }, { signal: ac.signal })
      clearTimeout(timer)
      sfx.play('chime', { volume: 0.5 })
      setSentTo(list); setPhase('sent')
    } catch (e) {
      clearTimeout(timer)
      sfx.play('fail')
      const st = e instanceof ApiError ? e.status : 0
      const srv = e instanceof ApiError ? (e.data?.error ?? e.message) : ''
      setErrKey(
        st === 503 && srv === 'EMAIL_NOT_CONFIGURED' ? 'invite.email.err.notConfigured'
          : st === 429 ? 'invite.email.err.rate'
            : st === 403 ? 'invite.email.err.forbidden'
              : st === 400 ? 'invite.email.err.invalid'
                : 'invite.email.err.network')
      setPhase('error')
    }
  }

  const sending = phase === 'sending'
  const sent = phase === 'sent'
  const names = sentTo.map(mask).join(', ')
  const errId = 'inv-email-err'
  const hintId = 'inv-email-hint'

  return (
    <Modal onClose={close} icon="✉️" title={t('invite.email.title')} subtitle={t('invite.email.subtitle')} closeLabel={t('common.close')} bodyClassName="phone-l:p-3">
      {/* status region: always mounted so screen readers announce changes */}
      <div role="status" aria-live="polite" className={sent ? 'mb-3 rounded-lg bg-[var(--glow)]/15 px-3 py-2 text-sm font-bold' : 'sr-only'}>
        {sent ? t('invite.email.sent', { to: names }) : sending ? t('invite.email.sending') : ''}
      </div>
      {!sent && (
        <form onSubmit={(e) => { e.preventDefault(); void send() }} noValidate>
          <label htmlFor="inv-email-in" className="block text-xs font-bold">
            {t('invite.email.label')} <span className="font-normal opacity-70">{t('invite.email.optional')}</span>
          </label>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 rounded-xl">
            {emails.map((e) => (
              <span key={e} className="chip inline-flex min-h-8 items-center gap-1 py-0.5 pr-0.5 pl-2.5 text-xs font-bold">
                <span className="max-w-[14rem] truncate">{e}</span>
                <button type="button" onClick={() => remove(e)} disabled={sending} aria-label={t('invite.email.remove', { email: e })}
                  className="grid size-8 place-items-center rounded-full hover:bg-black/10">✕</button>
              </span>
            ))}
          </div>
          <Field
            id="inv-email-in" ref={input} type="email" inputMode="email" autoComplete="email" autoCapitalize="off" spellCheck={false}
            value={draft} disabled={sending || fullMsg} placeholder={fullMsg ? t('invite.email.max', { n: MAX }) : t('invite.email.placeholder')}
            aria-invalid={showDraftErr} aria-describedby={showDraftErr ? errId : hintId}
            onChange={(e) => {
              const v = e.target.value
              setDraft(v)
              if (/[,;]\s*$/.test(v)) { setTouched(true); commitText(v) } // a trailing comma finishes an address
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && draft.trim()) { e.preventDefault(); setTouched(true); commit() }
              else if (e.key === 'Backspace' && !draft && emails.length) setEmails((l) => l.slice(0, -1))
            }}
            onBlur={() => { if (draft.trim()) { setTouched(true); commit() } }}
            className="mt-1 min-h-11"
            inputClassName="min-h-11"
            lead={<span>@</span>}
          />
          <p id={hintId} className="mt-1 text-[11px] text-frame-text/70">{t('invite.email.hint', { n: MAX })}</p>
          {showDraftErr && <p id={errId} className="mt-1 text-xs font-bold text-[color:var(--log-fail)]">{t('invite.email.err.format')}</p>}
          {phase === 'error' && errKey && <p role="alert" className="mt-2 text-xs font-bold text-[color:var(--log-fail)]">{t(errKey)}</p>}
          {copied && <p className="mt-2 text-xs text-frame-text/80">🔗 {t('invite.email.copied')}</p>}
          <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
            <Button variant="secondary" onClick={close} disabled={sending} className="min-h-11">{t('invite.email.skip')}</Button>
            <Button type="submit" disabled={!canSend} aria-busy={sending} className="min-h-11" sound="pop">
              {sending ? <><span className="inline-block w-5"><Loader size="button" srLabel={t('invite.email.sending')} /></span>{t('invite.email.sendingBtn')}</>
                : phase === 'error' ? t('common.retry') : t('invite.email.send')}
            </Button>
          </div>
        </form>
      )}
      {sent && <div className="flex justify-end"><Button onClick={close} className="min-h-11">{t('invite.email.done')}</Button></div>}
    </Modal>
  )
}
