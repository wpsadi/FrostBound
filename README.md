# ❄️ Frostbound

A collaborative, Gather-Town-style **3D Christmas adventure**. Two to six friends share a snowy village, walk around as avatars, talk to AI villagers, and solve co-op mini-games across a five-day story. Each room picks one of **100 storylines** (50 cosy, 50 gently spooky), or has the AI write a brand-new one.

## Run it — two independent services

Frostbound is **two separate apps** that only talk over the network. There is no gateway, no reverse proxy and no shared origin:

| Service | Folder | Default port | Config |
|---|---|---|---|
| **Backend** (Bun + Hono, REST + WebSockets + SSE + MCP, PostgreSQL) | `backend/` | `4000` | `backend/.env` (see `backend/.env.example`) |
| **Frontend** (Next.js) | `frontend/` | `3000` | `frontend/.env.local` (see `frontend/.env.example`) |

The frontend finds the backend through **one** variable, `NEXT_PUBLIC_API_URL` (set at *build* time; the build fails without it). Every HTTP call, the game WebSocket (`/ws`), the voice WebSocket (`/voice`), the pet's SSE stream, speech transcription and the MCP URL for AI companions are derived from it (`http→ws`, `https→wss`). The backend accepts browsers only from the origins in `FRONTEND_ORIGIN`. Auth is a Bearer token kept in the browser, so there are no cross-site cookies.

### 1. Database
```bash
docker compose up -d postgres  # PostgreSQL 17 on 127.0.0.1:5433 (set POSTGRES_PASSWORD first), or use any Postgres 15+
cd backend && bun install
bun run db:migrate            # applies drizzle/ migrations (also run automatically at backend start)
# optional: bun scripts/import-sqlite.ts  — one-off, idempotent import of an old backend/data/frostbound.sqlite
```

### 2. Backend
```bash
cd backend
cp .env.example .env          # fill in DATABASE_URL, OPENAI_API_KEY, OPENAI_BASE_URL, FRONTEND_ORIGIN, PUBLIC_URL …
bun run dev                   # or: bun run start
```
| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string (required) |
| `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `AI_MODEL` | LLM access (server-side only, never sent to the client) |
| `PORT` | listen port (default 4000) |
| `FRONTEND_ORIGIN` | comma-separated allowed browser origins (CORS + WebSocket origin check); the first is the canonical frontend. Required in production |
| `PUBLIC_URL` | the backend's own public URL (shown to AI companions as the MCP URL) |
| `BETTER_AUTH_SECRET` | required, >= 32 chars (better-auth signing secret) |

### 3. Frontend
```bash
cd frontend
cp .env.example .env.local    # NEXT_PUBLIC_API_URL=http://localhost:4000
bun install
bun run dev                   # or: bun run build && bun run start
```
| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_API_URL` | the backend's public URL, **build time**, required |
| `SITE_URL` | public frontend origin for sitemap / canonical / share images (default `http://localhost:3000`) |

Open http://localhost:3000, then type any username and password. Unknown usernames are registered on the spot (simple username/password matching with a better-auth session (Bearer token), and no other account management).

Example production layout: frontend `https://play.example.com` → `FRONTEND_ORIGIN=https://play.example.com`, backend `https://api.example.com` → `NEXT_PUBLIC_API_URL=https://api.example.com`, `PUBLIC_URL=https://api.example.com`. Your reverse proxy must pass WebSocket upgrades and not buffer `text/event-stream` on the backend host.

## Docker

```bash
cp .env.example .env          # set POSTGRES_PASSWORD (+ OPENAI_API_KEY, public URLs)
docker compose up --build     # postgres + backend (:4000) + frontend (:3000)
```

The backend migrates the database itself at boot. `NEXT_PUBLIC_API_URL` is inlined into the client bundle at build time, so re-run `docker compose up --build` (or `build frontend`) whenever it changes; `FRONTEND_ORIGIN` must list the site's public origin. Story caches and the generated data live in the `backend-data` volume.

## What's inside

| Layer | Tech |
|---|---|
| Front-end | Next.js 16 App Router (route groups, layouts, loading/error boundaries, async params, `proxy.ts` route gate), React 19, three.js via @react-three/fiber + drei + postprocessing, Tailwind v4, zustand |
| Back-end | Bun + Hono, PostgreSQL via Drizzle ORM (`backend/src/schema`, `backend/src/repo`), better-auth, Bun native WebSockets (pub/sub per room) |
| AI | Vercel AI SDK (`ai` + `@ai-sdk/openai`), model `gpt-6-luna` via the Responses API |
| Audio | Pixabay-licensed music loops and procedural WebAudio SFX, with a procedural carol music-box fallback |

### The game loop (per day, ×5)
Dawn cutscene → three co-op stations light up in today's zone → solve them together (shared live state) → evening vote at the bonfire → clue, twist, and an AI-written storybook chapter → the next day. Day 5 adds a finale: unmask the secret **Trickster**, then reveal the ending (win if the group meter ≥ target and enough clue tokens).

### 17 mini-game engines
cipher · riddle · quiz · find-the-fib · count · sort · potion mix · sketch (AI vision judge) · pitch/debate (AI judge) · bell sequence · rhythm finale · hidden objects · memory match · catch relay · snow dig · ice route · maze.

### AI on the fly
- **NPC villagers** with personalities and secrets. They stream replies in character and know more as the days pass.
- **Snow Oracle** gives tiered hints without spoiling answers.
- **Judges** for riddles (semantic match), sketches (vision), and arguments.
- **Narrator** writes quips after solves and a storybook chapter each night, naming players for what they actually did.
- **Story Spirits** write a whole new five-day storyline from a prompt.

### Rules baked in
- One username belongs to one group for the whole event. You can't leave mid-adventure.
- 2–6 players, six roles with abilities (cocoa restore, reveal hint, snapshot clue, double rewards, scout, chatterbox).
- Pace: "at our pace" (host advances) or "one day per day" (a real five-day event).

## Layout
```
backend/   standalone API service: src/{index,ws,voice,mcp,auth,db}.ts, src/schema/ (Drizzle tables), src/repo/ (all SQL), src/game/*, drizzle/ (migrations), data/ways/*.json
frontend/ standalone Next.js app: app/ (login, (game)/lobby, (game)/room/[code], companion, chronicle), components/{world2d,games,game,app,audio}, lib/ (lib/endpoint.ts = the only place that knows the API URL)
docs/      design notes (companion, voice, solve integrity, perf)
```
