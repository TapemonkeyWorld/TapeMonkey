import { FAMILIES, type Family, type Rarity } from '../../shared/battle-types'
import { clamp } from '../../shared/world'
import { plate, tau, random } from './art'

const assets = import.meta.glob<string>('./media/*.webp', { eager: true, import: 'default' })
export const metal: Record<Rarity, string> = {
  N: '#a9b5c6',
  R: '#68d8ff',
  SR: '#bd7bff',
  SSR: '#ffbf36',
  MYTHIC: '#ff1846',
}
export type Figure = { source: HTMLCanvasElement; shadow: HTMLCanvasElement; ratio: number }

function matte(image: HTMLCanvasElement) {
  const { canvas, c } = plate(image.width, image.height)
  c.drawImage(image, 0, 0)
  c.globalCompositeOperation = 'source-in'
  c.fillStyle = '#fff'
  c.fillRect(0, 0, image.width, image.height)
  return canvas
}

/** The eight source renders already have transparency. Ignore their varying
 * print margins and ground shadows, preserving each silhouette's aspect. */
export function cut(image: HTMLImageElement | HTMLCanvasElement): Figure {
  const w = image.width,
    h = image.height
  const { c } = plate(w, h)
  c.drawImage(image, 0, 0)
  const p = c.getImageData(0, 0, w, h).data
  let l = w,
    r = 0,
    t = h,
    b = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++)
      if (p[(y * w + x) * 4 + 3] > 115) {
        l = Math.min(l, x)
        r = Math.max(r, x)
        t = Math.min(t, y)
        b = Math.max(b, y)
      }
  }
  if (r <= l || b <= t) {
    l = 0
    r = w
    t = 0
    b = h
  }
  const size = 320,
    width = Math.ceil((size * (r - l + 6)) / (b - t + 6))
  const a = plate(width, size)
  a.c.imageSmoothingQuality = 'high'
  a.c.drawImage(image, l - 3, t - 3, r - l + 6, b - t + 6, 0, 0, width, size)
  // Warm upper-left rim with cooler shaded hems. Leave the fur details intact.
  const warmth = a.c.createLinearGradient(0, 0, width, size)
  warmth.addColorStop(0, '#fff6be4c')
  warmth.addColorStop(0.45, '#ffc45104')
  warmth.addColorStop(1, '#120b2b39')
  a.c.globalCompositeOperation = 'source-atop'
  a.c.fillStyle = warmth
  a.c.fillRect(0, 0, width, size)
  const shade = plate(240, 104)
  // Project the silhouette forward and to the right from the soles, then
  // feather the projection once in texture space, not on the GPU per frame.
  const blurred = plate(240, 104)
  blurred.c.setTransform(123 / size, 0, -0.212, -0.144, 80 + size * 0.212 - (width * 61.5) / size, 74)
  blurred.c.drawImage(matte(a.canvas), 0, 0)
  shade.c.filter = 'blur(4px)'
  shade.c.drawImage(blurred.canvas, 0, 0)
  return { source: a.canvas, shadow: shade.canvas, ratio: width / size }
}

let loading: Promise<Record<Family, Figure>> | undefined
export function preloadFigures(): Promise<Record<Family, Figure>> {
  return (loading ??= Promise.all(
    FAMILIES.map(async (family) => {
      const image = new Image()
      image.decoding = 'async'
      image.src = assets['./media/' + family + '.webp']
      try {
        await image.decode()
        return cut(image)
      } catch {
        return undefined
      }
    }),
  ).then((figures) => {
    const fallback = figures.find((f) => f !== undefined)
    if (!fallback) {
      loading = undefined
      throw new Error('角色资源暂不可用 / Cast images unavailable')
    }
    return Object.fromEntries(FAMILIES.map((f, i) => [f, figures[i] ?? fallback])) as Record<Family, Figure>
  }))
}

/** Filmed bronze material ramp. It retains the original render's normals
 * encoded in its highlights, including each individual hair and reflection. */
const goldRamp = [
  [30, 27, 32],
  [79, 47, 28],
  [136, 80, 28],
  [187, 123, 53],
  [220, 167, 78],
  [242, 210, 142],
  [255, 246, 214],
]
export function gild(figure: Figure) {
  const { source } = figure
  const { canvas, c } = plate(source.width, source.height)
  c.drawImage(source, 0, 0)
  const pixels = c.getImageData(0, 0, canvas.width, canvas.height)
  const p = pixels.data
  // Bronze should retain detail on dark coats and light robes alike.
  let count = 0,
    sum = 0,
    square = 0
  for (let i = 0; i < p.length; i += 16) {
    if (p[i + 3] < 128) continue
    const v = (p[i] * 0.305 + p[i + 1] * 0.587 + p[i + 2] * 0.108) / 255
    count++
    sum += v
    square += v * v
  }
  const mean = sum / Math.max(1, count)
  const gain = clamp(0.19 / Math.sqrt(Math.max(0.001, square / Math.max(1, count) - mean * mean)), 0.73, 1.48)
  for (let i = 0; i < p.length; i += 4) {
    if (!p[i + 3]) continue
    const x = ((i / 4) % canvas.width) / canvas.width,
      y = i / 4 / canvas.width / canvas.height
    const v = (p[i] * 0.305 + p[i + 1] * 0.587 + p[i + 2] * 0.108) / 255
    const power =
      0.46 +
      (v - mean) * gain +
      0.095 * (1 - x) +
      0.07 * (0.5 - y) +
      0.085 * Math.pow(Math.max(0, Math.cos(11 * x + 6 * y - 3.3)), 6)
    const pos = clamp(power, 0, 0.999) * 6,
      band = Math.floor(pos)
    for (let j = 0; j < 3; j++)
      p[i + j] = goldRamp[band][j] + (goldRamp[band + 1][j] - goldRamp[band][j]) * (pos - band)
  }
  c.putImageData(pixels, 0, 0)
  return canvas
}

/** Moving diagonal specular reflection. Generate small alpha strips, leave
 * the detailed sculpture and the cached source untouched. */
export function glint(figure: Figure, step: number) {
  const { canvas, c } = plate(Math.round(figure.ratio * 144), 144)
  c.drawImage(figure.source, 0, 0, canvas.width, canvas.height)
  c.globalCompositeOperation = 'source-in'
  const x = ((canvas.width + 100) * step) / 17 - 30
  const g = c.createLinearGradient(x - 23, 0, x + 23, 18)
  for (const [offset, alpha] of [
    [0, 0],
    [0.25, 0.13],
    [0.46, 0.79],
    [0.55, 0.85],
    [0.66, 0.32],
    [1, 0],
  ]) {
    g.addColorStop(offset, 'rgba(255,243,172,' + alpha + ')')
  }
  c.fillStyle = g
  c.fillRect(0, 0, canvas.width, canvas.height)
  return canvas
}
export const hitMask = (f: Figure) => matte(f.source)

/** Very narrow current running through the recessed glass, including a
 * coloured core that stays visible against pale stone in direct sunlight. */
export function runningLight() {
  const { canvas, c, oval } = plate(1224, 1224)
  const signal = c.createConicGradient(0, 612, 612)
  const corona = c.createConicGradient(0, 612, 612)
  for (let i = 0; i < 4; i++) {
    for (const [p, color, soft] of [
      [0, '#68ce7770', '#a7e93800'],
      [0.36, '#a5ec587c', '#87ef4909'],
      [0.75, '#b4fa31d9', '#a3f1427b'],
      [0.945, '#d6ff56ff', '#d0ff79ab'],
      [0.962, '#ecffb9ff', '#c4fb549e'],
      [0.992, '#b1f95490', '#a5ee3668'],
      [1, '#68ce7770', '#a7e93800'],
    ] as const) {
      signal.addColorStop((i + p) / 4, color)
      corona.addColorStop((i + p) / 4, soft)
    }
  }
  c.filter = 'blur(7px)'
  oval(612, 612, 581, 581, 'transparent', corona, 18)
  c.filter = 'none'
  oval(612, 612, 581, 581, 'transparent', signal, 4.9)
  return canvas
}

export function medal(rarity: Rarity) {
  const { canvas, c, oval } = plate(256, 106)
  const tint = metal[rarity]
  const shade = rarity === 'SSR' ? '#91460a' : rarity === 'MYTHIC' ? '#8c1035' : '#243040'
  const steel = c.createLinearGradient(18, 11, 233, 75)
  ;[shade, tint, '#fff', tint, shade, tint, '#fffef9', tint, shade].forEach((color, i) =>
    steel.addColorStop(i / 8, color),
  )
  c.shadowBlur = 10
  c.shadowColor = tint
  oval(128, 54, 107, 36, '#2417285b', shade, 11)
  c.shadowBlur = 0
  oval(128, 50, 107, 36, tint + '16', steel, 9)
  oval(128, 49, 109, 36, '#00000000', '#fcfdff99', 1.6)
  oval(128, 51, 97, 30, '#00000000', tint, 3.2)
  c.setLineDash([1, 7, 7, 7])
  oval(128, 52, 90, 26, '#00000000', '#ffffff99', 1.7)
  c.setLineDash([])
  for (let k = 0; k < 12; k++) {
    const a = (k * tau) / 12
    c.save()
    c.translate(128 + Math.cos(a) * 107, 50 + Math.sin(a) * 36)
    c.rotate(Math.atan2(Math.sin(a) * 3, Math.cos(a)))
    c.fillStyle = k % 3 ? '#fcffff' : '#fffae7'
    c.fillRect(-4, -1, 8, 2)
    c.restore()
  }
  return canvas
}

export function lightning(step: number) {
  const { canvas, c, path } = plate(248, 144)
  const rand = random(47 + step)
  c.shadowBlur = 6
  c.shadowColor = metal.MYTHIC
  for (let i = 0; i < 5; i++) {
    const a = (tau * i) / 5 + step * 0.67
    const pts: number[] = []
    for (let j = 0; j <= 9; j++) {
      const t = a + j * 0.106,
        r = 1 + rand() * 0.12
      pts.push(124 + 103 * Math.cos(t) * r, 87 + 32 * Math.sin(t) * r - (j > 0 && j < 9 ? rand() ** 3 * 23 : 0))
    }
    path('#ff1642', 5, ...pts)
    path('#fff5e6', 1.6, ...pts)
  }
  return canvas
}

export function contact() {
  const { canvas, c, oval } = plate(164, 76)
  const g = c.createRadialGradient(82, 38, 0, 82, 38, 79)
  g.addColorStop(0, '#120d21ec')
  g.addColorStop(0.36, '#181321be')
  g.addColorStop(0.72, '#1c132b5d')
  g.addColorStop(1, '#1b112b00')
  c.translate(0, 21)
  c.scale(1, 0.45)
  oval(82, 38, 80, 80, g)
  return canvas
}

export function pedestal() {
  const { canvas, c, oval, path, shape } = plate(360, 202)
  const gradient = (...colors: string[]) => {
    const gr = c.createLinearGradient(16, 0, 344, 0)
    colors.forEach((v, i) => gr.addColorStop(i / (colors.length - 1), v))
    return gr
  }
  const marble = gradient('#b4aec5', '#fbf7ef', '#fffef7', '#ddd6c9', '#aaa4a3', '#898491', '#5c586f')
  const trim = gradient('#ac6027', '#fff597', '#ffdd6a', '#fcb942', '#b96612', '#fcdb83', '#733a14')
  const base = gradient('#141526', '#4d4c61', '#26223e', '#322542', '#101421')
  const cylinder = (w: number, y: number, depth: number, color: CanvasGradient) => {
    const r = w * 0.28
    oval(180, y + depth, w, r, color)
    c.fillStyle = color
    c.fillRect(180 - w, y, w * 2, depth)
    oval(180, y, w, r, color, '#fff4cc93', 1.5)
  }
  cylinder(167, 120, 19, base)
  cylinder(168, 118, 7, trim)
  cylinder(157, 108, 9, marble)
  cylinder(144, 83, 23, base)
  cylinder(144, 80, 6, trim)
  cylinder(138, 55, 22, marble)
  const rnd = random(719)
  for (let i = 0; i < 46; i++) {
    const x = 45 + 270 * rnd(),
      y = 57 + 39 * Math.sqrt(1 - ((x - 180) / 138) ** 2)
    path(i % 2 ? '#725d572c' : '#ffffff60', 1, x, y, x + 6, y + 11, x + 4, y + 12, x + 9, y + 17)
  }
  cylinder(146, 49, 7, trim)
  oval(180, 48, 137, 36, marble)
  oval(180, 49, 118, 32, base, trim, 6)
  c.shadowBlur = 12
  c.shadowColor = '#ffe254'
  oval(180, 48, 111, 29, '#d791281f', '#fff5a0', 3)
  for (let i = -4; i <= 4; i++) {
    const x = 180 + 33 * i,
      y = 90 + 40 * Math.sqrt(1 - (i / 4.4) ** 2)
    path('#fff5b5', 3, x - 7, y + i * 1.1, x + 7, y - i * 1.1)
  }
  c.shadowBlur = 0
  shape(trim, 180, 106, 201, 127, 180, 148, 159, 127)
  shape('#fff4c4', 180, 112, 180, 139, 166, 127)
  return canvas
}
