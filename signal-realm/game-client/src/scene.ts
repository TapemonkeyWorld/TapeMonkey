// Install Pixi's static shader sync helpers so the site can keep script-src 'self'.
import 'pixi.js/unsafe-eval'
import { Application, Container, Sprite, Texture, RendererType } from 'pixi.js'
import { StageLens } from './lens'
import {
  clamp,
  cityMap,
  distance,
  STATIONS,
  RADIUS,
  PLOTS,
  type Point,
  type BattleEvent,
  type Frame,
  type Landmark,
  type Entity,
  type Station,
} from '../../shared/world'
import { catalog } from '../../shared/catalog'
import { renderParcel } from './plot'
import type { View } from '../../shared/model'
import { plate, palettes, tau } from './art'
import {
  preloadFigures,
  medal,
  metal,
  lightning,
  contact,
  pedestal,
  gild,
  glint,
  runningLight,
} from './figures'
import { Wardrobe } from './wardrobe'
import { welcomeTreasure, preloadArchitecture, scenery, radarSprite } from './architecture'
import { vista, loadVista, spindrift, Escort } from './vista'
import { aperture, membrane, vapour, flare, shockwave, Dolly } from './cinematography'
import { drawTerrain, preloadTerrain } from './terrain'
import { Slides, hologram, lightLeak, vignette, glimmer, chest } from './showcase'
import { voice, stationName, phrases } from './lexicon'
import { Impact, eventColor, projection, mix, activeEntity, skew } from './motion'
import type { WebGLRenderer } from 'pixi.js'
import { FrameTrack } from './track'
import { eventsSince } from './cues'
import { Stage, span, foot as boot } from './stage'
import { Ensemble, actorKey, ease, hitDelay, contact as strokeAt } from './choreography'
import { audio } from './audio'

export interface RenderState {
  frame: Frame | null
  data: View | null
  en: boolean
  shake: number
  reduce: boolean
  zoom: number
  cleanFrame?: boolean
  destination?: Point
  freezeUntil?: number
  egg?: { id: string; time: number }
}

/** Pool all sprite slots. Textures are immutable, shared and owned by this instance. */
class Layer {
  root = new Container()
  slots: Sprite[] = []
  count = 0
  visibility = 1
  place(
    texture: Texture,
    x: number,
    y: number,
    w: number,
    h: number,
    alpha = 1,
    rotation = 0,
    tint = '#ffffff',
    anchor = 0.5,
  ) {
    let obj = this.slots[this.count]
    if (!obj) {
      obj = new Sprite(texture)
      this.slots.push(obj)
      this.root.addChild(obj)
    }
    this.count++
    obj.visible = true
    obj.blendMode = 'normal'
    if (obj.skew.x || obj.skew.y) obj.skew.set(0)
    obj.texture = texture
    obj.position.set(x, y)
    obj.anchor.set(0.5, anchor)
    obj.scale.set(w / texture.width, h / texture.height)
    obj.rotation = rotation
    obj.tint = tint
    obj.alpha = clamp(alpha * this.visibility, 0, 1)
    return obj
  }
  finish() {
    for (let i = this.count; i < this.slots.length && this.slots[i].visible; i++) {
      this.slots[i].visible = false
      this.slots[i].texture = Texture.EMPTY
    }
    this.count = 0
  }
}

type FX = {
  ev: BattleEvent
  lane: number
  start: number
  end: number
  from?: Point
  launched?: Point
  fired?: boolean
  victimHp?: number
}
type Target = Point & { w: number; h: number; station: Station }
const white = '#ffffff'
const lime = '#b8ff2c'
const ink = '#211831'
const gold = '#ffd16a'
const emptyCity = cityMap()

const typeface = '600 24px "Segoe UI","Microsoft YaHei",sans-serif'
const clean = (text: string) => text.replace(/\s*(?:[·•|/-]|\[)\s*AI\]?\s*$/i, '')
let ruler: CanvasRenderingContext2D | undefined
function buildLabel(text: string, color: string, pill: boolean) {
  ruler ??= plate(1, 1).c
  ruler.font = typeface
  const w = Math.min(450, Math.ceil(ruler.measureText(text).width) + (pill ? 44 : 22))
  const { c, canvas, rect, path } = plate(w, 46, 1.5)
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.font = typeface
  if (pill) {
    const tint = c.createLinearGradient(0, 0, w, 0)
    tint.addColorStop(0, '#09182400')
    tint.addColorStop(0.19, '#0a23379e')
    tint.addColorStop(0.5, '#092235d6')
    tint.addColorStop(0.81, '#0a23379e')
    tint.addColorStop(1, '#09182400')
    rect(0, 3, w, 40, 5, tint)
    path(color + '84', 1.2, w * 0.27, 43, w * 0.73, 43)
  }
  c.lineWidth = pill ? 2 : 2.8
  c.strokeStyle = '#19212d97'
  c.shadowColor = '#101922'
  c.shadowBlur = pill ? 4 : 6
  c.shadowOffsetY = 2
  c.strokeText(text, w / 2, 23.5, w - 15)
  c.shadowBlur = 0
  c.shadowOffsetY = 0
  c.fillStyle = color
  c.fillText(text, w / 2, 23.5, w - 15)
  return canvas
}
type Rect = { x: number; y: number; w: number; h: number }
type Caption = Rect & { priority: number; shift: number; draw: (y: number) => void }
function overlaps(a: Rect, b: Rect, dy = 0) {
  return Math.abs(a.x - b.x) * 2 < a.w + b.w + 3 && Math.abs(a.y + dy - b.y) * 2 < a.h + b.h + 3
}
function settle(
  captions: Caption[],
  reserved: Rect[],
  scenery: Rect[],
  allowed: (rect: Rect, dy: number) => boolean,
) {
  captions.sort((a, b) => b.priority - a.priority)
  const drawn: Rect[] = []
  for (const tag of captions) {
    for (let j = 0; j <= tag.shift; j++) {
      const dy = -j * (tag.h + 2)
      if (
        !allowed(tag, dy) ||
        drawn.some((r) => overlaps(tag, r, dy)) ||
        (tag.priority < 88 && reserved.some((r) => overlaps(tag, r, dy))) ||
        (tag.priority < 60 && scenery.some((r) => overlaps(tag, r, dy)))
      )
        continue
      tag.y += dy
      tag.draw(tag.y)
      drawn.push(tag)
      break
    }
  }
}

function ringSprite(dashed: boolean) {
  const { canvas, c, oval } = plate(256, 256)
  if (dashed) c.setLineDash([36, 10, 3, 12])
  oval(128, 128, 123, 123, '#00000000', '#ffffff', dashed ? 7 : 3)
  return canvas
}
function dotSprite() {
  const { canvas, oval } = plate(32, 32)
  oval(16, 16, 15, 15, '#ffffff')
  return canvas
}
function beamSprite() {
  const { canvas, c, rect, grad } = plate(96, 192)
  rect(0, 0, 96, 192, 0, grad(0, 192, '#ffffff00', '#ffffff37', '#ffffff85', '#ffffffba', '#ffffff00'))
  const softness = c.createLinearGradient(0, 0, 96, 0)
  ;['00', '0b', '39', '71', 'ef', '71', '39', '0b', '00'].forEach((alpha, i) =>
    softness.addColorStop(i / 8, '#ffffff' + alpha),
  )
  c.globalCompositeOperation = 'destination-in'
  rect(0, 0, 96, 192, 0, softness)
  return canvas
}
function haloSprite() {
  const { canvas, glow } = plate(144, 144)
  glow(72, 72, 72, '#ffffff')
  return canvas
}
export async function mountScene(parent: HTMLDivElement, read: () => RenderState) {
  const app = new Application()
  const [figures] = await Promise.all([
    preloadFigures(),
    preloadArchitecture(),
    preloadTerrain(),
    loadVista(),
    app.init({
      resizeTo: parent,
      background: '#211932',
      antialias: false,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio, 1.6),
      preference: 'webgl',
      powerPreference: 'high-performance',
    }),
  ])
  const slides = new Slides()
  const wardrobe = new Wardrobe(figures)
  let cursor: Point | undefined
  const move = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return
    const rect = parent.getBoundingClientRect()
    cursor = { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }
  const leave = () => {
    cursor = undefined
  }
  parent.addEventListener('pointermove', move)
  parent.addEventListener('pointerleave', leave)
  app.canvas.setAttribute('aria-hidden', 'true')
  app.canvas.dataset.backend = app.renderer.name
  app.canvas.dataset.frames = '0'
  parent.appendChild(app.canvas)
  const floor = new Layer(),
    body = new Layer(),
    fx = new Layer(),
    bloom = new Layer(),
    labels = new Layer(),
    sky = new Layer()
  const world = new Container()
  const lens = new StageLens(app.renderer.type === RendererType.WEBGL)
  world.addChild(floor.root, body.root, fx.root, sky.root, bloom.root)
  if (lens.filter) {
    world.filters = [lens.filter]
    world.filterArea = app.screen
  }
  app.stage.addChild(world, labels.root)
  const textures = new Map<string, { tex: Texture; used: number }>()
  const sceneryBounds = new WeakMap<Texture, 'tree' | 'lamp' | 'arrow'>()
  let tick = 0
  const texture = (id: string, create: () => HTMLCanvasElement) => {
    let cached = textures.get(id)
    if (!cached) {
      cached = { tex: Texture.from(create(), true), used: tick }
      textures.set(id, cached)
      if (id.startsWith('fig-crown:')) sceneryBounds.set(cached.tex, 'tree')
      if (id === 'brass-lantern') sceneryBounds.set(cached.tex, 'lamp')
      if (id === 'aqua-arrow') sceneryBounds.set(cached.tex, 'arrow')
    }
    cached.used = tick
    return cached.tex
  }
  const solid = Texture.WHITE,
    ring = texture('ring', () => ringSprite(false)),
    dash = texture('dash', () => ringSprite(true))
  const halo = texture('halo', haloSprite),
    beam = texture('beam', beamSprite),
    dot = texture('dot', dotSprite)
  // These compositor primitives are captured once, so the ordinary texture
  // lookup clock would never mark them as used after initialisation.
  const ao = texture('contact', contact),
    star = texture('glimmer', glimmer)
  const pinned = new Set([ring, dash, halo, beam, dot, ao, star])
  const glow = (
    x: number,
    y: number,
    w: number,
    h: number,
    color: string,
    alpha: number,
    tex: Texture = halo,
    rotation = 0,
  ) => {
    if (alpha >= 0.013) bloom.place(tex, x, y, w, h, alpha, rotation, color).blendMode = 'add'
  }
  const castShadow = (
    { key, figure }: ReturnType<Wardrobe['resolve']>,
    x: number,
    y: number,
    r: number,
    opacity = 1,
  ) => {
    floor.place(
      texture('shadow:' + key, () => figure.shadow),
      x + r * 0.325,
      y + r * 0.18,
      r * 1.95,
      r * 0.845,
      0.31 * opacity,
      0,
      ink,
    )
    floor.place(ao, x + r * 0.02, y + r * 0.012, r * 0.86, r * 0.28, 0.9 * opacity)
  }
  const portrait = ({ key, figure }: ReturnType<Wardrobe['resolve']>) =>
    texture('figure:' + key, () => figure.source)
  const troupe = new Ensemble()
  const track = new FrameTrack()
  const stage =
    app.renderer.type === RendererType.WEBGL ? new Stage(app.renderer as WebGLRenderer) : undefined
  const fading = new Map<string, { actor: Entity; when: number }>()
  const pointers = new Map<string, Point>()
  const names = new Map<string, number>()
  const impact = new Impact()
  const dolly = new Dolly()
  const escorts = [new Escort(), new Escort()]
  const arrivals = new Map<string, number>()
  let rig: Point | undefined,
    zSmooth = 0
  let projectionNow = projection({ x: 0, y: 0 }, 1, 1, 1)
  let last: Frame | null = null
  let elapsed = 0
  let lensPush = 0
  let sparks: FX[] = []
  let hitLane = 1
  let targets: Target[] = []
  let speech: { key: string; text: string; until: number } | undefined
  let previousEgg = 0
  const trails = new Map<string, Point[]>()
  function reset(frame: Frame | null) {
    last = null
    trails.clear()
    troupe.cast.clear()
    track.reset()
    dolly.clear()
    fading.clear()
    lensPush = 0
    impact.trauma = 0
    impact.until = 0
    names.clear()
    arrivals.clear()
    escorts.forEach((escort) => escort.clear())
    rig = undefined
    zSmooth = 0
    sparks = []
    speech = undefined
  }
  function frameLoop() {
    const current = read()
    const { frame, data, en, shake, reduce } = current
    labels.root.visible = !current.cleanFrame
    const t = phrases(en)
    const real = performance.now()
    const w = app.screen.width,
      h = app.screen.height
    if (!w || !h) return
    const dt = Math.min(app.ticker.deltaMS, 90)
    const pace = reduce ? 1 : (current.freezeUntil ?? 0) > real ? 0.19 : real < impact.until ? 0.65 : 1
    elapsed += dt * pace
    const now = elapsed
    pointers.clear()
    const city = !frame || frame.zone === 'city'
    const zone = frame?.zone ?? 'city'
    audio.combat = !city
    const hero = frame && activeEntity(frame)
    if (frame?.zone !== last?.zone || last?.self !== frame?.self) reset(frame)
    if (frame && last !== frame) {
      const prev = last
      last = frame
      track.push(frame)
      const events = eventsSince(frame, prev)
      troupe.cue(events === frame.events ? frame : { ...frame, events }, now)
      for (const e of frame.entities) {
        if (e.nemesis) audio.play('heart')
        if (e.channel) audio.play('charge')
        const history = trails.get(e.id) ?? []
        history.unshift({ x: e.x, y: e.y })
        history.length = Math.min(history.length, 6)
        trails.set(e.id, history)
      }
      const visible = new Set(frame.entities.map((e) => e.id))
      for (const id of trails.keys())
        if (!visible.has(id)) {
          trails.delete(id)
          names.delete(id)
          arrivals.delete(id)
        }
      for (const event of events) {
        const { kind, source, target, amount, crit } = event
        if (hero && distance(hero, event) > 37 && kind !== 'pulse') continue
        const involved = source === frame.self || target === frame.self
        const actor = frame.entities.find((e) => e.id === source),
          victim = frame.entities.find((e) => e.id === target)
        if (amount) hitLane = -hitLane
        const delay =
          kind === 'hit' || kind === 'shield'
            ? hitDelay(event)
            : kind === 'skill' && event.skill
              ? (event.skill === 'attack' ? hitDelay(event) : strokeAt[event.skill]) * 0.76
              : 0
        const start = now + delay
        sparks.push({
          lane: hitLane,
          ev: event,
          start,
          end:
            start +
            (kind === 'kill' || kind === 'drop'
              ? 1250
              : kind === 'pulse'
                ? 1500
                : kind === 'skill' && event.skill === 'attack'
                  ? 300
                  : 780),
          from: event.slot != null ? actor?.sides[event.slot] : actor,
          victimHp: victim?.maxHp,
        })
        if (kind === 'kill' && target && !victim) {
          const stopped = prev?.entities.find((e) => e.id === target)
          if (stopped) {
            const when = now + hitDelay(events.find((e) => e.kind === 'hit' && e.target === target) ?? event)
            fading.set(target, { actor: stopped, when })
          }
        }
        if (kind === 'loot' && involved) audio.play('pickup')
        else if (kind === 'skill' && source === frame.self && event.skill !== 'attack') audio.play('skill')
        if (source === frame.self && hero && (kind === 'kill' || (kind === 'skill' && event.skill === 'r')))
          speech = { key: hero.id, text: voice(hero.family, kind === 'kill', en), until: now + 1500 }
      }
      if (sparks.length > 95) sparks = sparks.slice(-95)
    }
    tick++
    if (tick % 300 === 0) {
      for (const [id, v] of textures)
        if (!pinned.has(v.tex) && v.used < tick - 600) {
          v.tex.destroy(true)
          textures.delete(id)
        }
    }
    track.advance(dt * pace)
    const time = now * 0.001,
      clock = reduce ? 0 : time
    const locations = new Map<string, Point>()
    for (const e of frame?.entities ?? []) locations.set(e.id, troupe.at(e.id).position(track.point(e), now))
    const follow = hero ? locations.get(hero.id)! : { x: 0, y: 0 }
    const easing = reduce ? 1 : 1 - Math.exp(-dt / (city ? 91 : 53))
    rig = !rig || distance(rig, follow) > 6 ? follow : mix(rig, follow, easing)
    const drift = dolly.frame(follow, dt, reduce)
    const camera = { x: rig.x + drift.x, y: rig.y + drift.y }
    const offset = impact.offset(real, dt, reduce ? 0 : shake)
    const focalHeight = (city ? 0.675 : 0.631) + 0.055 * (current.zoom - 1)
    const night = (1 - Math.cos((Date.now() * tau) / 360000)) * 0.5
    lens.update(w, h, zone, focalHeight, clock, night)
    const pointer = cursor ? lens.ground(cursor) : undefined
    const scale =
      clamp(Math.min(Math.max(w / 34, h / 25), h / 16), 18, 74) * current.zoom * (city ? 1.13 : 1.08)
    if (!zSmooth || reduce || Math.abs(zSmooth - scale) > scale * 0.44) zSmooth = scale
    else zSmooth += (scale - zSmooth) * (1 - Math.exp(-dt / 185))
    const lead = hero && troupe.at(hero.id)
    const push =
      !lead || reduce
        ? 0
        : lead.action === 'r'
          ? 0.16 * (lead.charge + lead.release)
          : lead.action === 'attack'
            ? 0.019 * lead.stroke
            : lead.action === 'e'
              ? 0.054 * lead.release
              : lead.action === 'q'
                ? 0.045 * lead.release
                : 0
    lensPush += (push - lensPush) * (1 - Math.exp(-dt / (push > lensPush ? 64 : 182)))
    const z = zSmooth * (1 + lensPush)
    const pr = projection(camera, w + offset.x * 2, (h * focalHeight + offset.y) / 0.53, z)
    projectionNow = pr
    const { x0, y0, screen } = pr
    lens.world(x0, y0, z)
    const onGlass = (r: Rect) => {
      const p = lens.screen(r.x, r.y)
      const corner = lens.screen(r.x + r.w * 0.5, r.y + r.h * 0.5)
      return {
        x: p.x,
        y: p.y,
        w: Math.max(r.w, 2 * (corner.x - p.x)),
        h: Math.max(r.h, 2 * (corner.y - p.y)),
      }
    }
    const pal = palettes[zone]
    const viewScale = clamp(z / 45, 0.77, 1.09)
    const captions: Caption[] = []
    const occupied: Rect[] = []
    const obstacles: Rect[] = []
    // Keep complete labels, including their pill and HP outline, inside the
    // canvas. Use logical pixels so HiDPI and ordinary displays agree.
    const small = h < 590 || w < 820
    const allowed = (rect: Rect, dy = 0) => {
      const left = rect.x - rect.w * 0.5 - 3,
        right = rect.x + rect.w * 0.5 + 3
      const top = rect.y + dy - rect.h * 0.5 - 3,
        bottom = rect.y + dy + rect.h * 0.5 + 3
      if (left < 0 || right > w || top < 0 || bottom > h) return false
      if (!small && left < (city ? 94 : 143) && bottom > h * 0.5 - 148 && top < h * 0.5 + 148) return false
      if (!small && ((right > w - 295 && bottom > h - 153) || (left < 342 && bottom > h - 180))) return false
      if (right > w - (small ? 114 : 178) && top < (small ? 146 : 202)) return false
      if (left < (small ? 171 : 292) && top < (small ? 76 : 96)) return false
      if (
        top < (small ? 72 : city ? 84 : 104) &&
        left < w * 0.5 + (small ? 158 : 315) &&
        right > w * 0.5 - (small ? 158 : 315)
      )
        return false
      if (
        bottom > h - (small ? 52 : 94) &&
        left < w * 0.5 + (small ? 195 : 350) &&
        right > w * 0.5 - (small ? 195 : 350)
      )
        return false
      return true
    }
    const label = (
      text: string,
      x: number,
      y: number,
      color = white,
      size = 13,
      pill = false,
      opacity = 1,
      priority = 0,
      riseSlots = 0,
    ) => {
      if (!opacity || y < -36 || y > h + 36) return
      const projected = lens.screen(x, y)
      x = projected.x
      y = projected.y
      text = clean(text)
      const tex = texture('label:' + text + color + pill, () => buildLabel(text, color, pill))
      const height = (size * viewScale * 46) / 24
      const width = (tex.width * height) / tex.height
      const draw = (yy: number) => {
        labels.place(tex, Math.round(x), Math.round(yy), width, height, opacity)
      }
      if (priority === 0) {
        if (allowed({ x, y, w: width, h: height })) draw(y)
      } else
        captions.push({
          x,
          y,
          w: width,
          h: riseSlots ? height * 0.68 : height,
          priority,
          shift: riseSlots,
          draw,
        })
    }
    const pointGlow = (layer: Layer, x: number, y: number, r: number, color: string, opacity = 1) =>
      (layer.place(halo, x, y, r * 2, r * 2, opacity, 0, color).blendMode = 'add')
    const onScreen = (x: number, y: number, r: number) => x >= -r && x <= w + r && y >= -r * 0.4 && y <= h + r
    const sorted: { y: number; draw: () => void; actor?: boolean }[] = []
    drawTerrain({ floor, body, texture, sorted, zone, x0, y0, w, h, z, clock, camera, en })
    if (city && onScreen(x0, y0, z * 15)) {
      const wire = texture('electrum', runningLight)
      const s = Math.sin(clock * 0.224),
        c = Math.cos(clock * 0.224),
        size = z / 64
      const current = floor.place(wire, x0, y0, wire.width * size, wire.height * size, 0.98)
      current.skew.set(Math.atan2(-s, c * skew), Math.atan2(s * skew, c))
      current.scale.set(size * Math.hypot(c, s * skew), size * Math.hypot(s, c * skew))
    }
    const haze = texture('breath', vapour)
    // Fixed strata in world space with a much slower, elevated second plane.
    const hotZone = zone === 'red' || zone === 'black'
    if (city || hotZone || zone === 'green' || zone === 'yellow') {
      const horizon = texture('distance:' + (city ? 'city' : hotZone ? 'rift' : 'vale'), () =>
        vista(city, hotZone),
      )
      const breadth = Math.max(w * 1.147, h * 1.83)
      const span = h * (city ? 0.412 : hotZone ? 0.371 : 0.365)
      const parallax = Math.tanh(camera.x / 34) * w * 0.069
      const mistY = (0.007 + Math.tanh(camera.y / 35) * 0.007) * h
      const lateral = w * 0.5 - parallax + Math.min((breadth - w) * 0.385, Math.max(0, h - w) * 0.41)
      floor.place(horizon, lateral, -mistY, breadth, span, city ? 0.996 : 0.952, 0, white, 0)
      const sun = lateral - breadth * 0.196
      floor.place(
        halo,
        sun,
        span * (city ? 0.379 : 0.239) - mistY,
        h * 0.56,
        h * 0.32,
        0.23,
        0,
        hotZone ? '#ff4716' : '#ffc26a',
      ).blendMode = 'add'
      // Backlit vapour drifts between the near terrace and distant ridges.
      const fog = texture('spindrift', spindrift)
      for (let i = 0; i < 5; i++) {
        const drift = Math.sin(clock * (0.064 + i * 0.003) + i * 7.1)
        const px = w * (0.035 + i * 0.237 + drift * 0.07) - parallax * 1.4
        const py = span * (0.648 + 0.066 * Math.sin(i * 3.74 + clock * 0.11)) - mistY
        const c = hotZone ? (i < 2 ? '#de7241' : '#647699') : i < 2 ? '#ffd389' : '#b1d3df'
        floor.place(fog, px, py, breadth * 0.54, span * 0.71, hotZone ? 0.24 : 0.31, 0.041 * drift, c)
      }
      if (city && !reduce) {
        // A small flock at three different depths gives the citadel scale.
        for (let j = 0; j < 6; j++) {
          const time = clock * 0.024
          const u = ((time + 0.465 + j * 0.016) % 1.18) - 0.09
          const flap = Math.sin(time * 346 + j * 0.72)
          const x = w * u - parallax * 1.13
          const y = span * (0.313 + Math.sin(j * 4.2 + 0.4) * 0.053 + 0.088 * Math.cos(u * 9.6)) - mistY
          const size = h * (0.0026 + 0.00056 * (j % 4))
          for (const side of [-1, 1]) {
            const turn = 0.15 + flap * 0.54
            floor.place(
              beam,
              x + side * size * 0.36,
              y - size * turn * 0.5,
              size * 1.61,
              size * 0.45,
              0.84,
              -side * turn,
              '#12212d',
            )
          }
        }
      }
    }
    for (let i = 0; i < 7; i++) {
      const m = i * 2.4
      const sx =
        w * (0.5 + Math.cos(m) * 0.49) - z * camera.x * 0.089 + z * 1.92 * Math.sin(clock * 0.128 + m)
      const sy = h * (0.44 + 0.405 * Math.sin(m)) - z * camera.y * 0.041
      const cx = ((sx + w * 3.0) % (w * 1.4)) - w * 0.2
      const cy = ((sy + h * 2.6) % (h * 1.2)) - h * 0.2
      const far = 1 - ease(cy / (0.47 * h))
      const soft = far * 0.24 + 0.043
      const tint = city
        ? cx < w * 0.41
          ? '#ffd393'
          : '#6ea7bd'
        : hotZone
          ? i % 2
            ? '#bf6044'
            : '#6889af'
          : '#a5dabd'
      const layer = sky.place(
        haze,
        cx,
        cy,
        w * 0.84,
        h * (0.28 + 0.13 * far),
        soft * (0.93 + 0.22 * Math.cos(clock * 0.19 + m)),
        0.11 * Math.sin(m),
        tint,
      )
      if (hotZone || far < 0.1) layer.blendMode = 'add'
    }
    const radius = frame?.radius ?? RADIUS.city
    const storm = frame?.storm || radius
    const breach = storm < radius
    lens.perimeter(storm, breach)
    if (breach || Math.hypot(camera.x, camera.y) > radius - 22) {
      const s = storm * z
      // The old scaled sprite was several metres thick on a large map.
      // Position each marker on the exact playable circle.
      const n = Math.ceil((tau * storm) / 1.65)
      const edgeTint = breach ? '#ff7459' : city ? '#b3f5ff' : hotZone ? '#ffbc73' : '#6affc1'
      for (let i = 0; i < n; i++) {
        const a = (i * tau) / n
        const x = x0 + Math.sin(a) * s,
          y = y0 + Math.cos(a) * s * skew
        if (!onScreen(x, y, z * 2) || y < h * 0.18) continue
        const fade = ease((y / h - 0.18) / 0.136)
        const pulse = 0.56 + 0.36 * Math.cos(clock * 2.2 + i)
        const lift = breach ? 2.8 : 1.17
        floor.place(beam, x, y, z * 1.32, z * lift, fade * 0.19 * pulse, 0, edgeTint, 1).blendMode = 'add'
        floor.place(halo, x, y, z * 0.46, z * 0.18, fade * 0.59, 0, edgeTint).blendMode = 'add'
        const t = (i * 0.37 + 0.39 * clock) % 1
        floor.place(dot, x, y - t * z * lift, 2.6, 4.6, fade * Math.sin(t * Math.PI), 0, edgeTint)
        if (!lens.filter) {
          const dx = (Math.sin(a + tau / n) - Math.sin(a)) * s,
            dy = (Math.cos(a + tau / n) - Math.cos(a)) * s * skew
          floor.place(
            solid,
            x + dx * 0.5,
            y + dy * 0.5,
            Math.hypot(dx, dy) + 1,
            2,
            fade * 0.83,
            Math.atan2(dy, dx),
            edgeTint,
          )
        }
      }
      if (Math.hypot(follow.x, follow.y) > storm)
        sky.place(solid, w * 0.5, h * 0.5, w, h, 0.23 + 0.05 * Math.cos(clock * 4), 0, '#ff3188')
    }

    const objects = frame?.objects ?? emptyCity
    targets = []
    const swirl = (x: number, y: number, size: number, color: string, count = 17) => {
      for (let i = 0; i < count; i++) {
        const a = i * 2.4 + clock * 1.7,
          r = size * (1 - ((i / count + clock * 0.42) % 1))
        fx.place(dot, x + Math.cos(a) * r, y + Math.sin(a) * r, 2 + (i % 4), 2 + (i % 4), 0.86, 0, color)
      }
    }
    const motes = (x: number, y: number, size: number, color: string, count = 12) => {
      for (let i = 0; i < count; i++) {
        const p = (clock * 0.44 + i / count) % 1
        fx.place(
          solid,
          x + Math.cos(i * 7 + clock * 1.5) * size * 0.42,
          y - size * p,
          1 + (i % 4),
          1 + (i % 4),
          Math.sin(p * Math.PI),
          0.79,
          color,
        )
      }
    }
    function landmark(obj: Landmark) {
      const { x, y } = screen(obj),
        kind = obj.kind
      if (!onScreen(x, y, z * 8) || obj.active === false) return
      const index = obj.station
        ? STATIONS.indexOf(obj.station)
        : kind === 'rock' && (zone === 'red' || zone === 'black')
          ? Number(obj.id.split('-')[1]) % 4
          : 0
      const width =
        z *
        {
          station: 6.2,
          statue: 3.28,
          ore: 2.25,
          rock: obj.radius * 2.5,
          drop: obj.id === 'welcome-chest' ? 2.3 : 1.42,
          gate: 5.2,
          tower: 4.8,
          throne: 6,
          airdrop: 3.4,
        }[kind]
      const hot = kind === 'station' || kind === 'statue'
      const overlapX = Math.abs(follow.x - obj.x) * z
      const overlapY = (obj.y - follow.y) * z * skew
      const occluded = Boolean(
        hero &&
        obj.y > follow.y + (city ? 0 : 1.12) &&
        overlapY < width * (hot ? 0.83 : kind === 'gate' ? 0.78 : 0.68) &&
        overlapX < width * (hot ? 0.39 : kind === 'gate' ? 0.42 : 0.317) + z * 0.32,
      )
      const near = Boolean(hero && distance(hero, obj) < obj.radius + 2.43)
      const hover =
        !!pointer &&
        Math.abs(pointer.x - x) < width * 0.43 &&
        Math.abs(pointer.y - y + width * 0.29) < width * 0.48
      const fade =
        (occluded ? (hot ? 0.22 : 0.42) : 1) * (near || hover ? 1 : 0.45 + 0.55 * ease(y / (h * 0.33)))
      const color =
        kind === 'gate'
          ? '#84facb'
          : kind === 'statue'
            ? gold
            : kind === 'airdrop'
              ? '#ffd049'
              : kind === 'ore'
                ? '#7fffff'
                : hot
                  ? index === 0
                    ? lime
                    : cream
                  : pal[5]
      if (hot) {
        obstacles.push({
          x,
          y: y - width * (kind === 'statue' ? 0.47 : 0.32),
          w: width * (kind === 'statue' ? 0.81 : 0.77),
          h: width * (kind === 'statue' ? 1.3 : 0.81),
        })
        targets.push({
          x,
          y: y - width * (kind === 'statue' ? 0.48 : 0.29),
          w: width * 0.86,
          h: width * (kind === 'statue' ? 1.42 : 0.91),
          station: obj.station ?? 'honor',
        })
        if (kind === 'statue')
          floor.place(ao, x + width * 0.29, y + width * 0.144, width * 1.31, width * 0.54, 0.68 * fade, 0.24)
        floor.place(ao, x + width * 0.11, y + width * 0.035, width, width * 0.33, 0.42 * fade, 0.09)
      }
      if (
        (!current.cleanFrame && kind === 'gate') ||
        kind === 'tower' ||
        kind === 'throne' ||
        kind === 'airdrop' ||
        (near && hot)
      ) {
        const r = obj.radius * 2.1 * z
        floor.place(dot, x, y, r, r * skew, hot ? 0.043 : 0.088, 0, color)
        floor.place(
          hot ? ring : dash,
          x,
          y,
          r,
          r * skew,
          hot ? 0.34 : kind === 'gate' ? 0.32 : 0.52,
          0,
          color,
        )
      }
      if (kind !== 'statue') {
        const welcome = obj.id === 'welcome-chest'
        const main = welcome
          ? texture('welcome', () => welcomeTreasure(chest))
          : texture(kind + zone + index, () => scenery(kind, zone, index))
        body.place(
          main,
          x,
          y,
          width,
          (width * main.height) / main.width,
          fade,
          0,
          kind === 'rock' && zone === 'black'
            ? '#8683a2'
            : kind === 'rock' && hotZone
              ? '#d7deeb'
              : kind === 'station'
                ? '#e1e8ec'
                : white,
          welcome ? 0.9 : 261 / 320,
        )
        if (kind === 'rock' && hotZone) {
          floor.place(ao, x + width * 0.24, y + width * 0.09, width * 1.39, width * 0.59, fade * 0.76, 0.29)
          const drift = clock * 0.31 + index * 1.57
          body.place(
            haze,
            x + width * 0.38,
            y - width * (0.28 + 0.14 * Math.sin(drift)),
            width * 1.85,
            width * 0.71,
            0.27 * fade,
            -0.69,
            '#888da1',
          )
          body.place(
            halo,
            x,
            y + width * 0.093,
            width * 1.27,
            width * 0.29,
            fade * 0.36,
            0,
            '#ff5b18',
          ).blendMode = 'add'
          if (!reduce)
            for (let i = 0; i < 10; i++) {
              const p = (clock * (0.32 + (i % 3) * 0.11) + i * 0.618 + index * 0.248) % 1
              const px = x + width * ((i % 7) / 9 - 0.38 + 0.2 * p + 0.027 * Math.sin(i + p * 7))
              const py = y + width * (0.13 - 0.72 * p)
              const r = width * (0.013 + 0.01 * (i % 3))
              glow(px, py, r, r * 1.4, '#ff8245', 0.84 * (1 - p))
              fx.place(dot, px, py, r * 0.176, r * 0.378, (1 - p) * 0.84, 0.46, '#ffce82')
            }
        }
        if (welcome) {
          floor.place(ao, x, y, width, width * 0.32, 0.72)
          floor.place(beam, x, y, width * 1.6, width * 2.4, 0.65, 0, gold, 1).blendMode = 'add'
          motes(x, y, width * 1.67, gold, 19)
          glow(x, y - width * 0.39, width * 1.38, width, gold, 0.15)
          glow(x, y - width * 0.39, width * 1.1, width * 0.14, cream, 0.37)
          label(t('序章宝箱', 'Welcome chest'), x, y - width * 0.91, gold, 15, true, 1, 84)
        }
      }
      const breathing = 0.75 + Math.sin(clock * 2 + index) * 0.21
      if (kind === 'station' && obj.station) {
        if (obj.station === 'forge' || obj.station === 'tower') {
          // Rotate in the roof plane, preserving its projected ellipse.
          const forge = obj.station === 'forge'
          const rx = x - width * (forge ? 0.205 : 0.148)
          const ry = y - width * (forge ? 0.635 : 0.507)
          const d = width * (forge ? 0.21 : 0.236)
          if (allowed({ x: rx, y: ry, w: d, h: d * 0.63 }) && fade > 0.9) {
            const tex = texture('roof-radar', radarSprite)
            const angle = clock * (forge ? 0.83 : -0.69) + index
            const s = Math.sin(angle),
              c = Math.cos(angle),
              q = 0.61
            const sweep = body.place(tex, rx, ry, d, d, 0.59)
            sweep.skew.set(Math.atan2(-s, c * q), Math.atan2(s * q, c))
            sweep.scale.set((d / tex.width) * Math.hypot(c, s * q), (d / tex.height) * Math.hypot(s, c * q))
            sweep.blendMode = 'add'
            body.place(halo, rx, ry, d * 1.34, d * 0.84, 0.29, 0, '#6cfff5').blendMode = 'add'
            body.place(dot, rx, ry, d * 0.062, d * 0.062, 0.97, 0, white)
          }
        }
        if ((near || hover) && !occluded) {
          label(
            (near ? 'F   ' : '') + stationName(obj.station, en),
            x,
            y + width * 0.14,
            near ? '#e2ffc9' : cream,
            12.4,
            true,
            0.98,
            95,
          )
        }
        pointGlow(body, x, y - width * 0.1, width * 0.17, index === 0 ? lime : color, breathing * 0.46 * fade)
        if (index === 0) {
          pointGlow(body, x, y - width * 0.38, width * 0.29, lime, 0.47 * fade)
          glow(x, y - width * 0.38, width * 1.1, width * 0.89, lime, 0.14 * fade)
          swirl(x, y - width * 0.38, width * 0.245, lime)
        } else if (obj.station === 'honor' && (near || hover) && !occluded) {
          const cy = y - width * 0.72
          label(t('●  战区直播', '●  LIVE ARENA'), x, cy, '#99ffec', 13, true, fade, 89)
          body.place(
            beam,
            x,
            cy + width * 0.17,
            width * 0.4,
            width * 0.23,
            0.28 * fade,
            0,
            '#82fff6',
            1,
          ).blendMode = 'add'
          targets.push({ x, y: cy, w: width * 0.65, h: width * 0.22, station: 'honor' })
        }
      } else if (kind === 'statue') {
        const isPower = obj.id === 'power',
          winner = (isPower ? data?.ranks.power : data?.ranks.profit)?.[0]
        const leader = winner?.id && catalog[winner.art] ? winner : undefined
        const sample = frame?.entities.find((e) => e.id === leader?.id)
        const other = (isPower ? data?.ranks.profit : data?.ranks.power)?.[0]
        const counterpart = other && catalog[other.art]?.family
        const guardian = isPower
          ? counterpart === 'CMP'
            ? 'DECODER'
            : 'CMP'
          : counterpart === 'LATCH'
            ? 'MUX'
            : 'LATCH'
        const family = (leader && catalog[leader.art]?.family) || sample?.family || guardian
        const shakeEgg =
          current.egg && current.egg.id === leader?.id ? clamp(1 - (now - current.egg.time) / 900, 0, 1) : 0
        if (shakeEgg && current.egg?.time !== previousEgg) {
          audio.play('egg')
          previousEgg = current.egg!.time
        }
        const { key, figure } = wardrobe.resolve(family, leader?.art, tick, true, true)
        const statueH = width * 0.895,
          statueW = statueH * figure.ratio * (isPower ? 1 : -1)
        const foot = y - width * 0.21
        const sx = x + Math.sin(now * 0.052) * shakeEgg * 8
        const statue = texture('gold:' + key, () => gild(figure))
        floor.place(ao, x, y + width * 0.03, width * 1.24, width * 0.53, 0.86 * fade)
        floor.place(
          texture('shadow:' + key, () => figure.shadow),
          x + width * 0.46,
          y + width * 0.27,
          width * 2.5,
          width * 1.12,
          0.39 * fade,
          0,
          '#0f2636',
        )
        body.place(beam, x, foot, width, statueH * 1.35, 0.081 * fade, 0, '#ffcb50', 1).blendMode = 'add'
        body.place(
          texture('marble', pedestal),
          x,
          foot,
          width,
          (width * 202) / 360,
          fade,
          0,
          '#d0d8db',
          48 / 202,
        )
        body.place(ao, x, foot, width * 0.56, width * 0.18, 0.81 * fade)
        glow(x, foot + width * 0.18, width * 0.85, width * 0.19, '#ffba21', 0.147 * fade)
        body.place(statue, sx, foot, statueW, statueH, fade, 0, isPower ? '#fff4db' : '#ffeabc', 1)
        const sweep = Math.floor(((clock * 0.26 + (isPower ? 0.16 : 0.67)) % 1) * 87)
        if (sweep < 18) {
          const light = texture('sweep:' + key + ':' + sweep, () => glint(figure, sweep))
          body.place(light, sx, foot, statueW, statueH, fade * 0.33, 0, white, 1).blendMode = 'add'
        }
        for (let k = 0; k < 11; k++) {
          const phase = (clock * 0.125 + k / 11) % 1,
            angle = phase * 10.5 + k * 3.8
          const sx = x + Math.cos(angle) * width * (0.44 - 0.1 * phase)
          const sy = y - width * (0.02 + phase * 1.31)
          const d = width * (k % 4 ? 0.028 : 0.078)
          const opacity = Math.sin(phase * Math.PI) * fade * 0.73
          if (k % 4) fx.place(dot, sx, sy, d * 0.55, d * 0.55, opacity, 0, gold)
          else glow(sx, sy, d, d, '#ffe8a1', opacity, star, clock * 0.66)
          glow(sx, sy, d * 1.65, d * 1.65, '#ffa53f', opacity * 0.7)
        }
        if (shakeEgg) pointGlow(fx, x, foot - statueH * 0.4, width * 0.6, lime, shakeEgg)
        if (leader && (near || hover) && !occluded) {
          const title = isPower ? t('战力', 'Power') : t('收益', 'Profit')
          label(title + '   ' + clean(leader.name), x, y + width * 0.232, '#ffe3a1', 12.4, true, 0.96, 92)
          if (leader.declaration)
            label(leader.declaration, x, foot - statueH * 1.112, cream, 12.4, true, 0.92, 82)
        }
      } else if (kind === 'gate' || kind === 'airdrop' || kind === 'tower' || kind === 'throne') {
        const r = width * 0.255
        floor.place(
          beam,
          x,
          y - r,
          width * 0.81,
          width * 1.6,
          breathing * (kind === 'gate' ? 0.28 : 0.62),
          0,
          color,
          1,
        ).blendMode = 'add'
        const caption =
          kind === 'gate'
            ? t('撤离门', 'Exit')
            : kind === 'airdrop'
              ? t('加密空投', 'Airdrop')
              : kind === 'throne'
                ? t('信号王座', 'Throne')
                : t('信号塔', 'Tower')
        if (near || hover || kind !== 'gate' || distance(camera, obj) < 12)
          label(
            caption + (obj.owner ? '  ' + clean(obj.owner) : ''),
            x,
            y + width * 0.189,
            color,
            12.5,
            true,
            0.92,
            86,
          )
        if (kind === 'gate') {
          // Draw the two rotating volumes inside the portal before the traveller.
          const tunnel = texture('tunnel', aperture)
          const cy = y - width * 0.368
          body.place(tunnel, x, cy, r * 2.04, r * 2.04, 0.83 * fade, clock * 0.48, color).blendMode = 'add'
          body.place(tunnel, x, cy, r * 1.87, r * 1.87, 0.5 * fade, -clock * 0.29, '#93fdfc').blendMode =
            'add'
          body.place(halo, x, cy, r * 3.6, r * 3.6, 0.23 * fade, 0, color).blendMode = 'add'
          floor.place(halo, x, y + width * 0.062, width * 1.15, width * 0.43, 0.32, 0, color).blendMode =
            'add'
          body.place(
            texture('flare', flare),
            x - r * 0.63,
            cy - r * 0.73,
            r * 2.93,
            r * 0.25,
            0.67 * fade,
            0,
            color,
          ).blendMode = 'add'
        }
        if (obj.progress)
          labels.place(
            solid,
            x,
            y - width * 0.82,
            width * clamp(obj.progress > 1 ? obj.progress / 100 : obj.progress, 0, 1),
            4,
            0.96,
            0,
            lime,
          )
        if (kind !== 'gate') motes(x, y, width * 1.6, color)
      } else if (kind === 'drop' || kind === 'ore') {
        const beamColor =
          obj.id === 'welcome-chest'
            ? gold
            : kind === 'drop'
              ? eventColor({ kind: 'drop', loot: obj.loot, x: 0, y: 0 })
              : color
        if (kind === 'drop' && obj.id !== 'welcome-chest')
          floor.place(
            beam,
            x,
            y,
            width * 1.35,
            width * 3,
            zone === 'red' ? 0.52 : 0.69,
            0,
            beamColor,
            1,
          ).blendMode = 'add'
        pointGlow(floor, x, y - width * 0.35, width * 0.6, beamColor, breathing * 0.32)
      }
    }
    const calm = city && frame?.worldEvent !== 'invasion'
    // The peaceful plaza suppresses overlapping background traffic without
    // displacing a single simulation coordinate. Human peers and all combat
    // participants remain visible, even during a city invasion.
    const passers: Point[] = []
    function actor(e: Entity, p: Point, slot?: number, leaveAt?: number) {
      const isSide = slot != null
      const u = isSide ? e.sides[slot] : e
      const { x, y } = screen(p)
      if (!onScreen(x, y, z * 3)) return
      const me = e.id === frame?.self
      const highlighted = e.rank && e.rank <= 10
      const boss = e.kind === 'boss',
        enemy = e.kind === 'mob' || boss || e.red || e.nemesis
      const r =
        z *
        (isSide
          ? me
            ? 1.07
            : 0.83
          : boss
            ? 3.62
            : me
              ? city
                ? 2.45
                : 2.28
              : e.kind === 'mob'
                ? 1.35
                : city
                  ? 1.47
                  : 1.67)
      const rarity = metal[u.rarity]
      const d = distance(camera, p)
      const hover =
        !isSide &&
        !!pointer &&
        Math.abs(pointer.x - x) < r * 0.46 &&
        pointer.y >= y - r &&
        pointer.y <= y + r * 0.13
      let fade = me || hover || boss ? 1 : calm ? clamp((d - 0.45) / 1.47, 0.78, 1) : 1
      if (isSide && hero && !city) {
        const at = locations.get(hero.id)!
        const overlap = Math.hypot((at.x - p.x) * 0.96, (at.y - p.y) * 0.64)
        fade *= 0.21 + 0.79 * ease((overlap - 0.49) / 1.02)
      }
      if (calm && e.kind === 'bot' && !me) {
        let presence = d > 5.2 ? 1 : 0
        const centre = Math.hypot(p.x, p.y)
        if (centre < 6.9) presence = 0
        for (const loc of objects) {
          if (loc.kind !== 'statue' && loc.kind !== 'station') continue
          const threshold = loc.kind === 'statue' ? 2.78 : 2.86
          if (distance(loc, p) < threshold) presence = 0
        }
        for (const other of passers) if (distance(other, p) < 3.16) presence = 0
        if (presence > 0.4) passers.push(p)
        const old = arrivals.get(e.id) ?? presence
        const resolved = hover ? 1 : old + (presence - old) * (1 - Math.exp(-dt / 90))
        arrivals.set(e.id, resolved)
        // Let the skyline haze absorb distant passers and ease them out of
        // crowded spaces instead of popping in and out at the threshold.
        fade = ease(resolved) * (hover ? 1 : ease((y / h - 0.193) / 0.144))
        if (fade < 0.026) return
      }
      const performer = troupe.at(e.id, slot)
      if (leaveAt != null && now >= leaveAt && performer.action !== 'fall') performer.act('fall', leaveAt)
      const pose = performer.sample(p, now, r / z, isSide ? undefined : e.channel, reduce)
      if (me && !isSide) app.canvas.dataset.action = pose.state
      if (leaveAt != null) fade *= 1 - ease((now - leaveAt - 176) / 370)
      const live = stage?.draw(
        u.family,
        pose,
        me && !isSide ? 2 : me || boss || r > 112 ? 1 : 0,
        rarity,
        zone === 'red',
        u.art,
      )
      if (live) {
        // Project the live silhouette away from the sun. On polished stone
        // the reflection is broad, the contact under each sole stays sharp.
        const opacity = fade * (city ? 0.158 : 0.194)
        if (city && !isSide) {
          for (let i = -1; i <= 1; i++)
            floor.place(
              live.tex,
              x + i * r * 0.016,
              y,
              span * r,
              -span * r * 0.5,
              0.044 * fade,
              0,
              '#a5927a',
              boot,
            )
        }
        const cast = (city ? 0.96 : 0.77) * r
        for (let i = -1; i <= 1; i++) {
          const shadow = floor.place(
            live.tex,
            x + i * r * 0.021,
            y,
            r * span * (1 + 0.026 * i),
            -cast * span * (1 + i * 0.038),
            opacity,
            0,
            '#0b0b21',
            boot,
          )
          shadow.skew.x = 1.024
        }
        floor.place(ao, x, y + 0.012 * r, r * 0.95, 0.268 * r, fade * (0.59 - pose.air * 2.2))
      } else {
        const fallback = wardrobe.resolve(
          u.family,
          e.kind === 'mob' || boss ? undefined : u.art,
          tick,
          me,
          me,
        )
        castShadow(fallback, x, y, r, fade)
      }
      const ringAlpha =
        fade *
        (1 - 0.985 * pose.motion) *
        (1 - 0.85 * pose.stance) *
        (current.cleanFrame ? 0.08 : 1) *
        (1 - Math.min(1, pose.air * 7))
      const diameter = r * (isSide ? 0.77 : me ? 0.966 : 0.886)
      if (!isSide || me || u.rarity === 'SSR' || u.rarity === 'MYTHIC') {
        body.place(
          texture('ring:' + u.rarity, () => medal(u.rarity)),
          x,
          y,
          diameter,
          diameter * 0.398,
          ringAlpha * (me ? 0.44 : calm ? 0.27 : 0.34),
        )
        const premium = u.rarity === 'SSR' || u.rarity === 'MYTHIC'
        if (me && !isSide && city) {
          body.place(ring, x, y, diameter * 1.009, diameter * 0.331, ringAlpha * 0.48, 0, lime)
        }
        body.place(
          halo,
          x,
          y,
          diameter * 1.59,
          diameter * 0.51,
          (premium ? 0.14 : 0.063) * ringAlpha,
          0,
          rarity,
        ).blendMode = 'add'
        if (!isSide && (me || (!city && (premium || highlighted)))) {
          const a = clock * (premium ? 2.8 : 1.35) + (slot ?? 0)
          for (let k = 0; k < (premium ? 3 : 1); k++) {
            const t = a + k * 2.1
            const gx = x + Math.cos(t) * diameter * 0.418,
              gy = y + Math.sin(t) * diameter * 0.151
            body.place(
              halo,
              gx,
              gy,
              diameter * 0.26,
              diameter * 0.26,
              ringAlpha * 0.31,
              0,
              rarity,
            ).blendMode = 'add'
            body.place(
              star,
              gx,
              gy,
              diameter * 0.165,
              diameter * 0.165,
              ringAlpha * 0.59,
              t * 0.45,
              white,
            ).blendMode = 'add'
          }
        }
        if (u.rarity === 'MYTHIC') {
          const step = Math.floor(clock * 9) % 6
          glow(
            x,
            y - diameter * 0.055,
            diameter,
            diameter * 0.56,
            rarity,
            ringAlpha,
            texture('arc:' + step, () => lightning(step)),
          )
        }
      }
      const step = pose.step
      if (me && !isSide && step?.when === now) audio.footfall(pose.phase >= 0.5, pose.run)
      if (step && !reduce && now - step.when < 285) {
        const t = (now - step.when) / 285,
          origin = screen(step)
        for (let j = -1; j <= 1; j++) {
          const size = (0.048 + 0.178 * t) * r
          const xx = origin.x + (-step.dx * 0.12 + j * 0.064) * t * r
          const yy = origin.y + (-step.dy * 0.105 - 0.091 + j * 0.042) * t * r
          body.place(
            halo,
            xx,
            yy,
            size,
            size * 0.72,
            (1 - t) * 0.54 * fade,
            0,
            zone === 'red' ? '#f99553' : '#ffeabb',
          )
        }
      }
      if (live) {
        const { tex } = live
        const hand = { x: x + live.x * r, y: y + live.y * r }
        pointers.set(actorKey(e.id, slot), hand)
        if (!reduce && !isSide && (pose.action === 'q' || pose.action === 'roll')) {
          const history = trails.get(e.id) ?? []
          for (let i = history.length - 1; i > 0; i -= 2) {
            const old = screen(history[i])
            if (distance(history[i], p) < 0.3 || distance(history[i], p) > 5) continue
            const a = pose.energy * fade * (6 - i) * 0.036
            body.place(tex, old.x, old.y, span * r, span * r, a, 0, rarity, boot)
            glow(old.x, old.y, r * 0.86, r * 0.22, rarity, a)
          }
        }
        if (pose.tumble < 0.02 || pose.tumble > 0.98)
          for (const sole of live.soles) {
            const contact = Math.exp(-sole.clearance * 24) * fade * (1 - pose.fall)
            const sx = x + sole.x * r,
              sy = y + sole.y * r
            if (contact < 0.02) continue
            const travel = pose.yaw + pose.yawDiff * pose.motion
            const theta = Math.atan2(Math.cos(travel) * skew, Math.sin(travel))
            body.place(ao, sx, sy, r * 0.41, r * 0.164, contact * 0.91, theta)
            body.place(ao, sx, sy, r * 0.27, r * 0.099, contact * 0.87, theta)
          }
        if (!live.behind) body.place(tex, x, y, span * r, span * r, fade, 0, white, boot)
        if (!reduce && pose.energy + pose.charge > 0.03 && pose.action !== 'roll' && pose.action !== 'fall') {
          const strength = fade * (pose.energy + pose.charge * 0.53)
          const c = pose.action === 'r' ? gold : pose.action === 'gather' ? rarity : lime
          body.place(halo, hand.x, hand.y, r * 0.38, r * 0.38, 0.47 * strength, 0, c).blendMode = 'add'
          if (me && !isSide)
            body.place(
              texture('flare', flare),
              hand.x,
              hand.y,
              r * (0.34 + pose.stroke * 0.53),
              r * 0.066,
              strength * 0.87,
              0,
              cream,
            ).blendMode = 'add'
          body.place(
            star,
            hand.x,
            hand.y,
            r * 0.133,
            r * 0.133,
            0.84 * strength,
            pose.stroke * 1.6,
            white,
          ).blendMode = 'add'
        }
        if (live.behind) body.place(tex, x, y, span * r, span * r, fade, 0, white, boot)
      } else {
        const fallback = wardrobe.resolve(
          u.family,
          e.kind === 'mob' || boss ? undefined : u.art,
          tick,
          me,
          me,
        )
        const weight = reduce ? 0 : Math.sin(pose.phase * tau * 2) * pose.motion
        body.place(
          portrait(fallback),
          x,
          y - r * pose.air,
          r * fallback.figure.ratio * (Math.sin(pose.yaw) < -0.15 ? -1 : 1),
          r * (1 + 0.016 * weight - 0.038 * pose.hurt),
          fade,
          0.08 * pose.lean + 0.09 * pose.stroke,
          white,
          1,
        )
      }
      if (leaveAt != null) return
      occupied.push({ x, y: y - r * 0.49, w: r * (isSide ? 0.54 : 0.72), h: r * 0.89 })
      if (isSide) return
      if (e.shield > 0) {
        body.place(
          texture('guard', membrane),
          x,
          y - r * 0.48,
          r * 1.24,
          r * 1.24,
          0.61 + pose.blink * 0.38,
          clock * 0.49,
          '#8fedff',
        ).blendMode = 'add'
        glow(x, y - r * 0.48, r * 1.57, r * 1.57, '#69e6ff', 0.057 + pose.blink * 0.1)
      }
      if (e.channel) {
        floor.place(beam, x, y, r * 1.42, r * 3, 0.48, 0, lime, 1).blendMode = 'add'
        floor.place(dash, x, y, r * 1.82, r * 0.64, 0.9, 0, lime)
        floor.place(halo, x, y, r * 2.7, r * 0.94, 0.31, 0, lime).blendMode = 'add'
      }
      if (current.cleanFrame) return
      // Sort by attention. Hero and health stay fixed, peers yield or fade.
      const shown = me || hover || boss || e.nemesis
      const alpha = shown
        ? 1
        : city
          ? clamp((4.7 - d) / 1.42, 0, 0.87) * fade
          : clamp((18 - d) / 9, 0, 1) * fade
      const a = shown
        ? 1
        : (names.get(e.id) ?? alpha) + (alpha - (names.get(e.id) ?? alpha)) * Math.min(1, dt * 0.012)
      names.set(e.id, a)
      if (a < 0.06) return
      const isMob = e.kind === 'mob'
      const hasBar = !city || me || hover || e.hp < e.maxHp
      const guild = data?.guilds.find((g) => g.id === e.guild)?.name
      const tag = me
        ? '[' + e.family + ']  ' + t('我', 'You')
        : (e.nemesis ? '✹ ' : highlighted ? '♛ ' + e.rank + ' ' : '') +
          (guild ? '[' + guild + '] ' : '') +
          clean(e.name)
      const col = me ? white : enemy ? '#ffb19b' : highlighted ? gold : white
      const speed = me ? 13 : boss ? 14 : hover ? 12.5 : 11
      const tex = isMob ? null : texture('name:' + tag + col, () => buildLabel(tag, col, false))
      const tagHeight = tex ? (speed * viewScale * 46) / 24 : 0
      const tagWidth = tex ? (tagHeight * tex.width) / tex.height : 0
      const bar = hasBar ? Math.max(me ? 78 * viewScale : r * 0.68, me ? tagWidth * 0.97 : 32) : 0
      const barHeight = hasBar ? (me ? (city ? 5.6 : 7.2) : 5) * viewScale : 0
      const height = tagHeight + barHeight
      const head = lens.screen(x, y - r * (1.062 + pose.air * 0.64))
      const center = head.y - height * 0.5 - 8 * viewScale
      captions.push({
        x: head.x,
        y: center,
        w: Math.max(tagWidth, bar),
        h: height,
        priority: me ? 150 : hover ? 101 : boss ? 99 : e.nemesis ? 94 : (city ? 56 : 85) - d,
        shift: me ? 0 : boss ? 2 : hover ? 3 : 1,
        draw: (yy) => {
          const xx = Math.round(head.x)
          if (tex) labels.place(tex, xx, Math.round(yy - barHeight / 2), tagWidth, tagHeight, a)
          if (!hasBar) return
          const ybar = Math.round(yy + tagHeight / 2)
          labels.place(solid, xx, ybar, bar + 2.5, barHeight + 2, a * 0.76, 0, '#101e27')
          const health = clamp(e.hp / e.maxHp, 0, 1) * bar
          const energy = clamp(e.energy / 100, 0, 1) * bar
          const shield = clamp(e.shield / e.maxHp, 0, 1) * bar
          const fill = (width: number, y: number, height: number, color: string) => {
            if (width > 0) labels.place(solid, xx - bar * 0.5 + width * 0.5, y, width, height, a, 0, color)
          }
          fill(
            health,
            ybar - barHeight * 0.14,
            barHeight * 0.55,
            me ? '#bafb83' : enemy ? '#ff6658' : '#61f9b1',
          )
          fill(energy, ybar + barHeight * 0.29, barHeight * 0.2, '#6acbff')
          fill(shield, ybar - barHeight * 0.3, barHeight * 0.19, white)
        },
      })
      if (speech && speech.key === e.id && speech.until > now)
        label(speech.text, x, y - r - height - 23, white, 14, true, 1, 106)
      if (e.mechanism) label(e.mechanism, x, y - r - height - 23, gold, 13, true, 1, 98)
    }
    for (const p of PLOTS) {
      if (p.zone !== zone || !data) continue
      const { x, y } = screen(p),
        d = z * 2.85
      if (!onScreen(x, y, d * 1.8)) continue
      const plot = data.plots.find((row) => row.id === p.id)
      const range = distance(camera, p)
      const close = range < 2.8
      const hovered = pointer && Math.abs(pointer.x - x) + Math.abs(pointer.y - y) * 1.8 < d * 0.47
      const opacity =
        (plot ? 1 : close || hovered ? 0.85 : clamp((6.6 - range) / 4, 0, 0.61)) *
        ease((y / h - 0.18) / 0.119)
      if (opacity < 0.012) continue
      const tex = texture('lot' + (plot?.hash || '-'), () => renderParcel(plot))
      const render = () => {
        const layer = plot ? body : floor
        layer.place(tex, x, y, d, d * 0.938, opacity, 0, white, 176 / 300)
        if (hovered || close || (plot && range < 5.2))
          label('#' + p.id, x, y + d * 0.21, plot ? lime : cream, 11, true, 1, close ? 89 : 29)
        else if (d > 70 && distance(camera, p) < 3.6) label(String(p.id), x, y, cream, 10, false, 0.58, 12)
        if (!plot) return
        const sign = plot.layout.find((b) => b.kind === 9 || b.kind === 10 || b.kind === 19)
        if (sign) {
          const color = sign.kind === 10 ? '#a5f9ff' : lime
          const sx = x + d * (sign.x - sign.y) * 0.045
          body.place(beam, sx, y, d * 0.4, d * 0.6, 0.55, 0, color, 1)
          label(sign.text || 'TAPE', sx, y - d * 0.63 + Math.sin(clock * 2) * 3, color, 12, true)
        }
        const crew = plot.layout
          .filter((b) => b.kind === 11 || b.kind === 12)
          .sort((a, b) => a.x + a.y - b.x - b.y)
        for (const block of crew) {
          const family = catalog[block.art ?? 0]?.family ?? 'NAND'
          const display = wardrobe.resolve(family, block.art, tick, true)
          const patrol = block.kind === 12
          const phase = clock * 1.65 + p.id + (block.x + block.y * 8) * 0.88
          const dx = patrol ? Math.sin(phase) * 0.39 * d : ((block.x - block.y) * d * 18.5) / 320
          const dy = patrol
            ? d * (0.27 + Math.cos(phase) * 0.12)
            : ((block.x + block.y - 7) * d * 10.375) / 320 - d * 0.043
          const size = z * block.scale * (patrol ? 1.1 : crew.length > 1 ? 0.76 : 0.95)
          body.place(ao, x + dx, y + dy, size * 0.8, size * 0.28, 0.75)
          const pace = patrol
            ? troupe
                .at('patrol:' + p.id + ':' + block.x + ':' + block.y)
                .sample({ x: (dx / d) * 4, y: (dy / d) * 4 }, now, 1.1, undefined, reduce)
            : undefined
          const guide = pace ? stage?.draw(family, pace, 0, lime, false, block.art) : undefined
          if (guide) body.place(guide.tex, x + dx, y + dy, size * span, size * span, 1, 0, white, boot)
          else
            body.place(
              portrait(display),
              x + dx,
              y + dy + Math.cos(phase * 1.8) * 1.8,
              size * display.figure.ratio,
              size,
              1,
              0,
              white,
              1,
            )
          if (close && !patrol) {
            const art = block.art == null ? undefined : catalog[block.art]
            const title = art && crew.length > 1 ? (en ? art.en : art.name) : t('欢迎光临！', 'Welcome!')
            label(title, x + dx, y + dy - size - 6, gold, 11, true, 1, 64)
          }
        }
      }
      if (plot) sorted.push({ y: p.y, draw: render })
      else render()
    }
    // The portal is walkable. Actors in its mouth have to be readable
    // throughout the channel, regardless of which side they came from.
    for (const o of objects)
      sorted.push({ y: o.kind === 'gate' ? o.y - o.radius * 1.4 : o.y, draw: () => landmark(o) })
    if (city) {
      const featured = data?.showcase?.length
        ? data.showcase
        : [data?.ranks.power[0]?.art, data?.ranks.profit[0]?.art].filter(
            (id): id is number => id !== undefined,
          )
      if (featured.length) {
        // The carousel wakes on approach to the east side of Honor Hall.
        const post = { x: 4.26, y: 11.64 }
        const wake = clamp((8.28 - distance(camera, post)) / 2.1, 0, 1)
        const { x, y } = screen(post),
          width = z * 4.08,
          height = (width * 248) / 580
        // Decode and typeset the selection before entering the plaza's
        // viewing cone. A cold canvas upload here used to stall a running shot.
        const i = Math.floor(time / 5.8) % featured.length
        const art = featured[i],
          entry = catalog[art]
        let card: Texture | undefined
        if (entry && distance(camera, post) < 16) {
          const img = slides.request(art)
          slides.request(featured[(i + 1) % featured.length])
          if (img || wake > 0.01)
            card = texture('slide:' + art + ':' + en + ':' + !!img, () =>
              hologram(entry, en, img, figures[entry.family].source),
            )
        }
        if (card && wake > 0.01 && onScreen(x, y, width))
          sorted.push({
            y: post.y,
            draw: () => {
              const above = y - height * (0.71 + 0.022 * Math.sin(clock * 1.72))
              const opacity =
                wake *
                (Math.abs(x - w / 2) < width * 0.54 && hero && hero.y < post.y + 0.3 && hero.y > post.y - 3.8
                  ? 0.18
                  : 0.87)
              if (!allowed(onGlass({ x, y: above, w: width, h: height }))) return
              floor.place(ao, x, y, width * 0.81, height * 0.37, 0.65 * opacity)
              floor.place(ring, x, y, width * 0.6, height * 0.21, 0.8 * opacity, 0, '#67ffe5')
              body.place(beam, x, y, width * 0.55, height, 0.42 * opacity, 0, '#9bfaf2', 1).blendMode = 'add'
              body.place(card, x, above, width, height, opacity)
              obstacles.push({ x, y: above, w: width, h: height })
              glow(x, y, width * 0.77, height * 0.31, '#7dffcc', 0.49 * opacity)
              glow(
                x,
                above + Math.sin(clock * 1.35) * height * 0.4,
                width,
                height * 0.047,
                '#b7ffe4',
                0.39 * opacity,
              )
              targets.push({ x, y: above, w: width, h: height, station: 'collection' })
            },
          })
      }
      const winner = data?.guilds.find((g) => g.id === data.champion)
      if (winner) {
        const { x, y } = screen({ x: 0, y: 8.3 })
        sorted.push({
          y: 8.3,
          draw: () => {
            body.place(
              texture('crown', () => scenery('throne', 'city')),
              x,
              y,
              z * 3.7,
              z * 3.7,
              1,
              0,
              '#ffbd54',
              0.81,
            )
            motes(x, y, z * 3.7, gold)
            label('♛ ' + winner.name, x, y + z * 0.8, gold, 13, true)
          },
        })
      }
    }
    for (const e of frame?.entities ?? []) {
      const p = locations.get(e.id)!
      sorted.push({
        actor: true,
        y: p.y + (!city && e.id === frame?.self ? 1.12 : 0),
        draw: () => actor(e, p),
      })
      if (!calm || e.id === frame?.self)
        e.sides.forEach((_, i) => {
          const pos =
            calm && escorts[i]
              ? escorts[i].at(e.id, p, i, now, reduce)
              : troupe.at(e.id, i).position(track.point(e, i), now)
          sorted.push({ actor: true, y: pos.y, draw: () => actor(e, pos, i) })
        })
    }
    for (const [id, f] of fading) {
      if (now > f.when + 550 || locations.has(id)) {
        fading.delete(id)
        continue
      }
      sorted.push({ actor: true, y: f.actor.y, draw: () => actor(f.actor, f.actor, undefined, f.when) })
    }
    // Soft-cull distant props by their ground contacts. A tree or building
    // should fall behind the cloud bank as one piece, never float in the sky.
    const veil = city || hotZone || zone === 'green' || zone === 'yellow'
    const layers = [body, floor, bloom, fx]
    sorted.sort((a, b) => a.y - b.y)
    for (const item of sorted) {
      const depth = (y0 + item.y * z * skew) / h
      const visibility = !veil || item.actor ? 1 : ease((depth - 0.173) / 0.143)
      if (visibility < 0.01) continue
      if (visibility < 1) for (const layer of layers) layer.visibility = visibility
      item.draw()
      if (visibility < 1) for (const layer of layers) layer.visibility = 1
    }
    if (city)
      for (let i = 0; i < body.count; i++) {
        const s = body.slots[i]
        const key = sceneryBounds.get(s.texture)
        if (!key) continue
        const tree = key === 'tree',
          lamp = key === 'lamp'
        obstacles.push({
          x: s.x,
          y: s.y - s.height * (tree ? 0.53 : lamp ? 0.43 : 0),
          w: s.width * (tree ? 0.9 : lamp ? 0.47 : 1),
          h: s.height * (tree ? 0.61 : lamp ? 0.77 : 1),
        })
      }
    if (current.destination && hero && distance(current.destination, hero) > 0.55) {
      const { x, y } = screen(current.destination)
      fx.place(dash, x, y, z, z * skew, 0.9, 0, lime)
    }
    sparks = sparks.filter((s) => s.end > now)
    // Budget the flash once per recipient. Different sidekicks and an AOE
    // can all connect within the same frame without erasing the silhouette.
    const contacts = new Map<string, number>()
    for (const { ev, start } of sparks) {
      if (ev.target && now >= start && now - start < 264 && (ev.kind === 'hit' || ev.kind === 'shield'))
        contacts.set(ev.target, (contacts.get(ev.target) ?? 0) + 1)
    }
    for (const effect of sparks) {
      const { ev, start, end, from, lane } = effect
      if (now < start) continue
      if (!effect.fired) {
        effect.fired = true
        if (ev.target === frame?.self || ev.source === frame?.self) {
          if (ev.kind === 'hit') {
            if (
              !reduce &&
              (ev.crit ||
                ev.strong ||
                ev.delivery === 'q' ||
                ev.delivery === 'r' ||
                ev.target === frame?.self)
            )
              impact.add(real, (ev.amount ?? 1) / (effect.victimHp || 380), ev.crit)
            audio.play(ev.crit ? 'crit' : 'pulse')
          } else if (ev.kind === 'shield') audio.play('break')
        }
        if (ev.source) {
          const hand = pointers.get(actorKey(ev.source, ev.slot))
          if (hand) effect.launched = pr.world(hand)
        }
      }
      const k = (now - start) / (end - start),
        a = 1 - k
      const { x, y } = screen(ev),
        color = eventColor(ev)
      if (ev.kind === 'warn' || ev.kind === 'boss') {
        const r = z * (ev.label === 'quake' ? 6 : 2.5)
        fx.place(dot, x, y, r * 2, r * 2 * skew, 0.25 * a, 0, '#ff345a')
        fx.place(dash, x, y, r * 2, r * 2 * skew, 0.82 * a, 0, '#ffa053')
        label('! ' + (ev.label || 'BOSS').toUpperCase(), x, y - z * 2, gold, 16, true, a, 95, 2)
      } else if (ev.kind === 'skill' || ev.kind === 'pulse' || ev.kind === 'capture') {
        if (ev.skill === 'attack' || ev.skill === 'roll') continue
        const radius = z * (ev.kind === 'pulse' ? 14 : ev.skill === 'r' ? 12 : 4) * Math.sqrt(k)
        const wave = (zone === 'red' && ev.skill === 'e' ? a * 0.63 : a) * (ev.kind === 'pulse' ? 0.54 : 0.84)
        floor.place(ring, x, y, radius, radius * skew, wave, 0, ev.skill === 'r' ? gold : lime)
        const emitted = ev.skill === 'r' ? gold : lime
        if (!reduce && (ev.skill === 'r' || ev.skill === 'e' || ev.skill === 'q')) {
          const crest = texture('shock', shockwave)
          floor.place(crest, x, y, radius * 1.18, radius * 1.18 * skew, wave * 0.81, 0, emitted).blendMode =
            'add'
          floor.place(
            crest,
            x,
            y,
            radius * 0.91,
            radius * 0.91 * skew,
            wave * 0.39,
            Math.PI,
            cream,
          ).blendMode = 'add'
          floor.place(
            texture('flare', flare),
            x,
            y,
            radius * 1.29,
            radius * 0.17,
            wave ** 3 * 0.89,
            0,
            emitted,
          ).blendMode = 'add'
        }
        floor.place(halo, x, y, radius * 1.17, radius * skew * 1.17, wave * 0.31, 0, emitted).blendMode =
          'add'
        floor.place(dash, x, y, radius * 0.98, radius * skew * 0.98, wave * 0.37, 0, emitted).blendMode =
          'add'
        if (ev.skill === 'r') {
          floor.place(halo, x, y, radius * 0.71, radius * 0.43, a * 0.31, 0, gold).blendMode = 'add'
          floor.place(halo, x, y, radius * 1.3, radius * 0.091, a * 0.48, 0, cream).blendMode = 'add'
          if (!reduce)
            for (let j = 0; j < 19; j++) {
              const theta = j * 2.4
              const launch = radius * (0.27 + 0.04 * (j % 5))
              const height = z * Math.sin(Math.PI * k) * (0.64 + (j % 7) * 0.32)
              const px = x + Math.cos(theta) * launch,
                py = y + Math.sin(theta) * launch * skew - height
              fx.place(solid, px, py, 1.6, z * 0.22 * a, a * 0.88, Math.cos(theta) * 0.32, gold)
              glow(px, py, z * 0.17, z * 0.43, gold, a * 0.56)
            }
        }
      } else if (ev.kind === 'hit' || ev.kind === 'heal' || ev.kind === 'shield') {
        if (k < 0.34 && from && (ev.target !== ev.source || ev.slot != null)) {
          const origin = effect.launched ? screen(effect.launched) : screen(from)
          const u = { x: origin.x, y: origin.y - (effect.launched ? 0 : z * 0.86) }
          const targetY = y - z * (ev.target === frame?.self ? 1.05 : 0.69)
          const dx = x - u.x,
            dy = targetY - u.y
          const d = Math.hypot(dx, dy)
          const budget = 1 / (contacts.get(ev.target ?? '') ?? 1)
          const strength = (zone === 'red' ? 0.65 : 0.78) * (ev.slot == null ? 1 : 0.68) * (reduce ? 0.38 : 1)
          const angle = Math.atan2(dy, dx)
          const t = ease(k / 0.107),
            trail = ease((k - 0.036) / 0.177)
          const v = (t + trail) / 2,
            length = d * (t - trail)
          if (length > 1 && ev.delivery !== 'r' && ev.delivery !== 'e') {
            const sx = u.x + dx * v,
              sy = u.y + dy * v
            fx.place(solid, sx, sy, length, ev.crit ? 3.2 : 1.6, (1 - trail) * strength, angle, color)
            glow(
              sx,
              sy,
              length * 1.21,
              ev.crit ? 24 : 13,
              ev.crit ? gold : lime,
              (1 - trail) * strength,
              halo,
              angle,
            )
            glow(
              u.x + dx * t,
              u.y + dy * t,
              z * 0.34,
              z * 0.34,
              cream,
              0.57 * (1 - trail) * budget * strength,
            )
          }
          const heat = ease(k / 0.074) * (1 - ease((k - 0.08) / 0.26)) * strength
          pointGlow(fx, x, targetY, z * 0.71, color, heat * 0.31 * budget)
          glow(x, targetY, z * 0.87, z * 0.87, ev.crit ? gold : cream, heat * 0.36 * budget, star, k * 3)
          if (!reduce)
            for (let i = 0; i < (ev.crit ? 8 : 4); i++) {
              const dir = angle + (i % 2 ? 1 : -1) * (0.49 + i * 0.42)
              const radius = z * Math.sqrt(k) * (0.97 + (i % 3) * 0.47)
              fx.place(
                solid,
                x + Math.cos(dir) * radius,
                targetY + Math.sin(dir) * radius + k * k * z,
                z * 0.174,
                1.7,
                heat,
                dir,
                i % 2 ? cream : gold,
              )
            }
        }
        if (ev.amount && !current.cleanFrame) {
          const txt =
            (ev.crit ? (small ? '✦' : t('暴击 ', 'CRIT ')) : ev.kind === 'heal' ? '+' : '') + ev.amount
          const ownHit = ev.source === frame?.self || ev.target === frame?.self
          label(
            txt,
            x + lane * (z * 0.76 + 12 + k * 14),
            y - (2.5 + Math.sqrt(k) * 1.48) * z - (small ? 0 : 12),
            color,
            (ev.crit ? 21 : 15) * (1 + a * 0.19),
            false,
            Math.min(1, a * 3) * (ownHit ? 1 : 0.72),
            (ownHit ? 69 : 61) + (ev.crit ? 4 : 0),
            3,
          )
        }
      } else if (ev.kind === 'drop' || ev.kind === 'kill') {
        floor.place(beam, x, y, z * 1.36, z * 5, (zone === 'red' ? 0.49 : 0.76) * a, 0, color, 1).blendMode =
          'add'
        motes(x, y, z * 3, color)
      } else if (ev.kind === 'loot' && hero) {
        const dest = (ev.source && pointers.get(actorKey(ev.source, ev.slot))) || screen(hero)
        for (let i = 0; i < 6; i++) {
          const p = clamp(k * 1.5 - i * 0.08, 0, 1),
            xx = x + (dest.x - x) * p + Math.sin(i * 1.8) * z * (1 - p),
            yy = y + (dest.y - y) * p - z * (Math.sin(Math.PI * p) * 2.1 + p)
          fx.place(dot, xx, yy, 3, 6, (1 - p ** 4) * 0.83, time * 4 + i, color)
          pointGlow(fx, xx, yy, 12, color, (1 - p) * 0.62)
        }
      }
    }
    // Combat numbers share the same projection, HUD exclusions and collision
    // budget as names. Resolve once, after collecting this frame's hits.
    settle(captions, occupied.map(onGlass), obstacles.map(onGlass), allowed)
    // Keep the existing day / weather fallback where WebGL is unavailable.
    if (!lens.filter) {
      sky.place(solid, w * 0.5, h * 0.5, w, h, 0.014 + night * 0.12, 0, '#21164a')
      sky.place(texture('vignette', vignette), w * 0.5, h * 0.5, w, h, 0.166)
      glow(w * 0.5, h * 0.5, w, h, city ? '#ffd58a' : pal[4], 0.16 - night * 0.08, texture('leak', lightLeak))
    }
    if (!reduce) {
      const count = Math.min(city ? 55 : 52, Math.ceil((w * h) / 27000))
      for (let i = 0; i < count; i++) {
        const x = ((i * 0.618033 + clock * 0.007 + Math.sin(clock * 0.44 + i) * 0.01) % 1) * w
        const y = ((i * 0.43239 - clock * 0.018 + 2048) % 1) * h
        const r = ((i % 4) + 1) * (i % 13 === 0 ? 1.13 : 0.76)
        const color =
          zone === 'red' || zone === 'black' ? (i % 3 ? '#ffa25d' : '#f85726') : i % 4 ? '#ffe5ac' : '#a6f5b3'
        const opacity = 0.45 + 0.37 * Math.sin(clock * 1.66 + i)
        sky.place(dot, x, y, r, r, opacity * 0.92, 0, color)
        glow(x, y, r * 5.8, r * 5.8, color, opacity * 0.58)
      }
    }
    if (!reduce) {
      const rain = zone === 'black' || (!city && zone !== 'red' && Math.cos(Date.now() / 13300) > 0.31)
      const n = rain ? 74 : 0
      for (let i = 0; i < n; i++) {
        const x = ((i * 0.618033 + time * (rain ? -0.06 : 0.008) + 2048) % 1) * w,
          y = ((i * 0.43239 + time * (rain ? 0.77 : -0.023) + 2048) % 1) * h
        sky.place(
          rain ? solid : dot,
          x,
          y,
          rain ? 1.2 : 2 + (i % 3),
          rain ? 13 + (i % 9) : 2 + (i % 3),
          0.29 + 0.17 * Math.sin(time * 3 + i),
          rain ? 0.22 : 0,
          rain ? '#8bfff9' : cream,
        )
      }
      if (!city && Math.cos(time * 0.73) > 0.997) sky.place(solid, w * 0.5, h * 0.5, w, h, 0.09, 0, '#e1dcff')
    }
    stage?.finish()
    for (const layer of [floor, body, fx, sky, bloom, labels]) layer.finish()
    app.canvas.dataset.frames = String(tick)
  }
  app.ticker.maxFPS = 60
  app.ticker.add(frameLoop)
  let disposed = false
  return {
    world: (p: Point) => projectionNow.world(lens.ground(p)),
    station: (point: Point) => {
      const p = lens.ground(point)
      return targets.find((o) => Math.abs(o.x - p.x) < o.w * 0.5 && Math.abs(o.y - p.y) < o.h * 0.5)?.station
    },
    destroy: () => {
      if (disposed) return
      disposed = true
      parent.removeEventListener('pointermove', move)
      parent.removeEventListener('pointerleave', leave)
      app.ticker.remove(frameLoop)
      world.filters = null
      lens.filter?.destroy(false)
      stage?.destroy()
      app.destroy({ removeView: true }, { children: true })
      slides.images.clear()
      wardrobe.clear()
      for (const { tex } of textures.values()) tex.destroy(true)
      textures.clear()
    },
  }
}
const cream = '#fff3cf'
