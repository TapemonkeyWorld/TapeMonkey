import { rng } from '../../shared/world'
import { gameUrl } from '../../shared/game-path'
import type { Landmark, Zone } from '../../shared/battle-types'

/** Drop-in replacement for art.scenery. Await preloadArchitecture() during app.init.
 * Pixi anchor (0.5,261/320). One square cached texture per model. */
export type Structure = Landmark['kind'] | 'tree'
const stations = [
  'circle',
  'library',
  'lookout',
  'pixel',
  'puzzle',
  'swarm',
  'tapekit',
  'tapemonkey',
  'tapeout',
  'tapesend',
  'test1',
  'wings',
]
const models = [...stations, 'statue', 'tower', 'throne', 'gate', 'airdrop', 'ore', 'drop', 'rock', 'tree']
const foundry = ['cache', 'treasure', 'gate', 'quartz', 'basalt0', 'basalt1', 'basalt2', 'basalt3']
const sprites = new Map<string, HTMLImageElement>()
const cache = new Map<string, HTMLCanvasElement>()
let loading: Promise<void> | undefined
export function preloadArchitecture(): Promise<void> {
  return (loading ??= Promise.all(
    [...models, ...foundry.map((name) => 'foundry/' + name)].map(async (name) => {
      const image = new Image()
      image.decoding = 'async'
      image.src = gameUrl((name.startsWith('foundry/') ? '' : 'architecture/') + name + '.webp')
      try {
        await image.decode()
        sprites.set(name, image)
      } catch {
        /* Procedural fallback on unavailable asset. */
      }
    }),
  ).then(() => {}))
}
export function scenery(kind: Structure, zone: Zone, index = 0): HTMLCanvasElement {
  const name = kind === 'station' ? stations[index] || stations[0] : kind
  const key =
    name +
    (kind === 'rock' || kind === 'ore' || kind === 'tree' ? zone : '') +
    (kind === 'rock' && (zone === 'red' || zone === 'black') ? index % 4 : '')
  const cached = cache.get(key)
  if (cached) return cached
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 512
  const c = canvas.getContext('2d')!
  c.scale(1.6, 1.6)
  const image = sprites.get(name)
  c.imageSmoothingQuality = 'high'
  const paint = () => {
    c.clearRect(0, 0, 320, 320)
    draw(c, kind, zone, index, sprites.get(name))
  }
  paint()
  if (!image) void preloadArchitecture().then(paint)
  cache.set(key, canvas)
  return canvas
}
export const architecture = scenery
/** Ground layer only. The contact point is (178,76). Both silhouette projections
 * come from the actual local building so their footprint survives zoom and pan. */
export function footprint(index: number) {
  const model = scenery('station', 'city', index)
  const make = () => {
    const el = document.createElement('canvas')
    el.width = 610
    el.height = 280
    return el.getContext('2d')!
  }
  const work = make(),
    out = make()
  function project(dx: number, dy: number) {
    work.save()
    work.transform(1, 0, dx, dy, 178, 76)
    work.drawImage(model, -160, -261, 320, 320)
    work.restore()
  }
  project(0, -0.54)
  const reflection = work.createLinearGradient(0, 76, 0, 214)
  reflection.addColorStop(0, '#181a29b0')
  reflection.addColorStop(0.6, '#181a2930')
  reflection.addColorStop(1, '#181a2900')
  work.globalCompositeOperation = 'destination-in'
  work.fillStyle = reflection
  work.fillRect(0, 0, 610, 280)
  out.filter = 'blur(3px) saturate(.48)'
  out.globalAlpha = 0.42
  out.drawImage(work.canvas, 0, 0)
  work.globalCompositeOperation = 'source-over'
  work.clearRect(0, 0, 610, 280)
  project(-1.05, -0.54)
  const gradient = work.createLinearGradient(154, 76, 530, 211)
  gradient.addColorStop(0, '#282537cc')
  gradient.addColorStop(0.54, '#352e446b')
  gradient.addColorStop(1, '#53475900')
  work.globalCompositeOperation = 'source-in'
  work.fillStyle = gradient
  work.fillRect(0, 0, 610, 280)
  out.filter = 'blur(7px)'
  out.globalAlpha = 0.39
  out.drawImage(work.canvas, 0, 0)
  out.filter = 'blur(1px)'
  out.globalAlpha = 0.18
  out.drawImage(work.canvas, 0, 0)
  return out.canvas
}

type Context = CanvasRenderingContext2D
const tau = 2 * Math.PI
/** Reusable projected scan texture. Rotation in Pixi's sprite layer, no per-frame canvas work. */
export function radarSprite() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 160
  const c = canvas.getContext('2d')!
  c.translate(80, 80)
  const g = c.createConicGradient(0, 0, 0)
  g.addColorStop(0, '#6cfff500')
  g.addColorStop(0.72, '#6cfff500')
  g.addColorStop(1, '#88ffffda')
  c.fillStyle = g
  c.beginPath()
  c.arc(0, 0, 72, 0, tau)
  c.fill()
  c.strokeStyle = '#a4fff9'
  c.lineWidth = 2
  c.beginPath()
  c.moveTo(0, 0)
  c.lineTo(72, 0)
  c.stroke()
  for (const r of [16, 43, 72]) {
    c.strokeStyle = '#9ffff68a'
    c.beginPath()
    c.arc(0, 0, r, 0, tau)
    c.stroke()
  }
  return canvas
}
function glaze(c: Context, x: number, y: number, w: number, h: number, color: string, tilt = 0) {
  c.save()
  c.translate(x, y)
  c.rotate(tilt)
  c.scale(w, h)
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1)
  g.addColorStop(0, color)
  g.addColorStop(1, color.slice(0, 7) + '00')
  c.fillStyle = g
  c.fillRect(-1, -1, 2, 2)
  c.restore()
}
function fallback(c: Context, kind: Structure, i: number, light: string) {
  const line = (x: number, y: number, x1: number, y1: number, w: number, tint: string) => {
    c.lineCap = 'round'
    c.strokeStyle = tint
    c.lineWidth = w
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(x1, y1)
    c.stroke()
  }
  const slab = (x: number, y: number, r: number, h: number, gold = false) => {
    const polygon = (fill: string | CanvasGradient, ...v: number[]) => {
      c.beginPath()
      c.moveTo(v[0], v[1])
      for (let n = 2; n < v.length; n += 2) c.lineTo(v[n], v[n + 1])
      c.closePath()
      c.fillStyle = fill
      c.fill()
    }
    const d = r * 0.36,
      face = c.createLinearGradient(x - r, y, x, y + h)
    face.addColorStop(0, gold ? '#ffe6ac' : '#f8e4bf')
    face.addColorStop(1, gold ? '#9a5630' : '#9a847b')
    const side = c.createLinearGradient(x, y, x + r, y + h)
    side.addColorStop(0, '#5f5162')
    side.addColorStop(1, '#15121e')
    polygon(face, x - r, y, x, y + d, x, y + h + d, x - r, y + h)
    polygon(side, x + r, y, x, y + d, x, y + h + d, x + r, y + h)
    polygon(gold ? '#ffd081' : '#fff4df', x - r, y, x, y - d, x + r, y, x, y + d)
    line(x - r, y, x, y + d, 2, '#fffaeb')
    line(x, y + d, x + r, y, 1.5, '#ffdfb6')
    if (h > 29)
      for (let n = 1; n <= 5; n++) {
        const t = r * (0.09 + n * 0.14)
        line(x + t, y + d - t * 0.36 + 7, x + t, y + d - t * 0.36 + h - 8, Math.max(2, r * 0.05), light)
      }
  }
  slab(160, 220, 126, 10, true)
  if (kind === 'gate') {
    const g = c.createLinearGradient(70, 34, 230, 219)
    g.addColorStop(0, '#ffefd4')
    g.addColorStop(0.48, '#b97c46')
    g.addColorStop(1, '#302133')
    for (const [r, w, color] of [
      [87, 26, g],
      [78, 7, light],
      [104, 3, '#ffdd97'],
    ] as const) {
      c.strokeStyle = color
      c.lineWidth = w
      c.beginPath()
      c.arc(160, 141, r, 0, tau)
      c.stroke()
    }
    for (const x of [79, 241]) slab(x, 192, 35, 48)
  } else if (kind === 'ore' || kind === 'drop' || kind === 'rock' || kind === 'tree') {
    for (let k = -2; k <= 2; k++) {
      const x = 160 + 39 * k,
        y = 85 + Math.abs(k) * 31
      slab(x, y, 42, 241 - y, k % 2 === 0)
      glaze(c, x, y, 38, 38, kind === 'tree' ? '#c7ec60dc' : light + 'c3')
    }
  } else if (kind === 'statue') slab(160, 184, 97, 35)
  else if (kind === 'airdrop') {
    slab(160, 125, 103, 85, true)
    slab(160, 109, 110, 19)
  } else {
    const stories = 2 + (i % 2)
    for (let k = 0; k < stories; k++) {
      const r = 98 - k * 17,
        y = 166 - k * 55,
        x = 160 + k * ((i % 3) - 1) * 13
      slab(x, y, r, 53)
      slab(x, y - 6, r + 4, 8, true)
    }
  }
}
/** Architectural foundation at the local contact plane. The broad bevel and a
 * narrow bronze footing close the transparent gaps under the source meshes. */
function foundation(c: Context, model?: HTMLImageElement) {
  c.save()
  const finish = (...colors: string[]) => {
    const g = c.createLinearGradient(17, 226, 298, 273)
    colors.forEach((q, i) => g.addColorStop(i / (colors.length - 1), q))
    return g
  }
  glaze(c, 163, 251, 154, 65, '#20152cd4')
  const base = (y: number, rx: number, ry: number, fill: CanvasGradient | string) => {
    c.fillStyle = fill
    c.beginPath()
    c.ellipse(160, y + 3, rx, ry, 0, 0, tau)
    c.fill()
  }
  const gold = finish('#6e4832', '#f4cc7b', '#c5904b', '#846147', '#403633', '#957249')
  const metal = finish('#705242', '#907357', '#5b514b', '#263134', '#132b32')
  const limestone = finish('#f0dec3', '#d9c7b1', '#af9d8e', '#626064')
  base(228, 144, 60, '#45352c')
  base(226, 144, 60, gold)
  base(224, 144, 60, metal)
  base(219, 144, 60, gold)
  base(218, 143, 59, limestone)
  base(218, 137, 56, '#705a4e')
  base(217, 135, 55, metal)
  base(214, 135, 55, gold)
  base(213, 135, 55, limestone)
  if (model) {
    c.clip()
    c.globalAlpha = 0.52
    c.filter = 'brightness(.1) saturate(.8) blur(3px)'
    c.drawImage(model, 12, 6, 300, 300)
    c.globalAlpha = 0.74
    c.filter = 'brightness(.33)'
    c.drawImage(model, 11, 3, 300, 300)
  }
  c.restore()
}

/** Silhouette fits the same radius as the physical rock. Broken lateral
 * strata, copper seams and a blue skylight separate the walkable floor. */
function outcrop(c: Context, index: number) {
  const rand = rng(471052 + index * 71)
  const face = (fill: string | CanvasGradient, ...points: number[]) => {
    c.beginPath()
    c.moveTo(points[0], points[1])
    for (let n = 2; n < points.length; n += 2) c.lineTo(points[n], points[n + 1])
    c.closePath()
    c.fillStyle = fill
    c.fill()
  }
  function stroke(tint: string, w: number, ...p: number[]) {
    c.strokeStyle = tint
    c.lineWidth = w
    c.beginPath()
    c.moveTo(p[0], p[1])
    for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1])
    c.stroke()
  }
  c.save()
  if (index % 2 === 1) {
    c.translate(320, 0)
    c.scale(-1, 1)
  }
  glaze(c, 164, 247, 153, 67, '#080916ec')
  glaze(c, 164, 248, 146, 48, '#070817fb')
  glaze(c, 207, 268, 110, 32, '#100c21a3', 0.2)
  c.lineJoin = 'round'
  const column = (x: number, y: number, r: number, h: number, heat = false) => {
    const top = y - h,
      dx = r * (rand() - 0.44) * 0.49
    const rim: number[][] = []
    const sides = 6 + Math.floor(rand() * 3)
    for (let k = 0; k < sides; k++) {
      const a = ((k + 0.15) * tau) / sides
      rim.push([Math.cos(a) * r * (rand() * 0.25 + 0.73), Math.sin(a) * r * 0.49 * (rand() * 0.32 + 0.8)])
    }
    const crest = rim.map(([u, v]) => [x + dx + u * 0.89, top + v + u * 0.18 + rand() * 7])
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides
      if (rim[j][0] >= rim[i][0]) continue
      const [u, v] = crest[i],
        [a, b] = crest[j]
      const left = (u + a) * 0.5 < x
      const A = [x + rim[j][0], y + rim[j][1]],
        B = [x + rim[i][0], y + rim[i][1]]
      const gradient = c.createLinearGradient(u, v, u, y + 20)
      gradient.addColorStop(0, left ? '#8b5b5d' : '#49465f')
      gradient.addColorStop(0.36, left ? '#493044' : '#242337')
      gradient.addColorStop(1, heat ? '#7e302e' : '#150f21')
      face(gradient, u, v, a, b, ...A, ...B)
      face('#1014296e', u, v, ...B, ...A, a + (u - a) * 0.38, b + h * 0.45)
      const levels = 2 + Math.round(h / 40)
      for (let j = 1; j < levels; j++) {
        const t = j / levels,
          sx = u + (B[0] - u) * t,
          sy = v + (B[1] - v) * t,
          ex = a + (A[0] - a) * t,
          ey = b + (A[1] - b) * t
        const pts = [sx, sy, sx * 0.6 + ex * 0.4, sy * 0.6 + ey * 0.4 + rand() * 5, ex, ey]
        stroke('#11102184', 1.7, ...pts)
        if (heat && j === levels - 1) stroke('#ff9d50', 2.7, ...pts)
      }
      stroke(left ? '#f99a68a3' : '#9aabcb8a', 1.7, u, v, ...B)
      if (heat && left && h > 35) {
        stroke('#ff7b3e', 2.9, a, b, ...A)
        stroke('#ffc27a', 1.45, a, b, (a + A[0]) * 0.5, (b + A[1]) * 0.5)
        glaze(c, a, b, 26, 38, '#ff50285f')
      }
    }
    const stone = c.createLinearGradient(x - r, top - r * 0.47, x + r, top + r * 0.34)
    stone.addColorStop(0, heat ? '#d07a59' : '#ccc0c6')
    stone.addColorStop(0.29, heat ? '#875356' : '#8586a5')
    stone.addColorStop(1, '#585476')
    face(stone, ...crest.flat())
    for (let i = 0; i < 3; i++) {
      const [x1, y1] = crest[i],
        [x2, y2] = crest[i + 1]
      face('#a198aa26', x1, y1, x2, y2, x + dx, top)
      stroke(heat ? '#ffba81b5' : '#dee1febe', 1.8, x1, y1, x2, y2)
    }
    for (let n = 0; n < 8; n++) {
      const u = x + dx + (rand() - 0.5) * r * 0.74,
        v = top + (rand() - 0.5) * r * 0.41
      stroke('#1b17252f', 1 + rand() * 2, u, v, u + rand() * r * 0.35, v - 3)
    }
  }
  if (index === 0) {
    column(98, 209, 68, 92, true)
    column(158, 203, 78, 132)
    column(228, 227, 59, 75)
  } else if (index === 1) {
    // The exposed edges of a tilted slab cool to slate above the hot seam.
    column(103, 213, 82, 85, true)
    column(181, 224, 92, 74)
    column(239, 234, 57, 53)
    for (let k = 0; k < 3; k++) {
      c.save()
      c.translate(120 + k * 44, 220 + k * 7)
      c.rotate(0.34 + k * 0.1)
      const high = [103, 150, 89][k]
      const g = c.createLinearGradient(-28, -high, 28, 0)
      g.addColorStop(0, '#978a9e')
      g.addColorStop(0.18, '#4e4c6c')
      g.addColorStop(1, '#282237')
      face(g, -42, -9, -34, -high, -17, -high - 11, 12, -high + 3, 27, -8, 7, 23)
      face('#252138', 12, -high + 3, 29, -high + 14, 47, -28, 7, 23)
      face('#a49eae', -34, -high, -9, -high - 23, 29, -high + 14, 12, -high + 3)
      stroke('#ff875d', 2.9, -40, -15, -34, -high, -9, -high - 23)
      stroke('#c7b9c6ad', 2, -34, -high, 12, -high + 3, 18, -high * 0.64)
      for (let j = 1; j <= 4; j++)
        stroke(
          '#16192c9d',
          1.5,
          -30,
          (-high * j) / 6,
          -17,
          9 - (high * j) / 6,
          -13,
          7 - (high * j) / 6,
          7,
          15 - (high * j) / 6,
        )
      c.restore()
    }
  } else if (index === 2) {
    column(99, 212, 58, 134, true)
    column(166, 198, 58, 125)
    column(237, 228, 66, 83, true)
  } else {
    // A broken pressure bulkhead, including its recessed, still-hot cooling fins.
    column(116, 208, 87, 76)
    column(229, 222, 72, 56, true)
    c.save()
    c.translate(49, 125)
    c.transform(1, 0.19, -0.05, 1, 0, 0)
    const steel = c.createLinearGradient(0, -25, 170, 95)
    steel.addColorStop(0, '#9795a4')
    steel.addColorStop(0.5, '#474b66')
    steel.addColorStop(1, '#222435')
    face('#252238', 172, -6, 203, -47, 212, -34, 214, 56, 168, 106)
    face(steel, 0, 2, 51, -44, 203, -47, 173, 2)
    stroke('#e5c8a5', 2, 11, 0, 171, 0, 201, -46)
    for (let i = 0; i < 4; i++) stroke('#283048', 4, 38 + i * 34, -3, 82 + i * 30, -42)
    face(steel, -6, 16, 7, 0, 170, 0, 177, 14, 177, 99, 155, 112, 22, 112, -6, 92)
    face('#151327', 13, 20, 139, 20, 152, 33, 152, 92, 24, 92, 13, 80)
    const fire = c.createLinearGradient(70, 32, 70, 90)
    fire.addColorStop(0, '#802034')
    fire.addColorStop(1, '#ff8737')
    c.fillStyle = fire
    c.fillRect(28, 29, 111, 56)
    for (let k = 0; k < 7; k++) {
      const u = 28 + k * 16
      face(steel, u, 29, u + 12, 29, u + 7, 85, u - 4, 85)
      stroke('#ffad68', 1.5, u + 11, 49, u + 7, 85)
    }
    for (let k = 0; k < 6; k++) stroke('#df955a', 6, 22 + k * 18, 13, 31 + k * 18, 4)
    for (const x of [7, 160])
      for (const y of [13, 88]) {
        c.fillStyle = '#9d858b'
        c.beginPath()
        c.arc(x, y, 4, 0, tau)
        c.fill()
      }
    glaze(c, 81, 78, 74, 37, '#ff63294d')
    c.restore()
  }
  if (index === 2) {
    // Redundant coolant header seated in a broken cradle across the boulders.
    c.save()
    c.translate(76, 161)
    c.rotate(-0.13)
    c.scale(1.18, 1.38)
    const tube = (y: number, x: number, w: number) => {
      const g = c.createLinearGradient(0, y - 13, 0, y + 13)
      g.addColorStop(0, '#868aa8')
      g.addColorStop(0.21, '#a3a7bf')
      g.addColorStop(0.48, '#5c4d5c')
      g.addColorStop(0.87, '#18172b')
      g.addColorStop(1, '#813934')
      c.fillStyle = g
      c.fillRect(x, y - 13, w, 26)
      for (let j = 0; j < 2; j++) {
        const a = x + w * 0.18 + j * w * 0.54
        c.fillStyle = '#212038'
        c.fillRect(a - 2, y - 15, 13, 30)
        c.fillStyle = g
        c.fillRect(a, y - 15, 8, 30)
        stroke('#ffc776', 1.6, a + 2, y - 11, a + 2, y - 3)
      }
      const cap = (r: number, color: string) => {
        c.fillStyle = color
        c.beginPath()
        c.ellipse(x + w, y, r * 0.46, r, 0, 0, tau)
        c.fill()
      }
      cap(13, '#e28851')
      cap(11, '#76282e')
      cap(9, '#271a2a')
      cap(6, '#ff622a')
      glaze(c, x + w, y, 15, 17, '#ff704684')
    }
    tube(0, 0, 139)
    tube(23, 0, 115)
    c.restore()
  }
  if (index !== 1) column(65, 241, 45, index === 2 ? 54 : 31)
  column(138, 251, 42, index === 0 ? 64 : 27, true)
  column(192, 255, 31, index === 1 ? 59 : 27)
  column(248, 243, 33, index === 3 ? 46 : 31, true)
  stroke('#fe5e1b', 3.2, 83, 249, 112, 261, 121, 260, 147, 268, 165, 264)
  stroke('#ffcb75', 1.25, 91, 251, 112, 261, 120, 260, 147, 268, 165, 264)
  glaze(c, 122, 252, 72, 35, '#ff621f7a', 0.21)
  for (let k = 0; k < 21; k++) {
    const a = rand() * Math.PI
    column(160 + Math.cos(a) * 129, 232 + Math.sin(a) * 51, rand() * 8 + 3, rand() * 12 + 4)
  }
  glaze(c, 117, 226, 56, 24, '#ff551b4d', -0.55)
  c.restore()
}

export function welcomeTreasure(fallback: () => HTMLCanvasElement) {
  const source = sprites.get('foundry/treasure')
  if (!source) return fallback()
  const plate = document.createElement('canvas')
  plate.width = plate.height = 512
  const ctx = plate.getContext('2d')!
  ctx.drawImage(source, 0, 0, 512, 512)
  glaze(ctx, 226, 291, 99, 71, '#ffdb6370')
  return plate
}
function draw(
  c: CanvasRenderingContext2D,
  kind: Structure,
  zone: Zone,
  index: number,
  model?: HTMLImageElement,
) {
  const forge = sprites.get(
    kind === 'rock' && (zone === 'red' || zone === 'black')
      ? 'foundry/basalt' + (index % 4)
      : kind === 'gate'
        ? 'foundry/gate'
        : kind === 'ore'
          ? 'foundry/quartz'
          : kind === 'airdrop'
            ? 'foundry/cache'
            : '',
  )
  if (forge) {
    glaze(c, 180, 264, 144, 52, '#08070fde', 0.06)
    const gate = kind === 'gate'
    if (gate) {
      // The projected aperture centre follows the baked lens, including its pitch.
      glaze(c, 160, 141, 92, 95, '#012e38fb')
      glaze(c, 160, 141, 82, 84, '#066d74dd')
    }
    c.drawImage(forge, 0, 7, 320, 320)
    glaze(c, 155, 257, 151, 36, gate ? '#1fbdb935' : kind === 'ore' ? '#ff9c2874' : '#fc63112b')
    return
  }
  if (zone === 'red' && kind === 'rock') {
    outcrop(c, index % 4)
    return
  }
  const glow =
    kind === 'gate'
      ? '#83ff95'
      : kind === 'airdrop' || kind === 'drop'
        ? '#ffcd48'
        : kind === 'station' && index % 3 === 0
          ? '#ffcb74'
          : '#95ecde'
  c.save()
  if (model) {
    if (kind === 'station') foundation(c, model)
    if (kind === 'station') c.filter = 'saturate(.79) contrast(1.115) brightness(.94)'
    if (kind === 'station') c.drawImage(model, 10, 2, 300, 300)
    else c.drawImage(model, 0, 0, 320, 320)
    c.filter = 'none'
    c.globalCompositeOperation = 'source-atop'
    const key = c.createLinearGradient(44, 58, 288, 236)
    key.addColorStop(0, '#ffc88340')
    key.addColorStop(0.48, '#ecaa6208')
    key.addColorStop(0.76, '#1830323d')
    key.addColorStop(1, '#17182a85')
    c.fillStyle = key
    c.fillRect(0, 0, 320, 320)
    if (kind === 'rock' || kind === 'ore') {
      c.fillStyle =
        (
          { red: '#ff794639', black: '#5922ba70', yellow: '#e6973a50', green: '#33db9b43' } as Record<
            string,
            string
          >
        )[zone] || '#3f3d9642'
      c.fillRect(0, 0, 320, 320)
    }
  } else fallback(c, kind, index, glow)
  c.globalCompositeOperation = 'destination-over'
  // Shadow and ambient occlusion are composited once under the real alpha silhouette.
  glaze(c, 202, 266, 114, 33, '#29273d63', 0.19)
  glaze(c, 161, 256, 155, 57, '#241d3082')
  glaze(c, 164, 257, 109, 25, '#23172f9e')
  c.restore()
  if (kind === 'station') {
    const lamp = [
      [181, 141],
      [156, 162],
      [198, 129],
      [192, 145],
      [150, 168],
      [156, 169],
      [174, 163],
      [205, 159],
      [155, 166],
      [198, 166],
      [135, 152],
      [179, 147],
    ][index] || [158, 152]
    c.save()
    c.translate(...(lamp as [number, number]))
    c.rotate(index % 3 === 1 ? 0.22 : -0.17)
    c.globalCompositeOperation = 'screen'
    glaze(c, 0, 0, 52, 20, glow + '65')
    for (let i = -2; i <= 2; i++) {
      c.fillStyle = glow
      c.beginPath()
      c.roundRect(i * 6, -1, 4, 2.8, 1)
      c.fill()
    }
    c.restore()
  } else if (kind === 'gate') {
    glaze(c, 159, 143, 82, 79, '#34e6b893')
    glaze(c, 159, 143, 39, 42, '#e2fff477')
  } else if (kind === 'tower' || kind === 'airdrop' || kind === 'ore' || kind === 'drop') {
    glaze(
      c,
      kind === 'airdrop' ? 134 : 160,
      kind === 'tower' ? 74 : kind === 'airdrop' ? 174 : 137,
      65,
      78,
      glow + '6f',
    )
  }
}
