'use client'
import { useEffect, useId, useMemo, useRef, useState, type ComponentType } from 'react'
import { useGame } from '@/lib/store'
import { send } from '@/lib/net'
import { api } from '@/lib/api'
import { sfx } from '@/lib/audio/sfx'
import { LAZY_ENGINES } from '@/components/games/lazy'
import type { EngineProps } from '@/components/games/types'
import type { ActivityKind } from '@/lib/game/schema'
import { kindEmoji } from './Hud'
import { WebGLGuard, FrostFallback } from '@/components/three/WebGLGuard'
import { Button, IconButton } from '@/components/ui/Button'
import { Kbd } from '@/components/ui/Field'
import { IconClose, IconWreath } from '@/components/ui/icons'
import { useDialog } from '@/components/ui/a11y'
import { StoryText } from './story'
import { StationPetWork } from '../companion'
import { More } from '@/components/ui/More'
import { Loader } from '@/components/ui/Loader'
import { PAPER_ENGINES } from '@/components/games/paper/lazy'
import { autoPaperReason, setPaperPref, usePaperPref, wantsPaper } from '@/components/games/paper/mode'
import { useT } from '@/lib/i18n/client'
import { stripStage } from '@/lib/stage'
import type { DictKey } from '@/lib/i18n/dict'

const ENGINES = LAZY_ENGINES as Record<ActivityKind, ComponentType<EngineProps>>

/** what the passive 'scout' role does in each station it touches (mirrors the engines' perks.scout use) */
const SCOUT_PERK: Record<string, DictKey> = {
  catch: 'activity.scout.catch',
  sketch: 'activity.scout.sketch',
  rhythm: 'activity.scout.rhythm',
  hidden: 'activity.scout.hidden',
}
const scoutCredited = new Set<string>()

export function ActivityOverlay({ id, onClose }: { id: string; onClose: () => void }) {
  const room = useGame((s) => s.room)!
  const shared = useGame((s) => s.shared[id]) ?? EMPTY
  const present = useGame((s) => s.presence[id]) ?? NONE
  const result = useGame((s) => s.results[id]) ?? null
  const [busy, setBusy] = useState(false)
  const [hint, setHint] = useState<string | null>(null)
  const [hinting, setHinting] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [rangAt, setRangAt] = useState(0) // "🔔 Call for help": local echo of the server's 45 s cooldown
  useEffect(() => { if (!rangAt) return; const t = setTimeout(() => setRangAt(0), 45_000); return () => clearTimeout(t) }, [rangAt])
  const activity = useMemo(() => room.way.days.flatMap((d) => d.activities).find((a) => a.id === id), [room.way, id])
  const st = room.activities[id]
  const role = room.way.roles.find((r) => r.id === room.you.roleId)
  const tr = useT()

  useEffect(() => {
    send({ t: 'act:enter', activityId: id })
    sfx.paper('flip', { volume: 0.6 })
    return () => { send({ t: 'act:leave', activityId: id }); sfx.paper('flip', { volume: 0.45 }) }
  }, [id])
  // the scout perk works quietly inside the engines: credit it once when it applies to this station
  const scoutPerk = role?.abilityKind === 'scout' ? SCOUT_PERK[activity?.kind ?? ''] : undefined
  useEffect(() => {
    if (!scoutPerk || !role || scoutCredited.has(id)) return
    scoutCredited.add(id)
    useGame.getState().toast(tr('activity.scoutToast', { emoji: role.emoji || '🧭', role: role.name, perk: tr(scoutPerk) }), 'magic')
  }, [id, scoutPerk, role, tr])
  // verdicts: the station's crowd roars on a solve (puzzle engines' own 'success' + small cheer fold into
  // this — sfx.cheer never stacks a smaller cheer on a bigger one); a miss only gets a soft parchment
  // sigh, since the engines already play their gentle 'fail' knock.
  const seenResult = useRef(result)
  useEffect(() => {
    if (!result || result === seenResult.current) { seenResult.current = result; return }
    seenResult.current = result
    if (result.ok) sfx.cheer('big')
    else sfx.paper('close', { volume: 0.35 })
  }, [result])
  const errorSeq = useGame((s) => s.errorSeq)
  // the last thing this player sent from the station: a refused / unanswered claim can be re-sent as is (the board is untouched)
  const lastPayload = useRef<Record<string, unknown> | null>(null)
  const timedOut = useRef(false)
  const [retryable, setRetryable] = useState(false)
  useEffect(() => {
    if (!result) return
    setBusy(false)
    // a hands-on win claim can only be refused for a reason that passes (too quick, state not synced yet): offer a re-check
    setRetryable(!result.ok && result.by === room.you.username && (lastPayload.current?.success === true || timedOut.current))
  }, [result, room.you.username])
  useEffect(() => { if (errorSeq) setBusy(false) }, [errorSeq])
  // an engine stuck on "waiting for the verdict" (a friend was meant to report the win): ask the server to re-check what the board shows
  useEffect(() => {
    const kind = room.way.days.flatMap((d) => d.activities).find((x) => x.id === id)?.kind
    if (!kind || !['sequence', 'rhythm', 'hidden', 'match', 'catch', 'dig', 'route', 'maze', 'spell'].includes(kind)) return
    const on = () => { const p = lastPayload.current?.success === true ? lastPayload.current : { success: true, score: 100 }; lastPayload.current = p; timedOut.current = false; setRetryable(false); setBusy(true); send({ t: 'act:submit', activityId: id, ...p }) }
    window.addEventListener('fb:recheck-win', on)
    return () => window.removeEventListener('fb:recheck-win', on)
  }, [id, room.way])
  // no verdict within 10 s: never leave a spinner — say so, keep the board, offer a re-check
  useEffect(() => {
    if (!busy) return
    const timer = setTimeout(() => {
      timedOut.current = true
      setBusy(false)
      useGame.setState((g) => ({ results: { ...g.results, [id]: { ok: false, message: tr('activity.noReply'), by: g.user?.username ?? '', meterDelta: 0, at: Date.now() } } }))
    }, 10000)
    return () => clearTimeout(timer)
  }, [busy, id, tr])
  // modal contract: focus in, Tab trapped, Escape (topmost only) closes, focus restored on close
  const box = useRef<HTMLDivElement>(null)
  const titleId = useId()
  useDialog(box, onClose)
  // paper mode: the 2D parchment puzzles (auto on no-WebGL / weak devices, or the player's own choice)
  const paperPref = usePaperPref()
  const [paperWhy] = useState(autoPaperReason)

  if (!activity) return null
  const Engine = ENGINES[activity.kind]
  const PaperEngine = PAPER_ENGINES[activity.kind]
  const paper = !!PaperEngine && wantsPaper(paperPref, paperWhy)
  const solved = st?.status === 'done'
  const canPlay = room.status === 'playing' && room.phase === 'activities' && !solved

  async function askOracle() {
    setHinting(true); sfx.play('magic')
    try { const r = await api<{ hint: string }>(`/rooms/${room.code}/hint/${id}`, {}); setHint(stripStage(r.hint)) }
    catch (e) { setHint((e as Error).message) }
    finally { setHinting(false) }
  }

  const props: EngineProps = {
    activity, playerCount: Math.max(1, room.members.length), me: room.you.username, present,
    shared, patchShared: (patch) => send({ t: 'act:shared', activityId: id, patch }),
    submit: (payload) => { lastPayload.current = payload as Record<string, unknown>; timedOut.current = false; setRetryable(false); setBusy(true); send({ t: 'act:submit', activityId: id, ...(payload as object) }) },
    busy, lastResult: result ? { ok: result.ok, message: result.message, feedback: result.feedback } : null,
    perks: { double: role?.abilityKind === 'double', scout: role?.abilityKind === 'scout' },
    theme: room.way.theme, accent: room.way.palette.glow,
  }

  return (
    <div className="modal-veil absolute inset-0 z-40 flex items-center justify-center p-2 sm:p-4">
      {/* phones held sideways: the story/how-to becomes a slim left column so the mini-game gets the full height */}
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="frame flex h-full max-h-[96vh] w-full max-w-6xl flex-col animate-pop outline-none phone-l:max-h-none phone-l:max-w-none phone-l:flex-row">
        <header className="flex items-start gap-3 px-3 pt-3.5 pb-2 sm:px-4 phone-l:min-h-0 phone-l:w-[15.5rem] phone-l:shrink-0 phone-l:flex-col phone-l:items-stretch phone-l:gap-1.5 phone-l:px-2.5 phone-l:pt-2 phone-l:pb-2">
          <span aria-hidden className="medallion mt-0.5 max-sm:hidden phone-l:hidden">{kindEmoji(activity.kind)}</span>
          <div className="scroll-thin min-w-0 flex-1 max-sm:max-h-[26vh] max-sm:overflow-y-auto [@media(orientation:landscape)_and_(max-height:500px)]:max-h-[30dvh] [@media(orientation:landscape)_and_(max-height:500px)]:overflow-y-auto phone-l:min-h-0 phone-l:max-h-none! phone-l:overflow-y-auto phone-l:pr-1">
            <div className="flex flex-wrap items-center gap-2">
              <span aria-hidden className="text-2xl sm:hidden phone-l:inline phone-l:text-xl">{kindEmoji(activity.kind)}</span>
              <h2 id={titleId} className="gilded font-display text-2xl leading-tight sm:text-[1.7rem] phone-l:text-lg">{activity.title}</h2>
              <span className="banner text-[10px] font-extrabold tracking-widest uppercase">{activity.kind}</span>
              <span className="rounded-full bg-black/25 px-2 py-0.5 text-[11px] font-bold text-candle">+{activity.meterReward} {room.way.meter.name}</span>
            </div>
            <p className="mt-0.5 font-display text-[15px] text-frame-text/85 italic phone-l:text-[13px] phone-l:leading-snug"><StoryText text={activity.story} />{activity.why && <span className="not-italic text-[13px] text-frame-text/80"> <More inline label={tr('activity.whyMatters')}>— <StoryText text={activity.why} /></More></span>}</p>
            <div className="paper mt-2 rotate-[-0.25deg] px-3 py-2 text-sm leading-relaxed phone-l:px-2.5 phone-l:py-1.5 phone-l:text-xs">
              <b className="banner banner-gold mr-1 py-0 text-[10px] tracking-wider uppercase">{tr('activity.how')}</b> {activity.instructions}
              <b className="banner banner-gold mx-1 py-0 text-[10px] tracking-wider uppercase">{tr('activity.win')}</b> {activity.winText}
              {room.members.length <= 2 && activity.scale2 && <p className="mt-1 text-xs opacity-80">👥 <b>{tr('activity.duo')}</b> {activity.scale2}</p>}
              {room.members.length >= 6 && activity.scale6 && <p className="mt-1 text-xs opacity-80">👥 <b>{tr('activity.bigParty')}</b> {activity.scale6}</p>}
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2 phone-l:order-first phone-l:flex-row-reverse phone-l:items-center phone-l:justify-between">
            <div className="flex items-center gap-1.5">
              <Kbd className="max-sm:hidden">Esc</Kbd>
              <IconButton label={tr('activity.closeStation')} title={tr('activity.closeTitle')} onClick={onClose} sound={null}><IconClose size={16} /></IconButton>
            </div>
            {present.length > 0 && (
              <div className="flex -space-x-2" role="img" aria-label={tr('activity.here', { names: present.join(', ') })}>
                {present.map((u) => {
                  const m = room.members.find((x) => x.username === u)
                  return <span key={u} title={u} className="portrait size-7 animate-pop text-xs" style={{ background: m?.avatar.body ?? '#555' }}>{u[0]?.toUpperCase()}</span>
                })}
              </div>
            )}
            {canPlay && PaperEngine && paperWhy !== 'webgl' && (
              <button type="button" aria-pressed={paper} title={paper ? tr('activity.paperOnTitle') : tr('activity.paperOffTitle')} className={`chip min-h-9 px-2.5 py-1 text-xs font-bold ${paper ? 'ring-2 ring-candle' : 'opacity-85'}`} onClick={() => { sfx.paper('flip', { volume: 0.6 }); setPaperPref(paper ? '3d' : 'paper') }}>
                {tr('activity.paperMode')}
              </button>
            )}
            {canPlay && room.members.some((m) => m.online && m.username !== room.you.username) && (
              <Button variant="secondary" size="sm" sound={null} disabled={!!rangAt} onClick={() => { send({ t: 'help', activityId: id }); sfx.play('bell', { volume: 0.6 }); setRangAt(Date.now()) }}
                icon={<span>🔔</span>} title={tr('activity.bellTitle')} aria-label={rangAt ? tr('activity.bellRungAria') : tr('activity.callHelpAria')}>
                {rangAt ? tr('activity.bellRung') : tr('activity.callHelp')}
              </Button>
            )}
            {canPlay && (
              <Button variant="plum" size="sm" sound={null} onClick={askOracle} disabled={hinting} aria-busy={hinting || undefined} data-busy={hinting || undefined} title={tr('activity.oracleCost')} className="data-busy:translate-y-px data-busy:cursor-progress" icon={hinting ? <Loader size="button" /> : <span>🔮</span>} aria-label={hinting ? tr('activity.oracleListeningAria') : tr('activity.oracleAskAria')}>
                {hinting ? tr('activity.oracleListening') : <><span className="phone-l:hidden">{tr('activity.oracleAskPrefix')} </span>{tr('activity.oracle')} <span className="opacity-75">(-2)</span></>}
              </Button>
            )}
          </div>
        </header>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="sr-only" aria-live="polite">
          {result && <span key={`r:${result.at}`}>{result.ok ? tr('activity.srSolved', { feedback: result.feedback ?? '' }) : tr('activity.srTried', { name: result.by, message: result.message, feedback: result.feedback ?? '' })}</span>}
          {hint && <span key={`h:${hint}`}>{tr('activity.oracleSays', { hint })}</span>}
        </div>
        <StationPetWork stationId={id} />
        {hint && <div className="note max-h-[22vh] shrink-0 overflow-y-auto mx-4 mt-1 mb-1 animate-note-in px-3.5 py-2 font-display text-[15px] italic phone-l:mx-2 phone-l:mt-2 phone-l:py-1 phone-l:text-[13px]" data-tone="magic">🔮 {hint}</div>}
        <div className="well relative m-2 mt-1 min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain sm:m-3 sm:mt-1 phone-l:my-1.5 phone-l:mr-1.5 phone-l:ml-0">
          {solved ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <div className="medallion size-24 animate-float text-6xl phone-l:size-16 phone-l:text-4xl">🏆</div>
              <h3 className="gilded font-display text-3xl">{tr('activity.solvedBy', { names: st.by.join(', ') })}</h3>
              {result?.feedback && <p className="max-w-xl text-frame-text/85">{result.feedback}</p>}
              <Button size="lg" onClick={onClose} sound={null} icon={<span>🏡</span>}>{tr('activity.backToVillage')}</Button>
            </div>
          ) : !canPlay ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-frame-text/75">
              <span aria-hidden className="animate-flicker text-4xl">🕯️</span>
              <p className="font-display text-lg italic">{tr('activity.resting')}</p>
            </div>
          ) : (
            <div key={attempt} className="relative h-full min-h-full w-full">
              {paper && PaperEngine ? <PaperEngine {...props} /> : (
                <WebGLGuard fallback={PaperEngine ? <PaperEngine {...props} /> : <FrostFallback message={tr('activity.noWebgl3d')} />}><Engine {...props} /></WebGLGuard>
              )}
            </div>
          )}
        </div>
        {!solved && canPlay && result && !result.ok && (
          <div className="note max-h-[20vh] shrink-0 overflow-y-auto mx-3 mb-3 flex flex-wrap items-center justify-center gap-3 px-4 py-2 text-sm phone-l:mx-1.5 phone-l:mb-1.5 phone-l:ml-0 phone-l:gap-2 phone-l:py-1 phone-l:text-xs" data-tone="bad">
            <span className="min-w-0 flex-1"><b>{result.by}</b> {tr('activity.tried')} {result.message} {result.feedback} {retryable && <i className="opacity-80">{tr('activity.refusedHint')}</i>}</span>
            {retryable ? (
              <Button variant="secondary" size="sm" icon={<IconWreath size={15} />} onClick={() => { const p = lastPayload.current!; timedOut.current = false; setRetryable(false); useGame.setState((g) => { const r = { ...g.results }; delete r[id]; return { results: r } }); setBusy(true); send({ t: 'act:submit', activityId: id, ...p }) }}>{tr('activity.checkAgain')}</Button>
            ) : (
              <Button variant="secondary" size="sm" icon={<IconWreath size={15} />} onClick={() => { setAttempt((a) => a + 1); useGame.setState((s) => { const r = { ...s.results }; delete r[id]; return { results: r } }) }}>{tr('activity.freshAttempt')}</Button>
            )}
          </div>
        )}
        </div>
      </div>
    </div>
  )
}
const EMPTY: Record<string, unknown> = {}
const NONE: string[] = []
