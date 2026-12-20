# Frostbound — living backlog (ordered by player impact)

Legend: [x] done & verified · [~] in progress · [ ] todo

## Now — current asks (re-prioritised 2026-12-20 by the user: story first, 2D world instead of 3D)
- [x] Same-origin WebSocket gateway (:3000 serves pages + /api + /ws) — fixes "stuck on lantern light" behind https mappings
- [x] Never hang on connect: 6 s timeout → styled error, Retry / Back to lobby, reconnect banner, kicked → lobby
- [x] Solo play to the finale: persistence rule, looser submit limit; solo e2e passes ways 5/37/52/88
- [x] Backend: random tale by default, host reroll, lobby ready-ups; e2e covers ready + reroll
- [x] Audio diet: 17.4 MB → 6.0 MB, gesture-gated lazy streaming
- [x] Mini-game engines code-split (three.js only loads when a station opens)
- [x] P0 STORY: schema fields (premise, cast, npc.bio/wants, role.storyRole, day.recap/goal, activity.why) [x]; filled all 100 ways via AI + name audit (100/100 valid); opening sequence, cast intro, role cards, name hover cards, Who's who, daily "Previously…" + goal [agent B]
- [x] P1 2D TOP-DOWN WORLD (PixiJS) mounted in GameClient; adaptive quality guard (res → 0.75, then drop fog/aurora)
- [ ] Drop three/R3F from the game route (only lazy mini-game engines still import it)
- [x] P2 crafted non-metallic UI + jingle-bell sound control + icon audit [agent E]; mini-game chrome [agent G]
- [x] Lobby without picker → snow-globe reveal → room; 2D papercut login/lobby scene (no three.js); room lobby living scene with ready lanterns + reroll [agent F]
- [~] Integrate + typecheck + e2e (duo + solo) + screenshots (both themes, 3 viewports) → ship matched batch (story first)
- [ ] Perf after numbers vs baseline (login→lobby 12.5 s, card select 2–5 s, room HUD 11.6 s, 9 MB)
- [ ] Remove three/R3F deps once nothing imports them on the game route; keep only one .next build (disk!)
- (dropped by user: 360° 3D camera work — superseded by the 2D world)

## Wave 3 (in progress, 7 agents, 2026-12-20)
- [~] Mobile landscape: rotate screen, fullscreen + orientation lock, manifest, safe areas, compact HUD, chat drawer, joystick + action buttons
- [~] Perf: click→globe <100 ms, room→book <1.5 s (defer Pixi init until opening done + idle)
- [~] Village life: chunked baking, wandering NPCs, critters, footprints, evening light, snowball splats
- [~] Mini-game juice + landscape fit + touch
- [~] Story QA + data fixes (un-introduced names, spoilers, stock phrasing)
- [~] Live QA verifier → qa/QA-REPORT.md
- [~] Synth sound life: footsteps, NPC voice blips by species, cheers, spatial ambience
- [x] Species portraits + sprites (13 species, 102 animal NPCs); login prefetch-redirect P0; mirrored backdrop blur removed; Today drawer; spawn framing

## Found in integration QA
- [ ] Software-GL compositing is very slow (headless SwiftShader: login 0.3 fps with snow canvas, 32 fps without). Snowfall now gives up animating on slow devices; consider CSS-only snow
- [ ] Mobile: virtual joystick for the 2D world; check room lobby + HUD on 390px
- [ ] Story opening card can run off the bottom on 800px-high screens — scrolls, but could be paged tighter

## Next — delight (BE MORE CREATIVE)
- [ ] Day–night & weather per day ambience (snowstorm, clear stars, fog for spooky)
- [ ] NPC life: idle wandering, looking at players, reactions to snowballs
- [ ] Snowball fight mini-mode with score + splat decals
- [ ] Photo mode (hide HUD, free camera, frame + download)
- [ ] Achievements / keepsake ornaments for the finale tree
- [ ] More emotes + emote wheel; sit on benches; warm hands at bonfire
- [ ] Mobile controls: virtual joystick + action buttons
- [~] shipped, awaiting live check: keyboard-only tabbed Menu (focus trap, roving tab arrows + Home/End, Esc returns focus to Menu button), coach tour pauses under modals. Still open: reduced-motion + high-contrast option audit
- [ ] More sound: footsteps by surface, crowd cheers, NPC voice blips

## Done log
- 2026-12-20: gateway, connect UX, solo play, random tale + reroll + ready (backend), audio diet

## Batch 6 (in progress, 2026-12-20)
- [x] Fresh-tale picker (talePicker.ts): no repeats per user, avoid last 20 server-wide, alternate cosy/spooky
- [x] Reveal trimmed to ~2.25s fixed; fresh room opens WS in parallel with /auth/me. Target: click → book < 3s (measure from the click)
- [x] 26-player stress fixes (host migration, stuck votes, presence, patch diffing, rate limits)
- [x] Puzzle audit of all 100 ways (~1,480 fixes, no answers in winText)
- [x] Lobby round 2 (tale cards, Continue your tale, wardrobe), 42 dead files removed
- [x] Social presence (friend ribbons, cheers, member cards, garland milestones)
- [x] Weather per day, snow-only footprints, photo mode (mounted)
- [ ] In flight: plot restructures (5 ways), bonfire ceremony, onboarding guide, shared decorating, mini-game phone pass, NPC conversation magic
- [ ] Hide net.ts solve toast for other players' solves (decor agent)

## Batch 6 shipped (2026-12-20). Batch 7 in progress
- [ ] P0 (peer live QA): waiting-room overlap at 1680x943, tofu seat glyphs, low-contrast title, 3.3s Start-click block → agents running
- [ ] In-game HUD zone map, no overlaps at 7 sizes → agent running
- [x] Public storybook endpoint + proxy/invite wiring (not live yet)
- [x] Finale village spectacle; finale veil lightened
- Wave 7 review (qa/wave7-review.md):
  - [ ] #1 finished-tale trap + "another tale, same friends" → agent
  - [ ] #2/#9/#10/#14 quick wins → agent
  - [ ] #4/#5/#6/#13 majority bonfire bell, persistent narration, late-joiner catch-up → agent
  - [ ] #3 votes with consequences (villager opinions, tomorrow changes)
  - [ ] #7 pin villager replies to the clue board / overheard bubbles
  - [ ] #8 Trickster with real tells, hidden tally, in-world unmask
  - [ ] #11 station work visible from the village (avatars on the ring, progress lantern, call for help)
  - [~] #12 solo companion villager: shipped (lobby/day-1 nudge, Menu row, pairing dialog), awaiting live check
  - [ ] #15 2D fallbacks for the logic mini-games when WebGL is missing
  - [ ] Check: a chronicle share link after login lands on the storybook, not the room
- [ ] Apply after the perf agent releases LobbyScreen.tsx: pass `nextRoom: snap.nextRoom ?? null` into setResume (~line 106), and show a 409 on the globe instead of navigating (~line 176)
- [~] shipped, awaiting live check: mounted VoiceButton (PhaseBar/Joystick), RoomCallStrip (Hud), JoinCallPrompt (GameClient), HowToBoard (Help panel), CompanionMenuItem (Menu › Help), LanguagePicker (login/lobby), CompanionNudge lobby+day1. Still open: VoiceSettings in menu tab check, ChatBox chatText/TranslatedTag integration, qa/i18n-todo.md conversions
- In flight: multi-language (3 agents), voice (2), AI companion (3), paper-mode games, votes with consequences + fair Trickster

## After batch 8 (2026-12-20) — what is left and known issues

Shipped in batch 8: cache headers (/audio 7d + SWR), quiet music + ducking + 4-slider mixer, voice (room call, chat-header join, mixer), station-modal overflow fix, camera zoom, call-toast/typo/lobby-backdrop fixes, flicker/auth, logout cookies.

**Known issues**
- ~~P0 haze~~ RESOLVED (build EdZagLI…, verified on a real GPU): ROOT CAUSE = an additive-blend ('add') sprite (Wick's lantern glow, cat eye-glows) inside the y-sorted actors layer. On real GPUs it breaks the batch/blend state, so every actor drawn after it renders as a flat white silhouette. Headless SwiftShader hides it, so ALWAYS verify rendering on a real GPU (BrowserOS neo). Rule: no 'add'/'screen' blend inside L.actors; glows go in L.lights. `?w2d=1` exposes window.__w2d for stage inspection. Stopgaps still in place and can be re-evaluated: legacy render default, grade layers off (`?w2dGrade=1`), no MSAA on baked props. Old notes: the sharpness-pass render (crisp, nearest scaling, DOM name tags) turns baked props into white silhouettes. Batch 8 defaults to the legacy render (`isLegacyGfx()` in `world2d/gfx.ts`; opt in with `?w2dCrisp=1`). Root cause not found (not fog/grade; the baked textures read back correctly via extract but sample white). Suspects: the baked-texture/MSAA/batching path and the HERO_BUDGET first-bake path in `art.ts`/`engine.ts`. Bisect with the batch-7 snapshot (qa/snapshots/src-batch7-pre.tgz) and the batch-8 snapshot. Names are blurry again in legacy mode until this is fixed.
- P1 village load: on entering a room the canvas shows only the pale placeholder for ~20–25 s on a slow box. Needs a themed loader (snow globe/lantern + progress bar) ABOVE the HUD; check whether textures are fetched serially or the 6-file atlas is too big.
- P1 click → book still ~5 s on live (target < 3 s).
- P2 "Talk together?" toast can still sit over the play area; keep it once, never in a cinematic.
- Voice notes: recording + relay work, the bubble in the chat is unverified; Safari/Firefox/Android/iOS and permission-denied cards untested; whisper attenuation unconfirmed.
- Station modal overflow fix (ActivityOverlay) is CSS-only and untested in a browser (hint banner capped, play area scrolls).

**Built but NOT mounted (needs browser verification, then mount)**
- New tabbed Menu: `components/game/hud/menu/*` (swap `HudMenu.tsx` to `export { GameMenu as HudMenu } from './menu/GameMenu'`, rename `.hud-gmenu` → `.hud-menu`; verify with qa/menushots.mjs).
- Companion UI: CompanionLayer, CompanionMenuItem, CompanionNudge (lobby/day1), pet card, `/companion` page strings; remove nothing, add the mounts back in `GameClient.tsx` (CompanionLayer, Day1Nudge), `RoomLobby.tsx` (CompanionNudge), and the Menu item. Pet sprites in the village are live.
- Login page hero animation: `components/app/login/*` (unimported). Wiring notes: LoginScreen takes `spooky` + a charge/dive phase; proxy.ts sets an `x-fb-mood` header (spooky 1 in 4); layout reads it for data-theme.
- Paper-mode (2D) fallbacks for 13 station games: registered, never seen in a browser.
- Villager buddy (solo), votes with consequences/Trickster, station collaboration visuals: server tests pass; front-end visuals unverified in a browser.
- Hindi/Hinglish: UI dictionary 1313 keys; tale translation cached per way (only way 1 pre-translated); HowToBoard, daily recap/notes, decor labels and guide labels still English.

**Ops**
- Heavy-process serialization: qa/heavy.sh (tsc/eslint/build, coalesces tsc), qa/launch.mjs (single Chromium), priority claim in /tmp/heavy.priority, qa/reaper.sh. Do NOT run qa/cap.sh (it killed legitimate runs).
- QA scripts live in qa (smoke.mjs, voice.mjs, village-render.mjs, flicker.mjs, logout.mjs, timing.mjs); smoke has never completed past D3 on a target.


### Priority order for the next session (after the haze fix)
1. Menu redo: the user wants the tabbed Menu (new files exist in `hud/menu/`, unmounted). Mount and verify at 1680x943 and phone sizes.
2. Companion UI mounts (pets, nudges, Menu item).
3. Login page hero animation (`components/app/login/*`).
4. "Talk together?" toast overlapping the play area.
5. Crisp DOM name tags / sharper names on the default render (re-enable the crisp path now that the haze cause is known: re-test `?w2dCrisp=1` on a real GPU with the actors-layer glows fixed; it may never have been the culprit).
6. Village load time ~25-30 s (first-bake cost, HERO_BUDGET path, 6-file atlas).
7. Hindi/Hinglish fit check across the UI.

## Verified live in neo (real GPU, 1680x943) — builds Efub2RDjiejYjSFSepfsC (2026-12-20)
- [x] Tabbed menu (5 tabs, ✕, backdrop, My ornaments row, Sign out); Help → full-size "Bring an AI companion" row
- [x] Companion dialog: no horizontal overflow (scrollWidth == clientWidth), Copy buttons inside, code masked
- [x] Pet via a real MCP client: pair → get_game_state / walk_to_station / open_station / send_chat / submit_answer; Party panel status, Today panel line, station-modal banner with reasoning, "tried" card; hands-on stations correctly refused for the pet
- [x] Lobby companion nudge mounted; "Talk together?" chip lives in the Actions bar (never over the village)
- [x] Clue board label clear of the Party panel; crisp DOM name tags; snow chip centred above the bar
- [x] sitemap.xml, robots.txt, manifest, icon set, twitter/og image: all 200 with correct types and long icon cache
- [ ] Still to check by eye: emote wheel (hold G), sit (B) / warm hands (H), Snowball Frolic round, My ornaments panel + finale tree, paper-mode games (rhythm/dig/maze/catch), phone landscape joystick, Hindi/Hinglish fit, loader timing cold vs warm, two-browser call

## Voice round 2 (user request, 2026-12-20)
- [ ] Pet (dog/cat companion) is a call participant: tile/avatar + name, speaking/thinking indicator, visible to everyone, replies as captions (+ optional TTS), joins/leaves with its owner's call state
- [ ] Per-person LOCAL mute (any participant incl. late joiners and the pet): clear muted icon, one-tap toggle, persists for the session, never mutes for others
- [ ] ONE call UI location (currently top-left Party panel AND chat bar): pick best for desktop / phone landscape / portrait; remove the other cleanly (no dead code, no gaps); join/leave/mute work from the single place
- [ ] Verify: typecheck + e2e, then real-GPU two-browser call (mute, pet in call, single location, phone landscape 844x390)

## Verified live — build NBBSL8kN9MXkshArKw4Sh (2026-12-20)
- [x] False-solve bug fixed server-side (pity solves removed, hands-on wins verified by server replay, AI judges fail closed, shared-state writes policed); solve-integrity-e2e 268/268; real browser: cipher stayed `open` after 5 wrong submits (server attempts=5), solved once with the correct answer (done, credit ok, Today 1/3)
- [x] Call UI in ONE place on desktop (Party panel: Join call + Call options); Actions bar has no call controls
- [x] Pet chat/stream tools live (14 MCP tools incl. check_messages, listen); /api/voice/transcribe requires auth
- [ ] NOT yet verified by me: a legit hands-on win in 3D and paper mode on every hands-on kind (sequence, rhythm, hidden, match, catch, dig, route, maze) now that the server replays wins; two-browser call (pet tile, per-person mute); phone landscape 844x390 call popover; real speech transcripts (en/hi/hinglish); `curl -N` SSE through :3000; emote wheel; Frolic round + giant; ornaments panel/finale; photo mode frames; weather sound; Hindi/Hinglish fit
