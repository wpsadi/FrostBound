<div align="center">

# ❄️ Frostbound

**A five-day Christmas adventure you play together with friends.**

100 hand-planned storylines · 18 co-op mini-games · AI villagers who keep secrets

[**▶ Play it live at frostbound.wpsadi.dev**](https://frostbound.wpsadi.dev)

![Next.js](https://img.shields.io/badge/Next.js_16-000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React_19-20232a?logo=react)
![PixiJS](https://img.shields.io/badge/PixiJS_8-e72264)
![three.js](https://img.shields.io/badge/three.js-000?logo=threedotjs&logoColor=white)
![Bun](https://img.shields.io/badge/Bun-000?logo=bun)
![Hono](https://img.shields.io/badge/Hono-E36002?logo=hono&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind_v4-06B6D4?logo=tailwindcss&logoColor=white)

<img src="docs/readme/village.jpg" alt="The Frostbound village at night: avatars, villagers, three glowing stations, the clock tower and a minimap" width="100%" />

</div>

Up to six friends share a snowy village. You walk around as little avatars, talk to AI villagers, and solve three co-op stations a day across a five-day story. A snow globe picks the tale from **100 storylines** (50 cosy, 50 gently spooky), or the Story Spirits write a brand-new one from your prompt.

Every screenshot in this README was taken on the [live deployment](https://frostbound.wpsadi.dev).

## Contents

- [A tour in pictures](#a-tour-in-pictures)
- [How a day works](#how-a-day-works)
- [Features](#features)
- [Architecture](#architecture)
- [Run it](#run-it--two-independent-services)
- [Docker](#docker)
- [Tech stack](#tech-stack)
- [Project layout](#project-layout)
- [Further reading](#further-reading)

## A tour in pictures

### 1. Knock on the door

Pick any name and password. New names are registered on the spot.

<img src="docs/readme/landing.jpg" alt="Landing page: a snowy village under the northern lights with the sign-in snow globe" width="100%" />

### 2. Shake the snow globe

| Lobby: start an adventure or join with an invite tag | The globe chooses one of a hundred tales |
|---|---|
| ![Lobby](docs/readme/lobby.jpg) | ![Tale reveal](docs/readme/tale-reveal.jpg) |

### 3. Dress up and gather by the hearth

| Your winter look: coat, scarf, mittens and hat | The waiting room: light your lantern when you are ready |
|---|---|
| ![Wardrobe](docs/readme/wardrobe.jpg) | ![By the hearth](docs/readme/hearth.jpg) |

### 4. Open the book

| Every tale opens with its own storybook | Each morning brings a goal and three stations |
|---|---|
| ![Story intro](docs/readme/story-intro.jpg) | ![Day briefing](docs/readme/day-brief.jpg) |

### 5. Solve the stations together

Stations are shared live: everyone sees the same state, the same picks and the same timer.

| Quiz: the group's favourite ornament glows | Riddle: an AI judge accepts answers by meaning |
|---|---|
| ![Quiz station](docs/readme/quiz.jpg) | ![Riddle station](docs/readme/riddle.jpg) |

| Hidden objects: search a 3D room against the clock | Villagers: in character, and they know more than they let on |
|---|---|
| ![Hidden objects station](docs/readme/hidden-objects.jpg) | ![Talking to a villager](docs/readme/villager.jpg) |

### 6. Keep the storybook

The narrator writes a new chapter each night, naming players for what they actually did.

<img src="docs/readme/storybook.jpg" alt="The storybook: the story so far and a who's who of the townsfolk" width="100%" />

## How a day works

```mermaid
flowchart LR
    A[Dawn cutscene] --> B[Three stations light up<br/>in today's zone]
    B --> C[Solve them together<br/>shared live state]
    C --> D[Evening vote<br/>at the bonfire]
    D --> E[Clue, twist and an<br/>AI-written chapter]
    E -->|next day, x5| A
    E -->|after day 5| F[Finale: unmask the Trickster,<br/>reveal the ending]
```

The group wins if its shared meter reaches the target and it has gathered enough clue tokens. A secret **Trickster** can be hiding in the group (a room option), and the finale is about working out who.

## Features

### 18 mini-game engines

cipher · riddle · quiz · find-the-fib · count · sort · potion mix · sketch (AI vision judge) · pitch/debate (AI judge) · bell sequence · rhythm finale · hidden objects · memory match · catch relay · snow dig · ice route · maze · rune spell

Each one also has a lightweight **paper mode** for slower devices.

### AI that stays in the story

- **Villagers** have personalities and secrets. They stream replies in character and know more as the days pass.
- **The Snow Oracle** gives tiered hints without spoiling answers.
- **Judges** score riddles (semantic match), sketches (vision) and arguments.
- **The narrator** writes quips after solves and a storybook chapter each night.
- **Story Spirits** write a whole new five-day storyline from a prompt.

### Bring your own AI agent

Pair Claude or ChatGPT and it joins the village as a pet that walks beside you and plays by the same rules. It connects through WebMCP tools in the browser or the remote MCP server at `/mcp`. See [docs/COMPANION.md](docs/COMPANION.md) and [docs/WEBMCP.md](docs/WEBMCP.md).

### Playing together

- **Voice chat** built in: the room is the call, relayed over the game's own WebSocket (no TURN server). See [docs/VOICE.md](docs/VOICE.md).
- **Six roles** with abilities: cocoa restore, reveal hint, snapshot clue, double rewards, scout and chatterbox.
- **Shared clue board**, emotes, a bonfire to vote at, and a snowball frolic between stations.
- **Two paces**: "at our pace" (the host advances the day) or "one day per day" (a real five-day event).
- **Three languages**: English, Hindi and Hinglish.

### Rules baked in

- One username belongs to one group for the whole event.
- A station is only ever marked solved by a genuine solve, and the backend is the only authority. See [docs/SOLVE-INTEGRITY.md](docs/SOLVE-INTEGRITY.md).
- Nobody dies. Spooky tales are gently spooky, never gory.

## Architecture

```mermaid
flowchart LR
    U[Browser / phone] -->|HTTPS| FE[Frontend<br/>Next.js 16 + PixiJS village]
    FE -->|assets + JSON data| CF[CloudFront CDN]
    CF -->|origin| S3[(Amazon S3)]
    FE -->|REST, WebSocket, SSE<br/>Bearer token| API[API server<br/>Bun + Hono]
    API -->|SQL via Drizzle| DB[(PostgreSQL)]
    API -->|invite email| SES[Amazon SES]
    API -->|storyteller, judges,<br/>speech-to-text| AI[OpenAI API]
    AG[Your AI agent] -->|MCP| API
```

The editable source of this diagram is [`docs/architecture.excalidraw`](docs/architecture.excalidraw).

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

## Tech stack

| Layer | Tech |
|---|---|
| Frontend | Next.js 16 App Router (route groups, layouts, loading/error boundaries, async params, `proxy.ts` route gate), React 19, PixiJS 8 for the 2D village, three.js via @react-three/fiber + drei only inside lazily loaded mini-games, Tailwind v4, zustand |
| Backend | Bun + Hono, PostgreSQL via Drizzle ORM (`backend/src/schema`, `backend/src/repo`), better-auth, Bun native WebSockets (pub/sub per room), MCP server |
| AI | Vercel AI SDK (`ai` + `@ai-sdk/openai`), model `gpt-6-luna` via the Responses API |
| Audio | Pixabay-licensed music loops and procedural WebAudio SFX, with a procedural carol music-box fallback |

## Project layout

```
backend/    standalone API service: src/{index,ws,voice,mcp,auth,db}.ts, src/schema/ (Drizzle tables),
            src/repo/ (all SQL), src/game/*, drizzle/ (migrations), data/ways/*.json (the 100 storylines)
frontend/   standalone Next.js app: app/ (login, (game)/lobby, (game)/room/[code], companion, chronicle),
            components/{world2d,games,game,app,audio}, lib/ (lib/endpoint.ts = the only place that knows the API URL)
docs/       design notes and the screenshots used in this README
```

## Further reading

| Doc | What it covers |
|---|---|
| [docs/COMPANION.md](docs/COMPANION.md) | Pairing an AI agent as a pet companion |
| [docs/WEBMCP.md](docs/WEBMCP.md) | The WebMCP tools the game exposes to in-browser agents |
| [docs/VOICE.md](docs/VOICE.md) | Voice chat wire contract (server relay) |
| [docs/SOLVE-INTEGRITY.md](docs/SOLVE-INTEGRITY.md) | Why a station can only be solved by a genuine solve |
| [docs/PERF.md](docs/PERF.md) | Front-end JS weight per route |
| [docs/BACKLOG.md](docs/BACKLOG.md) | The living backlog |
