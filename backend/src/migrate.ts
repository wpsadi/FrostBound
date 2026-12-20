// bun run db:migrate — apply committed migrations (the server also does this at startup).
import { runMigrations, closeDb } from './db'
await runMigrations()
console.log('migrations applied')
await closeDb()
