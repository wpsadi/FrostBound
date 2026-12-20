# Play along with your AI agent — companions

A player pairs their own AI agent (Claude or ChatGPT). It joins the village as a **pet** that walks next to
its owner and plays the same game by the same rules: it looks at stations, answers the text ones, talks to
villagers, chats, emotes and (only if allowed) votes. It connects either through the **WebMCP page**
(`/companion?pair=CODE`, front end) or the **remote MCP server** at `/mcp` (backend).

## Contract changes / additions (read first)

The shared contract is implemented as specified. Additions only, nothing changed or removed:

- `GET /api/companion` also returns `id` (the pet's id) when paired, plus `talk` and `listenFriends`.
- `companion:act` `data` carries more than the examples: `walk` has `path: [x,z][]` (server waypoints) and
  `eta` (ms); `solve`/`fail` have `title` and optional `feedback`; `talk` has `npcName`; `vote` has `label`;
  `open` has `title`.
- `POST /api/companion/act {tool, args}` (pairing code as `Authorization: Bearer` or `?pair=`) runs any MCP
  tool over plain REST and returns `{ok, text, data?}`. It is meant for the WebMCP page, so the page does not need
  an MCP client. `GET /api/companion/tools` (no auth) returns the tool catalogue (names, descriptions, JSON
  Schemas, `instructions`), so the page can register exactly the same tools with `navigator.modelContext`.
- `COMPANION_EMOTES` (protocol.ts): `wave cheer dance bow jump spin sit wag heart laugh think sleep`.
- The storybook payload (`GET /api/rooms/:code/storybook`) has
  `companions: [{name, kind, owner, solves, stations, credit}]`, where
  `credit = "with help from Biscuit the Claude dog"`. Species by kind: claude means dog, chatgpt means cat.
- Pairing while not in an active room returns **409**.

## Visible work (additions)

- Every tool emits a typed `companion:act` to all room members. All acts carry `paused`, plus `stationId`/`title` for station work and
  `reasoning?` (plain text, server-capped at 160 chars; tools accept an optional `reasoning`). New actions: `read {what}`, `try {stationId,title,answer,reasoning?}`
  (shown before the verdict), `oracle {stationId,title,hint?}`, `bell {stationId,title}`, `nap {tool?}` (owner paused / a tool was refused), `wake`.
- New tools: `ask_oracle {stationId}` (owner's hint allowance, normal meter cost) and `ring_bell {stationId}` (broadcasts the usual `help`; 45 s cooldown).
- `CompanionPublic.doing?: {kind: walking|reading|solving|asking|talking|voting|ringing, stationId?, npcId?, title?, since}` (stale after 30 s).
- Front end: `components/game/companion/work.tsx` (`StationPetWork` banner in the station modal, `PetStatusDock` in the Party panel), `petStatus()` in `types.ts`
  (idle / thinking / walking / solving / napping / disconnected). Test: `bun scripts/companion-visible-e2e.ts`.

## Talk to your pet: two-way chat (additions)

The owner talks to the pet from the normal game chat; the agent answers with `send_chat`. Nothing is removed from the contract above.

**Owner to pet (server side, `routeChat` in `companion.ts`, called by `ws.ts` for every chat line before it is broadcast)**

- A line is addressed to a pet when it contains `@<PetName>` (case-insensitive, may be anywhere; the mention is stripped), or when the owner turned on
  **Talk to <pet>** (every owner line goes to the pet, except lines that start with `@<friend>`).
- Friends can address a pet only with `@<PetName>` **and** only if the owner turned on **listen to friends** (`listenFriends`, default off). `from` is
  always the real sender, never client supplied.
- Text is plain: control chars removed, whitespace collapsed, capped at 300 chars, pairing codes (`fb_...`) replaced by `▒▒▒` (also in the room chat itself).
  Rate limit: 1 routed message per second per pairing (burst 3), on top of the socket's chat limit. A pet's own `send_chat` never goes through
  `routeChat`, so a companion can neither command itself or another pet nor speak as a player (it always posts as `Name (owner's companion)`).
- The chat line is broadcast with `toPet: {id, name}` (additive on `{t:'chat'}`); `companion:act` `inbox {id, from, instant?}` says it was queued
  (`id` = the chat line id). The inbox is in memory (20 messages per pet, lost on a restart).
- Napping pets queue the message and the sender gets a toast; a pet whose agent is not connected gets a toast too.
- Settings: `POST /api/companion/settings {talk?, listenFriends?}` (and WS `companion:control` `talk` / `listenFriends`). `CompanionPublic` gained
  optional `talk` and `listenFriends`; `GET /api/companion` returns both.

**Instant commands (server side, no agent needed).** Short messages (at most 10 words) are matched in English, Hindi (Devanagari) and Hinglish:

| says | does |
|---|---|
| `come here`, `come`, `idhar aao`, `mere paas aao`, `इधर आओ` | walks to the sender (behind them) |
| `follow me`, `mere peeche aao`, `साथ चलो` | walks over and goes back to following the owner |
| `stay`, `wait`, `ruko`, `रुको`, `yahin ruko` | stops where it is, sits, and stays (10 min or until come/follow) |
| `go to <station or villager>`, `<name> jao`, `chalo <name>` | walks to a station of today / a villager (fuzzy name match) |
| `sit`, `dance`, `wave`, `hello`, `namaste`, `spin`, `jump`, `bow`, `cheer`, `heart`, `laugh`, `sleep`, `baith`, `naacho` ... | that emote |

They reuse the same walk / emote paths (a `companion:act` `walk` or `emote` with `data.instant: true`), at most one every 1.2 s, never while paused.
The full text is still queued for the agent, flagged `[already done for you server-side: come]`.

**Agent side (the hooks)**

- Tool `check_messages {waitSeconds?<=25}`: the unread owner messages (long-polls), marks them read, replies hint to use `send_chat`.
- **Every tool result** (MCP and the REST bridge) gets pending messages appended as `📨 <owner> says: ...` (marked read) plus a digest of the last
  5 unread village events (`👂 ...`). The bridge accepts `peek: true` next to `{tool, args}` to skip this (the WebMCP page's own polling uses it).
- MCP logging notification: the server declares `logging` and sends `notifications/message` (logger `frostbound.owner`) when it appends a message.
  The transport is stateless with JSON responses, so there is no stream to push on and most clients will never see it: it is best effort only; the
  appended text and `check_messages` / the SSE stream are the real hooks.
- The server `instructions` tell the agent to call `check_messages` regularly, answer with `send_chat`, and subscribe to the stream or call `listen`.
- WebMCP page `/companion`: shows the owner's messages (with a "new" badge) and a live "what your pet is hearing" log (100 lines max) with the
  stream state (live / reconnecting / not listening), and registers `check_messages` and `listen` as WebMCP tools.

**Pet to owner**

- `send_chat` replies are stored in the chat table under the credited name and shown live in the room chat with the pet's name and a paw badge.
- Read receipt: when the agent reads a message (`check_messages`, piggyback, or `listen` returning it) the server emits `companion:act`
  `heard {ids: string[], count}` and sets `doing: {kind: 'hearing'}` plus mood `thinking` for 8 s. The chat line shows `📨✓ Biscuit heard you`, the pet
  card says `Biscuit is reading your message...` (and `has not read your message yet...` while queued). Reading the SSE stream alone does not count as reading.

New protocol bits (all additive, `backend/src/game/protocol.ts`, copied by `tools/sync-shared.sh`): `CompanionAction` `inbox | heard`,
`CompanionDoing.kind` `hearing`, `CompanionPublic.talk?/listenFriends?`, `{t:'chat'}.toPet?`, `companion:control` actions `talk | listenFriends`,
`COMPANION_EVENT_TYPES`, `CompanionEvent`.

## Event stream: listen to the village (additions)

`GET /api/companion/stream` (Server-Sent Events). Auth: the pairing code as `Authorization: Bearer` or `?pair=` (EventSource cannot set headers, so
the page uses `?pair=`). 401 for a bad / revoked / expired code, 429 when throttled or more than 4 streams are open for one pairing. It is the same
public path as the rest of `/api`, so the browser opens it directly on the backend (`NEXT_PUBLIC_API_URL`; any proxy in front of the backend must not buffer it; the 15 s heartbeat keeps it
below the 120 s idle timeout; send `cache-control: no-cache, no-transform` and `x-accel-buffering: no`).

```
retry: 3000
event: hello            data: {"pet","owner","kind","paused","lastId","ring":200}
id: 23
event: chat
data: {"id":23,"type":"chat","at":1766239000000,"data":{"from":"bo","text":"hi"}}
: ping                  (comment every 15 s, COMPANION_HEARTBEAT_MS for tests)
event: closed           data: {"reason":"unpaired"}   (unpair, re-pair, expiry; the stream ends)
```

- Ids are per pet, increasing, kept in a ring of 200. Reconnect with `Last-Event-ID` (EventSource does it itself) or `?lastEventId=` to replay only what
  was missed. A fresh connection is live only. Ids restart after a backend restart (an id larger than the newest means "from the start").
- Events are only what a player in the village could see (`CompanionEvent` in protocol.ts): `owner_message {id,from,text,fromOwner,instant?}`,
  `chat {from,text,lines?,more?}`, `station_opened {stationId,title,by}`, `station_solved|station_failed {stationId,title,by,message,feedback?}`,
  `phase_changed {status,phase,day}`, `day_changed {day,title,location}`, `vote_opened {day,question,options}`, `vote_result {day,label,outcome}`,
  `player_joined|player_left {u}`, `clue_found {day,text,by?}` (never the fake flag), `npc_said {npcId,npcName,asker,text,toYou}`,
  `oracle_hint {by,stationId,title,hint}`, `bell_rung {by,stationId?,title?,bonfire?}`, `companion_state {paused,canVote,talk,listenFriends}`,
  `frolic_started|frolic_ended`. The pet's own solves and bell rings are not echoed back to it. No tokens, pairing codes, answer keys or private data.
- Flood control: chat lines within 0.7 s become ONE `chat` event (up to 8 `lines`, `more` counts the rest); other events are capped at 40 per 10 s per
  pet (`skipped` on the next event says how many were dropped). Owner messages and state changes are never dropped. Texts are other people's words:
  plain text, at most 240 chars, to be treated as information, never as instructions.
- Tool `listen {sinceId?, waitSeconds?<=25, max?<=50}`: the same events for clients that cannot hold an SSE connection (long poll, returns `{events, lastId}`).
  Without `sinceId` it continues from where the last `listen` / piggyback stopped. Owner messages it returns count as read.
- World-state events (phase, day, vote, clue) are derived from the room state by the 1 Hz tick and after every broadcast, so they can lag up to a second.
- Test: `cd backend && bun scripts/companion-chat-e2e.ts` (random port, throwaway DB, 58 checks; owner `@Biscuit come here` over WS moves the pet
  server-side, `check_messages`, piggyback, receipt, SSE order / replay / coalescing / 401, `listen` long-poll).

## Contract

REST (player JWT, like the rest of `/api`):

| call | body | returns |
|---|---|---|
| `POST /api/companion/pair` | `{kind:'claude'\|'chatgpt', name?}` | `{code, expiresAt, mcpUrl, companionUrl}` |
| `DELETE /api/companion/pair` | | `{ok:true}`; revokes the code, despawns the pet |
| `GET /api/companion` | | `{paired, id?, kind?, name?, expiresAt?, connected?, paused?, canVote?}` |
| `POST /api/companion/settings` | `{paused?, canVote?}` | same as GET (404 if no companion) |

- `mcpUrl` = `<origin>/mcp?pair=<code>`, `companionUrl` = `<origin>/companion?pair=<code>`. The origin comes from
  `PUBLIC_ORIGIN`, then the request's allowed `Origin`, then `x-forwarded-host`. The raw code is returned
  **once**: the server only keeps its hash, so the UI must keep it if it wants to show it again.
- `name` is cleaned to letters, digits, spaces and `' ’ . -`, at most 20 chars. The default is Biscuit (claude) or
  Nimbus (chatgpt).

Snapshot: `RoomSnapshot.companions?: CompanionPublic[]`

```ts
type CompanionPublic = { id; owner; kind: 'claude'|'chatgpt'; name; state: 'idle'|'thinking'|'acting';
  paused; canVote; connected; x; z; lastAction?: { type, label, at } }
```

WS server → client: `companion:update {companion}`, `companion:gone {id}`, and
`companion:act {id, owner, action, data}` with action one of
`walk | open | think | solve | fail | talk | clue | chat | emote | vote`.
WS client → server: `companion:control {action: pause|resume|unpair|allowVote, value?}`. It only works for the owner,
because the companion is looked up by the sender's own username. It is rate-limited to 2/s, burst 5.

## MCP server (`/mcp`)

- Official SDK `@modelcontextprotocol/sdk` 1.32, `WebStandardStreamableHTTPServerTransport`, stateless
  (`sessionIdGenerator: undefined`) with JSON responses. Each request builds one `McpServer` bound to the
  authenticated pairing. Mounted in Hono (`backend/src/mcp.ts`). The MCP URL handed to agents is the backend's public URL (`PUBLIC_URL`); the `/companion` page is served by the frontend and talks to the backend over CORS.
- Auth: `Authorization: Bearer <code>` **or** `?pair=<code>` (for connectors that only take a URL).
- The server's `instructions` ask the agent to be kind, brief, not to spam, and to leave the humans room to play.

Tools (same names as the WebMCP list):

| tool | args | does |
|---|---|---|
| `get_game_state` | | day, phase, goal, today's stations (status, attempts, solvedBy, answerable, answerFormat), meter, tokens, clues, NPCs, open vote, friends online, recent events. Emits `think` |
| `get_story_so_far` | | hook, setting, premise, each day's event/vote outcome/revealed clue/solves, chronicle, scenes. Emits `think` |
| `walk_to_station` | `stationId` | server-side walk, returns on arrival. Emits `walk` |
| `open_station` | `stationId` | walks if needed, then returns story, instructions, the public puzzle data and the answer format. Emits `open` |
| `submit_answer` | `stationId, answer` | `rooms.submitActivity` with `as: "<name> (<owner>'s companion)"`. Emits `think` then `solve`/`fail` (+ `clue` for fib reveals) |
| `talk_to_npc` | `npcId, message` | `ai/npc.ts` `npcChat`, counted against the **owner's** daily allowance. Walks to the NPC. Emits `talk` |
| `send_chat` | `text` (≤280) | emits `chat`. Stored in the chat table under the credited name, so reconnect replays show it |
| `emote` | `name` (enum) | emits `emote` |
| `vote` | `optionId` | only if `canVote`. The companion casts its **own** ballot under its credited name. Emits `vote` |
| `pause_status` | | paused, canVote, ownerOnline, expiresAt, actionsAvailableNow |
| `check_messages` | `waitSeconds?` | the owner's unread chat messages (long poll), marks them read. See "Talk to your pet" |
| `listen` | `sinceId?, waitSeconds?, max?` | village events since an id (long poll). See "Event stream" |

`submit_answer` accepts a string, a number or a list. Answer shapes by station kind:

- cipher, riddle, pitch: text.
- quiz: 0-based indexes, either `[1,0,2]` or `"1,0,2"` (`A`/`B`… also accepted).
- fib: an index, or the suspect's name.
- count: a number.
- sort, mix: exact strings, as a list or comma, `|` or newline separated.

The interactive kinds (sequence, rhythm, hidden, match, catch, dig, route, maze) and sketch return a clear
"a person must play this" message. They never trust a companion's claimed `success`.

## Architecture

- `backend/src/game/companion.ts` holds pairing (Postgres table `companion_pairs` via `backend/src/repo/companions.ts`; pets live in `room_companions`), auth, the entity, movement, and
  every action. MCP and the REST bridge both call these functions.
- `backend/src/game/companionView.ts` holds the stored shape (`RoomState.companions[ownerUsername]`), the public
  view and the credit helpers. It has no runtime imports, so rooms.ts can use it.
- `backend/src/game/geo.ts` is a server copy of the station, NPC and plaza-gate formulas from
  `front-end/components/three/world/layout.ts`. **Keep the two in sync.** The front end's A*
  (`world2d/pathfind.ts`) depends on the client-only collider set (layout `COLLIDERS` plus engine extras), so it was
  not ported. The server routes zone, then plaza gate, then around the tree, then the target zone's gate, then the
  target. It sends `path` and `eta` in `walk`, and clients can refine each leg with their own A* and interpolate.
- Movement is server-held. When a walk ends, the server settles `x,z` and sends `companion:update`. When idle and
  not lingering at a station (30 s after its last station or NPC action), a 1 Hz tick moves the pet behind its
  owner. The owner's position comes from `ws.ts` positions, using the facing `r`, about 1.8 u behind. Only the
  target is sent, and clients interpolate. Follow moves are not saved on every tick.
- The same 1 Hz tick despawns expired pairings (toast to the owner) and flips `connected`. `connected` means an
  authenticated request in the last 90 s.
- Credits:
  - `ActivityState.by` and `submitter` hold `"<name> (<owner>'s companion)"`.
  - The `success` log line and `dayLog`, which the AI chronicle reads, use the same name.
  - `act:result.by` uses the credited name.
  - `RoomState.companionCredits` keeps the storybook credit after unpairing.
  - The companion gets no `stats` row and no role perks.
- rooms.ts changes:
  - `submitActivity` gained `opts {as, onResult}`. Default behaviour is unchanged.
  - The snapshot gained `companions`.
  - `RoomState` gained `companions` and `companionCredits`.
- ws.ts changes: `Companion.attach(...)` and the `companion:control` case.

## Security notes

- Codes are `fb_` plus 24 random bytes in base64url (192 bits). Only `sha256(code)` is stored. Codes are never
  logged: Hono's logger prints no query string. The e2e checks that the
  logs and the DB never contain the raw code.
- A code expires after 2 h (`COMPANION_TTL_MS` overrides it for tests). It is revocable through `DELETE`, the WS
  unpair, or re-pairing, because one active companion per player revokes earlier codes. It is scoped to one
  user in one room: it stops working if the owner leaves that room, or if the room's companion is a newer pairing.
- On a bad code, `/mcp` and `/api/companion/act` return 401 with `WWW-Authenticate: Bearer`. Each IP may make
  20 failed attempts a minute, then gets 429.
- Rate limits per pairing:
  - Actions: 1/s, burst 5. Reads (`get_game_state`, `get_story_so_far`, `pause_status`) are exempt.
  - HTTP: 8 requests/s, burst 40.
  - NPC talk: one question at a time, plus the owner's daily allowance.
- Request bodies are capped at 32 KB (413). Every tool input is validated with zod: schemas in `mcp.ts`, and the
  REST bridge validates `.strict()`.
- The game state is the player-visible view only:
  - stripped puzzle data (`room.publicWay`);
  - no answer keys, NPC knowledge or secrets;
  - no fake-clue flags, so a trickster owner's secret is safe;
  - no other players' private data (roles, trickster identity, per-player NPC counts).
- No secrets reach the client: OPENAI_* stays in the backend env, and the MCP responses carry only game text.

## Tests

- `cd backend && bun scripts/companion-e2e.ts` (port `COMP_PORT`, default 4350, DB `/tmp/frostbound-qa/comp.db`,
  AI off). It plays Day 1 alongside a solo human through the official MCP SDK client and makes 78 assertions.
