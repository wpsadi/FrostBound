/**
 * Server-side copy of the few village coordinates a companion needs (stations, NPC spots, plaza gates).
 * MUST mirror front-end/components/three/world/layout.ts (zoneLocal / stationPositions / npcPositions):
 * the front end places stations with exactly these formulas.
 */
import type { Zone } from './schema'

const ZONE_ANGLE_DEG: Record<Zone, number> = { lake: 0, cottage: 60, market: 120, hall: 180, tower: 240, forest: 300 }
const ZONE_DIST: Record<Zone, number> = { lake: 37, cottage: 35, market: 35, hall: 37, tower: 35, forest: 38 }
export const ZONES: Zone[] = ['hall', 'market', 'cottage', 'lake', 'forest', 'tower']
export const PLAZA_RADIUS = 14
export const WORLD_RADIUS = 60
const rad = (d: number) => (d * Math.PI) / 180

export type XZ = [number, number]
export function zoneDir(zone: Zone): XZ { const a = rad(ZONE_ANGLE_DEG[zone]); return [Math.sin(a), Math.cos(a)] }
function zoneTangent(zone: Zone): XZ { const a = rad(ZONE_ANGLE_DEG[zone]); return [Math.cos(a), -Math.sin(a)] }
function zoneLocal(zone: Zone, side: number, depth: number): XZ {
  const [dx, dz] = zoneDir(zone), [tx, tz] = zoneTangent(zone), d = ZONE_DIST[zone]
  return [dx * d + tx * side + dx * depth, dz * d + tz * side + dz * depth]
}
export function stationPositions(zone: Zone): XZ[] {
  return [-1, 0, 1].map((k) => zoneLocal(zone, k * 5.4, -1.6 + Math.abs(k) * 1.3))
}
export function npcPositions(zone: Zone, count: number): XZ[] {
  const out: XZ[] = []
  for (let i = 0; i < count; i++) {
    const side = i % 2 === 0 ? 1 : -1, k = Math.floor(i / 2), phi = 0.22 + k * 0.42, r = 9 + k * 1.6
    out.push(zoneLocal(zone, side * r * Math.cos(phi), r * Math.sin(phi) - 0.5))
  }
  return out
}
/** Where a pet stands to use a station: a step in front of it (towards the plaza), off the station's collider. */
export function standSpot(zone: Zone, p: XZ, back = 1.7): XZ {
  const [dx, dz] = zoneDir(zone)
  return [p[0] - dx * back, p[1] - dz * back]
}
/** nearest zone to a point (or null on the plaza) */
export function zoneOf(x: number, z: number): Zone | null {
  if (Math.hypot(x, z) < PLAZA_RADIUS + 4) return null
  let best: Zone | null = null, bd = Infinity
  for (const zn of ZONES) { const [dx, dz] = zoneDir(zn); const d = Math.hypot(x - dx * ZONE_DIST[zn], z - dz * ZONE_DIST[zn]); if (d < bd) { bd = d; best = zn } }
  return bd < 20 ? best : null
}
const gate = (zone: Zone): XZ => { const [dx, dz] = zoneDir(zone); return [dx * (PLAZA_RADIUS + 1), dz * (PLAZA_RADIUS + 1)] }
/** distance from the origin to segment a→b */
function distToOrigin(a: XZ, b: XZ) {
  const vx = b[0] - a[0], vz = b[1] - a[1], l2 = vx * vx + vz * vz
  const t = l2 ? Math.max(0, Math.min(1, -(a[0] * vx + a[1] * vz) / l2)) : 0
  return Math.hypot(a[0] + vx * t, a[1] + vz * t)
}
/**
 * A coarse, collision-aware route: leave the current zone through its plaza gate, cross the plaza around the
 * big tree (never through it), enter the target zone through its gate. Clients may refine each leg with their
 * own A* (front-end/components/world2d/pathfind.ts); the server only promises the waypoints and the ETA.
 */
export function route(from: XZ, to: XZ): XZ[] {
  const za = zoneOf(from[0], from[1]), zb = zoneOf(to[0], to[1])
  const pts: XZ[] = [from]
  if (za !== zb) {
    if (za) pts.push(gate(za))
    if (zb) pts.push(gate(zb))
  }
  pts.push(to)
  // detour around the tree (collider ≈ r 3) on any leg that passes too close to the centre
  const out: XZ[] = [pts[0]!]
  for (let i = 1; i < pts.length; i++) {
    const a = out[out.length - 1]!, b = pts[i]!
    if (distToOrigin(a, b) < 6) {
      let ang = (Math.atan2(a[0], a[1]) + Math.atan2(b[0], b[1])) / 2
      if (Math.abs(Math.atan2(a[0], a[1]) - Math.atan2(b[0], b[1])) > Math.PI) ang += Math.PI
      out.push([Math.sin(ang) * 9, Math.cos(ang) * 9])
    }
    out.push(b)
  }
  return out.map(([x, z]) => [Math.round(x * 100) / 100, Math.round(z * 100) / 100] as XZ)
}
export const pathLength = (p: XZ[]) => p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - p[i - 1]![0], q[1] - p[i - 1]![1]) : 0), 0)
/** position after travelling `d` along the path */
export function along(p: XZ[], d: number): XZ {
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1]!, b = p[i]!, l = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (d <= l) { const t = l ? d / l : 1; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] }
    d -= l
  }
  return p[p.length - 1]!
}
