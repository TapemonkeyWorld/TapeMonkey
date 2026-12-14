import { catalog } from '../../shared/catalog'
import { gameUrl } from '../../shared/game-path'
import { type Family } from '../../shared/battle-types'
import { plate } from './art'
import { type Figure, cut } from './figures'

/**
 * The collection contains landscape two-view sheets as well as portrait-only
 * originals. Build a temporary stage mask from the neutral paper around the
 * full-length view. No export, mutations, or writes to original artwork.
 */
function fullFigure(image: HTMLImageElement) {
  const height = 360
  const width = Math.round((image.width / image.height) * height * 0.55)
  const { c, canvas } = plate(width, height)
  c.imageSmoothingQuality = 'high'
  c.drawImage(image, 0, 0, image.width * 0.55, image.height, 0, 0, width, height)
  const source = c.getImageData(0, 0, width, height)
  const rgb = source.data
  const n = width * height
  const distance = (a: number, b: number) => {
    const i = a * 4,
      j = b * 4
    return (rgb[i] - rgb[j]) ** 2 + (rgb[i + 1] - rgb[j + 1]) ** 2 + (rgb[i + 2] - rgb[j + 2]) ** 2
  }
  // Paper colour can vary with the studio lighting. Reject corner samples
  // landing in hair, cloth or a tail before calculating the background.
  const seeds = [
    2,
    13,
    Math.floor(width * 0.52),
    Math.floor(width * 0.8),
    8 * width + 1,
    23 * width + 2,
    80 * width + 1,
    120 * width + 4,
    180 * width + 1,
    333 * width + 1,
    n - width * 4 + 3,
  ]
  const score = (i: number) => seeds.filter((j) => distance(i, j) < 56 ** 2).length
  const anchor = seeds.toSorted((a, b) => score(b) - score(a))[0]
  const paper = seeds.filter((j) => distance(anchor, j) < 56 ** 2)
  const weight = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let delta = 1e6
    for (const j of paper) delta = Math.min(delta, distance(i, j))
    weight[i] = Math.min(1, Math.sqrt(delta) / 60)
  }
  // Trace the quiet gutter between the two views. A moving seam preserves
  // hair, ears and sleeves that protrude beyond an arbitrary vertical crop.
  const left = Math.floor(width * 0.57),
    right = width - 2
  const cost = new Float32Array(n)
  const route = new Int8Array(n)
  for (let y = 0; y < height; y++) {
    for (let x = left; x < right; x++) {
      const i = y * width + x
      let prev = 0
      if (y) {
        prev = cost[i - width]
        for (let k = -2; k <= 2; k++) {
          if (x + k < left || x + k >= right) continue
          const value = cost[i - width + k] + Math.abs(k) * 0.084
          if (value < prev) {
            prev = value
            route[i] = k
          }
        }
      }
      cost[i] =
        prev + Math.max(weight[i - 1], weight[i], weight[i + 1]) ** 2 + Math.abs(x / width - 0.802) * 0.31
    }
  }
  let edge = left
  for (let x = left; x < right; x++) if (cost[n - width + x] < cost[n - width + edge]) edge = x
  const inside = new Uint8Array(n),
    queue = new Int32Array(n)
  for (let y = height - 1; y >= 0; y--) {
    const k = y * width
    // The ground shadow printed below the heels is replaced by the world AO.
    const limit = y > height * 0.89 ? 0.68 : 0.37
    for (let x = 1; x < edge; x++) if (weight[k + x] > limit) inside[k + x] = 1
    edge += route[k + edge]
  }
  // Drop disconnected pieces of the portrait, shadows and paper speckles.
  let best = 0,
    mask = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    if (!inside[i]) continue
    let count = 1
    queue[0] = i
    inside[i] = 0
    for (let q = 0; q < count; q++) {
      const v = queue[q]
      for (let j = 0; j < 4; j++) {
        const next = j === 0 ? v - 1 : j === 1 ? v + 1 : j === 2 ? v - width : v + width
        if (inside[next]) {
          queue[count++] = next
          inside[next] = 0
        }
      }
    }
    if (count > best) {
      mask.fill(0)
      best = count
      for (let k = 0; k < count; k++) mask[queue[k]] = 255
    }
  }
  if (best < n * 0.15 || best > n * 0.76) return
  let rows = 0
  for (let y = 0; y < height; y++) if (mask.subarray(y * width, (y + 1) * width).includes(255)) rows++
  if (rows < height * 0.72) return
  // Keep pale highlights enclosed by the silhouette. The outer boundary
  // gets a one-pixel feather instead of a dark outline around the sprite.
  let tail = 1
  queue[0] = 0
  mask[0] = 1
  for (let q = 0; q < tail; q++) {
    const i = queue[q]
    for (let j = 0; j < 4; j++) {
      const next = j === 0 ? i - 1 : j === 1 ? i + 1 : j === 2 ? i - width : i + width
      if (mask[next] === 0) {
        mask[next] = 1
        queue[tail++] = next
      }
    }
  }
  for (let i = 0; i < n; i++) {
    let a = mask[i] === 1 || (mask[i] === 0 && i > n * 0.73 && weight[i] < 0.27) ? 0 : 255
    if (a === 255 && (mask[i + 1] === 1 || mask[i - 1] === 1 || mask[i - width] === 1 || mask[i + width] === 1))
      a = 186
    rgb[i * 4 + 3] = a
  }
  c.putImageData(source, 0, 0)
  return cut(canvas)
}
function standee(img: HTMLImageElement) {
  const { canvas, c, rect, grad } = plate(264, 320)
  const trim = grad(10, 302, '#fff7ab', '#ffae43', '#8f4d18', '#fff69f')
  c.beginPath()
  c.roundRect(4, 5, 256, 302, [128, 128, 29, 29])
  c.fillStyle = trim
  c.fill()
  c.save()
  c.beginPath()
  c.roundRect(12, 13, 240, 286, [120, 120, 21, 21])
  c.clip()
  const width = Math.min(img.width * 0.99, img.height * 0.82)
  c.drawImage(
    img,
    img.width * 0.5 - width / 2 + (img.width / img.height > 1.23 ? img.width * 0.208 : 0),
    0,
    width,
    img.height,
    12,
    13,
    240,
    286,
  )
  c.restore()
  rect(41, 302, 182, 15, 7, trim)
  return cut(canvas)
}

type Entry = { last: number; figure?: Figure; portrait?: boolean }
export class Wardrobe {
  private cache = new Map<number, Entry>()
  private loading = 0
  constructor(private stock: Record<Family, Figure>) {}
  resolve(family: Family, id: number | undefined, tick: number, display = false, priority = false) {
    const standard = { key: family as string, figure: this.stock[family] }
    if (id == null || !catalog[id] || catalog[id].collections.includes('signal')) return standard
    const cached = this.cache.get(id)
    if (cached) {
      cached.last = tick
      if (cached.figure && (display || !cached.portrait)) return { key: 'art:' + id, figure: cached.figure }
      return standard
    }
    if (this.loading >= 2) return standard
    if (this.cache.size >= 32) {
      let oldest = tick - 120,
        expired = -1
      for (const [key, e] of this.cache)
        if (e.last < oldest) {
          oldest = e.last
          expired = key
        }
      if (expired < 0 && !priority) return standard
      this.cache.delete(expired >= 0 ? expired : this.cache.keys().next().value!)
    }
    this.loading++
    const entry: Entry = { last: tick }
    this.cache.set(id, entry)
    const image = new Image()
    image.decoding = 'async'
    image.src = gameUrl('hd/' + id + '.webp')
    image
      .decode()
      .then(() => {
        if (!this.cache.has(id)) return
        const figure = image.width / image.height > 1.23 ? fullFigure(image) : undefined
        entry.figure = figure ?? standee(image)
        entry.portrait = !figure
      })
      .catch(() => {
        /* Original family render remains available offline. */
      })
      .finally(() => {
        this.loading--
      })
    return standard
  }
  clear() {
    this.cache.clear()
  }
}
