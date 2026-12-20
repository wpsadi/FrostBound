# syntax=docker/dockerfile:1
# Frostbound backend (Bun + Hono). Build context: ./backend
FROM oven/bun:1.4-alpine AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

FROM oven/bun:1.4-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    PORT=4000
COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY drizzle ./drizzle
COPY src ./src
# Story data (read-only at runtime). data/tr and data/voices are runtime caches and .jwt-secret may be generated:
# /app/data is a writable VOLUME owned by the non-root bun user.
COPY data/ways ./data/ways
RUN chown -R bun:bun /app/data
VOLUME ["/app/data"]
USER bun
EXPOSE 4000
# Migrations run by the app itself at boot (src/db.ts runMigrations). NOTE: the health route is currently /api/health;
# if it is renamed to /health, change the path below.
HEALTHCHECK --interval=15s --timeout=4s --start-period=30s --retries=5 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/api/health" || exit 1
CMD ["bun", "src/index.ts"]
