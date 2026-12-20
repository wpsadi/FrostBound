# Solve integrity — a station is only ever solved by a genuine solve

User bug: *"games and tasks are getting marked solved even though the player did not solve them."*
The backend is the only authority. Everything below is enforced in `backend/src/game/rooms.ts` (`submitActivity`,
`patchShared`, `hint`), `backend/src/game/play/*` (hands-on verification) and `backend/src/ai/judges.ts`
(AI judges fail closed). Proof: `backend/scripts/solve-integrity-e2e.ts` (throwaway backends).

## The one place a station becomes `done`

`rooms.ts` `submitActivity` is the **only** code that sets `activities[id].status = 'done'` (grep: one hit). Its
callers: `ws.ts` `act:submit` (a person) and `companion.ts` `submitAnswer` (the AI pet, `opts.as`). Nothing else —
chat, NPC replies, voice, the companion event stream, consequences, frolic, hints/Oracle, bonfire bell, vote, host
advance, reroll, storybook — writes or reads a solved flag. Day-advance only writes `'failed'` for unsolved stations.

## False-solve paths found and fixed

| # | Where (old line) | What happened | Fix |
|---|---|---|---|
| 1 | `rooms.ts` ~1269-1279 (pity branch) | **After 4 wrong tries any text / hands-on station was auto-solved** ("The Snow Oracle takes pity and nudges the last piece into place"); sketch / pitch auto-passed from the 3rd try ("judges are charmed by your persistence"). Pet wrong answers and even bare `success:false` reports fed this counter. | Removed entirely. No code path turns failures into success. |
| 2 | `rooms.ts` ~1163 (`VALIDATION==='client'`) | **8 hands-on kinds (sequence rhythm hidden match catch dig route maze) were solved by `payload.success === true`** — a spoofed WS message `{t:'act:submit',activityId,success:true}` solved any of them instantly; `score` also trusted. | Win is replayed server-side from the room's own shared puzzle state against the board regenerated from the activity id (`game/play/verify.ts`), plus server-clock minimum play time. A bare `success:true` never completes anything. |
| 3 | `ai/judges.ts` fallbacks | **Sketch judge fallback was `pass:true`** (AI off, timeout, garbled reply → any PNG passed); pitch fallback passed any text ≥ 5 words. | Fail closed: verdict `unavailable` → "the judges are away, try again" (no attempt counted, no penalty, not solved). Prompts tightened (blank / unrelated / gibberish must fail). `FB_TEST_JUDGE=1` (test backends only) restores a deterministic stand-in so suites can run without a model. |
| 4 | `rooms.ts` `case 'fib'`/`'count'` (`Number(ans)`) | `Number(null)`, `Number('')`, `Number([])`, `Number(false)` are `0`: an **empty / junk payload picked suspect #0**, which solves the station whenever suspect 0 is the liar (count likewise for 0). Also counted as an attempt. | `payloadProblem()` runs before anything is counted: strict per-kind shape (string / integer-in-range / right-length array / `{image}`), otherwise refused with a friendly message, **no attempt, no penalty**. |
| 5 | `rooms.ts` `case 'mix'` | An empty ingredient list "matched" a recipe with no correct ingredient (all shipped tales have ≥1, a custom tale might not). | `chosen.size > 0 && correct.size > 0` guard. |
| 6 | `rooms.ts` `patchShared` | Any member could write **any key** into a station's shared state, including `pos:<other>`, `found:x = <other>`, `cell:i {by:<other>}`, counters of any size — the collaborative state was forgeable (and, once it is evidence, must not be). | `sanitizePatch()`: keys carrying a username are writable only by that user; credit values (`found:/pair:/flag:/rotby:` value, `{by}` objects) must name the writer; per-kind rules (counters move one step / ≤ 8 catches per second, tiles turn one quarter, melody notes append-only and in order, attempt counters +1, positions bounded, `_*` keys server-only). Writes to a solved station are ignored. |
| 7 | `rooms.ts` `submitActivity` | Attempts were counted for malformed junk (feeding the "try every station" gate and #1). | Moved shape checks before `attempts += 1`. |
| 8 | `rooms.ts` `submitActivity` | Station already `failed` (day skipped) was only protected by the day/phase check. | Explicit `status !== 'open'` refusal; membership re-checked; pet (`opts.as`) can never take the hands-on branch. |
| 9 | `rooms.ts` `hint` / `ai/judges.ts activityHint` | The AI Oracle receives the secret data; a leak in levels 1-3 would hand over the answer. | `scrubHint()` swaps any hint that contains the answer / plaintext / liar / order for the tale's own written hint. New **last reveal**: after 3 whispers *and* 4 honest misses the 4th whisper (`-2` meter as always) spells out what to type/pick (deterministic, no AI) — so a station can never become impossible, but the friends still have to give the answer themselves. A hint is plain text; it never submits anything. |
| 10 | `rooms.ts` pitch | A pitch of one repeated word ("cocoa cocoa …") passed the min-word rule and relied on the judge. | Min-word **and** minimum word variety (≥ 60 % of `minWords` distinct) before the judge is even asked; judge prompt requires genuine engagement with the prompt. |
| 11 | `rooms.ts` hands-on failure reports | `{success:false}` by anyone (even outside the station) cost the team −4 meter and counted an attempt. | Only from a player inside the station, at most one per 4 s per player/station. |

## Audit table — every path and verdict

| Path | Verdict |
|---|---|
| open / close / re-open a station (`act:enter` / `act:leave`) | Safe. Sets presence and the server's `opened` stamp only. |
| idle / timeouts | Safe. No timer solves or fails a station. |
| host advance with unsolved stations | By design allowed after every station was tried once; they become `failed` — **never `done`**, no tokens/meter, late (even correct) answers are refused after the day closes. |
| bonfire bell (majority advance) | Same guard as host advance (`advanceBlocked`). |
| `reroll`, `again`, lobby flows | Only before the game starts / new room. |
| `act:submit` wrong phase / locked (future day) / other room's id / non-member | `submitActivity` checks status, phase, `day === s.day`, membership; the WS only ever acts on the socket's own room (`ws.ts`), and the upgrade refuses non-members. |
| double submit / submit after done | Sync kinds are atomic; AI kinds re-check `done` after the await; repeat submits change neither tokens, meter, time nor credit. |
| AI pet / MCP `submit_answer` | Hands-on and drawing stations refused in `companion.ts`; and `submitActivity` refuses any `opts.as` on a hands-on kind as a second lock. Text stations: only a correct answer solves (wrong ×5 leave it open); pitch needs a real judge pass. |
| pet / chat / voice / event stream / NPC chat / consequences / frolic | Never call `submitActivity` (grep). A chat line cannot complete anything. |
| hints ("Hint for all" shared `hint:true`, Oracle HTTP + MCP) | Display only. Oracle capped at 3 whispers + the one reveal; never submits. |
| paper-mode vs 3D engines | Same shared keys, same server verification. `useWinFallback` (leader auto-submits when the shared state shows a win) is now harmless: the server re-checks the state. |
| client `score` | Cosmetic; the stored score is computed by the server (bounded). |
| cooperative stations | The solve criterion never depended on "N players acted": text stations validate the answer key (any member may type it); hands-on stations validate the shared state; turn-taking tables of ≥ 3 (sequence) additionally require every note to come from its turn-holder; rhythm and maze verify the **submitter's own** run (a friend cannot cash in someone else's). Impersonation (`pos:<other>`, `by:<other>`) is dropped at write time. |
| "Fresh attempt" / Try again / retry | Attempt counters are server-checked (+1 at a time) and verification only reads the *current* attempt. A reset is never a solve. |

## Hands-on verification (`backend/src/game/play/`)

`boards.ts` / `rng.ts` are byte-compatible server copies of `frontend/components/games/lib/*` (the boards are
generated from the activity id on both sides). `verify.ts verifyWin()` accepts a win only if **all** hold:

* the station was opened (server stamp `shared[id]._srv.opened`; rhythm/maze use the submitter's own entry time);
* server clock since opening ≥ a human minimum per kind (hidden ≈ 0.5 s per item, route/dig 1.5 s, match 0.5 s per
  pair, catch 0.1 s per target, rhythm = the song's length, sequence 0.35 s per note, maze path/12 blocks per s),
  scaled by `FB_PLAY_SCALE` (tests only; prod = 1);
* the shared state proves the real condition:
  * **hidden** — ≥ `required` distinct `found:<item>` credited to real members;
  * **route** — the regenerated board, with the shared tile rotations, connects entry to exit (and at least one tile was turned);
  * **dig** — the regenerated board's treasure cell dug in the current attempt with < 3 collapses;
  * **match** — every `pair:<attempt>:<k>` matched, moves ≥ pairs and within the budget;
  * **catch** — team sum of `catch:<member>` ≥ target (counters are rate-limited at write time);
  * **rhythm** — the submitter's `rhythm:<me>.hits` ≥ `required` (≤ beats);
  * **sequence** — every note of the current attempt present, in order, equal to the melody regenerated from the seed (pad count derived from room size), and by its turn-holder in collaborative mode;
  * **spell** (museum statue, see below) — the incantation regenerated from `<id>:spell:<attempt>:<opened-at>`, every rune cast present in order, by a real member, drawn true when a stroke is attached, and fewer than 3 fizzles;
  * **maze** — the submitter's last position is at the regenerated maze's goal and the server-measured walked distance (hops capped at walking pace) is ≥ half the shortest path.

Residual risk (documented, accepted): rhythm hit counts and catch counts cannot be replayed (the beatmap/fall timing
is local to the browser). They are bounded by authorship (only your own key), per-write rate limits, a hits ≤ beats
cap and the server-clock minimum time — a hand-crafted client can still fake those two kinds if it plays by those
bounds; a bare/forged `won` flag cannot. Quiz/fib brute-forcing by many wrong guesses stays possible (each wrong
guess costs −4 meter; socket rate limit 1/s) — it is a real answer, not a false solve.

## Protocol / compatibility

No protocol change. `act:submit {success, score}` is still sent by the engines; `success:true` is now a *claim* the
server checks against the shared state they already maintain (`act:shared`). Refusals use the existing
`act:result {ok:false, meterDelta:0, message}`. `shared[id]._srv` (opened-at, walked distance, counter times) is
server-owned and travels harmlessly in `act:shared` state. New env (test backends only): `FB_TEST_JUDGE=1`,
`FB_PLAY_SCALE=<float>`.

## Tests

`cd backend && bun scripts/solve-integrity-e2e.ts` — boots a STRICT backend (prod behaviour) and a LENIENT one
(stand-in judge) on random ports/temp DBs. For a tale/day cover of all 17 kinds it checks: intro-phase submits, future-day
station, outsider socket, open/close/re-open, idle, five garbage payloads per station (counted 0), 5 wrong + 3 repeated
wrong, 5 hints incl. the reveal, pet wrong answers (×5) and hands-on attempts, bare/spoofed/`won`/string/number
`success`, forged shared patches, fresh-attempt resets, half-played "wins", friend cashing in someone's rhythm/maze run,
too-quick wins (`quickRoom`), judges-away fail-closed (sketch/pitch), padded / short / blank sketch+pitch, day skip
(`failed`, nothing awarded, late answers refused) — and then only the genuine solve completes it, exactly once, with the
right solver credited. Existing suites (`e2e`, `collab`, `consequences`, `companion*`, `stress`) now *play* hands-on
stations through `scripts/lib/handson.ts` instead of sending a bare `success:true`.

## Human-pace proof: a legit player is never refused

`cd backend && bun scripts/handson-human-e2e.ts` — one throwaway production-strict backend (no `FB_PLAY_SCALE`, no
`FB_TEST_JUDGE`), and for every hands-on kind the exact `act:enter` / `act:shared` / `act:submit` stream of the real 3D
and paper clients (per-player counters, peeks, tile quarter-turns, 5 Hz maze positions or one patch per paper step, ...):
near-min (min x 1.1 + 0.1 s), 1.3x, 1.5x and 2.5x pace; two players with the friend pushing 60 % and the late finisher
reporting; a win claimed at 60 % of the minimum is refused with a friendly message (never silent, no attempt counted)
and the retry after the minimum is accepted once; reconnect mid-game (hidden, match, maze) keeps state; a lost rhythm
round followed by a win. 260 checks, all green.

### Minimum play time, server clock from "station opened" (rhythm/maze: from the player's own entry)

| kind | minimum (s) | typical shipped value | why it is safe |
|---|---|---|---|
| hidden | max(2.5, 0.5 x required) | 2.5 - 4 | 0.5 s per find is faster than aiming at and clicking a hidden thing |
| route | 1.5 | 1.5 | a one-turn board can be solved in a second or two; nothing faster |
| dig | 1.5 | 1.5 | a lucky first dig on the treasure |
| match | max(2.5, 0.5 x pairs) | 2.5 - 4 | the client needs ~0.35 s lock per matched pair + two clicks |
| catch | max(3, 0.1 x target) | 3 | 10 catches/s; the game spawns about 1-2.6 items/s per player |
| rhythm | (4 + 0.5 x (beats-1)) x beat x 0.9 | 4.4 - 6.8 | the client's own count-in + shortest chart is always longer (+1.5 s lead-in/tail) |
| sequence | max(5, 0.35 x presses) | 5 - 12 | the client replays the melody before every round (>= 1.15 s + notes x 0.3 s) |
| maze | max(3, path / 12 blocks per s) | 4.7 - 13 | walking is 3.3 blocks/s (3D), 8.3 blocks/s (paper, 120 ms/step) |

Loosened in this change (were stricter than a fast, skilled or lucky human): hidden 0.8 -> 0.5 s per item (min 3 -> 2.5 s),
route / dig 2.5 -> 1.5 s, match 0.8 -> 0.5 s per pair (min 3 -> 2.5 s). Everything else was already at or below ~40 % of a
comfortable run. Still rejected: any win claimed before the minimum (instant / scripted), a win whose state is not on
the board, a rhythm/maze run that is not the submitter's own, maze hops faster than 6 blocks/s + 1 per patch.

Refusal wording (server): "Wow, that was quick! The village needs about N more seconds to see it - your board is safe,
just check again in a moment." The client never swallows it (next section).

### Client behaviour on a refusal / no answer (front-end `ActivityOverlay`)

* `act:result {ok:false}` for a win claim -> a note with the server's message, a hint that progress is kept, and a
  **Check again** button (re-sends the same claim; the board is not remounted, state untouched). i18n en/hi/hinglish:
  `activity.checkAgain`, `activity.refusedHint`, `activity.noReply`.
* No verdict within **10 s** -> the "checking" spinner is dropped, a message ("the village is quiet ... your board is
  safe") is shown with the same button (was: 30 s silent timeout).
* An engine that sits on "waiting for the verdict" for 4 s (a friend should have reported the win) shows a
  **Check again** button too (`fb:recheck-win` -> the overlay sends `act:submit success:true`, the server re-verifies).
* Other refusal causes (wrong answer, junk) keep the old "Fresh attempt" button.

## The museum statue spell (`spell`, hands-on)

Skin, not data: `game/play/museum.ts applyMuseumSpells()` runs when a stock tale is loaded (`ways.ts`). For every
museum-themed day (place/title names a museum, gallery, statue, sculpture, plinth, exhibit, wax figure; or a museum
tale's `hall`-zone days) exactly one hands-on station (preference hidden, match, sequence, route, dig, catch, maze,
rhythm) becomes `kind:'spell'` with a hashed statue (lion/owl/queen/deer) and 3-5 runes. Id, story, reward and slot
are unchanged, so **no re-upload of the way JSON to S3 is needed**. Idempotent and deterministic. Custom tales are untouched.

Server rules (`play/runes.ts`, `play/verify.ts`):
* the incantation (distinct runes of 6) is seeded from station id + attempt + the room's own `_srv.opened` stamp;
* `spell:c:<attempt>:<i> = {n, by, g?}`: append-only, in order, `n` must equal the target, `by` the writer, ≥ 450 ms after the previous cast (server clock), a drawn stroke `g` (<= 64 integer points) must match rune `n` (resampled, unit-box, mean distance <= 0.23 and closer than to every other rune), stored canonically; nulls never delete;
* `spell:fz:<attempt>:<me>`: own fizzle counter, +1 at a time; 3 fizzles in the attempt collapse it (casts dropped, claim refused) and a fresh attempt (+1, new runes) is needed;
* win = all casts valid + server min time max(4 s, 1.2 s x runes) from opening + attempt not collapsed; solver = the submitter, credit once.
Residual risk (accepted, like rhythm): fizzle reports are client-reported and the paper/keyboard fallback casts without a stroke.
Tests: `solve-integrity-e2e` (spell skin applied to the loaded ways: full negative set in `spellExtras`, plus all generic hands-on checks) and `handson-human-e2e` (3D strokes, paper taps, near-min / refusal / coop paces).
