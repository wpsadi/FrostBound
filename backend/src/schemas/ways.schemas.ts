import { z } from '@hono/zod-openapi'
export { errorResponse } from '@/schemas/common.schemas'

export const WayIdParamSchema = z.object({ id: z.string().openapi({ param: { name: 'id', in: 'path' } }) })

export const WaySummarySchema = z.object({
  id: z.number(), title: z.string(), theme: z.string(), tagline: z.string(), setting: z.string(), palette: z.any(),
}).passthrough()
export const WayListSchema = z.array(WaySummarySchema)

/** Big game object: not re-modelled (see backend/src/game/schema.ts). */
export const WayDetailSchema = z.object({ id: z.number(), title: z.string(), theme: z.string(), tagline: z.string() }).passthrough()

type WayLike = { id: number; title: string; theme: string; tagline: string; setting: { name: string }; palette: unknown }
export const toWaySummary = (w: WayLike) => ({ id: w.id, title: w.title, theme: w.theme, tagline: w.tagline, setting: w.setting.name, palette: w.palette })

export const toWayDetail = (w: any) => ({
  id: w.id, title: w.title, theme: w.theme, tagline: w.tagline, setting: w.setting, hook: w.hook, palette: w.palette,
  meter: w.meter, roles: w.roles,
  days: w.days.map((d: any) => ({ day: d.day, title: d.title, locationName: d.locationName, zone: d.zone, kinds: d.activities.map((a: any) => a.kind) })),
  npcs: w.npcs.map((n: any) => ({ name: n.name, title: n.title, look: n.look })),
})
