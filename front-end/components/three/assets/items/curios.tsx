'use client'
/** Items 21–40: wreaths, curios and keepsakes. Each ~1u tall, centred on x/z, resting on y=0. */
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { C, G, M, P, S, T, geo, mat, rng, type V2, type V3 } from './kit'
import { GlowSprite, Holly } from './bits'

const PI = Math.PI

const satin = (color: string) =>
  mat(`satin${color}`, () => new THREE.MeshPhysicalMaterial({ color, roughness: 0.35, sheen: 1, sheenColor: new THREE.Color('#ffd0d8'), sheenRoughness: 0.4 }))

function Bow({ p = [0, 0, 0], s = 1, color = '#d01c35' }: { p?: V3; s?: number; color?: string }) {
  const m = satin(color)
  return (
    <group position={p} scale={s}>
      <P g={G.tor(0.09, 0.035, 8, 18)} m={m} p={[-0.1, 0.02, 0]} r={[0, 0.2, 0.35]} s={[1.3, 0.8, 1]} />
      <P g={G.tor(0.09, 0.035, 8, 18)} m={m} p={[0.1, 0.02, 0]} r={[0, -0.2, -0.35]} s={[1.3, 0.8, 1]} />
      <P g={G.rbox(0.07, 0.07, 0.06, 0.02)} m={m} />
      <P g={G.box(0.045, 0.16, 0.015)} m={m} p={[-0.04, -0.09, 0]} r={[0, 0, -0.3]} />
      <P g={G.box(0.045, 0.16, 0.015)} m={m} p={[0.04, -0.09, 0]} r={[0, 0, 0.3]} />
    </group>
  )
}

/* 21 ─ wreath */
function Wreath() {
  const needles = G.merged('wreathNeedles', () => {
    const r = rng(21)
    return Array.from({ length: 110 }, () => {
      const a = r() * PI * 2
      const b = r() * PI * 2
      const R = 0.32 + Math.cos(b) * 0.09
      return {
        g: G.cone(0.045, 0.16, 4),
        p: [Math.cos(a) * R, Math.sin(a) * R, Math.sin(b) * 0.08] as V3,
        r: [r() * PI, r() * PI, r() * PI] as V3,
      }
    })
  })
  const berries = G.merged('wreathBerries', () =>
    Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * PI * 2 + 0.2
      return { g: G.sph(0.035, 10, 8), p: [Math.cos(a) * (0.32 + (i % 2) * 0.06), Math.sin(a) * (0.32 + (i % 2) * 0.06), 0.09] as V3 }
    }),
  )
  const bulbs = G.merged('wreathBulbs', () =>
    Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * PI * 2 + 0.5
      return { g: G.sph(0.022, 8, 6), p: [Math.cos(a) * 0.27, Math.sin(a) * 0.27, 0.08] as V3 }
    }),
  )
  return (
    <group position={[0, 0.47, 0]}>
      <P g={G.tor(0.32, 0.08, 10, 36)} m={M.std(C.darkPine, 0.8)} />
      <P g={needles} m={M.std('#2a7a4b', 0.7)} />
      <P g={berries} m={M.gloss('#c4122a', 0.15)} />
      <P flat g={bulbs} m={M.glow('#ffd27a', 2.2)} />
      <Bow p={[0, -0.36, 0.1]} s={1.3} />
      <P g={G.sph(0.05, 10, 8)} m={M.std('#7a4a2a', 0.9)} p={[0.3, 0.2, 0.08]} s={[1, 1.4, 1]} />
      <P g={G.sph(0.05, 10, 8)} m={M.std('#7a4a2a', 0.9)} p={[-0.32, 0.12, 0.08]} s={[1, 1.4, 1]} />
    </group>
  )
}

/* 22 ─ hat (bobble beanie) */
const hatProfile: V2[] = [
  [0, 0.66],
  [0.12, 0.645],
  [0.22, 0.58],
  [0.28, 0.47],
  [0.305, 0.34],
  [0.31, 0.2],
]
function Hat() {
  const bands = T.custom('hatbands', 32, 256, (ctx, w, h) => {
    const cols = ['#2f6fb0', '#f4efe6', '#c8262f', '#f4efe6']
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = cols[i % cols.length]
      ctx.fillRect(0, (i * h) / 8, w, h / 8)
    }
  })
  const rib = T.stripes(['#e9e2d4', '#ffffff'], 24, 0, [1, 1])
  const pom = useRef<THREE.Mesh>(null)
  useFrame(({ clock }) => {
    if (pom.current) pom.current.position.x = Math.sin(clock.elapsedTime * 2) * 0.015
  })
  return (
    <group>
      <P g={G.lathe('hat', hatProfile, 28)} m={M.tex('hat', bands, 0.95, { side: THREE.DoubleSide })} />
      <P g={G.cyl(0.33, 0.33, 0.2, 28)} m={M.tex('hatrib', rib, 1)} p={[0, 0.1, 0]} />
      <mesh ref={pom} geometry={G.ico(0.13, 1)} material={M.std('#fbfaf6', 1, 0, { flatShading: true }, 'pom')} position={[0, 0.74, 0]} castShadow />
      <P g={G.rbox(0.1, 0.07, 0.01, 0.01)} m={M.std(C.lightWood, 0.7)} p={[0.2, 0.1, 0.27]} r={[0, 0.65, 0]} />
    </group>
  )
}

/* 23 ─ letter */
function Letter() {
  const paper = M.std('#fbf3e2', 0.85)
  const heart = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    const g = heart.current
    if (!g) return
    const t = clock.elapsedTime
    g.position.y = 0.72 + Math.sin(t * 1.6) * 0.04
    g.scale.setScalar(1 + Math.max(0, Math.sin(t * 5)) * 0.12)
  })
  return (
    <group>
      <group position={[0, 0.27, 0]} rotation={[-0.18, 0, 0.05]}>
        <P g={G.rbox(0.68, 0.46, 0.03, 0.01)} m={paper} />
        <P g={G.extrude('flap', () => S.poly([[-0.33, 0.22], [0.33, 0.22], [0, -0.04]]), { depth: 0.004, bevelEnabled: false })} m={M.std('#f2e6cc', 0.85)} p={[0, 0.1, 0.018]} />
        <P g={G.cyl(0.06, 0.065, 0.02, 18)} m={M.std('#a3141f', 0.45)} p={[0, -0.03, 0.03]} r={[PI / 2, 0, 0]} />
        <P g={G.extrude('heart-xs', () => S.heart(0.04), { depth: 0.008, bevelEnabled: false })} m={M.std('#d42a36', 0.4)} p={[0, -0.03, 0.042]} />
        <P g={G.box(0.09, 0.11, 0.005)} m={M.std('#2f8a55', 0.7)} p={[0.25, 0.14, 0.018]} />
        <P g={G.box(0.06, 0.08, 0.006)} m={M.std(C.red, 0.7)} p={[0.25, 0.14, 0.019]} />
      </group>
      <group ref={heart} position={[0, 0.72, 0]}>
        <P flat g={G.extrude('heart-s', () => S.heart(0.1), { depth: 0.02, bevelThickness: 0.01, bevelSize: 0.01 })} m={M.glow('#ff5a6e', 1.2, '#ff5a6e')} />
      </group>
    </group>
  )
}

/* 24 ─ note (folded tent card + pencil) */
function Note() {
  const tex = T.custom('notetex', 256, 200, (ctx, w, h) => {
    ctx.fillStyle = '#fffaf0'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#9bb8d8'
    ctx.lineWidth = 2
    for (let y = 40; y < h; y += 26) {
      ctx.beginPath()
      ctx.moveTo(14, y)
      ctx.lineTo(w - 14, y)
      ctx.stroke()
    }
    ctx.strokeStyle = '#3a2a6a'
    ctx.lineWidth = 3
    for (let row = 0; row < 4; row++) {
      ctx.beginPath()
      const y = 34 + row * 26
      ctx.moveTo(22, y)
      const len = row === 3 ? 90 : 180
      for (let x = 22; x < 22 + len; x += 8) ctx.lineTo(x, y - (Math.sin(x * 0.7 + row) * 4 + 3))
      ctx.stroke()
    }
    ctx.fillStyle = '#e0303e'
    ctx.font = '40px serif'
    ctx.fillText('♥', w - 64, h - 26)
  })
  const card = M.tex('note', tex, 0.85)
  const back = M.std('#fff7e6', 0.85)
  return (
    <group rotation={[0, 0.2, 0]}>
      <group position={[0, 0.27, 0.1]} rotation={[-0.38, 0, 0]}>
        <P g={G.box(0.6, 0.6, 0.012)} m={back} />
        <P flat g={G.plane(0.58, 0.46)} m={card} p={[0, 0, 0.007]} />
      </group>
      <P g={G.box(0.6, 0.6, 0.012)} m={back} p={[0, 0.27, -0.1]} r={[0.38, 0, 0]} />
      <group position={[0.1, 0.03, 0.36]} rotation={[0, 0.4, PI / 2]}>
        <P g={G.cyl(0.025, 0.025, 0.36, 6)} m={M.std('#f4c430', 0.5)} />
        <P g={G.cone(0.025, 0.07, 6)} m={M.std('#e8c9a0', 0.8)} p={[0, -0.215, 0]} r={[PI, 0, 0]} />
        <P g={G.cyl(0.026, 0.026, 0.04, 6)} m={M.std('#e88aa0', 0.8)} p={[0, 0.2, 0]} />
      </group>
    </group>
  )
}

/* 25 ─ clock (mantel) */
const archShape = () => {
  const s = new THREE.Shape()
  s.moveTo(-0.3, 0)
  s.lineTo(0.3, 0)
  s.lineTo(0.3, 0.42)
  s.absarc(0, 0.42, 0.3, 0, PI, false)
  s.lineTo(-0.3, 0)
  return s
}
function Clock() {
  const ticks = G.merged('ticks', () =>
    Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * PI * 2
      return { g: G.box(0.012, i % 3 === 0 ? 0.05 : 0.03, 0.005), p: [Math.sin(a) * 0.17, Math.cos(a) * 0.17, 0] as V3, r: [0, 0, -a] as V3 }
    }),
  )
  const minute = useRef<THREE.Group>(null)
  const hour = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if (minute.current) minute.current.rotation.z = -Math.floor(t * 2) * 0.1
    if (hour.current) hour.current.rotation.z = -t * 0.02 - 1
  })
  const gold = M.metal(C.gold)
  const dark = M.std(C.black, 0.4)
  return (
    <group>
      <P g={G.extrude('clockArch', archShape, { depth: 0.2, bevelThickness: 0.03, bevelSize: 0.025, bevelSegments: 3, curveSegments: 20 })} m={M.std('#6a3b20', 0.45)} p={[0, 0.425, 0]} />
      <P g={G.rbox(0.72, 0.06, 0.34, 0.02)} m={M.std('#4e2a16', 0.5)} p={[0, 0.06, 0]} />
      {[-1, 1].flatMap((x) => [-1, 1].map((z) => <P key={`${x}${z}`} g={G.sph(0.035, 8, 6)} m={gold} p={[x * 0.3, 0.03, z * 0.13]} />))}
      <group position={[0, 0.5, 0.135]}>
        <P g={G.circle(0.21, 32)} m={M.std('#fbf3dd', 0.6)} />
        <P g={G.tor(0.21, 0.02, 8, 40)} m={gold} />
        <P flat g={ticks} m={dark} p={[0, 0, 0.004]} />
        <group ref={hour} position={[0, 0, 0.01]}>
          <P flat g={G.box(0.022, 0.11, 0.006)} m={dark} p={[0, 0.05, 0]} />
        </group>
        <group ref={minute} position={[0, 0, 0.016]}>
          <P flat g={G.box(0.014, 0.16, 0.006)} m={dark} p={[0, 0.075, 0]} />
        </group>
        <P flat g={G.cyl(0.018, 0.018, 0.02, 10)} m={gold} p={[0, 0, 0.02]} r={[PI / 2, 0, 0]} />
      </group>
      <P g={G.sph(0.045, 12, 10)} m={gold} p={[0, 0.88, 0]} />
      <P g={G.cyl(0.08, 0.08, 0.01, 16)} m={gold} p={[0, 0.2, 0.14]} r={[PI / 2, 0, 0]} />
    </group>
  )
}

/* 26 ─ ribbon */
const tailShape = () => S.poly([[0, 0], [0.1, 0], [0.13, -0.48], [0.075, -0.4], [0.02, -0.5]])
function Ribbon() {
  const m = satin('#d01c35')
  const ref = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    if (ref.current) ref.current.rotation.z = Math.sin(clock.elapsedTime * 1.5) * 0.04
  })
  return (
    <group ref={ref}>
      <P g={G.tor(0.17, 0.065, 10, 24)} m={m} p={[-0.22, 0.68, 0]} r={[0, 0.25, 0.35]} s={[1.3, 0.8, 1]} />
      <P g={G.tor(0.17, 0.065, 10, 24)} m={m} p={[0.22, 0.68, 0]} r={[0, -0.25, -0.35]} s={[1.3, 0.8, 1]} />
      <P g={G.rbox(0.15, 0.15, 0.12, 0.04)} m={m} p={[0, 0.62, 0.02]} />
      <P g={G.extrude('ribbonTail', tailShape, { depth: 0.02, bevelThickness: 0.008, bevelSize: 0.008 })} m={m} p={[-0.1, 0.36, 0]} r={[0, 0.2, -0.25]} />
      <P g={G.extrude('ribbonTail', tailShape, { depth: 0.02, bevelThickness: 0.008, bevelSize: 0.008 })} m={m} p={[0.1, 0.36, 0]} r={[0, -0.2, 0.25]} s={[-1, 1, 1]} />
      <P g={G.tor(0.17, 0.008, 6, 24)} m={M.metal(C.gold)} p={[-0.22, 0.68, 0.05]} r={[0, 0.25, 0.35]} s={[1.3, 0.8, 1]} />
      <P g={G.tor(0.17, 0.008, 6, 24)} m={M.metal(C.gold)} p={[0.22, 0.68, 0.05]} r={[0, -0.25, -0.35]} s={[1.3, 0.8, 1]} />
    </group>
  )
}

/* 27 ─ compass */
function Compass() {
  const needle = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if (needle.current) needle.current.rotation.z = Math.sin(t * 1.3) * 0.35 + Math.sin(t * 3.7) * 0.08
  })
  const brass = M.metal(C.brass, 0.3)
  const ticks = G.merged('compassTicks', () =>
    Array.from({ length: 16 }, (_, i) => {
      const a = (i / 16) * PI * 2
      return { g: G.box(0.01, i % 4 === 0 ? 0.05 : 0.025, 0.004), p: [Math.sin(a) * 0.22, Math.cos(a) * 0.22, 0] as V3, r: [0, 0, -a] as V3 }
    }),
  )
  return (
    <group>
      <P g={G.rbox(0.34, 0.07, 0.2, 0.025)} m={M.std(C.darkWood, 0.6)} p={[0, 0.035, 0]} />
      <group position={[0, 0.39, 0]} rotation={[-0.15, 0, 0]}>
        <P g={G.cyl(0.3, 0.3, 0.1, 40)} m={brass} r={[PI / 2, 0, 0]} />
        <P g={G.tor(0.3, 0.025, 8, 48)} m={brass} p={[0, 0, 0.05]} />
        <P g={G.circle(0.27, 40)} m={M.std('#f6ecd0', 0.7)} p={[0, 0, 0.051]} />
        <P flat g={ticks} m={M.std('#3a2a1a', 0.6)} p={[0, 0, 0.054]} />
        <P flat g={G.extrude('rose', () => S.star(4, 0.17, 0.04), { depth: 0.004, bevelEnabled: false })} m={M.std('#c9b38a', 0.6)} p={[0, 0, 0.055]} r={[0, 0, PI / 4]} />
        <group ref={needle} position={[0, 0, 0.065]}>
          <P flat g={G.cone(0.03, 0.2, 4)} m={M.std('#d02030', 0.4)} p={[0, 0.1, 0]} s={[1, 1, 0.3]} />
          <P flat g={G.cone(0.03, 0.2, 4)} m={M.std('#f4f4f4', 0.4)} p={[0, -0.1, 0]} r={[0, 0, PI]} s={[1, 1, 0.3]} />
          <P flat g={G.cyl(0.022, 0.022, 0.02, 10)} m={brass} r={[PI / 2, 0, 0]} />
        </group>
        <P g={G.circle(0.275, 40)} m={M.glass('#ffffff', { thickness: 0.02, roughness: 0, depthWrite: false })} p={[0, 0, 0.08]} />
        <P g={G.cyl(0.04, 0.04, 0.06, 12)} m={brass} p={[0, 0.33, 0]} />
        <P g={G.tor(0.06, 0.016, 6, 18)} m={brass} p={[0, 0.41, 0]} r={[0, PI / 2, 0]} />
      </group>
    </group>
  )
}

/* 28 ─ map */
function MapItem() {
  const tex = T.custom('maptex', 512, 320, (ctx, w, h) => {
    ctx.fillStyle = '#ecd9ac'
    ctx.fillRect(0, 0, w, h)
    const grd = ctx.createRadialGradient(w / 2, h / 2, h * 0.3, w / 2, h / 2, w * 0.7)
    grd.addColorStop(0, 'rgba(0,0,0,0)')
    grd.addColorStop(1, 'rgba(120,80,30,0.45)')
    ctx.fillStyle = grd
    ctx.fillRect(0, 0, w, h)
    // lake
    ctx.fillStyle = '#9cc7d8'
    ctx.beginPath()
    ctx.ellipse(130, 210, 80, 50, 0.3, 0, Math.PI * 2)
    ctx.fill()
    // trees
    ctx.fillStyle = '#3f7a4f'
    for (let i = 0; i < 14; i++) {
      const x = 280 + (i % 5) * 34 + (i % 2) * 10
      const y = 70 + Math.floor(i / 5) * 40
      ctx.beginPath()
      ctx.moveTo(x, y - 18)
      ctx.lineTo(x - 11, y + 8)
      ctx.lineTo(x + 11, y + 8)
      ctx.fill()
    }
    // mountains
    ctx.fillStyle = '#8a7a66'
    for (let i = 0; i < 3; i++) {
      ctx.beginPath()
      ctx.moveTo(40 + i * 50, 110)
      ctx.lineTo(70 + i * 50, 45)
      ctx.lineTo(100 + i * 50, 110)
      ctx.fill()
    }
    // path
    ctx.strokeStyle = '#b3202a'
    ctx.lineWidth = 5
    ctx.setLineDash([12, 10])
    ctx.beginPath()
    ctx.moveTo(60, 290)
    ctx.bezierCurveTo(200, 250, 230, 140, 330, 190)
    ctx.bezierCurveTo(400, 230, 420, 260, 440, 250)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.lineWidth = 8
    ctx.beginPath()
    ctx.moveTo(428, 236)
    ctx.lineTo(456, 264)
    ctx.moveTo(456, 236)
    ctx.lineTo(428, 264)
    ctx.stroke()
    // rose
    ctx.fillStyle = '#5a3a1e'
    ctx.font = 'bold 30px serif'
    ctx.fillText('N', 452, 60)
    ctx.beginPath()
    ctx.moveTo(462, 70)
    ctx.lineTo(454, 100)
    ctx.lineTo(470, 100)
    ctx.fill()
  })
  const sheet = geo2()
  return (
    <group rotation={[0, 0, 0]}>
      <P g={sheet} m={M.tex('map', tex, 0.9, { side: THREE.DoubleSide })} p={[0, 0.38, -1.15]} />
      {[-1, 1].map((x) => (
        <group key={x} position={[x * 0.297, 0.38, -0.037]}>
          <P g={G.cyl(0.045, 0.045, 0.66, 14)} m={M.std('#d9c08b', 0.85)} />
          <P g={G.sph(0.035, 10, 8)} m={M.std(C.darkWood, 0.5)} p={[0, 0.35, 0]} />
          <P g={G.sph(0.035, 10, 8)} m={M.std(C.darkWood, 0.5)} p={[0, -0.35, 0]} />
        </group>
      ))}
    </group>
  )
}
const geo2 = () => geo('mapSheet', () => new THREE.CylinderGeometry(1.15, 1.15, 0.6, 16, 1, true, -0.26, 0.52))

/* 29 ─ feather (quill in an inkpot) */
const inkProfile: V2[] = [
  [0, 0],
  [0.16, 0],
  [0.19, 0.04],
  [0.19, 0.15],
  [0.11, 0.22],
  [0.075, 0.25],
  [0.09, 0.27],
  [0.07, 0.28],
  [0, 0.28],
]
const vaneShape = () => {
  const s = new THREE.Shape()
  s.moveTo(0, 0)
  s.quadraticCurveTo(0.17, 0.22, 0.05, 0.62)
  s.lineTo(0.02, 0.7)
  s.quadraticCurveTo(-0.12, 0.35, 0.0, 0)
  return s
}
export const vaneGeo = () => G.extrude('vane', vaneShape, { depth: 0.008, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1 })
function Feather() {
  const ref = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    if (ref.current) ref.current.rotation.z = -0.25 + Math.sin(clock.elapsedTime * 1.2) * 0.05
  })
  return (
    <group>
      <P g={G.lathe('inkpot', inkProfile, 24)} m={M.gloss('#1c2a4a', 0.1)} />
      <P g={G.circle(0.07, 16)} m={M.gloss('#05070f', 0.05)} p={[0, 0.27, 0]} r={[-PI / 2, 0, 0]} />
      <group ref={ref} position={[0, 0.2, 0]} rotation={[0, 0, -0.25]}>
        <P g={G.cyl(0.008, 0.012, 0.86, 6)} m={M.std('#e9e2d0', 0.5)} p={[0, 0.4, 0]} />
        <P g={vaneGeo()} m={M.std('#f4f6ff', 0.7, 0, { side: THREE.DoubleSide }, 'feather')} p={[0.01, 0.5, 0]} />
        <P flat g={vaneGeo()} m={M.std('#7fb2e6', 0.7, 0, { side: THREE.DoubleSide }, 'feather2')} p={[0.008, 0.76, 0.005]} s={0.35} />
      </group>
    </group>
  )
}

/* 30 ─ crystal cluster */
function Prism({ h, w = 0.07, p, r, m }: { h: number; w?: number; p: V3; r: V3; m: THREE.Material }) {
  return (
    <group position={p} rotation={r}>
      <P g={G.cyl(w, w, h, 6)} m={m} p={[0, h / 2, 0]} />
      <P g={G.cone(w, w * 1.6, 6)} m={m} p={[0, h + w * 0.8, 0]} />
    </group>
  )
}
export const crystalMat = (color = '#9fe3ff', glow = '#3fb6ff') =>
  M.glass(color, { transmission: 0.85, roughness: 0.12, thickness: 0.5, emissive: glow, emissiveIntensity: 0.45, ior: 1.6 }, `crystal${color}${glow}`)
function Crystal() {
  const m = crystalMat()
  return (
    <group>
      <P g={G.dodec(0.24)} m={M.std('#5d6470', 0.9, 0, { flatShading: true }, 'rock')} p={[0, 0.06, 0]} s={[1.3, 0.5, 1.1]} />
      <Prism h={0.62} w={0.09} p={[0, 0.08, 0]} r={[0, 0, 0.05]} m={m} />
      <Prism h={0.42} w={0.07} p={[0.12, 0.08, 0.05]} r={[0.2, 0, -0.45]} m={m} />
      <Prism h={0.36} w={0.065} p={[-0.12, 0.08, 0.03]} r={[0.15, 0, 0.5]} m={m} />
      <Prism h={0.3} w={0.055} p={[0.02, 0.08, -0.12]} r={[-0.5, 0, 0.1]} m={m} />
      <Prism h={0.22} w={0.045} p={[-0.05, 0.08, 0.14]} r={[0.6, 0, 0.2]} m={m} />
      <GlowSprite p={[0, 0.45, 0]} size={1.2} color="#7fd8ff" opacity={0.45} pulse={0.2} />
    </group>
  )
}

/* 31 ─ gear */
function Gear() {
  const big = useRef<THREE.Mesh>(null)
  const small = useRef<THREE.Mesh>(null)
  useFrame((_, dt) => {
    if (big.current) big.current.rotation.z += dt * 0.5
    if (small.current) small.current.rotation.z -= dt * 0.5 * (12 / 8)
  })
  const brass = M.metal(C.brass, 0.35)
  const copper = M.metal('#c46a3a', 0.35)
  return (
    <group>
      <mesh ref={big} geometry={G.extrude('gearBig', () => S.gear(12, 0.42, 0.35, 0.09), { depth: 0.08, bevelThickness: 0.015, bevelSize: 0.012, bevelSegments: 1 })} material={brass} position={[-0.12, 0.44, 0]} castShadow receiveShadow />
      <P g={G.cyl(0.05, 0.05, 0.16, 12)} m={M.std(C.black, 0.4, 0.6)} p={[-0.12, 0.44, 0]} r={[PI / 2, 0, 0]} />
      <mesh ref={small} geometry={G.extrude('gearSmall', () => S.gear(8, 0.24, 0.18, 0.05), { depth: 0.07, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: 1 })} material={copper} position={[0.4, 0.24, 0.03]} castShadow receiveShadow />
      <P g={G.cyl(0.035, 0.035, 0.14, 10)} m={M.std(C.black, 0.4, 0.6)} p={[0.4, 0.24, 0.03]} r={[PI / 2, 0, 0]} />
    </group>
  )
}

/* 32 ─ mask (masquerade) */
const maskShape = () => {
  const s = new THREE.Shape()
  s.moveTo(-0.4, 0.06)
  s.bezierCurveTo(-0.35, 0.26, -0.1, 0.2, 0, 0.12)
  s.bezierCurveTo(0.1, 0.2, 0.35, 0.26, 0.4, 0.06)
  s.bezierCurveTo(0.38, -0.12, 0.15, -0.16, 0, -0.05)
  s.bezierCurveTo(-0.15, -0.16, -0.38, -0.12, -0.4, 0.06)
  const l = new THREE.Path()
  l.absellipse(-0.18, 0.04, 0.095, 0.05, 0, PI * 2, true, 0)
  const r = new THREE.Path()
  r.absellipse(0.18, 0.04, 0.095, 0.05, 0, PI * 2, true, 0)
  s.holes.push(l, r)
  return s
}
function Mask() {
  const gems = G.merged('maskGems', () =>
    [-0.32, -0.06, 0.06, 0.32].map((x) => ({ g: G.oct(0.022), p: [x, x === -0.06 || x === 0.06 ? 0.13 : 0.12, 0.04] as V3 })),
  )
  return (
    <group position={[0.1, 0, 0]}>
      <P g={G.cyl(0.018, 0.018, 0.62, 8)} m={M.metal(C.gold)} p={[-0.34, 0.31, 0]} r={[0, 0, -0.08]} />
      <P g={G.sph(0.03, 10, 8)} m={M.metal(C.gold)} p={[-0.315, 0.02, 0]} />
      <group position={[0, 0.68, 0]} rotation={[0, 0, 0.08]}>
        <P g={G.extrude('mask', maskShape, { depth: 0.03, bevelThickness: 0.015, bevelSize: 0.012, bevelSegments: 2, curveSegments: 16 })} m={M.gloss('#5b2a8c', 0.25)} />
        <P flat g={gems} m={M.std('#ffe28a', 0.2, 0.9, { emissive: '#ffb84a', emissiveIntensity: 0.4 })} />
        <P g={vaneGeo()} m={M.std('#2fb5a8', 0.6, 0, { side: THREE.DoubleSide }, 'mf1')} p={[0.36, 0.3, -0.02]} r={[0, 0, -0.5]} s={0.55} />
        <P g={vaneGeo()} m={M.std('#d94f8a', 0.6, 0, { side: THREE.DoubleSide }, 'mf2')} p={[0.3, 0.32, -0.03]} r={[0, 0, -0.05]} s={0.6} />
        <P g={vaneGeo()} m={M.std('#f2c14e', 0.6, 0, { side: THREE.DoubleSide }, 'mf3')} p={[0.42, 0.22, -0.01]} r={[0, 0, -0.95]} s={0.45} />
      </group>
    </group>
  )
}

/* 33 ─ acorn */
const nutProfile: V2[] = [
  [0, 0],
  [0.05, 0.02],
  [0.14, 0.1],
  [0.22, 0.22],
  [0.26, 0.36],
  [0.265, 0.46],
  [0, 0.46],
]
function Acorn() {
  const bumps = G.merged('acornBumps', () => {
    const out: { g: THREE.BufferGeometry; p: V3 }[] = []
    for (let row = 0; row < 4; row++) {
      const phi = 0.25 + row * 0.33
      const n = 8 + row * 4
      for (let i = 0; i < n; i++) {
        const a = (i / n) * PI * 2 + row
        const r = 0.29
        out.push({ g: G.sph(0.03, 6, 4), p: [Math.sin(phi) * Math.cos(a) * r, Math.cos(phi) * r * 0.6, Math.sin(phi) * Math.sin(a) * r] })
      }
    }
    return out
  })
  return (
    <group scale={1.15}>
      <P g={G.lathe('nut', nutProfile, 28)} m={M.gloss('#b9782f', 0.35)} />
      <group position={[0, 0.44, 0]}>
        <P g={G.hemi(0.29, 24, 10)} m={M.std('#6b4a2b', 1)} s={[1, 0.6, 1]} />
        <P g={bumps} m={M.std('#5a3d22', 1)} />
        <P g={G.cyl(0.02, 0.03, 0.14, 6)} m={M.std('#4a2f1a', 1)} p={[0.02, 0.22, 0]} r={[0, 0, -0.3]} />
      </group>
    </group>
  )
}

/* 34 ─ berry (holly sprig) */
function Berry() {
  return (
    <group>
      <P g={G.tube('twig', [[0, 0, 0], [0.02, 0.2, 0], [-0.03, 0.4, 0.02], [0, 0.55, 0.02]], 0.025, 16, 6)} m={M.std('#5a3a1e', 0.9)} />
      <P g={G.hemi(0.16, 14, 6)} m={M.std(C.snow, 0.9)} s={[1, 0.35, 1]} />
      <Holly p={[0, 0.5, 0]} s={2.6} r={[0.25, 0.3, 0]} />
      <P g={G.sph(0.09, 16, 12)} m={M.gloss('#c4122a', 0.15)} p={[0.05, 0.74, 0.1]} />
      <P g={G.sph(0.08, 16, 12)} m={M.gloss('#d61f35', 0.15)} p={[-0.08, 0.7, 0.12]} />
      <P flat g={G.sph(0.02, 6, 4)} m={M.basic('#ffffff', 0.8)} p={[0.08, 0.79, 0.17]} />
    </group>
  )
}

/* 35 ─ boot */
function Boot() {
  const leather = M.std('#7a4b2a', 0.6)
  const laces = G.merged('laces', () =>
    [0.3, 0.38, 0.46, 0.54].flatMap((y) => [
      { g: G.box(0.012, 0.11, 0.012), p: [0.075, y, 0] as V3, r: [0.7, 0, 0] as V3 },
      { g: G.box(0.012, 0.11, 0.012), p: [0.075, y, 0] as V3, r: [-0.7, 0, 0] as V3 },
    ]),
  )
  return (
    <group position={[-0.03, 0, 0]} rotation={[0, -0.4, 0]}>
      <P g={G.rbox(0.56, 0.07, 0.26, 0.03)} m={M.std('#2a1e18', 0.8)} p={[0.06, 0.035, 0]} />
      <P g={G.rbox(0.52, 0.2, 0.24, 0.09, 3)} m={leather} p={[0.06, 0.16, 0]} />
      <P g={G.sph(0.11, 14, 10)} m={M.std('#5e3820', 0.6)} p={[0.24, 0.15, 0]} s={[1, 0.85, 1.05]} />
      <P g={G.rbox(0.28, 0.46, 0.24, 0.09, 3)} m={leather} p={[-0.06, 0.4, 0]} />
      <P g={laces} m={M.std('#c8262f', 0.8)} />
      <P g={G.cyl(0.17, 0.165, 0.13, 20)} m={M.std('#fbf6ee', 1)} p={[-0.06, 0.66, 0]} s={[1.05, 1, 0.9]} />
      <P g={G.sph(0.035, 8, 6)} m={M.std('#fbf6ee', 1)} p={[0.08, 0.6, 0.05]} />
      <P g={G.sph(0.035, 8, 6)} m={M.std('#fbf6ee', 1)} p={[0.08, 0.6, -0.05]} />
    </group>
  )
}

/* 36 ─ snowflake */
function Snowflake() {
  const flake = G.merged('flake', () => {
    const parts: { g: THREE.BufferGeometry; p: V3; r: V3 }[] = []
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2 + PI / 2
      const dir = [Math.cos(a), Math.sin(a)]
      parts.push({ g: G.box(0.05, 0.42, 0.04), p: [dir[0] * 0.21, dir[1] * 0.21, 0], r: [0, 0, a - PI / 2] })
      for (const [d, len] of [
        [0.28, 0.13],
        [0.15, 0.09],
      ]) {
        for (const sgn of [-1, 1]) {
          const b = a + sgn * 0.8
          parts.push({
            g: G.box(0.035, len, 0.035),
            p: [dir[0] * d + Math.cos(b) * len * 0.5, dir[1] * d + Math.sin(b) * len * 0.5, 0],
            r: [0, 0, b - PI / 2],
          })
        }
      }
      parts.push({ g: G.oct(0.04), p: [dir[0] * 0.43, dir[1] * 0.43, 0], r: [0, 0, a] })
    }
    parts.push({ g: G.cyl(0.08, 0.08, 0.05, 6), p: [0, 0, 0], r: [PI / 2, 0, 0] })
    return parts
  })
  const ref = useRef<THREE.Group>(null)
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.y += dt * 0.7
  })
  return (
    <group>
      <group ref={ref} position={[0, 0.48, 0]}>
        <P g={flake} m={M.std('#e6f6ff', 0.15, 0.2, { emissive: '#8fd3ff', emissiveIntensity: 0.55 })} />
      </group>
      <GlowSprite p={[0, 0.48, 0]} size={1.1} color="#a8e4ff" opacity={0.35} pulse={0.1} />
    </group>
  )
}

/* 37 ─ toy soldier (with a waving flag) */
function ToySoldier() {
  const flag = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    if (flag.current) flag.current.rotation.y = Math.sin(clock.elapsedTime * 3) * 0.35
  })
  const red = M.gloss('#c8262f', 0.3)
  const blue = M.gloss('#26408a', 0.3)
  const white = M.std('#ffffff', 0.6)
  const black = M.gloss('#141418', 0.3)
  const gold = M.metal(C.gold)
  return (
    <group position={[-0.05, 0, 0]}>
      <P g={G.cyl(0.17, 0.17, 0.05, 20)} m={M.gloss('#2f8a55', 0.3)} p={[0, 0.025, 0]} />
      {[-1, 1].map((x) => (
        <group key={x}>
          <P g={G.cyl(0.042, 0.042, 0.26, 10)} m={blue} p={[x * 0.05, 0.18, 0]} />
          <P g={G.box(0.012, 0.24, 0.012)} m={red} p={[x * 0.091, 0.18, 0]} />
          <P g={G.rbox(0.08, 0.06, 0.12, 0.025)} m={black} p={[x * 0.05, 0.08, 0.015]} />
          <P g={G.cyl(0.033, 0.03, 0.22, 10)} m={red} p={[x * 0.125, 0.45, 0]} r={[0, 0, x * 0.1]} />
          <P g={G.sph(0.032, 8, 6)} m={white} p={[x * 0.135, 0.33, 0]} />
          <P g={G.cyl(0.04, 0.04, 0.03, 10)} m={gold} p={[x * 0.12, 0.565, 0]} r={[0, 0, (x * PI) / 2]} />
          <P flat g={G.circle(0.018, 10)} m={M.basic('#ff8a8a', 0.8)} p={[x * 0.045, 0.66, 0.072]} />
          <P flat g={G.sph(0.012, 6, 4)} m={black} p={[x * 0.03, 0.69, 0.072]} />
        </group>
      ))}
      <P g={G.cyl(0.09, 0.095, 0.27, 16)} m={red} p={[0, 0.44, 0]} />
      <P g={G.box(0.03, 0.3, 0.2)} m={white} p={[0, 0.44, 0]} r={[0, PI / 2, 0.6]} s={[1, 1, 0.98]} />
      <P g={G.box(0.03, 0.3, 0.2)} m={white} p={[0, 0.44, 0]} r={[0, PI / 2, -0.6]} s={[1, 1, 0.98]} />
      <P g={G.cyl(0.096, 0.096, 0.03, 16)} m={M.std('#111', 0.5)} p={[0, 0.32, 0]} />
      <P g={G.cyl(0.07, 0.07, 0.13, 16)} m={M.std(C.skin, 0.7)} p={[0, 0.66, 0]} />
      <P g={G.box(0.06, 0.012, 0.01)} m={M.std('#3a2a1a', 0.7)} p={[0, 0.63, 0.071]} />
      <P g={G.cyl(0.08, 0.075, 0.24, 16)} m={black} p={[0, 0.84, 0]} />
      <P g={G.sph(0.08, 16, 8)} m={black} p={[0, 0.96, 0]} s={[1, 0.6, 1]} />
      <P g={G.tor(0.073, 0.008, 6, 20, PI)} m={gold} p={[0, 0.7, 0]} r={[0, PI / 2, PI]} />
      <P g={G.sph(0.03, 8, 6)} m={M.std('#e8202e', 0.6)} p={[0.07, 0.92, 0.02]} s={[0.8, 1.6, 0.8]} />
      <group position={[0.14, 0.34, 0.02]}>
        <P g={G.cyl(0.01, 0.01, 0.72, 6)} m={M.std(C.lightWood, 0.6)} p={[0, 0.3, 0]} />
        <P flat g={G.sph(0.02, 8, 6)} m={gold} p={[0, 0.67, 0]} />
        <group ref={flag} position={[0, 0.58, 0]}>
          <P g={G.box(0.2, 0.13, 0.008)} m={M.std(C.red, 0.7, 0, { side: THREE.DoubleSide }, 'flag')} p={[0.1, 0, 0]} />
          <P flat g={G.extrude('star-f', () => S.star(5, 0.035, 0.015), { depth: 0.004, bevelEnabled: false })} m={gold} p={[0.1, 0, 0.006]} />
        </group>
      </group>
    </group>
  )
}

/* 38 ─ drum */
function Drum() {
  const cord = G.tube(
    'drumCord',
    Array.from({ length: 16 }, (_, i) => {
      const a = (i / 16) * PI * 2
      return [Math.cos(a) * 0.305, i % 2 ? 0.09 : 0.41, Math.sin(a) * 0.305] as V3
    }),
    0.01,
    160,
    5,
    true,
  )
  const gold = M.metal(C.gold)
  return (
    <group scale={1.3}>
      <P g={G.cyl(0.3, 0.3, 0.4, 28)} m={M.gloss('#b3202a', 0.3)} p={[0, 0.25, 0]} />
      <P g={G.tor(0.305, 0.03, 8, 40)} m={M.std('#f6f0e0', 0.6)} p={[0, 0.06, 0]} r={[PI / 2, 0, 0]} />
      <P g={G.tor(0.305, 0.03, 8, 40)} m={M.std('#f6f0e0', 0.6)} p={[0, 0.44, 0]} r={[PI / 2, 0, 0]} />
      <P g={G.circle(0.3, 28)} m={M.std('#f4e9cf', 0.8)} p={[0, 0.451, 0]} r={[-PI / 2, 0, 0]} />
      <P g={cord} m={gold} />
      {[-1, 1].map((s) => (
        <group key={s} position={[0, 0.48, 0]} rotation={[0, s * 0.5, 0]}>
          <P g={G.cyl(0.012, 0.012, 0.52, 6)} m={M.std(C.lightWood, 0.5)} r={[0, 0, PI / 2 + s * 0.12]} />
          <P g={G.sph(0.028, 8, 6)} m={M.std('#f6f0e0', 0.6)} p={[0.26, s * 0.03, 0]} />
        </group>
      ))}
    </group>
  )
}

/* 39 ─ horn (post horn with tassels) */
const bellFlare: V2[] = [
  [0.035, 0],
  [0.045, 0.12],
  [0.07, 0.22],
  [0.12, 0.29],
  [0.18, 0.32],
  [0.19, 0.33],
]
function Horn() {
  const brass = M.std(C.gold, 0.2, 1, { side: THREE.DoubleSide }, 'hornbrass')
  return (
    <group>
      <P g={G.tor(0.22, 0.032, 8, 40)} m={brass} p={[0, 0.42, 0]} />
      <P g={G.tor(0.16, 0.028, 8, 40, PI * 1.6)} m={brass} p={[0, 0.42, 0.04]} r={[0, 0, 0.6]} />
      <group position={[0.2, 0.52, 0]} rotation={[0, 0, -0.9]}>
        <P g={G.lathe('hornbell', bellFlare, 28)} m={brass} />
      </group>
      <P g={G.cyl(0.02, 0.028, 0.12, 10)} m={brass} p={[-0.25, 0.48, 0]} r={[0, 0, 1.2]} />
      <P g={G.cyl(0.035, 0.02, 0.04, 10)} m={brass} p={[-0.31, 0.5, 0]} r={[0, 0, 1.2]} />
      <P g={G.tube('hornCord', [[-0.12, 0.25, 0.03], [-0.06, 0.18, 0.04], [0.06, 0.18, 0.04], [0.12, 0.25, 0.03]], 0.012, 20, 5)} m={M.std(C.red, 0.6)} />
      {[-1, 1].map((x) => (
        <group key={x} position={[x * 0.07, 0.17, 0.04]}>
          <P g={G.cyl(0.01, 0.01, 0.07, 5)} m={M.std(C.red, 0.6)} p={[0, -0.03, 0]} />
          <P g={G.cone(0.04, 0.1, 10)} m={M.std(C.red, 0.8)} p={[0, -0.1, 0]} r={[PI, 0, 0]} />
          <P g={G.sph(0.02, 8, 6)} m={M.metal(C.gold)} p={[0, -0.05, 0]} />
        </group>
      ))}
    </group>
  )
}

/* 40 ─ carrot */
const carrotProfile: V2[] = [
  [0, 0],
  [0.035, 0.1],
  [0.065, 0.25],
  [0.095, 0.42],
  [0.115, 0.58],
  [0.11, 0.65],
  [0, 0.67],
]
function Carrot() {
  const ridges = G.merged('ridges', () =>
    [0.2, 0.3, 0.42, 0.52].map((y, i) => ({ g: G.tor(0.06 + y * 0.09, 0.008, 4, 16, PI * 1.2), p: [0, y, 0] as V3, r: [PI / 2, 0, i * 1.3] as V3 })),
  )
  const leaves = useMemo(() => [0, 1.6, 3.2, 4.6].map((a, i) => ({ a, tilt: 0.25 + (i % 2) * 0.15, h: 0.28 + (i % 3) * 0.05 })), [])
  return (
    <group>
      <P g={G.hemi(0.28, 18, 6)} m={M.std(C.snow, 0.9)} s={[1, 0.35, 1]} />
      <group position={[0, 0.03, 0]} rotation={[0.1, 0, 0.14]}>
        <P g={G.lathe('carrot', carrotProfile, 16)} m={M.std('#f07a1a', 0.65)} />
        <P g={ridges} m={M.std('#d4600e', 0.7)} />
        {leaves.map(({ a, tilt, h }) => (
          <P key={a} g={G.cone(0.03, h, 5)} m={M.std('#3f9a3a', 0.7)} p={[Math.cos(a) * 0.03, 0.67 + h / 2 - 0.02, Math.sin(a) * 0.03]} r={[Math.sin(a) * tilt, 0, -Math.cos(a) * tilt]} />
        ))}
      </group>
    </group>
  )
}

export const CURIOS = {
  wreath: Wreath,
  hat: Hat,
  letter: Letter,
  note: Note,
  clock: Clock,
  ribbon: Ribbon,
  compass: Compass,
  map: MapItem,
  feather: Feather,
  crystal: Crystal,
  gear: Gear,
  mask: Mask,
  acorn: Acorn,
  berry: Berry,
  boot: Boot,
  snowflake: Snowflake,
  'toy-soldier': ToySoldier,
  drum: Drum,
  horn: Horn,
  carrot: Carrot,
} as const

export { Bow, Prism, satin }
