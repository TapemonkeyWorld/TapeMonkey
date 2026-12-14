import { catalog } from '../../shared/catalog'

/** Sample the wardrobe colour in the original card, away from the face
 * and studio background. One tiny swatch per art ID; no images are retained. */
export class Fabric {
  private readonly swatches = new Map<number, Float32Array>()
  private loading = 0
  private readonly canvas = document.createElement('canvas')
  private readonly ctx = this.canvas.getContext('2d', { willReadFrequently: true })
  constructor() {
    this.canvas.width = this.canvas.height = 16
  }
  get(id?: number) {
    if (id == null || !catalog[id] || catalog[id].collections.includes('signal')) return
    const saved = this.swatches.get(id)
    if (saved) return saved[3] ? saved : undefined
    if (this.loading >= 2 || !this.ctx) return
    this.loading++
    const ctx = this.ctx
    const color = new Float32Array(4)
    this.swatches.set(id, color)
    const picture = new Image()
    picture.src = catalog[id].image
    picture
      .decode()
      .then(() => {
        const wide = picture.width > picture.height * 1.23
        const w = picture.width,
          h = picture.height
        ctx.clearRect(0, 0, 16, 16)
        ctx.drawImage(
          picture,
          w * (wide ? 0.155 : 0.29),
          h * (wide ? 0.48 : 0.64),
          w * (wide ? 0.19 : 0.42),
          h * 0.23,
          0,
          0,
          16,
          16,
        )
        const data = ctx.getImageData(0, 0, 16, 16).data
        let total = 0
        for (let i = 0; i < data.length; i += 4) {
          const a = data[i],
            b = data[i + 1],
            c = data[i + 2]
          const high = Math.max(a, b, c),
            low = Math.min(a, b, c)
          if (data[i + 3] < 140 || high < 38 || low > 195) continue
          const score = 0.1 + ((high - low) / high) ** 2
          total += score
          for (let j = 0; j < 3; j++) color[j] += (score * data[i + j]) / high
        }
        if (total < 1) return
        for (let j = 0; j < 3; j++) color[j] = 0.072 + color[j] / total
        color[3] = 0.86
      })
      .catch(() => {
        this.swatches.delete(id)
      })
      .finally(() => {
        this.loading--
      })
  }
}
