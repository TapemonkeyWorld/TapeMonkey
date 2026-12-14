import { plate, random, tau } from './art'
import type { Point } from '../../shared/world'
import { clamp } from '../../shared/world'

// The camera follows a damped velocity, not a guessed future server position.
// Retain a little negative space in front of the lead as they turn.
export class Dolly {
  x = 0
  y = 0
  private vx = 0
  private vy = 0
  private prev?: Point
  clear() {
    this.x = this.y = this.vx = this.vy = 0
    this.prev = undefined
  }
  frame(at: Point, ms: number, reduce: boolean) {
    const last = this.prev
    if (reduce || !last || Math.hypot(last.x - at.x, last.y - at.y) > 1.42 || ms > 105) {
      this.clear()
      this.prev = at
      return this
    }
    this.prev = at
    const dt = Math.max(0.001, ms * 0.001)
    const advance = (a: number, b: number, hz: number) => a + (b - a) * (1 - Math.exp(-hz * dt))
    this.vx = advance(this.vx, clamp((at.x - last.x) / dt, -6, 6), 8.1)
    this.vy = advance(this.vy, clamp((at.y - last.y) / dt, -6, 6), 7.8)
    this.x = advance(this.x, this.vx * 0.212, 5.8)
    this.y = advance(this.y, this.vy * 0.153, 5.6)
    return this
  }
}

export function membrane() {
  const { canvas, c, oval } = plate(384, 384)
  const g = c.createRadialGradient(192, 192, 4, 192, 192, 179)
  for (const [radius, alpha] of [
    [0, '00'],
    [0.74, '00'],
    [0.91, '13'],
    [0.96, '39'],
    [0.984, '94'],
    [0.99, '3d'],
    [1, '00'],
  ] as const)
    g.addColorStop(radius, '#9eeeff' + alpha)
  oval(192, 192, 182, 182, g)
  c.globalCompositeOperation = 'destination-in'
  const crescent = c.createConicGradient(0, 192, 192)
  const stops = ['18', '66', '04', '45', 'fd', '2a', '11', '86', '18']
  stops.forEach((a, i) => crescent.addColorStop(i / 8, '#ffffff' + a))
  c.fillStyle = crescent
  c.fillRect(0, 0, 384, 384)
  return canvas
}

export function aperture() {
  const { canvas, c, oval } = plate(448, 448)
  const rnd = random(137617)
  const well = c.createRadialGradient(224, 224, 0, 224, 224, 211)
  ;['#02172000', '#05313d13', '#0b756a60', '#51ddc3a2', '#3ab5cf00'].forEach((col, i) =>
    well.addColorStop(i / 4, col),
  )
  oval(224, 224, 214, 214, well)
  c.translate(224, 224)
  c.globalCompositeOperation = 'lighter'
  for (let n = 0; n < 730; n++) {
    const r = rnd() ** 0.53,
      angle = rnd() * tau
    const phase = angle + 10 * r + Math.sin(19 * r) * 0.15
    const ray = (0.5 + 0.5 * Math.sin(phase * 4)) ** 5
    const radius = r * 195
    const width = 1.7 * rnd() + 0.25
    c.beginPath()
    c.lineWidth = width
    c.strokeStyle = n % 3 ? '#58ebd3' : '#d9fdff'
    c.globalAlpha = (0.029 + 0.4 * ray) * Math.sqrt(r)
    for (let i = 0; i < 13; i++) {
      const a = angle - i * 0.041
      const b = radius + i * 0.88
      c.lineTo(b * Math.cos(a), b * Math.sin(a))
    }
    c.stroke()
  }
  return canvas
}

export function shockwave() {
  const { canvas, c } = plate(512, 512)
  const rnd = random(628413)
  c.translate(256, 256)
  for (let i = 0; i < 250; i++) {
    const radius = 200 + rnd() * 40,
      angle = tau * rnd()
    c.lineWidth = 0.45 + rnd() * 2
    c.globalAlpha = 0.08 + 0.42 * rnd()
    c.strokeStyle = '#fff4c4'
    c.beginPath()
    c.arc(0, 0, radius, angle, angle + 0.005 + rnd() ** 3 * 0.46)
    c.stroke()
    if (i % 3 === 0) {
      c.rotate(angle)
      c.globalAlpha = 0.25 * rnd()
      c.fillStyle = '#ffe2a9'
      c.fillRect(157 * rnd() + 68, -0.8, 29 * rnd(), 1.6)
      c.rotate(-angle)
    }
  }
  return canvas
}

// Fractal noise is cached once in an alpha texture. Scrolling and tinting it
// at different depth planes costs a sprite per band, no per-pixel CPU work.
export function vapour() {
  const { canvas, c } = plate(512, 256)
  const rnd = random(85413)
  const values = Float32Array.from({ length: 128 * 128 }, rnd)
  const f = (x: number, y: number) => values[(x & 127) + ((y & 127) << 7)]
  const noise = (x: number, y: number) => {
    const i = Math.floor(x),
      j = Math.floor(y)
    let a = x - i,
      b = y - j
    a = a * a * (3 - 2 * a)
    b = b * b * (3 - 2 * b)
    return (1 - b) * (f(i, j) * (1 - a) + f(i + 1, j) * a) + b * (f(i, j + 1) * (1 - a) + f(i + 1, j + 1) * a)
  }
  const pic = c.createImageData(512, 256)
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 512; x++) {
      const X = x / 256 - 1,
        Y = y / 128 - 1
      const fade = Math.max(0, 1 - X * X - Y * Y)
      if (fade < 0.005) continue
      const a = 3.9 * X,
        b = 2.2 * Y
      const warp = noise(a + 4, b)
      let density = 0
      for (let k = 1; k <= 32; k *= 2) density += noise(k * (a + 0.57 * warp), k * (b + 0.84 * warp)) / k
      const i = (x + 512 * y) * 4
      pic.data[i] = pic.data[i + 1] = pic.data[i + 2] = 255
      pic.data[i + 3] = Math.max(0, density - 0.54) * fade * fade * 278
    }
  c.putImageData(pic, 0, 0)
  return canvas
}

export function flare() {
  const { canvas, c } = plate(512, 48)
  const g = c.createLinearGradient(0, 0, 512, 0)
  ;['00', '11', '40', 'b9', 'ff', 'b9', '40', '11', '00'].forEach((a, i) =>
    g.addColorStop(i / 8, '#ffffff' + a),
  )
  c.fillStyle = g
  c.fillRect(0, 0, 512, 48)
  c.globalCompositeOperation = 'destination-in'
  const y = c.createLinearGradient(0, 0, 0, 48)
  for (const [p, a] of [
    [0, '00'],
    [0.4, '24'],
    [0.48, '49'],
    [0.5, 'ff'],
    [0.52, '49'],
    [0.6, '24'],
    [1, '00'],
  ] as const)
    y.addColorStop(p, '#ffffff' + a)
  c.fillStyle = y
  c.fillRect(0, 0, 512, 48)
  return canvas
}
