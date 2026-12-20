# Front-end JS weight per route (no `next build` run; measured from the existing `.next/` of build Efub2RDjiejYjSFSepfsC)

Method: union of `rootMainFiles` (build-manifest.json) and the `p0+"….js"` chunks listed in each
`.next/server/app/<route>/page_client-reference-manifest.js`, sizes via `stat` (raw bytes, not gzip).

## Before (raw JS, first-load chunks)
| route | chunks | raw KB |
|---|---|---|
| `/` (login) | 12 | 636 |
| `/lobby` | 15 | 739 |
| `/room/[code]` | 24 | 1167 |
| `/companion` | 10 | 612 |

Shared by every route: react-dom (208 KB), next client (161 KB), and **zod chunk (112 KB raw, ~32 KB gz)**.

## Findings
- Already lazy (not in any first load): pixi/World2D (908 KB + 367 KB chunks), three/R3F and `components/three/assets` (only imported by mini-game engines via `components/games/lazy.ts`), hi/hinglish dictionaries (`loadDict` dynamic import; server hands the active dict over in the RSC payload), Panels, PhotoMode, Finale, DailyLayer, Guide, DecorDock, Ceremony, CoachMarks. The en dictionary only ships client-side on `/room/[code]/chronicle` (`chronicle/model.ts`, `CoverCard.tsx`).
- zod reached every route only through the WebMCP tool registrars (`components/webmcp/*Tools.tsx`, `lib/webmcp.ts`; ~47 KB source) mounted from server pages. `lib/game/schema.ts` (also zod) is only imported by lazy chunks (DecorDock, world2d, games).
- Companion pairing dialog + pet card (`CompanionDialog`, `CompanionCard`, ~19 KB source plus bits/dict keys) were statically imported by `companion/index.tsx`, so they loaded with the room HUD even though they only render on click.

## Changes
- `components/webmcp/Lazy.tsx` (new): `dynamic(..., { ssr:false })` wrappers for LoginTools, LobbyTools, RoomLobbyTools, GameTools. `app/(game)/page.tsx`, `lobby/page.tsx`, `room/[code]/page.tsx` import from it. Behaviour unchanged (tools register slightly later, after hydration).
- `components/game/companion/index.tsx`: CompanionDialog / CompanionCard are `dynamic()` and mounted only while `dialogOpen` / `cardId` is set. Removed the re-exports of both (no external users).

## Estimated savings (raw bytes off first load; typecheck clean)
- `/`, `/lobby`, `/room/[code]`, `/companion`? : zod chunk 112,205 B (~31.8 KB gz) + tool code (~10-25 KB min) => about 120-135 KB raw per route on `/`, `/lobby`, `/room/[code]`. `/companion` keeps zod (CompanionPlay uses it).
- `/room/[code]`: additionally ~15-20 KB raw from the deferred dialog/card.
- Expected after: `/` ~505 KB, `/lobby` ~610 KB, `/room/[code]` ~1010 KB raw (to be confirmed by the next build; do not build just for this).

## Remaining ideas
- Room still pulls ~1 MB: chat (82 KB), story book (43 KB), RoomLobby/invite (40 KB), daily/evening chip (48 KB), voice (28 KB), wardrobe (29 KB). Candidates: dynamic-import `Wardrobe`, voice UI, daily chip until after book opens; split `DECOR_INFO` out of `lib/game/schema.ts` so zod never loads with the world.
- `three` / `@react-three/*` / `postprocessing` remain deps only for the 3D mini-game engines; removable once those have paper/2D equivalents.
- Real login->lobby (12.5 s) is dominated by software-GL compositing and the Pixi bake, not JS size.
