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

### Caching and writes

Reads on hot paths stay synchronous: users, rooms, recent chat, tale_seen, room_members, pairing codes and the
translation caches are loaded into memory at startup (`initRepos()`) and are write-through. All writes go through one
serialized queue (`repo/queue.ts`):

- room saves are debounced (400 ms), coalesced per room and written as ONE transaction (rooms row + changed station rows + pets);
- a solve (`rooms.submitActivity`) awaits its own transaction before the result is broadcast;
- creating a room (room + stations + host membership + `users.room_code`) and joining are single transactions; creating a
  companion pairing (revoke the owner's old codes + insert the new one) is a single transaction; HTTP routes await
  `flushWrites()` before replying to create / join / leave / pair;
- failed room writes are retried every 5 s; SIGTERM / SIGINT persist every dirty room, drain the queue and close the pool.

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
throwaway database created by `scripts/lib/testdb.ts` (`fb_test_*` on the server from `DATABASE_URL`) and drops it on exit.
`bash scripts/test-all.sh` runs the suite sequentially.
