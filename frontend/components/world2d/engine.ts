/**
 * Frostbound 2D engine — one Pixi Application, a camera render-group with
 * ground / decal / actors (y-sorted) / over / additive lights / labels, and screen-space
 * snow, fog, aurora and vignette. Ports LocalPlayer / RemotePlayers / Interactables behaviour.
 *
 * Startup is incremental: the scene is a generator and every texture bake / big-Graphics
 * tessellation is queued on the Baker, drained BUILD_BUDGET_MS per frame nearest-to-camera
 * first. `engine.ready` resolves (and the host gets a `world2d:ready` event, plus
 * `world2d:progress` {progress} along the way) once everything has landed.
 */
import { Application, Container, Graphics, Sprite, Text, TextureSource, TilingSprite } from 'pixi.js'
import { PLAZA, PLAZA_RADIUS, WORLD_RADIUS, ZONE_CENTERS, ZONE_INFO, landmarkPosition, mulberry32, type Collider } from '@/components/three/world/layout'
import { nearest, registry } from '@/components/game/interactables'
import { useGame, me, players, nextId } from '@/lib/store'
import { send } from '@/lib/net'
import { ambient, sfx, type VoiceMood } from '@/lib/audio/sfx'
import type { Vec3 } from '@/lib/game/protocol'
import { createAvatar, createNpc, type CharacterView, type CharAnim, type Dir } from './characters'
import { Baker, makeFootprint, makePillar, makeSnowball, makeSoftTextures, sprite, warmTree, type Baked, type SoftTex } from './art'
import { buildMapSteps, collide2d, drawFlame, font, resolveFonts, type Layers, type WorldMap } from './map'
import { Footprints, Particles, Snowfall } from './fx'
import { BuddyWalk, Critters, Splats, type View } from './life'
import { currentDay, npcsOf, rebuildRegistry, stationEmoji, stationsOf, stationStatus, type StationStatus } from './interact'
import { S, makeMood, makePalette, mix, type Ambience, type Mood, type Pal, type Theme } from './palette'
import { buildTaleSteps, updateTale, type Tale } from './tale'
import { planRoute, planRouteEx, setRouteExtras } from './route'
import { Weather, makeWeatherTextures } from './weather'
import { prefersReducedMotion } from '@/components/ui/a11y'
import { Decor, type DecorSpot } from './decor'
import { Grade } from './grade'
import { DayNight } from './life/daynight'
import { Giant, GIANT_POS } from './life/giant'
import { claimFirstSnow, nightness, nightFlicker } from './life/lamplight'
import { weatherBed } from '@/lib/audio/weatherbed'
import { tNow } from '@/lib/i18n/client'
import { Finale } from './finale'
import { SpeakRings } from './speaking'
import { Companions, type PetHost } from './companion'
import { CollabFx } from './collab'
import { DECOR_INFO, type DecorKind } from '@/lib/game/schema'
import { useCeremony } from '@/components/game/ceremony/store'
import { UnmaskFx } from './unmask'
import { setWorldQuality } from './quality'
import { getGfxMode, isLegacyGfx, onGfxMode, resolutionFor, startEffectLevel, type GfxMode } from './gfx'
import { DomLabels, registerTag, setDomTags } from './domlabels'
import { primeBakeCache } from './bakecache'
import { textRes, setBakeTarget, setTextDpr, setTextZoom } from './textres'

type GameState = ReturnType<typeof useGame.getState>
type Room = NonNullable<GameState['room']>

const isTyping = () => {
  const el = document.activeElement as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
}
const round = (n: number) => Math.round(n * 100) / 100
/** camera zoom lands on half steps: one world pixel is a whole / half number of device pixels, nothing shimmers */
const snapZoom = (z: number) => (z < 1 ? Math.max(0.5, Math.round(z * 4) / 4) : Math.round(z * 2) / 2)
const damp = (a: number, b: number, lambda: number, dt: number) => a + (b - a) * (1 - Math.exp(-lambda * dt))
const EMOTES = ['👋', '😂', '❤️', '🎉', '😮', '🤔']
const SNOW = { speed: 15, loft: 4.2, gravity: 14 }

function dirFrom(dx: number, dz: number, cur: Dir): Dir {
  const ax = Math.abs(dx), az = Math.abs(dz)
  if (ax < 1e-4 && az < 1e-4) return cur
  const horizontal = cur === 'left' || cur === 'right'
  const useX = horizontal ? ax * 1.25 >= az : ax > az * 1.25
  return useX ? (dx > 0 ? 'right' : 'left') : dz > 0 ? 'down' : 'up'
}
const animOf = (a: string): CharAnim => (a === 'walk' || a === 'run' || a === 'dance' ? a : 'idle')

type Ch = {
  view: CharacterView; x: number; z: number; dir: Dir; anim: CharAnim
  emoji: string | null; bubble: string | null; stepAcc: number; foot: number
  /** the soft pool of lantern-light everyone carries after dusk (lives in the additive lights layer so it batches) */
  halo: Sprite | null
}
type NpcEnt = Ch & {
  id: string; name: string; species: string | null; home: Dir; nextIdle: number; near: boolean; emoteUntil: number
  /** wander loop (world units) around the NPC's spot; loop[0] is the spot itself */
  loop: [number, number][]; wp: number; walking: boolean; wait: number
  face: Dir; look: number; lastGreet: number; danceUntil: number; reg: Vec3 | null
  /** finale: the spot near the players this NPC walks to, the route there, time on the way, said their line */
  gather: [number, number] | null; gRoute: [number, number][]; gSince: number; gSaid: boolean
}
type Station = {
  id: string; x: number; y: number; status: StationStatus | ''; present: number; active: boolean
  c: Container; icon: Text; ringWrap: Container; ring: Graphics; glow: Sprite; label: Label
}
type Ball = { key: string; from: Vec3; v: [number, number, number]; t0: number; T: number; s: Sprite; sh: Sprite; mine: boolean; by: string }
type Hit = { kind: 'me' | 'remote' | 'npc'; ch: Ch; npc?: NpcEnt }
/** Per-frame bake / build budget: keeps weak GPUs responsive while the village assembles. */
const BUILD_BUDGET_MS = 8
/** per-frame build / bake budget while the loader is still up (the first screenful is not baked yet) */
const HERO_BUDGET_MS = 42
/** the loader never outlives this (ms since init); unbaked props fade in afterwards */
const HERO_CAP_MS = 9000
/** every ambience a day can have (dev look override validates against it) */
const AMBIENCES = ['morning', 'afternoon', 'dusk', 'night', 'blizzard', 'aurora', 'fog'] as const satisfies readonly Ambience[]
const pick = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)]!
const LAKE = landmarkPosition('lake')
/** Footstep surface under a world point: plaza cobbles, the frozen lake, or snow. */
function surfaceAt(x: number, z: number): 'cobble' | 'ice' | 'snow' {
  if (x * x + z * z < PLAZA_RADIUS * PLAZA_RADIUS) return 'cobble'
  if (Math.hypot(x - LAKE[0], z - LAKE[2]) < 8.4) return 'ice'
  return 'snow'
}
const GREET = {
  light: ['Oh! Hello, {u}!', 'Cocoa’s still warm, {u}!', 'Mind the ice, {u}!', 'Merry evening, {u}!', 'There you are, {u}!'],
  dark: ['Ah… {u}. I sensed you.', 'Shh… the pines are listening.', 'Back again, {u}?', 'The lanterns flickered. That was you?', 'Careful where you step, {u}…'],
}
const THROWBACK = { light: ['Ha! Take that! ❄️', 'Two can play, friend!', 'Incoming!'], dark: ['Heh. My turn…', 'The snow remembers…', 'Boo! ❄️'] }
/** What the villagers say when they gather round the friends at the end of the tale. */
const FINALE_LINES = {
  light: {
    win: ['We did it! 🎄', 'Merry Christmas, all of you!', 'Look what we made together!', 'Best Christmas the village ever had!', 'Cocoa’s on me tonight!'],
    near: ['Next year, together! ❤️', 'Still the coziest Christmas ever!', 'Look how bright it is!', 'We’ll get it next time, friends!', 'What matters is we’re all here.'],
  },
  dark: {
    win: ['The spirits are dancing! 👻', 'Boo-tiful work, friends!', 'Even the shadows are cheering!', 'The lanterns will tell of you!'],
    near: ['The night still glows for you.', 'Next winter, we haunt it together!', 'The lanterns remember you kindly.', 'Not every riddle wants solving… hehe.'],
  },
}
const CHEER = { light: ['🎉', '🥳', '❤️', '✨', '🎄', '👏', '⭐'], dark: ['👻', '✨', '💜', '🕯️', '🎉', '🦇', '🌙'] }
const GIANT_NPC = { light: ['Go go go, friends! ⛄', 'Take that, big fella!', 'He’s wobbling!'], dark: ['The big one grins…', 'Snow versus snow. Heh.', 'Chip him down…'] }
const GOTCHA = { light: ['Gotcha! ☃️', 'Fair’s fair!', 'Hehe, bullseye!'], dark: ['Gotcha… heh heh.', 'The winter bites back!', 'Tag. You’re it.'] }

/** set by the Engine: tags are drawn as DOM overlays (crisp), and the current theme for their skin */
let domOn = false
let darkTheme = false
class Label {
  c = new Container()
  bg = new Graphics()
  t: Text
  private last = ''
  /** current text / backing colour: read by the DOM label layer (domlabels.ts), which draws the sign crisply */
  private txt = ''
  private sub = ''
  private fill = { color: 0, alpha: 0.78 }
  constructor(size: number) {
    this.t = new Text({ text: '', style: { fontFamily: font.sans, fontSize: size, fontWeight: '800', fill: 0xffffff, align: 'center', lineHeight: size * 1.25 }, resolution: textRes() })
    this.t.anchor.set(0.5)
    this.c.addChild(this.bg, this.t)
    if (domOn) {
      // DOM mode: the Pixi pill stays measured but invisible; a DOM element is projected over it
      this.t.renderable = false
      this.bg.renderable = false
      registerTag({ node: this.c, text: () => this.txt, sub: () => this.sub, dark: darkTheme, anchor: 'center', kind: 'sign', bg: () => this.fill })
    }
  }
  set(text: string, bg: number, alpha = 0.78) {
    const key = text + bg + alpha
    if (key === this.last) return
    this.last = key
    const nl = text.indexOf('\n')
    this.txt = nl < 0 ? text : text.slice(0, nl)
    this.sub = nl < 0 ? '' : text.slice(nl + 1)
    this.fill = { color: bg, alpha }
    this.t.text = text
    const w = this.t.width + 22, h = this.t.height + 8
    this.bg.clear().roundRect(-w / 2, -h / 2, w, h, h / 2).fill({ color: bg, alpha }).stroke({ width: 1.5, color: 0xffffff, alpha: 0.25 })
  }
}

export class Engine {
  readonly app = new Application()
  private destroyed = false
  private inited = false
  private host: HTMLElement
  // scene graph
  private cam = new Container({ isRenderGroup: true })
  private L: Layers = { ground: new Container(), decal: new Container(), actors: new Container(), over: new Container(), lights: new Container(), ui: new Container() }
  private screen = new Container()
  /**
   * Crisp mode draws the world in two halves with the atmosphere sandwiched between them:
   *   cam (ground, decals) -> screenBack (fog, aurora, colour lift, sun wash, god-rays) -> camF (actors / props,
   *   lights, ui) -> screen (snow, weather streaks, vignette, guide arrow, photo frame).
   * Characters, props and labels are therefore never washed out by the fog / grade quads. camF mirrors cam.
   */
  private screenBack = new Container()
  private camF = new Container()
  private fogA: TilingSprite | null = null
  private fogB: TilingSprite | null = null
  private vignette: Sprite | null = null
  private auroras: Sprite[] = []
  private snow: Snowfall | null = null
  private arrow = new Container()
  private arrowText: Text | null = null
  // scene (theme dependent)
  private sceneKey = ''
  private bk: Baker | null = null
  private soft: SoftTex | null = null
  private pal: Pal = makePalette('light')
  private mood: Mood = makeMood('light', 'dusk', 1)
  private moodKey = ''
  private map: WorldMap | null = null
  private puffs: Particles | null = null
  private sparks: Particles | null = null
  private feet: Footprints | null = null
  private pillar: { baked: Baked; top: [number, number] } | null = null
  private ballTex: Baked | null = null
  private extra: Collider[] = []
  private tale: Tale | null = null
  // village decorations (decor.ts): placed sprites, tree ornaments, placement mode
  private decor: Decor | null = null
  /** a decoration on its way: walk to the spot, then hang it */
  private decorGo: { kind: DecorKind; spot: DecorSpot; t: number } | null = null
  private lastDecorFx: GameState['decorFx'] = null
  // actors
  private meCh: Ch | null = null
  private meName = ''
  private remotes = new Map<string, Ch>()
  private remoteVer = -1
  private npcs: NpcEnt[] = []
  private npcRing = new Graphics()
  private stations: Station[] = []
  private stationKey = ''
  private plazaLabels: { vote: Label; clues: Label; book: Label } | null = null
  private balls: Ball[] = []
  private seenBalls = new Set<number>()
  private myThrows: number[] = []
  private marker = new Graphics()
  private markerT = 0
  // input / player
  private keys = new Set<string>()
  private vel = { x: 0, z: 0 }
  private target: { x: number; z: number } | null = null
  /** remaining waypoints after `target` (minimap walk-to) */
  private route: [number, number][] = []
  private pending: string | null = null
  private stuck = { t: 0, x: 0, z: 0 }
  /** auto-walk (guide / minimap / social): the real destination, re-planned when wedged */
  private goal: { x: number; z: number; reached: boolean; replans: number } | null = null
  /** unreachable goal: a glowing chevron trail on the ground from where we stopped towards it */
  private trail = new Graphics()
  private trailT = 0
  private trailFrom: [number, number] | null = null
  private trailTo: [number, number] | null = null
  /** the guide's beacon: a pulsing ring + light column on whatever Wick is pointing at */
  private beacon = new Graphics()
  private beaconAt: { x: number; z: number } | null = null
  private danceUntil = 0
  private lastSent = { t: 0, x: 0, z: 0, r: 0, anim: '' }
  private lastNearby = ''
  private mouse = { x: 0, z: 0, at: 0 }
  private pointers = new Map<number, { x: number; y: number; sx: number; sy: number }>()
  private drag = { active: false, moved: false, pinch: false, startDist: 0, startZoom: 1, peekX0: 0, peekY0: 0 }
  // camera
  private camX = 0
  private camY = 0
  private zoom = 1
  private zoomUser = 1
  private peek = { x: 0, y: 0 }
  private shake = 0
  private time = 0
  // store diffing
  private last: { room: GameState['room']; results: GameState['results']; snowballs: GameState['snowballs']; hitFx: number; prankFx: GameState['prankFx']; presence: GameState['presence']; nearby: GameState['nearby'] } = { room: null, results: {}, snowballs: [], hitFx: 0, prankFx: null, presence: {}, nearby: null }
  private prankUntil = 0
  private seenResults = new Set<string>()
  private cleanup: (() => void)[] = []
  // incremental build
  private heroNear0 = 0
  private heroNear = 0
  private building: Generator<void, void, void> | null = null
  private fading: Sprite[] = []
  private readyFired = false
  /** the first screenful (camera view + margin) is fully baked: until then the host keeps its loader up */
  private heroFired = false
  private heroCheck = 0
  private resolveReady: () => void = () => {}
  private lastProgress = -1
  private initAt = 0
  /** Resolves once the first village is fully built and every texture is baked (or the engine is destroyed). */
  readonly ready: Promise<void>
  // village life
  private splats: Splats | null = null
  private critters: Critters | null = null
  private walkers: Ch[] = []
  private later: { at: number; fn: () => void }[] = []
  private kick = { x: 0, y: 0 }
  private tally: { label: Label; n: number; last: number; t: number } | null = null
  private view: View = { x0: -1e9, x1: 1e9, y0: -1e9, y1: 1e9 }
  private npcAi = 0
  private npcById = new Map<string, NpcEnt>()
  private winDip = new Float32Array(0)
  // lighting transitions (current applied values ease toward this.mood)
  private lit = { tint: -1, lights: 1, dark: 0 }
  private litFrom = { tint: 0xffffff, lights: 1, dark: 0 }
  private litK = 1
  // weather (per-day ambience layers) + reduced motion
  private weather: Weather | null = null
  // screen-space colour grade, sun / moon wash and god-rays (grade.ts)
  private grade: Grade | null = null
  private dayNight: DayNight | null = null
  private giant: Giant | null = null
  private npcThrowAt = 0
  private npcGiantAt = 0
  private calm = false
  private snowCelebrated = false
  /** seconds since the first-snowfall moment began (0 = idle) */
  private firstSnowAt = 0
  private calmAt = -1
  private nudge = 0
  // photo mode: free camera, frozen village (optional), vignette + polaroid frame
  private photoOn = false
  private photoFreeze = false
  private photoCam = { x: 0, y: 0 }
  private photoK = 0
  private photoFrame: Graphics | null = null
  private photoVig: Sprite | null = null
  private photoFrameKey = ''
  // the tale's ending (finale.ts): the village celebrates; NPCs gather round the players
  private fin: Finale | null = null
  /** the Trickster unmask in the world: spin + mask pop + confetti (unmask.ts, driven by useCeremony.unmask) */
  private unmaskFx = new UnmaskFx()
  private gAx = 0
  private gAz = 0
  private gN = 1
  /** dev preview (`__w2d.previewFinale(win)`): celebrate without the room being finished */
  private finPreview: boolean | null = null
  /**
   * Dev / QA look override (`__w2dDebug.force({ ambience, theme, finale })`, or `?w2d=night&w2dTheme=dark`
   * in the URL): renders the village under any weather / time of day / theme whatever the room says.
   */
  private force: { ambience?: Ambience; theme?: Theme } = {}
  /** WebGL context lost: every baked render-texture is gone; the scene is rebuilt on restore */
  private ctxLost = false
  /** AI companion pets ("play along with your AI agent", ./companion) */
  private pets: Companions | null = null
  /** station work made visible: friends on the ring, progress lanterns, help beacons, overheard villagers (./collab) */
  private collab: CollabFx | null = null
  /** a solo player's villager friend: follows at a polite distance with a lantern (./life BuddyWalk) */
  private buddy: BuddyWalk | null = null
  /** voice chat: glowing rings / sound-waves around whoever is talking (see speaking.ts) */
  private speak: SpeakRings | null = null
  private petHost: PetHost = {
    meName: () => this.meName,
    ownerAt: (name) => {
      if (name === this.meName && this.meCh) return { x: me.p[0], z: me.p[2], dir: this.meCh.dir }
      const r = this.remotes.get(name)
      return r ? { x: r.x, z: r.z, dir: r.dir } : null
    },
    npcAt: (id) => { const n = this.npcById.get(id); return n ? { x: n.x, z: n.z } : null },
    npcSay: (id, text, x, z) => {
      const n = this.npcById.get(id)
      if (!n) return
      n.face = dirFrom(x - n.x, z - n.z, n.dir)
      n.walking = false
      n.view.setDir(n.face)
      n.view.setBubble(text)
      n.view.gesture('laugh')
      this.npcVoice(n, text, this.pal.theme === 'dark' ? 'spooky' : 'happy')
    },
    stationAt: (id) => { const st = this.stations.find((s) => s.id === id); return st ? { x: st.x / S, z: st.y / S } : null },
    collide: (x, z) => collide2d(x, z, 0.35, this.extra),
    onScreen: (x, z) => this.onScreen(x, z),
    walkMe: (x, z) => this.walkTo(x, z),
  }

  constructor(host: HTMLElement) {
    this.host = host
    void primeBakeCache() // IndexedDB sprite cache loads while pixi initialises
    this.ready = new Promise<void>((r) => { this.resolveReady = r })
  }

  /** 0..1 while the village assembles (bakes done / queued). */
  get progress(): number {
    if (this.readyFired) return 1
    const bk = this.bk
    if (!bk || this.building) return 0.04
    // behind the loader the bar tracks the first screenful (what the player is waiting for), not the whole village
    if (!this.heroFired && this.heroNear0 > 0) return Math.min(0.97, 0.06 + 0.9 * (1 - this.heroNear / this.heroNear0))
    return bk.total ? bk.done / bk.total : 0
  }

  async init() {
    this.initAt = performance.now()
    const legacy = isLegacyGfx()
    this.gfx = getGfxMode()
    this.legacy = legacy
    this.dpr = window.devicePixelRatio || 1
    this.perf.level = legacy ? 0 : startEffectLevel(this.gfx)
    // pixel art: magnify with nearest (crisp texels, no bilinear smear). Minification stays linear in
    // baked textures (see Baker.bake), so zooming out never shimmers.
    const X = (this.X = (new URLSearchParams(window.location.search).get('w2dX') ?? '').split(',')) // dev bisect flags
    if (!legacy && !X.includes('nn')) TextureSource.defaultOptions.scaleMode = 'nearest'
    const res = legacy ? Math.min(2, this.dpr) : resolutionFor(this.gfx, this.dpr)
    setTextDpr(res)
    // start the emoji font fetch NOW so it overlaps WebGL context creation instead of following it
    const emojiFam = (() => { try { return getComputedStyle(document.body).getPropertyValue('--font-emoji').trim() } catch { return '' } })()
    const emojiReady: Promise<unknown> = emojiFam && document.fonts
      ? Promise.race([document.fonts.load(`16px ${emojiFam}`, '🎄🏡🎪🌲⛸️🕰️🏛️🔥📌📖🔒✓👥').catch(() => 0), new Promise((r) => setTimeout(r, 500))])
      : Promise.resolve()
    await this.app.init({
      resizeTo: this.host,
      background: 0xe6edf6,
      antialias: legacy || X.includes('aa'),
      resolution: res,
      autoDensity: true,
      roundPixels: !legacy && !X.includes('rp'),
      preference: 'webgl',
      powerPreference: 'high-performance',
    })
    if (this.destroyed) { this.app.destroy({ removeView: true }, { children: true }); return }
    this.inited = true
    resolveFonts()
    await emojiReady // bounded (500 ms) and already running in parallel with app.init
    if (this.destroyed) return
    const canvas = this.app.canvas
    canvas.style.display = 'block'
    canvas.style.touchAction = 'none'
    this.host.appendChild(canvas)
    this.mountCrisp(canvas)
    console.info(`[world2d] graphics ${this.legacy ? 'legacy' : this.gfx}: resolution ${this.app.renderer.resolution} (device pixel ratio ${this.dpr}), effects level ${this.perf.level}`)

    this.L.actors.sortableChildren = true
    if (this.legacy || this.X.includes('nosplit')) {
      this.cam.addChild(this.L.ground, this.L.decal, this.L.actors, this.L.over, this.L.lights, this.L.ui)
      this.app.stage.addChild(this.cam, this.screen)
    } else {
      this.cam.addChild(this.L.ground, this.L.decal)
      this.camF.addChild(this.L.actors, this.L.over, this.L.lights, this.L.ui)
      this.app.stage.addChild(this.cam, this.screenBack, this.camF, this.screen)
    }
    this.bindInput(canvas)
    this.bindContext(canvas)
    this.readForce()
    this.spawn()
    this.app.ticker.add((tk) => { this.adapt(tk.deltaMS); this.idleCap(); this.tick(Math.min(0.05, tk.deltaMS / 1000)) })
    // after the tick moved everything: project the DOM name tags / signs onto the final positions
    this.app.ticker.add(() => {
      if (this.dom && this.inited && !this.destroyed && !this.ctxLost) this.dom.sync(this.camF, this.zoom, this.app.screen.width, this.app.screen.height, this.app.renderer.resolution)
    })
  }

  // ------------------------------------------------------------------ crispness (resolution, DPR, DOM labels)
  /**
   * The canvas is exactly the host's CSS size (autoDensity) and its backing store is CSS size x
   * resolution, so one canvas pixel is one device pixel: nothing is ever stretched by CSS. Names and
   * signs are DOM elements over the canvas. Also follows window / host resizes, a DPR change (moving the
   * window to another monitor, browser zoom) and the Graphics setting (sharp / balanced / battery).
   */
  private mountCrisp(canvas: HTMLCanvasElement) {
    const lg = this.legacy
    if (!lg && !this.X.includes('nodom')) {
      setDomTags(true); domOn = true
      this.dom = new DomLabels(this.host, font.sans)
      this.cleanup.push(() => { setDomTags(false); domOn = false; this.dom?.destroy(); this.dom = null })
    } else { setDomTags(false); domOn = false }
    this.setBakeBase()
    canvas.style.imageRendering = 'pixelated' // if the browser ever resamples the canvas, it must not smear
    // host size changes that are not window resizes (HUD layout, panels)
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => this.app.resize())
      ro.observe(this.host)
      this.cleanup.push(() => ro.disconnect())
    }
    // devicePixelRatio changes: a `resolution` media query only fires for the current value, so re-arm it each time
    let mq: MediaQueryList | null = null
    const onDpr = () => {
      this.dpr = window.devicePixelRatio || 1
      this.applyResolution()
      arm()
    }
    const arm = () => {
      mq?.removeEventListener('change', onDpr)
      mq = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
      mq.addEventListener('change', onDpr)
    }
    arm()
    this.cleanup.push(() => mq?.removeEventListener('change', onDpr))
    if (!lg) {
      this.cleanup.push(onGfxMode((m) => {
        this.gfx = m
        this.perf.res = 0
        this.perf.level = startEffectLevel(m)
        this.perf.n = 0; this.perf.slow = 0; this.perf.bad = 0
        this.applyResolution()
        this.applyEffectLevel()
        console.info(`[world2d] graphics ${m}: resolution ${this.app.renderer.resolution}, effects level ${this.perf.level}`)
      }))
    }
  }
  /** device pixels per world pixel at the resting camera zoom: the density baked sprites are rendered at */
  private setBakeBase() {
    if (this.legacy) { setBakeTarget(0); return }
    const H = this.app.screen.height || this.host.clientHeight || 720
    setBakeTarget(this.app.renderer.resolution * snapZoom(this.baseZoom(H)))
  }
  private applyResolution() {
    if (this.legacy || this.destroyed || !this.inited) return
    const res = resolutionFor(this.gfx, this.dpr, this.perf.res)
    const r = this.app.renderer
    if (Math.abs(r.resolution - res) > 0.01) {
      r.resize(this.host.clientWidth || r.screen.width, this.host.clientHeight || r.screen.height, res)
      setTextDpr(res)
      console.info(`[world2d] resolution ${res} (device pixel ratio ${this.dpr}, ${this.gfx})`)
    }
  }
  private applyEffectLevel() {
    const lv = this.perf.level
    setWorldQuality(lv)
    for (const o of [this.fogA, this.fogB, ...this.auroras]) if (o) o.renderable = lv < 2
    this.weather?.quality(lv)
    this.grade?.quality(lv)
    this.fin?.quality(lv)
    this.pets?.quality(lv)
  }

  // ------------------------------------------------------------------ scene lifecycle
  /**
   * Builds the scene as a generator so the engine can spread it over frames. Geometry is
   * recorded here (cheap); tessellation + render-to-texture is queued on the Baker and
   * drained nearest-to-camera first by pumpBuild(), BUILD_BUDGET_MS per frame.
   */
  private *sceneSteps(room: Room): Generator<void, void, void> {
    this.teardownScene()
    const theme: Theme = this.themeOf(room)
    const p = (this.pal = makePalette(theme, room.way.palette))
    darkTheme = theme === 'dark'
    this.app.renderer.background.color = p.bg
    const bk = (this.bk = new Baker(this.app.renderer))
    bk.lazy = true
    bk.onReady = (s) => {
      // textures that land after the first frames fade in instead of popping
      if (s.alpha === 1 && s.parent) { s.alpha = 0; this.fading.push(s) }
    }
    const soft = (this.soft = makeSoftTextures(bk))
    yield
    const map = yield* buildMapSteps(bk, soft, p, this.L)
    this.extra = map.extraColliders
    this.winDip = new Float32Array(map.windows.length)
    // this tale's dressing: signposts, plaza banner, district props, palette bunting, beacons
    this.tale = yield* buildTaleSteps(bk, soft, p, this.L, map, room.way)
    setRouteExtras(this.extra)
    // tiny textures that are used directly (not through sprite()) bake right away
    bk.lazy = false
    this.pillar = makePillar(bk, p)
    this.ballTex = makeSnowball(bk, p)
    const fp = makeFootprint(bk, p)
    bk.lazy = true
    this.feet = new Footprints(this.L.decal, fp.tex, fp.ax, fp.ay)
    this.splats = new Splats(this.L, bk, p)
    this.giant = new Giant({ actors: this.L.actors, decal: this.L.decal, ui: this.L.ui, bk, p, puffs: this.puffs, sparks: this.sparks })
    this.npcRing = new Graphics()
    this.L.decal.addChild(this.npcRing)
    this.marker = new Graphics()
    this.L.decal.addChild(this.marker)
    this.trail = new Graphics()
    this.L.decal.addChild(this.trail)
    this.beacon = new Graphics()
    this.L.decal.addChild(this.beacon)
    this.puffs = new Particles(this.L.over, soft.puff, 220, false)
    this.sparks = new Particles(this.L.over, soft.spark, 260, true)
    this.critters = new Critters(this.L, bk, soft, p, this.extra)
    this.pets?.destroy()
    this.pets = new Companions(this.L, soft, p, this.puffs, this.sparks, this.petHost)
    this.speak?.destroy()
    this.speak = new SpeakRings(this.L.actors, this.L.lights, soft.glow, p.glow)
    this.pets.quality(this.perf.level)
    this.decor = new Decor({ L: this.L, bk, soft, p, map, extra: this.extra, puffs: this.puffs, sparks: this.sparks })
    this.lastDecorFx = useGame.getState().decorFx
    yield

    // screen layer
    const w = this.app.screen.width, h = this.app.screen.height
    this.fogA = new TilingSprite({ texture: soft.fog, width: w, height: h })
    this.fogB = new TilingSprite({ texture: soft.fog, width: w, height: h })
    this.fogB.tileScale.set(1.7)
    this.auroras = [0x5dffb0, 0xb06bff, 0x6be4ff].map((c) => {
      const s = new Sprite(soft.aurora)
      s.blendMode = 'add'
      s.tint = c
      s.anchor.set(0.5, 0)
      return s
    })
    this.vignette = new Sprite(soft.vignette)
    this.snow = new Snowfall(this.screen, soft.flake)
    const back = this.legacy || this.X.includes('nosplit') ? this.screen : this.screenBack
    back.addChildAt(this.fogB, 0)
    back.addChildAt(this.fogA, 0)
    for (const a of this.auroras) back.addChild(a)
    this.grade = new Grade(back, bk, soft, p)
    this.grade.quality(this.perf.level)
    this.dayNight = new DayNight(this.screen, p.theme === 'dark')
    this.dayNight.quality(this.perf.level)
    this.screen.addChild(this.vignette)
    // per-day weather: stars at the back of the screen layer, streaks + frost above the vignette,
    // long shadows on the ground decals, sun glints / fog banks over the world
    this.weather = new Weather(this.screen, this.L.decal, this.L.over, soft, makeWeatherTextures(bk), p)
    this.weather.quality(this.perf.level)
    this.applyEffectLevel()
    this.arrow = new Container()
    const tri = new Graphics().poly([0, -16, 12, 8, -12, 8], true).fill(p.glow).stroke({ width: 2.5, color: p.outline })
    tri.label = 'tri'
    this.arrowText = new Text({ text: '', style: { fontFamily: font.sans, fontSize: 22 }, resolution: textRes() })
    this.arrowText.anchor.set(0.5)
    this.arrow.addChild(tri, this.arrowText)
    this.arrow.visible = false
    this.screen.addChild(this.arrow)
    // photo mode overlays (hidden until engine.photo(true))
    this.photoVig = new Sprite(soft.vignette)
    this.photoVig.tint = 0x120c08
    this.photoVig.visible = false
    this.photoFrame = new Graphics()
    this.photoFrame.visible = false
    this.photoFrameKey = ''
    this.screen.addChild(this.photoVig, this.photoFrame)

    // characters: you first (warmed now), NPCs as deferred jobs nearest-first
    const user = useGame.getState().user
    this.meName = user?.username ?? 'me'
    const look = user?.avatar ?? { body: '#d23c3c', accent: '#f2c14e', hat: 'beanie', scarf: true }
    const view = createAvatar(look, theme)
    view.setName(this.meName, { me: true })
    warmTree(this.app.renderer, view.root)
    this.meCh = this.makeCh(view, me.p[0], me.p[2])
    this.remoteVer = -1
    this.buildNpcs(room, bk)
    this.plazaLabels = { vote: new Label(15), clues: new Label(14), book: new Label(14) }
    for (const [k, pos] of [['vote', PLAZA.voteCircle], ['clues', PLAZA.clueBoard], ['book', PLAZA.storyBook]] as const) {
      const l = this.plazaLabels[k]
      l.c.position.set(pos[0] * S, pos[2] * S - (k === 'vote' ? 120 : 118))
      this.L.ui.addChild(l.c)
    }
    const tl = new Label(16)
    tl.c.visible = false
    this.L.ui.addChild(tl.c)
    this.tally = { label: tl, n: 0, last: -1e9, t: 9 }
    this.stationKey = ''
    this.moodKey = ''
    this.map = map
    // positional ambience: crackling bonfire, market wind-chimes, the clock tower's bell, an owl in the pines
    const mk = landmarkPosition('market'), tw = landmarkPosition('tower'), fo = landmarkPosition('forest')
    ambient.setSources([
      { id: 'bonfire', kind: 'fire', x: PLAZA.voteCircle[0], z: PLAZA.voteCircle[2] },
      { id: 'market-chimes', kind: 'chimes', x: mk[0], z: mk[2] },
      { id: 'tower', kind: 'church', x: tw[0], z: tw[2] },
      { id: 'pines-owl', kind: 'owl', x: fo[0], z: fo[2] },
    ])
  }

  /** NPC babble (Animal-Crossing style), positioned at the NPC. */
  private npcVoice(n: NpcEnt, text: string, mood: VoiceMood) {
    sfx.voice(n.name, n.species, { text, mood, at: { x: n.x, z: n.z } })
  }

  /** Advance the scene build + bake queue for at most BUILD_BUDGET_MS this frame. */
  private pumpBuild() {
    const t0 = performance.now()
    // behind the loader nobody sees frames: spend most of each one until the first screenful is baked
    const budget = this.heroFired ? BUILD_BUDGET_MS : HERO_BUDGET_MS
    while (this.building && performance.now() - t0 < budget) {
      if (this.building.next().done) this.building = null
    }
    const bk = this.bk
    const left = budget - (performance.now() - t0)
    if (bk && bk.pending && left > 0.5) bk.pump(left, this.camX, this.camY)
    if (bk && !this.heroFired && !this.building && this.map && (++this.heroCheck % 6 === 0 || !bk.pending)) {
      const z = Math.max(0.1, this.zoom)
      const r = Math.hypot(this.app.screen.width, this.app.screen.height) / 2 / z * 0.8 + 40
      // progressive reveal: the first screenful (a little tighter than the viewport corner) is enough; the rest
      // fades in as it bakes. Never keep the loader up more than HERO_CAP_MS whatever the device.
      this.heroNear = bk.pending ? bk.pendingNear(this.camX, this.camY, r) : 0
      if (this.heroNear > this.heroNear0) this.heroNear0 = this.heroNear
      if (this.heroNear === 0 || performance.now() - this.initAt > HERO_CAP_MS) this.fireHero()
    }
    if (bk && !this.readyFired) {
      const prog = this.progress
      if (Math.abs(prog - this.lastProgress) > 0.02) {
        this.lastProgress = prog
        this.host.dispatchEvent(new CustomEvent('world2d:progress', { detail: { progress: prog } }))
      }
      if (!this.building && !bk.pending && this.map) this.fireReady()
    }
  }

  private fireHero() {
    if (this.heroFired) return
    this.heroFired = true
    if (!this.destroyed) this.host.dispatchEvent(new CustomEvent('world2d:hero'))
  }

  private fireReady() {
    this.fireHero()
    if (this.readyFired) return
    this.readyFired = true
    this.resolveReady()
    if (!this.destroyed) {
      this.host.dispatchEvent(new CustomEvent('world2d:ready'))
      console.info(`[world2d] village ready in ${Math.round(performance.now() - this.initAt)} ms`)
    }
  }

  /** Place the camera on the player right away (used while the scene assembles). */
  private snapCamera() {
    const W = this.app.screen.width, H = this.app.screen.height
    { const z0 = this.baseZoom(H) * this.zoomUser; this.zoom = this.legacy ? z0 : snapZoom(z0) }
    this.camX = me.p[0] * S
    this.camY = me.p[2] * S - (H * 0.12) / this.zoom
    this.cam.scale.set(this.zoom)
    this.cam.position.set(Math.round(W / 2 - this.camX * this.zoom), Math.round(H / 2 - this.camY * this.zoom))
    this.camF.position.copyFrom(this.cam.position); this.camF.scale.copyFrom(this.cam.scale)
  }

  private teardownScene() {
    this.splats?.destroy()
    this.splats = null
    this.meCh?.view.destroy()
    this.meCh = null
    for (const r of this.remotes.values()) r.view.destroy()
    this.remotes.clear()
    this.buddy?.destroy()
    this.buddy = null
    for (const n of this.npcs) n.view.destroy()
    this.npcs = []
    this.npcById.clear()
    this.stations = []
    this.balls = []
    this.giant?.destroy()
    this.giant = null
    this.plazaLabels = null
    this.tally = null
    this.fading = []
    this.later = []
    for (const layer of Object.values(this.L)) {
      for (const c of layer.removeChildren()) c.destroy({ children: true })
    }
    for (const c of this.screen.removeChildren()) c.destroy({ children: true })
    for (const c of this.screenBack.removeChildren()) c.destroy({ children: true })
    this.critters?.destroy()
    this.pets?.destroy()
    this.pets = null
    this.collab = null // its sprites went with the layers
    this.speak?.destroy()
    this.speak = null
    this.critters = null
    this.decor = null // its sprites live in the layers torn down above
    this.decorGo = null
    this.snow = null
    this.weather = null // its sprites live in the layers torn down above
    this.grade = null // ditto (its textures belong to the Baker)
    this.dayNight = null
    weatherBed.stop()
    this.fin = null // ditto
    this.photoFrame = null
    this.photoVig = null
    this.fogA = this.fogB = this.vignette = null
    this.auroras = []
    this.arrowText = null
    this.map = null
    this.tale = null
    this.route = []
    this.lit.tint = -1
    this.bk?.destroy()
    this.bk = null
  }

  private makeCh(view: CharacterView, x: number, z: number): Ch {
    view.root.position.set(x * S, z * S)
    view.root.zIndex = z * S
    this.L.actors.addChild(view.root)
    view.setDir('down')
    view.setAnim('idle')
    let halo: Sprite | null = null
    if (this.soft) {
      halo = new Sprite(this.soft.glow)
      halo.anchor.set(0.5)
      halo.blendMode = 'add'
      halo.position.set(x * S, z * S + 2)
      halo.scale.set(0.95, 0.42)
      halo.alpha = 0
      this.L.lights.addChild(halo)
    }
    const ch: Ch = { view, x, z, dir: 'down', anim: 'idle', emoji: null, bubble: null, stepAcc: 0, foot: 1, halo }
    this.lightHalo(ch, false)
    return ch
  }
  /**
   * After dusk everyone walks in a little pool of lantern-light: warm for players, and in a spooky
   * tale the villagers' pools take on the tale's eerie glow. Static per light state (no per-frame cost).
   */
  private lightHalo(ch: Ch, npc: boolean) {
    const h = ch.halo
    if (!h) return
    const k = Math.max(0, Math.min(1, (this.lit.dark - 0.2) / 0.45))
    h.renderable = k > 0.02
    h.alpha = k * (npc ? 0.32 : 0.42)
    h.tint = npc && this.pal.theme === 'dark' ? mix(this.pal.glow, this.pal.warm, 0.25) : this.pal.warm
  }

  private charTint() {
    return mix(0xffffff, this.lit.tint < 0 ? this.mood.tint : this.lit.tint, 0.3)
  }

  private buildNpcs(room: Room, bk: Baker) {
    const theme: Theme = this.themeOf(room)
    for (const { n, pos } of npcsOf(room)) {
      bk.defer(pos[0] * S, pos[2] * S, () => {
        const view = createNpc(n.look, theme)
        view.setName(n.name, { subtitle: n.title })
        warmTree(this.app.renderer, view.root)
        const home: Dir = Math.abs(pos[0]) > Math.abs(pos[2]) ? (pos[0] > 0 ? 'left' : 'right') : pos[2] > 0 ? 'up' : 'down'
        const ch = this.makeCh(view, pos[0], pos[2])
        this.lightHalo(ch, true)
        ch.dir = home
        view.setDir(home)
        view.root.tint = this.charTint()
        // a short stroll loop around the spot, seeded by id so every client walks the same shape
        let seed = 7
        for (let i = 0; i < n.id.length; i++) seed = (seed * 31 + n.id.charCodeAt(i)) >>> 0
        const rnd = mulberry32(seed)
        const loop: [number, number][] = [[pos[0], pos[2]]]
        for (let k = 0; k < 3; k++) {
          const a = rnd() * Math.PI * 2, r = 0.9 + rnd() * 1.1
          const [x, z] = collide2d(pos[0] + Math.sin(a) * r, pos[2] + Math.cos(a) * r, 0.45, this.extra)
          if (Math.hypot(x - pos[0], z - pos[2]) < 2.3) loop.push([x, z])
        }
        const ent: NpcEnt = {
          ...ch, id: n.id, name: n.name, species: (n.look as { species?: string | null }).species ?? null, home, nextIdle: this.time + 4 + Math.random() * 10, near: false, emoteUntil: 0,
          loop, wp: 0, walking: false, wait: 2 + Math.random() * 6, face: home, look: 0, lastGreet: -1e9, danceUntil: 0, reg: null,
          gather: null, gRoute: [], gSince: 0, gSaid: false,
        }
        this.npcs.push(ent)
        this.npcById.set(n.id, ent)
      })
    }
  }

  // ------------------------------------------------------------------ stations
  private syncStations(room: Room, g: GameState) {
    const list = stationsOf(room)
    const key = `${room.day}|${list.map((s) => s.a.id).join(',')}`
    const p = this.pal
    if (key !== this.stationKey) {
      this.stationKey = key
      for (const s of this.stations) { s.c.destroy({ children: true }); s.ringWrap.destroy({ children: true }); s.glow.destroy(); s.label.c.destroy({ children: true }) }
      this.stations = []
      if (!this.pillar) return
      for (const st of list) {
        const x = st.pos[0] * S, y = st.pos[2] * S
        const c = new Container()
        c.addChild(sprite(this.pillar.baked))
        const icon = new Text({ text: stationEmoji(st.a), style: { fontFamily: font.sans, fontSize: 26 }, resolution: textRes() })
        icon.anchor.set(0.5, 1)
        icon.position.set(0, this.pillar.top[1] - 4)
        c.addChild(icon)
        c.position.set(x, y + 4)
        c.zIndex = y + 4
        this.L.actors.addChild(c)
        const ringWrap = new Container()
        ringWrap.position.set(x, y)
        ringWrap.scale.set(1, 0.42)
        const ring = new Graphics()
        ringWrap.addChild(ring)
        this.L.decal.addChild(ringWrap)
        const glow = new Sprite(this.soft!.glow)
        glow.anchor.set(0.5)
        glow.blendMode = 'add'
        glow.position.set(x, y - 30)
        this.L.lights.addChild(glow)
        const label = new Label(13)
        label.c.position.set(x, y - 98)
        this.L.ui.addChild(label.c)
        this.stations.push({ id: st.a.id, x, y, status: '', present: -1, active: false, c, icon, ringWrap, ring, glow, label })
      }
    }
    for (const s of this.stations) {
      const st = list.find((l) => l.a.id === s.id)
      if (!st) continue
      const status = stationStatus(room, s.id)
      const present = (g.presence[s.id] ?? []).length
      const active = g.nearby?.kind === 'activity' && g.nearby.id === s.id
      if (status === s.status && present === s.present && active === s.active) continue
      s.status = status; s.present = present; s.active = active
      const col = this.statusColor(status)
      s.ring.clear()
      s.ring.circle(0, 0, 54).fill({ color: col, alpha: status === 'locked' ? 0.08 : 0.16 })
      const dashes = 18
      for (let i = 0; i < dashes; i++) {
        const a0 = (i / dashes) * Math.PI * 2, a1 = a0 + (Math.PI * 2) / dashes * 0.55
        s.ring.moveTo(Math.cos(a0) * 54, Math.sin(a0) * 54).arc(0, 0, 54, a0, a1).stroke({ width: active ? 6 : 4, color: col, alpha: status === 'locked' ? 0.35 : 0.9, cap: 'round' })
      }
      s.ring.circle(0, 0, 38).stroke({ width: 2, color: col, alpha: 0.5 })
      s.glow.tint = col
      s.icon.alpha = status === 'locked' ? 0.45 : 1
      const sub = status === 'done' ? '✓ Solved' : status === 'failed' ? '↻ Try again' : status === 'locked' ? '🔒 Not yet' : present > 0 ? `👥 ${present} here` : '✨ Open'
      s.label.set(`${st.a.title}\n${sub}`, status === 'done' ? mix(p.gold, 0x2a1f10, 0.55) : status === 'open' ? mix(col, 0x10142a, 0.6) : 0x1c1a2e, 0.82)
    }
  }
  private statusColor(s: StationStatus | ''): number {
    const p = this.pal
    return s === 'open' ? p.glow : s === 'done' ? p.gold : s === 'failed' ? 0xff7a6b : 0x9097b0
  }

  // ------------------------------------------------------------------ input
  private bindInput(canvas: HTMLCanvasElement) {
    const on = (t: EventTarget, type: string, fn: (e: never) => void, opts?: AddEventListenerOptions) => {
      t.addEventListener(type, fn as EventListener, opts)
      this.cleanup.push(() => t.removeEventListener(type, fn as EventListener, opts))
    }
    on(window, 'keydown', (e: KeyboardEvent) => this.keyDown(e))
    on(window, 'keyup', (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase()))
    on(window, 'blur', () => this.keys.clear())
    on(document, 'visibilitychange', () => {
      if (document.hidden) { this.keys.clear(); this.app.ticker.stop() } else this.app.ticker.start()
    })
    // minimap (or anything else) → "walk me there": { x, z, kind?, id? } in world units
    on(window, 'fb:walkto', (e: CustomEvent<{ x: number; z: number; kind?: string; id?: string }>) => {
      const d = e.detail
      if (d && Number.isFinite(d.x) && Number.isFinite(d.z)) this.walkTo(d.x, d.z, d.kind && d.id ? { kind: d.kind, id: d.id } : undefined)
    })
    // guide (Wick) → "light a beacon on this world point": { x, z } | null
    on(window, 'fb:beacon', (e: CustomEvent<{ x: number; z: number } | null>) => {
      const d = e.detail
      this.beaconAt = d && Number.isFinite(d.x) && Number.isFinite(d.z) ? { x: d.x, z: d.z } : null
    })
    // guide edge arrow → project world points to viewport px: { pts: [x, z][], resolve(px[] | null) }
    on(window, 'fb:project', (e: CustomEvent<{ pts: [number, number][]; resolve: (out: [number, number][] | null) => void }>) => {
      const d = e.detail
      if (!d?.resolve) return
      if (!this.map || !this.inited) { d.resolve(null); return }
      const rect = this.app.canvas.getBoundingClientRect()
      d.resolve(d.pts.map(([x, z]) => [rect.left + this.cam.x + x * S * this.zoom, rect.top + this.cam.y + z * S * this.zoom]))
    })
    // photo mode bridge (hud/PhotoMode.tsx): toggle, and "shutter" → resolve(canvas | null)
    on(window, 'fb:photo', (e: CustomEvent<{ on: boolean; freeze?: boolean }>) => this.photo(!!e.detail?.on, { freeze: e.detail?.freeze }))
    on(window, 'fb:photo-shot', (e: CustomEvent<{ resolve: (c: HTMLCanvasElement | null) => void }>) => e.detail?.resolve?.(this.snapshot()))
    // social card (or anything else) → "throw a snowball at that world point": { x, z }
    on(window, 'fb:throwat', (e: CustomEvent<{ x: number; z: number }>) => {
      const d = e.detail
      if (!d || !Number.isFinite(d.x) || !Number.isFinite(d.z) || this.photoOn || !this.map || !this.meCh) return
      if (Math.hypot(d.x - me.p[0], d.z - me.p[2]) < 0.3) return
      this.throwSnowball(d.x, d.z)
    })
    // snow chip button (life/SnowChip.tsx): toss one the way I'm facing
    on(window, 'fb:throw', () => { if (!this.photoOn && this.map && this.meCh) this.throwSnowball(me.p[0] + Math.sin(me.r) * 5, me.p[2] + Math.cos(me.r) * 5) })
    on(canvas, 'contextmenu', (e: MouseEvent) => e.preventDefault())
    on(canvas, 'wheel', (e: WheelEvent) => {
      e.preventDefault()
      const [lo, hi] = this.zoomRange()
      this.zoomUser = Math.max(lo, Math.min(hi, this.zoomUser * Math.exp(-e.deltaY * 0.0015)))
    }, { passive: false })
    on(canvas, 'pointerdown', (e: PointerEvent) => {
      if (useGame.getState().panel) return
      if (e.button === 2) { if (!this.photoOn) { const w = this.toWorld(e.offsetX, e.offsetY); this.throwSnowball(w.x, w.z) } return }
      canvas.setPointerCapture?.(e.pointerId)
      this.pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY, sx: e.offsetX, sy: e.offsetY })
      if (this.pointers.size === 1) {
        this.drag = this.photoOn
          ? { active: true, moved: false, pinch: false, startDist: 0, startZoom: this.zoomUser, peekX0: this.photoCam.x, peekY0: this.photoCam.y }
          : { active: true, moved: false, pinch: false, startDist: 0, startZoom: this.zoomUser, peekX0: this.peek.x, peekY0: this.peek.y }
      } else if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()] as unknown as [{ x: number; y: number }, { x: number; y: number }]
        this.drag.pinch = true
        this.drag.startDist = Math.hypot(a.x - b.x, a.y - b.y) || 1
        this.drag.startZoom = this.zoomUser
      }
    })
    on(canvas, 'pointermove', (e: PointerEvent) => {
      const w = this.toWorld(e.offsetX, e.offsetY)
      if (e.pointerType === 'mouse') this.mouse = { x: w.x, z: w.z, at: performance.now() }
      const pt = this.pointers.get(e.pointerId)
      if (!pt) return
      pt.x = e.offsetX; pt.y = e.offsetY
      if (this.drag.pinch && this.pointers.size >= 2) {
        const [a, b] = [...this.pointers.values()] as unknown as [{ x: number; y: number }, { x: number; y: number }]
        const d = Math.hypot(a.x - b.x, a.y - b.y)
        const [lo, hi] = this.zoomRange()
        this.zoomUser = Math.max(lo, Math.min(hi, this.drag.startZoom * (d / this.drag.startDist)))
        return
      }
      const dx = pt.x - pt.sx, dy = pt.y - pt.sy
      if (!this.drag.moved && Math.hypot(dx, dy) > 9) this.drag.moved = true
      if (this.drag.moved && this.photoOn) {
        // photo mode: free pan anywhere in the village
        const lim = (WORLD_RADIUS + 8) * S
        this.photoCam.x = Math.max(-lim, Math.min(lim, this.drag.peekX0 - dx / this.zoom))
        this.photoCam.y = Math.max(-lim, Math.min(lim, this.drag.peekY0 - dy / this.zoom))
      } else if (this.drag.moved) {
        const lim = 9 * S
        this.peek.x = Math.max(-lim, Math.min(lim, this.drag.peekX0 - dx / this.zoom))
        this.peek.y = Math.max(-lim, Math.min(lim, this.drag.peekY0 - dy / this.zoom))
      }
    })
    const up = (e: PointerEvent) => {
      const pt = this.pointers.get(e.pointerId)
      if (!pt) return
      this.pointers.delete(e.pointerId)
      if (this.pointers.size === 0) {
        if (!this.drag.moved && !this.drag.pinch && e.type === 'pointerup' && !this.photoOn) this.tap(pt.x, pt.y, e.pointerType)
        this.drag.active = false
        this.drag.pinch = false
      }
    }
    on(canvas, 'pointerup', up)
    on(canvas, 'pointercancel', up)
  }

  private toWorld(sx: number, sy: number) {
    return { x: (sx - this.cam.x) / this.zoom / S, z: (sy - this.cam.y) / this.zoom / S }
  }

  private keyDown(e: KeyboardEvent) {
    if (isTyping()) return
    const k = e.key.toLowerCase()
    // a ceremony (vote reveal / page turn) owns Space / Enter / Escape as its skip keys
    if ((k === ' ' || k === 'enter' || k === 'escape') && (useCeremony.getState().stage?.kind ?? 'pending') !== 'pending') return
    this.keys.add(k)
    const g = useGame.getState()
    if (this.photoOn) {
      // the camera is out: WASD pans (see tick), emotes / dance / zoom still work for posing
      if (k === ' ') e.preventDefault()
      if (k === 'z') this.danceUntil = performance.now() + 4000
      if (k === '=' || k === '+') this.zoomStep(1, this.zoomRange())
      if (k === '-') this.zoomStep(-1, this.zoomRange())
      const pose = EMOTES[Number(k) - 1]
      if (pose) {
        send({ t: 'emote', emoji: pose })
        useGame.setState({ emotes: { ...g.emotes, [this.meName]: { emoji: pose, at: Date.now() } } })
        sfx.play('pop', { volume: 0.4 })
      }
      return
    }
    if (k === 'e' || k === 'enter') {
      if (g.panel) return
      if (g.nearby) this.openNearby(g.nearby)
    }
    if (k === ' ' && !g.panel) {
      e.preventDefault()
      const fresh = performance.now() - this.mouse.at < 2500 && Math.hypot(this.mouse.x - me.p[0], this.mouse.z - me.p[2]) > 1
      if (fresh) this.throwSnowball(this.mouse.x, this.mouse.z)
      else this.throwSnowball(me.p[0] + Math.sin(me.r) * 5, me.p[2] + Math.cos(me.r) * 5)
    }
    if (k === 'escape') { g.setPanel(null); if (g.decorMode) { g.setDecorMode(null); this.decorGo = null } }
    if (k === 'z' && !g.panel) this.danceUntil = performance.now() + 4000
    if ((k === '=' || k === '+') && !g.panel) this.zoomStep(1, [0.55, 2.2])
    if (k === '-' && !g.panel) this.zoomStep(-1, [0.55, 2.2])
    const emo = EMOTES[Number(k) - 1]
    if (emo && !g.panel) {
      send({ t: 'emote', emoji: emo })
      useGame.setState({ emotes: { ...g.emotes, [this.meName]: { emoji: emo, at: Date.now() } } })
      sfx.play('pop', { volume: 0.4 })
    }
  }

  private openNearby(n: NonNullable<GameState['nearby']>) {
    const g = useGame.getState()
    sfx.play('open')
    if (n.kind === 'activity') g.setPanel({ kind: 'activity', id: n.id })
    else if (n.kind === 'npc') g.setPanel({ kind: 'npc', id: n.id })
    else g.setPanel({ kind: n.kind })
  }

  private tap(sx: number, sy: number, pointerType = 'mouse') {
    const g = useGame.getState()
    if (g.panel) return
    const w = this.toWorld(sx, sy)
    if (!g.decorMode && this.pets?.tap(w.x, w.z)) return
    if (g.decorMode && this.decor) { this.decorTap(g.decorMode, w.x, w.z, pointerType !== 'mouse'); return }
    // tapping a station / NPC / plaza object walks you there and opens it on arrival
    let hit: (typeof registry.list)[number] | null = null
    let best = 1.5
    for (const it of registry.list) {
      const d = Math.min(Math.hypot(w.x - it.pos[0], w.z - (it.pos[2] - 0.8)), Math.hypot(w.x - it.pos[0], w.z - it.pos[2]))
      if (d < best) { best = d; hit = it }
    }
    this.route = []
    if (hit) {
      const key = `${hit.kind}:${hit.id}`
      if (g.nearby && `${g.nearby.kind}:${g.nearby.id}` === key) { this.openNearby(g.nearby); return }
      this.walkTo(hit.pos[0], hit.pos[2], { kind: hit.kind, id: hit.id })
    } else {
      this.pending = null
      this.cancelAuto()
      this.setTarget(w.x, w.z)
    }
  }
  /**
   * Walk to a world point along a route around buildings (used by the minimap). With `open`,
   * the station / NPC there opens on arrival, same as tapping it in the world.
   */
  walkTo(x: number, z: number, open?: { kind: string; id: string }) {
    if (!this.map || useGame.getState().panel) return
    const r = Math.hypot(x, z)
    if (r > WORLD_RADIUS - 0.5) { x *= (WORLD_RADIUS - 0.5) / r; z *= (WORLD_RADIUS - 0.5) / r }
    const key = open ? `${open.kind}:${open.id}` : null
    const g = useGame.getState()
    if (key && g.nearby && `${g.nearby.kind}:${g.nearby.id}` === key) { this.openNearby(g.nearby); return }
    this.pending = key && registry.list.some((it) => `${it.kind}:${it.id}` === key) ? key : null
    this.goal = { x, z, reached: true, replans: 0 }
    this.trailT = 0
    this.trail.clear()
    this.plan()
    this.marker.position.set(x * S, z * S)
  }
  /** (Re-)plan the auto-walk from where we stand now: grid A* + string-pulling (./pathfind.ts). */
  private plan() {
    const go = this.goal
    if (!go) return
    const res = planRouteEx(me.p[0], me.p[2], go.x, go.z)
    go.reached = res.reached
    const way = res.pts.slice()
    const first = way.shift()
    if (!first) { this.arriveOrGiveUp(); return }
    this.setTarget(first[0], first[1])
    this.route = way
  }
  /** The auto-walk ran out of road: open what we came for if we're close enough, else point the rest of the way. */
  private arriveOrGiveUp() {
    const go = this.goal
    this.goal = null
    this.target = null
    this.route = []
    if (this.pending) {
      const it = registry.list.find((i) => `${i.kind}:${i.id}` === this.pending)
      this.pending = null
      if (it && !useGame.getState().panel && Math.hypot(it.pos[0] - me.p[0], it.pos[2] - me.p[2]) < it.radius + 0.8) {
        this.openNearby({ kind: it.kind, id: it.id, label: it.label })
        return
      }
    }
    if (go && Math.hypot(go.x - me.p[0], go.z - me.p[2]) > 2.5) {
      this.trailFrom = [me.p[0], me.p[2]]
      this.trailTo = [go.x, go.z]
      this.trailT = 0.001
    }
  }
  private cancelAuto() {
    this.goal = null
    if (this.trailT > 0) { this.trailT = 0; this.trail.clear() }
  }
  private setTarget(x: number, z: number) {
    const r = Math.hypot(x, z)
    if (r > WORLD_RADIUS - 0.5) { x *= (WORLD_RADIUS - 0.5) / r; z *= (WORLD_RADIUS - 0.5) / r }
    this.target = { x, z }
    this.stuck = { t: 0, x: me.p[0], z: me.p[2] }
    this.markerT = 0.001
    this.marker.position.set(x * S, z * S)
    sfx.play('click', { volume: 0.25 })
  }

  /** the unreachable-goal chevron trail and the guide's beacon (both on the ground, under the actors) */
  private drawGuideFx(dt: number, p: Pal) {
    const t = this.time
    if (this.trailT > 0 && this.trailFrom && this.trailTo) {
      this.trailT += dt
      const life = 7
      const fade = Math.min(1, this.trailT / 0.4) * Math.min(1, (life - this.trailT) / 1.2)
      const [ax, az] = this.trailFrom, [bx, bz] = this.trailTo
      const len = Math.hypot(bx - ax, bz - az)
      const ux = (bx - ax) / (len || 1), uz = (bz - az) / (len || 1)
      const g = this.trail.clear()
      const n = Math.max(1, Math.floor((len - 1.5) / 1.6))
      for (let i = 0; i < n; i++) {
        const d = 1.2 + i * 1.6
        const wave = 0.5 + 0.5 * Math.sin(t * 6 - i * 0.9) // a ripple running towards the goal
        const cxp = (ax + ux * d) * S, czp = (az + uz * d) * S
        const w = 9 + wave * 3
        const tipx = cxp + ux * w, tipy = czp + uz * w * 0.6
        const lx = cxp - ux * w * 0.4 - uz * w, ly = czp - (uz * w * 0.4 - ux * w) * 0.6
        const rx = cxp - ux * w * 0.4 + uz * w, ry = czp - (uz * w * 0.4 + ux * w) * 0.6
        g.moveTo(lx, ly).lineTo(tipx, tipy).lineTo(rx, ry).stroke({ width: 7, color: p.glow, alpha: 0.25 * fade * (0.5 + wave * 0.5), cap: 'round', join: 'round' })
        g.moveTo(lx, ly).lineTo(tipx, tipy).lineTo(rx, ry).stroke({ width: 3, color: 0xffffff, alpha: 0.85 * fade * (0.45 + wave * 0.55), cap: 'round', join: 'round' })
      }
      if (this.trailT >= life) { this.trailT = 0; g.clear() }
    }
    const b = this.beacon
    if (this.beaconAt) {
      const { x, z } = this.beaconAt
      b.position.set(x * S, z * S)
      const g = b.clear()
      for (let i = 0; i < 2; i++) {
        const k = (t * 0.7 + i * 0.5) % 1
        const r = 14 + k * 34
        g.ellipse(0, 0, r, r * 0.45).stroke({ width: 3, color: p.glow, alpha: (1 - k) * 0.8 })
      }
      g.ellipse(0, 0, 13, 6).fill({ color: p.glow, alpha: 0.35 + 0.15 * Math.sin(t * 4) })
      // a soft light column, bobbing chevron on top
      g.rect(-5, -120, 10, 120).fill({ color: p.glow, alpha: 0.12 })
      g.rect(-2, -120, 4, 120).fill({ color: 0xffffff, alpha: 0.18 })
      const by = -132 + Math.sin(t * 3) * 6
      g.moveTo(-9, by - 6).lineTo(0, by + 4).lineTo(9, by - 6).stroke({ width: 7, color: p.glow, alpha: 0.5, cap: 'round', join: 'round' })
      g.moveTo(-9, by - 6).lineTo(0, by + 4).lineTo(9, by - 6).stroke({ width: 3, color: 0xffffff, alpha: 0.95, cap: 'round', join: 'round' })
    } else if (b.position.x !== 1e9) { b.clear(); b.position.set(1e9, 1e9) }
  }

  private spawn() {
    const front = PLAZA.spawn.filter((q) => q[2] > 2)
    const pool = front.length ? front : PLAZA.spawn
    const sp = pool[Math.floor(Math.random() * pool.length)]!
    { const [x, z] = collide2d(sp[0], sp[2] + 6, 0.45, this.extra); me.p = [x, 0, z] } // a few steps back from the tree so it reads whole on the first view
    const want = new URLSearchParams(window.location.search).get('spawn')?.split(',').map(Number)
    if (want && want.length === 2 && want.every(Number.isFinite)) {
      const [x, z] = collide2d(Math.max(-WORLD_RADIUS, Math.min(WORLD_RADIUS, want[0]!)), Math.max(-WORLD_RADIUS, Math.min(WORLD_RADIUS, want[1]!)), 0.45, this.extra)
      me.p = [x, 0, z]
    }
    this.camX = me.p[0] * S
    this.camY = me.p[2] * S - 90
  }

  // ------------------------------------------------------------------ decorations
  /** Placement mode tap: mouse hangs it on the nearest free spot; touch previews first, a second tap confirms. */
  private decorTap(kind: DecorKind, x: number, z: number, touch: boolean) {
    const room = useGame.getState().room
    const spot = this.decor?.pick(room, kind, x, z, touch ? 3.2 : 2.6) ?? null
    if (!spot || !this.decor) {
      sfx.play('tick', { volume: 0.35 })
      this.marker.position.set(x * S, z * S)
      this.markerT = 0.001
      return
    }
    if (touch && this.decor.ghostSpotKey !== spot.key) {
      this.decor.setGhost(kind, spot)
      sfx.play('click', { volume: 0.3 })
      return
    }
    this.decor.setGhost(kind, spot)
    this.decorGo = { kind, spot, t: 0 }
    this.route = []
    this.pending = null
    if (Math.hypot(me.p[0] - spot.ax, me.p[2] - spot.az) > 2.2) this.walkTo(spot.ax, spot.az)
  }
  private updateDecor(dt: number, room: Room, g: GameState) {
    const d = this.decor
    if (!d) return
    const mode = g.decorMode
    const go = this.decorGo
    if (go && (mode !== go.kind || this.keys.size > 0)) this.decorGo = null // changed their mind / walked off by hand
    else if (go) {
      go.t += dt
      const dist = Math.hypot(me.p[0] - go.spot.ax, me.p[2] - go.spot.az)
      const arrived = dist < 2.4 || (!this.target && !this.route.length && dist < 6)
      if (arrived) {
        send({ t: 'decor:place', kind: go.kind, x: round(go.spot.x), z: round(go.spot.z), spot: go.spot.key })
        window.dispatchEvent(new CustomEvent('fb:decor-place', { detail: go.kind })) // DecorDock shows "hanging it up…" until the server echoes it
        // face the spot while hanging it
        me.r = Math.atan2(go.spot.x - me.p[0], go.spot.z - me.p[2])
        this.decorGo = null
      } else if ((!this.target && !this.route.length) || go.t > 25) {
        this.decorGo = null
        g.toast(tNow('toast.decor.tooFar', { item: DECOR_INFO[go.kind].label.toLowerCase() }), 'info')
      }
    }
    // mouse ghost follows the nearest free spot (touch keeps the tapped one)
    const fresh = performance.now() - this.mouse.at < 4000
    if (mode && !this.decorGo && fresh) d.setGhost(mode, d.pick(room, mode, this.mouse.x, this.mouse.z, 2.6))
    d.update(dt, room, this.calm, this.view, mode, fresh ? this.mouse : null)
  }

  // ------------------------------------------------------------------ snowballs
  private throwSnowball(tx: number, tz: number) {
    let dx = tx - me.p[0], dz = tz - me.p[2]
    const l = Math.hypot(dx, dz) || 1
    dx /= l; dz /= l
    me.r = Math.atan2(dx, dz)
    const dir: Vec3 = [dx, 0, dz]
    const from: Vec3 = [me.p[0] + dx * 0.6, me.p[1] + 1.4, me.p[2] + dz * 0.6]
    send({ t: 'snowball', from, dir })
    sfx.snowball('throw', { power: 0.7 })
    this.myThrows.push(performance.now())
    const t0 = Date.now()
    const ball = this.addBall(`m${nextId()}`, from, dir, t0, true, this.meName)
    if (!ball) return
    // local hit test against remote players over the flight (same as the 3D controller)
    for (let t = 80; t < ball.T * 1000; t += 40) {
      const [x, y, z] = this.ballPos(ball, t0 + t)
      for (const p of players.map.values()) {
        if (p.u === this.meName) continue
        if (Math.hypot(p.p[0] - x, p.p[2] - z) < 0.7 && y < p.p[1] + 2) {
          const target = p.u
          setTimeout(() => send({ t: 'hit', target }), t)
          return
        }
      }
    }
  }
  private addBall(key: string, from: Vec3, dir: Vec3, t0: number, mine: boolean, by: string): Ball | null {
    if (!this.ballTex || !this.soft) return null
    let [dx, dy, dz] = dir
    const l = Math.hypot(dx, dy, dz)
    if (l < 1e-6) { dx = 0; dy = 0; dz = 1 } else { dx /= l; dy /= l; dz /= l }
    const v: [number, number, number] = [dx * SNOW.speed, dy * SNOW.speed + SNOW.loft, dz * SNOW.speed]
    const T = (v[1] + Math.sqrt(v[1] * v[1] + 2 * SNOW.gravity * Math.max(0, from[1]))) / SNOW.gravity
    const s = sprite(this.ballTex)
    const sh = new Sprite(this.soft.puff)
    sh.anchor.set(0.5)
    sh.tint = this.pal.shadow
    sh.alpha = 0.25
    sh.scale.set(0.22, 0.1)
    this.L.actors.addChild(s)
    this.L.decal.addChild(sh)
    const b: Ball = { key, from, v, t0, T, s, sh, mine, by }
    this.balls.push(b)
    return b
  }
  private ballPos(b: Ball, now: number): [number, number, number] {
    const t = Math.min(Math.max(0, (now - b.t0) / 1000), b.T)
    return [b.from[0] + b.v[0] * t, b.from[1] + b.v[1] * t - 0.5 * SNOW.gravity * t * t, b.from[2] + b.v[2] * t]
  }

  // ------------------------------------------------------------------ frame
  // ---- adaptive quality: weak GPUs step down resolution, then drop full-screen fog/aurora layers
  private perf = { n: 0, slow: 0, level: 0, at: 0, res: 0, bad: 0 }
  private gfx: GfxMode = 'sharp'
  private legacy = false
  private X: string[] = []
  private dpr = 1
  private dom: DomLabels | null = null
  // ---- idle cap: nobody moving (no keys, no walk target, no remote updates, no drag) for 3 s → 30 fps
  private idle = { since: performance.now(), ver: -1, capped: false }
  private idleCap() {
    const now = performance.now()
    const busy = this.keys.size > 0 || !!this.target || this.drag.active || players.version !== this.idle.ver || this.building !== null || !!this.bk?.pending || this.balls.length > 0 || !!this.pets?.busy || !!this.decor?.busy || !!this.fin?.busy
    this.idle.ver = players.version
    if (busy) this.idle.since = now
    const cap = now - this.idle.since > 3000
    if (cap !== this.idle.capped) { this.idle.capped = cap; this.app.ticker.maxFPS = cap ? 30 : 0 }
  }
  /**
   * Adaptive quality, driven by MEASURED frame times only (90-frame windows; baking / hidden tabs / the
   * idle 30 fps cap are not counted). A window is "bad" when more than half of its frames took > 38 ms;
   * two bad windows in a row step down. Order: effects first (level 1: sun wash + god-rays + extra
   * particles, level 2: fog, aurora, colour lift), resolution LAST (never in Sharp mode, never below 1x
   * in Balanced, 0.75x only on Battery-class hardware). A device holding >= 45 fps never gets here.
   */
  private adapt(ms: number) {
    const q = this.perf
    if (document.hidden || this.legacy && q.level >= 2) return
    if (this.building || this.bk?.pending || this.idle.capped) { q.n = 0; q.slow = 0; return }
    q.n++
    if (ms > 38) q.slow++
    if (q.n < 90) return
    const bad = q.slow / q.n > 0.5
    q.n = 0; q.slow = 0
    if (!bad) { q.bad = 0; return }
    if (++q.bad < 2) return
    q.bad = 0
    if (this.legacy) {
      q.level++
      setWorldQuality(q.level)
      if (q.level === 1) { this.app.renderer.resolution = Math.min(this.app.renderer.resolution, 0.75); this.app.resize() }
      else for (const o of [this.fogA, this.fogB, ...this.auroras]) if (o) o.renderable = false
      this.weather?.quality(q.level); this.grade?.quality(q.level); this.dayNight?.quality(q.level); this.fin?.quality(q.level); this.pets?.quality(q.level)
      console.info('[world2d] lowered quality to level', q.level)
      return
    }
    if (q.level < 2) {
      q.level++
      this.applyEffectLevel()
      console.info(`[world2d] quality: effects level ${q.level} (${this.gfx}, sustained < 26 fps, last frame ${Math.round(ms)} ms)`)
      return
    }
    // effects are already minimal: only now spend resolution
    if (this.gfx !== 'sharp') {
      const next = resolutionFor(this.gfx, this.dpr, q.res + 1)
      if (next < this.app.renderer.resolution) {
        q.res++
        this.applyResolution()
        console.info(`[world2d] quality: resolution ${this.app.renderer.resolution} (${this.gfx}, still slow with effects off)`)
      }
    }
  }

  private tick(dt: number) {
    if (this.destroyed || !this.inited || this.ctxLost) return // nothing can be baked / drawn until the context is back
    this.time += dt
    const t = this.time
    const g = useGame.getState()
    const room = g.room
    if (!room) return
    const p0 = room.way.palette
    const key = `${room.way.id}|${this.themeOf(room)}|${p0?.sky}|${p0?.accent}|${p0?.glow}|${room.way.npcs.map((n) => n.id).join(',')}`
    if (key !== this.sceneKey) {
      this.sceneKey = key
      this.building = this.sceneSteps(room)
      this.heroFired = false
      this.last.room = null
    }
    if (this.building || this.bk?.pending) this.pumpBuild()
    if (this.building) { this.snapCamera(); return }
    if (!this.map || !this.meCh) return
    const p = this.pal
    const W = this.app.screen.width, H = this.app.screen.height

    // ---- store diffs
    const roomChanged = g.room !== this.last.room
    if (roomChanged) {
      this.last.room = g.room
      rebuildRegistry(room)
      for (const n of this.npcs) n.reg = null // re-attach to the fresh registry entries
      this.applyMood(room)
    }
    if (roomChanged || g.presence !== this.last.presence || g.nearby !== this.last.nearby || this.stationKey === '') {
      this.syncStations(room, g)
    }
    this.last.presence = g.presence
    this.last.nearby = g.nearby
    this.syncPlazaLabels(room, t, g.nearby?.kind ?? null)
    if (this.decor) {
      this.decor.sync(room, g.decorFx)
      if (g.decorFx !== this.lastDecorFx) {
        this.lastDecorFx = g.decorFx
        const fx = g.decorFx
        if (fx && Date.now() - fx.at < 3000) {
          // the placer gives a happy hop; a little chime where it landed
          const ch = fx.d.by === this.meName ? this.meCh : this.remotes.get(fx.d.by)
          ch?.view.gesture('hop')
          sfx.play('chime', { volume: 0.5, at: { x: fx.d.x, z: fx.d.z } })
          if (fx.d.by === this.meName) this.shake = Math.max(this.shake, 3)
        }
      }
    }
    if (g.results !== this.last.results) { this.last.results = g.results; this.burstResults(room, g) }
    if (g.snowballs !== this.last.snowballs) { this.last.snowballs = g.snowballs; this.ingestBalls(g) }
    if (g.hitFx !== this.last.hitFx) {
      if (this.last.hitFx !== 0 || Date.now() - g.hitFx < 1000) {
        this.shake = 14
        this.splats?.stick(this.meCh.view.root)
        this.meCh.view.gesture('flinch')
        for (let i = 0; i < 12; i++) this.puffs?.spawn(me.p[0] * S, me.p[2] * S - 30, { vx: (Math.random() - 0.5) * 120, vy: -40 - Math.random() * 60, grav: 160, life: 0.7, s0: 0.25, s1: 0.1, a0: 0.95 })
      }
      this.last.hitFx = g.hitFx
    }
    if (room.status === 'finished' && !this.fin && this.decor && !g.cutscenes.length) this.startFinale(room)
    else if (room.status !== 'finished' && this.fin && this.finPreview === null) this.stopFinale()
    if (this.fin && (this.target || (this.drag.active && this.drag.moved) || this.keys.has('w') || this.keys.has('a') || this.keys.has('s') || this.keys.has('d') || this.keys.has('arrowup') || this.keys.has('arrowdown') || this.keys.has('arrowleft') || this.keys.has('arrowright'))) this.fin.release()
    if (g.prankFx !== this.last.prankFx) { this.last.prankFx = g.prankFx; if (g.prankFx && Date.now() - g.prankFx.at < 9000) this.prankUntil = performance.now() + 8000 }
    this.unmaskFx.update(dt, useCeremony.getState().unmask, (u) => (u === this.meName ? this.meCh : this.remotes.get(u))?.view.root ?? null,
      (x, y, vx, vy, tint) => this.sparks?.spawn(x, y, { vx, vy, grav: 200, life: 1.4 + Math.random() * 0.6, s0: 0.5, s1: 0.12, tint, wob: 14 }), this.calm)

    // ---- local player
    this.updateMe(dt, g)
    ambient.setListener(me.p[0], me.p[2])
    // ---- remotes
    this.updateRemotes(dt)
    if (this.speak) this.updateSpeaking(dt, t)
    // ---- npcs
    this.updateNpcs(dt, t, g)
    if (!this.collab && this.soft) this.collab = new CollabFx(this.L, this.soft.glow)
    this.collab?.update(dt, { room, g, pal: this.pal, meName: this.meName, calm: this.calm, stations: this.stations, npc: (id) => this.npcById.get(id) ?? null, remote: (u) => this.remotes.get(u) ?? null, sparks: this.sparks, puffs: this.puffs })
    if (this.pets) { this.pets.calm = this.calm; this.pets.update(dt) }
    if (this.later.length) {
      const due = this.later.filter((l) => l.at <= t)
      if (due.length) { this.later = this.later.filter((l) => l.at > t); for (const l of due) l.fn() }
    }
    // ---- chat bubbles / emotes for everyone
    const now = Date.now()
    this.applySocial(this.meCh, this.meName, g, now)
    for (const [u, ch] of this.remotes) this.applySocial(ch, u, g, now)

    // ---- camera
    const leadX = this.vel.x * S * 0.35, leadY = this.vel.z * S * 0.35
    if (!this.drag.moved || !this.drag.active) { this.peek.x = damp(this.peek.x, 0, 4, dt); this.peek.y = damp(this.peek.y, 0, 4, dt) }
    const base = this.baseZoom(H)
    // the finale pulls the camera back (slowly) to frame the whole plaza: tree, sky and everyone round it
    const fk0 = this.fin && !this.photoOn ? this.fin.cam : 0
    const fk = fk0 * fk0 * (3 - 2 * fk0)
    const fit = Math.max(0.4, Math.min(W / (2 * (PLAZA_RADIUS + 2) * S), H / (2 * (PLAZA_RADIUS + 5) * S)))
    const wantZ = this.legacy ? base * this.zoomUser : snapZoom(base * this.zoomUser)
    const goalZ = wantZ + (Math.min(wantZ, fit) - wantZ) * fk
    this.zoom = damp(this.zoom, goalZ, 8, dt)
    if (!this.legacy && fk < 0.001 && Math.abs(this.zoom - goalZ) < 0.004) this.zoom = goalZ // rest exactly on a half step
    const prevX = this.camX, prevY = this.camY
    const lim = (WORLD_RADIUS + 8) * S
    if (this.photoOn) {
      // free camera: WASD / arrows pan (shift = faster), drag pans, wheel / pinch zoom
      const pc = this.photoCam
      if (!isTyping()) {
        const v = (this.keys.has('shift') ? 900 : 420) / this.zoom * dt
        if (this.keys.has('w') || this.keys.has('arrowup')) pc.y -= v
        if (this.keys.has('s') || this.keys.has('arrowdown')) pc.y += v
        if (this.keys.has('a') || this.keys.has('arrowleft')) pc.x -= v
        if (this.keys.has('d') || this.keys.has('arrowright')) pc.x += v
      }
      pc.x = Math.max(-lim, Math.min(lim, pc.x)); pc.y = Math.max(-lim, Math.min(lim, pc.y))
      this.camX = damp(this.camX, pc.x, 8, dt)
      this.camY = damp(this.camY, pc.y, 8, dt)
    } else {
      let tx = me.p[0] * S + leadX + this.peek.x
      let ty = me.p[2] * S - (H * 0.12) / this.zoom + leadY + this.peek.y // player framed a little low: the top HUD bars eat the upper band
      if (fk > 0.001) { tx += (0 - tx) * fk; ty += (-1.5 * S - ty) * fk }
      this.camX = Math.max(-lim, Math.min(lim, damp(this.camX, tx, 5, dt)))
      this.camY = Math.max(-lim, Math.min(lim, damp(this.camY, ty, 5, dt)))
    }
    this.shake = damp(this.shake, 0, 6, dt)
    this.kick.x = damp(this.kick.x, 0, 9, dt)
    this.kick.y = damp(this.kick.y, 0, 9, dt)
    const sx = (this.shake > 0.3 ? (Math.random() - 0.5) * this.shake : 0) + this.kick.x
    const sy = (this.shake > 0.3 ? (Math.random() - 0.5) * this.shake : 0) + this.kick.y
    this.cam.scale.set(this.zoom)
    // whole DEVICE pixels (not CSS pixels): at 2x a 0.5 px offset is a real pixel, so nothing shimmers
    const rp = this.legacy ? 1 : this.app.renderer.resolution
    this.cam.position.set(Math.round((W / 2 - this.camX * this.zoom + sx) * rp) / rp, Math.round((H / 2 - this.camY * this.zoom + sy) * rp) / rp)
    if (!this.legacy) {
      this.camF.position.copyFrom(this.cam.position)
      this.camF.scale.copyFrom(this.cam.scale)
      setTextZoom(this.zoom)
    }

    // ---- culling (props, lights, labels)
    const vx0 = this.camX - W / 2 / this.zoom - 80, vx1 = this.camX + W / 2 / this.zoom + 80
    const vy0 = this.camY - H / 2 / this.zoom - 80, vy1 = this.camY + H / 2 / this.zoom + 220
    this.view.x0 = vx0; this.view.x1 = vx1; this.view.y0 = vy0; this.view.y1 = vy1
    for (const c of this.map.cull) {
      const vis = c.x + c.r > vx0 && c.x - c.r < vx1 && c.y + c.r > vy0 && c.y - c.r < vy1
      if (c.o.visible !== vis) c.o.visible = vis
    }
    // occluders fade when you walk behind them
    const mx = me.p[0] * S, my = me.p[2] * S
    for (const o of this.map.occluders) {
      const behind = mx > o.x0 && mx < o.x1 && my > o.y0 && my < o.y1 - 6
      const a = damp(o.o.alpha, behind ? 0.45 : 1, 8, dt)
      if (Math.abs(a - o.o.alpha) > 0.002) o.o.alpha = a
    }

    // ---- freshly baked textures fade in
    if (this.fading.length) {
      let k = 0
      for (const s of this.fading) {
        if (s.destroyed) continue
        s.alpha = Math.min(1, s.alpha + dt * 4)
        if (s.alpha < 1) this.fading[k++] = s
      }
      this.fading.length = k
    }
    // ---- lighting eases between moods (day → dusk → vote night)
    if (this.litK < 1) {
      this.litK = Math.min(1, this.litK + dt / 2.5)
      const e = this.litK * this.litK * (3 - 2 * this.litK)
      const f = this.litFrom, m = this.mood
      this.applyLight(mix(f.tint, m.tint, e), f.lights + (m.lights - f.lights) * e, f.dark + (m.dark - f.dark) * e)
    }

    // ---- ambient animation
    const m = this.map
    for (const tw of m.twinkles) {
      if (!tw.s.visible) continue
      const sN = Math.sin(t * tw.speed + tw.phase)
      tw.s.alpha = tw.base === 0 ? tw.amp * Math.pow(Math.max(0, sN), 8) : tw.base + tw.amp * sN * 0.5
    }
    const nightK = this.perf.level >= 2 ? 0 : nightness()
    for (const f of m.flickers) {
      if (!f.s.visible) continue
      const n = Math.sin(t * f.speed + f.phase) * 0.5 + Math.sin(t * f.speed * 2.31 + f.phase * 1.7) * 0.5
      f.s.alpha = Math.min(1, f.base * (1 + nightK * 0.25) * (1 - f.amp * (0.5 - 0.5 * n)))
    }
    // windows: candle-light that warms up and flickers harder as evening falls, and now and
    // then someone inside walks past the glass
    {
      const votey0 = room.phase === 'vote' || room.phase === 'finale'
      const night = this.perf.level >= 2 ? 0 : nightness()
      const eve = Math.min(1.35, Math.max(0, (this.lit.dark - 0.1) / 0.5) + (votey0 ? 0.2 : 0) + night * 0.35)
      const ws = m.windows
      for (let i = 0; i < ws.length; i++) {
        const w = ws[i]!
        if (!w.s.visible) continue
        const n = Math.sin(t * w.speed + w.phase) * 0.5 + Math.sin(t * w.speed * 2.31 + w.phase * 1.7) * 0.5
        const candle = Math.sin(t * (8 + (i % 5)) + w.phase * 3) * Math.sin(t * 5.3 + w.phase)
        let a = w.base * (0.8 + 0.5 * eve) * (1 - w.amp * (0.5 - 0.5 * n)) * (1 - 0.12 * eve * (0.5 + 0.5 * candle))
        let d = this.winDip[i]!
        if (d > 0) {
          d = Math.max(0, d - dt)
          a *= 1 - 0.55 * Math.sin(Math.PI * (1 - d / 0.9))
        } else if (eve > 0.3 && Math.random() < dt * 0.025) d = 0.9
        this.winDip[i] = d
        w.s.alpha = a
      }
    }
    if (m.clock) {
      const d = new Date()
      const mins = d.getMinutes() + d.getSeconds() / 60
      m.clock.minute.rotation = (mins / 60) * Math.PI * 2
      m.clock.hour.rotation = (((d.getHours() % 12) + mins / 60) / 12) * Math.PI * 2
    }
    const votey = room.phase === 'vote' || room.phase === 'finale'
    const boost = votey ? 1.35 : 1
    drawFlame(m.bonfire.flame, p, t, boost)
    const nf = nightFlicker(nightK, this.calm)
    m.bonfire.glow.alpha = (0.75 + nightK * 0.12 + Math.sin(t * 11) * (0.08 + nf) + Math.sin(t * 7.3) * (0.07 + nf)) * (votey ? 1.2 : 1)
    m.bonfire.glow.scale.set(2.2 * boost + Math.sin(t * 9) * (0.06 + nf * 0.5))
    m.bonfire.floor.alpha = 0.4 + Math.sin(t * 8.1) * 0.05
    m.star.s.rotation = Math.sin(t * 0.8) * 0.12
    const ign = this.fin?.star ?? 0
    m.star.s.scale.set(1 + (this.calm ? 0 : Math.sin(t * 2.2) * 0.06) + ign * 0.3)
    m.star.glow.alpha = 0.75 + Math.sin(t * 2.2) * 0.2 + ign * 0.25
    const sh = m.sheen
    const cyc = (t % 9) / 9
    sh.s.position.set(sh.x - sh.r * 1.6 + cyc * sh.r * 3.2, sh.y - sh.r * 0.8 + cyc * sh.r * 1.6)
    // today's district beacon
    const day = currentDay(room)
    for (const [zn, sign] of m.zoneSigns) {
      const today = room.status === 'playing' && day?.zone === zn
      sign.beacon.alpha = today ? 0.3 + Math.sin(t * 1.6) * 0.12 : 0
      sign.t.alpha = today ? 1 : 0.8
      sign.t.scale.set(today ? 1.12 + Math.sin(t * 2) * 0.03 : 1)
    }
    // tale dressing: banner sway, today's signpost plank, the district beacon that swells at dusk
    if (this.tale) {
      const eve = Math.min(1, Math.max(0, (this.lit.dark - 0.1) / 0.5) + (votey ? 0.15 : 0))
      const b = updateTale(this.tale, t, dt, room.status === 'playing' ? day?.zone ?? null : null, room.day ?? 1, eve)
      if (b && b.x > vx0 - 300 && b.x < vx1 + 300 && b.y > vy0 - 200 && b.y < vy1 + 500 && Math.random() < dt * (1.5 + 4 * b.k)) {
        this.sparks?.spawn(b.x + (Math.random() - 0.5) * 70, b.y - Math.random() * 60, { vy: -55 - Math.random() * 40, life: 2.6, s0: 0.45, s1: 0.06, a0: 0.9, tint: Math.random() < 0.7 ? p.glow : 0xffffff, wob: 22 })
      }
    }
    // stations
    for (const s of this.stations) {
      const open = s.status === 'open' || s.status === 'failed'
      s.ringWrap.rotation = 0
      s.ring.rotation = t * (open ? 0.6 : 0.15)
      s.ring.scale.set(s.active ? 1.12 + Math.sin(t * 6) * 0.03 : 1)
      s.icon.y = (this.pillar?.top[1] ?? -46) - 4 + Math.sin(t * 2.4 + s.x) * 4
      s.glow.alpha = s.status === 'locked' ? 0.15 : (open ? 0.6 + Math.sin(t * 3) * 0.2 : 0.55) * (s.active ? 1.3 : 1)
      s.glow.scale.set(s.active ? 1.4 : 1.1)
      if (s.status === 'done' && Math.random() < dt * 2) this.sparks?.spawn(s.x + (Math.random() - 0.5) * 40, s.y - 40, { vy: -30, life: 1.4, s0: 0.35, s1: 0.05, tint: p.gold, wob: 20 })
      if (open && Math.random() < dt * 3) this.sparks?.spawn(s.x + (Math.random() - 0.5) * 70, s.y + (Math.random() - 0.5) * 24, { vy: -40, life: 1.2, s0: 0.3, s1: 0.05, tint: p.glow, wob: 10 })
    }
    // emitters
    // reduced motion (OS or the player's music-box toggle) is re-read once a second
    if (t - this.calmAt > 1) {
      this.calmAt = t
      this.calm = prefersReducedMotion()
      if (this.weather) this.weather.calm = this.calm
      if (this.grade) this.grade.calm = this.calm
      if (this.dayNight) this.dayNight.calm = this.calm
    }
    if (this.fin) this.fin.calm = this.calm
    const gust = this.weather?.gust ?? 0
    const wind = (Math.sin(t * 0.13) * 6 + (this.mood.snow > 2 ? 25 : 0)) * (this.calm ? 0.3 : 1) + gust * 30
    for (const e of m.emitters) {
      if (e.x < vx0 - 200 || e.x > vx1 + 200 || e.y < vy0 - 300 || e.y > vy1 + 200) continue
      e.acc += dt * e.rate
      while (e.acc >= 1) {
        e.acc -= 1
        this.emit(e.kind, e.x, e.y)
      }
    }
    // click marker ripple
    if (this.markerT > 0) {
      this.markerT += dt
      const k = Math.min(1, this.markerT / 0.6)
      this.marker.clear().ellipse(0, 0, 10 + k * 22, (10 + k * 22) * 0.45).stroke({ width: 3, color: p.glow, alpha: 1 - k })
      if (k >= 1) { this.markerT = 0; this.marker.clear() }
    }
    this.drawGuideFx(dt, p)
    if (this.giant) { this.giant.calm = this.calm; this.giant.update(dt); if (this.giant.active) this.npcPlayGiant(t) }
    this.updateBalls()
    this.updateDecor(dt, room, g)
    this.splats?.update(dt)
    const ws = this.walkers
    ws.length = 0
    ws.push(this.meCh)
    for (const r of this.remotes.values()) ws.push(r)
    for (const n of this.npcs) ws.push(n)
    this.critters?.update(dt, this.view, ws, this.meCh)
    this.updateTally(dt)
    this.puffs?.update(dt, wind)
    this.sparks?.update(dt, wind * 0.5)
    // fresh snow fills footprints back in: fast in a blizzard, slowly on a still clear day
    const wx = this.weather?.w
    this.feet?.update(dt, 0.8 + (wx ? wx.blizzard * 1.9 + wx.fog * 0.2 : 0) + Math.max(0, this.mood.snow - 1) * 0.2)
    if (this.weather) {
      this.weather.update(dt, t, this.view, W, H, (this.camX - prevX) * this.zoom, (this.camY - prevY) * this.zoom, ws, this.auroras)
      if (this.weather.gustStart) {
        sfx.play('whoosh', { volume: 0.16, pitch: 0.55 + Math.random() * 0.15 })
        if (!this.photoOn) this.nudge = 1
      }
    }
    if (this.nudge > 0) {
      // a gust leans on the camera for a moment (never under reduced motion: gusts are off there)
      this.nudge = Math.max(0, this.nudge - dt * 1.4)
      this.kick.x = Math.max(this.kick.x, Math.sin(Math.PI * this.nudge) * 3)
    }

    // ---- screen layer
    const prank = performance.now() < this.prankUntil
    const intensity = (this.mood.snow + (prank ? 2.2 : 0)) * (W * H > 600000 ? 1.2 : 0.8)
    const snowWind = (Math.sin(t * 0.13) * 6 + (this.mood.snow > 2 ? 25 : 0)) / 10 * (this.calm ? 0.3 : 1) + gust * 1.2 + (prank ? 1.5 : 0)
    this.snow?.update(dt, t, W, H, (this.camX - prevX) * this.zoom, (this.camY - prevY) * this.zoom, intensity * (this.calm ? 0.55 : 1), snowWind, p.theme === 'dark' ? 0xd9e0ff : 0xffffff)
    if (this.fogA && this.fogB) {
      for (const [f, par, drift, a] of [[this.fogA, 0.6, 9, 0.55], [this.fogB, 0.9, -14, 0.38]] as const) {
        f.width = W; f.height = H
        f.tilePosition.set(-this.camX * this.zoom * par + t * drift, -this.camY * this.zoom * par + t * drift * 0.3)
        f.alpha = this.mood.fog * a
        f.visible = f.alpha > 0.01
      }
    }
    if (this.vignette) { this.vignette.width = W; this.vignette.height = H }
    this.auroras.forEach((a, i) => {
      a.visible = this.mood.aurora
      if (!a.visible) return
      a.position.set(W / 2 + Math.sin(t * 0.07 + i * 2) * W * 0.15, -20 + i * 40)
      a.width = W * 1.6
      a.height = H * 0.4
      a.alpha = 0.16 + Math.sin(t * 0.5 + i * 1.7) * 0.08
    })
    this.grade?.update(dt, t, W, H)
    this.dayNight?.update(dt, W, H)
    if (this.firstSnowAt > 0) {
      const f = this.firstSnowAt === 0.01
      this.firstSnowAt += dt
      if (f) {
        useGame.getState().toast(tNow('weather.firstsnow'), 'info')
        ambient.event('chimes'); ambient.event('gust')
      }
      // a few seconds of glittering flakes drifting down across the view (dropped at quality >= 2 / reduced motion)
      if (this.firstSnowAt < 5 && !this.calm && this.perf.level < 2 && Math.random() < dt * 40) {
        const v = this.view
        this.sparks?.spawn(v.x0 + Math.random() * (v.x1 - v.x0), v.y0 + Math.random() * (v.y1 - v.y0) * 0.5, { vx: 8, vy: 30 + Math.random() * 30, life: 2.2, s0: 0.4, s1: 0.1, a0: 0.9, tint: 0xffffff, wob: 26 })
      }
      if (this.firstSnowAt >= 5) this.firstSnowAt = 0
    }
    this.fin?.update(dt, this.view, W, H)
    this.updateArrow(room, W, H, t)
    this.updatePhoto(dt, W, H)
  }

  private emit(kind: WorldMap['emitters'][number]['kind'], x: number, y: number) {
    const p = this.pal
    const smoke = p.theme === 'dark' ? 0x9a92c2 : 0xece8f0
    switch (kind) {
      case 'smoke': this.puffs?.spawn(x, y, { vx: 6 + Math.random() * 6, vy: -16 - Math.random() * 6, life: 3.4, s0: 0.22, s1: 0.95, a0: 0.5, tint: smoke, wob: 6 }); break
      case 'steam': this.puffs?.spawn(x + (Math.random() - 0.5) * 8, y, { vy: -22, life: 1.6, s0: 0.1, s1: 0.4, a0: 0.55, tint: 0xffffff, wob: 10 }); break
      case 'ember': this.sparks?.spawn(x + (Math.random() - 0.5) * 30, y, { vx: (Math.random() - 0.5) * 20, vy: -45 - Math.random() * 40, life: 1.3, s0: 0.3, s1: 0.05, tint: Math.random() < 0.5 ? p.fire : p.fireHot, wob: 24 }); break
      case 'magic': this.sparks?.spawn(x + (Math.random() - 0.5) * 24, y, { vy: -28, life: 1.7, s0: 0.35, s1: 0.08, tint: p.glow, wob: 18 }); break
      case 'wisp': this.sparks?.spawn(x + (Math.random() - 0.5) * 7 * S, y + (Math.random() - 0.5) * 5 * S, { vx: (Math.random() - 0.5) * 10, vy: -6, life: 4.5, s0: 0.55, s1: 0.25, a0: 0.8, tint: p.theme === 'dark' ? p.glow : p.windowLit, wob: 26 }); break
    }
  }

  private applyMood(room: Room) {
    const day = currentDay(room)
    const finished = room.status === 'finished' || this.finPreview !== null
    const ambience = (this.force.ambience ?? (finished ? 'aurora' : day?.ambience ?? 'dusk')) as Ambience
    const theme: Theme = this.themeOf(room)
    const phase = room.status === 'playing' ? room.phase : ''
    const win = this.finPreview ?? !!room.result?.win
    const key = `${theme}|${ambience}|${room.day}|${phase}|${finished}|${win}`
    if (key === this.moodKey || !this.map) return
    this.moodKey = key
    const m = makeMood(theme, ambience, room.day, room.way.palette)
    // the vote is held at dusk round the bonfire (lanterns up); the unmasking under deep night
    if (phase === 'vote') {
      m.tint = mix(mix(m.tint, 0xd99a8c, 0.3), 0x6f7bb8, 0.12)
      m.lights = Math.max(m.lights, 0.95)
      m.dark = Math.min(1, m.dark + 0.18)
    } else if (phase === 'finale') {
      m.tint = mix(m.tint, 0x5d68a8, 0.3)
      m.lights = 1
      m.dark = Math.min(1, m.dark + 0.28)
    }
    if (finished) {
      // the tale is told: night falls, warm. Lanterns, candles and hearths everywhere; a near miss
      // is a touch bluer but never cold
      m.tint = theme === 'dark'
        ? mix(mix(m.tint, 0x9a7fc0, 0.25), 0xe0a070, win ? 0.18 : 0.14)
        : mix(mix(m.tint, 0x6f7bb8, 0.15), 0xffa860, win ? 0.36 : 0.3)
      m.lights = 1
      m.dark = Math.max(m.dark, 0.78)
      m.snow = Math.min(m.snow, 0.6)
    }
    this.mood = m
    this.weather?.set(ambience, this.lit.tint < 0)
    {
      const self = this
      weatherBed.set({ ambience, dark: theme === 'dark', night: () => (self.perf.level >= 2 ? 0 : nightness()),
        get calm() { return self.calm }, get lite() { return self.perf.level >= 2 } })
    }
    // Day 1: the first snowfall of the room is a small, once-only celebration (chime + sparkle + toast)
    if (room.day === 1 && room.status === 'playing' && !finished && !this.snowCelebrated) {
      this.snowCelebrated = true
      if (claimFirstSnow(room.code)) this.firstSnowAt = 0.01
    }
    this.grade?.set(ambience, m.dark, this.lit.tint < 0)
    if (this.lit.tint < 0) {
      this.litK = 1
      this.applyLight(m.tint, m.lights, m.dark)
    } else {
      this.litFrom = { ...this.lit }
      this.litK = 0
    }
  }

  /** Push a (possibly mid-transition) light state onto the world. */
  private applyLight(tint: number, lights: number, dark: number) {
    if (!this.map) return
    this.lit = { tint, lights, dark }
    for (const o of this.map.tinted) o.tint = tint
    this.L.ground.tint = tint
    this.L.decal.tint = tint
    this.L.over.tint = mix(tint, 0xffffff, 0.3)
    this.L.lights.alpha = 0.25 + lights * 0.75
    const charTint = mix(0xffffff, tint, 0.3)
    if (this.meCh) this.meCh.view.root.tint = charTint
    for (const n of this.npcs) n.view.root.tint = charTint
    for (const r of this.remotes.values()) r.view.root.tint = charTint
    this.pets?.tint(charTint)
    if (this.meCh) this.lightHalo(this.meCh, false)
    for (const n of this.npcs) this.lightHalo(n, true)
    for (const r of this.remotes.values()) this.lightHalo(r, false)
    // window light pools on the snow: a faint warmth by day, bright fans of candle-light by night
    const spill = Math.max(0, Math.min(1, 0.12 + (dark - 0.1) / 0.55))
    for (const s of this.map.spills) s.alpha = 0.55 * spill
    this.critters?.setTint(charTint)
    const bg = this.pal.bg
    const mul = (a: number, b: number) => (((((a >> 16) & 255) * ((b >> 16) & 255)) / 255) << 16) | (((((a >> 8) & 255) * ((b >> 8) & 255)) / 255) << 8) | (((a & 255) * (b & 255)) / 255)
    this.app.renderer.background.color = mul(bg, tint)
    if (this.fogA && this.fogB) { const fc = this.pal.theme === 'dark' ? 0xb7a6ff : 0xffffff; this.fogA.tint = fc; this.fogB.tint = this.pal.theme === 'dark' ? 0x7fe8d8 : 0xf0f4ff }
    if (this.vignette) { this.vignette.tint = this.pal.theme === 'dark' ? 0x0b0820 : mix(0x2a2440, 0x000000, dark * 0.5); this.vignette.alpha = this.pal.theme === 'dark' ? 0.6 : 0.18 + dark * 0.3 }
  }

  private updateMe(dt: number, g: GameState) {
    const ch = this.meCh!
    const typing = isTyping() || g.panel !== null || this.photoOn
    let ix = 0, iz = 0
    if (!typing) {
      if (this.keys.has('w') || this.keys.has('arrowup')) iz -= 1
      if (this.keys.has('s') || this.keys.has('arrowdown')) iz += 1
      if (this.keys.has('a') || this.keys.has('arrowleft')) ix -= 1
      if (this.keys.has('d') || this.keys.has('arrowright')) ix += 1
    }
    let mx = ix, mz = iz
    if (ix || iz) { this.target = null; this.pending = null; this.route = []; this.cancelAuto() }
    else if (this.target && !typing) {
      const dx = this.target.x - me.p[0], dz = this.target.z - me.p[2]
      const d = Math.hypot(dx, dz)
      const via = this.route.length > 0
      const arriveR = via ? 0.6 : this.pending ? 1.2 : 0.3
      if (d < arriveR) {
        const next = this.route.shift()
        this.target = next ? { x: next[0], z: next[1] } : null
        if (next) { const nd = Math.hypot(next[0] - me.p[0], next[1] - me.p[2]) || 1; mx = (next[0] - me.p[0]) / nd; mz = (next[1] - me.p[2]) / nd }
        else if (this.goal) this.arriveOrGiveUp()
      } else { mx = dx / d; mz = dz / d }
      // wedged against something (a friend, a stray snowman…): re-plan an auto-walk, otherwise give up
      this.stuck.t += dt
      if (this.stuck.t > 0.5) {
        if (this.target && Math.hypot(me.p[0] - this.stuck.x, me.p[2] - this.stuck.z) < 0.25) {
          if (this.goal && this.goal.replans < 4) { this.goal.replans++; this.plan() }
          else if (this.goal) this.arriveOrGiveUp()
          else { this.target = null; this.route = [] }
        }
        this.stuck = { t: 0, x: me.p[0], z: me.p[2] }
      }
    }
    const len = Math.hypot(mx, mz)
    const running = this.keys.has('shift')
    const speed = running ? 8.5 : 5
    if (len > 0) { mx /= len; mz /= len }
    this.vel.x = damp(this.vel.x, mx * speed, 12, dt)
    this.vel.z = damp(this.vel.z, mz * speed, 12, dt)
    let x = me.p[0] + this.vel.x * dt
    let z = me.p[2] + this.vel.z * dt
    ;[x, z] = collide2d(x, z, 0.45, this.extra)
    const moving = Math.hypot(this.vel.x, this.vel.z) > 0.6
    const prevX = me.p[0], prevZ = me.p[2]
    me.p = [x, 0, z]
    if (moving) {
      const targetR = Math.atan2(this.vel.x, this.vel.z)
      let diff = targetR - me.r
      diff = Math.atan2(Math.sin(diff), Math.cos(diff))
      me.r += diff * Math.min(1, dt * 12)
      sfx.step(surfaceAt(x, z), { id: this.meName, speed: Math.hypot(this.vel.x, this.vel.z), running })
    }
    const anim: CharAnim = moving ? (running ? 'run' : 'walk') : performance.now() < this.danceUntil ? 'dance' : 'idle'
    me.anim = anim
    const dir = moving ? dirFrom(this.vel.x, this.vel.z, ch.dir) : dirFrom(Math.sin(me.r), Math.cos(me.r), ch.dir)
    this.placeCh(ch, x, z, dir, anim, dt, Math.hypot(x - prevX, z - prevZ))

    // network (10 Hz, only when changed)
    const now = this.time
    const ls = this.lastSent
    if (now - ls.t > 0.1 && (Math.abs(ls.x - x) > 0.02 || Math.abs(ls.z - z) > 0.02 || ls.anim !== me.anim || Math.abs(ls.r - me.r) > 0.05)) {
      send({ t: 'move', p: [round(x), 0, round(z)], r: round(me.r), anim })
      this.lastSent = { t: now, x, z, r: me.r, anim }
    }
    // proximity
    const n = nearest(x, z)
    const key = n ? `${n.kind}:${n.id}` : ''
    if (key !== this.lastNearby) {
      this.lastNearby = key
      useGame.setState({ nearby: n ? { kind: n.kind, id: n.id, label: n.label } : null })
      if (n) sfx.play('tick', { volume: 0.3 })
    }
    if (this.pending && key === this.pending && n && !g.panel) {
      this.pending = null
      this.target = null
      this.openNearby({ kind: n.kind, id: n.id, label: n.label })
    }
    if (this.pending && !this.target) this.pending = null
    if (!this.target && this.route.length) this.route = []
    if (!this.target && this.goal) this.goal = null
  }

  /** Position a character, drive its animation, footprints and frosty breath. */
  private placeCh(ch: Ch, x: number, z: number, dir: Dir, anim: CharAnim, dt: number, moved: number, animate = true) {
    ch.x = x; ch.z = z
    const r = ch.view.root
    r.position.set(x * S, z * S)
    r.zIndex = z * S
    if (dir !== ch.dir) { ch.dir = dir; ch.view.setDir(dir) }
    if (anim !== ch.anim) { ch.anim = anim; ch.view.setAnim(anim) }
    // off-screen characters keep moving but skip their rig animation and footprints
    if (r.visible !== animate) r.visible = animate
    const h = ch.halo
    if (h) { h.visible = animate; if (animate) h.position.set(x * S, z * S + 2) }
    if (!animate) return
    ch.view.update(dt)
    if (moved > 0.001) {
      ch.stepAcc += moved
      if (ch.stepAcc > 0.55) {
        ch.stepAcc = 0
        ch.foot = -ch.foot
        if (surfaceAt(x, z) !== 'snow') return // no prints on the plaza cobbles or the frozen lake
        const hx = dir === 'left' ? -1 : dir === 'right' ? 1 : 0, hz = dir === 'up' ? -1 : dir === 'down' ? 1 : 0
        const rot = Math.atan2(hz, hx) + Math.PI / 2
        this.feet?.stamp(x * S + -hz * ch.foot * 5, z * S + hx * ch.foot * 5 + 2, rot)
      }
    }
  }

  /** Voice-chat hook: force a speaking level for a user (0 clears); live levels come from lib/voice on their own. */
  setSpeaking(user: string, level: number) { this.speak?.setSpeaking(user, level) }

  private updateSpeaking(dt: number, t: number) {
    const meCh = this.meCh
    this.speak!.update(dt, t, (u) => {
      const ch = u === this.meName ? meCh : this.remotes.get(u)
      return ch ? { x: ch.x, z: ch.z, visible: ch.view.root.visible } : null
    }, this.speakUsers())
  }
  private speakList: string[] = []
  private speakVer = -2
  private speakUsers(): string[] {
    if (this.speakVer !== players.version) {
      this.speakVer = players.version
      this.speakList = [this.meName, ...this.remotes.keys()]
    }
    return this.speakList
  }

  private updateRemotes(dt: number) {
    if (this.remoteVer !== players.version) {
      this.remoteVer = players.version
      const theme: Theme = this.pal.theme
      const charTint = this.charTint()
      for (const [u, cur] of players.map) {
        if (u === this.meName || this.remotes.has(u)) continue
        const view = createAvatar(cur.avatar, theme)
        view.setName(u)
        view.root.tint = charTint
        this.remotes.set(u, this.makeCh(view, cur.target[0], cur.target[2]))
      }
      for (const [u, ch] of this.remotes) if (!players.map.has(u)) { ch.view.destroy(); ch.halo?.destroy(); this.remotes.delete(u) }
    }
    const k = 1 - Math.exp(-dt * 10)
    for (const [u, ch] of this.remotes) {
      const cur = players.map.get(u)
      if (!cur) continue
      const slot = this.collab?.slotFor(u) // inside a station: stand on its ring, facing the pillar
      const nx = ch.x + ((slot ? slot.x : cur.target[0]) - ch.x) * k
      const nz = ch.z + ((slot ? slot.z : cur.target[2]) - ch.z) * k
      const moved = Math.hypot(nx - ch.x, nz - ch.z)
      cur.p = [nx, cur.target[1], nz]
      const anim = animOf(cur.anim)
      const dir = moved > 0.002 ? dirFrom(nx - ch.x, nz - ch.z, ch.dir) : slot ? dirFrom(slot.fx - nx, slot.fz - nz, ch.dir) : dirFrom(Math.sin(cur.r), Math.cos(cur.r), ch.dir)
      this.placeCh(ch, nx, nz, dir, anim === 'idle' && moved > 0.03 ? 'walk' : anim, dt, moved, this.onScreen(nx, nz))
      if (moved > 0.01 && dt > 0) sfx.step(surfaceAt(nx, nz), { id: u, speed: moved / dt, running: anim === 'run', at: { x: nx, z: nz } })
    }
  }

  private onScreen(x: number, z: number) {
    const v = this.view, px = x * S, py = z * S
    return px > v.x0 - 60 && px < v.x1 + 60 && py > v.y0 - 40 && py < v.y1 + 40
  }

  /**
   * NPC life. Decisions (greet, stroll, idle gestures) run at ~8 Hz; movement is a cheap
   * per-frame step; rigs only animate when on screen. The interact registry follows them.
   */
  private updateNpcs(dt: number, t: number, g: GameState) {
    const nearbyNpc = g.nearby?.kind === 'npc' ? g.nearby.id : null
    const dark = this.pal.theme === 'dark'
    const idle = dark ? ['👀', '🕯️', '🌙', '💭', '🦉', '✨'] : ['✨', '🎵', '❄️', '☕', '💭', '🎄']
    this.npcRing.clear()
    this.npcAi += dt
    const think = this.npcAi >= 0.125
    const aiDt = this.npcAi
    if (think) this.npcAi = 0
    const meDancing = me.anim === 'dance'
    if (this.fin && think) this.gatherAnchor()
    // the solo player's villager friend (server: villagerBuddy.ts): who walks with me, and what they just said
    if (!this.buddy && this.soft) this.buddy = new BuddyWalk(this.soft, dark)
    const findNpc = (id: string) => this.npcById.get(id) ?? null
    this.buddy?.sync(g.room?.buddy, findNpc)
    this.buddy?.consume(findNpc, (b, text, mood) => {
      const n = this.npcById.get(b.id)
      if (!n) return
      this.npcVoice(n, text, dark ? 'spooky' : mood === 'cheer' || mood === 'hello' ? 'excited' : 'happy')
      if (mood === 'cheer' && this.onScreen(n.x, n.z)) for (let k = 0; k < 10; k++) this.sparks?.spawn(n.x * S + 9, n.z * S - 22, { vx: (Math.random() - 0.5) * 70, vy: -30 - Math.random() * 50, grav: 40, life: 1.1, s0: 0.5, s1: 0.1, a0: 1, tint: this.pal.warm })
    })
    for (let ni = 0; ni < this.npcs.length; ni++) {
      const n = this.npcs[ni]!
      if (this.fin) {
        this.gatherNpc(n, ni, dt, t, think)
        if (nearbyNpc === n.id) {
          const pr = 26 + Math.sin(t * 5) * 3
          this.npcRing.ellipse(n.x * S, n.z * S, pr, pr * 0.42).stroke({ width: 3, color: this.pal.glow, alpha: 0.9 })
        }
        continue
      }
      const bm = this.buddy?.mode(n.id)
      const bs = bm === 'follow' ? this.buddy!.step(n, dt, { x: me.p[0], z: me.p[2] }, this.photoFreeze, this.extra, this.onScreen(n.x, n.z)) : bm === 'home' ? this.buddy!.stepHome(n, dt, this.extra) : null
      if (bm && !bs) { n.walking = false; n.wait = 2; n.near = false }
      if (bs) {
        if (bs.blink) for (let k = 0; k < 8; k++) this.puffs?.spawn(bs.x * S, bs.z * S - 10, { vx: (Math.random() - 0.5) * 90, vy: -20 - Math.random() * 40, grav: 90, life: 0.7, s0: 0.25, s1: 0.6, a0: 0.8 })
        this.placeCh(n, bs.x, bs.z, bs.dir, bs.anim, dt, bs.moved, this.onScreen(bs.x, bs.z))
        if (!n.reg) n.reg = registry.list.find((it) => it.kind === 'npc' && it.id === n.id)?.pos ?? null
        if (n.reg) { n.reg[0] = bs.x; n.reg[2] = bs.z }
        if (nearbyNpc === n.id) {
          const pr = 26 + Math.sin(t * 5) * 3
          this.npcRing.ellipse(n.x * S, n.z * S, pr, pr * 0.42).stroke({ width: 3, color: this.pal.glow, alpha: 0.9 })
        }
        continue
      }
      if (think) {
        // who's closest?
        let bx = 0, bz = 0, bd = 4.5, isMe = false
        const consider = (x: number, z: number, mine: boolean) => { const d = Math.hypot(x - n.x, z - n.z); if (d < bd) { bd = d; bx = x; bz = z; isMe = mine } }
        consider(me.p[0], me.p[2], true)
        for (const r of this.remotes.values()) consider(r.x, r.z, false)
        const someone = bd < 4.5
        if (someone) n.face = dirFrom(bx - n.x, bz - n.z, n.dir)
        if (someone && !n.near) {
          n.walking = false
          n.emoteUntil = t + 2.2
          n.view.setEmote('👋')
          n.emoji = '👋'
          n.view.gesture('hop')
          if (isMe && t - n.lastGreet > 45 && Math.random() < 0.7) {
            n.lastGreet = t
            const line = pick(GREET[dark ? 'dark' : 'light']).replace('{u}', this.meName)
            n.view.setBubble(line)
            this.npcVoice(n, line, dark ? 'spooky' : 'happy')
          } else this.npcVoice(n, 'Hi!', 'happy')
        }
        n.near = someone
        // dance along when you bust a move nearby
        if (meDancing && Math.hypot(me.p[0] - n.x, me.p[2] - n.z) < 5.5) n.danceUntil = t + 1.2
        if (!someone && !n.walking && t > n.danceUntil) {
          n.wait -= aiDt
          if (n.wait <= 0 && n.loop.length > 1 && !this.photoFreeze) {
            n.wp = (n.wp + 1) % n.loop.length
            n.walking = true
          } else if (t > n.nextIdle && t > n.look) {
            n.nextIdle = t + 7 + Math.random() * 10
            const r = Math.random()
            if (r < 0.28) { n.view.gesture('look'); n.look = t + 2.4 }
            else if (r < 0.48) n.view.gesture('stretch')
            else if (r < 0.7) {
              n.view.gesture('sip')
              const e = dark ? '🍵' : '☕'
              n.view.setEmote(e); n.emoji = e; n.emoteUntil = t + 2.4
            } else {
              const e = pick(idle)
              n.view.setEmote(e); n.emoji = e; n.emoteUntil = t + 2.6
            }
          }
        }
        if (n.emoji && t > n.emoteUntil) { n.view.setEmote(null); n.emoji = null }
      }

      // ---- movement (per frame)
      let x = n.x, z = n.z, moved = 0
      let anim: CharAnim = t < n.danceUntil ? 'dance' : 'idle'
      // photo mode with a frozen village: everyone not chatting turns to face the camera
      let dir: Dir = n.near ? n.face : this.photoFreeze ? 'down' : t < n.look ? (n.look - t > 1.2 ? 'left' : 'right') : n.home
      if (n.walking && !n.near && anim !== 'dance' && !this.photoFreeze) {
        const [tx, tz] = n.loop[n.wp]!
        const dx = tx - n.x, dz = tz - n.z
        const d = Math.hypot(dx, dz)
        if (d < 0.06) {
          n.walking = false
          n.wait = 3 + Math.random() * 6
        } else {
          const step = Math.min(d, 1.25 * dt)
          ;[x, z] = collide2d(n.x + (dx / d) * step, n.z + (dz / d) * step, 0.4, this.extra)
          moved = Math.hypot(x - n.x, z - n.z)
          if (moved < step * 0.25) { n.walking = false; n.wait = 2 } // bumped into something: rest a bit
          anim = 'walk'
          dir = dirFrom(dx, dz, n.dir)
        }
      }
      this.placeCh(n, x, z, dir, anim, dt, moved, this.onScreen(x, z))
      // the interact registry follows the stroll
      if (moved > 0 || !n.reg) {
        if (!n.reg) n.reg = registry.list.find((it) => it.kind === 'npc' && it.id === n.id)?.pos ?? null
        if (n.reg) { n.reg[0] = x; n.reg[2] = z }
      }
      if (nearbyNpc === n.id) {
        const pr = 26 + Math.sin(t * 5) * 3
        this.npcRing.ellipse(n.x * S, n.z * S, pr, pr * 0.42).stroke({ width: 3, color: this.pal.glow, alpha: 0.9 }).ellipse(n.x * S, n.z * S, pr * 0.7, pr * 0.3).fill({ color: this.pal.glow, alpha: 0.18 })
      }
    }
  }

  // ------------------------------------------------------------------ finale
  private startFinale(room: Room) {
    if (!this.bk || !this.soft || !this.map) return
    this.fin = new Finale(
      { L: this.L, screen: this.screen, under: this.vignette, bk: this.bk, soft: this.soft, p: this.pal, map: this.map, decor: this.decor },
      room, this.finPreview ?? !!room.result?.win, this.perf.level,
    )
    this.fin.calm = this.calm
    this.gN = Math.max(1, room.way.npcs.length)
    this.gatherAnchor(true)
    for (const n of this.npcs) { n.gather = null; n.walking = false }
  }
  /** Dev / QA: play the village finale now (win or "not quite"), whatever the room state. */
  /** dev: fake an AI companion for me and play its whole repertoire (`__w2d.spawnTestCompanion('chatgpt')`) */
  spawnTestCompanion(kind: 'claude' | 'chatgpt' = 'claude') {
    const room = useGame.getState().room
    if (!this.pets || !room) return Promise.resolve(null)
    const sts = stationsOf(room)
    let best: (typeof sts)[number] | null = null, bd = Infinity
    for (const s of sts) { const d = Math.hypot(s.pos[0] - me.p[0], s.pos[2] - me.p[2]); if (d < bd) { bd = d; best = s } }
    let npc: { id: string; name: string } | null = null, nd = Infinity
    for (const n of this.npcs) { const d = Math.hypot(n.x - me.p[0], n.z - me.p[2]); if (d < nd) { nd = d; npc = { id: n.id, name: n.name } } }
    return this.pets.test(kind, { station: best ? { id: best.a.id, x: best.pos[0], z: best.pos[2] } : null, npc })
  }

  // ------------------------------------------------------------------ dev / QA look override + context loss
  private themeOf(room: Room): Theme {
    return this.force.theme ?? (room.way.theme === 'dark' ? 'dark' : 'light')
  }

  /** `?w2d=<ambience>` and `?w2dTheme=light|dark` force the look from the first frame. */
  private readForce() {
    try {
      const q = new URLSearchParams(window.location.search)
      const a = q.get('w2d'), th = q.get('w2dTheme')
      if (a && (AMBIENCES as readonly string[]).includes(a)) this.force.ambience = a as Ambience
      if (th === 'light' || th === 'dark') this.force.theme = th
    } catch { /* no URL, no override */ }
  }

  /**
   * Dev / QA: `force({ ambience: 'night' })`, `force({ theme: 'dark' })`, `force({ finale: true })`,
   * `force(null)` back to what the room says. A theme change rebuilds the scene (new palette).
   */
  debugForce(o: { ambience?: Ambience | null; theme?: Theme | null; finale?: boolean | null } | null) {
    const room = useGame.getState().room
    if (!o) { this.force = {}; o = { finale: false } }
    if (o.ambience !== undefined) this.force.ambience = o.ambience && (AMBIENCES as readonly string[]).includes(o.ambience) ? o.ambience : undefined
    if (o.theme !== undefined) this.force.theme = o.theme === 'light' || o.theme === 'dark' ? o.theme : undefined
    if (o.finale === true) this.previewFinale(true)
    else if (o.finale === false && this.finPreview !== null) { this.finPreview = null; if (room?.status !== 'finished') this.stopFinale() }
    this.moodKey = ''
    if (room && this.map) this.applyMood(room)
  }

  /** Dev / QA snapshot of what the renderer is doing (used by qa/village-render.mjs). */
  debugState() {
    const vis = (o: { visible: boolean; renderable: boolean; alpha: number } | null) => (o ? o.visible && o.renderable ? +o.alpha.toFixed(3) : 0 : null)
    return {
      ready: this.readyFired, hero: this.heroFired, building: !!this.building, pending: this.bk?.pending ?? 0, level: this.perf.level,
      ctxLost: this.ctxLost, theme: this.pal.theme, mood: { ...this.mood }, moodKey: this.moodKey, force: { ...this.force },
      fogA: vis(this.fogA), fogB: vis(this.fogB), vignette: vis(this.vignette),
      world: { cam: this.cam.visible && this.cam.renderable, alpha: this.cam.alpha, ground: this.L.ground.children.length, actors: this.L.actors.children.length },
      ticker: this.app.ticker.started, res: this.app.renderer.resolution, gfx: this.legacy ? 'legacy' : this.gfx, dpr: this.dpr, zoom: this.zoom,
    }
  }

  /**
   * A lost WebGL context (GPU reset, too many contexts after several room visits, the OS reclaiming a
   * background tab's GPU memory) wipes every baked render-texture: the whole village would come back
   * as the flat clear colour. Pixi re-creates its own GPU objects on restore; we re-bake the scene.
   */
  private bindContext(canvas: HTMLCanvasElement) {
    const lost = () => { this.ctxLost = true; console.warn('[world2d] WebGL context lost') }
    const restored = () => {
      if (this.destroyed) return
      this.ctxLost = false
      console.warn('[world2d] WebGL context restored: re-baking the village')
      this.sceneKey = '' // next tick rebuilds the scene with fresh textures
    }
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', restored)
    this.cleanup.push(() => { canvas.removeEventListener('webglcontextlost', lost); canvas.removeEventListener('webglcontextrestored', restored) })
  }

  previewFinale(win = true) {
    const room = useGame.getState().room
    if (!room || !this.map) return
    this.stopFinale()
    this.finPreview = win
    this.moodKey = ''
    this.applyMood(room)
    this.startFinale(room)
  }
  private stopFinale() {
    this.fin?.destroy()
    this.fin = null
    for (const n of this.npcs) { n.gather = null; n.gRoute = []; n.wait = 1 + Math.random() * 3 }
  }
  /** Where the friends are standing (their centroid); when it drifts, the crowd re-forms round them. */
  private gatherAnchor(force = false) {
    let x = me.p[0], z = me.p[2], k = 1
    for (const r of this.remotes.values()) { x += r.x; z += r.z; k++ }
    x /= k; z /= k
    if (!force && Math.hypot(x - this.gAx, z - this.gAz) < 3.5) return
    this.gAx = x; this.gAz = z
    if (!force) for (const n of this.npcs) n.gather = null // re-plan on the next frame
  }
  private gatherSlot(i: number): [number, number] {
    const a = (i / this.gN) * Math.PI * 2 + 0.4
    const r = 3.2 + (i % 2) * 1.4
    let x = this.gAx + Math.sin(a) * r, z = this.gAz + Math.cos(a) * r * 0.8
    const rr = Math.hypot(x, z)
    if (rr > WORLD_RADIUS - 1) { x *= (WORLD_RADIUS - 1) / rr; z *= (WORLD_RADIUS - 1) / rr }
    return collide2d(x, z, 0.45, this.extra)
  }
  /** Finale NPC: walk (run, off screen) to a spot round the players, then cheer, hop and dance. */
  private gatherNpc(n: NpcEnt, i: number, dt: number, t: number, think: boolean) {
    const dark = this.pal.theme === 'dark'
    if (!n.gather) {
      n.gather = this.gatherSlot(i)
      n.gRoute = planRoute(n.x, n.z, n.gather[0], n.gather[1])
      n.gSince = 0
      n.near = false
    }
    let x = n.x, z = n.z, moved = 0
    let anim: CharAnim = t < n.danceUntil ? 'dance' : 'idle'
    let dir: Dir = dirFrom(this.gAx - n.x, this.gAz - n.z, n.dir)
    const wp = n.gRoute[0]
    if (wp) {
      n.gSince += dt
      const dx = wp[0] - n.x, dz = wp[1] - n.z
      const d = Math.hypot(dx, dz)
      const seen = this.onScreen(n.x, n.z)
      if (d < 0.3) n.gRoute.shift()
      else if (n.gSince > 28 || (!seen && n.gSince > 14)) {
        // took the long way round: they just turn up (with a puff of snow if anyone is looking)
        const [gx, gz] = n.gather
        x = gx; z = gz; n.gRoute.length = 0
        if (this.onScreen(gx, gz)) for (let k = 0; k < 8; k++) this.puffs?.spawn(gx * S, gz * S - 10, { vx: (Math.random() - 0.5) * 90, vy: -20 - Math.random() * 40, grav: 90, life: 0.7, s0: 0.25, s1: 0.6, a0: 0.8 })
      } else {
        const step = Math.min(d, (seen ? 2.8 : 7) * dt)
        ;[x, z] = collide2d(n.x + (dx / d) * step, n.z + (dz / d) * step, 0.4, this.extra)
        moved = Math.hypot(x - n.x, z - n.z)
        if (moved < step * 0.2 && n.gRoute.length > 1) n.gRoute.shift() // wedged: try the next waypoint
        anim = seen ? 'walk' : 'run'
        dir = dirFrom(dx, dz, n.dir)
      }
      if (!n.gRoute.length && !n.gSaid) {
        // arrived: a hop, a wave and their line
        n.gSaid = true
        n.view.gesture('hop')
        const hi = dark ? '👻' : '🎉'
        n.view.setEmote(hi); n.emoji = hi; n.emoteUntil = t + 2.4
        n.nextIdle = t + 1.5 + Math.random() * 2
        if (Math.random() < 0.6) {
          const win = this.fin?.win ?? true
          const line = pick(FINALE_LINES[dark ? 'dark' : 'light'][win ? 'win' : 'near'])
          n.view.setBubble(line)
          this.npcVoice(n, line, dark ? 'spooky' : 'excited')
        }
      }
    } else if (think) {
      if (t > n.nextIdle && !this.photoFreeze) {
        const lit = this.fin?.starLit ?? false
        n.nextIdle = t + (lit ? 1.4 : 2.4) + Math.random() * 2.6
        const r = Math.random()
        if (r < (lit ? 0.4 : 0.25)) n.danceUntil = t + 2.2 + Math.random() * 1.6
        else if (r < 0.7) n.view.gesture(Math.random() < 0.6 ? 'hop' : 'laugh')
        const e = pick(CHEER[dark ? 'dark' : 'light'])
        n.view.setEmote(e); n.emoji = e; n.emoteUntil = t + 2
      }
      if (n.emoji && t > n.emoteUntil) { n.view.setEmote(null); n.emoji = null }
    }
    const jumped = x !== n.x || z !== n.z
    this.placeCh(n, x, z, dir, anim, dt, moved, this.onScreen(x, z))
    if (jumped || !n.reg) {
      if (!n.reg) n.reg = registry.list.find((it) => it.kind === 'npc' && it.id === n.id)?.pos ?? null
      if (n.reg) { n.reg[0] = x; n.reg[2] = z }
    }
  }

  private applySocial(ch: Ch, name: string, g: GameState, now: number) {
    // keyed by timestamp so a repeated emoji / message pops again
    const e = g.emotes[name]
    const ek = e && now - e.at < 4000 ? `${e.at}|${e.emoji}` : null
    if (ek !== ch.emoji) { ch.emoji = ek; ch.view.setEmote(e && ek ? e.emoji : null) }
    const b = g.bubbles[name]
    const bk = b && now - b.at < 7000 ? `${b.at}|${b.text}` : null
    if (bk !== ch.bubble) { ch.bubble = bk; ch.view.setBubble(b && bk ? b.text : null) }
  }

  private syncPlazaLabels(room: Room, t: number, near: string | null = null) {
    const l = this.plazaLabels
    if (!l) return
    const phase = room.phase
    const hot = phase === 'vote' || phase === 'finale'
    l.vote.set(phase === 'vote' ? '🔥 Vote now!' : phase === 'finale' ? '🎭 Who is the Trickster?' : '🔥 Bonfire', hot ? 0xe8641e : 0x1c1a2e, hot ? 0.92 : 0.7)
    l.vote.c.y = PLAZA.voteCircle[2] * S - 120 + (hot ? -Math.abs(Math.sin(t * 4)) * 10 : 0)
    l.clues.set(`📌 Clue board (${room.clues.length})`, 0x1c1a2e, 0.7)
    l.book.set(`📖 Storybook${room.chronicle.length ? ` · ${room.chronicle.length}` : ''}`, 0x1c1a2e, 0.7)
    // in reach, the HUD's Actions bar names the thing ("E · Open the storybook"): don't say it twice
    l.book.c.visible = near !== 'book'
    l.clues.c.visible = near !== 'clues'
    l.vote.c.visible = near !== 'vote' || hot
  }

  private burstResults(room: Room, g: GameState) {
    const now = Date.now()
    const p = this.pal
    for (const [id, r] of Object.entries(g.results)) {
      const k = id + r.at
      if (!r.ok || now - r.at > 1500 || this.seenResults.has(k)) continue
      this.seenResults.add(k)
      const st = stationsOf(room).find((s) => s.a.id === id)
      if (!st) continue
      const x = st.pos[0] * S, y = st.pos[2] * S - 40
      const cols = [p.glow, p.gold, p.accent, 0xffffff]
      for (let i = 0; i < 46; i++) {
        const a = (i / 46) * Math.PI * 2, sp = 90 + Math.random() * 140
        this.sparks?.spawn(x, y, { vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 80, grav: 140, life: 1.3 + Math.random() * 0.6, s0: 0.55, s1: 0.1, tint: cols[i % cols.length], wob: 10 })
      }
      for (let i = 0; i < 10; i++) this.puffs?.spawn(x, y + 30, { vx: (Math.random() - 0.5) * 90, vy: -20 - Math.random() * 30, life: 1.2, s0: 0.2, s1: 0.6, a0: 0.6 })
      if (Math.hypot(st.pos[0] - me.p[0], st.pos[2] - me.p[2]) < 20) this.shake = Math.max(this.shake, 5)
    }
  }

  private ingestBalls(g: GameState) {
    const ids = new Set<number>()
    const nowP = performance.now()
    this.myThrows = this.myThrows.filter((tt) => nowP - tt < 2500)
    for (const b of g.snowballs) {
      ids.add(b.id)
      if (this.seenBalls.has(b.id)) continue
      this.seenBalls.add(b.id)
      if (Date.now() - b.t0 > 4000) continue
      if (b.u === this.meName && this.myThrows.length) { this.myThrows.shift(); continue }
      if (this.addBall(`s${b.id}`, b.from, b.dir, b.t0, false, b.u)) sfx.snowball('throw', { at: { x: b.from[0], z: b.from[2] }, power: 0.6 })
    }
    for (const id of this.seenBalls) if (!ids.has(id)) this.seenBalls.delete(id)
  }

  private updateBalls() {
    if (!this.balls.length) return
    const now = Date.now()
    const keep: Ball[] = []
    for (const b of this.balls) {
      const [x, y, z] = this.ballPos(b, now)
      const elapsed = (now - b.t0) / 1000
      if (elapsed > 0.06 && this.giant?.hits(x, z, y)) { this.giantImpact(b, x, y, z); b.s.destroy(); b.sh.destroy(); continue }
      const hit = elapsed > 0.06 && y < 2.2 ? this.ballTarget(b, x, z) : null
      if (hit || elapsed >= b.T) {
        this.impact(b, x, y, z, hit)
        b.s.destroy()
        b.sh.destroy()
        continue
      }
      b.s.position.set(x * S, (z - y) * S)
      b.s.zIndex = z * S + 2
      b.sh.position.set(x * S, z * S)
      keep.push(b)
    }
    this.balls = keep
  }

  /** During a giant round a villager nearby now and then joins in with a (purely visual, uncounted) snowball. */
  private npcPlayGiant(t: number) {
    if (t < this.npcGiantAt) return
    this.npcGiantAt = t + 5 + Math.random() * 5
    const near = this.npcs.filter((n) => Math.hypot(n.x - GIANT_POS[0], n.z - GIANT_POS[1]) < 13 && Math.hypot(n.x - GIANT_POS[0], n.z - GIANT_POS[1]) > 3)
    const n = near[Math.floor(Math.random() * near.length)]
    if (!n) return
    let dx = GIANT_POS[0] - n.x, dz = GIANT_POS[1] - n.z
    const l = Math.hypot(dx, dz); dx /= l; dz /= l
    n.walking = false; n.wait = Math.max(n.wait, 2)
    n.face = dirFrom(dx, dz, n.dir); n.view.setDir(n.face); n.dir = n.face
    n.view.gesture('hop')
    const line = pick(GIANT_NPC[this.pal.theme === 'dark' ? 'dark' : 'light'])
    n.view.setBubble(line)
    this.npcVoice(n, line, this.pal.theme === 'dark' ? 'spooky' : 'excited')
    this.later.push({ at: t + 0.6, fn: () => {
      if (!this.npcById.has(n.id) || !this.giant?.active) return
      const wob = (Math.random() - 0.5) * 0.08
      this.addBall(`n${nextId()}`, [n.x + dx * 0.6, 1.4, n.z + dz * 0.6], [dx - dz * wob, 0, dz + dx * wob], Date.now(), false, `npc:${n.id}`)
      sfx.snowball('throw', { at: { x: n.x, z: n.z }, power: 0.6 })
    } })
  }

  /** A ball reached the Giant Snowman's hit-circle: splat it; only MY ball is reported (the server counts, rate-limited). */
  private giantImpact(b: Ball, x: number, y: number, z: number) {
    sfx.snowball('hit', { at: { x, z }, power: 0.9 })
    this.giant?.splat(x, y, z, b.mine)
    if (b.mine) { send({ t: 'hit', target: '@giant' }); this.scoreHit(b) }
    // the villagers nearby giggle at the splat
    for (const n of this.npcs) if (Math.hypot(n.x - GIANT_POS[0], n.z - GIANT_POS[1]) < 9 && Math.random() < 0.12) { n.view.gesture('laugh'); n.view.setEmote('😂'); n.emoji = '😂'; n.emoteUntil = this.time + 1.6 }
    this.critters?.react(x, z)
  }

  /** Which character (other than the thrower) is this ball passing through? */
  private ballTarget(b: Ball, x: number, z: number): Hit | null {
    const R = 0.6
    if (this.meCh && b.by !== this.meName && Math.abs(me.p[0] - x) < R && Math.hypot(me.p[0] - x, me.p[2] - z) < R) return { kind: 'me', ch: this.meCh }
    for (const [u, ch] of this.remotes) if (u !== b.by && Math.abs(ch.x - x) < R && Math.hypot(ch.x - x, ch.z - z) < R) return { kind: 'remote', ch }
    for (const n of this.npcs) if (b.by !== `npc:${n.id}` && Math.abs(n.x - x) < R && Math.hypot(n.x - x, n.z - z) < R) return { kind: 'npc', ch: n, npc: n }
    return null
  }

  private impact(b: Ball, x: number, y: number, z: number, hit: Hit | null) {
    sfx.snowball(hit ? 'hit' : 'miss', { at: { x, z }, power: hit ? 0.8 : 0.5 })
    const t = this.time
    const fromNpc = b.by.startsWith('npc:') ? this.npcById.get(b.by.slice(4)) ?? null : null
    if (hit) {
      const cx = hit.ch.x * S, cy = hit.ch.z * S - 26
      // a hit on me by a player is already celebrated by the server's hitFx
      if (!(hit.kind === 'me' && !fromNpc)) {
        for (let i = 0; i < 12; i++) this.puffs?.spawn(cx, cy, { vx: (Math.random() - 0.5) * 130, vy: -30 - Math.random() * 70, grav: 170, life: 0.65, s0: 0.22, s1: 0.08, a0: 0.95 })
      }
      if (hit.kind !== 'me' || fromNpc) { this.splats?.stick(hit.ch.view.root); hit.ch.view.gesture('flinch') }
      if (b.mine) this.scoreHit(b)
      if (hit.npc) this.npcHit(hit.npc, b, t)
      if (hit.kind === 'me' && fromNpc) {
        this.shake = Math.max(this.shake, 9)
        fromNpc.view.gesture('laugh')
        const line = pick(GOTCHA[this.pal.theme === 'dark' ? 'dark' : 'light'])
        fromNpc.view.setBubble(line)
        this.npcVoice(fromNpc, line, this.pal.theme === 'dark' ? 'spooky' : 'happy')
      }
    } else {
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2
        this.puffs?.spawn(x * S, z * S, { vx: Math.cos(a) * 60, vy: Math.sin(a) * 24 - 30, grav: 90, life: 0.6, s0: 0.16, s1: 0.06, a0: 0.95 })
      }
      this.splats?.splat(x * S, z * S)
      // near-miss: NPCs jump with a "!"
      for (const n of this.npcs) {
        if (Math.hypot(n.x - x, n.z - z) > 1.9 || n.near && n.emoji === '👋') continue
        // really close: duck (flinch, turn away from the splat); a bit further: jump with a "!"
        const close = Math.hypot(n.x - x, n.z - z) < 1.2
        n.view.gesture(close && !this.calm ? 'flinch' : 'hop')
        if (close) { n.face = dirFrom(n.x - x, n.z - z, n.dir); n.view.setDir(n.face); n.dir = n.face; n.walking = false; n.wait = Math.max(n.wait, 1.2) }
        n.view.setEmote(close ? '😳' : '❗'); n.emoji = close ? '😳' : '❗'; n.emoteUntil = t + 1.4
        this.npcVoice(n, close ? 'Eek!' : 'Whoa!', 'excited')
      }
    }
    this.critters?.react(x, z)
  }

  /** My snowball connected: screen kick toward the throw, streak tally bubble. */
  private scoreHit(b: Ball) {
    const tl = this.tally
    const l = Math.hypot(b.v[0], b.v[2]) || 1
    this.kick.x += (b.v[0] / l) * 7
    this.kick.y += (b.v[2] / l) * 5
    this.shake = Math.max(this.shake, 4)
    if (!tl) return
    const now = this.time
    tl.n = now - tl.last < 6 ? tl.n + 1 : 1
    tl.last = now
    tl.t = 0
    const n = tl.n
    const txt = n === 1 ? '🎯 Hit!' : n < 3 ? `🎯 ×${n} streak!` : n < 5 ? `🔥 ×${n} streak!` : `🏆 ×${n} SNOW LEGEND!`
    const p = this.pal
    tl.label.set(txt, n >= 5 ? mix(p.gold, 0x3a2410, 0.45) : n >= 3 ? 0xd2542c : mix(p.glow, 0x10142a, 0.55), 0.92)
    tl.label.c.visible = true
    sfx.play(n >= 3 ? 'cheer' : 'coin', { volume: n >= 3 ? 0.35 : 0.3, pitch: 1 + Math.min(6, n - 1) * 0.07 })
    if (n >= 3) for (let i = 0; i < 14; i++) this.sparks?.spawn(me.p[0] * S, me.p[2] * S - 90, { vx: (Math.random() - 0.5) * 160, vy: -60 - Math.random() * 80, grav: 160, life: 0.9, s0: 0.4, s1: 0.06, tint: i % 2 ? p.gold : p.glow })
  }

  private updateTally(dt: number) {
    const tl = this.tally
    if (!tl || !tl.label.c.visible) return
    tl.t += dt
    const t = tl.t
    const pop = t < 0.12 ? 0.5 + (t / 0.12) * 0.75 : 1 + 0.25 * Math.exp(-(t - 0.12) * 9) * Math.cos((t - 0.12) * 22)
    tl.label.c.scale.set(pop)
    tl.label.c.alpha = t < 1.9 ? 1 : Math.max(0, 1 - (t - 1.9) / 0.5)
    tl.label.c.position.set(me.p[0] * S, me.p[2] * S - 92 - Math.min(12, t * 30))
    if (t > 2.4) tl.label.c.visible = false
  }

  /** An NPC took a snowball: laugh it off, and maybe lob one back at whoever threw it (if that's you). */
  private npcHit(n: NpcEnt, b: Ball, t: number) {
    const dark = this.pal.theme === 'dark'
    n.walking = false
    n.wait = 3
    n.view.gesture('laugh')
    const e = dark ? '😏' : '😂'
    n.view.setEmote(e); n.emoji = e; n.emoteUntil = t + 2.2
    this.npcVoice(n, dark ? 'Heh heh heh…' : 'Ha ha ha!', dark ? 'spooky' : 'happy')
    // lob one back at whoever threw it: me, or a friend I can see (not too often, never at other NPCs)
    const thrower = b.by === this.meName ? 'me' : this.remotes.has(b.by) ? b.by : null
    if (!thrower || Math.random() > 0.55 || t < this.npcThrowAt) return
    this.npcThrowAt = t + 2.5
    this.later.push({
      at: t + 0.8,
      fn: () => {
        const tgt = thrower === 'me' ? (this.meCh ? { x: me.p[0], z: me.p[2] } : null) : this.remotes.get(thrower) ?? null
        if (!this.npcById.has(n.id) || !tgt) return
        let dx = tgt.x - n.x, dz = tgt.z - n.z
        const l = Math.hypot(dx, dz)
        if (l > 11 || l < 0.8) return
        dx /= l; dz /= l
        n.face = dirFrom(dx, dz, n.dir)
        n.view.setDir(n.face); n.dir = n.face
        n.view.gesture('hop')
        const line = pick(THROWBACK[dark ? 'dark' : 'light'])
        n.view.setBubble(line)
        this.npcVoice(n, line, dark ? 'spooky' : 'excited')
        const wob = (Math.random() - 0.5) * 0.12
        const dir: Vec3 = [dx - dz * wob, 0, dz + dx * wob]
        const from: Vec3 = [n.x + dx * 0.6, 1.4, n.z + dz * 0.6]
        this.addBall(`n${nextId()}`, from, dir, Date.now(), false, `npc:${n.id}`)
        sfx.snowball('throw', { at: { x: n.x, z: n.z }, power: 0.65 })
      },
    })
  }

  private updateArrow(room: Room, W: number, H: number, t: number) {
    const day = currentDay(room)
    const show = room.status === 'playing' && room.phase === 'activities' && !!day && !this.photoOn
    if (!show || !day) { this.arrow.visible = false; return }
    const c = ZONE_CENTERS[day.zone]
    const sx = c[0] * S * this.zoom + this.cam.x, sy = c[2] * S * this.zoom + this.cam.y
    const off = sx < 40 || sx > W - 40 || sy < 40 || sy > H - 40
    const far = Math.hypot(c[0] - me.p[0], c[2] - me.p[2]) > 14
    this.arrow.visible = off && far
    if (!this.arrow.visible) return
    const ang = Math.atan2(sy - H / 2, sx - W / 2)
    const m = 46
    const rx = W / 2 - m, ry = H / 2 - m
    const k = Math.min(Math.abs(rx / (Math.cos(ang) || 1e-6)), Math.abs(ry / (Math.sin(ang) || 1e-6)))
    const pulse = Math.sin(t * 4) * 5
    this.arrow.position.set(W / 2 + Math.cos(ang) * (k - pulse), H / 2 + Math.sin(ang) * (k - pulse))
    const tri = this.arrow.getChildByLabel('tri')
    if (tri) tri.rotation = ang + Math.PI / 2
    if (this.arrowText) {
      const want = ZONE_INFO[day.zone].emoji
      if (this.arrowText.text !== want) this.arrowText.text = want
      this.arrowText.position.set(-Math.cos(ang) * 30, -Math.sin(ang) * 30)
    }
  }

  // ------------------------------------------------------------------ photo mode
  /** resting zoom for a viewport height: the plaza plus the nearest stations in view (legacy: the old, closer framing) */
  private baseZoom(H: number) {
    return this.legacy ? Math.max(0.55, Math.min(1.25, H / (33.6 * S))) : Math.max(0.5, Math.min(1.25, H / (33.6 * S)))
  }
  /** + / - keys: one half step of the (snapped) camera zoom */
  private zoomStep(dir: 1 | -1, [lo, hi]: [number, number]) {
    const clamp = (v: number) => Math.max(lo, Math.min(hi, v))
    if (this.legacy) { this.zoomUser = clamp(dir > 0 ? this.zoomUser * 1.15 : this.zoomUser / 1.15); return }
    const base = this.baseZoom(this.app.screen.height)
    const cur = snapZoom(base * this.zoomUser)
    this.zoomUser = clamp((cur + dir * (dir > 0 ? (cur < 1 ? 0.25 : 0.5) : (cur <= 1 ? 0.25 : 0.5))) / base)
  }
  private zoomRange(): [number, number] { return this.photoOn ? [0.4, 3] : [0.55, 2.2] }

  /** Polaroid border insets (screen px): the chin is deep so the shutter UI can sit on it. */
  photoInsets(W = this.app.screen.width, H = this.app.screen.height) {
    const m = Math.round(Math.max(10, Math.min(W, H) * 0.035))
    return { left: m, right: m, top: m, bottom: Math.round(Math.max(64, m * 3.4)) }
  }

  /**
   * Photo mode on/off. Frees the camera (drag / WASD pan, wider zoom), parks the player, hides the
   * in-world labels + guide arrow, and fades in a vignette and a parchment polaroid frame.
   * `freeze` stops the NPCs strolling (they turn to face the camera instead).
   */
  photo(on: boolean, opts?: { freeze?: boolean }) {
    this.photoFreeze = on && opts?.freeze !== false
    if (on === this.photoOn) return
    this.photoOn = on
    this.keys.clear()
    this.target = null
    this.route = []
    this.pending = null
    this.cancelAuto()
    this.vel.x = this.vel.z = 0
    this.photoCam = { x: this.camX, y: this.camY }
    this.L.ui.visible = !on
    if (!on) this.zoomUser = Math.max(0.55, Math.min(2.2, this.zoomUser))
  }

  /**
   * Capture what's inside the polaroid frame as a canvas (device pixels). Renders a fresh frame
   * without the frame overlay and copies the WebGL canvas in the same task (no preserveDrawingBuffer
   * needed). Afterwards everyone in shot reacts to the flash.
   */
  snapshot(): HTMLCanvasElement | null {
    if (!this.inited || this.destroyed || !this.map) return null
    const fr = this.photoFrame
    const wasFrame = fr?.visible ?? false
    if (fr) fr.visible = false
    try {
      this.app.renderer.render(this.app.stage)
      const src = this.app.canvas
      const W = this.app.screen.width, H = this.app.screen.height
      const k = src.width / W
      const ins = this.photoOn ? this.photoInsets(W, H) : { left: 0, right: 0, top: 0, bottom: 0 }
      const sx = Math.round(ins.left * k), sy = Math.round(ins.top * k)
      const sw = Math.max(1, Math.round((W - ins.left - ins.right) * k)), sh = Math.max(1, Math.round((H - ins.top - ins.bottom) * k))
      const out = document.createElement('canvas')
      out.width = sw; out.height = sh
      const ctx = out.getContext('2d')
      if (!ctx) return null
      ctx.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh)
      this.photoFlashReact()
      return out
    } catch {
      return null
    } finally {
      if (fr) fr.visible = wasFrame
    }
  }

  /** Flash! Characters in shot blink at the camera: a hop and a sparkle, NPCs giggle. */
  private photoFlashReact() {
    const t = this.time
    const dark = this.pal.theme === 'dark'
    let n = 0
    for (const npc of this.npcs) {
      if (!npc.view.root.visible || !this.onScreen(npc.x, npc.z) || n > 6) continue
      n++
      this.later.push({
        at: t + 0.15 + Math.random() * 0.35,
        fn: () => {
          if (!this.npcById.has(npc.id)) return
          npc.view.gesture(Math.random() < 0.5 ? 'hop' : 'laugh')
          const e = dark ? pick(['😏', '🦇', '👻', '✨']) : pick(['😄', '✨', '😊', '🤩'])
          npc.view.setEmote(e); npc.emoji = e; npc.emoteUntil = this.time + 2
        },
      })
    }
    if (!this.calm) {
      const p = this.pal
      for (const c of this.walkers) {
        if (!c.view.root.visible) continue
        for (let i = 0; i < 4; i++) this.sparks?.spawn(c.x * S + (Math.random() - 0.5) * 40, c.z * S - 30 - Math.random() * 30, { vy: -30, life: 0.9, s0: 0.35, s1: 0.05, tint: i % 2 ? p.gold : 0xffffff, wob: 14 })
      }
    }
  }

  /** Ease the photo vignette + polaroid frame in / out; redraw the frame on resize. */
  private updatePhoto(dt: number, W: number, H: number) {
    const k = (this.photoK = damp(this.photoK, this.photoOn ? 1 : 0, 7, dt))
    const vig = this.photoVig, fr = this.photoFrame
    if (!vig || !fr) return
    const show = k > 0.01
    vig.visible = fr.visible = show
    if (!show) return
    vig.width = W; vig.height = H
    vig.alpha = 0.55 * k
    fr.alpha = k
    const key = `${W}x${H}|${this.pal.theme}`
    if (key !== this.photoFrameKey) {
      this.photoFrameKey = key
      const ins = this.photoInsets(W, H)
      const paper = this.pal.theme === 'dark' ? 0xe9e0cc : 0xf6eedb
      const iw = W - ins.left - ins.right, ih = H - ins.top - ins.bottom
      fr.clear()
      fr.rect(0, 0, W, H).fill(paper).rect(ins.left, ins.top, iw, ih).cut()
      // paper grain: a few faint fibres along the chin, seeded so it never shimmers
      const rnd = mulberry32(1225)
      for (let i = 0; i < 70; i++) {
        const x = rnd() * W, y = H - ins.bottom + 6 + rnd() * (ins.bottom - 12)
        fr.moveTo(x, y).lineTo(x + 6 + rnd() * 18, y + (rnd() - 0.5) * 3).stroke({ width: 1, color: 0x8a6a3a, alpha: 0.06 + rnd() * 0.06 })
      }
      // photo-edge shadow + hairline
      fr.rect(ins.left - 1, ins.top - 1, iw + 2, ih + 2).stroke({ width: 2, color: 0x3a2410, alpha: 0.35 })
      fr.rect(ins.left + 3, ins.top + 3, iw - 6, ih - 6).stroke({ width: 1, color: 0xffffff, alpha: 0.18 })
      // viewfinder corners
      const c = Math.min(28, iw * 0.05), o = 14
      for (const [x, y, sx, sy] of [[ins.left + o, ins.top + o, 1, 1], [W - ins.right - o, ins.top + o, -1, 1], [ins.left + o, H - ins.bottom - o, 1, -1], [W - ins.right - o, H - ins.bottom - o, -1, -1]] as const) {
        fr.moveTo(x, y + sy * c).lineTo(x, y).lineTo(x + sx * c, y).stroke({ width: 2.5, color: 0xffffff, alpha: 0.7, cap: 'round' })
      }
    }
  }

  // ------------------------------------------------------------------ teardown
  destroy() {
    if (this.destroyed) return
    this.destroyed = true
    this.unmaskFx.stop()
    this.building = null
    this.fireReady()
    for (const c of this.cleanup) c()
    this.cleanup = []
    if (registry.list.length) registry.list = []
    if (useGame.getState().nearby) useGame.setState({ nearby: null })
    if (!this.inited) return
    try {
      this.app.ticker.stop()
      this.teardownScene()
      this.app.destroy({ removeView: true }, { children: true })
    } catch { /* already gone (HMR) */ }
  }
}
