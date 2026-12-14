import type { Sprite, Texture } from 'pixi.js'
import { gameUrl } from '../../shared/game-path'
import {
  PLOTS,
  QUAY as walkRadius,
  RADIUS,
  STATIONS,
  cityMap,
  distance,
  polar,
  rng,
  type Point,
  type Zone,
} from '../../shared/world'
import { palettes, plate } from './art'
import { footprint } from './architecture'
import { skew } from './motion'

type Layer = {
  place(
    tex: Texture,
    x: number,
    y: number,
    width: number,
    height: number,
    alpha?: number,
    rotation?: number,
    tint?: string,
    anchor?: number,
  ): Sprite
}
interface WorldLayers {
  floor: Layer
  body: Layer
  texture: (id: string, build: () => HTMLCanvasElement) => Texture
  sorted: { y: number; draw: () => void }[]
  zone: Zone
  x0: number
  y0: number
  w: number
  h: number
  z: number
  clock: number
  camera: Point
  en: boolean
}

type Surface = ReturnType<typeof plate>
const tau = Math.PI * 2
const white = '#ffffff'
const bronze = ['#ffd183', '#fff2b1', '#d79a50', '#925332', '#ffcb73', '#844326']
// Tileable relief and roughness baked by scripts/bake-geology.mjs. Bake on the
// workstation, then composite once per terrain texture, never on the frame path.
const riftMaps = ['rift0', 'rift1', 'rift2'] as const
const strata = ['marble', 'basalt', 'soil', ...riftMaps] as const
type Stratum = (typeof strata)[number]
const maps = new Map<Stratum, HTMLImageElement>()
const vents = new Map<Stratum, Point[]>()
// Locate the hottest part of each flow in texture space once, before the
// texture reaches the GPU. Sparks and reflected light then share a source.
function traceHeat(image: HTMLImageElement) {
  const canvas = document.createElement('canvas')
  canvas.width = 60
  canvas.height = 100
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, 60, 100)
  const { data } = ctx.getImageData(0, 0, 60, 100)
  const sources: Point[] = []
  for (let x = 10; x <= 50; x += 5) {
    let peak = 0,
      row = 50
    for (let y = 0; y < 100; y++) {
      const offset = (x + y * 60) * 4
      const score = (data[offset] + data[offset + 1] - 2 * data[offset + 2]) * data[offset + 3]
      if (score > peak) {
        peak = score
        row = y
      }
    }
    sources.push({ x: (x + 0.5 - 30) * 16, y: (row + 0.5 - 50) * 4 * skew })
  }
  return sources
}
let loaded: Promise<void> | undefined
export function preloadTerrain() {
  return (loaded ??= Promise.all(
    strata.map(async (name) => {
      const image = new Image()
      image.src = gameUrl('geology/' + name + '.webp')
      try {
        await image.decode()
        maps.set(name, image)
        if (name.startsWith('rift')) vents.set(name, traceHeat(image))
      } catch {
        // All maps have a local Canvas fallback below.
      }
    }),
  ).then(() => undefined))
}
function relief(
  c: CanvasRenderingContext2D,
  name: Stratum,
  opacity: number,
  mode: GlobalCompositeOperation = 'source-over',
  x = 0,
  y = 0,
  w = 1024,
  h = w,
) {
  const image = maps.get(name)
  if (!image) return
  c.save()
  c.globalAlpha *= opacity
  c.globalCompositeOperation = mode
  c.drawImage(image, x, y, w, h)
  c.restore()
}
function sheen(
  c: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  ...colors: string[]
) {
  const g = c.createLinearGradient(x1, y1, x2, y2)
  colors.forEach((value, i) => g.addColorStop(i / (colors.length - 1), value))
  return g
}

// A tile-sized transparent grain pattern is reused for every surface on this map.
// Writing a small image once avoids a GPU readback on the full-resolution canvases.
function grain(c: CanvasRenderingContext2D, r: number, strength: number) {
  const { c: brush, canvas } = plate(128, 128)
  const seed = rng(728461)
  const raster = brush.createImageData(128, 128)
  for (let i = 0; i < raster.data.length; i += 4) {
    const v = seed() > 0.42 ? 255 : 46
    raster.data[i] = v
    raster.data[i + 1] = v * 0.93
    raster.data[i + 2] = v * 0.8
    raster.data[i + 3] = seed() * strength
  }
  brush.putImageData(raster, 0, 0)
  c.save()
  c.globalCompositeOperation = 'source-atop'
  c.fillStyle = c.createPattern(canvas, 'repeat')!
  c.fillRect(-r, -r, r * 2, r * 2)
  c.restore()
}

/** Broad travertine slabs. Wrapped joints, very small value changes and a satin highlight
 * keep the sunlit forecourt quiet even when it fills a phone screen. */
function limestone(s: Surface) {
  const { canvas, c, shape, path } = s
  const side = 256
  c.fillStyle = '#968478'
  c.fillRect(0, 0, 1024, 1024)
  for (let j = 0; j < 4; j++)
    for (let i = -1; i < 4; i++) {
      const x = side * (i + (j % 2) * 0.5),
        y = j * side
      const seed = rng(713 + ((i + 4) % 4) + j * 13)
      c.save()
      c.translate(x, y)
      const k = seed() * 0.55
      const edge = side - 0.7
      shape(
        sheen(c, 0, 0, side, side, '#f0dcc0', '#bfab96', '#918178'),
        0.7,
        3,
        3,
        0.6,
        edge - 2,
        0.6,
        edge,
        3,
        edge,
        edge - 2,
        edge - 2,
        edge,
        3,
        edge,
        0.7,
        edge - 2,
      )
      c.fillStyle = sheen(c, 12, -5, 218, 271, '#d6c2ab', '#cfbaa5', '#c4b09d')
      c.fillRect(2.7, 2.7, side - 4.4, side - 4.4)
      c.fillStyle = seed() > 0.5 ? '#e7d2a8' : '#a38f8d'
      c.globalAlpha = k * 0.24
      c.fillRect(2, 2, side - 3, side - 3)
      c.globalAlpha = 1
      c.beginPath()
      c.rect(2, 2, side - 4, side - 4)
      c.clip()
      // A different cut from the same quarry for each slab, with matched
      // border fragments on opposing sides of the repeated texture.
      relief(c, 'marble', 0.84, 'source-over', -seed() * 496, -seed() * 496, 760)
      c.fillStyle = sheen(c, 0, 0, 0, side, '#fff4d242', '#ffdaac00', '#38231534')
      c.fillRect(0, 0, side, side)
      path('#fcf6d9a0', 1.8, 2, side, 2, 2, side, 2)
      path('#261d2452', 2.4, 2, side - 2, side - 2, side - 2, side - 2, 2)
      const slant = (seed() - 0.45) * 0.95
      for (let n = 0; n < 75; n++) {
        const u = -28 + seed() * 256,
          v = seed() * side,
          len = 9 + seed() ** 3 * 130
        const points: number[] = []
        for (let z = 0; z <= 6; z++)
          points.push(u + (len * z) / 6, v + (slant * len * z) / 6 + Math.sin(z * 0.92) * seed() * 3)
        path(n % 3 ? '#fee3c712' : '#6447450b', seed() * 3.6 + 0.52, ...points)
      }
      for (let n = 0; n < 45; n++) {
        const u = seed() * side,
          v = seed() * side
        path('#5b3a2e18', seed() * 0.9 + 0.45, u, v, u + seed() * 5, v + slant * 3)
      }
      c.restore()
    }
  grain(c, 1024, 14)
  return canvas
}

/** The plaza is one lit, elevated stage. Each sector has its own stone grain,
 * but all brass faces share the same reflected horizon and rim direction. */
function sundial() {
  const { canvas, c, path, oval, shape, rect, glow } = plate(1536, 960, 4 / 3)
  c.translate(768, 480)
  c.scale(1, skew)
  const gold = sheen(
    c,
    -575,
    -405,
    637,
    507,
    '#815539',
    '#fff1b4',
    '#a5784d',
    '#62483a',
    '#f4ce84',
    '#b17a46',
  )
  const glass = sheen(c, -410, -430, 385, 319, '#2a4147', '#658b81', '#193641', '#304845', '#56827d')
  const metal = c.createConicGradient(-0.8, 0, 0)
  const shade = c.createConicGradient(-0.8, 0, 0)
  const reflections = [
    '#b7844c',
    '#966241',
    '#ffe3a3',
    '#fffac9',
    '#c28847',
    '#4a322a',
    '#a06c3d',
    '#fae2a4',
    '#9b6d3a',
    '#d29550',
    '#fff6cf',
    '#ffdb85',
    '#75442e',
    '#966843',
    '#e8b771',
    '#fff8cf',
    '#b7844c',
  ]
  reflections.forEach((hex, i) => {
    metal.addColorStop(i / (reflections.length - 1), hex)
    shade.addColorStop(
      i / (reflections.length - 1),
      ['#242730', '#584134', '#221f23', '#966e40', '#37353b', '#4f3923', '#8d7348', '#282636'][i % 8],
    )
  })
  const arc = (r: number, w: number, color: string | CanvasGradient, a = 0, b = tau) => {
    c.beginPath()
    c.arc(0, 0, r, a, b)
    c.lineWidth = w
    c.strokeStyle = color
    c.stroke()
  }
  for (let i = 8; i >= 0; i--) oval(9, 17, 708 + i * 4, 708 + i * 4, '#14142114')
  oval(0, 10, 707, 707, shade)
  oval(0, 6, 706, 706, metal)
  oval(0, 4, 706, 706, shade)
  oval(0, 0, 707, 707, metal)
  oval(0, 0, 700, 700, '#c4af91')
  const seed = rng(92300)
  const ringSection = (inner: number, outer: number, a: number, b: number) => {
    c.beginPath()
    c.arc(0, 0, outer, a, b)
    c.arc(0, 0, inner, b, a, true)
    c.closePath()
  }
  c.save()
  c.clip()
  relief(c, 'marble', 1, 'source-over', -701, -701, 1402)
  // Hand-set stone voussoirs. The bed recedes slightly below both bands.
  for (const [inner, outer, count] of [
    [144, 322, 12],
    [330, 583, 24],
    [588, 700, 36],
  ]) {
    const delta = tau / count
    for (let i = 0; i < count; i++) {
      const a = delta * (i + 0.5),
        b = a + delta
      c.save()
      ringSection(inner, outer, a, b)
      const t = seed()
      c.fillStyle = t > 0.57 ? '#fff6e349' : t > 0.3 ? '#67462f26' : '#fbc15a14'
      c.fill()
      c.strokeStyle = '#2c1f1b87'
      c.lineWidth = 2.3
      c.stroke()
      c.clip()
      c.translate(1.6, 2.3)
      ringSection(inner, outer, a, b)
      c.strokeStyle = '#fff1bfaa'
      c.lineWidth = 2
      c.stroke()
      c.restore()
    }
  }
  c.fillStyle = sheen(c, -412, -674, 547, 497, '#ffdd8e28', '#ffdf9c04', '#15314f49')
  c.fillRect(-720, -720, 1440, 1440)
  const cavity = c.createRadialGradient(0, 0, 0, 0, 0, 703)
  for (const [r, color] of [
    [0, '#ffe7b200'],
    [97, '#ffc67016'],
    [145, '#351b2369'],
    [184, '#58282a00'],
    [241, '#512a2500'],
    [315, '#2916218c'],
    [346, '#2718298c'],
    [399, '#562c2d00'],
    [490, '#152c3500'],
    [568, '#122c3c77'],
    [575, '#021625ba'],
    [608, '#20173181'],
    [650, '#45262027'],
    [697, '#211925bc'],
    [703, '#281f279c'],
  ] as const)
    cavity.addColorStop(r / 703, color)
  c.fillStyle = cavity
  c.fillRect(-720, -720, 1440, 1440)
  // Broad specular from the sunset, broken up by small inclusions in the marble.
  c.fillStyle = sheen(
    c,
    -585,
    300,
    368,
    -489,
    '#ab844500',
    '#ffeab500',
    '#fffbd067',
    '#ffce8636',
    '#fdf4bb08',
    '#f5d29e00',
  )
  c.fillRect(-720, -720, 1440, 1440)
  relief(c, 'soil', 0.17, 'soft-light', -701, -701, 1402)
  c.restore()
  const bezel = (r: number, w: number) => {
    arc(r, w + 5.2, '#392527ae')
    arc(r, w + 2.5, shade)
    arc(r, w, metal)
    arc(r - 0.22 * w, 1.5, '#fff3bcae')
    arc(r + 0.34 * w, 2, '#64321cb2')
  }
  bezel(691, 16)
  bezel(614, 8)
  bezel(599, 14)
  bezel(562, 8)
  bezel(349, 13)
  bezel(300, 11)
  bezel(154, 15)
  bezel(141, 4)
  arc(687, 3.3, glass)
  arc(599, 5.8, glass)
  arc(349, 4.3, glass)
  for (const [r, w] of [
    [702, 2.3],
    [675, 2.5],
    [626, 2.6],
    [547, 2.25],
    [364, 2.5],
    [283, 2],
    [169, 2],
  ]) {
    arc(r + 1, w + 2.4, '#6d524597')
    arc(r - 1, w + 1, '#fff1ca90')
    arc(r, w, gold)
  }
  // Bronze clockwork. Insets use the same meridian as the nearest street.
  const burnished = sheen(
    c,
    -262,
    -277,
    238,
    224,
    '#6e4228',
    '#fbe3aa',
    '#be884e',
    '#80522c',
    '#efc781',
    '#ffe9b2',
    '#ad7a43',
  )
  const alloy = sheen(c, -390, -240, 368, 347, '#153341', '#618684', '#364949', '#1d3640', '#423837')
  for (const [radius, width, count] of [
    [324, 35, 96],
    [581, 22, 144],
  ]) {
    arc(radius, width + 8, '#58433a')
    arc(radius, width + 5, burnished)
    arc(radius, width, alloy)
    arc(radius, width * 0.75, '#06151d3f')
    arc(radius + width * 0.27, 2.3, '#07182375')
    arc(radius + width / 2 - 1, 1.5, '#f9e7d5ac')
    arc(radius - width / 2, 2, '#201e23')
    arc(radius - width * 0.29, 5, '#161f23')
    arc(radius - width * 0.29, 2.6, '#ffc96b')
    for (let i = 0; i < count; i++) {
      c.save()
      c.rotate((tau * i) / count)
      const long = i % (count / 12) === 0
      const edge = radius + width * 0.39
      const len = width * (long ? 0.55 : i % 2 ? 0.18 : 0.32)
      path('#1c1419', long ? 5.8 : 2.4, edge, 1, edge - len, 1)
      path(long ? '#f3c987' : '#c79560', long ? 4.6 : 1.6, edge, 0, edge - len, 0)
      if (long) {
        const x = radius - width * 0.29
        oval(x, 0, 6.5, 6.5, '#102128')
        oval(x, 0, 5.3, 5.3, metal)
        oval(x, 0, 3.25, 3.25, '#fff5b0')
        glow(x, 0, 21, '#ffbb5ba0')
      }
      c.restore()
    }
    for (let i = 0; i < 16; i++) {
      const a = (tau * i) / 16
      arc(radius - width * 0.29, 5.8, '#ffbd5c65', a + 0.01, a + 0.14)
      arc(radius - width * 0.29, 2.4, '#fff0ac', a + 0.02, a + 0.11)
    }
  }
  // Low louvres over the outer cooling channel, and the riveted crown.
  for (let i = 0; i < 72; i++) {
    c.save()
    c.rotate(((i + 0.5) * tau) / 72)
    for (const x of [376, 534, 660]) {
      if (i % 3 !== 1 && x !== 660) continue
      oval(x, 0, 4.3, 4.3, '#42352b9b')
      oval(x - 0.25, -0.4, 3.2, 3.2, metal)
      path('#231a1b9d', 1.2, x - 1.8, -0.3, x + 1.8, 0.3)
    }
    if (i % 6 === 2 || i % 6 === 3)
      for (let j = -2; j <= 2; j++) {
        const y = j * 9
        path('#ffeac687', 4, 636, y + 4, 648, y - 2)
        path('#37252aa2', 4, 636, y + 2, 648, y - 4)
      }
    c.restore()
  }
  for (let i = 0; i < 12; i++) {
    c.save()
    c.rotate((tau * i) / 12)
    const long = i % 3 === 0
    path('#a47f5766', 1.6, 161, 0, long ? 336 : 230, 0)
    if (long) {
      for (const side of [-1, 1])
        path(gold, 1.8, 335, side * 5, 489, side * 5, 509, side * 25, 565, side * 25)
      shape(gold, 477, 0, 537, -14, 604, 0, 537, 14)
      shape(glass, 504, 0, 537, -7, 578, 0, 537, 7)
      oval(537, 0, 5, 5, '#e7b464')
    } else {
      // Dial marks keep the central combat space readable.
      shape(metal, 504, 0, 536, -7, 559, 0, 536, 7)
      shape(glass, 518, 0, 536, -3, 550, 0, 536, 3)
    }
    for (const side of [-1, 1]) {
      path(gold, 2.2, 612, side * 8, 642, side * 8, 656, side * 22, 681, side * 22)
      for (let i = 0; i < 3; i++) path('#957757b8', 1.65, 608, side * (88 + i * 8), 617, side * (89 + i * 8))
    }
    shape(gold, 624, 0, 656, -8, 682, 0, 656, 8)
    if (i % 2 === 0) arc(294, 1.65, burnished, -0.17, 0.17)
    for (const side of [-1, 1]) {
      const a = side * 0.08
      arc(571, 1.8, '#fbe5b3', a - 0.049, a + 0.049)
      const trace = [187, side * 10, 202, side * 10, 216, side * 24, 273, side * 24]
      path('#3b302f9e', 4.5, ...trace)
      path(metal, 2.6, ...trace)
      oval(273, side * 24, 5.5, 5.5, shade)
      oval(273, side * 24, 3.8, 3.8, metal)
      oval(273, side * 24, 2.6, 2.6, '#ffedab')
    }
    c.restore()
  }
  // Two fine engraved reels. The upper face catches the last light.
  oval(0, 0, 134, 134, glass)
  arc(125, 1.5, metal)
  arc(113, 8, shade)
  arc(113, 4, metal)
  for (let i = 0; i < 24; i++) {
    const a = (i * tau) / 24
    arc(103, 7, metal, a, a + 0.028)
  }
  rect(-86, -43, 172, 94, 25, '#161b22')
  rect(-84, -46, 168, 94, 25, '#483425', metal, 5)
  rect(-80, -42, 160, 86, 21, burnished)
  rect(-66, -32, 132, 51, 24, glass, shade, 3)
  for (const x of [-40, 40]) {
    oval(x, -6, 18, 18, burnished)
    oval(x, -6, 13, 13, '#36262a')
    for (let j = 0; j < 6; j++) {
      const a = (j * tau) / 6
      oval(x + 12 * Math.cos(a), -6 + 12 * Math.sin(a), 3, 3, burnished)
    }
  }
  for (const side of [-1, 1]) for (const x of [27, 36, 45]) path(shade, 2, x * side, 27, (x + 4) * side, 35)
  path('#f8e2b5', 2, -20, -6, -13, -6, -6, -12, 1, 2, 9, -6, 20, -6)
  c.save()
  c.beginPath()
  c.arc(0, 0, 708, 0, tau)
  c.clip()
  relief(c, 'soil', 0.14, 'overlay', -710, -710, 1420)
  grain(c, 768, 12)
  c.restore()
  return canvas
}

/** Offset rows wrap in both directions. Matching seeds across the cut keep chipped edges continuous. */
function paving(zone: Zone) {
  const s = plate(1024, 640, zone === 'red' ? 1.5 : 1)
  const { canvas, c, shape, path, glow } = s
  c.scale(1, skew)
  if (zone === 'city') return limestone(s)
  if (zone === 'red' && maps.has('basalt')) {
    relief(c, 'basalt', 1)
    return canvas
  }
  if (zone === 'green' || zone === 'yellow' || zone === 'black' || zone === 'red') return wilderness(s, zone)
  const [base, mid, sun, dark, edge, accent] = palettes[zone]
  c.fillStyle = dark
  c.fillRect(0, 0, 1024, 1024)
  for (let j = 0; j <= 16; j++)
    for (let i = 0; i <= 8; i++) {
      const x = i * 128 + (j % 2) * 64,
        y = j * 64
      const rand = rng(109 + (j % 16) * 8 + (i % 8))
      c.save()
      c.translate(x, y)
      const low = base
      const high = rand() < 0.2 ? sun : mid
      const a = 1 + rand() * 11
      const b = 64 - a
      const tile = [-b, -a, -a, -b, a, -b, b, -a, b, a, a, b, -a, b, -b, a]
      // A shallow vertical riser, lit western bevel and worn face.
      shape(dark, ...tile)
      c.translate(0, -2.5)
      shape(sheen(c, -32, -36, 32, 45, sun, low, dark), ...tile)
      c.scale(0.973, 0.973)
      shape(sheen(c, -26, -41, 30, 53, high, low), ...tile)
      path('#fffae954', 1.7, -b + 4, -a - 1, -a, -b + 3, a, -b + 3)
      const variation = rand() * 12
      for (let k = 0; k < 9; k++) {
        const dx = rand() * 44 - 22,
          dy = rand() * 42 - 21
        const length = rand() * 12 + 2
        path(
          k % 3 ? '#fffff717' : '#4d2a2611',
          rand() * 1.1 + 0.5,
          dx - length,
          dy + 3,
          dx,
          dy,
          dx + length * 0.4,
          dy - variation * 0.15,
        )
      }
      if (rand() < 0.48) {
        const p = rand() * 34 + 14
        path('#6744365b', 1.3, p, p - 61, p + 1, p - 55, p - 3, p - 49)
        path('#fff7d656', 0.9, p + 2, p - 60, p + 2, p - 55, p - 2, p - 49)
      }
      biome(s, zone, rand, edge, accent)
      c.restore()
    }
  // Broad pools of ambient light are much lower frequency than the tile edges.
  for (const [x, y] of [
    [760, 280],
    [234, 777],
  ])
    glow(x, y, 241, accent + '12')
  grain(c, 1024, 29)
  return canvas
}

/** Seamless multiscale terrain for open biomes. Sample both ends of each
 * lattice modulo its period, then brighten only the slope facing the sunset. */
function wilderness(s: Surface, zone: Zone) {
  const { canvas, c, shape, path, glow, oval } = s
  const [base, mid, sun, dark, edge, accent] = palettes[zone]
  const seed = rng(7291537 + zone.charCodeAt(0))
  const hot = zone === 'red' || zone === 'black'
  const map = plate(256, 256)
  const height = new Float32Array(256 * 256)
  for (let n = 4; n <= 128; n *= 2) {
    const data = Float32Array.from({ length: n * n }, seed)
    const amp = 1 / Math.pow(n / 4, 0.86)
    for (let j = 0; j < 256; j++) {
      const iy = (j * n) / 256,
        y = Math.floor(iy)
      const vy = (iy - y) ** 2 * (3 - 2 * (iy - y)),
        y1 = (y + 1) % n
      for (let i = 0; i < 256; i++) {
        const ix = (i * n) / 256,
          x = Math.floor(ix)
        const vx = (ix - x) ** 2 * (3 - 2 * (ix - x)),
          x1 = (x + 1) % n
        const a = data[y * n + x] * (1 - vx) + data[y * n + x1] * vx
        const b = data[y1 * n + x] * (1 - vx) + data[y1 * n + x1] * vx
        height[j * 256 + i] += amp * ((1 - vy) * a + vy * b - 0.5)
      }
    }
  }
  const colors = (zone === 'red' ? ['#18182f', '#292338', '#542c39', '#82504b'] : [dark, base, mid, sun]).map(
    (hex) => [1, 3, 5].map((p) => parseInt(hex.slice(p, p + 2), 16)),
  )
  const img = map.c.createImageData(256, 256)
  for (let i = 0; i < height.length; i++) {
    const x = i % 256,
      y = i >> 8
    const light = height[i] - height[((y + 255) % 256) * 256 + ((x + 255) % 256)]
    const h = Math.max(0, Math.min(2.999, 1.68 + height[i] * 1.58 + light * (hot ? 8 : 4.7)))
    const k = Math.floor(h),
      f = h - k
    for (let ch = 0; ch < 3; ch++) img.data[i * 4 + ch] = colors[k][ch] * (1 - f) + colors[k + 1][ch] * f
    img.data[i * 4 + 3] = 255
  }
  map.c.putImageData(img, 0, 0)
  c.drawImage(map.canvas, 0, 0, 1024, 1024)
  relief(c, 'soil', 0.56, 'overlay')
  if (zone === 'black') relief(c, 'basalt', 0.43)
  if (zone === 'red') {
    // Broken strata inset into the sand. Keep their seams dim except near active faults.
    for (let n = 0; n < 29; n++) {
      c.save()
      c.translate(91 + seed() * 842, 103 + seed() * 818)
      c.rotate(seed() * 1.5 - 0.85)
      const a = 48 + seed() * 53,
        b = 28 + seed() * 43
      c.scale(a / 90, b / 50)
      c.globalAlpha = 0.25 + seed() * 0.32
      const face = [-88, 19, -73, -17, 4, -46, 52, -39, 81, -12, 40, 25, -39, 43]
      c.translate(4, 8)
      shape('#18172e', ...face)
      c.translate(-4, -8)
      shape(sheen(c, -70, -38, 66, 36, '#876263', '#564357', '#403048'), ...face)
      path('#c8896961', 1.95, -88, 19, -73, -17, 4, -46, 52, -39)
      path('#282138dc', 2.4, -49, 41, -28, 13, -31, 4, -8, -10)
      c.restore()
    }
    grain(c, 1024, 23)
    return canvas
  }
  for (let i = 0; i < 375; i++) {
    const x = seed() * 1024,
      y = seed() * 1024,
      l = seed() * 5 + 2
    oval(x + l * 0.6, y + 1, l, l * 0.56, dark + '54')
    oval(x, y, l * 0.92, l * 0.49, sun + '84')
    path('#fff1af63', 1.25, x - l * 0.6, y - 1, x, y - 2)
  }
  for (let i = 0; i < 84; i++) {
    c.save()
    const pad = hot ? 88 : 55
    c.translate(pad + seed() * (1024 - 2 * pad), pad + seed() * (1024 - 2 * pad))
    c.rotate(seed() * (hot ? Math.PI : 0.58) - 0.28)
    const size = 0.66 + seed() * 0.57
    c.scale(size, size)
    biome(s, zone, seed, edge, accent)
    if (hot && i % 4 === 0) {
      shape(dark + '91', -17, -4, -7, -12, 14, -4, 21, 18, -8, 14)
      shape(mid, -19, -5, -8, -16, 14, -4, 8, 11, -12, 10)
      shape(sun, -19, -5, -8, -16, 4, -10, -9, -1, -12, 10)
      path(edge + '66', 1.7, -19, -5, -8, -16, 3, -10)
    }
    if (zone === 'green' && i % 7 === 0) {
      glow(0, 0, 18, '#dbff397a')
      for (let j = 0; j < 5; j++)
        oval(5 * Math.cos((tau * j) / 5), 4 * Math.sin((tau * j) / 5), 3.7, 2.7, '#fff4cc')
      oval(0, 0, 3, 2.6, '#ffbf4a')
    }
    c.restore()
  }
  relief(c, 'soil', 0.24, 'soft-light')
  grain(c, 1024, hot ? 30 : 23)
  return canvas
}

function biome(
  { c, oval, path, shape, glow }: Surface,
  zone: Zone,
  rand: () => number,
  edge: string,
  accent: string,
) {
  if (zone === 'green' || zone === 'yellow') {
    const grass = zone === 'green'
    c.save()
    c.translate(rand() * 36 - 18, rand() * 24 - 9)
    glow(0, 0, 29, grass ? '#3d583e64' : '#48312c44')
    for (let n = 0; n < (grass ? 11 : 6); n++) {
      const x = rand() * 36 - 18,
        y = rand() * 28 - 13,
        l = 4 + rand() * 10
      oval(x + 3, y + 1, 5, 1.8, '#16132242')
      if (grass) {
        shape(n % 2 ? '#406a45' : edge, x - 2, y, x - 4, y - l, x + 1, y - 4, x + 4, y - l * 0.8, x + 2, y)
        path('#dbe78e9a', 1, x - 2, y - 2, x - 4, y - l)
      } else {
        oval(x, y, l * 0.37, l * 0.18, '#784332')
        oval(x - 1, y - 1, l * 0.28, l * 0.13, n % 2 ? '#eeb66f' : '#c98c57')
      }
    }
    c.restore()
  } else if (zone === 'red' || zone === 'black') {
    if (rand() < 0.35) {
      const crack = [-55, 0, -37, -6, -22, 3, -5, -9, 6, -4, 16, -11, 36, -3, 55, 1]
      path('#160e229c', 6, ...crack)
      path(edge + '82', 3, ...crack)
      path(accent, 1.2, ...crack)
      path(accent + '88', 1.25, -5, -9, -2, -23, -8, -34)
      glow(-5, -9, 33, accent + '42')
    }
  } else {
    for (const side of [-1, 1]) {
      path('#08071a57', 3, -29, side * 23, -9, side * 41, 9, side * 41, 29, side * 23)
      path(edge + '65', 1.35, -28, side * 23, -9, side * 41, 9, side * 41, 28, side * 23)
      if (rand() < 0.2) {
        path(accent, 2, -8, side * 41, 8, side * 41)
        glow(0, side * 41, 16, accent + '29')
      }
    }
  }
}

/** Slim brass expansion joints instead of a solid spoke over every road. */
function avenue() {
  const { canvas, c, path, shape } = plate(640, 96)
  const gold = sheen(c, 10, 5, 612, 84, '#ffe3a7', '#8d6752', '#d3ab6c', '#735744', '#d7b177')
  for (const y of [26, 70]) {
    path('#623e2b94', 3.4, 0, y + 1, 628, y + 1)
    path(gold, 2.1, 0, y, 628, y)
  }
  shape(gold, 0, 48, 58, 41, 96, 48, 58, 55)
  path('#88706388', 1.5, 96, 48, 303, 48, 324, 27, 384, 27)
  return canvas
}

// One arc of the public path linking all six counters on the waterfront.
// The path is projected as individual sections so a view near one branch
// never needs a single, map-sized Canvas or an extra render pass.
const walkSegments = 40
const walkScale = 78
function concourse() {
  const { canvas, c, shape, path } = plate(432, 164)
  c.translate(216, 82)
  const radius = walkRadius * walkScale,
    delta = Math.PI / walkSegments
  c.lineCap = 'butt'
  const arc = (y: number, width: number, color: string | CanvasGradient) => {
    c.beginPath()
    c.arc(0, radius, radius - y, -Math.PI / 2 - delta - 0.00018, -Math.PI / 2 + delta + 0.00018)
    c.lineWidth = width
    c.strokeStyle = color
    c.stroke()
  }
  const metal = sheen(c, -210, -30, 210, 30, '#775136', '#eabe77', '#fff2cd', '#896238', '#775136')
  for (const side of [-1, 1]) {
    const y = side * 47
    arc(y, 14, '#3028386b')
    arc(y, 10, metal)
    arc(y, 4, '#18393b')
    path('#acffbc', 1.6, -14, y, 14, y)
    arc(side * 66, 1.8, '#77533799')
  }
  arc(0, 82, '#4076774c')
  for (let i = 0; i < 4; i++) {
    c.save()
    c.translate(0, radius)
    c.rotate(((i - 2) * delta) / 2)
    c.translate(0, -radius)
    path('#71492b82', 1.6, 0, -41, 0, 41)
    path('#fffaf4c2', 1.6, 2, -41, 2, 41)
    c.restore()
  }
  shape(metal, -39, 0, 0, -18, 39, 0, 0, 18)
  shape('#255354', -26, 0, 0, -10, 26, 0, 0, 10)
  return canvas
}

const diskWidth = 18
const signalRadius = 463 / 64
function plaza(zone: Zone) {
  const { canvas, c, oval, shape, rect, path, glow } = plate(1152, 720)
  const [base, mid, sun, dark, edge, tint] = palettes[zone]
  const signal = tint
  const metal = ['#e7edfb', sun, edge, base, '#b7bbc2', dark]
  const shadow = dark
  const channel = dark
  const rand = rng(81504)
  c.translate(576, 360)
  c.scale(1, skew)
  const gold = sheen(c, -363, -399, 388, 390, ...metal)
  const arc = (r: number, weight: number, color: CanvasGradient | string, start = 0, delta = tau) => {
    c.beginPath()
    c.arc(0, 0, r, start, start + delta)
    c.lineWidth = weight
    c.strokeStyle = color
    c.stroke()
  }
  // Light stone stretching to a stepped metal rim. Every ring has independent masonry.
  for (let i = 0; i < 6; i++) oval(5, 6, 552 - i * 2, 552 - i * 2, '#4b27230e')
  oval(0, 0, 545, 545, shadow)
  oval(0, -2, 541, 541, gold)
  oval(0, 0, 528, 528, shadow)
  for (const [r0, r1, n] of [
    [478, 525, 60],
    [369, 442, 48],
    [265, 359, 36],
    [157, 254, 24],
  ]) {
    const step = tau / n
    for (let i = 0; i < n; i++) {
      const a = i * step + 0.001 + step * 0.5,
        b = a + step - 0.0027
      const x = Math.cos(a) * r0,
        y = Math.sin(a) * r0
      const color = rand()
      const high = color > 0.7 ? sun : mid
      const low = base
      c.beginPath()
      c.arc(0, 0, r1, a, b)
      c.arc(0, 0, r0, b, a, true)
      c.closePath()
      c.fillStyle = sheen(c, x - 48, y - 52, x + 52, y + 61, high, low)
      c.fill()
      c.strokeStyle = '#f8e8b998'
      c.lineWidth = 1.7
      c.stroke()
      if (r0 === 478) {
        const m = (a + b) / 2
        c.save()
        c.rotate(m)
        rect(489, -2.1, i % 5 === 0 ? 27 : 12, 4.2, 2, shadow)
        rect(489, -1, i % 5 === 0 ? 24 : 11, 2, 1, gold)
        if (i % 5 === 0) path(channel, 2, 513, -9, 518, 0, 513, 9)
        c.restore()
      }
    }
  }
  for (const [radius, width] of [
    [535, 11],
    [464, 36],
    [364, 12],
    [259, 12],
    [149, 24],
  ]) {
    arc(radius, width, gold)
    arc(radius + width * 0.4, 1.4, '#fff0c6')
    arc(radius - width * 0.4, 1.5, shadow)
    arc(radius, width * 0.47, channel)
    arc(radius, width * 0.29, radius === 464 ? signal : gold)
  }
  // Chamfered bus traces route from the medallion to twelve street feeds.
  for (let k = 0; k < 12; k++) {
    c.save()
    c.rotate((k * tau) / 12)
    const trace = [168, 0, 224, 0, 267, 43, 314, 43, 357, 0, 441, 0]
    const feed = [480, 0, 500, 0, 525, 0, 546, 0]
    for (const p of [trace, feed]) {
      path(shadow, 15, ...p)
      path(gold, 12, ...p)
      path(channel, 6, ...p)
      path(signal, 3.4, ...p)
    }
    for (const side of [-1, 1]) {
      path(shadow, 6, 286, side * 13, 336, side * 13, 376, side * 53, 412, side * 53)
      path(gold, 3.5, 286, side * 13, 336, side * 13, 376, side * 53, 412, side * 53)
      oval(412, side * 53, 8, 8, shadow)
      oval(412, side * 53, 6, 6, gold)
      oval(412, side * 53, 3, 3, channel)
      for (let v = 0; v < 5; v++) {
        c.save()
        c.rotate(side * (0.09 + v * 0.029))
        rect(449, -3, 7, 6, 2, channel)
        rect(470, -3, 7, 6, 2, channel)
        c.restore()
      }
    }
    for (const [x, y, r] of [
      [171, 0, 12],
      [285, 43, 10],
      [439, 0, 10],
      [463, 0, 18],
      [532, 0, 11],
    ]) {
      oval(x, y, r, r, shadow)
      oval(x, y, r - 2, r - 2, gold)
      oval(x, y, r * 0.57, r * 0.57, channel)
      oval(x, y, r * 0.38, r * 0.38, signal)
      glow(x, y, r * 1.8, signal + '54')
    }
    arc(259, 3, signal, -0.093, 0.128)
    arc(364, 3, signal, 0.074, 0.114)
    c.restore()
  }
  arc(463, 25, signal + '19')
  arc(463, 14, signal + '32')
  oval(0, 0, 136, 136, mid)
  arc(124, 3, shadow)
  // Tape head with two recessed reels engraved into the brass center.
  rect(-90, -50, 180, 102, 25, shadow)
  rect(-87, -48, 174, 95, 23, gold)
  rect(-73, -34, 146, 54, 25, channel)
  for (const side of [-1, 1]) {
    const x = side * 43
    oval(x, -7, 20, 20, gold)
    oval(x, -7, 13, 13, shadow)
    for (let i = 0; i < 6; i++)
      oval(x + Math.cos((tau * i) / 6) * 12, -7 + Math.sin((tau * i) / 6) * 12, 3, 3, gold)
  }
  shape(shadow, -53, 47, -43, 29, 43, 29, 53, 47)
  path(signal, 3, -22, -8, -12, -8, -6, -16, 3, 1, 10, -8, 21, -8)
  for (let i = 0; i < 3; i++) {
    arc(89 + i * 10, 4, shadow, 4.29, 0.85)
    arc(89 + i * 10, 2, signal, 4.29, 0.85)
  }
  grain(c, 575, 22)
  return canvas
}

function bloom() {
  const { canvas, glow } = plate(160, 160)
  for (const [r, alpha] of [
    [79, '39'],
    [46, '6f'],
    [22, 'ae'],
    [9, 'f5'],
  ] as const)
    glow(80, 80, r, white + alpha)
  return canvas
}
function wave() {
  const { canvas, c, oval } = plate(144, 64)
  c.setLineDash([96, 8, 11, 5, 32, 7])
  oval(72, 32, 69, 29, '#00000000', '#edffff', 2)
  return canvas
}

const leaves = [
  ['#192f31', '#223f3b', '#37564a', '#506e54', '#779364', '#b0b977', '#ded697'],
  ['#162b31', '#244039', '#31534a', '#40695a', '#738e73', '#a8bd8e', '#dfdcac'],
  ['#493339', '#754435', '#975936', '#b5723f', '#d1904b', '#dda565', '#edd299'],
]

/** World anchor (128, 282); the crown and trunk pivot around exactly the same contact point. */
function tree(kind: number, crown: boolean) {
  const s = plate(256, 320)
  const { c, canvas, oval, path, rect, grad, glow } = s
  const rand = rng(1923 + kind)
  const colors = leaves[kind]
  if (!crown) {
    oval(128, 289, 75, 26, '#3e203940')
    oval(128, 285, 61, 23, '#653936')
    rect(67, 263, 122, 21, 4, sheen(c, 67, 259, 188, 273, ...bronze))
    oval(128, 277, 61, 22, sheen(c, 67, 266, 188, 285, ...bronze))
    oval(128, 267, 64, 21, grad(247, 292, '#fff6d4', '#e7ad65', '#976240'))
    oval(128, 264, 59, 18, '#b97e45')
    oval(128, 264, 53, 16, grad(244, 284, '#413638', '#744930'))
    for (let i = 0; i < 69; i++) {
      const t = rand() * tau,
        r = rand()
      const x = 128 + Math.cos(t) * r * 50,
        y = 263 + Math.sin(t) * r * 10
      oval(x, y, rand() * 5 + 1, rand() * 3 + 1, rand() > 0.45 ? '#807649' : '#bd965d')
    }
    // Scalloped ridges on the trunk follow the same light direction as the ceramics.
    const wood = new Path2D(
      'M103 269Q123 238 111 205L72 158L87 148L124 181Q133 152 118 118L144 118Q153 142 138 179L177 141L184 152Q134 201 138 228Q139 255 156 264Q137 274 103 269Z',
    )
    c.fillStyle = sheen(c, 108, 190, 148, 210, '#8a4d2b', '#d28a45', '#804021', '#4b2b29', '#733d21')
    c.fill(wood)
    c.save()
    c.clip(wood)
    for (let i = 0; i < 9; i++) {
      const x = 112 + i * 4
      path(
        i % 2 ? '#ffe4815c' : '#451b2364',
        rand() * 2 + 0.8,
        x - 10,
        278,
        x,
        235,
        x - 4,
        219,
        x + 10,
        194,
        x + 16,
        166,
      )
    }
    c.restore()
    path('#edac5790', 3, 111, 259, 117, 231, 111, 206, 82, 171)
    for (const side of [-1, 1]) {
      for (let i = 0; i < 7; i++) {
        const x = 128 + side * (18 + rand() * 23),
          y = 266 + rand() * 7
        path('#315d33', 4, x, y, x + side * 3, y - 12)
        oval(x + side * 3, y - 13, 5, 6, colors[4])
        oval(x + side * 2, y - 15, 2.8, 2, colors[6])
      }
    }
    return canvas
  }

  function leaflet(x: number, y: number, a: number, l: number, w: number, tone: number) {
    const ux = Math.cos(a) * l,
      uy = Math.sin(a) * l
    const nx = -Math.sin(a) * w,
      ny = Math.cos(a) * w
    c.beginPath()
    c.moveTo(x, y)
    c.quadraticCurveTo(x + ux * 0.37 - nx, y + uy * 0.37 - ny, x + ux, y + uy)
    c.quadraticCurveTo(x + ux * 0.73 + nx, y + uy * 0.73 + ny, x, y)
    c.fillStyle = colors[tone]
    c.fill()
    c.beginPath()
    c.moveTo(x, y)
    const sign = nx + ny < 0 ? 1 : -1
    c.quadraticCurveTo(x + ux * 0.45 + nx * sign, y + uy * 0.45 + ny * sign, x + ux, y + uy)
    c.fillStyle = colors[Math.min(6, tone + 1)]
    c.fill()
    if (tone >= 3 && rand() > 0.56)
      path('#fff5b676', 0.94, x + ux * 0.25, y + uy * 0.25, x + ux * 0.81, y + uy * 0.81)
  }
  // Broad shadowed boughs first; broken sunlit foliage sits above them in uneven fans.
  for (const [ox, oy, r] of [
    [134, 140, 57],
    [80, 145, 45],
    [191, 141, 40],
    [49, 111, 39],
    [113, 108, 53],
    [177, 96, 48],
    [81, 68, 43],
    [142, 56, 48],
    [114, 96, 38],
  ]) {
    const x = ox + rand() * 10 - 5,
      y = oy + rand() * 10 - 5
    for (let pass = 0; pass < 4; pass++) {
      const n = pass === 0 ? 30 : pass === 3 ? 12 : 22
      for (let i = 0; i < n; i++) {
        const a = (tau * (i + rand())) / n
        const d = r * (pass === 0 ? 0.12 : rand() * 0.58)
        const light = Number(Math.cos(a) + Math.sin(a) < -0.28)
        const tone = Math.min(5, pass + light + Number(pass > 1 && rand() > 0.53))
        leaflet(
          x + Math.cos(a) * d - pass * r * 0.069,
          y + Math.sin(a) * d - pass * r * 0.093,
          a + rand() * 0.55,
          r * (pass === 0 ? 0.91 : 0.26 + rand() * 0.33),
          r * (0.31 + rand() * 0.2),
          tone,
        )
      }
    }
    glow(x - r * 0.37, y - r * 0.37, r * 0.66, '#ffed9447')
    for (let n = 0; n < 5; n++) {
      const x1 = x - r * 0.57 + rand() * r,
        y1 = y + r * 0.05 + rand() * r * 0.5
      oval(x1, y1, 2.9, 3.5, '#47283962')
      oval(x1 - 1, y1 - 1, 2.5, 3.1, kind === 2 ? '#b04542' : '#ffac39')
      oval(x1 - 2, y1 - 2, 1.3, 1.2, '#fffdab')
    }
  }
  return canvas
}

function lamppost() {
  const { c, canvas, path, oval, rect, shape, grad, glow } = plate(128, 256)
  const brass = sheen(c, 48, 185, 81, 185, ...bronze)
  const enamel = sheen(c, 44, 210, 83, 213, '#f7d58f', '#fffbe2', '#e5c99e', '#9a735e', '#bb9271')
  const metal = sheen(c, 57, 130, 71, 130, '#355955', '#7d9991', '#47605d', '#253e42', '#4e5a50')
  oval(64, 232, 38, 13, '#41253653')
  oval(64, 229, 29, 10, '#77452a')
  rect(35, 218, 58, 11, 2, brass)
  oval(64, 222, 29, 11, brass)
  oval(64, 218, 29, 9, enamel)
  shape(enamel, 41, 219, 54, 181, 74, 181, 87, 219)
  oval(64, 218, 23, 6, enamel)
  rect(55, 76, 18, 116, 6, metal)
  for (const [y, w] of [
    [182, 31],
    [177, 25],
    [105, 25],
    [81, 42],
    [72, 55],
  ]) {
    rect(64 - w / 2, y, w, 8, 3, brass)
    oval(64, y, w / 2, 3, '#fbd381')
  }
  path('#fff9c9', 2, 57, 114, 57, 167)
  glow(64, 49, 63, '#ffe6797e')
  rect(39, 22, 50, 51, 16, grad(20, 75, '#fffabe', '#ffbf58', '#fff7a7', '#ffc15c'))
  rect(47, 23, 34, 48, 12, grad(23, 71, '#fffacc', '#ffffe9', '#fffb9d'))
  for (const x of [42, 84]) path('#c28540', 4, x, 27, x, 69)
  rect(33, 17, 62, 13, 6, brass)
  oval(64, 16, 26, 8, enamel)
  oval(64, 10, 11, 7, brass)
  oval(62, 8, 5, 2, '#fff5ba')
  path('#ffffffb5', 3, 49, 35, 49, 56)
  return canvas
}
function hologram() {
  const { canvas, c, rect, path, shape, grad } = plate(134, 85)
  shape(grad(55, 83, '#52f8e37a', '#80ffef03'), 12, 50, 125, 50, 67, 84)
  rect(8, 7, 118, 51, 11, grad(7, 58, '#86feffe3', '#20b5a7d9', '#067f80b9'), '#d6fff8', 2)
  for (let i = 0; i < 10; i++) rect(12, 12 + i * 4.5, 109, 1, 0, '#edfffe38')
  for (const x of [39, 61, 83]) path('#bcfff7', 7, x, 20, x + 13, 32, x, 44)
  path(white, 2, 19, 10, 59, 10)
  c.fillStyle = '#c0fff5'
  c.fillRect(21, 48, 11, 3)
  return canvas
}

function basin() {
  const { canvas, c, oval, path, glow, grad } = plate(384, 204)
  const rand = rng(283245)
  const metal = sheen(c, 55, 60, 341, 152, ...bronze)
  for (let i = 0; i < 5; i++) oval(199, 114, 184 - i * 2, 87 - i * 2, '#492b320e')
  oval(192, 105, 177, 83, '#794c39')
  oval(192, 101, 177, 83, metal)
  oval(192, 95, 178, 82, grad(13, 179, '#fff6cf', '#eed098', '#b58963', '#ffeac8'))
  oval(192, 94, 166, 75, metal)
  oval(192, 96, 159, 71, grad(27, 168, '#273e40', '#315b5d', '#527c77', '#86a79a', '#bdcbb3'))
  c.save()
  c.clip()
  glow(238, 120, 76, '#96b8a962')
  for (let j = 0; j < 13; j++) {
    let x = 19,
      y = 41 + j * 10
    while (x < 371) {
      const w = 13 + rand() * 28
      c.beginPath()
      c.moveTo(x, y)
      const ny = y + rand() * 14 - 7
      c.quadraticCurveTo(x + w * 0.33, y + rand() * 21 - 11, x + w, ny)
      c.lineWidth = 0.75 + rand() * 2
      c.strokeStyle = rand() < 0.3 ? '#fff9c89c' : '#aaf3df63'
      c.stroke()
      x += w
      y = ny
    }
  }
  for (const [x, y] of [
    [99, 60],
    [86, 81],
    [289, 126],
    [320, 104],
  ]) {
    oval(x + 3, y + 5, 21, 9, '#0955578f')
    oval(x, y, 21, 9, grad(y - 9, y + 9, '#def272', '#79b74c'))
    path('#307765', 3, x - 21, y - 2, x, y)
  }
  for (const [x, y] of [
    [103, 60],
    [296, 125],
  ]) {
    for (let i = 0; i < 7; i++)
      oval(x + 9 * Math.cos((tau * i) / 7), y + 5 * Math.sin((tau * i) / 7), 5, 5, '#ffe9cf')
    oval(x, y, 5, 4, '#fda641')
  }
  c.restore()
  return canvas
}

/** Project the actual silhouettes onto the stone once. A second tighter contact
 * ellipse keeps the base seated as the longer, softer shadow recedes. */
function shadow(tall: boolean) {
  const { c, canvas } = plate(512, 224)
  c.save()
  c.translate(133, 48)
  c.transform(1, 0, -0.79, -0.45, 0, 0)
  if (tall) {
    c.drawImage(tree(0, false), -128, -282)
    c.drawImage(tree(0, true), -128, -282)
  } else c.drawImage(lamppost(), -64, -229)
  c.restore()
  c.globalCompositeOperation = 'source-in'
  c.fillStyle = '#382339'
  c.fillRect(0, 0, 512, 224)
  c.globalCompositeOperation = 'source-over'
  const out = plate(512, 224)
  out.c.filter = 'blur(5px)'
  out.c.drawImage(canvas, 0, 0)
  out.c.filter = 'none'
  out.c.globalAlpha = 0.35
  out.c.drawImage(canvas, 0, 0)
  out.oval(133, 48, tall ? 82 : 46, tall ? 30 : 16, '#372738')
  return out.canvas
}

const sites = cityMap()
const streets = sites
  .filter((p) => p.kind === 'station')
  .map((p) => {
    const a = Math.atan2(p.y, p.x)
    const r = Math.hypot(p.x, p.y)
    const x = Math.cos(a),
      y = Math.sin(a) * skew
    return { x, y, d: Math.hypot(x, y), a: Math.atan2(y, x), r, site: p, index: STATIONS.indexOf(p.station!) }
  })
const quay = Array.from({ length: walkSegments }, (_, i) => {
  const angle = (tau * (i + 0.5)) / walkSegments
  const c = -Math.sin(angle),
    s = Math.cos(angle)
  return {
    ...polar(walkRadius, angle),
    sx: Math.hypot(c, s * skew) / walkScale,
    sy: Math.hypot(s, c * skew) / walkScale,
    ax: Math.atan2(-s, c * skew),
    ay: Math.atan2(s * skew, c),
  }
})
type Decoration = Point & { kind: 'tree' | 'lamp' | 'pool'; size: number; seed: number }
const gardens: Decoration[] = []
function plant(kind: Decoration['kind'], p: Point, size: number) {
  const clearance = (kind === 'lamp' ? 0.56 : kind === 'tree' ? 1.06 : 1.56) * size
  if (sites.some((site) => distance(site, p) < site.radius + clearance + 0.12)) return
  if (PLOTS.some((plot) => plot.zone === 'city' && distance(plot, p) < 1.15 + clearance)) return
  if (
    gardens.some(
      (other) =>
        distance(other, p) <
        clearance + (other.kind === 'lamp' ? 0.6 : other.kind === 'pool' ? 1.63 : 1.14) * other.size,
    )
  )
    return
  gardens.push({ ...p, kind, size, seed: gardens.length })
}

for (const s of [-1, 1]) {
  plant('pool', { x: s * 14.45, y: 2.2 }, 0.95)
  plant('tree', { x: s * 15.55, y: -5.8 }, 0.86)
  plant('lamp', { x: s * 9.8, y: -4.55 }, 0.74)
  plant('tree', { x: s * 11.6, y: 12.6 }, 0.85)
}
for (let k = 0; k < 8; k++) {
  const a = (tau * (k + 0.3)) / 8
  plant(k % 2 === 0 ? 'lamp' : 'pool', polar(21.55, a), 0.84)
  plant('tree', polar(22.15, a + 0.2), 0.96)
  plant(k % 2 ? 'lamp' : 'tree', polar(27.5, a - 0.23), 0.8)
}
for (let k = 0; k < walkSegments; k++) {
  const a = (tau * k) / walkSegments
  plant('lamp', polar(walkRadius + 1.21, a), 0.91)
  plant(k % 3 === 0 ? 'pool' : 'tree', polar(RADIUS.city - 2.13, a + 0.02), 0.88 + (k % 4) * 0.07)
  if (k % 2 === 0) plant('tree', polar(RADIUS.city - 0.49, a + 0.11), 0.78)
}

type Conduit = { x: number; y: number; rotation: number; phase: number }
const veins: Conduit[] = []
{
  const rand = rng(64727936)
  for (let x = -6; x <= 6; x++)
    for (let y = -6; y <= 6; y++) {
      veins.push({
        x: (x + rand() * 0.7) * 12.7,
        y: (y + rand() * 0.6) * 11.1,
        rotation: (rand() - 0.5) * 1.41,
        phase: rand(),
      })
    }
  // Extend the tiling beyond the new black-zone perimeter without rerolling
  // the coordinates and variants of any existing fissure.
  const pad = Math.ceil(RADIUS.black / 11.1) + 1
  for (let x = -pad; x <= pad; x++)
    for (let y = -pad; y <= pad; y++) {
      if (Math.abs(x) <= 6 && Math.abs(y) <= 6) continue
      veins.push({
        x: (x + rand() * 0.7) * 12.7,
        y: (y + rand() * 0.6) * 11.1,
        rotation: (rand() - 0.5) * 1.41,
        phase: rand(),
      })
    }
}
/** A section of the rift floor. The molten bed lies beneath broken basalt lips.
 * These low fissures are only surface detail. Upright cover uses the server's rocks. */
function fissure(variant: number) {
  const map = maps.get(riftMaps[variant])
  if (map) {
    const { canvas, c } = plate(map.naturalWidth, map.naturalHeight)
    c.drawImage(map, 0, 0)
    return canvas
  }
  const { canvas, c, shape, path, glow, oval, grad } = plate(960, 400)
  const seed = rng(360913 + variant * 752)
  c.translate(480, 200)
  const banks: { x: number; y: number; span: number }[] = []
  const length = [26, 19, 31][variant]
  let bend = 0
  for (let i = 0; i <= length; i++) {
    const t = i / length,
      weight = Math.sin(t * Math.PI)
    bend = bend * 0.52 + (seed() - 0.5) * 78
    const x = (t - 0.5) * 802,
      y = bend + Math.sin(t * (6 + variant * 2.25) + variant * 1.7) * 31
    const span = weight ** 0.78 * (13 + seed() * 31) * (variant === 1 ? 0.66 : 1.15) + 0.5
    banks.push({ x, y, span })
  }
  const line = banks.flatMap(({ x, y }) => [x, y])
  c.lineJoin = 'round'
  path('#1417285f', 31, ...line)
  path('#0d1020', 12, ...line)
  for (let i = 0; i < length; i++) {
    const { x, y, span: w } = banks[i],
      { x: X, y: Y, span: W } = banks[i + 1]
    const light = i % 5 === 0
    shape('#100f1f', x, y - w, X, Y - W, X, Y + W, x, y + w)
    const face = grad(Math.min(y - w, Y - W) - 4, Math.max(y, Y) + 3, '#28243a', '#572333', '#ca4933')
    shape(face, x, y - w, X, Y - W, X, Y + 0.25 * W, x, y + 0.25 * w)
    // Shadowed facets and vertical scorched ridges.
    for (let n = 0; n < 4; n++) {
      const t = seed(),
        u = x + (X - x) * t,
        v = y + (Y - y) * t,
        s = w + (W - w) * t
      shape('#170f2689', u, v - s, u + s * 0.24, v - s * 0.7, u + 2, v + 0.2 * s, u - 1, v - 0.27 * s)
    }
    shape('#bc341d', x, y + 0.05 * w, X, Y + 0.05 * W, X, Y + W, x, y + w)
    shape(
      grad(Math.min(y, Y), Math.max(y + w, Y + W), '#ef4f1e', '#ff8c2c', '#ffb332'),
      x,
      y + 0.3 * w,
      X,
      Y + 0.3 * W,
      X,
      Y + 0.89 * W,
      x,
      y + 0.89 * w,
    )
    path(light ? '#fff2ac' : '#ffbd61', 1.5 + seed() * 4, x, y + 0.64 * w, X, Y + 0.64 * W)
    for (const side of [-1, 1]) {
      const k = side === -1
      const d = seed() * 28 + 12
      const a = y + side * w,
        b = Y + side * W
      const shade = grad(
        Math.min(a, b) - d,
        Math.max(a, b) + d,
        k ? '#57405414' : '#232c40',
        k ? '#323147' : '#372839',
        k ? '#182138' : '#622d3314',
      )
      shape(shade, x, a, X, b, X + 6, b + side * d * 0.84, x + 8, a + side * d)
      path(k ? '#8da3b25f' : '#e56e457a', 2.1, x, a, X, b)
      if (i > 1 && i < length - 2 && seed() < 0.28) {
        const q = d * (1 + seed()),
          dx = (seed() - 0.5) * 44
        const branch = [
          x,
          a,
          x + dx,
          a + side * q,
          x + dx - 9,
          a + side * (q + 6),
          x + dx - 2,
          a + side * (q + 19),
          x + dx - 27,
          a + side * (q + 27),
        ]
        path('#171126', 5.7, ...branch)
        path('#c35636', 1.45, ...branch)
      }
    }
    if (i % 2 === 0) glow(x, y, Math.min(110, 2.4 * w + 14), '#fe521337')
    for (let q = 0; q < 4; q++) {
      const u = x + seed() * (X - x),
        v = y + (0.5 + seed() * 0.33) * w,
        l = 1 + seed() * 6
      oval(u, v, l, l * 0.54, q % 2 ? '#ffdd7aaa' : '#8d312590')
    }
  }
  // Broken flakes and chipped beveled slabs gather along each fault.
  for (let i = 0; i < 110; i++) {
    const node = banks[Math.floor(seed() * length)]
    const x = node.x + seed() * 33,
      y = node.y + (seed() > 0.5 ? 1 : -1) * (node.span + 9 + seed() ** 2 * 72)
    const w = 1.5 + seed() ** 3 * 15
    oval(x + 3, y + 4, w * 1.3, w * 0.55, '#1212298a')
    shape(
      '#242238',
      x - w,
      y,
      x + 0.3 * w,
      y - 0.5 * w,
      x + w,
      y - 1,
      x + 0.55 * w,
      y + 0.41 * w,
      x - 0.7 * w,
      y + 0.4 * w,
    )
    shape(
      y > node.y ? '#864337' : '#646077',
      x - w,
      y - 2,
      x + 0.14 * w,
      y - 0.72 * w,
      x + 0.9 * w,
      y - 0.47 * w,
      x + 0.34 * w,
      y,
      x - 0.68 * w,
      y + 0.06 * w,
    )
  }
  grain(c, 500, 17)
  return canvas
}

/** Recessed remains of an industrial transfer line with segment joints, missing plates
 * and nested copper pipes. Flush to the walkable bed, with no phantom collision. */
function ruin(variant: number) {
  const { c, canvas, path, shape, oval, rect, grad } = plate(796, 276)
  const seed = rng(10032 + variant * 127)
  c.translate(38, 98)
  const steel = grad(-30, 57, '#654447', '#aa7063', '#50516a', '#272940', '#0e1428')
  const strip = variant % 2 ? 10 : 7
  const pos = variant % 2 ? 66 : 188
  const w = strip * 51
  for (let i = 0; i < 20; i++)
    oval(pos + seed() * w, 10 + seed() * 27, 51 + seed() * 55, 55 + seed() * 17, '#16102719')
  shape('#191627', pos - 43, 20, pos, -25, pos + w - 20, -20, pos + w + 33, 18, pos + w, 82, pos + 19, 79)
  for (let n = 0; n < 3; n++) {
    const y = -6 + n * 32
    const x1 = pos - 28 + seed() * 46,
      x2 = pos + w + seed() * 37
    rect(x1, y, x2 - x1, 23, 9, grad(y, y + 23, '#5c505e', '#817077', '#4b3647', '#2b283b', '#1a192c'))
    path('#eb9b6b94', 1.2, x1 + 4, y + 6, x2 - 6, y + 6)
  }
  for (let i = 0; i < strip; i++) {
    const x = pos + i * 51
    if (i % 5 === 1 || seed() > 0.85) continue
    rect(x, -22, 49, 107, 4, '#171d33')
    rect(x, -26, 48, 104, 4, steel)
    path('#b68c7392', 1.6, x + 1, 64, x + 1, -24, x + 45, -24)
    for (const y of [-14, 65]) for (const u of [8, 39]) oval(x + u, y, 2.4, 2.4, '#201a2e')
    for (let j = 0; j < 5; j++) rect(x + 8, j * 9, 31, 5, 2, '#1b1b2f')
    if (i === 0 || i === strip - 1)
      for (let j = 0; j < 3; j++) path('#bb6844', 4, x + 10 + j * 10, 57, x + 5 + j * 10, 50)
  }
  for (const x of [pos - 35, pos + w + 8])
    for (let i = 0; i < 38; i++) {
      const q = x + seed() * 125 - 63,
        y = seed() * 155 - 48,
        l = 2 + seed() ** 3 * 19
      shape('#19172e', q - l, y, q, y - l * 0.75, q + l, y, q + 0.3 * l, y + l * 0.54)
      shape('#59546a', q - l, y - 2, q, y - l * 0.85, q + 0.68 * l, y - l * 0.35, q - l * 0.3, y)
    }
  grain(c, 800, 14)
  return canvas
}

const bus = [18, 91, 86, 91, 128, 49, 222, 49, 274, 101, 353, 101, 387, 67, 478, 67]
const fault = [9, 113, 72, 87, 116, 104, 189, 55, 236, 72, 285, 67, 341, 95, 417, 55, 486, 61]
function buriedCable(zone: Zone) {
  const { canvas, c, path, oval, glow, shape } = plate(496, 160)
  const [, mid, sun, dark, edge, accent] = palettes[zone]
  const lava = zone === 'red' || zone === 'black'
  if (lava) {
    path(dark + '44', 49, ...fault)
    path(dark + '85', 31, ...fault)
    path(dark, 15, ...fault)
    path(edge + '8f', 8, ...fault)
    path(accent, 3, ...fault)
    for (let i = 2; i < fault.length - 2; i += 2) {
      const x = fault[i],
        y = fault[i + 1],
        d = i % 4 === 0 ? 1 : -1
      const branch = [x, y, x + 7, y + d * 18, x - 2, y + d * 24, x + 14, y + d * 41]
      path(dark, 7, ...branch)
      path(accent, 1.5, ...branch)
      glow(x, y, 40, edge + '7b')
      shape(dark, x + 23, y - d * 19, x + 43, y - d * 24, x + 38, y - d * 34, x + 22, y - d * 27)
      shape(sun, x + 22, y - d * 24, x + 29, y - d * 35, x + 38, y - d * 34, x + 34, y - d * 29)
    }
  } else {
    const alloy = sheen(c, 0, 0, 409, 64, sun, edge, mid, edge, sun)
    path(dark + '42', 22, ...bus)
    path(dark + 'c0', 12, ...bus)
    path(alloy, 9, ...bus)
    path(dark, 5, ...bus)
    path(accent, 2, ...bus)
    for (const branch of [
      [127, 49, 171, 93, 189, 93, 224, 128],
      [354, 101, 354, 118, 378, 142, 418, 142],
      [223, 49, 253, 19, 300, 19],
    ]) {
      path(dark, 7, ...branch)
      path(alloy, 4, ...branch)
      path(accent, 1.75, ...branch)
      oval(branch.at(-2)!, branch.at(-1)!, 8, 8, dark)
      oval(branch.at(-2)!, branch.at(-1)!, 5, 5, accent)
    }
    for (const k of [0, 6, 10, 14]) {
      const x = bus[k],
        y = bus[k + 1]
      oval(x + 3, y + 4, 14, 12, dark + '91')
      oval(x, y, 13, 12, dark)
      oval(x - 1, y - 1, 11, 10, alloy)
      oval(x, y, 8, 7, dark)
      oval(x - 1, y - 1, 5, 4, accent)
      glow(x, y, 30, accent + '77')
    }
  }
  return canvas
}

/** All large textures are static, owned by the scene's texture cache. Only
 * visible decorations enter the shared sprite pool and depth sort. */
export function drawTerrain(view: WorldLayers) {
  const { floor, body, texture, sorted, zone, x0, y0, w, h, z, clock, camera } = view
  const city = zone === 'city'
  const pavingTexture = texture('limestone:' + zone, () => paving(zone))
  const span = (zone === 'red' ? 24 : city ? 19 : 16) * z,
    rise = span * skew
  const left = x0 - span * Math.ceil(x0 / span),
    top = y0 - rise * Math.ceil(y0 / rise)
  for (let y = top; y < h; y += rise)
    for (let x = left; x < w; x += span) {
      floor.place(pavingTexture, x + span * 0.5, y + rise * 0.5, span + 0.65, rise + 0.65)
    }
  const visible = (x: number, y: number, r: number) => x > -r && x < w + r && y > -r && y < h + r
  const light = texture('pulsed-light', bloom)
  const add = (
    layer: Layer,
    x: number,
    y: number,
    width: number,
    height: number,
    tint: string,
    alpha: number,
    rotation = 0,
  ) => {
    layer.place(light, x, y, width * z, height * z, alpha, rotation, tint).blendMode = 'add'
  }

  const central = visible(x0, y0, z * diskWidth * 0.5)
  const hasPlaza = city || zone === 'tower' || zone === 'siege' || zone === 'vault'

  if (zone === 'red') {
    for (let i = 0; i < veins.length; i++) {
      const p = veins[i]
      const x = x0 + p.x * z * 1.37,
        y = y0 + p.y * z * skew * 1.35
      if (!visible(x, y, 11 * z)) continue
      const fragment = p.phase < 0.29
      const variant = i % 3,
        unit = z * (0.014 + p.phase * 0.006)
      const angle = p.rotation + (i % 3 === 0 ? 0.56 : 0)
      if (fragment) {
        floor.place(
          texture('quarry-remains:' + variant, () => ruin(variant)),
          x,
          y,
          796 * unit,
          276 * skew * unit,
          0.9,
          angle,
        )
      } else {
        floor.place(
          texture('fault:' + variant, () => fissure(variant)),
          x,
          y,
          960 * unit,
          400 * skew * unit,
          0.97,
          angle,
        )
        const points = vents.get(riftMaps[variant])
        if (!points) continue
        const cs = Math.cos(angle),
          sn = Math.sin(angle)
        for (let j = 0; j < points.length; j++) {
          const v = points[j]
          const px = x + (v.x * cs - v.y * sn) * unit
          const py = y + (v.x * sn + v.y * cs) * unit
          if (!visible(px, py, z * 2)) continue
          const phase = p.phase * 32 + j * 1.17
          const heat = 0.17 + 0.067 * Math.sin(clock * 1.85 + phase) + 0.026 * Math.sin(clock * 4.61 - j)
          add(floor, px, py, 4.8, 2.8, '#ff4c13', heat, angle)
          const particle = (clock * (0.38 + p.phase * 0.19) + phase) % 1
          const qx = px + z * particle * (0.24 + 0.23 * Math.sin(phase + particle * 4))
          const qy = py - z * particle * (1.12 + 0.58 * Math.cos(phase))
          const fade = Math.sin(Math.PI * particle)
          add(floor, qx, qy, 0.121, 0.19, '#ffac4e', fade * 0.88, 0.31)
          add(floor, qx, qy, 0.49, 0.52, '#fe5529', fade * 0.31)
        }
      }
    }
    return
  }
  if (!hasPlaza) {
    const rift = zone === 'black'
    const track = rift ? fault : bus
    const hue = palettes[zone][5]
    const vein = texture('biome-artery:' + zone, () => buriedCable(zone))
    const scale = z / 60
    for (const p of veins) {
      const x = x0 + p.x * z,
        y = y0 + p.y * z * skew
      if (!visible(x, y, z * 4.4)) continue
      floor.place(vein, x, y, 496 * scale, 160 * skew * scale, rift ? 0.84 : 0.72, p.rotation)
      const t = (clock * (rift ? 0.33 : 0.21) + p.phase) % 1
      const u = t * (track.length / 2 - 1),
        i = Math.floor(u) * 2,
        f = u - Math.floor(u)
      const vx = track[i + 2] - track[i],
        vy = track[i + 3] - track[i + 1]
      const dx = (track[i] - 248 + vx * f) * scale,
        dy = (track[i + 1] - 80 + vy * f) * scale * skew
      const cs = Math.cos(p.rotation),
        sn = Math.sin(p.rotation)
      const px = x + cs * dx - sn * dy,
        py = y + sn * dx + cs * dy
      const angle = p.rotation + Math.atan2(vy * skew, vx)
      const alpha = Math.sin(t * Math.PI)
      add(floor, px, py, 2.25, 0.79, hue, alpha * 0.79, angle)
      add(floor, px, py, 1.22, 0.21, hue, alpha, angle)
    }
    return
  }
  if (city) {
    const street = texture('royal-street', avenue)
    for (const { x, y, a, r, d } of streets) {
      const begin = r > 30 ? 20.5 : 10.75,
        end = r - 0.6,
        middle = (begin + end) * 0.5
      if (!visible(x0 + x * z * middle, y0 + y * z * middle, z * (end - begin) * 0.58)) continue
      floor.place(
        street,
        x0 + x * z * middle,
        y0 + y * z * middle,
        z * d * (end - begin),
        (z * 1.66 * skew) / d,
        0.58,
        a,
      )
    }
    for (const arc of quay) {
      const x = x0 + arc.x * z,
        y = y0 + arc.y * z * skew
      if (!visible(x, y, 3 * z)) continue
      // Project the two axes independently. Rotating a compressed sprite
      // would break the joins on the diagonals of the ellipse.
      const path = floor.place(texture('city-quay', concourse), x, y, 1, 1, 0.88)
      path.skew.set(arc.ax, arc.ay)
      path.scale.set(arc.sx * z, arc.sy * z)
    }
  }
  if (city && visible(x0, y0, z * 13)) {
    floor.place(texture('sun-dial', sundial), x0, y0, z * 24, z * 24 * skew)
    for (let i = 0; i < 4; i++) {
      const a = (tau * i) / 4 + clock * 0.103,
        r = (i % 2 ? 314 : 574.6) / 64
      const x = x0 + z * r * Math.cos(a),
        y = y0 + z * r * Math.sin(a) * skew
      const tilt = Math.atan2(Math.cos(a) * skew, -Math.sin(a))
      add(floor, x, y, 1.9, 0.43, '#ffa936', 0.45, tilt)
      add(floor, x, y, 0.9, 0.12, '#ffe7a2', 0.77, tilt)
    }
  } else if (central) {
    floor.place(
      texture('brass-rotunda:' + zone, () => plaza(zone)),
      x0,
      y0,
      z * diskWidth,
      z * diskWidth * skew,
      0.71,
    )
  }
  if (city) {
    // All reflections pivot about the same projected contact point as the building.
    for (const { site: p, index: i } of streets) {
      const x = x0 + p.x * z,
        y = y0 + p.y * z * skew
      if (!visible(x, y, 8 * z)) continue
      const u = (5.94 * z) / 320
      floor.place(
        texture('sundown:' + i, () => footprint(i)),
        x + 127 * u,
        y + 64 * u,
        610 * u,
        280 * u,
        0.92,
      )
    }
    const ripple = texture('basin-ripple', wave)
    for (const p of gardens) {
      const x = x0 + p.x * z,
        y = y0 + p.y * z * skew
      const unit = z * p.size
      if (x < -5.5 * unit || x > w + 2.5 * unit || y < -2.55 * unit || y > h + 4.1 * unit) continue
      const phase = p.seed * 2.4
      if (p.kind === 'pool') {
        floor.place(texture('sunken-pond', basin), x, y, 4.3 * unit, 2.285 * unit)
        for (let i = 0; i < 3; i++) {
          const t = (clock * 0.36 + i * 0.33 + phase) % 1
          const px = x + (i - 1) * 0.49 * unit,
            py = y + Math.cos(phase + i) * 0.19 * unit
          floor.place(
            ripple,
            px,
            py,
            (0.15 + t * 1.18) * unit,
            (0.07 + t * 0.45) * unit,
            0.69 * Math.sin(Math.PI * t),
          )
          const u = Math.sin(phase + clock * 1.38 + i)
          add(floor, px + u * unit * 0.26, py + 0.11 * unit, 0.83, 0.12, '#eaffed', 0.43 + u * 0.35)
        }
        continue
      }
      const tall = p.kind === 'tree'
      const size = unit / (tall ? 72 : 89)
      const shade = texture(tall ? 'shade:fig' : 'shade:lamp', () => shadow(tall))
      floor.place(shade, x + 123 * size, y + 64 * size, size * 512, size * 224, tall ? 0.32 : 0.29)
      const fade =
        p.y > camera.y &&
        (p.y - camera.y) * skew < (tall ? 4.1 : 2.8) * p.size &&
        Math.abs(p.x - camera.x) < (tall ? 1.79 : 0.71) * p.size
          ? 0.38
          : 1
      if (tall) {
        const kind = p.seed % 7 === 0 ? 2 : p.seed % 2
        const trunk = texture('fig-trunk:' + kind, () => tree(kind, false))
        const leaves = texture('fig-crown:' + kind, () => tree(kind, true))
        sorted.push({
          y: p.y,
          draw() {
            body.place(trunk, x, y, size * 256, size * 320, fade, 0, white, 282 / 320)
            const wind = 0.019 * Math.sin(clock * 1.44 + phase) + 0.009 * Math.sin(clock * 2.69 + p.x * 0.26)
            body.place(leaves, x, y, size * 256, size * 320, fade, wind, white, 282 / 320)
          },
        })
      } else {
        const lamp = texture('brass-lantern', lamppost)
        const sign =
          p.seed % 3 === 0 && Math.hypot(p.x, p.y) > 16 ? texture('aqua-arrow', hologram) : undefined
        sorted.push({
          y: p.y,
          draw() {
            const glow = 0.85 + 0.15 * Math.sin(clock * 2 + phase)
            body.place(lamp, x, y, size * 128, size * 256, fade, 0, white, 229 / 256)
            if (sign) {
              const side = p.x > 0 ? 1 : -1
              const arrow = body.place(
                sign,
                x + side * size * 52,
                y - size * (150 + 3 * Math.sin(clock * 1.58 + phase)),
                size * 102,
                size * 66,
                fade * 0.95,
              )
              arrow.scale.x *= side
            }
            add(body, x, y - 181 * size, 2.1, 2.2, '#ffad39', 0.25 * glow * fade)
            add(body, x, y - 181 * size, 1.05, 1.19, '#fff3b1', 0.31 * glow * fade)
          },
        })
      }
    }
  }
  if (central && !city) {
    const signal = palettes[zone][5]
    for (let i = 0; i < 8; i++) {
      const a = (tau * i) / 8 + clock * 0.229,
        x = Math.cos(a),
        y = Math.sin(a)
      const dx = x0 + z * x * signalRadius,
        dy = y0 + z * y * signalRadius * skew
      const angle = Math.atan2(x * skew, -y)
      const k = Math.hypot(x * skew, y)
      add(floor, dx, dy, k * 3.86, 1.04, signal, 0.95, angle)
      add(floor, dx, dy, k * 2.76, 0.36, signal, 0.85, angle)
      add(floor, dx, dy, k * 1.79, 0.129, '#feffed', 0.95, angle)
    }
  }
}
