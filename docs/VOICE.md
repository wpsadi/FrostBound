# Voice chat: wire contract (server relay)

The room is the call. Everyone in a room hears everyone at full volume by default: in the waiting room, the
village, cutscenes, votes and mini-games. There's no UDP or TURN, so audio is relayed over our own
WebSocket. The server never decodes, records, stores or logs audio. It logs counts only.
Proximity ("village whisper") is an optional client-side setting and isn't part of this contract.

Implementation: `backend/src/voice.ts` (relay), `backend/src/index.ts` (upgrade), `backend/src/ws.ts`
(dispatch: one Bun websocket handler serves both sockets). The browser connects to `/voice` on the backend directly (wss derived from `NEXT_PUBLIC_API_URL`; the Origin must be in `FRONTEND_ORIGIN`).
Speech-to-text: `backend/src/utils/transcribe.ts` + `controllers/voice.controllers/transcribeAudio.ts` (+ `game/companionInbox.ts`). Wire types: `VoiceRosterSlot` in `game/protocol.ts`.
Tests: `backend/scripts/voice-test.ts` (relay), `voice-pet-e2e.ts` (pet in the call), `transcribe-e2e.ts` (mocked upstream),
`transcribe-real.ts` (real upstream).

## Endpoint
`GET /voice?room=CODE&token=JWT[&listen=1]` is a WebSocket upgrade, separate from `/ws`.
- Auth is the same as for `/ws`: the JWT goes in the `token` query param. Behind the public origin, use `wss://<host>/voice?...`.
- Bad or missing token: HTTP 401, so the upgrade fails. The browser sees a failed connection (the server never upgrades).
- A valid token that isn't a current member of `room` (`users.room_code`): the upgrade is accepted, then closed with **4003** `not a member`.
- One voice socket per user. A new one replaces the old: the old gets **4000** `replaced`, and the new socket keeps the old speaker slot.
- When a member leaves the room or moves to another room, they're closed with **4001** `left` immediately. This is hooked into `R.leaveRoom` and room switching. A 2 s membership sweep backs it up and covers any future kick path. Code **4009** `call full` means no free slot, which can't happen with 6 members max.
- Companion pets / AI agents never get a voice socket or audio. Only a real user JWT can open the socket. A pet does appear in the roster as a call participant (see "Companion pets in the call").
- `listen=1` opens the socket **listen-only roster** mode, with `inCall:false`: the client gets the roster and events but no audio, and can't send any.
  Without `listen=1`, the user joins the call on connect (`inCall:true`, `mic:true`, `muted:false`, `deaf:false`).

## Client → server BINARY (audio)
```
byte 0      codec      1 = Opus (WebCodecs), 2 = μ-law 16 kHz mono PCM
bytes 1–2   seq        u16 BE
bytes 3–6   timestamp  u32 BE, capture time in ms (sender clock)
bytes 7…    payload    ≥ 1 byte
```
- A whole frame is at most **1200 bytes**. The server silently drops frames that are too short or too long, or that have an unknown codec.
- At most **60 frames/s** per socket (token bucket: 60/s, burst 20). Excess frames are dropped silently.
- Frames are dropped when the sender is not `inCall`, has `mic:false`, is `muted`, or is `hostMuted`.

## Server → client BINARY (audio)
```
byte 0      codec
byte 1      speaker slot (0–5)
bytes 2–3   seq        (as sent)
bytes 4–7   timestamp  (as sent)
bytes 8…    payload    (forwarded as-is, never decoded)
```
- Frames fan out to the **other** room members who are `inCall` and not `deaf`, and never go back to the sender.
- Backpressure: if a listener's `getBufferedAmount()` is over 64 KB, that listener's frames are skipped until it drains. The server never blocks.

## Client → server TEXT (JSON)
| message | notes |
|---|---|
| `{t:'state', mic:boolean, muted:boolean, deaf:boolean, inCall?:boolean}` | Full self state. `inCall` is optional and keeps its current value when left out. `inCall:false` switches to listen-only. Limit: 5/s, burst 10. |
| `{t:'hostmute', user:string, value:boolean}` | Host only (the room's current host). The target must be a member of the room. Host-mute survives the target reconnecting. Limit: 2/s, burst 6. |
| `{t:'speaking', value:boolean}` | Voice-activity edge. Debounce it client-side to ≤ 5/s; anything over 5/s, burst 5, is dropped. The server forces it to `false` for anyone who can't transmit. |
| `{t:'ping', at:number}` | Limit: 2/s, burst 5. |

All sockets also share an overall text cap of 20/s, burst 40. Text frames over 512 bytes, bad JSON and unknown
`t` values are ignored. A text message that breaks a limit gets `{t:'error'}` at most once per second.

## Server → client TEXT (JSON)
| message | when |
|---|---|
| `{t:'roster', host:string\|null, slots:[{slot, user, inCall, mic, muted, deaf, hostMuted, speaking, kind?}]}` | On connect and on any change (join, leave, state, host-mute, host change, a pet paired or unpaired while its owner is in the call). It lists every voice socket in the room, both in-call and listen-only, sorted by slot, followed by the companion pets in the call, and goes to every voice socket in the room. |
| `{t:'speaking', slot, user, value}` | A lightweight speaking edge, sent to every voice socket in the room, the speaker included. The roster's `speaking` field is kept current too, but changes to `speaking` alone don't rebroadcast the roster. |
| `{t:'joined', user, slot}` | Someone entered the call: they connected in-call, or switched `inCall` false → true. Sent to everyone else, for a soft sound. |
| `{t:'left', user, slot}` | Someone left the call: they disconnected, were revoked, or switched `inCall` true → false. Sent to everyone else. |
| `{t:'pong', at, serverAt}` | Reply to ping. `at` is echoed back. `serverAt` is `Date.now()`. |
| `{t:'error', message}` | Bad hostmute (not the host, or an unknown user) or a broken rate limit. |

Close codes: 4000 replaced · 4001 left the room · 4003 not a member · 4009 call full · 1011 backend
unreachable or token rejected.

## Companion pets in the call
A player's paired AI companion (dog or cat, `docs/COMPANION.md`) is a call participant **exactly while its owner is in the call**:
the roster has one extra entry per such pet, after the people, so it joins and leaves with its owner with no extra message.
```
{ slot: 6+n, user: "<companion id>", kind: "pet", owner: "<owner username>", name: "Biscuit", petKind: "claude"|"chatgpt",
  inCall: true, mic: false, muted: false, deaf: false, hostMuted: false, speaking: false }
```
- Type: `VoiceRosterPet` / `VoiceRosterSlot` in `game/protocol.ts`. `kind` is absent (or `'user'`) on people, so older clients simply see an extra friend.
- `user` is the companion id (`pet_…`), never a username. Pets take slots `VOICE_PET_SLOT_BASE (6) + n`, outside the 6 audio slots, and have no socket:
  no frames are sent to or from them, and `hostmute` on a pet is refused ("No such friend").
- A listen-only owner (`inCall:false`) has no pet in the call. Pairing, re-pairing (a new id / name), unpairing and expiry while the owner is in the call push a new roster
  at once (`voicePetsChanged`, called from the companion hub's `refresh`; the 2 s sweep backs it up). The owner leaving the call, disconnecting or leaving the room removes the pet.
- What the pet says is not on this socket: it is `companion:act chat` on `/ws` (MCP `send_chat`), shown by clients as captions (plain text, 160 chars) and,
  if the listener switched it on, read aloud with the browser's SpeechSynthesis. The server never makes audio for a pet.
- Test: `backend/scripts/voice-pet-e2e.ts`.

## Transcription (speech to text)
`POST /api/voice/transcribe[?lang=en|hi|hinglish][&for=pet][&ms=N]`, JWT, body = one short clip (`audio/webm`, `ogg`, `mp4` or `wav`; the container is sniffed, the
Content-Type is not trusted). The server sends it to the upstream `gpt-transcribe` model (`{OPENAI_BASE_URL}/audio/transcriptions`, multipart: `model`, `file`,
`response_format=json`, plus `language=en|hi` or a Roman-script prompt for Hinglish). The key and base URL live in the backend env only: never sent to a client, never logged; clips
are never stored. The browser's pet TTS is separate (SpeechSynthesis); the upstream `/audio/speech` is not used.
- Caller must be a member of a room (`403 not_member`). `for=pet` puts the text in the caller's **own** companion's inbox through `game/companionInbox.ts`
  (`deliverOwnerMessageToPet`, which calls `routeChat`), so it behaves like a typed "@Name …" line: rate limit, instant commands ("come"), the `owner_message` stream event, `companion:act inbox`
  and later the `heard` read receipt. Nobody can address someone else's pet this way.
- Limits: body at most **1.5 MB** (`413 too_large`, also enforced while streaming a chunked body); duration at most **20 s** (`422 too_long`): exact from a wav header, from `ms` if declared, and
  compressed clips are also capped at 320 KB (128 kbit/s x 20 s). Per user: one clip in flight (`429 busy`), 1 clip per 2 s (`429 too_fast`), 20 per minute (`429 too_many`); each 429 has `Retry-After`
  and `retryAfter` (seconds). Env knobs for tests: `TRANSCRIBE_GAP_MS`, `TRANSCRIBE_PER_MIN`, `TRANSCRIBE_TIMEOUT_MS` (default 20000).
- Answers: `200 {ok, text}` (text is plain, whitespace-normalised, at most 300 chars; with `for=pet` also `pet:{id,name,heard:true}` or `pet:null, petError:'no_pet'|'busy'|'no_room'`);
  `200 {ok, text:'', empty:true}` when nothing intelligible was said (nothing is delivered); `400 bad_audio`, `415 unsupported`, `422 unreadable` (upstream rejected the audio);
  `429 upstream_busy` (upstream 429, with its Retry-After capped to 30 s); `503 ai_unavailable` (upstream 5xx, timeout, garbage or key problem, `Retry-After: 5`); `503 ai_off` (no key configured, `Retry-After: 30`).
- Not built: live captions of what other friends say. That needs every speaker's client to send clips whenever someone wants captions; it is left out to keep cost and privacy simple.

## The call UI (front end)
The call lives in **one place per screen**, the component `RoomCall` (`components/game/voice/RoomCall.tsx`): who is here, mute-for-me, the pet, captions, my join / mute / deafen / leave, the mic options.
- With a mouse (desktop, tablet with a mouse, laptop): docked in the Party panel (top-left, `hud-z-party`), under the friends list. In the lobby it sits in the hearth card.
- On touch (phones held sideways, touch tablets): the chevron of the Talk button in the thumb cluster (`VoiceButton`, bottom-right) opens it as a popover. The Actions bar stays free: it holds only the "Talk together?" invite chip (`JoinCallPrompt`, which disappears once you are in the call or tap "not now").
- Mic gestures are the same everywhere (`MicButton.tsx`): tap = join / mute, hold = push-to-talk (also the **V** key). The Menu's Sound tab only holds settings (mic picker, talk mode, Village whisper), no join or leave.
- Tiles: a portrait per friend (speaking ring, mic badge) and, right after its owner, the pet (paw badge, glow while it speaks, thinking dots from its state). Every tile except your own has a **mute for me** button
  (speaker icon, `aria-pressed`, tooltip). It is local only: nothing is sent, the roster does not change. It sets the speaker's gain node to 0 (and back) at once, applies to people who join later and to
  their voice notes (a muted note keeps its bubble but cannot be played; one already playing falls silent), and for a pet it stops its read-aloud (the captions stay, dimmed). It is kept in
  `sessionStorage` per signed-in user (`frostbound.voice.hush.<username>`; key = username, or `pet:<owner>`), so it survives a reload but not a new browser session.
- Pet captions: `lib/voice/pet.ts` listens for `companion:act chat` of a pet that is in the roster, shows at most two latest lines (plain text, capped 160 chars, fading after 6-16 s; a translation into your language swaps in
  when it arrives). "Read pet replies aloud" (per listener, off by default, saved with the other voice prefs) speaks them with SpeechSynthesis: voice language = Hindi for Devanagari text, otherwise en-US, or en-IN when your UI
  is Hindi or Hinglish; no Hindi voice installed means silence, never a mangled English reading; dog = low pitch, cat = high. Only for someone who is in the call and not deafened.
- Talk to your pet: on **your own** pet's tile, a mic button, hold to speak (up to 15 s, at least 0.45 s). The clip goes to `POST /api/voice/transcribe?for=pet`; the tile shows what it heard as plain text, then "heard you" when the
  agent's read receipt arrives. Nothing is recorded unless the button is held.

## Slots
There are at most 6 audio slots per room, 0–5 (companion pets sit above them, see above). A socket gets the lowest free slot when it connects (listen-only sockets
get one too, which is fine because rooms have at most 6 members), and the slot is freed when the socket closes.
A replacing socket inherits the slot.

## Measured
Run with `cd backend && bun scripts/latency-e2e.ts [voice|chat|all]`. It boots throwaway backends on random ports with temp DBs
(never :4000) and prints no keys. Numbers are from this VM (loopback, so they show server cost only; add the network RTT in production).

**Voice relay (`/voice`, direct to the backend, 200-byte frames at 50/s, AI off)**
| scenario | result |
|---|---|
| join call (connect to first roster) | 2 clients: 3-5 ms. 26 clients connecting at once: p50 17 ms, p95 21 ms |
| frame relay, 2 clients, 200 frames | p50 0.5 ms, p95 2.1 ms, max 5 ms, 200/200 delivered |
| frame relay, 26 clients (5 rooms of 6/6/6/6/2, all sending, 24,400 deliveries) | p50 2.4 ms, p95 5.0 ms, max 12.6 ms, 100% delivered, backend CPU about 9% |
| voice note (`vnote`, 32 kB) over `/ws`, 2 clients | 1-5 ms |
| 26 voice notes sent at the same moment (148 deliveries) | p50 27 ms, p95 34 ms, max 34 ms |

The relay needed no fixes: p95 is far under the 100 ms target. The vnote burst cost is the JSON stringify and the base64 copy
per clip, linear in the clip size and room size, and still about 34 ms in the worst case.

**Live chat translation (real model, 3 language pairs)**
| scenario | result |
|---|---|
| original chat line delivery | unchanged by translation: it goes out first. With the model unreachable: p50 9 ms, p95 21 ms |
| send to `chat:tr`, en to hi (model call, cache miss) | 0.4-2.5 s depending on model load (p50 0.4 s in one run, 1.6 s in another); this is model time, not backend time |
| hi to hinglish, hinglish to en | p50 1.2-1.5 s, p95 about 2.2 s; names, emoji and Roman-only Hinglish preserved |
| cache hit (same text again) | 1.5-5 ms, no model call |
| ordering | originals always arrive in send order; every `chat:tr` arrives after its original; `chat:tr` of sequential lines arrived in send order in these runs (not guaranteed when two calls overlap, clients match by `id`) |
| rate limit (one player, 18 lines at about 0.9 line/s) | 12/18 translated (bucket 8 burst + 12/min); the rest show only the original, no error sent |
| AI down (key set, endpoint dead) | no `chat:tr`, originals delivered, sockets and `/api/health` fine, no unhandled errors in the server log |
