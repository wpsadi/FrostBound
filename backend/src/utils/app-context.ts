import type { Context, Env } from 'hono'
import type { UserRow } from '@/schema'

/** Values set by middleware and read with c.get(...) */
type ContextVariables = {
  requestId: string
  /** The signed-in player (set by requireUser). */
  user: UserRow
}

/** Generic type for every OpenAPIHono router: new OpenAPIHono<AppEnv>() */
type AppEnv = { Bindings: Env; Variables: ContextVariables }
type AppContext = Context<AppEnv>

export type { AppContext, AppEnv, ContextVariables }
