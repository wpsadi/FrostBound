/**
 * Pixi `Text` is a texture: it only stays sharp when its resolution covers device pixels x camera zoom.
 * The engine feeds the current renderer resolution and zoom in here; every Text created afterwards
 * (bubbles, emotes, pet names, banners) asks `textRes()` for its resolution.
 */
let dpr = 1
let zoom = 1
export const setTextDpr = (d: number) => { dpr = d }
export const setTextZoom = (z: number) => { zoom = z }
export const textRes = (): number => Math.min(4, Math.max(2, Math.ceil(dpr * Math.max(1, zoom) - 0.01)))

/** device pixels per world pixel at the camera's resting zoom; baked sprites are rendered at least this dense */
let bakeTarget = 0
export const setBakeTarget = (t: number) => { bakeTarget = t }
/** requested bake resolution `r` raised to the target density (capped so big props stay under the GPU texture limit) */
export function bakeRes(r: number, w: number, h: number): number {
  if (!bakeTarget) return r
  const eff = Math.min(Math.max(r, bakeTarget), 4)
  return Math.max(r * 0.5, Math.min(eff, 4096 / Math.max(w, h, 1)))
}
/** crisp mode (bake target set): baked sprites are rendered without MSAA (they are supersampled instead) */
export const bakeOn = (): boolean => bakeTarget > 0
