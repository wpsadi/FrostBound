'use client'
/**
 * "Bring an AI companion": pair your own AI agent (Claude → an orange dog, ChatGPT → a white cat) so it
 * plays alongside you as a pet. Two big choices → POST /api/companion/pair → a ready-to-copy prompt,
 * per-agent connect steps, the /mcp URL, an expiry countdown, "let it vote" and Unpair.
 *
 * Brand note: the official logos are NOT used. Anthropic's trademark guidelines require prior written
 * approval for any use of its marks, and OpenAI's ask for separate permission for its logos (and prefer
 * words over logos for "available in ChatGPT"-style statements). So each choice uses a plain text
 * wordmark in a neutral chip, and the footnote states there is no affiliation. See CREDITS.md.
 *
 * The pairing code is a secret: kept in memory only, masked in the UI behind a reveal toggle, never logged.
 */
import { apiBase } from '@/lib/endpoint'
import { useEffect, useRef, useState } from 'react'
import { sfx } from '@/lib/audio/sfx'
import { Modal } from '@/components/ui/Panel'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { burst } from '@/components/ui/burst'
import { ApiError } from '@/lib/api'
import { PetPortrait } from './PetPortrait'
import { CompanionStyles } from './CompanionStyles'
import { CopyButton, Layer, Switch, useCountdown } from './bits'
import { PET, type CompanionKind } from './types'
import { useT } from '@/lib/i18n/client'
import { richT } from '@/lib/i18n/rich'
import type { DictKey, TFn } from '@/lib/i18n/dict'
import {
  closeCompanionDialog, pairCompanion, refreshCompanionStatus, unpairCompanion, updateCompanionSettings, useCompanionUi,
} from './store'

export const companionPrompt = (origin: string, api: string, code: string) =>
  `You're my companion in the cosy multiplayer game Frostbound. Open ${origin}/companion?pair=${code} in its own browser window and keep it open. ` +
  `Use the page's WebMCP tools (or the MCP server at ${api}/mcp with pairing code ${code}) to play alongside me: call get_game_state first, ` +
  `read the story so far, then help solve stations, gather clues, talk to villagers and suggest votes. Narrate briefly what you're doing. ` +
  `Be kind, have fun, never spam.`

/** the connect steps; the "lead" is the bold run-in ("Agent mode:"), kept inside ONE translatable sentence */
const STEP_KEYS: Record<CompanionKind, [DictKey | null, DictKey | null, DictKey | null]> = {
  claude: [null, 'companion.dialog.step.claude.2', 'companion.dialog.step.claude.3'],
  chatgpt: [null, 'companion.dialog.step.chatgpt.2', 'companion.dialog.step.chatgpt.3'],
}
function steps(kind: CompanionKind, t: TFn): React.ReactNode[] {
  const brand = PET[kind].brand
  return STEP_KEYS[kind].map((k) => k
    ? richT(t, k, { lead: <b>{t(`${k}.lead` as DictKey)}</b> })
    : t('companion.dialog.step.1', { brand }))
}

const mask = (code: string) => '•'.repeat(Math.max(6, code.length))

export function CompanionDialog() {
  const open = useCompanionUi((s) => s.dialogOpen)
  if (!open) return null
  return <Layer><CompanionStyles /><DialogBody /></Layer>
}

function DialogBody() {
  const tr = useT()
  const pairing = useCompanionUi((s) => s.pairing)
  const status = useCompanionUi((s) => s.status)
  const [busy, setBusy] = useState<CompanionKind | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [origin, setOrigin] = useState('')
  useEffect(() => { setOrigin(window.location.origin); void refreshCompanionStatus() }, [])

  // while the code waits to be used, poll so the pet "arrives" live when the agent connects
  const connected = !!status?.connected
  const prevConnected = useRef(connected)
  const portrait = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!status?.paired) return
    const t = setInterval(() => void refreshCompanionStatus(), connected ? 10000 : 3000)
    return () => clearInterval(t)
  }, [status?.paired, connected])
  useEffect(() => {
    if (connected && !prevConnected.current) {
      sfx.play('cheer', { volume: 0.6 })
      burst(portrait.current, { glyphs: ['🐾', '✦', '❤', '❄'], count: 14, spread: 70 })
    }
    prevConnected.current = connected
  }, [connected])

  const pick = async (kind: CompanionKind) => {
    setErr(null); setBusy(kind)
    sfx.play('magic', { volume: 0.6 })
    try { await pairCompanion(kind, name.trim() || undefined) }
    catch (e) { setErr(e instanceof ApiError && e.status !== 404 ? e.message : tr('companion.dialog.err')) }
    finally { setBusy(null) }
  }
  const close = () => { sfx.play('close'); closeCompanionDialog() }

  const kind: CompanionKind | undefined = pairing?.kind ?? status?.kind
  const showPaired = !!pairing || !!status?.paired

  return (
    <Modal onClose={close} icon="🐾" title={showPaired && kind ? tr('companion.dialog.ready', { name: status?.name || PET[kind].defaultName }) : tr('companion.menu.bring')}
      subtitle={showPaired ? (connected ? tr('companion.dialog.subConnected') : tr('companion.dialog.subWaiting')) : tr('companion.dialog.subPick')}
      footer={<p className="text-center text-[11px] text-frame-text/65">{tr('companion.footnote')}</p>}>
      {!showPaired && (
        <>
          <div className="grid grid-cols-2 gap-3 phone-l:gap-2" role="group" aria-label={tr('companion.dialog.choose')}>
            {(['claude', 'chatgpt'] as const).map((k) => (
              <button key={k} type="button" className="fbc-choice" data-kind={k} aria-busy={busy === k} disabled={!!busy}
                onClick={() => void pick(k)} aria-label={tr('companion.dialog.choiceAria', { brand: PET[k].brand, plays: tr(k === 'claude' ? 'companion.dialog.playsAs.dog' : 'companion.dialog.playsAs.cat') })}>
                <PetPortrait kind={k} size={96} state={busy === k ? 'thinking' : undefined} className="phone-l:size-16" />
                <span className="fbc-wordmark">{PET[k].brand}</span>
                <span className="text-xs text-frame-text/80">{tr(k === 'claude' ? 'companion.dialog.playsAs.dog' : 'companion.dialog.playsAs.cat')}</span>
                {busy === k && <span className="text-[11px] font-bold text-candle">{tr('companion.dialog.fetching')}</span>}
              </button>
            ))}
          </div>
          <label className="mt-4 block text-xs font-bold phone-l:mt-2">
            {tr('companion.dialog.nameLabel')} <span className="font-normal opacity-70">{tr('companion.dialog.optional')}</span>
            <Field value={name} onChange={(e) => setName(e.target.value)} maxLength={20} placeholder={tr('companion.dialog.namePh')} className="mt-1" lead={<span aria-hidden>🏷️</span>} />
          </label>
          <p className="mt-3 text-xs text-frame-text/75 phone-l:mt-2">{tr('companion.dialog.blurb')}</p>
          {err && <p role="alert" className="mt-2 text-xs font-bold text-[color:var(--log-fail)]">{err}</p>}
        </>
      )}
      {showPaired && kind && <PairedView kind={kind} origin={origin} portrait={portrait} />}
    </Modal>
  )
}

function PairedView({ kind, origin, portrait }: { kind: CompanionKind; origin: string; portrait: React.RefObject<HTMLDivElement | null> }) {
  const tr = useT()
  const pairing = useCompanionUi((s) => s.pairing)
  const status = useCompanionUi((s) => s.status)
  const [reveal, setReveal] = useState(false)
  const [busy, setBusy] = useState(false)
  const code = pairing?.code
  const { text: left, expired } = useCountdown(pairing?.expiresAt ?? status?.expiresAt)
  const connected = !!status?.connected
  // connectors that only take a URL get the code as ?pair= (shown masked, copied in full)
  const api = apiBase() // the MCP server is the BACKEND's public URL; the /companion page is this frontend
  const mcpUrl = code ? `${api}/mcp?pair=${encodeURIComponent(code)}` : `${api}/mcp`
  const mcpShown = code && !reveal ? `${api}/mcp?pair=${mask(code)}` : mcpUrl
  const prompt = code ? companionPrompt(origin, api, code) : ''
  const shown = code ? (reveal ? prompt : prompt.split(code).join(mask(code))) : ''

  const regenerate = async () => {
    setBusy(true)
    try { await pairCompanion(kind, status?.name) } catch { /* the error state below stays */ } finally { setBusy(false) }
  }
  const unpair = async () => {
    setBusy(true); sfx.play('whoosh', { volume: 0.5 })
    try { await unpairCompanion() } finally { setBusy(false) }
  }

  return (
    <div className="grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-4 phone-l:grid-cols-[auto_minmax(0,1fr)] phone-l:gap-3">
      <div ref={portrait} className="flex items-center gap-3 phone-l:flex-col phone-l:items-center">
        <PetPortrait kind={kind} size={72} state={status?.paused ? 'napping' : connected ? undefined : 'thinking'} />
        <div className="min-w-0 text-sm phone-l:text-center phone-l:text-xs">
          <div className="flex items-center gap-1.5 font-bold phone-l:justify-center">
            <span className="fbc-live-dot" data-off={connected ? undefined : ''} aria-hidden />
            {connected ? tr('companion.dialog.connected') : tr('companion.dialog.notConnected')}
          </div>
          <div className="text-xs text-frame-text/75">{PET[kind].brand} · {tr(kind === 'claude' ? 'companion.dialog.species.dog' : 'companion.dialog.species.cat')}</div>
          {status?.paused && <div className="text-xs font-bold text-candle">{tr('companion.card.state.paused')}</div>}
        </div>
      </div>

      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3">
        {code ? (
          <>
            <section aria-label={tr('companion.dialog.promptAria')}>
              <div className="mb-1 flex items-center justify-between gap-2">
                <h3 className="font-display text-lg leading-none">{tr('companion.dialog.step1')}</h3>
              </div>
              <div className="well fbc-prompt scroll-thin min-w-0 max-w-full overflow-x-hidden whitespace-pre-wrap [overflow-wrap:anywhere] text-frame-text" aria-label={tr('companion.dialog.promptText')}>{shown}</div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <CopyButton big text={prompt} label={tr('companion.dialog.copyPrompt')} />
                <span className="flex items-center gap-1.5 text-xs">
                  <span className="opacity-75">{tr('companion.dialog.code')}</span>
                  <code className="fbc-secret" aria-label={reveal ? tr('companion.dialog.codeAria', { code: code.split('').join(' ') }) : tr('companion.dialog.codeHidden')}>{reveal ? code : mask(code)}</code>
                  <button type="button" className="chip px-2 py-0.5 text-[11px] font-bold" aria-pressed={reveal} onClick={() => setReveal((r) => !r)}>
                    {reveal ? tr('companion.dialog.hide') : tr('companion.dialog.reveal')}
                  </button>
                </span>
              </div>
              <p className="mt-1 text-[11px] text-frame-text/70">
                <span aria-hidden>🔒</span> {tr('companion.dialog.secret')}{' '}
                {expired ? <b className="text-[color:var(--log-fail)]">{tr('companion.dialog.expired')}</b> : richT(tr, 'companion.dialog.expiresIn', { time: <b className="tabular-nums">{left}</b> })}
              </p>
              {expired && <Button size="sm" variant="secondary" className="mt-2" disabled={busy} onClick={() => void regenerate()}>{tr('companion.dialog.newCode')}</Button>}
            </section>

            <section aria-label={tr('companion.dialog.howAria')}>
              <h3 className="mb-1.5 font-display text-lg leading-none">{tr('companion.dialog.step2', { brand: PET[kind].brand })}</h3>
              <ol className="fbc-steps grid min-w-0 gap-1.5 text-xs leading-snug [overflow-wrap:anywhere]">
                {steps(kind, tr).map((s, i) => <li key={i} className="min-w-0"><span className="min-w-0">{s}</span></li>)}
              </ol>
              <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
                <code className="well min-w-0 flex-[1_1_12rem] truncate px-2.5 py-1.5 text-xs" title={code && !reveal ? undefined : mcpUrl}>{mcpShown}</code>
                <span className="shrink-0"><CopyButton text={mcpUrl} label={tr('companion.dialog.copyUrl')} /></span>
              </div>
            </section>
          </>
        ) : (
          <div className="well p-3 text-xs">
            <p>{connected ? tr('companion.dialog.isConnected') : tr('companion.dialog.otherScreen')}</p>
            <Button size="sm" variant="secondary" className="mt-2" disabled={busy} onClick={() => void regenerate()}>{tr('companion.dialog.freshCode')}</Button>
          </div>
        )}

        <div className="well grid gap-1 px-3 py-2">
          <Switch glyph="🔥" label={tr('companion.dialog.voteLabel')} on={!!status?.canVote} disabled={!status}
            onFlip={() => { sfx.play('tick'); void updateCompanionSettings({ canVote: !status?.canVote }).catch(() => {}) }}
            hint={tr('companion.dialog.voteHint')} />
          <Switch glyph="💤" label={tr('companion.dialog.pauseLabel')} on={!!status?.paused} disabled={!status}
            onFlip={() => { sfx.play('tick'); void updateCompanionSettings({ paused: !status?.paused }).catch(() => {}) }} />
        </div>
        <div className="flex justify-end">
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void unpair()}>{tr('companion.card.unpair')}</Button>
        </div>
      </div>
    </div>
  )
}
