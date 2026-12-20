'use client'
/**
 * Frostbound asset kit — shared geometry/material caches, canvas textures,
 * shape builders and the tiny <P> mesh helper used by items and props.
 * Everything here is cached at module level so 50 items + 30 props share GPU buffers.
 */
import { useId, useMemo } from 'react'
import * as THREE from 'three'
import type { ThreeElements } from '@react-three/fiber'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

export type V3 = [number, number, number]
export type V2 = [number, number]
export type GroupProps = ThreeElements['group']

/* ------------------------------------------------------------------ palette */
export const C = {
  red: '#c8262f',
  deepRed: '#8e1b24',
  green: '#1f7a4a',
  pine: '#1d5a3c',
  darkPine: '#123d2a',
  gold: '#e8b64c',
  brass: '#c9a14a',
  silver: '#cfd6de',
  cream: '#f6ecd6',
  snow: '#f4f8ff',
  ice: '#bfe6ff',
  wood: '#8b5a2b',
  darkWood: '#5a3a1e',
  lightWood: '#c08a55',
  ginger: '#b8692e',
  choco: '#4a2a17',
  skin: '#f1c9a5',
  black: '#1c1c22',
  navy: '#1f2f5c',
  purple: '#6b3fa0',
  orange: '#ff8a2a',
  flame: '#ffb347',
  parchment: '#ead9b0',
  stone: '#8d929b',
} as const

/* --------------------------------------------------------------- geometries */
const gcache = new Map<string, THREE.BufferGeometry>()
export function geo<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
  let g = gcache.get(key) as T | undefined
  if (!g) {
    g = make()
    gcache.set(key, g)
  }
  return g
}

const v2 = (p: V2) => new THREE.Vector2(p[0], p[1])
const v3 = (p: V3) => new THREE.Vector3(p[0], p[1], p[2])
const TAU = Math.PI * 2

export const G = {
  box: (w = 1, h = 1, d = 1) => geo(`box${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d)),
  rbox: (w = 1, h = 1, d = 1, r = 0.05, seg = 2) =>
    geo(`rbox${w},${h},${d},${r},${seg}`, () => new RoundedBoxGeometry(w, h, d, seg, r)),
  sph: (r = 0.5, ws = 20, hs = 14) => geo(`sph${r},${ws},${hs}`, () => new THREE.SphereGeometry(r, ws, hs)),
  hemi: (r = 0.5, ws = 20, hs = 8) =>
    geo(`hemi${r},${ws},${hs}`, () => new THREE.SphereGeometry(r, ws, hs, 0, TAU, 0, Math.PI / 2)),
  cyl: (rt = 0.5, rb = 0.5, h = 1, s = 20, open = false) =>
    geo(`cyl${rt},${rb},${h},${s},${open}`, () => new THREE.CylinderGeometry(rt, rb, h, s, 1, open)),
  cone: (r = 0.5, h = 1, s = 16) => geo(`cone${r},${h},${s}`, () => new THREE.ConeGeometry(r, h, s)),
  tor: (R = 0.5, r = 0.1, rs = 10, ts = 28, arc = TAU) =>
    geo(`tor${R},${r},${rs},${ts},${arc}`, () => new THREE.TorusGeometry(R, r, rs, ts, arc)),
  ico: (r = 0.5, d = 0) => geo(`ico${r},${d}`, () => new THREE.IcosahedronGeometry(r, d)),
  oct: (r = 0.5) => geo(`oct${r}`, () => new THREE.OctahedronGeometry(r)),
  dodec: (r = 0.5) => geo(`dod${r}`, () => new THREE.DodecahedronGeometry(r)),
  circle: (r = 0.5, s = 24) => geo(`circ${r},${s}`, () => new THREE.CircleGeometry(r, s)),
  ring: (ri = 0.4, ro = 0.5, s = 32) => geo(`ring${ri},${ro},${s}`, () => new THREE.RingGeometry(ri, ro, s)),
  plane: (w = 1, h = 1) => geo(`plane${w},${h}`, () => new THREE.PlaneGeometry(w, h)),
  lathe: (key: string, pts: V2[], seg = 24) =>
    geo(`lathe:${key}`, () => {
      const g = new THREE.LatheGeometry(pts.map(v2), seg)
      g.computeVertexNormals()
      return g
    }),
  extrude: (key: string, shape: () => THREE.Shape | THREE.Shape[], opts: THREE.ExtrudeGeometryOptions = {}) =>
    geo(`ext:${key}`, () => {
      const g = new THREE.ExtrudeGeometry(shape(), { curveSegments: 10, bevelSegments: 2, ...opts })
      g.center()
      return g
    }),
  tube: (key: string, pts: V3[], radius: number, tubular = 64, radial = 8, closed = false) =>
    geo(`tube:${key}`, () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(v3), closed), tubular, radius, radial, closed)),
  /** merge many transformed copies of geometry into one buffer (static instancing for small parts) */
  merged: (key: string, parts: () => { g: THREE.BufferGeometry; p?: V3; r?: V3; s?: V3 | number }[]) =>
    geo(`merge:${key}`, () => {
      const list = parts().map(({ g, p = [0, 0, 0], r = [0, 0, 0], s = 1 }) => {
        const c = (g.index ? g.toNonIndexed() : g.clone()) as THREE.BufferGeometry
        // normalise attributes so merge works across geometry types
        for (const name of Object.keys(c.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') c.deleteAttribute(name)
        const m = new THREE.Matrix4().compose(
          v3(p),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)),
          typeof s === 'number' ? new THREE.Vector3(s, s, s) : v3(s),
        )
        c.applyMatrix4(m)
        return c
      })
      return mergeGeometries(list, false) ?? new THREE.BufferGeometry()
    }),
}

/* ---------------------------------------------------------------- materials */
const mcache = new Map<string, THREE.Material>()
export function mat<T extends THREE.Material>(key: string, make: () => T): T {
  let m = mcache.get(key) as T | undefined
  if (!m) {
    m = make()
    mcache.set(key, m)
  }
  return m
}

type StdExtra = Omit<THREE.MeshStandardMaterialParameters, 'color' | 'roughness' | 'metalness'>
export const M = {
  /** plain standard material */
  std: (color: string, roughness = 0.6, metalness = 0, extra?: StdExtra, key = '') =>
    mat(`std${color},${roughness},${metalness},${key || JSON.stringify(extra ?? {})}`, () =>
      new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra }),
    ),
  metal: (color: string = C.gold, roughness = 0.28) => M.std(color, roughness, 0.95),
  /** glowing (bloom-friendly) */
  glow: (color: string, intensity = 2, base: string = color) =>
    mat(`glow${color},${intensity},${base}`, () =>
      new THREE.MeshStandardMaterial({ color: base, emissive: color, emissiveIntensity: intensity, roughness: 0.4, toneMapped: false }),
    ),
  /** unlit additive flame / spark */
  flame: (color: string, opacity = 0.9) =>
    mat(`flame${color},${opacity}`, () =>
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    ),
  glass: (color: string = '#ffffff', opts: THREE.MeshPhysicalMaterialParameters = {}, key = '') =>
    mat(`glass${color},${key || JSON.stringify(opts)}`, () =>
      new THREE.MeshPhysicalMaterial({
        color,
        transmission: 1,
        thickness: 0.25,
        roughness: 0.05,
        ior: 1.45,
        transparent: true,
        envMapIntensity: 1.2,
        ...opts,
      }),
    ),
  gloss: (color: string, roughness = 0.15) =>
    mat(`gloss${color},${roughness}`, () =>
      new THREE.MeshPhysicalMaterial({ color, roughness, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08 }),
    ),
  basic: (color: string, opacity = 1) =>
    mat(`basic${color},${opacity}`, () => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 })),
  tex: (key: string, map: THREE.Texture | null, roughness = 0.7, extra: Omit<THREE.MeshStandardMaterialParameters, 'map' | 'roughness'> = {}) =>
    mat(`tex:${key}`, () => new THREE.MeshStandardMaterial({ map, roughness, ...extra })),
}

/* ----------------------------------------------------------------- textures */
const tcache = new Map<string, THREE.Texture | null>()
function canvasTex(key: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, repeat?: V2) {
  if (tcache.has(key)) return tcache.get(key) ?? null
  if (typeof document === 'undefined') return null
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  const ctx = cv.getContext('2d')
  if (!ctx) return null
  draw(ctx, w, h)
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(repeat[0], repeat[1])
  }
  tcache.set(key, t)
  return t
}

export const T = {
  /** diagonal candy stripes; repeat along U. `slant` = whole periods of shift top→bottom (integers tile seamlessly) */
  stripes: (colors: string[], n = 8, slant = 1, repeat: V2 = [1, 1]) =>
    canvasTex(`stripes${colors.join()}${n}${slant}${repeat}`, 256, 64, (ctx, w, h) => {
      const band = w / (n * colors.length)
      // shift measured in whole pattern periods so the texture tiles seamlessly around tubes
      const shift = slant * (w / n)
      for (let i = -colors.length * 2; i < n * colors.length + colors.length * 2; i++) {
        ctx.fillStyle = colors[((i % colors.length) + colors.length) % colors.length]
        ctx.beginPath()
        ctx.moveTo(i * band, 0)
        ctx.lineTo((i + 1) * band, 0)
        ctx.lineTo((i + 1) * band + shift, h)
        ctx.lineTo(i * band + shift, h)
        ctx.fill()
      }
    }, repeat),
  /** soft radial halo for sprites */
  radial: (inner = 'rgba(255,240,200,1)', outer = 'rgba(255,200,120,0)') =>
    canvasTex(`radial${inner}${outer}`, 128, 128, (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2)
      g.addColorStop(0, inner)
      g.addColorStop(0.35, inner.replace(/[\d.]+\)$/, '0.45)'))
      g.addColorStop(1, outer)
      ctx.fillStyle = g
      ctx.fillRect(0, 0, w, h)
    }),
  /** generic custom canvas texture */
  custom: canvasTex,
}

/* ------------------------------------------------------------------- shapes */
export const S = {
  star: (points = 5, outer = 0.5, inner = 0.22) => {
    const s = new THREE.Shape()
    for (let i = 0; i <= points * 2; i++) {
      const r = i % 2 === 0 ? outer : inner
      const a = (i / (points * 2)) * TAU + Math.PI / 2
      const x = Math.cos(a) * r
      const y = Math.sin(a) * r
      if (i === 0) s.moveTo(x, y)
      else s.lineTo(x, y)
    }
    return s
  },
  heart: (size = 0.5) => {
    const k = size / 0.5
    const s = new THREE.Shape()
    s.moveTo(0, -0.42 * k)
    s.bezierCurveTo(-0.1 * k, -0.3 * k, -0.5 * k, -0.05 * k, -0.48 * k, 0.18 * k)
    s.bezierCurveTo(-0.46 * k, 0.42 * k, -0.12 * k, 0.48 * k, 0, 0.26 * k)
    s.bezierCurveTo(0.12 * k, 0.48 * k, 0.46 * k, 0.42 * k, 0.48 * k, 0.18 * k)
    s.bezierCurveTo(0.5 * k, -0.05 * k, 0.1 * k, -0.3 * k, 0, -0.42 * k)
    return s
  },
  roundRect: (w: number, h: number, r: number) => {
    const s = new THREE.Shape()
    const x = -w / 2
    const y = -h / 2
    s.moveTo(x + r, y)
    s.lineTo(x + w - r, y)
    s.quadraticCurveTo(x + w, y, x + w, y + r)
    s.lineTo(x + w, y + h - r)
    s.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
    s.lineTo(x + r, y + h)
    s.quadraticCurveTo(x, y + h, x, y + h - r)
    s.lineTo(x, y + r)
    s.quadraticCurveTo(x, y, x + r, y)
    return s
  },
  poly: (pts: V2[]) => {
    const s = new THREE.Shape()
    pts.forEach(([x, y], i) => (i === 0 ? s.moveTo(x, y) : s.lineTo(x, y)))
    return s
  },
  circleHole: (x: number, y: number, r: number) => {
    const p = new THREE.Path()
    p.absarc(x, y, r, 0, TAU, true)
    return p
  },
  gear: (teeth = 10, outer = 0.5, inner = 0.42, hole = 0.12) => {
    const s = new THREE.Shape()
    const n = teeth * 4
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * TAU
      const r = i % 4 === 0 || i % 4 === 1 ? outer : inner
      const x = Math.cos(a) * r
      const y = Math.sin(a) * r
      if (i === 0) s.moveTo(x, y)
      else s.lineTo(x, y)
    }
    s.holes.push(S.circleHole(0, 0, hole))
    return s
  },
}

/* --------------------------------------------------------------------- <P> */
export type PProps = Omit<ThreeElements['mesh'], 'geometry' | 'material'> & {
  g: THREE.BufferGeometry
  m: THREE.Material
  p?: V3
  r?: V3
  s?: number | V3
  /** disable shadows (tiny or glowing bits) */
  flat?: boolean
}
/** Terse mesh: <P g={G.sph(0.2)} m={M.std('#f00')} p={[0,1,0]} /> */
export function P({ g, m, p, r, s, flat, ...rest }: PProps) {
  return (
    <mesh
      geometry={g}
      material={m}
      position={p}
      rotation={r}
      scale={s}
      castShadow={!flat}
      receiveShadow={!flat}
      {...rest}
    />
  )
}

/** deterministic pseudo random (stable across renders) */
export function rng(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

export const TAU_ = TAU

/** Stable per-instance pseudo-random phase in [0, 10) (pure: derived from useId, no Math.random during render). */
export function usePhase() {
  const id = useId()
  return useMemo(() => {
    let h = 2166136261
    for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
    return ((h >>> 0) % 10000) / 1000
  }, [id])
}
