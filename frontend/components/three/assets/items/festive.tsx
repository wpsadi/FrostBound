'use client'
/** Items 1–20: classic festive collectibles. Each ~1u tall, centred on x/z, resting on y=0. */
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { C, G, M, P, S, T, rng, usePhase, type V2, type V3 } from './kit'
import { Flame, GlowSprite, Holly, Puffs } from './bits'

const PI = Math.PI

/* 1 ─ present */
function Present() {
  const ribbon = M.std(C.gold, 0.3, 0.6)
  const wrap = M.tex('present-wrap', T.stripes([C.red, '#d93c44'], 6, 0, [1, 1]), 0.5)
  return (
    <group>
      <P g={G.rbox(0.64, 0.5, 0.64, 0.03)} m={wrap} p={[0, 0.25, 0]} />
      <P g={G.rbox(0.7, 0.14, 0.7, 0.03)} m={M.std(C.green, 0.5)} p={[0, 0.55, 0]} />
      <P g={G.box(0.66, 0.52, 0.11)} m={ribbon} p={[0, 0.25, 0]} />
      <P g={G.box(0.11, 0.52, 0.66)} m={ribbon} p={[0, 0.25, 0]} />
      <P g={G.box(0.72, 0.15, 0.12)} m={ribbon} p={[0, 0.55, 0]} />
      <P g={G.box(0.12, 0.15, 0.72)} m={ribbon} p={[0, 0.55, 0]} />
      <P g={G.tor(0.12, 0.035, 8, 20)} m={ribbon} p={[-0.12, 0.72, 0]} r={[0, 0.3, 0.55]} s={[1, 0.75, 1]} />
      <P g={G.tor(0.12, 0.035, 8, 20)} m={ribbon} p={[0.12, 0.72, 0]} r={[0, -0.3, -0.55]} s={[1, 0.75, 1]} />
      <P g={G.sph(0.06, 12, 10)} m={ribbon} p={[0, 0.66, 0]} />
      {/* little kraft tag */}
      <P g={G.rbox(0.12, 0.08, 0.01, 0.005)} m={M.std(C.parchment, 0.8)} p={[0.2, 0.45, 0.33]} r={[0, 0, 0.3]} />
    </group>
  )
}

/* 2 ─ candy cane */
const canePts = (): V3[] => {
  const pts: V3[] = [
    [0, 0.03, 0],
    [0, 0.3, 0],
    [0, 0.55, 0],
    [0, 0.72, 0],
  ]
  for (let i = 1; i <= 8; i++) {
    const a = PI - (i / 8) * PI
    pts.push([0.17 + Math.cos(a) * 0.17, 0.72 + Math.sin(a) * 0.17, 0])
  }
  pts.push([0.35, 0.6, 0])
  return pts.map(([x, y, z]) => [x - 0.1, y, z] as V3)
}
function CandyCane() {
  const m = M.tex('candy', T.stripes(['#e0182d', '#ffffff', '#ffffff', '#3aa35b'], 5, 1, [3, 1]), 0.25, { metalness: 0.05 })
  return (
    <group>
      <P g={G.tube('cane', canePts(), 0.065, 80, 12)} m={m} />
      <P g={G.sph(0.065, 12, 8)} m={M.basic('#ffffff')} p={[-0.1, 0.03, 0]} />
      <P g={G.sph(0.065, 12, 8)} m={M.std('#e0182d', 0.3)} p={[0.25, 0.6, 0]} />
      <Holly p={[-0.02, 0.62, 0.06]} s={0.7} r={[0.4, 0, 0]} />
    </group>
  )
}

/* 3 ─ bell */
const bellProfile: V2[] = [
  [0, 0.82],
  [0.09, 0.81],
  [0.15, 0.75],
  [0.18, 0.62],
  [0.21, 0.45],
  [0.26, 0.28],
  [0.34, 0.14],
  [0.4, 0.07],
  [0.41, 0.04],
  [0.37, 0.03],
  [0.34, 0.08],
  [0.28, 0.18],
]
function Bell() {
  const gold = M.std(C.gold, 0.22, 1, { side: THREE.DoubleSide }, 'bell')
  const ref = useRef<THREE.Mesh>(null)
  useFrame(({ clock }) => {
    if (ref.current) ref.current.position.x = Math.sin(clock.elapsedTime * 2.2) * 0.04
  })
  return (
    <group>
      <P g={G.lathe('bell', bellProfile, 32)} m={gold} />
      <P g={G.tor(0.4, 0.025, 8, 40)} m={gold} p={[0, 0.06, 0]} r={[PI / 2, 0, 0]} />
      <mesh ref={ref} geometry={G.sph(0.08, 14, 10)} material={M.metal('#a7792c', 0.4)} position={[0, 0.12, 0]} castShadow />
      <P g={G.tor(0.08, 0.022, 8, 20)} m={gold} p={[0, 0.88, 0]} />
      <Holly p={[0, 0.78, 0.08]} r={[0.5, 0, 0]} s={0.9} />
    </group>
  )
}

/* 4 ─ ornament */
function Ornament() {
  const dots = G.merged('ornDots', () =>
    Array.from({ length: 14 }, (_, i) => {
      const a = (i / 14) * PI * 2
      return { g: G.sph(0.028, 8, 6), p: [Math.cos(a) * 0.3, 0.55, Math.sin(a) * 0.3] as V3 }
    }),
  )
  return (
    <group>
      <P g={G.sph(0.34, 32, 24)} m={M.gloss('#b3122a', 0.12)} p={[0, 0.38, 0]} />
      <P g={G.tor(0.34, 0.022, 8, 48)} m={M.metal(C.gold)} p={[0, 0.38, 0]} r={[PI / 2, 0, 0]} />
      <P g={dots} m={M.std('#ffffff', 0.4)} />
      <P g={G.tor(0.29, 0.018, 8, 48)} m={M.metal(C.gold)} p={[0, 0.22, 0]} r={[PI / 2, 0, 0]} />
      <P g={G.cyl(0.085, 0.085, 0.09, 16)} m={M.metal(C.gold, 0.35)} p={[0, 0.75, 0]} />
      <P g={G.tor(0.05, 0.012, 6, 16)} m={M.metal(C.silver)} p={[0, 0.83, 0]} />
    </group>
  )
}

/* 5 ─ mitten */
function Mitten() {
  const knit = M.std('#c22a33', 0.95)
  const cuff = M.std('#fbf6ee', 1)
  return (
    <group scale={1.25}>
      <P g={G.rbox(0.42, 0.17, 0.2, 0.07, 3)} m={cuff} p={[0, 0.085, 0]} />
      <P g={G.rbox(0.36, 0.48, 0.16, 0.08, 3)} m={knit} p={[0, 0.4, 0]} />
      <P g={G.rbox(0.12, 0.22, 0.13, 0.055, 3)} m={knit} p={[0.2, 0.36, 0]} r={[0, 0, -0.55]} />
      <P g={G.extrude('heart-s', () => S.heart(0.1), { depth: 0.02, bevelThickness: 0.01, bevelSize: 0.01 })} m={cuff} p={[-0.02, 0.42, 0.085]} />
      <P g={G.tor(0.06, 0.012, 6, 16)} m={M.std(C.gold, 0.4, 0.6)} p={[-0.15, 0.06, 0.1]} />
    </group>
  )
}

/* 6 ─ stocking */
const stockingShape = () => {
  const s = new THREE.Shape()
  s.moveTo(-0.15, 0.8)
  s.lineTo(0.15, 0.8)
  s.lineTo(0.15, 0.35)
  s.quadraticCurveTo(0.17, 0.22, 0.32, 0.18)
  s.quadraticCurveTo(0.42, 0.12, 0.38, 0.04)
  s.quadraticCurveTo(0.34, -0.02, 0.2, 0)
  s.lineTo(-0.02, 0)
  s.quadraticCurveTo(-0.17, 0, -0.15, 0.18)
  s.lineTo(-0.15, 0.8)
  return s
}
function Stocking() {
  return (
    <group position={[0.06, 0, 0]}>
      <P g={G.extrude('stocking', stockingShape, { depth: 0.14, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 3 })} m={M.std('#b81d2a', 0.85)} p={[0, 0.43, 0]} />
      <P g={G.rbox(0.4, 0.18, 0.24, 0.08, 3)} m={M.std('#fdf9f2', 1)} p={[-0.115, 0.79, 0]} />
      <P g={G.tor(0.06, 0.014, 6, 16)} m={M.std(C.green, 0.6)} p={[-0.28, 0.9, 0]} />
      <P g={G.extrude('star-s', () => S.star(5, 0.08, 0.035), { depth: 0.02, bevelThickness: 0.01, bevelSize: 0.008 })} m={M.metal(C.gold)} p={[-0.11, 0.5, 0.11]} />
      {/* peeking candy cane */}
      <P g={G.cyl(0.025, 0.025, 0.2, 8)} m={M.std('#ffffff', 0.3)} p={[-0.05, 0.93, 0]} r={[0, 0, -0.2]} />
      <P g={G.tor(0.05, 0.025, 8, 12, PI)} m={M.std('#e0182d', 0.3)} p={[-0.02, 1.02, 0]} r={[0, 0, -0.2]} />
    </group>
  )
}

/* 7 ─ star */
function Star() {
  const ref = useRef<THREE.Group>(null)
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.y += dt * 0.6
  })
  return (
    <group>
      <group ref={ref} position={[0, 0.43, 0]}>
        <P g={G.extrude('star-big', () => S.star(5, 0.44, 0.19), { depth: 0.1, bevelThickness: 0.05, bevelSize: 0.035, bevelSegments: 2 })} m={M.std(C.gold, 0.2, 0.9, { emissive: '#ffb000', emissiveIntensity: 0.45 })} />
      </group>
      <GlowSprite p={[0, 0.45, 0]} size={1.2} opacity={0.4} pulse={0.15} />
    </group>
  )
}

/* 8 ─ lantern */
function Lantern() {
  const frame = M.std('#28463a', 0.4, 0.8)
  const glass = M.std('#ffd59a', 0.1, 0, { emissive: '#ffb347', emissiveIntensity: 0.7, transparent: true, opacity: 0.45, depthWrite: false }, 'lanternglass')
  return (
    <group>
      <P g={G.cyl(0.22, 0.24, 0.06, 4)} m={frame} p={[0, 0.03, 0]} r={[0, PI / 4, 0]} />
      <P g={G.cyl(0.055, 0.055, 0.14, 12)} m={M.std(C.cream, 0.6)} p={[0, 0.13, 0]} />
      <Flame p={[0, 0.2, 0]} s={0.9} />
      <P flat g={G.cyl(0.17, 0.17, 0.42, 4, true)} m={glass} p={[0, 0.27, 0]} r={[0, PI / 4, 0]} />
      {[0, 1, 2, 3].map((i) => (
        <P key={i} g={G.box(0.035, 0.46, 0.035)} m={frame} p={[Math.cos((i * PI) / 2) * 0.17, 0.27, Math.sin((i * PI) / 2) * 0.17]} />
      ))}
      <P g={G.cone(0.29, 0.2, 4)} m={frame} p={[0, 0.58, 0]} r={[0, PI / 4, 0]} />
      <P g={G.sph(0.04, 10, 8)} m={M.metal(C.brass)} p={[0, 0.69, 0]} />
      <P g={G.tor(0.09, 0.016, 6, 16, PI)} m={frame} p={[0, 0.72, 0]} />
      <GlowSprite p={[0, 0.27, 0]} size={1.1} opacity={0.55} pulse={0.08} />
    </group>
  )
}

/* 9 ─ cookie (with a bite!) */
const cookieShape = () => {
  const R = 0.4
  const p = (a: number, r: number) => [Math.cos(a) * r, Math.sin(a) * r] as const
  const s = new THREE.Shape()
  s.absarc(0, 0, R, 0.9, 0.3 + PI * 2, false)
  s.quadraticCurveTo(...p(0.45, R * 0.68), ...p(0.6, R * 0.86))
  s.quadraticCurveTo(...p(0.75, R * 0.68), ...p(0.9, R))
  return s
}
function Cookie() {
  const chips = G.merged('chips', () => {
    const r = rng(7)
    return Array.from({ length: 16 }, (_, i) => {
      const a = r() * PI * 2
      const d = 0.05 + r() * 0.26
      const side = i % 2 ? 1 : -1
      return { g: G.dodec(0.035), p: [Math.cos(a) * d, Math.sin(a) * d, side * 0.075] as V3, r: [r(), r(), r()] as V3 }
    }).filter((c) => !(c.p[0] > 0.12 && c.p[1] > 0.1))
  })
  const drizzle = G.tube(
    'drizzle',
    Array.from({ length: 9 }, (_, i) => [-0.28 + i * 0.065, (i % 2 ? 0.12 : -0.1) - i * 0.015, 0.085] as V3),
    0.014,
    80,
    6,
  )
  return (
    <group position={[0, 0.45, 0]} rotation={[-0.12, 0, 0]}>
      <P g={G.extrude('cookie', cookieShape, { depth: 0.1, bevelThickness: 0.04, bevelSize: 0.035, bevelSegments: 3, curveSegments: 24 })} m={M.std('#c98b4c', 0.9)} />
      <P g={chips} m={M.std(C.choco, 0.6)} />
      <P g={drizzle} m={M.std('#fffaf0', 0.35)} />
    </group>
  )
}

/* 10 ─ mug of cocoa */
const mugProfile: V2[] = [
  [0, 0.0],
  [0.22, 0.0],
  [0.25, 0.04],
  [0.26, 0.5],
  [0.235, 0.52],
  [0.215, 0.5],
  [0.205, 0.1],
  [0, 0.1],
]
function Mug() {
  const tex = T.custom('mugtex', 256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#c93a34'
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, h * 0.62, w, 6)
    ctx.fillRect(0, h * 0.3, w, 6)
    ctx.font = '26px serif'
    for (let i = 0; i < 6; i++) ctx.fillText('❄', i * (w / 6) + 6, h * 0.55)
  })
  const body = M.tex('mug', tex, 0.35, { side: THREE.DoubleSide })
  return (
    <group>
      <P g={G.lathe('mug', mugProfile, 32)} m={body} />
      <P g={G.tor(0.12, 0.035, 8, 16, PI)} m={M.std('#c93a34', 0.35)} p={[0.25, 0.27, 0]} r={[0, 0, -PI / 2]} />
      <P g={G.circle(0.212, 24)} m={M.std(C.choco, 0.2)} p={[0, 0.44, 0]} r={[-PI / 2, 0, 0]} />
      <P g={G.tor(0.12, 0.06, 10, 20)} m={M.std('#fffaf2', 0.9)} p={[0, 0.48, 0]} r={[PI / 2, 0, 0]} />
      <P g={G.tor(0.07, 0.045, 10, 16)} m={M.std('#fffaf2', 0.9)} p={[0, 0.55, 0]} r={[PI / 2, 0, 0.6]} />
      <P g={G.cone(0.05, 0.1, 10)} m={M.std('#fffaf2', 0.9)} p={[0, 0.62, 0]} />
      <P g={G.rbox(0.07, 0.07, 0.07, 0.015)} m={M.std('#ffe7ef', 0.9)} p={[0.14, 0.47, 0.05]} r={[0.3, 0.5, 0]} />
      <P g={G.rbox(0.07, 0.07, 0.07, 0.015)} m={M.std('#ffffff', 0.9)} p={[-0.12, 0.47, -0.08]} r={[0.6, 0.2, 0.2]} />
      <P flat g={G.sph(0.018, 6, 4)} m={M.std(C.red, 0.4)} p={[0, 0.675, 0]} />
      <Puffs p={[0, 0.6, 0]} count={4} height={0.55} size={0.06} />
    </group>
  )
}

/* 11 ─ key */
function Key() {
  const gold = M.metal('#d9a93f', 0.3)
  return (
    <group rotation={[0, 0, 0.12]}>
      <P g={G.cyl(0.035, 0.035, 0.56, 10)} m={gold} p={[0, 0.3, 0]} />
      <P g={G.box(0.15, 0.05, 0.05)} m={gold} p={[0.07, 0.07, 0]} />
      <P g={G.box(0.1, 0.05, 0.05)} m={gold} p={[0.05, 0.17, 0]} />
      <P g={G.box(0.06, 0.04, 0.05)} m={gold} p={[0.1, 0.12, 0]} />
      <P g={G.tor(0.05, 0.02, 8, 16)} m={gold} p={[0, 0.58, 0]} r={[PI / 2, 0, 0]} />
      <P g={G.tor(0.15, 0.035, 10, 32)} m={gold} p={[0, 0.74, 0]} />
      {[0, 1, 2].map((i) => {
        const a = (i / 3) * PI * 2 + PI / 2
        return <P key={i} g={G.tor(0.05, 0.016, 6, 16)} m={gold} p={[Math.cos(a) * 0.06, 0.74 + Math.sin(a) * 0.06, 0]} />
      })}
      <P g={G.oct(0.04)} m={M.gloss('#d4143c', 0.05)} p={[0, 0.74, 0]} />
      <P g={G.tor(0.04, 0.012, 6, 12)} m={M.std(C.red, 0.5)} p={[-0.07, 0.6, 0.03]} r={[0, 0, 0.8]} />
      <P g={G.tor(0.04, 0.012, 6, 12)} m={M.std(C.red, 0.5)} p={[0.07, 0.6, 0.03]} r={[0, 0, -0.8]} />
    </group>
  )
}

/* 12 ─ book */
function Book() {
  const leather = M.std('#2a5a44', 0.65)
  const gold = M.metal(C.gold, 0.35)
  return (
    <group rotation={[0, -0.35, 0]} scale={1.2}>
      <P g={G.rbox(0.5, 0.7, 0.045, 0.015)} m={leather} p={[0, 0.35, 0.105]} />
      <P g={G.rbox(0.5, 0.7, 0.045, 0.015)} m={leather} p={[0, 0.35, -0.105]} />
      <P g={G.cyl(0.12, 0.12, 0.7, 12, false)} m={leather} p={[-0.25, 0.35, 0]} s={[0.35, 1, 1]} />
      <P g={G.box(0.47, 0.66, 0.17)} m={M.std(C.cream, 0.9)} p={[0.015, 0.35, 0]} />
      <P g={G.extrude('star-b', () => S.star(4, 0.09, 0.03), { depth: 0.01, bevelThickness: 0.005, bevelSize: 0.005 })} m={gold} p={[0.03, 0.42, 0.135]} />
      <P g={G.tor(0.12, 0.008, 6, 32)} m={gold} p={[0.03, 0.42, 0.13]} />
      {[0.1, 0.6].map((y) => (
        <P key={y} g={G.box(0.06, 0.06, 0.26)} m={gold} p={[0.23, y, 0]} />
      ))}
      <P g={G.box(0.035, 0.18, 0.01)} m={M.std(C.red, 0.6)} p={[0.12, 0.71, 0.03]} r={[0, 0, 0.1]} />
    </group>
  )
}

/* 13 ─ scarf */
const scarfRing = (): V3[] => {
  const pts: V3[] = []
  for (let i = 0; i <= 28; i++) {
    const a = (i / 28) * PI * 3.4 + PI / 2
    pts.push([Math.cos(a) * 0.2, 0.58 + i * 0.006, Math.sin(a) * 0.2])
  }
  pts.push([0.0, 0.5, 0.27], [0.02, 0.3, 0.27], [0.03, 0.1, 0.24])
  return pts
}
function Scarf() {
  const knit = M.tex('scarf', T.stripes([C.red, C.cream, '#2f8a55', C.cream], 1, 0, [14, 1]), 0.95)
  const tail = G.tube('scarfTail', [[0.16, 0.6, 0.12], [0.18, 0.45, 0.22], [0.15, 0.28, 0.25], [0.16, 0.14, 0.24]], 0.07, 24, 10)
  const fringe = G.merged('fringe', () =>
    Array.from({ length: 6 }, (_, i) => ({ g: G.cyl(0.008, 0.008, 0.09, 4), p: [-0.04 + i * 0.016, 0, 0] as V3 })),
  )
  return (
    <group>
      <P g={G.tube('scarf', scarfRing(), 0.075, 120, 10)} m={knit} />
      <P g={tail} m={knit} />
      <P g={fringe} m={M.std(C.cream, 1)} p={[0.03, 0.03, 0.24]} />
      <P g={fringe} m={M.std(C.cream, 1)} p={[0.16, 0.06, 0.24]} />
    </group>
  )
}

/* 14 ─ pinecone */
function Pinecone() {
  const scales = G.merged('pinecone', () =>
    Array.from({ length: 80 }, (_, i) => {
      const t = i / 80
      const a = i * 2.39996
      const r = Math.sin(PI * (t * 0.88 + 0.08)) * 0.24 + 0.02
      return {
        g: G.sph(0.08, 8, 6),
        p: [Math.cos(a) * r, 0.08 + t * 0.66, Math.sin(a) * r] as V3,
        r: [0, -a, 0.55] as V3,
        s: [1.15 - t * 0.4, 0.42, 0.85 - t * 0.3] as V3,
      }
    }),
  )
  return (
    <group>
      <P g={G.sph(0.18, 14, 12)} m={M.std('#4b2e1a', 0.9)} p={[0, 0.42, 0]} s={[1, 2, 1]} />
      <P g={scales} m={M.std('#8a5a33', 0.85)} />
      <P g={G.cyl(0.025, 0.03, 0.1, 6)} m={M.std('#5a3a1e', 0.9)} p={[0, 0.8, 0]} />
      <P g={G.hemi(0.1, 12, 6)} m={M.std(C.snow, 0.9)} p={[0, 0.72, 0]} s={[1.2, 0.5, 1.2]} />
    </group>
  )
}

/* 15 ─ snowglobe */
const globeBase: V2[] = [
  [0, 0],
  [0.36, 0],
  [0.38, 0.03],
  [0.35, 0.15],
  [0.29, 0.2],
  [0, 0.2],
]
function SnowFlakes({ radius = 0.3, count = 70, center = [0, 0, 0] as V3, size = 0.03 }: { radius?: number; count?: number; center?: V3; size?: number }) {
  const ref = useRef<THREE.Points>(null)
  const phase = usePhase()
  const { geom, seeds } = useMemo(() => {
    const r = rng(Math.floor(phase * 100000) + 1)
    const pos = new Float32Array(count * 3)
    const seeds = Array.from({ length: count }, () => ({ a: r() * PI * 2, d: Math.sqrt(r()) * radius * 0.85, y: r(), sp: 0.08 + r() * 0.12 }))
    const geom = new THREE.BufferGeometry()
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    return { geom, seeds }
  }, [count, radius, phase])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if (!ref.current) return
    const pos = ref.current.geometry.attributes.position as THREE.BufferAttribute
    seeds.forEach((s, i) => {
      const y = 1 - ((s.y + t * s.sp) % 1)
      const a = s.a + t * 0.4 + y * 2
      const hy = (y * 2 - 1) * radius * 0.85
      const maxd = Math.sqrt(Math.max(0, radius * radius - hy * hy)) * 0.9
      const d = Math.min(s.d, maxd)
      pos.setXYZ(i, Math.cos(a) * d, hy, Math.sin(a) * d)
    })
    pos.needsUpdate = true
  })
  return (
    <points ref={ref} geometry={geom} position={center}>
      <pointsMaterial color="#ffffff" size={size} sizeAttenuation transparent opacity={0.95} depthWrite={false} />
    </points>
  )
}
function Snowglobe() {
  return (
    <group>
      <P g={G.lathe('globebase', globeBase, 32)} m={M.gloss('#7b1d22', 0.3)} />
      <P g={G.tor(0.37, 0.015, 6, 40)} m={M.metal(C.gold)} p={[0, 0.03, 0]} r={[PI / 2, 0, 0]} />
      <P g={G.tor(0.3, 0.015, 6, 40)} m={M.metal(C.gold)} p={[0, 0.19, 0]} r={[PI / 2, 0, 0]} />
      <P g={G.box(0.14, 0.05, 0.01)} m={M.metal(C.gold)} p={[0, 0.1, 0.355]} r={[-0.3, 0, 0]} />
      <P g={G.cyl(0.25, 0.25, 0.06, 24)} m={M.std(C.snow, 0.9)} p={[0, 0.24, 0]} />
      <P g={G.cone(0.08, 0.22, 8)} m={M.std(C.pine, 0.7)} p={[-0.1, 0.38, -0.02]} />
      <P g={G.cone(0.055, 0.16, 8)} m={M.std(C.pine, 0.7)} p={[-0.17, 0.35, 0.08]} />
      <P g={G.box(0.12, 0.1, 0.1)} m={M.std('#d48a4e', 0.8)} p={[0.1, 0.32, 0]} />
      <P g={G.cone(0.1, 0.08, 4)} m={M.std(C.red, 0.6)} p={[0.1, 0.41, 0]} r={[0, PI / 4, 0]} />
      <P flat g={G.box(0.04, 0.04, 0.01)} m={M.glow('#ffc65c', 2)} p={[0.1, 0.32, 0.051]} />
      <SnowFlakes center={[0, 0.5, 0]} radius={0.32} />
      <mesh geometry={G.sph(0.36, 40, 28)} material={M.glass('#eaf6ff', { thickness: 0.08, roughness: 0, ior: 1.3, depthWrite: false })} renderOrder={2} position={[0, 0.52, 0]} />
    </group>
  )
}

/* 16 ─ candle */
const dishProfile: V2[] = [
  [0, 0],
  [0.3, 0],
  [0.33, 0.04],
  [0.31, 0.06],
  [0.27, 0.04],
  [0, 0.04],
]
function Candle() {
  const drips = G.merged('drips', () =>
    Array.from({ length: 6 }, (_, i) => {
      const a = (i / 6) * PI * 2 + 0.3
      const len = 0.8 + ((i * 37) % 5) * 0.25
      return { g: G.sph(0.03, 8, 6), p: [Math.cos(a) * 0.115, 0.58 - len * 0.04, Math.sin(a) * 0.115] as V3, s: [1, len * 1.6, 1] as V3 }
    }),
  )
  return (
    <group>
      <P g={G.lathe('dish', dishProfile, 28)} m={M.metal(C.brass, 0.3)} />
      <P g={G.tor(0.07, 0.018, 6, 16)} m={M.metal(C.brass, 0.3)} p={[0.36, 0.05, 0]} r={[0, 0, PI / 2]} />
      <P g={G.cyl(0.12, 0.125, 0.55, 20)} m={M.std('#b3202a', 0.55)} p={[0, 0.315, 0]} />
      <P g={G.cyl(0.11, 0.12, 0.02, 20)} m={M.std('#d0313b', 0.4)} p={[0, 0.595, 0]} />
      <P g={drips} m={M.std('#c42a34', 0.4)} />
      <P g={G.cyl(0.008, 0.008, 0.06, 4)} m={M.std(C.black, 0.9)} p={[0, 0.62, 0]} />
      <Flame p={[0, 0.63, 0]} s={1.3} />
      <GlowSprite p={[0, 0.72, 0]} size={0.9} opacity={0.6} pulse={0.12} />
    </group>
  )
}

/* 17 ─ teddy */
function Teddy() {
  const fur = M.std('#a0663a', 1)
  const light = M.std('#e0b48a', 1)
  const dark = M.gloss('#1a1010', 0.2)
  return (
    <group>
      <P g={G.sph(0.24, 20, 16)} m={fur} p={[0, 0.3, 0]} s={[1, 1.08, 0.9]} />
      <P g={G.sph(0.15, 16, 12)} m={light} p={[0, 0.27, 0.12]} s={[1, 1, 0.55]} />
      <P g={G.sph(0.19, 20, 16)} m={fur} p={[0, 0.66, 0]} />
      {[-1, 1].map((x) => (
        <group key={x}>
          <P g={G.sph(0.07, 12, 10)} m={fur} p={[x * 0.14, 0.8, -0.02]} />
          <P g={G.sph(0.04, 10, 8)} m={light} p={[x * 0.14, 0.8, 0.03]} s={[1, 1, 0.5]} />
          <P g={G.sph(0.024, 10, 8)} m={dark} p={[x * 0.07, 0.71, 0.165]} />
          <P g={G.sph(0.08, 12, 10)} m={fur} p={[x * 0.24, 0.38, 0.05]} r={[0, 0, x * 0.6]} s={[1, 1.7, 1]} />
          <P g={G.sph(0.1, 12, 10)} m={fur} p={[x * 0.14, 0.1, 0.1]} s={[1, 0.85, 1.35]} />
          <P g={G.sph(0.06, 10, 8)} m={light} p={[x * 0.14, 0.1, 0.23]} s={[1, 1, 0.4]} />
          <P g={G.cone(0.055, 0.09, 4)} m={M.std(C.red, 0.5)} p={[x * 0.05, 0.49, 0.14]} r={[0, 0, (x * PI) / 2]} />
        </group>
      ))}
      <P g={G.sph(0.03, 8, 6)} m={M.std(C.red, 0.5)} p={[0, 0.49, 0.15]} />
      <P g={G.sph(0.08, 14, 10)} m={light} p={[0, 0.62, 0.15]} s={[1, 0.8, 0.8]} />
      <P g={G.sph(0.03, 10, 8)} m={dark} p={[0, 0.65, 0.22]} s={[1.2, 0.9, 1]} />
      <P flat g={G.circle(0.035, 12)} m={M.basic('#ff9aa8', 0.6)} p={[0.11, 0.62, 0.16]} r={[0, 0.6, 0]} />
      <P flat g={G.circle(0.035, 12)} m={M.basic('#ff9aa8', 0.6)} p={[-0.11, 0.62, 0.16]} r={[0, -0.6, 0]} />
    </group>
  )
}

/* 18 ─ toy train */
function Train() {
  const wheels = useRef<THREE.Group>(null)
  useFrame((_, dt) => {
    wheels.current?.children.forEach((w) => (w.rotation.z -= dt * 3))
  })
  const red = M.gloss('#c0272d', 0.25)
  const green = M.gloss('#1f6b45', 0.25)
  const black = M.std(C.black, 0.5, 0.4)
  const gold = M.metal(C.gold)
  return (
    <group scale={1.15} position={[0.02, 0, 0]}>
      <P g={G.box(0.68, 0.08, 0.26)} m={black} p={[0, 0.14, 0]} />
      <group ref={wheels}>
        {[-0.22, 0, 0.2].flatMap((x) =>
          [-1, 1].map((z) => (
            <group key={`${x}${z}`} position={[x, 0.1, z * 0.14]}>
              <P g={G.cyl(0.1, 0.1, 0.04, 16)} m={red} r={[PI / 2, 0, 0]} />
              <P g={G.box(0.17, 0.02, 0.045)} m={gold} />
            </group>
          )),
        )}
      </group>
      <P g={G.cyl(0.14, 0.14, 0.42, 20)} m={green} p={[0.08, 0.32, 0]} r={[0, 0, PI / 2]} />
      {[-0.05, 0.12, 0.26].map((x) => (
        <P key={x} g={G.tor(0.142, 0.012, 6, 24)} m={gold} p={[x, 0.32, 0]} r={[0, PI / 2, 0]} />
      ))}
      <P g={G.cyl(0.14, 0.14, 0.03, 20)} m={black} p={[0.3, 0.32, 0]} r={[0, 0, PI / 2]} />
      <P flat g={G.sph(0.035, 10, 8)} m={M.glow('#fff0a8', 2.5)} p={[0.31, 0.36, 0]} />
      <P g={G.cyl(0.05, 0.07, 0.16, 12)} m={black} p={[0.22, 0.52, 0]} />
      <P g={G.cyl(0.08, 0.05, 0.05, 12)} m={black} p={[0.22, 0.62, 0]} />
      <P g={G.sph(0.06, 12, 8)} m={gold} p={[0.05, 0.46, 0]} />
      <P g={G.rbox(0.26, 0.34, 0.3, 0.03)} m={red} p={[-0.22, 0.38, 0]} />
      <P g={G.rbox(0.34, 0.05, 0.38, 0.02)} m={black} p={[-0.22, 0.57, 0]} />
      {[-1, 1].map((z) => (
        <P key={z} flat g={G.box(0.12, 0.1, 0.01)} m={M.glow('#ffcf6b', 1.4)} p={[-0.22, 0.43, z * 0.152]} />
      ))}
      <P g={G.cone(0.13, 0.14, 4)} m={gold} p={[0.38, 0.1, 0]} r={[0, 0, -PI / 2]} s={[1, 1, 1.2]} />
      <Puffs p={[0.22, 0.66, 0]} count={4} height={0.5} size={0.06} color="#f0f0f5" opacity={0.6} speed={0.6} />
    </group>
  )
}

/* 19 ─ nutcracker */
function Nutcracker() {
  const red = M.std('#b5202b', 0.5)
  const gold = M.metal(C.gold)
  const white = M.std('#fbfbf7', 0.8)
  const black = M.gloss('#18181d', 0.3)
  const skin = M.std(C.skin, 0.7)
  return (
    <group>
      <P g={G.cyl(0.18, 0.2, 0.06, 20)} m={M.std('#2a5a44', 0.5)} p={[0, 0.03, 0]} />
      {[-1, 1].map((x) => (
        <group key={x}>
          <P g={G.cyl(0.05, 0.05, 0.24, 10)} m={M.std('#2c3f7a', 0.6)} p={[x * 0.06, 0.2, 0]} />
          <P g={G.rbox(0.09, 0.08, 0.14, 0.03)} m={black} p={[x * 0.06, 0.1, 0.02]} />
          <P g={G.cyl(0.04, 0.035, 0.26, 10)} m={red} p={[x * 0.16, 0.45, 0]} r={[0, 0, x * 0.18]} />
          <P g={G.sph(0.04, 10, 8)} m={white} p={[x * 0.185, 0.31, 0]} />
          <P g={G.sph(0.05, 10, 8)} m={gold} p={[x * 0.13, 0.57, 0]} s={[1.3, 0.6, 1]} />
          <P flat g={G.sph(0.02, 8, 6)} m={black} p={[x * 0.04, 0.71, 0.1]} />
          <P flat g={G.circle(0.025, 10)} m={M.basic('#ff8a8a', 0.7)} p={[x * 0.07, 0.68, 0.1]} />
        </group>
      ))}
      <P g={G.cyl(0.12, 0.13, 0.28, 20)} m={red} p={[0, 0.44, 0]} />
      <P g={G.cyl(0.132, 0.132, 0.04, 20)} m={white} p={[0, 0.36, 0]} />
      <P g={G.box(0.05, 0.04, 0.02)} m={gold} p={[0, 0.36, 0.13]} />
      {[0.42, 0.48, 0.54].map((y) => (
        <P key={y} flat g={G.sph(0.015, 8, 6)} m={gold} p={[0, y, 0.125]} />
      ))}
      <P g={G.cyl(0.1, 0.1, 0.16, 20)} m={skin} p={[0, 0.66, 0]} />
      <P g={G.rbox(0.14, 0.07, 0.08, 0.02)} m={white} p={[0, 0.6, 0.07]} />
      <P g={G.cone(0.09, 0.14, 12)} m={white} p={[0, 0.56, 0.06]} r={[PI, 0, 0]} />
      <P g={G.cyl(0.02, 0.02, 0.15, 8)} m={white} p={[0, 0.645, 0.1]} r={[0, 0, PI / 2]} />
      <P g={G.sph(0.022, 8, 6)} m={M.std('#e89a7a', 0.6)} p={[0, 0.67, 0.105]} />
      <P g={G.cyl(0.105, 0.1, 0.22, 20)} m={black} p={[0, 0.85, 0]} />
      <P g={G.cyl(0.108, 0.108, 0.04, 20)} m={gold} p={[0, 0.77, 0]} />
      <P g={G.extrude('star-n', () => S.star(5, 0.04, 0.018), { depth: 0.01, bevelEnabled: false })} m={gold} p={[0, 0.86, 0.105]} />
      <P g={G.sph(0.05, 10, 8)} m={M.std(C.red, 0.6)} p={[0, 0.98, 0]} s={[0.7, 1.4, 0.7]} />
    </group>
  )
}

/* 20 ─ gingerbread */
function Gingerbread() {
  const dough = M.std(C.ginger, 0.85)
  const icing = M.std('#fffdf6', 0.4)
  const squiggle = (k: string, x: number, y: number, rz: number) => (
    <P key={k} g={G.tube('squig', [[-0.05, 0, 0], [-0.025, 0.02, 0], [0, -0.02, 0], [0.025, 0.02, 0], [0.05, 0, 0]], 0.011, 24, 5)} m={icing} p={[x, y, 0.045]} r={[0, 0, rz]} />
  )
  return (
    <group>
      <P g={G.cyl(0.17, 0.17, 0.08, 24)} m={dough} p={[0, 0.72, 0]} r={[PI / 2, 0, 0]} />
      <P g={G.rbox(0.32, 0.36, 0.08, 0.04)} m={dough} p={[0, 0.42, 0]} />
      <P g={G.rbox(0.66, 0.13, 0.08, 0.06)} m={dough} p={[0, 0.5, 0]} r={[0, 0, 0]} />
      <P g={G.rbox(0.14, 0.32, 0.08, 0.06)} m={dough} p={[-0.09, 0.17, 0]} r={[0, 0, -0.18]} />
      <P g={G.rbox(0.14, 0.32, 0.08, 0.06)} m={dough} p={[0.09, 0.17, 0]} r={[0, 0, 0.18]} />
      {squiggle('a', -0.27, 0.5, PI / 2)}
      {squiggle('b', 0.27, 0.5, PI / 2)}
      {squiggle('c', -0.12, 0.07, 0.2)}
      {squiggle('d', 0.12, 0.07, -0.2)}
      <P flat g={G.sph(0.022, 8, 6)} m={M.std(C.choco, 0.4)} p={[-0.06, 0.76, 0.045]} />
      <P flat g={G.sph(0.022, 8, 6)} m={M.std(C.choco, 0.4)} p={[0.06, 0.76, 0.045]} />
      <P g={G.tor(0.06, 0.012, 6, 16, PI)} m={icing} p={[0, 0.69, 0.045]} r={[0, 0, PI]} />
      {[
        ['#e0182d', 0.46],
        ['#2f9a55', 0.38],
        ['#e0182d', 0.3],
      ].map(([c, y]) => (
        <P key={y} g={G.sph(0.03, 10, 8)} m={M.gloss(c as string, 0.15)} p={[0, y as number, 0.05]} s={[1, 1, 0.7]} />
      ))}
      <P g={G.cone(0.04, 0.07, 4)} m={M.std('#2f9a55', 0.5)} p={[-0.04, 0.565, 0.05]} r={[0, 0, PI / 2]} />
      <P g={G.cone(0.04, 0.07, 4)} m={M.std('#2f9a55', 0.5)} p={[0.04, 0.565, 0.05]} r={[0, 0, -PI / 2]} />
    </group>
  )
}

export const FESTIVE = {
  present: Present,
  candycane: CandyCane,
  bell: Bell,
  ornament: Ornament,
  mitten: Mitten,
  stocking: Stocking,
  star: Star,
  lantern: Lantern,
  cookie: Cookie,
  mug: Mug,
  key: Key,
  book: Book,
  scarf: Scarf,
  pinecone: Pinecone,
  snowglobe: Snowglobe,
  candle: Candle,
  teddy: Teddy,
  train: Train,
  nutcracker: Nutcracker,
  gingerbread: Gingerbread,
} as const

export { SnowFlakes }
