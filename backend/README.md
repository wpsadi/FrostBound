# Frostbound backend

Bun + Hono + PostgreSQL (Drizzle ORM) + Bun native WebSocket. Port 4000.

## Run

```sh
bun install
cp .env.example .env     # set DATABASE_URL (+ OPENAI_* for AI)
bun run dev              # or: bun run start
```

`DATABASE_URL` is **required** (the process refuses to start without it), e.g. `postgres://user:pass@127.0.0.1:5433/frostbound`.
Migrations are applied automatically at startup (drizzle migrator, idempotent, guarded by an advisory lock).

## Auth (better-auth)

Sessions, accounts and rate limits are better-auth rows in Postgres (`src/schema/auth.ts`: `user`, `session`, `account`, `verification`, `rate_limit`), read on **every** request: no cookieCache, no secondaryStorage, no in-memory session maps.
- `src/auth.ts` is the single seam: `userFromToken(token)` (REST `Authorization: Bearer`, `?token=` on `/ws` and `/voice`) -> `auth.api.getSession` -> game `users` row via `users.auth_user_id` (unique link; integer game ids unchanged).
- Config: `username` + `bearer` plugins, placeholder emails `<username>@users.frostbound.invalid` (never mailed, verification off), bcrypt (`Bun.password`, cost 8) as the password algorithm so legacy hashes verify unchanged, 14-day sessions, rate limit storage `database`, `trustedOrigins` = `FRONTEND_ORIGIN`, `baseURL` = `PUBLIC_URL` (else `http://localhost:PORT`).
- Public contract (unchanged): `POST /api/auth/login {username,password}` (auto-registers unknown names; returns `{token,user,created,roomCode,roomStatus}`; `token` is the better-auth session token), `POST /api/auth/logout` (deletes the session row), `GET /api/auth/me`, `PATCH /api/me`, `POST /api/auth/avatar`. Abuse limit: 15 logins/min/IP in better-auth's DB-backed limiter (429). better-auth's own handler is mounted at `/api/auth/*` with an allow-list (`ok`, `get-session`, `sign-out`, `change-password`, `list-sessions`, `revoke-*`); its public sign-up/sign-in are closed.
- Legacy accounts: `UsersRepo.importLegacy()` (idempotent, runs at boot after migrations, and lazily at a user's first login) creates the better-auth `user` + credential `account` (copying the old `users.pass_hash` bcrypt hash) and links `auth_user_id`. `users.pass_hash` is now only that legacy source (new sign-ups store `''`). Manual run: `bun scripts/auth-import.ts`.
- `BETTER_AUTH_SECRET` (>= 32 chars) is required. Test: `bun scripts/auth-e2e.ts`.

## Database layout

```
src/db.ts          postgres.js client + drizzle instance + runMigrations()   (nothing else)
src/schema/        pgTable definitions, one file per domain, index.ts re-exports tables + inferred row types
  users.ts  rooms.ts (rooms, room_activities, room_members)  chat.ts (chat, chat_tr, tr_cache)
  taleSeen.ts  companions.ts (companion_pairs, room_companions)
src/repo/          ALL SQL lives here: one repository per aggregate
  users.ts members.ts taleSeen.ts chat.ts rooms.ts companions.ts   (+ queue.ts, roomCodec.ts, importer.ts)
drizzle/           committed migrations (drizzle-kit generate)
drizzle.config.ts
```

Game / ws / mcp / routes code never touches the database handle; it calls `UsersRepo`, `RoomsRepo`, `ChatRepo`,
`TaleSeenRepo`, `RoomMembersRepo`, `CompanionRepo`, ... from `src/repo`.

### How state is stored

A room's state is persisted in structured form, not as one opaque blob:

| where | what |
| --- | --- |
| `rooms` columns | `status`, `phase`, `day`, `pace`, `trickster_enabled`, `started_at`, `day_unlocks_at`, `meter`, `tokens`, `host_id`, `way_id`, `name` |
| `rooms` jsonb | `result`, `shared` (shared puzzle state per station), `keepsake`, `custom_way`, and `state` (the rest: votes, chronicle, log, decor, AI memory, ...) |
| `room_activities` | one row per station: `status`, `attempts`, `score`, `solved_by`, `submitter`, `solved_at`, `day`, `phase` |
| `room_companions` | the pets currently in a room (key columns + full stored pet in `data`) |
| `companion_pairs` | pairing codes (SHA-256 hash only), expiring and revocable |
| `chat`, `tale_seen`, `room_members`, `users` | as named; `chat_tr` / `tr_cache` are translation caches |

`repo/roomCodec.ts` splits a `RoomState` into these parts and joins it back, so a restart restores every room exactly
(phase, day, solved / open stations, pets, ...).

### No caching: the database is the source of truth

There is no in-memory copy of users, rooms, pairings or chat. Every state-changing operation is
`withRoom(code, fn)` (`game/rooms.ts`): take that room's async mutex (ordering only), LOAD the room fresh from Postgres,
run the game rules on it, then persist the diff in ONE transaction (rooms row + changed station rows + pets) before
anything is acknowledged or refreshed. Slow work (AI judge, NPC replies, pet walks) runs via `unlocked()`, which commits,
releases the lock and reloads afterwards. Timers re-load the room by code when they fire; they hold no room state.

- a solve (`submitActivity`) is committed before `act:result` is broadcast; socket refreshes run after commit from a fresh read;
- creating a room, joining and creating a companion pairing are single transactions;
- only socket-level state stays in memory: open sockets, avatar x/z broadcast (pets checkpoint to the DB every ~15 s),
  voice relay buffers, timer handles, rate limiters, and the translation memo tables `chat_tr` / `tr_cache` (derived data);
- SIGTERM / SIGINT drain pending writes and close the pool.

## Scripts

| script | |
| --- | --- |
| `bun run db:generate` | generate a migration from `src/schema` changes (drizzle-kit) -- commit the result in `drizzle/` |
| `bun run db:migrate` | apply migrations manually (the server also does this on boot) |
| `bun run db:studio` | drizzle studio |
| `bun run db:import-sqlite [file] [--overwrite]` | one-off, idempotent import of the old `data/frostbound.sqlite` |

### Importing the old SQLite database

```sh
bun scripts/import-sqlite.ts                 # data/frostbound.sqlite -> DATABASE_URL
```

It copies the sqlite files (db, `-wal`, `-shm`) to a temp dir and reads the **copy** read-only, so a backend that is still
running on the original is never disturbed. Ids are preserved (sequences reset afterwards), room state is converted to the
structured form, nothing secret is printed, and per-table row counts (sqlite vs postgres) are shown. Re-runs only add
missing rows (rooms are refreshed only if the sqlite copy is newer); `--overwrite` also refreshes users' room / language /
avatar / password hash.

## Tests

Every `scripts/*-e2e.ts` (and `e2e.ts`, `stress.ts`, `voice-test.ts`, ...) boots its own backend on a free port against a
throwaway database created by `scripts/lib/testdb.ts` (`fb_test_*` on the server from `TEST_DATABASE_URL`, a local Postgres, never the app database) and drops it on exit.
`bash scripts/test-all.sh` runs the suite sequentially.
