'use client'
/** Reusable animated bits: flames, glow sprites, holly sprigs, steam puffs. */
import { useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { C, G, M, P, S, T, usePhase, type V3 } from './kit'

/** Flickering candle flame (outer + hot core). */
export function Flame({ p = [0, 0, 0], s = 1, color = '#ffb347', core = '#fff4c8' }: { p?: V3; s?: number; color?: string; core?: string }) {
  const ref = useRef<THREE.Group>(null)
  const phase = usePhase() * 10
  useFrame(({ clock }) => {
    const g = ref.current
    if (!g) return
    const t = clock.elapsedTime * 9 + phase
    const f = 1 + Math.sin(t) * 0.08 + Math.sin(t * 2.3) * 0.06
    g.scale.set(s * (1 - (f - 1) * 0.5), s * f, s * (1 - (f - 1) * 0.5))
    g.rotation.z = Math.sin(t * 0.7) * 0.08
  })
  return (
    <group ref={ref} position={p}>
      <P flat g={G.sph(0.05, 12, 10)} m={M.flame(color, 0.85)} p={[0, 0.06, 0]} s={[1, 2.1, 1]} />
      <P flat g={G.sph(0.028, 10, 8)} m={M.flame(core, 1)} p={[0, 0.045, 0]} s={[1, 1.8, 1]} />
    </group>
  )
}

/** Soft additive halo sprite (cheap fake light). */
export function GlowSprite({ p = [0, 0, 0], size = 0.8, color = '#ffcf7a', opacity = 0.7, pulse = 0 }: { p?: V3; size?: number; color?: string; opacity?: number; pulse?: number }) {
  const ref = useRef<THREE.Sprite>(null)
  const matRef = useRef<THREE.SpriteMaterial>(null)
  const phase = usePhase()
  useFrame(({ clock }) => {
    if (!pulse || !ref.current || !matRef.current) return
    const k = 1 + Math.sin(clock.elapsedTime * 3 + phase) * pulse
    ref.current.scale.setScalar(size * k)
    matRef.current.opacity = opacity * (0.75 + 0.25 * k)
  })
  return (
    <sprite ref={ref} position={p} scale={size}>
      <spriteMaterial ref={matRef} map={T.radial()} color={color} transparent opacity={opacity} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
    </sprite>
  )
}

const hollyShape = () =>
  S.poly([
    [0, 0],
    [0.05, 0.04],
    [0.08, 0.02],
    [0.1, 0.07],
    [0.15, 0.05],
    [0.16, 0.1],
    [0.22, 0.09],
    [0.28, 0.13],
    [0.22, 0.16],
    [0.17, 0.2],
    [0.15, 0.15],
    [0.1, 0.18],
    [0.08, 0.13],
    [0.04, 0.14],
    [0.03, 0.08],
  ])
export const hollyGeo = () => G.extrude('holly', hollyShape, { depth: 0.015, bevelEnabled: false })

/** Holly sprig: two leaves + three berries. */
export function Holly({ p = [0, 0, 0], r = [0, 0, 0], s = 1 }: { p?: V3; r?: V3; s?: number }) {
  const leaf = M.std('#1f6b3a', 0.45)
  const berry = M.gloss(C.red, 0.2)
  return (
    <group position={p} rotation={r} scale={s}>
      <P g={hollyGeo()} m={leaf} p={[0.12, 0, 0]} r={[0.3, 0, -0.25]} />
      <P g={hollyGeo()} m={leaf} p={[-0.12, 0, 0]} r={[0.3, Math.PI, -0.25]} />
      <P g={G.sph(0.04, 12, 10)} m={berry} p={[0, 0.03, 0.04]} />
      <P g={G.sph(0.04, 12, 10)} m={berry} p={[0.05, 0.035, 0.0]} />
      <P g={G.sph(0.04, 12, 10)} m={berry} p={[-0.045, 0.04, 0.01]} />
    </group>
  )
}

/** Rising steam/smoke puffs. */
export function Puffs({ p = [0, 0, 0], count = 3, height = 0.6, size = 0.07, color = '#ffffff', opacity = 0.35, speed = 0.5 }: { p?: V3; count?: number; height?: number; size?: number; color?: string; opacity?: number; speed?: number }) {
  const refs = useRef<(THREE.Mesh | null)[]>([])
  const phase = usePhase()
  useFrame(({ clock }) => {
    const t = clock.elapsedTime * speed + phase
    refs.current.forEach((m, i) => {
      if (!m) return
      const k = (t + i / count) % 1
      m.position.set(Math.sin((t + i) * 2.1) * 0.05 * k, k * height, Math.cos((t + i) * 1.7) * 0.04 * k)
      const sc = size * (0.4 + k * 1.4) * Math.sin(Math.PI * Math.min(1, k * 1.15))
      m.scale.setScalar(Math.max(0.0001, sc / size))
    })
  })
  return (
    <group position={p}>
      {Array.from({ length: count }, (_, i) => (
        <mesh key={i} ref={(el) => { refs.current[i] = el }} geometry={G.ico(size, 1)} material={M.basic(color, opacity)} />
      ))}
    </group>
  )
}
