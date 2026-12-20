'use client'
/**
 * "Show me that my pet is doing it": the pet's work made visible.
 *   <StationPetWork stationId/>  inside a station modal: who is working on THIS station, what they answered /
 *                                asked / rang, the agent's own one-line reasoning, and the verdict (celebrate / shake).
 *   <PetStatusDock/>             persistent little card in the Party panel: portrait + status
 *                                (idle / thinking / walking / solving / napping / disconnected) + what it is up to.
 * Everything the agent sends is rendered as React text nodes only (never HTML) and capped.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useGame } from '@/lib/store'
import { sfx } from '@/lib/audio/sfx'
import { burst } from '@/components/ui/burst'
import { useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'
import { PetPortrait } from './PetPortrait'
import { NO_ACTS, openCompanionCard, useCompanionUi } from './store'
import { PET, petStatus, DOING_FRESH_MS, type CompanionAct, type CompanionPublic, type PetStatus } from './types'

/** plain text, single line, capped (the server already caps; this is belt and braces) */
const plain = (v: unknown, n = 160): string => {
  const t = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim() : ''
  return t.length > n ? t.slice(0, n - 1) + '…' : t
}

function useTick(on: boolean, ms = 1000) {
  const [, set] = useState(0)
  useEffect(() => { if (!on) return; const t = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(t) }, [on, ms])
}

const Dots = () => <span className="fbc-dots" aria-hidden><i /><i /><i /></span>

const SHOW_MS = 22_000 // how long an answer / verdict bubble stays on the station banner
const BUBBLE_ACTS = new Set(['try', 'solve', 'fail', 'oracle', 'bell'])

type Row = { c: CompanionPublic; live: CompanionPublic['doing'] | null; last: CompanionAct | null; napping: boolean }

export function StationPetWork({ stationId }: { stationId: string }) {
  const tr = useT()
  const companions = useGame((s) => s.companions)
  const acts = useCompanionUi((s) => s.acts)
  const [now, setNow] = useState(() => Date.now())
  const rows: Row[] = useMemo(() => {
    const out: Row[] = []
    for (const c of Object.values(companions)) {
      const doing = c.doing && now - c.doing.since < DOING_FRESH_MS && c.doing.stationId === stationId ? c.doing : null
      const mine = (acts[c.id] ?? NO_ACTS).filter((a) => a.data?.stationId === stationId && BUBBLE_ACTS.has(a.action) && now - a.at < SHOW_MS)
      const last = mine.length ? mine[mine.length - 1]! : null
      const napping = c.paused && ((acts[c.id] ?? NO_ACTS).some((a) => a.data?.stationId === stationId && now - a.at < 120_000) || !!doing)
      if (doing || last || napping) out.push({ c, live: doing, last, napping })
    }
    return out
  }, [companions, acts, stationId, now])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  if (!rows.length) return null
  return (
    <div className="mx-3 mt-1 grid gap-1 phone-l:mx-1.5" role="status" aria-live="polite">
      {rows.map((r) => <PetWorkRow key={r.c.id} row={r} tr={tr} />)}
    </div>
  )
}

function PetWorkRow({ row, tr }: { row: Row; tr: ReturnType<typeof useT> }) {
  const { c, live, last, napping } = row
  const name = plain(c.name, 24) || PET[c.kind].defaultName
  const ref = useRef<HTMLDivElement>(null)
  const seen = useRef(last?.at ?? 0)
  const verdict = last && (last.action === 'solve' || last.action === 'fail') ? last.action : null
  // celebration (once per fresh solve)
  useEffect(() => {
    if (!last || last.at === seen.current) return
    seen.current = last.at
    if (last.action === 'solve') { sfx.play('success', { volume: 0.5 }); if (ref.current) burst(ref.current, { glyphs: ['✦', '🎉', '🐾', '❄'], count: 14, spread: 70, size: 16 }) }
    else if (last.action === 'fail') sfx.play('fail', { volume: 0.3 })
    else if (last.action === 'oracle') sfx.play('magic', { volume: 0.35 })
    else if (last.action === 'bell') sfx.play('bell', { volume: 0.4 })
  }, [last])

  let line: string
  let tool: 'pencil' | 'paw' | null = null
  if (napping) line = tr('companion.work.napping', { name })
  else if (live?.kind === 'walking') { line = tr('companion.work.walking', { name }); tool = 'paw' }
  else if (live?.kind === 'reading') { line = tr('companion.work.reading', { name }); tool = 'pencil' }
  else if (live?.kind === 'asking') { line = tr('companion.work.asking', { name }); tool = 'pencil' }
  else if (live?.kind === 'ringing') line = tr('companion.work.ringing', { name })
  else if (live) { line = tr('companion.work.working', { name }); tool = 'pencil' }
  else if (verdict === 'solve') line = tr('companion.work.solved', { name })
  else if (verdict === 'fail') line = tr('companion.work.failed', { name })
  else line = tr('companion.work.working', { name })

  // the bubble: the freshest thing the pet did here, in its own words
  const reasoning = plain(last?.data?.reasoning)
  let bubble = ''
  if (last?.action === 'try') bubble = tr('companion.work.answered', { name, text: plain(last.data?.answer, 120) || '…' })
  else if (last?.action === 'oracle') { const h = plain(last.data?.hint, 160); bubble = h ? tr('companion.work.oracle', { name, text: h }) : tr('companion.work.oracleNoText', { name }) }
  else if (last?.action === 'bell') bubble = tr('companion.work.rang', { name })
  else if (last?.action === 'fail') { const f = plain(last.data?.feedback); bubble = f }
  else if (last?.action === 'solve') { const f = plain(last.data?.feedback); bubble = f }
  const tone = verdict === 'solve' ? 'good' : verdict === 'fail' ? 'bad' : undefined
  const status: PetStatus = napping ? 'napping' : live ? petStatus(c) : 'idle'

  return (
    <div ref={ref} className="grid gap-0.5" key={last?.at ?? 0}>
      <div className="fbc-work" data-kind={c.kind} data-live={live && !napping ? '' : undefined} data-tone={tone}>
        <PetPortrait kind={c.kind} size={44} state={status === 'napping' ? 'paused' : status === 'idle' ? undefined : 'thinking'} className="shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-extrabold leading-tight">
            {line}{live && !napping && !verdict && <Dots />}
          </div>
          {reasoning && <div className="mt-0.5 text-[12px] italic leading-snug opacity-85 [overflow-wrap:anywhere]">💭 {reasoning}</div>}
        </div>
        {tone === 'good' ? <span aria-hidden className="text-2xl">✓</span> : tone === 'bad' ? <span aria-hidden className="text-2xl">✗</span>
          : tool ? <span aria-hidden className="fbc-tool text-xl" data-t={tool}>{tool === 'pencil' ? '✏️' : '🐾'}</span> : null}
      </div>
      {bubble && <div className="fbc-bubble" data-kind={c.kind} data-tone={tone}>{bubble}</div>}
    </div>
  )
}

const STATUS_KEY: Record<PetStatus, DictKey> = {
  idle: 'companion.card.state.idle', thinking: 'companion.card.state.thinking', walking: 'companion.card.state.walking',
  solving: 'companion.card.state.solving', napping: 'companion.card.state.paused', disconnected: 'companion.card.state.offline',
}

/** persistent pet card (Party panel): one compact row per pet in the room, tap = the full pet card */
export function PetStatusDock() {
  const tr = useT()
  const companions = useGame((s) => s.companions)
  const room = useGame((s) => s.room)
  const list = Object.values(companions)
  useTick(list.length > 0, 2000)
  if (!list.length) return null
  const titleOf = (id?: string) => id ? room?.way.days.flatMap((d) => d.activities).find((a) => a.id === id)?.title : undefined
  return (
    <ul className="mt-1.5 space-y-1" aria-label={tr('a11y.companions')}>
      {list.map((c) => {
        const st = petStatus(c)
        const where = c.doing && Date.now() - c.doing.since < DOING_FRESH_MS ? (titleOf(c.doing.stationId) ?? plain(c.doing.title, 30)) : ''
        return (
          <li key={c.id}>
            <button type="button" onClick={() => { sfx.play('tick', { volume: 0.5 }); openCompanionCard(c.id) }}
              className="fbc-work w-full text-left" data-kind={c.kind} data-live={st === 'solving' || st === 'walking' ? '' : undefined}
              style={{ padding: '.2rem .5rem .2rem .25rem', gap: '.4rem' }}>
              <PetPortrait kind={c.kind} size={30} state={st === 'napping' ? 'paused' : st === 'thinking' || st === 'solving' ? 'thinking' : undefined} className="shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12px] font-extrabold leading-tight">{plain(c.name, 20)}</span>
                <span className="flex items-center gap-1 truncate text-[10.5px] leading-tight opacity-85">
                  <span className="fbc-live-dot" data-off={st === 'disconnected' || st === 'napping' ? '' : undefined} aria-hidden />
                  {tr(STATUS_KEY[st])}{(st === 'solving' || st === 'walking' || st === 'thinking') && <Dots />}
                </span>
                {where && <span className="block truncate text-[10.5px] leading-tight opacity-75">📍 {where}</span>}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
