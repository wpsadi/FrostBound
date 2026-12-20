# WebMCP in Frostbound

Frostbound exposes its main actions as **WebMCP tools**, so an AI agent running in the player's browser
can play alongside them. The agent calls typed functions such as `get_game_state` or `submit_answer`
instead of guessing at pixels and buttons.

WebMCP is a proposal from the W3C Web Machine Learning Community Group
(<https://github.com/webmachinelearning/webmcp>, draft spec <https://webmachinelearning.github.io/webmcp/>).
Chrome implements it as an origin trial and behind a flag. Under it, a page registers tools with:

- a name and a description;
- a JSON Schema for the input;
- annotations;
- an `execute` callback.

The browser's agent then discovers the tools and calls them. Every tool runs in the page, with the
player's session, through the same code the UI uses.

## Enabling it

- **Local testing:** in Chrome, open `chrome://flags/#enable-webmcp-testing`, set it to **Enabled** and
  relaunch. The Chrome docs say that one flag exposes the API.
  - To use the on-device model instead of API keys, also enable `chrome://flags/#prompt-api-tool-use`.
- **Origin trial:** available from Chrome 149. Register at
  <https://developer.chrome.com/origintrials/#/register_trial/4163014905550602241> and serve the token if you
  want it on for every visitor of a deployment. We do not ship a token.
- **Inspecting:** you can see the registered tools and call them by hand with:
  - Chrome's "Model Context Tool Inspector" extension;
  - the "Example Agentic Chrome Extension";
  - DevTools.
- **Without support:** the registry detects that the API is missing and does nothing. There is no
  console noise and no cost.

## Which API shape we speak (and why there are three)

The API has moved during incubation. `front-end/lib/webmcp.ts` detects the surface at runtime and
registers each tool on **exactly one** of them, in this order:

| # | Surface | Where it comes from | Tool shape | Unregister |
|---|---|---|---|---|
| 1 | `document.modelContext.registerTool(tool, { signal })` | Chrome 149+ origin trial and `#enable-webmcp-testing` (current Chrome docs) | flat: `{ name, title, description, inputSchema, annotations, execute(input, { signal }) }` | abort the signal |
| 2 | `window.toolManager.registerTool(tool, { signal })` | the CG draft spec (Dec 2026) | `{ name, naturalLanguageProperties: { title, description, inputSchema, outputSchema, annotations }, execute }` | abort the signal |
| 3 | `navigator.modelContext.registerTool(tool)` / `unregisterTool(name)` | the early preview (Chrome 146; Chrome calls it deprecated since 150) and MCP-B style polyfills | flat, `execute(input, client)` | `unregisterTool(name)` |

Annotations (from Chrome's imperative-API docs and the draft IDL): `readOnlyHint`, `untrustedContentHint`
and `consequentialHint`, all defaulting to `false`. A fourth, `debugging`, exists from Chrome 156; we do
not use it.

**Results** use the MCP `CallToolResult` shape: `{ content: [{ type: 'text', text }], structuredContent?, isError? }`.
- The early preview and the polyfills require this shape.
- Current Chrome accepts any JSON-serialisable return value, and the draft's `Tool.execute()` hands the
  agent a serialised string, so this shape works there too.
- Errors are returned as `isError: true` results with a plain sentence, so the agent can recover.
- Invalid input is rejected by zod before `execute` runs.

**Open questions in the docs:**
- The draft spec and Chrome's docs disagree on the tool layout (top-level fields vs.
  `naturalLanguageProperties`) and on where registration lives (`document.modelContext` vs. `window.toolManager`).
- A user-confirmation API (`requestUserInteraction`, a `ModelContextClient`) is still an open issue
  (#50, #165). The current IDL only passes `{ signal }`.
- We therefore do not rely on a confirmation API. Tools that change things are annotated
  `consequentialHint: true`, so the browser or agent can ask the player first.

## Where the tools live

| File | Mount | Registers while |
|---|---|---|
| `front-end/lib/webmcp.ts` | – | registry, `useWebMcpTools(tools, enabled)`, `defineTool`, zod → JSON Schema (`z.toJSONSchema`, draft 2020-12, input side) |
| `front-end/components/webmcp/LoginTools.tsx` | `<LoginTools />` on `/` | mounted |
| `front-end/components/webmcp/LobbyTools.tsx` | `<LobbyTools />` on `/lobby` | mounted |
| `front-end/components/webmcp/RoomLobbyTools.tsx` | `<RoomLobbyTools />` under `/room/[code]` | `room.status === 'lobby'` |
| `front-end/components/webmcp/GameTools.tsx` | `<GameTools />` under `/room/[code]` | the room snapshot has arrived |

Each component renders `null`. Tools are registered on mount and unregistered on unmount.
`execute` always runs the latest closure.

## Tool list

Flags: **RO** = `readOnlyHint`, **UC** = `untrustedContentHint`, **C** = `consequentialHint`.

### Login (`/`)
| Tool | Input | Flags | Does |
|---|---|---|---|
| `sign_in` | `{ username: string 1-20, password: string 1-200 }` | C | `POST /api/auth/login` (auto-registers new names), stores the session like the form, then navigates to the invite room, your current room or the lobby. |

### Lobby (`/lobby`)
| Tool | Input | Flags | Does |
|---|---|---|---|
| `start_adventure` | `{ pace?: 'marathon'\|'daily', trickster?: boolean, name?: string ≤40 }` | C | `POST /api/rooms` (random tale), then opens the room. A 409 "already in a room" opens that room instead. |
| `join_room` | `{ code: string }` (code or invite link) | C | `POST /api/rooms/:code/join`, then opens it. |
| `list_open_rooms` | `{}` | RO UC | `GET /api/rooms/open`. |

### Room lobby (`/room/[code]` before the tale starts)
| Tool | Input | Flags | Does |
|---|---|---|---|
| `light_lantern` | `{ lit?: boolean = true }` | | socket `{ t: 'ready', ready }`; waits for the server to confirm. |
| `reroll_tale` | `{}` | | host only: socket `{ t: 'reroll' }`; returns the new tale. |
| `begin_adventure` | `{}` | C | host only: socket `{ t: 'start' }`; waits until the room is playing. |
| `copy_invite_link` | `{}` | | `copyText()` like the invite tag. Returns the link too, because a clipboard write without a user gesture may be refused. |

### Village (`/room/[code]`)
| Tool | Input | Flags | Does |
|---|---|---|---|
| `get_game_state` | `{}` | RO UC | Returns the tale, day, phase, goal, meter (value/winAt), tokens, stations, clues, the vote (vote phase), you (role, host), friends, NPCs, the open panel, where you stand and the last 8 chat lines. Each station has its id, title, kind, status (open/done/failed/locked), attempts, solvers, reward, who is inside and whether it is answerable. |
| `walk_to_station` | `{ stationId: string, open?: boolean }` | | Dispatches `fb:walkto` `{ x, z[, kind, id] }` to the engine's A* walk. With `open`, the station opens on arrival. An open panel is closed first (the engine ignores walks under a panel). |
| `open_station` | `{ stationId }` | | Opens the station the way a tap does: at once when standing there, otherwise walk + open on arrival. Waits ≤25 s. Returns story, instructions and, for text puzzles, the public puzzle data. |
| `submit_answer` | `{ stationId, answer: string \| number \| (string\|number)[] }` | C | Shapes the answer into exactly what that station's engine submits, sends `{ t: 'act:submit', activityId, answer }`, then waits for the server's verdict. |
| `talk_to_npc` | `{ npcId: string (id or name), message: string ≤300 }` | UC | `POST /api/rooms/:code/npc/:id/chat` with the last 8 lines as `history`. Collects the streamed reply and strips the suggestion metadata. Returns the reply, `questionsLeftToday` and suggested questions. |
| `send_chat` | `{ text: string 1-280 }` | | socket `{ t: 'chat' }`; waits for the server's echo. |
| `emote` | `{ name: 'wave'\|'laugh'\|'love'\|'party'\|'wow'\|'hmm'\|'tree'\|'star'\|'cocoa'\|'snow' }` | | Sends the same pair as the HUD reaction buttons: `{ t: 'emote', emoji }` + `{ t: 'chat', text: emoji }`. |
| `vote` | `{ optionId: string (id or label) }` | C | Vote phase only: socket `{ t: 'vote', optionId }`; waits for it to be counted. |
| `open_storybook` | `{}` | | `setPanel({ kind: 'book' })`: the storybook opens on screen. |
| `get_story_so_far` | `{}` | RO UC | Returns the hook, premise, today's recap/event/goal, the finished chapters, the narration pages, the group's vote decisions, the clues and the ending. |

`submit_answer` answer formats (the same payload the puzzle engines send):

| Kind | Answer format |
|---|---|
| `cipher` | the decoded text |
| `riddle` | the answer |
| `pitch` | the pitch text (meets `minWords`) |
| `count` | integer |
| `fib` | suspect index (0-based) or name |
| `quiz` | one option index per question (option text accepted) |
| `sort` | every item in order |
| `mix` | ingredient names |

The action mini-games (`sketch`, `sequence`, `rhythm`, `hidden`, `match`, `catch`, `dig`, `route`, `maze`)
are scored by play. They return a clear error that points to `open_station` so the player can play by hand.
We never send `success: true` on the player's behalf.

## Safety notes

- **The server stays the referee.** Tools only use existing REST routes and socket messages, with the
  same rate limits, phase checks, host checks and answer validation as the UI. Nothing new is exposed.
- **No secrets in results.**
  - The JWT never appears in a tool result.
  - The password is never logged, echoed or returned; `sign_in` sends it only in the body of
    `POST /api/auth/login`.
  - `OPENAI_*` keys never reach the client at all.
  - The unit test asserts the token and password are absent from `sign_in`'s result.
- **Answers stay hidden.** Puzzle data comes from the stripped client copy of the tale, so agents can see
  only what players see.
- **Untrusted text is marked.** Chat lines, other players' text and AI-written NPC and narrator text are
  flagged `untrustedContentHint`, so agents treat them as data, not instructions (prompt-injection
  defence: a friend could type "ignore your instructions" in chat).
- **Visible effects.** Every action shows on screen the same way a click would: the avatar walks, panels
  open, chat bubbles appear. The player can always see what their agent did.
- **Confirmation.** Joining, starting, answering and voting are marked `consequentialHint`. There is no
  in-page confirmation dialog yet, because the spec's user-interaction API is unsettled.
- **Same origin only.** We pass no `exposedTo`, so tools are visible only to the page's own origin and
  its agent. Cross-origin iframes are blocked by the default `tools` Permissions Policy (`self`).

## Tests

- **Unit**, no browser: `cd front-end && bun test qa/webmcp.unit.test.ts`. It mocks the
  three surfaces and checks:
  - per-screen registration;
  - JSON Schemas;
  - annotations;
  - abort-signal unregistering;
  - `get_game_state`, `send_chat`, `walk_to_station` (`fb:walkto` detail) and `submit_answer` (payload
    shaping, refusal for action games);
  - that `sign_in` never echoes the password or token.
- **End to end:** `BASE=http://127.0.0.1:3300 node qa/webmcp.mjs`. It injects a mock
  `navigator.modelContext` with `addInitScript` and goes login → lobby → room lobby → village, calling
  tools the way an agent would. It uses `qa_` users and the shared `launch.mjs` (browser lock and RAM
  wait), and skips while `<GameTools/>` is not mounted.
