/**
 * Frostbound 2D — village routes, shared by the engine (guide / minimap / social "walk to them",
 * NPC gathering) and the minimap's dashed route hint. A thin façade over the grid A* in ./pathfind.ts,
 * which is rasterised from the same colliders `collide2d` uses and rebuilt only when the engine
 * registers different 2D-only colliders (benches, tale props).
 */
import type { Collider } from '@/components/three/world/layout'
import { findPath, setPathExtras, type PathResult } from './pathfind'

/** The engine registers its 2D-only colliders (benches, chalet wings, tale props). */
export function setRouteExtras(list: Collider[]) {
  setPathExtras(list)
}

/**
 * Waypoints (excluding the start, ending at the goal) for a walk from (sx,sz) to (gx,gz).
 * When the goal is walled off, the route still ends at the goal so old callers keep drawing towards it;
 * use `planRouteEx` to know whether it's really reachable.
 */
export function planRoute(sx: number, sz: number, gx: number, gz: number): [number, number][] {
  const r = findPath(sx, sz, gx, gz)
  return r.reached ? r.pts : [...r.pts, [gx, gz]]
}

/** Same as planRoute, but honest: `reached: false` means `pts` stops at the closest reachable spot. */
export function planRouteEx(sx: number, sz: number, gx: number, gz: number): PathResult {
  return findPath(sx, sz, gx, gz)
}
