'use client'
/**
 * WebMCP tools for the village (/room/[code]). Mount: <GameTools /> anywhere under /room/[code]; it registers
 * once the room snapshot has arrived and renders nothing.
 *
 * Every tool goes through the same paths as the HUD, and the server stays the referee:
 *  - walking: the `fb:walkto` window event (Minimap / Guide / MemberCard) → the 2D engine's A* walk
 *  - opening a station: the engine opens it on arrival (or at once when already standing there), exactly as a tap does
 *  - answers: lib/net `send({ t: 'act:submit', … })` with the payload each puzzle engine submits
 *  - NPCs: apiStream POST /api/rooms/:code/npc/:id/chat (NpcChat.tsx)
 *  - chat / emotes / votes: `send({ t: 'chat' | 'emote' | 'vote' })` (ChatBox, BonfireVote)
 *  - the storybook: the store's setPanel({ kind: 'book' }) (Panels.tsx)
 */
import { z } from 'zod'
import { useGame, type ClientDay } from '@/lib/store'
import { send } from '@/lib/net'
import { apiStream } from '@/lib/api'
import { currentDay, stationsOf, stationStatus } from '@/components/world2d/interact'
import type { PublicActivity } from '@/lib/game/public'
import { defineTool, ToolError, useWebMcpTools, waitFor, type AnyTool } from '@/lib/webmcp'

type Room = NonNullable<ReturnType<typeof useGame.getState>['room']>
const sub = (fn: () => void) => useGame.subscribe(fn)

/** puzzle kinds an agent can answer with text / numbers / lists (what each engine sends as `answer`) */
const TEXT_KINDS = {
  cipher: 'string: the decoded message',
  riddle: 'string: the answer (a few words)',
  pitch: 'string: your pitch text (meet the minimum word count)',
  count: 'number: how many',
  fib: 'number (0-based index of the suspect who is fibbing) or the suspect\'s name',
  quiz: 'array of numbers: the chosen option index (0-based) for each question, in order (option texts also accepted)',
  sort: 'array of strings: every item, in the right order',
  mix: 'array of strings: the ingredient names to add',
} as const
type TextKind = keyof typeof TEXT_KINDS
const isTextKind = (k: string): k is TextKind => k in TEXT_KINDS

/** emote names → the same emoji the HUD's reaction buttons and number keys send */
const EMOTES = { wave: '👋', laugh: '😂', love: '❤️', party: '🎉', wow: '😮', hmm: '🤔', tree: '🎄', star: '⭐', cocoa: '☕', snow: '❄️' } as const
type EmoteName = keyof typeof EMOTES

// ------------------------------------------------------------------------------------------- helpers
function liveRoom(): Room {
  const g = useGame.getState()
  if (!g.room) throw new ToolError('Still entering the village. Try again in a moment.')
  if (!g.connected) throw new ToolError('Reconnecting to the village. Try again in a moment.')
  return g.room
}
function playingRoom(): Room {
  const room = liveRoom()
  if (room.status === 'lobby') throw new ToolError('The tale has not begun yet (room lobby). The host can begin it with begin_adventure.')
  if (room.status === 'finished') throw new ToolError('This tale is finished. Read it with get_story_so_far.')
  return room
}
function findStation(room: Room, ref: string): PublicActivity {
  const all = stationsOf(room)
  const key = ref.trim().toLowerCase()
  const hit = all.find((s) => s.a.id.toLowerCase() === key) ?? all.find((s) => s.a.title.toLowerCase() === key)
  if (!hit) throw new ToolError(`No station "${ref}" today. Today's stations: ${all.map((s) => `${s.a.id} (${s.a.title})`).join(', ') || 'none'}.`)
  return hit.a
}
function errorSince(seq: number): string | null {
  const g = useGame.getState()
  if (g.errorSeq === seq) return null
  return [...g.toasts].reverse().find((t) => t.tone === 'bad')?.text ?? 'The server refused that.'
}
const interactive = (kind: string) => !isTextKind(kind)

/** the puzzle as the player sees it (public data only: the server already stripped the answers) */
function puzzleView(a: PublicActivity): Record<string, unknown> {
  switch (a.kind) {
    case 'cipher': return { cipherType: a.data.cipherType, ciphertext: a.data.ciphertext, hint: a.data.hint, wordLengths: a.data.wordLengths, legend: a.data.legend }
    case 'riddle': return { riddle: a.data.riddle, hint: a.data.hint }
    case 'quiz': return { questions: a.data.questions.map((q, i) => ({ index: i, question: q.q, options: q.options.map((o, j) => `${j}: ${o}`) })), passRatio: a.data.passRatio }
    case 'fib': return { suspects: a.data.suspects.map((s, i) => ({ index: i, name: s.name, statement: s.statement })) }
    case 'count': return { question: a.data.question }
    case 'sort': return { prompt: a.data.prompt, items: a.data.items }
    case 'mix': return { prompt: a.data.prompt, clue: a.data.clue, ingredients: a.data.ingredients.map((i) => i.name) }
    case 'pitch': return { prompt: a.data.prompt, criteria: a.data.criteria, minWords: a.data.minWords }
    default: return {}
  }
}
function stationView(room: Room, a: PublicActivity, detail = false) {
  const st = room.activities[a.id]
  return {
    id: a.id, title: a.title, kind: a.kind,
    status: stationStatus(room, a.id),
    attempts: st?.attempts ?? 0,
    solvedBy: st?.by?.length ? st.by : undefined,
    reward: `+${a.meterReward} ${room.way.meter.name}`,
    friendsInside: useGame.getState().presence[a.id] ?? [],
    answerable: interactive(a.kind) ? 'no: an interactive mini-game, open it and play by hand' : `yes: answer = ${TEXT_KINDS[a.kind as TextKind]}`,
    ...(detail ? { story: a.story, instructions: a.instructions, winText: a.winText, puzzle: interactive(a.kind) ? undefined : puzzleView(a) } : {}),
  }
}

/** shape a free-form answer into exactly what the station's engine would submit */
function shapeAnswer(a: PublicActivity, answer: unknown): unknown {
  const list = Array.isArray(answer) ? answer : typeof answer === 'string' ? answer.split(/\s*[,\n]\s*/).filter(Boolean) : [answer]
  switch (a.kind) {
    case 'cipher': case 'riddle': case 'pitch': {
      const s = (Array.isArray(answer) ? answer.join(' ') : String(answer ?? '')).trim()
      if (!s) throw new ToolError('The answer is empty.')
      if (a.kind === 'pitch') {
        const words = s.split(/\s+/).length
        if (words < a.data.minWords) throw new ToolError(`A pitch needs at least ${a.data.minWords} words (this one has ${words}).`)
      }
      return s.slice(0, a.kind === 'pitch' ? 2000 : 200)
    }
    case 'count': {
      const n = Number(Array.isArray(answer) ? answer[0] : answer)
      if (!Number.isInteger(n) || n < 0) throw new ToolError('Count answers are a whole number.')
      return n
    }
    case 'fib': {
      const v = Array.isArray(answer) ? answer[0] : answer
      if (typeof v === 'number' || /^\d+$/.test(String(v))) {
        const i = Number(v)
        if (!a.data.suspects[i]) throw new ToolError(`Pick a suspect index from 0 to ${a.data.suspects.length - 1}.`)
        return i
      }
      const i = a.data.suspects.findIndex((s) => s.name.toLowerCase() === String(v).trim().toLowerCase())
      if (i < 0) throw new ToolError(`No suspect named "${v}". Suspects: ${a.data.suspects.map((s) => s.name).join(', ')}.`)
      return i
    }
    case 'quiz': {
      const qs = a.data.questions
      if (list.length !== qs.length) throw new ToolError(`Answer all ${qs.length} questions (one option index each, in order).`)
      return list.map((v, qi) => {
        const opts = qs[qi]!.options
        if (typeof v === 'number' || /^\d+$/.test(String(v))) {
          const i = Number(v)
          if (i < 0 || i >= opts.length) throw new ToolError(`Question ${qi}: pick an option from 0 to ${opts.length - 1}.`)
          return i
        }
        const i = opts.findIndex((o) => o.toLowerCase() === String(v).trim().toLowerCase())
        if (i < 0) throw new ToolError(`Question ${qi}: "${v}" is not one of the options.`)
        return i
      })
    }
    case 'sort': {
      const items = a.data.items
      const out = list.map((v) => {
        const hit = items.find((it) => it.toLowerCase() === String(v).trim().toLowerCase())
        if (!hit) throw new ToolError(`"${v}" is not one of the items: ${items.join(' | ')}.`)
        return hit
      })
      if (new Set(out).size !== items.length || out.length !== items.length) throw new ToolError(`Put all ${items.length} items in order, each once.`)
      return out
    }
    case 'mix': {
      const names = a.data.ingredients.map((i) => i.name)
      const out = list.map((v) => {
        const hit = names.find((n) => n.toLowerCase() === String(v).trim().toLowerCase())
        if (!hit) throw new ToolError(`"${v}" is not on the shelf. Ingredients: ${names.join(', ')}.`)
        return hit
      })
      if (!out.length) throw new ToolError('Add at least one ingredient.')
      return [...new Set(out)]
    }
    default:
      throw new ToolError(`"${a.title}" is a ${a.kind} mini-game that has to be played by hand (it is scored by play, not by a typed answer). Use open_station to open it for the player.`)
  }
}

/** walk the local player there through the engine's A* (fb:walkto); with `open`, the station opens on arrival */
function walkTo(room: Room, a: PublicActivity, open: boolean) {
  const s = stationsOf(room).find((x) => x.a.id === a.id)
  if (!s) throw new ToolError('That station is not in today\'s village.')
  const g = useGame.getState()
  if (g.panel) g.setPanel(null) // the engine ignores walks while a panel is open (same as Esc first)
  window.dispatchEvent(new CustomEvent('fb:walkto', { detail: { x: s.pos[0], z: s.pos[2], ...(open ? { kind: 'activity', id: a.id } : {}) } }))
}

/** per room + NPC: the last few letters, sent as `history` like NpcChat does */
const npcHistory = new Map<string, { role: 'user' | 'assistant'; content: string }[]>()
const SEP = '\u001e' // NpcChat: reply text, then SEP + JSON meta { suggest }

// ------------------------------------------------------------------------------------------- tools
export function gameTools(): AnyTool[] {
  return [
    defineTool({
      name: 'get_game_state',
      title: 'Look around the village',
      description: 'Read the current adventure: tale, day (1-5), phase, today\'s goal, the three stations and their status, the group meter, clues found, friends, the vote (in the vote phase) and recent chat.',
      input: z.object({}),
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute() {
        const g = useGame.getState()
        const room = g.room
        if (!room) throw new ToolError('Still entering the village. Try again in a moment.')
        const day: ClientDay | null = currentDay(room)
        const role = room.way.roles.find((r) => r.id === room.you.roleId)
        return {
          room: room.code, tale: room.way.title, mood: room.way.theme === 'dark' ? 'gently spooky' : 'cosy',
          status: room.status, day: room.day, phase: room.phase, connected: g.connected,
          dayTitle: day?.title, location: day?.locationName, goal: day?.goal,
          meter: { name: room.way.meter.name, value: room.meter, winAt: room.way.meter.winAt },
          tokens: { name: room.way.tokenName, have: room.tokens },
          stations: room.status === 'lobby' ? [] : stationsOf(room).map((s) => stationView(room, s.a)),
          clues: room.clues.map((c) => ({ day: c.day, text: c.text, ...(c.by ? { pinnedBy: c.by } : {}), ...(c.fake ? { fake: true } : {}) })),
          cluesNeeded: room.way.cluesNeeded,
          vote: room.phase === 'vote' && day ? { question: day.vote.question, options: day.vote.options, myVote: room.votes[String(room.day)]?.[room.you.username] ?? null } : undefined,
          you: { username: room.you.username, role: role ? { name: role.name, ability: role.abilityKind } : null, isHost: room.you.userId === room.hostId },
          friends: room.members.map((m) => ({ username: m.username, online: m.online, host: m.isHost })),
          npcs: room.way.npcs.map((n) => ({ id: n.id, name: n.name, title: n.title })),
          openPanel: g.panel?.kind ?? null, standingAt: g.nearby?.label ?? null,
          recentChat: g.chat.slice(-8).map((c) => ({ from: c.u, text: c.text })),
          result: room.result ?? undefined,
        }
      },
    }),
    defineTool({
      name: 'walk_to_station',
      title: 'Walk to a station',
      description: 'Walk your character through the village to one of today\'s stations (by id or title). Set open=true to open it on arrival.',
      input: z.object({
        stationId: z.string().min(1).describe('Station id (see get_game_state) or its exact title'),
        open: z.boolean().optional().describe('Open the station when you arrive (default false)'),
      }),
      execute({ stationId, open }) {
        const room = playingRoom()
        const a = findStation(room, stationId)
        walkTo(room, a, !!open)
        return { walkingTo: a.title, id: a.id, willOpen: !!open, status: stationStatus(room, a.id) }
      },
    }),
    defineTool({
      name: 'open_station',
      title: 'Open a station',
      description: 'Walk to a station and open it, just like tapping it in the world. Returns its story, instructions and (for text puzzles) the puzzle itself, which submit_answer can answer.',
      input: z.object({ stationId: z.string().min(1).describe('Station id (see get_game_state) or its exact title') }),
      async execute({ stationId }, { signal }) {
        const room = playingRoom()
        const a = findStation(room, stationId)
        const status = stationStatus(room, a.id)
        if (status === 'locked') throw new ToolError(`"${a.title}" is not open right now (phase: ${room.phase}). Stations open during the activities phase.`)
        const isOpen = () => { const p = useGame.getState().panel; return p?.kind === 'activity' && p.id === a.id }
        if (!isOpen()) {
          const g = useGame.getState()
          if (g.nearby?.kind === 'activity' && g.nearby.id === a.id && !g.panel) g.setPanel({ kind: 'activity', id: a.id }) // already standing there
          else walkTo(room, a, true)
        }
        const opened = await waitFor(sub, isOpen, 25000, signal)
        return { opened: !!opened, ...(opened ? {} : { note: 'Still walking there (or the path is blocked). Call open_station again, or walk_to_station.' }), station: stationView(useGame.getState().room ?? room, a, true) }
      },
    }),
    defineTool({
      name: 'submit_answer',
      title: 'Answer a puzzle station',
      description: `Submit an answer for one of today's text puzzle stations; the server checks it. Answer formats: ${Object.entries(TEXT_KINDS).map(([k, v]) => `${k} = ${v}`).join('; ')}. Action mini-games (sketch, sequence, rhythm, hidden, match, catch, dig, route, maze) must be played by hand.`,
      input: z.object({
        stationId: z.string().min(1).describe('Station id (see get_game_state) or its exact title'),
        answer: z.union([z.string(), z.number(), z.array(z.union([z.string(), z.number()]))]).describe('See the description for the format per station kind'),
      }),
      annotations: { consequentialHint: true },
      async execute({ stationId, answer }, { signal }) {
        const room = playingRoom()
        const a = findStation(room, stationId)
        const status = stationStatus(room, a.id)
        if (status === 'done') throw new ToolError(`"${a.title}" is already solved by your group.`)
        if (status === 'locked') throw new ToolError(`"${a.title}" is not open right now (phase: ${room.phase}).`)
        const shaped = shapeAnswer(a, answer)
        const me = room.you.username
        const before = useGame.getState().results[a.id]?.at ?? 0
        const seq = useGame.getState().errorSeq
        send({ t: 'act:submit', activityId: a.id, answer: shaped })
        const res = await waitFor(sub, () => {
          const r = useGame.getState().results[a.id]
          return (r && r.at > before && (r.by === me || r.ok)) || errorSince(seq) !== null
        }, 45000, signal)
        const err = errorSince(seq)
        if (err) throw new ToolError(err)
        const r = useGame.getState().results[a.id]
        if (!res || !r || r.at <= before) return { submitted: true, verdict: 'pending', note: 'No verdict yet; check get_game_state in a moment.' }
        return { solved: r.ok, message: r.message, feedback: r.feedback, meterGained: r.meterDelta, by: r.by }
      },
    }),
    defineTool({
      name: 'talk_to_npc',
      title: 'Talk to a villager',
      description: 'Write to one of the village characters (by id or name) and get their reply. Each character answers a limited number of questions per day.',
      input: z.object({
        npcId: z.string().min(1).describe('NPC id or name (see get_game_state → npcs)'),
        message: z.string().trim().min(1).max(300).describe('What to say or ask'),
      }),
      annotations: { untrustedContentHint: true },
      async execute({ npcId, message }, { signal }) {
        const room = liveRoom()
        const key = npcId.trim().toLowerCase()
        const npc = room.way.npcs.find((n) => n.id.toLowerCase() === key) ?? room.way.npcs.find((n) => n.name.toLowerCase() === key)
        if (!npc) throw new ToolError(`No villager "${npcId}". Villagers: ${room.way.npcs.map((n) => `${n.id} (${n.name})`).join(', ')}.`)
        const hk = `${room.code}:${npc.id}`
        const history = (npcHistory.get(hk) ?? []).slice(-8)
        let full: string, headers: Headers
        try {
          ;({ text: full, headers } = await apiStream(`/rooms/${room.code}/npc/${npc.id}/chat`, { message, history }, () => {}, signal))
        } catch (e) {
          throw new ToolError((e as Error).message) // the server's refusals are already in character
        }
        const cut = full.indexOf(SEP)
        const reply = (cut >= 0 ? full.slice(0, cut) : full).trim()
        let suggestions: string[] = []
        if (cut >= 0) { try { suggestions = ((JSON.parse(full.slice(cut + 1)) as { suggest?: string[] }).suggest ?? []).slice(0, 3) } catch { /* no meta */ } }
        npcHistory.set(hk, [...history, { role: 'user' as const, content: message }, { role: 'assistant' as const, content: reply }].slice(-8))
        const left = headers.get('X-Questions-Left')
        return { npc: npc.name, reply, questionsLeftToday: left === null ? undefined : Number(left), suggestedQuestions: suggestions.length ? suggestions : undefined }
      },
    }),
    defineTool({
      name: 'send_chat',
      title: 'Say something in chat',
      description: 'Send a chat message to everyone in the room (it also appears as a speech bubble over your character).',
      input: z.object({ text: z.string().trim().min(1).max(280).describe('The message (max 280 characters)') }),
      async execute({ text }, { signal }) {
        const room = liveRoom()
        const me = room.you.username
        const seq = useGame.getState().errorSeq
        const sentAt = Date.now() - 1000
        send({ t: 'chat', text })
        const echoed = await waitFor(sub, () => useGame.getState().chat.some((c) => c.u === me && c.text === text && c.at >= sentAt) || errorSince(seq) !== null, 4000, signal)
        const err = errorSince(seq)
        if (err) throw new ToolError(err)
        return { sent: true, delivered: !!echoed }
      },
    }),
    defineTool({
      name: 'emote',
      title: 'Emote',
      description: `Do an emote over your character that friends see: ${Object.entries(EMOTES).map(([k, v]) => `${k} ${v}`).join(', ')}.`,
      input: z.object({ name: z.enum(Object.keys(EMOTES) as [EmoteName, ...EmoteName[]]).describe('Which emote') }),
      execute({ name }) {
        liveRoom()
        const emoji = EMOTES[name]
        // same pair the HUD reaction buttons send: the floating emote + the line in chat
        send({ t: 'emote', emoji })
        send({ t: 'chat', text: emoji })
        return { emote: name, emoji }
      },
    }),
    defineTool({
      name: 'vote',
      title: 'Cast the evening vote',
      description: 'During the evening vote phase, cast (or change) your vote at the bonfire. Option ids are in get_game_state → vote.options.',
      input: z.object({ optionId: z.string().min(1).describe('The option id (or its exact label)') }),
      annotations: { consequentialHint: true },
      async execute({ optionId }, { signal }) {
        const room = playingRoom()
        if (room.phase !== 'vote') throw new ToolError(`It is not time to vote (phase: ${room.phase}).`)
        const day = currentDay(room)
        const key = optionId.trim().toLowerCase()
        const opt = day?.vote.options.find((o) => o.id.toLowerCase() === key) ?? day?.vote.options.find((o) => o.label.toLowerCase() === key)
        if (!day || !opt) throw new ToolError(`No such option. Options: ${day?.vote.options.map((o) => `${o.id} (${o.label})`).join(', ') ?? 'none'}.`)
        const me = room.you.username
        const seq = useGame.getState().errorSeq
        send({ t: 'vote', optionId: opt.id })
        await waitFor(sub, () => useGame.getState().room?.votes[String(room.day)]?.[me] === opt.id || errorSince(seq) !== null, 5000, signal)
        const err = errorSince(seq)
        if (err) throw new ToolError(err)
        const r = useGame.getState().room!
        const votes = r.votes[String(r.day)] ?? {}
        return { voted: opt.label, votesCast: `${Object.keys(votes).length} of ${r.members.length}` }
      },
    }),
    defineTool({
      name: 'open_storybook',
      title: 'Open the storybook',
      description: 'Open the storybook panel on screen for the player (the chapters written so far and who\'s who).',
      input: z.object({}),
      execute() {
        const room = liveRoom()
        useGame.getState().setPanel({ kind: 'book' })
        return { opened: true, chapters: room.chronicle.length }
      },
    }),
    defineTool({
      name: 'get_story_so_far',
      title: 'Read the story so far',
      description: 'Read the tale so far: the hook, the premise, each finished chapter, the narration pages, the votes the group made and the clues found.',
      input: z.object({}),
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute() {
        const room = useGame.getState().room
        if (!room) throw new ToolError('Still entering the village. Try again in a moment.')
        const w = room.way
        const day = currentDay(room)
        return {
          tale: w.title, tagline: w.tagline, hook: w.hook, premise: w.premise,
          today: room.status === 'lobby' ? undefined : { day: room.day, title: day?.title, recap: day?.recap, event: day?.event, goal: day?.goal },
          chapters: room.chronicle.map((c) => ({ chapter: c.day === 6 ? 'Epilogue' : `Chapter ${c.day} · ${w.days[c.day - 1]?.title ?? ''}`, text: c.text })),
          narration: (room.scenes ?? []).map((s) => ({ day: s.day, title: s.title, text: s.text })),
          decisions: Object.entries(room.voteResults).map(([d, v]) => ({ day: Number(d), chose: w.days[Number(d) - 1]?.vote.options.find((o) => o.id === v.optionId)?.label, outcome: v.outcome })),
          clues: room.clues.map((c) => c.text),
          ending: room.result ? room.result.text : undefined,
        }
      },
    }),
  ]
}

export function GameTools() {
  const ready = useGame((s) => !!s.room)
  useWebMcpTools(gameTools(), ready)
  return null
}
