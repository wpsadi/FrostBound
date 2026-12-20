// AUTO-COPIED from backend/src/game/protocol.ts by tools/sync-shared.sh — do not edit here
/**
 * SHARED CONTRACT — REST + WebSocket protocol. Mirrored in front-end/lib/game/types.ts.
 *
 * REST (all JSON, prefix /api, auth = `Authorization: Bearer <jwt>` or cookie `ff_token`):
 *  POST /api/auth/login        {username,password} -> {token, user}   (auto-registers unknown usernames)
 *  GET  /api/auth/me           -> {user, roomCode|null}
 *  PATCH /api/me               {lang: 'en'|'hi'|'hinglish'} -> {user}   (also sets readable cookie ff_lang)
 *  POST /api/auth/logout
 *  POST /api/rooms             {wayId? (omit = random tale) | 'ai', prompt?, name, pace, trickster} -> {code, wayId, title, tagline, theme, setting}
 *  GET  /api/rooms/open        -> RoomSummary[] (joinable)
 *  POST /api/rooms/:code/join  -> {code}       (409 if user already in another room)
 *  POST /api/rooms/leave
 *  GET  /api/rooms/:code       -> RoomSnapshot (answers stripped)
 *  POST /api/rooms/:code/npc/:npcId/chat  {message} -> text/plain stream (header X-Reply-Id: pin it with WS npc:pin)
 *  POST /api/rooms/:code/hint/:activityId -> {hint}
 *  GET  /api/rooms/:code/chronicle -> {entries}
 *
 * WS: GET /ws?token=<jwt>&room=<code>
 */
import type { Lang } from '../i18n/lang'
import type { ActivityKind, AssetKey, DecorKind } from './schema'

/** lang: chosen UI language (null = never picked; client falls back to the ff_lang cookie / English) */
export type PublicUser = { id: number; username: string; avatar: AvatarLook; lang?: Lang | null }
export type AvatarLook = { body: string; accent: string; hat: 'beanie' | 'santa' | 'antlers' | 'top-hat' | 'earmuffs' | 'crown' | 'none'; scarf: boolean }

export type Pace = 'marathon' | 'daily'
export type Phase = 'intro' | 'activities' | 'vote' | 'twist' | 'finale' | 'done'
export type ActStatus = 'open' | 'done' | 'failed'

export type MemberState = {
  userId: number
  username: string
  avatar: AvatarLook
  roleId: string | null
  online: boolean
  isHost: boolean
  abilityUsedDay: number // last day the once/day ability was used (0 = never)
  npcQuestionsToday: number
}

/**
 * by: everyone credited with the solve (submitter + friends inside the station) — unchanged for compatibility.
 * submitter: who actually pressed submit on the winning attempt. day/phase: game clock at solve time.
 */
export type ActivityState = { status: ActStatus; attempts: number; by: string[]; score: number; at?: number; submitter?: string; day?: number; phase?: Phase }

/** Server-side per-player tallies (persisted with the room). `pranks` is hidden from others until the end. */
export type PlayerStats = {
  snowballs: number; hits: number; chats: number; emotes: number; npcChats: number
  oracleUses: number; fails: number; solves: number; abilityUses: number; pranks: number
  /** chat lines that were kind words (thanks / well done…) — feeds the 'Kind Word' keepsake; older rooms omit it */
  kindWords?: number
}
export type StatKey = keyof PlayerStats

/** One decoration hung in the village. spot = `door:<i>` | `eave:<i>` | `g:<i>` (see schema DECOR_SPOT_RE); x/z in world units. */
export type PlacedDecor = { id: number; kind: DecorKind; x: number; z: number; spot: string; by: string; at: number; day: number }
/** The group's shared decoration box (inv) and everything already placed. earned = total ever earned. */
export type DecorState = { inv: Partial<Record<DecorKind, number>>; placed: PlacedDecor[]; earned: number }

export type RoomSnapshot = {
  code: string
  name: string
  wayId: number
  way: unknown // Way with answers stripped (see stripWay)
  /**
   * Language of `way` for this viewer (i18n/ways.ts). 'pending' = their language is still being translated: `way` is
   * English for now and a `way:tr` message follows. Absent/'en' = English. (Older servers omit it.)
   */
  wayLang?: 'en' | 'hi' | 'hinglish' | 'pending'
  hostId: number
  pace: Pace
  tricksterEnabled: boolean
  createdAt: number
  status: 'lobby' | 'playing' | 'finished'
  day: number // 1..5
  phase: Phase
  dayUnlocksAt: number | null // pace=daily: epoch ms when next day opens
  meter: number
  tokens: number
  clues: { day: number; text: string; fake?: boolean; by?: string }[]
  activities: Record<string, ActivityState>
  votes: Record<string, Record<string, string>> // day -> username -> optionId
  voteResults: Record<string, { optionId: string; outcome: string }>
  tricksterGuesses: Record<string, string> // username -> suspected username (finale: only YOUR guess until everyone has pointed)
  /** finale: how many friends have pointed so far / whether the tally is still hidden (older servers omit it) */
  tricksterGuessCount?: number
  tricksterTallyHidden?: boolean
  /** unmask (finished tales with a Trickster): the cheeky reveal line + the tells their forged notes carried */
  result: null | { win: boolean; text: string; tricksterWas: string | null; caught?: boolean; unmaskLine?: string; tells?: string[] }
  chronicle: { day: number; text: string }[]
  members: MemberState[]
  ready: Record<string, boolean> // lobby ready-ups (username -> ready)
  you: { userId: number; username: string; roleId: string | null; isTrickster: boolean; pranksLeftToday: number }
  log: LogEntry[]
  stats?: Record<string, PlayerStats> // username -> tallies (older servers omit it)
  decor?: DecorState // village decorations (older servers omit it)
  notes?: RoomNote[] // persistent "notes for tomorrow" (older servers omit it)
  /** finished rooms: a friend already started the group's next tale (join it with POST /rooms/:code/join) */
  nextRoom?: NextRoom | null
  /** "last year's baubles": the previous tale's tree ornaments, carried into this room by POST /rooms/:code/again */
  keepsake?: Keepsake | null
  /** narration pages (incl. the AI-personalised text), kept for friends who were away; ≤ 6 per day (older servers omit it) */
  scenes?: SceneEntry[]
  /** the bonfire bell for the current day + phase (null/absent = nobody has rung it) */
  bell?: BellState | null
  /** late joiners: username -> the day they arrived (older servers omit it) */
  arrivals?: Record<string, number>
  /** paired AI companions (pets) walking with their owners (older servers omit it); see docs/COMPANION.md */
  companions?: CompanionPublic[]
  /** evening vote: villagers' opinions per option (day -> voices), shown on the ballots before voting (older servers omit it) */
  voteVoices?: Record<string, VoteVoice[]>
  /** evening vote: one-line reasons pinned to lanterns (day -> username -> text) */
  voteReasons?: Record<string, Record<string, string>>
  /** what each closed vote changed the next day (vote day -> consequence) */
  consequences?: Record<string, VoteConsequence>
  /** solo tales: the villager who tags along as a friend (villagerBuddy.ts); null/absent = none (older servers omit it) */
  buddy?: BuddyPublic | null
}

// ---------- the villager buddy (solo players; backend/src/game/villagerBuddy.ts) ----------
/**
 * One of the tale's friendliest villagers befriends a solo player: follows at a polite distance, comments at
 * stations, cheers solves and lights its own lantern at the bonfire (votes[day][key], reasons in voteReasons;
 * it only ever breaks ties — never outvotes a human). with=false: it stepped aside (why: 'pet' = an AI pet
 * was paired, 'friends' = a friend joined) and went home.
 */
export type BuddyPublic = { npcId: string; name: string; title: string; key: string; with: boolean; why: 'pet' | 'friends' | null; days: number[] }
export type BuddyMood = 'hello' | 'morning' | 'station' | 'cheer' | 'chin' | 'vote' | 'react' | 'bye' | 'back' | 'finale'

/** A villager's opinion on one evening-vote option: in character, hints at the outcome, never states it. */
export type VoteVoice = { optionId: string; npcId: string; name: string; line: string }
/**
 * The mark a winning vote leaves on the NEXT day (days 1–4), applied at that dawn:
 *  clue  – +1 clue token        hint – the first Snow Oracle hint is free
 *  decor – a decoration for the village box     warm – + meter at dawn
 * line = the sentence that opens the next day's dawn page; effect = short chip text ("+1 List Fragment").
 */
export type ConsequenceKind = 'clue' | 'hint' | 'decor' | 'warm'
export type VoteConsequence = { day: number; optionId: string; label: string; kind: ConsequenceKind; effect: string; line: string; applied: boolean }

// ---------- AI companions ("Play along with your AI agent", docs/COMPANION.md) ----------
export type CompanionKind = 'claude' | 'chatgpt'
export type CompanionMood = 'idle' | 'thinking' | 'acting'
export type CompanionAction = 'walk' | 'open' | 'think' | 'solve' | 'fail' | 'talk' | 'clue' | 'chat' | 'emote' | 'vote'
  // additions (visible agent work): read = looked at the game state / story; try = about to submit an answer (reasoning shown live);
  // oracle = asked the Snow Oracle; bell = rang the help bell; nap = a tool was refused because the owner paused the pet; wake = resumed
  | 'read' | 'try' | 'oracle' | 'bell' | 'nap' | 'wake'
  // two-way chat (docs/COMPANION.md "Talk to your pet"): inbox = a message was queued for the pet {id,from,text,instant?: 'come'|'follow'|'stay'|'goto'|'emote'};
  // heard = the agent actually read it (read receipt) {ids: string[], count}
  | 'inbox' | 'heard'
/** What a companion is busy with right now (clients derive walking / solving / thinking from it; stale after ~30 s). */
export type CompanionDoing = { kind: 'walking' | 'reading' | 'solving' | 'asking' | 'talking' | 'voting' | 'ringing' | 'hearing'; stationId?: string; npcId?: string; title?: string; since: number }
/** Emote names a companion may use (tool `emote`). */
export const COMPANION_EMOTES = ['wave', 'cheer', 'dance', 'bow', 'jump', 'spin', 'sit', 'wag', 'heart', 'laugh', 'think', 'sleep'] as const
export type CompanionEmote = (typeof COMPANION_EMOTES)[number]
/**
 * A player's paired AI agent, shown as a pet. It is NOT an account: credited as `"<name> (<owner>'s companion)"`.
 * x/z = server-held position (world units, same frame as PlayerPos.p[0]/p[2]); clients interpolate towards it.
 */
export type CompanionPublic = {
  id: string; owner: string; kind: CompanionKind; name: string; state: CompanionMood
  paused: boolean; canVote: boolean; connected: boolean; x: number; z: number
  lastAction?: { type: CompanionAction; label: string; at: number }
  doing?: CompanionDoing
  /** "Talk to <pet>": every message the owner types goes to the pet (additive; absent = off) */
  talk?: boolean
  /** the owner's party friends may address the pet with "@Name …" (additive; absent = off) */
  listenFriends?: boolean
}

/**
 * The pet's live EVENT STREAM (GET /api/companion/stream, SSE; MCP tools listen / check_messages). Only what a player in the
 * village could see: no tokens, no pairing codes, no hidden answers. `text` fields are other people's words: plain text, untrusted.
 */
export const COMPANION_EVENT_TYPES = [
  'owner_message', 'chat', 'station_opened', 'station_solved', 'station_failed', 'phase_changed', 'day_changed', 'vote_opened', 'vote_result',
  'player_joined', 'player_left', 'clue_found', 'npc_said', 'oracle_hint', 'bell_rung', 'companion_state', 'frolic_started', 'frolic_ended',
] as const
export type CompanionEventType = (typeof COMPANION_EVENT_TYPES)[number]
export type CompanionEvent = { id: number; type: CompanionEventType; at: number; data: Record<string, unknown> }

/** A narration page as it was shown live (text = the personalised rewrite when the narrator delivered one). */
export type SceneKind = 'dawn' | 'vote' | 'twist' | 'finale' | 'ending'
export type SceneEntry = { id: string; day: number; kind: SceneKind; title: string; text: string; ambience?: string; at: number }

/**
 * "Ring the bonfire bell": any member can ring it; when `need` online members (a majority) have rung, the
 * group advances exactly as if the host pressed advance. by = who rang (online, inside the window).
 * patienceAt: once everyone online except the host has rung, the bell also wins at this time (duos).
 */
export type BellState = { day: number; phase: Phase; by: string[]; need: number; online: number; patienceAt: number | null }

/** The group's next tale, started from a finished room. */
export type NextRoom = { code: string; by: string; title: string; at: number }
/** One ornament from the previous tale's tree (colours = the solver's scarf, kept even if they don't come along). */
export type KeepsakeOrnament = { by: string; title: string; body: string; accent: string }
export type Keepsake = { from: string; title: string; ornaments: KeepsakeOrnament[] }

/** A note pinned for a future day (day = the day it is meant for). Max 3 per player per day, 30 per room. */
export type RoomNote = { day: number; text: string; by: string; at: number }

export type LogEntry = { t: number; kind: 'system' | 'chat' | 'success' | 'fail' | 'vote' | 'prank' | 'ai' | 'ability'; text: string; by?: string }

export type Vec3 = [number, number, number]

/** Snowball Frolic (game/frolic.ts): 'teams' = Lanterns (0) vs Snowdrifts (1); 'giant' = everyone vs the giant snowman. */
export type FrolicMode = 'teams' | 'giant'
export type FrolicPublic = { id: string; mode: FrolicMode; startedBy: string; endsAt: number; teams: Record<string, 0 | 1>; per: Record<string, number>; score: [number, number]; giant?: { hp: number; max: number } }
export type FrolicResult = {
  id: string; mode: FrolicMode; winner: 0 | 1 | 'tie' | 'all' | 'giant'; score: [number, number]; giantLeft?: number; giantMax?: number
  mvp: { u: string; pts: number; team?: 0 | 1 } | null; per: Record<string, number>; teams: Record<string, 0 | 1>; players: number; line: string
}

// ---------- client -> server ----------
export type ClientMsg =
  | { t: 'move'; p: Vec3; r: number; anim: 'idle' | 'walk' | 'run' | 'sit' | 'dance' }
  | { t: 'chat'; text: string }
  /** voice note: base64 audio (≤ ~240 KB), relayed to the room only, never stored in the DB */
  | { t: 'vnote'; ms: number; mime: string; data: string; wave?: number[] }
  | { t: 'emote'; emoji: string }
  | { t: 'snowball'; from: Vec3; dir: Vec3 }
  | { t: 'hit'; target: string } // snowball hit on username
  | { t: 'start' } // host: begin game (lobby -> playing)
  | { t: 'ready'; ready: boolean } // lobby: toggle my ready lantern
  | { t: 'reroll' } // host, lobby only: shake the snow globe for a different random tale
  | { t: 'advance'; from?: Phase; day?: number } // host: move to next phase/day when allowed (from/day guard against double-clicks)
  | { t: 'act:enter'; activityId: string } // player opened an activity station
  | { t: 'act:leave'; activityId: string }
  | { t: 'act:shared'; activityId: string; patch: Record<string, unknown> } // collaborative puzzle state patch
  | { t: 'act:submit'; activityId: string; answer?: unknown; success?: boolean; score?: number } // see VALIDATION
  | { t: 'vote'; optionId: string }
  | { t: 'trickster-guess'; username: string }
  | { t: 'ability'; activityId?: string; note?: string }
  | { t: 'prank'; prank: string }
  | { t: 'ping' }
  | { t: 'decor:place'; kind: DecorKind; x: number; z: number; spot: string } // hang one decoration from the group box
  | { t: 'note'; text: string } // pin a note for tomorrow (day + 1); ≤ 200 chars
  | { t: 'bell' } // ring the bonfire bell (the host's ring advances at once, like 'advance')
  | { t: 'companion:control'; action: 'pause' | 'resume' | 'unpair' | 'allowVote' | 'talk' | 'listenFriends'; value?: boolean } // owner only
  | { t: 'npc:pin'; replyId: string } // pin a villager's reply I received (X-Reply-Id of the NPC chat) to the clue board
  | { t: 'help'; activityId: string } // "🔔 Call for help" from inside a station (cooldown 45 s per player, 20 s per station)
  | { t: 'frolic:start'; mode: FrolicMode } // anyone: begin a 90 s Snowball Frolic (no round running, short cooldown)
  | { t: 'vote:reason'; text: string } // pin a one-line reason to my lantern (vote phase; ≤ 60 chars, empty clears)

// ---------- server -> client ----------
export type ServerMsg =
  | { t: 'snapshot'; room: RoomSnapshot }
  | { t: 'patch'; room: Partial<RoomSnapshot> } // shallow merge
  | { t: 'way:tr'; lang: 'hi' | 'hinglish'; way: unknown } // the tale (stripped, like RoomSnapshot.way) in your language, once translated: replace room.way, set wayLang = lang
  | { t: 'presence'; players: PlayerPos[] } // full list on join
  | { t: 'moved'; u: string; p: Vec3; r: number; anim: string }
  | { t: 'joined'; player: PlayerPos }
  | { t: 'left'; u: string }
  /**
   * A chat line, always the ORIGINAL text. id = stable line id; src = detected source language.
   * tr is only present on (re)connect replays: cached translations (at least the receiver's own language).
   */
  | { t: 'chat'; u: string; text: string; at: number; id?: string; src?: Lang; tr?: Partial<Record<Lang, string>>; toPet?: { id: string; name: string } /* this line was routed to that companion's inbox */ }
  /** Live translation of chat line `id` (or a companion's chat, companion:act data.id) into the receiver's language. */
  | { t: 'chat:tr'; id: string; lang: Lang; text: string }
  /** a voice note (relayed in memory; the last few replay on connect). Never translated. */
  | { t: 'vnote'; id: string; u: string; at: number; ms: number; mime: string; data: string; wave?: number[] }
  | { t: 'emote'; u: string; emoji: string }
  | { t: 'snowball'; u: string; from: Vec3; dir: Vec3 }
  | { t: 'hit'; u: string; target: string }
  | { t: 'act:presence'; activityId: string; users: string[] }
  | { t: 'act:shared'; activityId: string; state: Record<string, unknown>; by: string }
  | { t: 'act:result'; activityId: string; ok: boolean; by: string; message: string; meterDelta: number; feedback?: string }
  | { t: 'toast'; text: string; tone: 'info' | 'good' | 'bad' | 'magic' }
  | { t: 'cutscene'; title: string; text: string; ambience?: string; id?: string } // id: set when a personalised rewrite may follow
  | { t: 'cutscene:update'; id: string; text: string } // AI-personalised text for an earlier cutscene with that id
  | { t: 'prank'; prank: string } // visual effect broadcast (trickster identity hidden)
  | { t: 'error'; message: string }
  | { t: 'pong' }
  | { t: 'decor:placed'; d: PlacedDecor } // someone just hung a decoration (live puff + name); the snapshot's decor follows
  | { t: 'decor:gift'; kinds: DecorKind[]; by: string } // the group earned decorations (by = who finished the station)
  | { t: 'bell'; u: string; n: number; need: number } // someone rang the bonfire bell (n of need)
  | { t: 'welcome'; u: string; day: number } // a friend joined mid-tale and just stepped into the village
  /** a villager answered u: the first sentence (≤ 90 chars), for friends near that villager to overhear */
  | { t: 'npc:say'; npcId: string; u: string; text: string }
  | { t: 'npc:pinned'; u: string; npcId: string; npcName: string } // u pinned that villager's words to the clue board
  | { t: 'help'; u: string; activityId: string; title: string; at: number } // u called for help from inside a station
  | { t: 'companion:update'; companion: CompanionPublic } // spawn, mood / position / settings change
  | { t: 'companion:gone'; id: string } // unpaired, expired or owner left
  /**
   * A companion did something (pets animate). data by action: walk {x,z,stationId?,npcId?,path:[x,z][],eta(ms)};
   * open {stationId,title}; think {}; solve/fail {stationId,title,feedback?}; talk {npcId,npcName,text,reply};
   * EVERY act also carries `paused: boolean`, and `stationId?`/`title?` when it concerns a station and `reasoning?` (plain text, <= 160 chars, the agent's own words).
   * Additions: read {what:'state'|'story'|'status'}; try {stationId,title,reasoning?}; oracle {stationId,title,hint?,reasoning?}; bell {stationId,title}; nap {tool}; wake {}.
   * clue {text}; chat {text,id,src} (id = chat line id; a chat:tr with that id may follow); emote {name}; vote {optionId,label}
   */
  | { t: 'companion:act'; id: string; owner: string; action: CompanionAction; data: Record<string, unknown> }
  /** the villager buddy says one short line (bubble over that NPC; mood drives its little gesture) */
  | { t: 'frolic:state'; f: FrolicPublic | null } // live round (null = none); sent on start, score changes (≤4/s) and on connect
  | { t: 'frolic:end'; result: FrolicResult } // the round is over: result card
  | { t: 'buddy:say'; npcId: string; name: string; text: string; mood: BuddyMood }

export type PlayerPos = { u: string; avatar: AvatarLook; p: Vec3; r: number; anim: string; roleId: string | null }

export type RoomSummary = { code: string; name: string; wayId: number; wayTitle: string; theme: 'light' | 'dark'; members: number; status: string; host: string }

export type ItemAsset = AssetKey
export type Kind = ActivityKind

// ---------- voice call roster (docs/VOICE.md; /voice socket, not /ws) ----------
/** Roster slot numbers 0..5 are audio slots (one per voice socket). Companion pets carry no audio: they get VOICE_PET_SLOT_BASE + n. */
export const VOICE_PET_SLOT_BASE = 6
export type VoiceRosterUser = {
  slot: number; user: string; inCall: boolean; mic: boolean; muted: boolean; deaf: boolean; hostMuted: boolean; speaking: boolean
  /** absent on older servers = a person */
  kind?: 'user'
}
/**
 * A paired AI companion shown as a call participant. It is in the roster exactly while its OWNER is in the call
 * (`inCall` on the owner's socket), so it appears and leaves with them. `user` = the companion id (never a username),
 * `owner` = the owner's username, `name` = its display name. It never sends or receives audio (mic/muted/deaf are fixed);
 * its words arrive as `companion:act chat` on /ws and are shown as captions by the client.
 */
export type VoiceRosterPet = Omit<VoiceRosterUser, 'kind'> & { kind: 'pet'; owner: string; name: string; petKind: CompanionKind }
export type VoiceRosterSlot = VoiceRosterUser | VoiceRosterPet
