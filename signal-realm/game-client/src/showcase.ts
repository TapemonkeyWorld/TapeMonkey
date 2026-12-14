import { plate } from './art'
import { catalog, type Character } from '../../shared/catalog'
import { metal } from './figures'

/** Only decode the current and next artwork. Video RAM ownership remains
 * local to the scene's texture cache. No asynchronous calls mutate a sprite. */
export class Slides {
  images = new Map<number, HTMLImageElement>()
  private ready = new WeakSet<HTMLImageElement>()
  request(id: number) {
    if (!catalog[id]) return
    let img = this.images.get(id)
    if (!img) {
      if (this.images.size >= 5) this.images.delete(this.images.keys().next().value!)
      img = new Image()
      img.decoding = 'async'
      img.src = catalog[id].image
      this.images.set(id, img)
      const ref = img
      // A complete network transfer does not mean the HD portrait is decoded.
      // Keep the family stand-in available if the optional art fails.
      ref.decode().then(
        () => this.ready.add(ref),
        () => undefined,
      )
    }
    if (this.ready.has(img)) return img
  }
}
export function hologram(
  item: Character,
  en: boolean,
  art: HTMLImageElement | undefined,
  fallback: HTMLCanvasElement,
) {
  const { canvas, c, rect, path } = plate(580, 248)
  const aqua = '#a2ffeb'
  const accent = metal[item.rarity]
  const colors = c.createLinearGradient(0, 0, 530, 190)
  ;['#11182e', '#203c47', '#142136', '#181638'].forEach((color, i) => colors.addColorStop(i / 3, color))
  c.shadowColor = '#7bf5fe'
  c.shadowBlur = 15
  rect(12, 12, 556, 224, 26, colors, aqua, 3)
  c.shadowBlur = 0
  rect(18, 18, 544, 212, 23, '#002a3b39', '#87fcfe70', 1.4)
  c.save()
  c.beginPath()
  c.roundRect(25, 25, 243, 198, 13)
  c.clip()
  if (art) {
    const ratio = art.naturalWidth / art.naturalHeight
    if (ratio >= 1.25) {
      const crop = Math.min(art.naturalHeight, (art.naturalWidth * 0.52 * 198) / 243)
      c.drawImage(art, art.naturalWidth * 0.46, 0, (crop * 243) / 198, crop, 25, 25, 243, 198)
    } else {
      const size = Math.max(243 / art.naturalWidth, 198 / art.naturalHeight)
      c.drawImage(
        art,
        146.5 - (art.naturalWidth * size) / 2,
        25,
        art.naturalWidth * size,
        art.naturalHeight * size,
      )
    }
  } else c.drawImage(fallback, 43, 27, 175, 230)
  const tint = c.createLinearGradient(23, 0, 268, 0)
  tint.addColorStop(0, '#14386c4c')
  tint.addColorStop(0.6, '#14467b28')
  tint.addColorStop(1, '#1c3444ef')
  rect(24, 24, 250, 201, 0, tint)
  c.restore()
  for (let i = 0; i < 27; i++) path('#9feffc1a', 1.5, 27, 27 + i * 7.4, 552, 27 + i * 7.4)
  c.font = '700 25px "Segoe UI","Microsoft YaHei",sans-serif'
  c.fillStyle = aqua
  c.fillText(en ? 'SPOTLIGHT' : '广  场  精  选', 286, 64, 249)
  c.font = '800 43px "Segoe UI","Microsoft YaHei",sans-serif'
  c.fillStyle = '#fff9e8'
  c.fillText(en ? item.en : item.name, 285, 123, 251)
  c.font = '800 26px "Segoe UI",sans-serif'
  c.fillStyle = accent
  c.fillText(item.rarity + ' / ' + item.family, 286, 171, 245)
  for (let i = 0; i < 31; i++) rect(286 + i * 8, 195, 4, 7 + ((i * 33) % 9), 1, i < 21 ? accent : aqua)
  path(aqua, 5, 32, 16, 150, 16)
  path(aqua, 5, 443, 232, 543, 232)
  path('#f4fff9', 3, 543, 19, 559, 37, 559, 59)
  return canvas
}

export function lightLeak() {
  const { canvas, c, glow } = plate(640, 360)
  c.save()
  c.scale(1, 0.74)
  glow(28, -80, 401, '#ffcc7f')
  c.restore()
  const flare = c.createLinearGradient(0, 0, 260, 260)
  flare.addColorStop(0, '#fff7b4c0')
  flare.addColorStop(0.4, '#ffdc7826')
  flare.addColorStop(1, '#fcf1c100')
  c.translate(27, 0)
  c.rotate(0.73)
  for (const i of [-28, 0, 26, 55]) {
    c.beginPath()
    c.moveTo(0, i)
    c.lineTo(340, i * 2 + 26)
    c.lineTo(350, i * 2 + 57)
    c.lineTo(0, i + 6)
    c.fillStyle = flare
    c.fill()
  }
  return canvas
}
export function vignette() {
  const { canvas, c } = plate(400, 400)
  const g = c.createRadialGradient(200, 200, 97, 200, 200, 272)
  g.addColorStop(0, '#100e2100')
  g.addColorStop(0.53, '#0b0c1a63')
  g.addColorStop(1, '#090813')
  c.fillStyle = g
  c.fillRect(0, 0, 400, 400)
  return canvas
}
export function glimmer() {
  const { canvas, c, glow } = plate(92, 92)
  glow(46, 46, 46, '#ffffff')
  c.fillStyle = '#fffffe'
  c.beginPath()
  c.moveTo(46, 0)
  c.quadraticCurveTo(46, 46, 92, 46)
  c.quadraticCurveTo(46, 46, 46, 92)
  c.quadraticCurveTo(46, 46, 0, 46)
  c.quadraticCurveTo(46, 46, 46, 0)
  c.fill()
  return canvas
}

export function chest() {
  const { canvas, rect, path, shape, grad, c } = plate(320, 282)
  const band = grad(17, 259, '#fffdd2', '#e39d2e', '#ffe495', '#9a3d0f', '#ffdf72')
  const face = grad(72, 255, '#91350b', '#c45d19', '#662211', '#36182a')
  shape('#73330b', 254, 46, 293, 87, 291, 209, 248, 242)
  shape(band, 256, 114, 293, 95, 293, 110, 256, 136)
  rect(20, 53, 246, 193, 17, face, band, 13)
  rect(18, 31, 252, 101, 21, grad(30, 131, '#fdec86', '#cc641b', '#672820', '#87410c'), band, 13)
  for (const x of [41, 218]) {
    rect(x, 30, 27, 212, 7, band)
    for (const y of [59, 99, 162, 222]) rect(x + 7, y - 5, 12, 12, 5, band, '#8e3c0d', 2)
  }
  c.shadowBlur = 18
  c.shadowColor = '#ffc241'
  path('#fffdf3', 9, 17, 130, 266, 130, 289, 105)
  rect(114, 102, 60, 71, 8, band, '#8c4010', 4)
  shape('#ffffdf', 144, 109, 168, 132, 144, 161, 120, 132)
  shape('#09fbd3', 144, 117, 160, 133, 144, 152, 128, 133)
  return canvas
}
