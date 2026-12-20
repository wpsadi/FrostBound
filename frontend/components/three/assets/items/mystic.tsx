'use client'
/** Items 41–50: embers, runes, potions and keepsakes. Each ~1u tall, centred on x/z, resting on y=0. */
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { C, G, M, P, S, T, geo, mat, rng, type V2, type V3 } from './kit'
import { Flame, GlowSprite, Holly, Puffs } from './bits'
import { crystalMat } from './curios'

const PI = Math.PI

/* 41 ─ ember (tiny brazier of living coals) */
const coalMat = () =>
  mat('coal', () => new THREE.MeshStandardMaterial({ color: '#2a1510', emissive: '#ff5a14', emissiveIntensity: 1.6, roughness: 0.9, flatShading: true, toneMapped: false }))
const brazier: V2[] = [
  [0, 0.12],
  [0.2, 0.13],
  [0.3, 0.22],
  [0.33, 0.3],
  [0.3, 0.3],
  [0.27, 0.24],
  [0.18, 0.18],
  [0, 0.18],
]
function Ember() {
  const m = coalMat()
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    coalMat().emissiveIntensity = 1.4 + Math.sin(t * 2.2) * 0.5 + Math.sin(t * 7.1) * 0.15
  })
  const coals = G.merged('coals', () => {
    const r = rng(41)
    return Array.from({ length: 7 }, (_, i) => {
      const a = (i / 7) * PI * 2
      const d = i === 0 ? 0 : 0.14
      return { g: G.ico(0.09 + r() * 0.04, 0), p: [Math.cos(a) * d, 0.26 + (i === 0 ? 0.06 : 0), Math.sin(a) * d] as V3, r: [r() * 3, r() * 3, r() * 3] as V3 }
    })
  })
  const iron = M.std('#2b2b30', 0.5, 0.7)
  return (
    <group>
      {[0, 1, 2].map((i) => {
        const a = (i / 3) * PI * 2
        return <P key={i} g={G.cyl(0.018, 0.012, 0.18, 6)} m={iron} p={[Math.cos(a) * 0.17, 0.08, Math.sin(a) * 0.17]} r={[Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25]} />
      })}
      <P g={G.lathe('brazier', brazier, 20)} m={M.std('#2b2b30', 0.5, 0.7, { side: THREE.DoubleSide }, 'brazier')} />
      <P flat g={coals} m={m} />
      <Flame p={[0, 0.34, 0]} s={2.4} color="#ff7a2a" core="#ffd27a" />
      <Puffs p={[0, 0.4, 0]} count={6} height={0.6} size={0.018} color="#ffb347" opacity={0.95} speed={0.7} />
      <GlowSprite p={[0, 0.38, 0]} size={1.3} color="#ff8a3a" opacity={0.6} pulse={0.2} />
    </group>
  )
}

/* 42 ─ rune stone */
const runeMat = () =>
  mat('rune', () => new THREE.MeshStandardMaterial({ color: '#1a3a4a', emissive: '#4fe0ff', emissiveIntensity: 2, toneMapped: false }))
function Rune() {
  const m = runeMat()
  useFrame(({ clock }) => {
    runeMat().emissiveIntensity = 1.4 + Math.sin(clock.elapsedTime * 1.8) * 0.8
  })
  const glyph = G.merged('glyph', () => [
    { g: G.box(0.035, 0.42, 0.02), p: [0, 0, 0] },
    { g: G.box(0.035, 0.2, 0.02), p: [-0.065, 0.13, 0], r: [0, 0, 0.6] },
    { g: G.box(0.035, 0.2, 0.02), p: [0.065, 0.13, 0], r: [0, 0, -0.6] },
    { g: G.box(0.035, 0.16, 0.02), p: [-0.05, -0.13, 0], r: [0, 0, -0.6] },
    { g: G.box(0.035, 0.16, 0.02), p: [0.05, -0.13, 0], r: [0, 0, 0.6] },
    { g: G.tor(0.06, 0.014, 6, 18), p: [0, 0.02, 0] },
  ])
  return (
    <group>
      <P g={G.dodec(0.2)} m={M.std('#5d6470', 0.9, 0, { flatShading: true }, 'rock')} p={[0, 0.04, 0]} s={[1.6, 0.4, 1.1]} />
      <group position={[0, 0.44, 0]} rotation={[-0.05, 0, 0.04]}>
        <P g={G.rbox(0.48, 0.8, 0.18, 0.08, 2)} m={M.std('#7c8390', 0.85, 0, { flatShading: true }, 'runestone')} />
        <P flat g={glyph} m={m} p={[0, 0.02, 0.092]} />
        <P g={G.hemi(0.22, 14, 6)} m={M.std(C.snow, 0.9)} p={[0, 0.39, 0]} s={[1.1, 0.35, 0.5]} />
        <GlowSprite p={[0, 0.02, 0.15]} size={0.9} color="#4fe0ff" opacity={0.45} pulse={0.25} />
      </group>
    </group>
  )
}

/* 43 ─ shard (floating) */
function Shard() {
  const ref = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    const g = ref.current
    if (!g) return
    const t = clock.elapsedTime
    g.position.y = 0.58 + Math.sin(t * 1.5) * 0.06
    g.rotation.y = t * 0.8
  })
  const m = crystalMat('#d4b0ff', '#9a5cff')
  const shardGeo = geo('shardGeo', () => {
    const g = new THREE.OctahedronGeometry(0.3, 0)
    const pos = g.attributes.position as THREE.BufferAttribute
    const r = rng(43)
    for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) * (0.45 + r() * 0.1), pos.getY(i) * 1.3, pos.getZ(i) * 0.38)
    g.computeVertexNormals()
    return g
  })
  return (
    <group>
      <group ref={ref}>
        <P g={shardGeo} m={m} />
      </group>
      <P g={shardGeo} m={m} p={[0.12, 0.06, 0.05]} r={[0.3, 0.4, 1.2]} s={0.28} />
      <P g={shardGeo} m={m} p={[-0.1, 0.05, -0.04]} r={[0.2, 1, -1.3]} s={0.22} />
      <P g={shardGeo} m={m} p={[0.0, 0.05, 0.13]} r={[1.2, 0, 0.3]} s={0.18} />
      <P flat g={G.ring(0.18, 0.24, 32)} m={M.flame('#b07cff', 0.5)} p={[0, 0.01, 0]} r={[-PI / 2, 0, 0]} />
      <GlowSprite p={[0, 0.58, 0]} size={1.2} color="#b07cff" opacity={0.5} pulse={0.2} />
    </group>
  )
}

/* 44 ─ potion */
const flaskProfile = (): V2[] => {
  const pts: V2[] = []
  for (let i = 0; i <= 12; i++) {
    const a = -PI / 2 + (i / 12) * (PI * 0.86)
    pts.push([Math.cos(a) * 0.25, 0.25 + Math.sin(a) * 0.25])
  }
  pts.push([0.065, 0.5], [0.06, 0.68], [0.08, 0.7], [0.08, 0.72])
  return pts
}
function Potion() {
  const liquid = potionLiquid()
  useFrame(({ clock }) => {
    potionLiquid().emissiveIntensity = 0.7 + Math.sin(clock.elapsedTime * 2) * 0.25
  })
  const label = T.custom('potionLabel', 128, 96, (ctx, w, h) => {
    ctx.fillStyle = '#f1e2bd'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#7a4a2a'
    ctx.lineWidth = 4
    ctx.strokeRect(6, 6, w - 12, h - 12)
    ctx.fillStyle = '#7a1f4a'
    ctx.font = 'bold 44px serif'
    ctx.fillText('✦', w / 2 - 20, h / 2 + 16)
  })
  return (
    <group>
      <P g={G.sph(0.215, 24, 18)} m={liquid} p={[0, 0.25, 0]} s={[1, 0.92, 1]} />
      <Puffs p={[0, 0.12, 0]} count={5} height={0.3} size={0.025} color="#ffd1ec" opacity={0.8} speed={0.45} />
      <P flat g={G.lathe('flask', flaskProfile(), 28)} m={M.glass('#ffffff', { thickness: 0.05, roughness: 0.02, side: THREE.DoubleSide, depthWrite: false }, 'flask')} renderOrder={2} />
      <P g={G.cyl(0.07, 0.055, 0.12, 12)} m={M.std('#b08550', 0.9)} p={[0, 0.74, 0]} />
      <P g={G.tor(0.065, 0.012, 6, 16)} m={M.std('#7a1f4a', 0.6)} p={[0, 0.66, 0]} r={[PI / 2, 0, 0]} />
      <group position={[0, 0.3, 0.255]} rotation={[0, 0, 0.05]}>
        <P flat g={G.plane(0.16, 0.12)} m={M.tex('potionLabel', label, 0.8)} />
      </group>
      <GlowSprite p={[0, 0.27, 0]} size={1} color="#ff6fbf" opacity={0.4} pulse={0.15} />
    </group>
  )
}

const potionLiquid = () =>
  mat('potionLiquid', () => new THREE.MeshPhysicalMaterial({ color: '#ff4fa3', emissive: '#d6249a', emissiveIntensity: 0.8, roughness: 0.1, transmission: 0.3, thickness: 0.4, toneMapped: false }))

/* 45 ─ scroll */
function Scroll() {
  const paper = M.std(C.parchment, 0.85)
  const wood = M.std(C.darkWood, 0.5)
  return (
    <group position={[0, 0.44, 0]} rotation={[0.15, 0.3, 0.38]}>
      <P g={G.cyl(0.13, 0.13, 0.66, 20)} m={paper} />
      <P g={G.tor(0.12, 0.02, 6, 20)} m={M.std('#d8c08a', 0.9)} p={[0, 0.33, 0]} r={[PI / 2, 0, 0]} />
      <P g={G.tor(0.12, 0.02, 6, 20)} m={M.std('#d8c08a', 0.9)} p={[0, -0.33, 0]} r={[PI / 2, 0, 0]} />
      {[-1, 1].map((s) => (
        <group key={s}>
          <P g={G.cyl(0.035, 0.035, 0.08, 10)} m={wood} p={[0, s * 0.37, 0]} />
          <P g={G.sph(0.05, 10, 8)} m={wood} p={[0, s * 0.43, 0]} />
        </group>
      ))}
      <P g={G.tor(0.135, 0.022, 6, 24)} m={M.std('#b81d2a', 0.5)} r={[PI / 2, 0, 0]} />
      <P g={G.box(0.03, 0.2, 0.006)} m={M.std('#b81d2a', 0.5)} p={[0.03, -0.1, 0.14]} r={[0, 0, 0.3]} />
      <P g={G.cyl(0.055, 0.06, 0.025, 14)} m={M.std('#a3141f', 0.4)} p={[0, 0, 0.145]} r={[PI / 2, 0, 0]} />
    </group>
  )
}

/* 46 ─ pawprint (clue plaque with a glowing track) */
function Pawprint() {
  const pad = M.std('#cde9ff', 0.3, 0, { emissive: '#6fc8ff', emissiveIntensity: 0.9 }, 'pawpad')
  const paw = G.merged('paw', () => [
    { g: G.sph(0.1, 14, 10), p: [0, -0.06, 0], s: [1.15, 0.9, 0.35] as V3 },
    { g: G.sph(0.045, 12, 8), p: [-0.12, 0.07, 0], s: [1, 1.25, 0.35] as V3 },
    { g: G.sph(0.045, 12, 8), p: [-0.045, 0.13, 0], s: [1, 1.25, 0.35] as V3 },
    { g: G.sph(0.045, 12, 8), p: [0.045, 0.13, 0], s: [1, 1.25, 0.35] as V3 },
    { g: G.sph(0.045, 12, 8), p: [0.12, 0.07, 0], s: [1, 1.25, 0.35] as V3 },
  ])
  return (
    <group>
      <P g={G.hemi(0.3, 16, 6)} m={M.std(C.snow, 0.9)} s={[1, 0.3, 0.7]} />
      <group position={[0, 0.42, 0]} rotation={[-0.1, 0, 0]}>
        <P g={G.cyl(0.34, 0.34, 0.07, 32)} m={M.std('#6a4426', 0.7)} r={[PI / 2, 0, 0]} />
        <P g={G.tor(0.34, 0.025, 8, 40)} m={M.std('#4a2f1a', 0.7)} />
        <P g={G.circle(0.31, 32)} m={M.std(C.snow, 0.85)} p={[0, 0, 0.037]} />
        <P flat g={paw} m={pad} p={[0, 0, 0.045]} />
        <P g={G.hemi(0.16, 12, 6)} m={M.std(C.snow, 0.9)} p={[0, 0.33, 0]} s={[1.2, 0.35, 0.4]} />
      </group>
      <GlowSprite p={[0, 0.42, 0.12]} size={0.8} color="#8fd8ff" opacity={0.35} pulse={0.2} />
    </group>
  )
}

/* 47 ─ mirror (hand mirror) */
function Mirror() {
  const glass = mat('mirrorGlass', () => new THREE.MeshPhysicalMaterial({ color: '#dceeff', metalness: 1, roughness: 0.03, emissive: '#2a3a55', emissiveIntensity: 0.35, envMapIntensity: 1.6 }))
  const gold = M.metal(C.gold, 0.25)
  const glint = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    const g = glint.current
    if (!g) return
    const k = (clock.elapsedTime * 0.4) % 1
    g.scale.setScalar(Math.max(0.001, Math.sin(Math.min(1, k * 4) * PI)))
    g.rotation.z = clock.elapsedTime
  })
  return (
    <group>
      <P g={G.sph(0.07, 12, 8)} m={gold} p={[0, 0.04, 0]} s={[1, 0.6, 1]} />
      <P g={G.cyl(0.03, 0.045, 0.3, 10)} m={gold} p={[0, 0.22, 0]} />
      <P g={G.tor(0.04, 0.015, 6, 14)} m={gold} p={[0, 0.36, 0]} r={[PI / 2, 0, 0]} />
      <group position={[0, 0.64, 0]} scale={[1, 1.22, 1]}>
        <P g={G.cyl(0.25, 0.25, 0.04, 32)} m={M.std('#6b2a4a', 0.5)} r={[PI / 2, 0, 0]} />
        <P g={G.tor(0.25, 0.035, 8, 40)} m={gold} />
        <P g={G.circle(0.235, 32)} m={glass} p={[0, 0, 0.022]} />
        <group ref={glint} position={[-0.09, 0.08, 0.03]}>
          <P flat g={G.extrude('glint', () => S.star(4, 0.07, 0.012), { depth: 0.001, bevelEnabled: false })} m={M.flame('#ffffff', 0.95)} />
        </group>
      </group>
      <P g={G.oct(0.045)} m={M.gloss('#3fb6a8', 0.05)} p={[0, 0.97, 0]} />
      {[-1, 1].map((x) => (
        <P key={x} g={G.sph(0.03, 8, 6)} m={gold} p={[x * 0.29, 0.64, 0]} />
      ))}
    </group>
  )
}

/* 48 ─ locket */
function Locket() {
  const ref = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    if (ref.current) ref.current.rotation.z = Math.sin(clock.elapsedTime * 1.4) * 0.06
  })
  const gold = M.metal('#e3b54f', 0.22)
  const chain = G.merged('chain', () => {
    const curve = new THREE.CatmullRomCurve3(
      [
        [0, 0.64, 0],
        [0.13, 0.78, 0],
        [0.12, 0.92, 0],
        [0, 0.98, 0],
        [-0.12, 0.92, 0],
        [-0.13, 0.78, 0],
      ].map(([x, y, z]) => new THREE.Vector3(x, y, z)),
      true,
    )
    return Array.from({ length: 30 }, (_, i) => {
      const t = i / 30
      const p = curve.getPointAt(t)
      const tan = curve.getTangentAt(t)
      const a = Math.atan2(tan.y, tan.x)
      return { g: G.tor(0.018, 0.005, 4, 10), p: [p.x, p.y, p.z] as V3, r: [i % 2 ? PI / 2 : 0, 0, a] as V3, s: [1.4, 1, 1] as V3 }
    })
  })
  return (
    <group ref={ref}>
      <P g={chain} m={gold} />
      <P g={G.tor(0.035, 0.012, 6, 14)} m={gold} p={[0, 0.62, 0]} r={[0, PI / 2, 0]} />
      <group position={[0, 0.34, 0]}>
        <P g={G.extrude('locket', () => S.heart(0.3), { depth: 0.07, bevelThickness: 0.03, bevelSize: 0.025, bevelSegments: 3, curveSegments: 18 })} m={gold} />
        <P g={G.extrude('heart-in', () => S.heart(0.2), { depth: 0.01, bevelThickness: 0.008, bevelSize: 0.008 })} m={M.metal('#f0cd75', 0.45)} p={[0, 0.02, 0.06]} />
        <P g={G.oct(0.045)} m={M.gloss('#c4122a', 0.03)} p={[0, 0.02, 0.085]} s={[1, 1, 0.6]} />
        <P g={G.cyl(0.015, 0.015, 0.06, 8)} m={gold} p={[0.27, 0.07, 0]} r={[PI / 2, 0, 0]} />
      </group>
    </group>
  )
}

/* 49 ─ button */
function ButtonItem() {
  const holes = G.merged('btnHoles', () =>
    [
      [-0.08, 0.08],
      [0.08, 0.08],
      [-0.08, -0.08],
      [0.08, -0.08],
    ].map(([x, y]) => ({ g: G.cyl(0.035, 0.035, 0.1, 10), p: [x, y, 0] as V3, r: [PI / 2, 0, 0] as V3 })),
  )
  return (
    <group position={[0, 0.4, 0]} rotation={[-0.08, 0.3, 0]}>
      <P g={G.cyl(0.38, 0.38, 0.08, 36)} m={M.gloss('#3fa7a0', 0.2)} r={[PI / 2, 0, 0]} />
      <P g={G.tor(0.34, 0.035, 8, 40)} m={M.gloss('#2f8a84', 0.2)} p={[0, 0, 0.035]} />
      <P g={G.tor(0.34, 0.035, 8, 40)} m={M.gloss('#2f8a84', 0.2)} p={[0, 0, -0.035]} />
      <P flat g={holes} m={M.std('#123a38', 0.6)} />
      <P g={G.box(0.24, 0.025, 0.02)} m={M.std('#e0303e', 0.8)} p={[0, 0, 0.05]} r={[0, 0, PI / 4]} />
      <P g={G.box(0.24, 0.025, 0.02)} m={M.std('#e0303e', 0.8)} p={[0, 0, 0.05]} r={[0, 0, -PI / 4]} />
      <P g={G.tube('thread', [[0.08, -0.08, 0.05], [0.18, -0.18, 0.08], [0.24, -0.34, 0.05], [0.2, -0.4, 0.0]], 0.01, 16, 4)} m={M.std('#e0303e', 0.8)} />
    </group>
  )
}

/* 50 ─ tag */
const tagShape = () => {
  const s = S.poly([
    [-0.12, 0.35],
    [0.12, 0.35],
    [0.2, 0.25],
    [0.2, -0.35],
    [-0.2, -0.35],
    [-0.2, 0.25],
  ])
  // flip so point is up: shape already has the point at top
  s.holes.push(S.circleHole(0, 0.25, 0.035))
  return s
}
function Tag() {
  const tex = T.custom('tagtex', 128, 192, (ctx, w, h) => {
    ctx.fillStyle = '#c99a62'
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#5a2a1a'
    ctx.font = 'italic 26px serif'
    ctx.textAlign = 'center'
    ctx.fillText('for', w / 2, h * 0.5)
    ctx.fillText('you', w / 2, h * 0.66)
    ctx.fillStyle = '#c4122a'
    ctx.font = '30px serif'
    ctx.fillText('♥', w / 2, h * 0.86)
  })
  const ref = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    if (ref.current) ref.current.rotation.y = Math.sin(clock.elapsedTime * 0.9) * 0.25
  })
  const kraft = M.std('#c99a62', 0.9)
  const cardGeo = useMemo(() => G.extrude('tag', tagShape, { depth: 0.015, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 }), [])
  return (
    <group>
      <group ref={ref} position={[0, 0.39, 0]}>
        <P g={cardGeo} m={kraft} />
        <P flat g={G.plane(0.34, 0.5)} m={M.tex('tagtex', tex, 0.9)} p={[0, -0.09, 0.013]} />
        <P g={G.tor(0.04, 0.008, 6, 14)} m={M.metal(C.gold)} p={[0, 0.25, 0]} />
        <P g={G.tube('tagString', [[0, 0.25, 0], [0.06, 0.4, 0.02], [0.0, 0.55, 0], [-0.06, 0.4, -0.02], [0, 0.25, 0]], 0.008, 30, 4)} m={M.std(C.red, 0.7)} />
        <Holly p={[0.0, 0.3, 0.04]} s={0.5} r={[0.6, 0, 0]} />
      </group>
      <P g={G.cyl(0.14, 0.17, 0.04, 16)} m={M.std(C.darkWood, 0.7)} p={[0, 0.02, 0]} />
    </group>
  )
}

export const MYSTIC = {
  ember: Ember,
  rune: Rune,
  shard: Shard,
  potion: Potion,
  scroll: Scroll,
  pawprint: Pawprint,
  mirror: Mirror,
  locket: Locket,
  button: ButtonItem,
  tag: Tag,
} as const
