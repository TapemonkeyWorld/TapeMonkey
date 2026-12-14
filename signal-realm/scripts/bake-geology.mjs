/** Run with node scripts/bake-geology.mjs. All maps are generated here.
 * No external asset, network, third-party terrain, or GPU baking needed. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const dir = new URL('../game-client/public/geology/', import.meta.url)
mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({ ...(process.platform === 'win32' ? { channel: 'msedge' } : {}) })
try {
  const page = await browser.newPage()
  for (const name of ['rift0', 'rift1', 'rift2', 'marble', 'basalt', 'soil']) {
    if (process.argv[2] && !name.startsWith(process.argv[2])) continue
    const encoded = await page.evaluate(bake, name)
    const bytes = Buffer.from(encoded.split(',')[1], 'base64')
    writeFileSync(new URL(name + '.webp', dir), bytes)
    console.log(name, bytes.length)
  }
} finally {
  await browser.close()
}

function bake(name) {
  const dark = name === 'basalt'
  const cream = name === 'marble'
  const size = dark ? 1536 : 1024
  let state = 180131
  const rand = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
  const hash = new Float32Array(65536)
  for (let i = 0; i < hash.length; i++) hash[i] = rand()
  const { abs, min, max, floor, sqrt, pow, sin, exp, PI } = Math
  const sat = (x) => min(1, max(0, x))
  const smooth = (t) => t * t * (3 - 2 * t)
  const mix = (a, b, f) => a + (b - a) * f
  const get = (x, y, p) => hash[((x & (p - 1)) * 3779 + (y & (p - 1)) * 1487) & 65535]
  function noise(u, v, p) {
    const x = floor(u * p),
      y = floor(v * p)
    const fx = smooth(u * p - x),
      fy = smooth(v * p - y)
    return (
      mix(mix(get(x, y, p), get(x + 1, y, p), fx), mix(get(x, y + 1, p), get(x + 1, y + 1, p), fx), fy) - 0.5
    )
  }
  function fbm(u, v, lo, hi, fall) {
    let z = 0,
      gain = 1
    for (let i = lo; i <= hi; i *= 2) {
      z += gain * noise(u, v, i)
      gain *= fall
    }
    return z
  }
  // Both samplers wrap. Distance to the nearest cell boundary controls
  // the chipped bevel, while the cell ID selects a different bedding slope.
  let slab = 0,
    tilt = 0
  function fractures(u, v, p) {
    u *= p
    v *= p
    const a = floor(u),
      b = floor(v)
    let d = 20,
      second = 20,
      id = 0,
      bestX = 0,
      bestY = 0
    for (let j = b - 1; j <= b + 1; j++)
      for (let i = a - 1; i <= a + 1; i++) {
        const z = get(i, j, p)
        const x = u - i - 0.06 - z * 0.88,
          y = v - j - 0.06 - get(j - 31, i + 47, p) * 0.88
        const r = x * x + y * y
        if (r < d) {
          second = d
          d = r
          id = z
          bestX = x
          bestY = y
        } else if (r < second) second = r
      }
    slab = id
    tilt = bestX * (id - 0.5) + bestY * sin(id * 43)
    return sqrt(second) - sqrt(d)
  }
  if (name.startsWith('rift')) {
    // Fused crust and a translucent glow on a vertical cut through the bed.
    // UV follows the canyon rather than screen space, so the flow remains
    // under the rock lip even around hairpins and pinched ends.
    const variant = Number(name.at(-1))
    const canvas = document.createElement('canvas')
    canvas.width = 1440
    canvas.height = 600
    const ctx = canvas.getContext('2d')
    const img = ctx.createImageData(canvas.width, canvas.height)
    const f = img.data
    for (let x = 0; x < canvas.width; x++) {
      const t = x / canvas.width
      const span = sat((t - 0.063) / 0.874)
      const edge = sat(14 * (t - 0.002)) * sat(14 * (0.998 - t))
      const weight = span === 1 ? 0 : pow(sin(PI * span), 0.71)
      const shift = 3.75 + variant * 0.1831
      const backbone = fbm(t, shift, 4, 64, 0.69) * 125 + 43 * sin(t * (13 + variant * 2) + variant * 1.3)
      const mid = 0.5 + backbone / 600
      const w = (variant === 1 ? 29 : 41) * (1.14 + fbm(t, shift + 0.41, 4, 64, 0.63) * 1.07)
      for (let y = 0; y < canvas.height; y++) {
        const dy = y - mid * canvas.height
        if (abs(dy) > 206) continue
        const i = (x + y * canvas.width) * 4
        const v = y / canvas.width + shift,
          u = t + shift
        const rough = fbm(u, v, 32, 1024, 0.71)
        const fine = fbm(v + 0.314, u, 128, 1024, 0.78)
        const warp = fbm(u - 0.217, v, 16, 512, 0.58)
        const d = dy + warp * 17 + 9 * rough + 2.8 * fine
        const rad = max(1, weight * (w + rough * 18) + fine * 5)
        const z = d / rad
        const front = z > 0.31
        const rim = (front ? 0.83 : 1.24) * rad
        const recess = abs(d) - rim
        const joints = fractures(u + rough * 0.003, v + fine * 0.002, 64)
        const chip = slab
        const lining = (1 - smooth(sat(joints * 7))) * 0.75
        const flow = fractures(u + rough * 0.004, v * 1.57 + warp * 0.002, 128)
        const glow = exp(-abs(d - rad * 0.32) / 60) * weight
        const grit = rand() - 0.5
        const dust = fine * 24 + rough * 22 + grit * 18
        const bed = sat(glow * (1.1 + rough * 0.7))
        let red = 180 + bed * 50,
          g = 46 + bed * 28,
          blue = 13,
          a = 0
        if (recess < 0 && weight > 0) {
          // Occluded wall with irregular column widths. Striations and the
          // near edge are lit from below by the hottest part of the flow.
          const wall = sat((0.2 - z) * 3 + rough * 0.35)
          const ridges = fbm(u, v * 0.21, 64, 512, 0.78)
          const under = sat(1 + z * 0.85 + rough * 0.18)
          const faceting = 20 + chip * 26 + dust * 0.47 + 16 * ridges - 19 * lining
          const hot = sat(under * under * (0.74 + 0.54 * ridges))
          const temperature = sat(
            0.85 -
              abs(z - 0.44) * 0.84 +
              0.42 * rough +
              0.38 * fine +
              0.25 * grit +
              (1 - sat(flow * 6)) * 0.24,
          )
          const crust =
            smooth(sat((rough * 0.48 + fine * 0.37 + grit * 0.17 + 0.24 * slab + 0.18 * chip - 0.34) * 3.4)) *
            sat(flow * 9)
          const flare = sat(temperature * 1.49) * (1 - 0.58 * crust)
          red = mix(114 + 155 * flare, faceting + 185 * hot, wall)
          g = mix(
            (28 + 195 * temperature * temperature) * (1 - 0.92 * crust),
            faceting * 0.83 + 36 * hot,
            wall,
          )
          blue = mix((6 + 72 * pow(temperature, 5)) * (1 - 0.77 * crust), faceting + 16, wall)
          a = 1
        } else {
          const outside = sat(1 - recess / (12 + 29 * chip + rough * 21))
          const lip = sat(1 - recess / 3)
          const rock = 32 + dust * 0.58 + 24 * chip + tilt * 24 - 22 * lining
          const radiant = exp(-recess / 14) * (0.58 + 0.38 * fine + rough * 0.37)
          const outerRed = rock + (front ? 1.46 : 0.86) * (lip * 112 + 60 * radiant) + glow * 28
          const outerG = rock + (front ? 55 : 68) * lip + radiant * 6
          const outerB = rock + 20 + (front ? 7 : 78) * lip
          const solid = smooth(sat(outside * 2)) * sat(weight * 3.5)
          const halo = sat((0.55 + 0.31 * rough + grit * 0.1) * glow) * 0.88
          a = solid + (1 - solid) * halo
          const fade = solid / max(0.0001, a)
          red = mix(red, outerRed, fade)
          g = mix(g, outerG, fade)
          blue = mix(blue, outerB, fade)
        }
        f[i] = red
        f[i + 1] = g
        f[i + 2] = blue
        f[i + 3] =
          255 *
          a *
          edge *
          smooth(sat(weight * 19)) *
          smooth(sat((206 - abs(dy)) / 54)) *
          smooth(sat(min(y, 599 - y) / 46))
      }
    }
    ctx.putImageData(img, 0, 0)
    // Shards are densest near the hot rim. Smaller pieces tumble farther out.
    for (let i = 0; i < 640; i++) {
      const t = 0.09 + rand() * 0.82
      const shift = 3.75 + variant * 0.1831
      const backbone = fbm(t, shift, 4, 64, 0.69) * 125 + 43 * sin(t * (13 + variant * 2) + variant * 1.3)
      const lean = rand() > 0.45 ? 1 : -1
      const scatter = rand() ** 2
      const x = t * canvas.width,
        y = 300 + backbone + lean * (54 + scatter * 107)
      if (y < 25 || y > 575) continue
      const s = (0.74 + 11 * rand() ** 5) * (1 - 0.75 * scatter)
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(rand() * 1.8 - 0.9)
      ctx.scale(s, s * (0.65 + rand() * 0.46))
      ctx.fillStyle = '#090a1a9f'
      ctx.beginPath()
      ctx.ellipse(0.29, 0.32, 1.35, 0.98, 0, 0, 2 * PI)
      ctx.fill()
      const g = ctx.createLinearGradient(-0.35, -0.91, 0.31, 0.87)
      g.addColorStop(0, lean === 1 ? '#f58b4c' : '#89949f')
      g.addColorStop(0.26, lean === 1 ? '#703436' : '#454b5e')
      g.addColorStop(0.51, '#363140')
      g.addColorStop(0.56, '#201f2d')
      g.addColorStop(1, lean === 1 ? '#191825' : '#762d2a')
      ctx.fillStyle = g
      ctx.beginPath()
      for (let k = 0; k < 6; k++) {
        const a = (2 * PI * k) / 6,
          r = 0.76 + rand() * 0.57
        ctx.lineTo(Math.cos(a) * r, sin(a) * r)
      }
      ctx.closePath()
      ctx.fill()
      ctx.restore()
    }
    return canvas.toDataURL('image/webp', 0.94)
  }
  const h = new Float32Array(size * size),
    tone = h.slice(),
    iron = h.slice()
  for (let y = 0, i = 0; y < size; y++)
    for (let x = 0; x < size; x++, i++) {
      const u = (x + 0.5) / size,
        v = (y + 0.5) / size
      const macro = fbm(u, v, 4, 256, 0.61)
      const fine = fbm(v, u, 32, 512, 0.66)
      const grit = rand() - 0.5 + noise(u, v, 512)
      const a = u + 0.063 * macro + 0.006 * fine
      const b = v + 0.05 * fbm(v - 0.073, u + 0.093, 4, 512, 0.61)
      if (cream) {
        const angle = (2 * a + b * 3) * 2 * PI
        const fold = sin(angle + 4.5 * macro + 0.7 * fine)
        const lode = fbm(a, b, 4, 512, 0.58) + 0.15 * fold
        const vein = exp(-abs(lode - 0.18) * 42)
        const bright = exp(-abs(lode - 0.205) * 62)
        const hair = exp(-abs(lode + 0.22) * 66)
        const pore = max(0, grit + 0.53 * fine - 0.58)
        iron[i] = vein + 0.45 * hair
        tone[i] =
          5 * fold + 15 * macro + 8 * fine + 6 * grit - vein * 36 + bright * 20 - hair * 19 - pore * 43
        h[i] = 0.19 * macro + 0.04 * fine - 0.22 * pore + 0.03 * grit
      } else {
        const warp = 0.002 * grit
        const joints = fractures(mix(u, a, 0.47) + warp, mix(v, b, 0.47) - warp, 8)
        const face = slab,
          bias = tilt
        const splits = fractures(mix(u, a, 0.26), mix(v, b, 0.2) + warp * 0.71, 16)
        const block = slab,
          sub = tilt
        const fragments = fractures(u + 0.003 * fine, v + 0.0021 * macro, 64)
        const wav = smooth(sat(0.55 + macro + fine * 0.38))
        const rough = smooth(sat(0.32 + 0.8 * fine - 0.5 * macro + 0.13 * grit))
        const cleavage = 1 - smooth(sat(joints * 11))
        const thin = 1 - smooth(sat(splits * 18))
        const chips = smooth(sat(fragments * 5)) * rough
        const ledge = (block - 0.5) * 1.7 + sub * 1.6
        const planes = (face - 0.5) * 2.8 + bias * 3.6
        const fracture = cleavage * (0.4 + wav * 0.6) + thin * wav * 0.6
        const rock = (planes + ledge * wav) * (1 - fracture * 0.5) - fracture * 6
        iron[i] = smooth(sat(macro * 1.3 - fine * 0.39 + 0.24))
        h[i] = (dark ? rock : rock * 0.08) + 1.1 * chips + 3.3 * macro + 0.91 * fine + 0.26 * grit
        tone[i] =
          (dark ? 4 : 1) * (planes + ledge * wav) +
          13 * macro +
          13 * fine +
          9 * grit -
          (dark ? 18 : 4) * fracture +
          chips * 7
      }
    }
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d')
  const img = ctx.createImageData(size, size)
  const at = (x, y) => h[((x + size) % size) + size * ((y + size) % size)]
  for (let y = 0, i = 0; y < size; y++)
    for (let x = 0; x < size; x++, i++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 0.5
      const dy = (at(x, y + 1) - at(x, y - 1)) * 0.5
      const slope = (0.67 * dx + 0.86 * dy) / sqrt(1 + dx * dx + dy * dy)
      const gleam = pow(sat(1 - abs(slope - 0.61) * 1.48), 4)
      let shade = 0
      for (let n = 1; n <= 16; n *= 2) shade = max(shade, (at(x - n, y - n) - h[i]) / n - 0.22)
      const l = tone[i] + slope * (dark ? 30 : 26) - sat(shade) * (dark ? 26 : 18)
      const a = iron[i]
      const j = i * 4
      if (cream) {
        img.data[j] = 194 + l
        img.data[j + 1] = 177 + l + 3 * a
        img.data[j + 2] = 155 + l + 11 * a
      } else if (dark) {
        img.data[j] = 45 + l * 0.84 + gleam * 37 + a * 21
        img.data[j + 1] = 47 + l * 0.97 + gleam * 48 + a * 2
        img.data[j + 2] = 62 + l * 1.12 + gleam * 59 - a * 6
      } else {
        img.data[j] = img.data[j + 1] = img.data[j + 2] = 128 + l * 2.05 + gleam * 26
      }
      img.data[j + 3] = 255
    }
  ctx.putImageData(img, 0, 0)
  return c.toDataURL('image/webp', 0.94)
}
