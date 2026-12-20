# Invite by email (transport + message)

Optional. Leave `SMTP_HOST` empty to disable (`Email.configured === false`, `Email.send` rejects with `EmailNotConfiguredError`).

| Var | Meaning |
| --- | --- |
| `SMTP_HOST` / `SMTP_PORT` | server (default port 587) |
| `SMTP_SECURE` | `true` = implicit TLS (465); `false` = plain / STARTTLS if offered |
| `SMTP_USER` / `SMTP_PASS` | optional AUTH (PLAIN/LOGIN); never logged |
| `EMAIL_FROM` | e.g. `Frostbound <no-reply@example.com>` |

Code: `src/utils/email.ts` (`Email`, `maskEmail`), `src/utils/inviteEmail.ts` (`buildInviteEmail`, pure; escapes everything).
Imports use `../env`; after moving to the `@/` layout change it to `@/env`.

- `bun run email:check you@example.com` sends a clearly-labelled test invite with the env config (prints OK/FAIL, no secrets).
- `bun scripts/email-e2e.ts` runs against an in-process SMTP sink (no real mail).
