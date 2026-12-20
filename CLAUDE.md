# 🎄 Frostbound — Collaborative 3D Christmas Adventure

## ✨ READ THIS EVERY TIME: BE MORE CREATIVE ✨
Before you write a single line, stop and ask: *"What would make a player gasp?"*
- Never ship the first idea. Ship the third idea, the one that made you grin.
- Every surface deserves a detail: frost on windows, breath puffs, swaying lanterns, steam from cocoa.
- Every interaction deserves feedback: a sound, a particle burst, a camera nudge, a little bounce.
- Default three.js grey is a failure. Use light, fog, emissive glow, bloom, color temperature, contrast.
- Make it feel ALIVE: idle animations, wind, falling snow, flickering candles, things that react to players.
- Collaboration is the heart: players should *see* each other help — shared progress, cheers, emotes, snowball fights.
- AI should feel like magic, not a chatbot: NPCs with personalities, a narrator who remembers what *your* group did.
- Cozy for light theme. Delicious-spooky (never gory, nobody dies) for dark theme.
- If something is "fine", it is not done. Push one more step.

## Layout
Two independent services — no gateway, no same-origin proxy. The frontend knows the backend ONLY via `NEXT_PUBLIC_API_URL` (build time, `front-end/lib/endpoint.ts`); the backend allows browsers only from `FRONTEND_ORIGIN`. Auth = Bearer JWT in the browser (no cookies from the backend).
- `backend/` — Bun + Hono + PostgreSQL (Drizzle: `src/schema/`, `src/repo/` holds ALL SQL, migrations in `drizzle/`) + JWT + Bun native WebSocket (port 4000, `/ws`, `/voice`, SSE, `/mcp`). AI via Vercel AI SDK (`ai` + `@ai-sdk/openai`, model `gpt-6-luna` through the Responses API — `openai('gpt-6-luna')`; the chat endpoint ignores JSON schema).
- `backend/data/ways/way-XXX.json` — 100 pre-generated 5-day storylines (from `input.json` "100 Ways Planner").
- `front-end/` — Next.js 16 (App Router, Turbopack, async params, `proxy.ts` not middleware), PixiJS 2D village; three.js only in lazy mini-games.
- `shared contract`: `backend/src/game/schema.ts` (zod) is the source of truth; `front-end/lib/game/types.ts` mirrors it as TS types. Keep in sync (`bash tools/sync-shared.sh`).
- `tools/` — one-off scripts (way validation, icons, local Postgres in `tools/pg`).

## Rules
- Limited RAM (3.7 GB) & disk: never run `next build` repeatedly; never run several `tsc`/builds in parallel.
- Secrets: OPENAI_API_KEY / OPENAI_BASE_URL only in the backend process env (`backend/.env`, gitignored). Never send them to the client or log them.
- Nobody dies. No Santa/North Pole as plot device (per planner), Christmas among friends.
